import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../WorkspaceProvider";
import { DataLoadingState, OverlayActionButton, OverlayDialog, OverlaySaveIcon, SectionHeader, Table } from "../ui";
import { buildMonthlyRevenueSeries, formatDate, money } from "../../utils/formatters";
import { getActiveCashSession, getDailyCashReport, getOrders, openCashSession, transitionOrder } from "../../api";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

function clientName(invoice) {
  const client = invoice.client || {};
  return client.company || [client.firstName, client.lastName].filter(Boolean).join(" ") || "Client";
}

function ReceptionistDashboard({ orders, clients, user, refresh, navigate, isHydrating, loading }) {
  const [search, setSearch] = useState("");
  const today = new Date();
  const todayStart = new Date(today); todayStart.setHours(0, 0, 0, 0);
  const next48Hours = new Date(today.getTime() + 48 * 60 * 60 * 1000);
  const activeOrders = orders.filter((order) => order.status !== "cancelled");
  const countStatus = (status) => activeOrders.filter((order) => order.status === status).length;
  const clientLabel = (client) => client?.company || client?.displayName || [client?.firstName, client?.lastName].filter(Boolean).join(" ") || "Client ponctuel";
  const orderClientLabel = (order) => clientLabel(order.client) !== "Client ponctuel" ? clientLabel(order.client) : order.customerName || order.customerCompany || "Client ponctuel";
  const orderDate = (order) => new Date(order.dueDate ? `${order.dueDate}T23:59:59` : order.createdAt || order.issueDate);
  const createdToday = activeOrders.filter((order) => new Date(order.createdAt || order.issueDate) >= todayStart).length;
  const toInform = activeOrders.filter((order) => order.status === "completed");
  const upcoming = activeOrders.filter((order) => { const due = orderDate(order); return due >= today && due <= next48Hours && !["delivered", "completed"].includes(order.status); });
  const blocked = activeOrders.filter((order) => order.status === "blocked");
  const relationOrders = [...toInform.map((order) => ({ order, action: "inform" })), ...upcoming.map((order) => ({ order, action: "due" })), ...blocked.map((order) => ({ order, action: "blocked" }))].filter((item, index, list) => list.findIndex((candidate) => candidate.order.id === item.order.id) === index).slice(0, 5);
  const latestOrders = [...activeOrders].sort((left, right) => new Date(right.createdAt || right.issueDate) - new Date(left.createdAt || left.issueDate)).slice(0, 5);
  const recentClients = [...clients].sort((left, right) => new Date(right.updatedAt || right.createdAt || 0) - new Date(left.updatedAt || left.createdAt || 0)).slice(0, 5);
  const searchableOrders = activeOrders.filter((order) => `${order.number} ${orderClientLabel(order)} ${order.client?.phone || ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const searchableClients = clients.filter((client) => `${clientLabel(client)} ${client.phone || ""} ${client.email || ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const openOrder = (order) => navigate(`/orders?open=${encodeURIComponent(order.id)}`);
  const createForClient = (client) => navigate(`/orders?new=1&clientId=${encodeURIComponent(client.id)}`);

  return <div className="page-shell dashboard-page receptionist-dashboard">
    <header className="hero activity-header receptionist-welcome-header">
      <div><span className="eyebrow">Réception</span><h1>Bonjour {user?.name || user?.email || ""}</h1><p>Accueil client · {new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(today)}</p></div>
      <div className="hero-actions"><button className="secondary-button" type="button" onClick={() => navigate("/clients?new=1")}>＋ Nouveau client</button><button className="primary-button" type="button" onClick={() => navigate("/orders?new=1")}>＋ Nouvelle commande</button></div>
    </header>
    <div className="page-scroll">
      {isHydrating || loading ? <DataLoadingState label="Chargement du suivi des commandes…" className="page-loading-state" /> : <>
        <section className="receptionist-search panel"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un client ou une commande (nom, téléphone, CMD-2026-0002)" aria-label="Rechercher un client ou une commande" />{search.trim() && <div className="receptionist-search-results">{searchableClients.slice(0, 4).map((client) => <button type="button" key={`client-${client.id}`} onClick={() => createForClient(client)}><strong>{clientLabel(client)}</strong><small>{client.phone || client.email || "Client"} · Nouvelle commande</small></button>)}{searchableOrders.slice(0, 4).map((order) => <button type="button" key={`order-${order.id}`} onClick={() => openOrder(order)}><strong>{order.number}</strong><small>{orderClientLabel(order)} · Ouvrir la commande</small></button>)}{!searchableClients.length && !searchableOrders.length && <p>Aucun résultat.</p>}</div>}</section>
        <section className="receptionist-client-summary" aria-label="Indicateurs réception">
          <article className="panel receptionist-client-card"><span>Créées aujourd’hui</span><strong>{createdToday}</strong><small>Total des commandes actives : {activeOrders.length}</small></article>
          <article className="panel receptionist-client-card attention"><span>Clients à informer</span><strong>{toInform.length}</strong><small>{toInform.length ? "Commande terminée" : "Aucun client à informer"}</small></article>
          <article className="panel receptionist-client-card warning"><span>Échéances proches</span><strong>{upcoming.length}</strong><small>Dans les 48 heures</small></article>
          <article className="panel receptionist-client-card danger"><span>Commandes bloquées</span><strong>{blocked.length}</strong><small>{blocked.length ? "Suivi nécessaire" : "Aucune commande bloquée"}</small></article>
        </section>
        <section className="panel receptionist-order-followup receptionist-route-summary"><SectionHeader title="Parcours des commandes" buttonLabel="Voir les commandes" onButtonClick={() => navigate("/orders")} /><div className="receptionist-order-steps"><button type="button" onClick={() => navigate("/orders?status=pending")}><strong>{countStatus("pending")}</strong><span>À encaisser</span></button><button type="button" onClick={() => navigate("/orders?status=ready")}><strong>{countStatus("ready") + countStatus("assigned")}</strong><span>À produire</span></button><button type="button" onClick={() => navigate("/orders?status=processing")}><strong>{countStatus("processing")}</strong><span>En production</span></button><button type="button" onClick={() => navigate("/orders?status=completed")}><strong>{countStatus("completed")}</strong><span>Prêtes</span></button><button type="button" onClick={() => navigate("/orders?status=delivered")}><strong>{countStatus("delivered")}</strong><span>Livrées</span></button></div></section>
        <section className="receptionist-client-work-grid"><div className="panel receptionist-relation-panel"><SectionHeader title="Relation client : à traiter" buttonLabel={`${relationOrders.length} action${relationOrders.length > 1 ? "s" : ""}`} />{relationOrders.length ? relationOrders.map(({ order, action }) => { const phone = order.client?.phone; return <div className="receptionist-relation-row" key={order.id}><span className="receptionist-avatar">{orderClientLabel(order).slice(0, 2).toUpperCase()}</span><div><strong>{orderClientLabel(order)}</strong><small>{order.number} · {action === "inform" ? "terminée, à remettre" : action === "due" ? `échéance ${formatDate(order.dueDate)}` : "commande bloquée"}</small></div>{action === "inform" && <button className="secondary-button" type="button" onClick={() => phone ? window.open(`tel:${phone}`, "_self") : navigate("/clients")}>{phone ? "Appeler" : "Ajouter un numéro"}</button>}{action === "inform" && <button className="secondary-button" type="button" onClick={() => openOrder(order)}>Informer</button>}{action !== "inform" && <button className="secondary-button" type="button" onClick={() => openOrder(order)}>Voir la commande</button>}</div>; }) : <p className="empty-state">Aucune action client à traiter.</p>}</div><div className="panel receptionist-recent-clients"><SectionHeader title="Clients récents" buttonLabel="Tous les clients" onButtonClick={() => navigate("/clients")} />{recentClients.length ? recentClients.map((client) => <div className="receptionist-recent-client" key={client.id}><span className="receptionist-avatar">{clientLabel(client).slice(0, 2).toUpperCase()}</span><div><strong>{clientLabel(client)}</strong><small>Client actif · {client.phone || "coordonnées à compléter"}</small></div><button className="secondary-button" type="button" onClick={() => createForClient(client)} aria-label={`Créer une commande pour ${clientLabel(client)}`}>＋</button></div>) : <p className="empty-state">Aucun client récent.</p>}</div></section>
        <section className="panel receptionist-latest-orders"><SectionHeader title="Dernières commandes" buttonLabel="Voir toutes les commandes" onButtonClick={() => navigate("/orders")} />{latestOrders.length ? latestOrders.map((order) => <button type="button" className="receptionist-latest-order" key={order.id} onClick={() => openOrder(order)}><span><strong>{order.number}</strong><small>{orderClientLabel(order)} · {order.lines?.map((line) => `${line.quantity} × ${line.description}`).join(", ") || "—"}</small></span><span><small>Échéance {order.dueDate ? formatDate(order.dueDate) : "—"}</small><span className={`badge order-status-${order.status}`}>{order.status === "ready" ? "Encaissée" : order.status}</span></span></button>) : <div className="empty-state">Aucune commande récente.</div>}</section>
      </>}
    </div>
  </div>;
}

function CashierDashboard({ orders, invoices, cashSession, dailyReport, refresh, navigate, isHydrating, loading, currency, onRelease }) {
  const pendingOrders = orders.filter((order) => order.status === "pending");
  const readyOrders = orders.filter((order) => order.status === "ready");
  const cashCurrencies = ["USD", "CDF"];
  const amountByCurrency = (items, source = "amount") => cashCurrencies.reduce((totals, cashCurrency) => ({ ...totals, [cashCurrency]: items.filter((item) => (item.currency || "USD") === cashCurrency).reduce((sum, item) => sum + Number(item[source] || 0), 0) }), {});
  const pendingAmounts = amountByCurrency(pendingOrders, "total");
  const collectedAmounts = cashCurrencies.reduce((totals, cashCurrency) => ({ ...totals, [cashCurrency]: Number(dailyReport?.inTotals?.[cashCurrency] || 0) }), {});
  const disbursedAmounts = cashCurrencies.reduce((totals, cashCurrency) => ({ ...totals, [cashCurrency]: Number(dailyReport?.outTotals?.[cashCurrency] || 0) }), {});
  const netAmounts = cashCurrencies.reduce((totals, cashCurrency) => ({ ...totals, [cashCurrency]: Number(dailyReport?.netTotals?.[cashCurrency] || 0) }), {});
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const movementsToday = (dailyReport?.sessions || []).flatMap((session) => session.movements || []).filter((movement) => new Date(movement.createdAt) >= todayStart).sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)).slice(0, 5);
  const waitingMinutes = (order) => Math.max(0, Math.floor((Date.now() - new Date(order.createdAt || order.issueDate).getTime()) / 60000));

  return <div className="page-shell dashboard-page cashier-dashboard">
    <header className="hero activity-header">
      <div><span className="eyebrow">Caisse</span><h1>Tableau de bord caissier</h1><p>Encaissez les commandes et suivez les remises à la production.</p></div>
      <div className="hero-actions"><button className="secondary-button" type="button" onClick={refresh}>Rafraîchir</button><button className="secondary-button" type="button" onClick={() => navigate("/orders?status=pending")}>Encaisser une commande</button><button className="primary-button" type="button" onClick={() => navigate("/orders?new=1")}>＋ Nouvelle commande</button></div>
    </header>
    <div className="page-scroll">
      {isHydrating || loading ? <DataLoadingState label="Chargement de la caisse…" className="page-loading-state" /> : <>
        <section className="cashier-session-banner panel">
          <div><span className="eyebrow">Session de caisse</span><strong>{cashSession ? "Caisse ouverte" : "Caisse fermée"}</strong><p>{cashSession ? `Session du ${formatDate(cashSession.openedAt)} · ${cashSession.currency || currency} · ${cashSession.operator?.name || "Caissier"}` : "Ouvrez une session avant d’encaisser en espèces."}</p></div>
          <div className="cashier-session-actions"><button className="secondary-button" type="button" onClick={() => navigate("/cash-register")}>Gérer la caisse</button><button className={cashSession ? "primary-button" : "secondary-button"} type="button" onClick={() => navigate("/orders?status=pending")}>Encaisser une commande</button></div>
        </section>
        <section className="cashier-summary-grid" aria-label="Indicateurs de caisse">
          <article className={`panel cashier-summary-card pending ${pendingOrders.length ? "has-work" : "is-empty"}`}><span>À encaisser</span><strong>{pendingOrders.length}</strong><div className="cashier-dual-amount"><small>{money(pendingAmounts.USD, "USD")}</small><small>{money(pendingAmounts.CDF, "CDF")}</small></div></article>
          <article className="panel cashier-summary-card received"><span>Encaissé aujourd’hui</span><div className="cashier-dual-amount"><strong>{money(collectedAmounts.USD, "USD")}</strong><strong>{money(collectedAmounts.CDF, "CDF")}</strong></div><small>Mouvements entrants du jour</small></article>
          <article className="panel cashier-summary-card disbursed"><span>Décaissements aujourd’hui</span><div className="cashier-dual-amount"><strong>{money(disbursedAmounts.USD, "USD")}</strong><strong>{money(disbursedAmounts.CDF, "CDF")}</strong></div><small>Mouvements sortants du jour</small></article>
          <article className="panel cashier-summary-card balance"><span>Net du jour</span><div className="cashier-dual-amount"><strong className={netAmounts.USD < 0 ? "text-danger" : ""}>{money(netAmounts.USD, "USD")}</strong><strong className={netAmounts.CDF < 0 ? "text-danger" : ""}>{money(netAmounts.CDF, "CDF")}</strong></div><small>Encaissements − décaissements</small></article>
        </section>
        <section className="cashier-work-grid">
          <div className="panel cashier-queue"><SectionHeader title="À encaisser" buttonLabel="Voir la file" onButtonClick={() => navigate("/orders?status=pending")} /><span className="cashier-section-count">{pendingOrders.length} en attente</span>{pendingOrders.length ? pendingOrders.slice(0, 5).map((order) => <div className="cashier-order-row" key={order.id}><div><strong>{order.number}</strong><small>{order.client?.company || order.client?.displayName || order.customerName || order.customerCompany || "Client ponctuel"} · en attente depuis {waitingMinutes(order)} min</small></div><strong>{money(order.total, order.currency)}</strong><button className="secondary-button" type="button" onClick={() => navigate(`/orders?pay=${encodeURIComponent(order.id)}`)}>Encaisser</button></div>) : <p className="cashier-empty-state">Aucune commande en attente.</p>}</div>
          <div className="panel cashier-movements"><SectionHeader title="Mouvements du jour" buttonLabel="Journal" onButtonClick={() => navigate("/cash-register")} />{movementsToday.length ? movementsToday.map((movement) => <div className="cashier-movement-row" key={movement.id}><div><strong>{movement.type === "in" ? "Encaissement" : "Sortie"}</strong><small>{movement.description || "Mouvement de caisse"} · {new Date(movement.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</small></div><strong className={movement.type === "in" ? "text-success" : "text-danger"}>{movement.type === "in" ? "+" : "−"}{money(movement.amount, movement.currency)}</strong></div>) : <p className="cashier-empty-state">Aucun mouvement aujourd’hui.</p>}</div>
        </section>
        <section className="panel cashier-ready-orders"><SectionHeader title="Prêtes à transmettre à la production" buttonLabel={`${readyOrders.length} commande${readyOrders.length > 1 ? "s" : ""} encaissée${readyOrders.length > 1 ? "s" : ""}`} onButtonClick={() => navigate("/orders?status=ready")} />{readyOrders.length ? readyOrders.map((order) => <div className="cashier-ready-row" key={order.id}><div><strong>{order.number}</strong><small>{order.client?.company || order.client?.displayName || order.customerName || order.customerCompany || "Client ponctuel"} · {formatDate(order.issueDate)}</small></div><strong>{money(order.total, order.currency)}</strong><span className="badge order-status-ready">Prête pour production</span><button className="secondary-button" type="button" onClick={() => onRelease(order.id)}>Transmettre</button></div>) : <p className="cashier-empty-state">Aucune commande encaissée à transmettre.</p>}</section>
      </>}
    </div>
  </div>;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { token, data, refresh, beginCreateInvoiceWithPreset, workspaceSettings, user, isHydrating, notifySuccess, notifyError } = useWorkspace();
  const canManageCash = ["admin", "director", "cashier"].includes(user?.role);
  const canBePromptedToOpenCash = ["admin", "director"].includes(user?.role);
  const invoices = data.invoices || [];
  const currencies = [...new Set([workspaceSettings.defaultCurrency, "USD", "CDF", ...invoices.map((invoice) => invoice.currency)].filter(Boolean))];
  const [currency, setCurrency] = useState(workspaceSettings.defaultCurrency || currencies[0] || "USD");
  const [cashPromptOpen, setCashPromptOpen] = useState(false);
  const [cashOpeningOpen, setCashOpeningOpen] = useState(false);
  const [cashOpening, setCashOpening] = useState("");
  const [cashCurrency, setCashCurrency] = useState(workspaceSettings.defaultCurrency || "USD");
  const [cashSaving, setCashSaving] = useState(false);
  const [receptionOrders, setReceptionOrders] = useState([]);
  const [receptionOrdersLoading, setReceptionOrdersLoading] = useState(false);
  const [cashierOrders, setCashierOrders] = useState([]);
  const [cashierOrdersLoading, setCashierOrdersLoading] = useState(false);
  const [cashierSession, setCashierSession] = useState(null);
  const [cashierDailyReport, setCashierDailyReport] = useState(null);
  const disbursements = data.cashDisbursements || [];
  const matchingInvoices = invoices.filter((invoice) => (invoice.currency || "USD") === currency);
  const activityInvoices = data.recentInvoices || [];
  const matchingDisbursements = disbursements.filter((record) => (record.currency || "USD") === currency);
  const disbursedAmount = matchingDisbursements.reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const otherCurrency = currency === "USD" ? "CDF" : "USD";
  const otherDisbursements = disbursements.filter((record) => (record.currency || "USD") === otherCurrency);
  const otherDisbursedAmount = otherDisbursements.reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const monthlyRevenue = buildMonthlyRevenueSeries(matchingInvoices, 12);
  const maxRevenue = Math.max(...monthlyRevenue.map((point) => point.value), 1);
  const openInvoices = matchingInvoices.filter((invoice) => Number(invoice.balanceDue ?? invoice.total) > 0 && invoice.status !== "draft");
  const overdueInvoices = openInvoices.filter((invoice) => invoice.status === "overdue");
  const currentInvoices = openInvoices.filter((invoice) => invoice.status !== "overdue");
  const receivable = currentInvoices.reduce((sum, invoice) => sum + Number(invoice.balanceDue ?? invoice.total ?? 0), 0);
  const overdueBalance = overdueInvoices.reduce((sum, invoice) => sum + Number(invoice.balanceDue ?? invoice.total ?? 0), 0);
  const finalizedInvoices = matchingInvoices.filter((invoice) => invoice.status !== "draft");
  const billedAmount = finalizedInvoices.reduce((sum, invoice) => sum + Number(invoice.total || 0), 0);
  const receivedAmount = finalizedInvoices.reduce((sum, invoice) => {
    const total = Number(invoice.total || 0);
    const balance = Number(invoice.balanceDue ?? total);
    return sum + Math.min(total, Math.max(0, Number(invoice.amountPaid ?? total - balance)));
  }, 0);
  const unpaidAmount = Math.max(0, billedAmount - receivedAmount);
  const overdueAmount = Math.min(unpaidAmount, overdueBalance);
  const currentOutstandingAmount = Math.max(0, unpaidAmount - overdueAmount);
  const dailyReceivedAmount = Number(data.metrics?.dailyCollectedAmounts?.[currency] || 0);
  const dailyNetAmount = dailyReceivedAmount - disbursedAmount;
  const otherDailyReceivedAmount = Number(data.metrics?.dailyCollectedAmounts?.[otherCurrency] || 0);
  const otherDailyNetAmount = otherDailyReceivedAmount - otherDisbursedAmount;
  async function loadReceptionOrders() {
    if (user?.role !== "receptionist") return;
    setReceptionOrdersLoading(true);
    try {
      const result = await getOrders(token, { pageSize: 100 });
      setReceptionOrders(result.items || result || []);
    } catch {
      setReceptionOrders([]);
    } finally {
      setReceptionOrdersLoading(false);
    }
  }
  useEffect(() => { loadReceptionOrders(); }, [token, user?.id, user?.role]);
  async function loadCashierData() {
    if (user?.role !== "cashier") return;
    setCashierOrdersLoading(true);
    try {
      const [ordersResult, session, dailyReport] = await Promise.all([getOrders(token, { pageSize: 100 }), getActiveCashSession(token), getDailyCashReport(token)]);
      setCashierOrders(ordersResult.items || ordersResult || []);
      setCashierSession(session);
      setCashierDailyReport(dailyReport);
    } catch {
      setCashierOrders([]);
      setCashierSession(null);
      setCashierDailyReport(null);
    } finally {
      setCashierOrdersLoading(false);
    }
  }
  useEffect(() => { loadCashierData(); }, [token, user?.id, user?.role]);
  async function releaseCashierOrder(orderId) {
    try {
      await transitionOrder(token, orderId, "release");
      notifySuccess("Commande transmise", "La commande est prête à être prise en charge par la production.");
      await loadCashierData();
    } catch (error) {
      notifyError("Transmission impossible", error.message);
    }
  }
  useEffect(() => {
    if (!canBePromptedToOpenCash || !user?.id || isHydrating) return undefined;
    let cancelled = false;
    getActiveCashSession(token).then((activeSession) => {
      if (!cancelled && !activeSession) setCashPromptOpen(true);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [canBePromptedToOpenCash, user?.id, isHydrating, token]);

  async function confirmCashOpening(event) {
    event.preventDefault();
    if (cashSaving) return;
    setCashSaving(true);
    try {
      await openCashSession(token, { openingBalance: cashOpening, currency: cashCurrency });
      setCashOpeningOpen(false);
      setCashOpening("");
    } finally {
      setCashSaving(false);
    }
  }
  if (user?.role === "receptionist") {
    return <ReceptionistDashboard orders={receptionOrders} clients={data.clients || []} user={user} refresh={async () => { await refresh(); await loadReceptionOrders(); }} navigate={navigate} isHydrating={isHydrating} loading={receptionOrdersLoading} />;
  }
  if (user?.role === "cashier") {
    return <CashierDashboard orders={cashierOrders} invoices={invoices} cashSession={cashierSession} dailyReport={cashierDailyReport} refresh={async () => { await refresh(); await loadCashierData(); }} navigate={navigate} isHydrating={isHydrating} loading={cashierOrdersLoading} currency={workspaceSettings.defaultCurrency || "USD"} onRelease={releaseCashierOrder} />;
  }
  return (
    <div className="page-shell dashboard-page">
      <header className="hero activity-header">
        <div>
          <h1>Tableau de bord</h1>
          <p>{new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date())}</p>
        </div>
        <div className="hero-actions">
          <div className="dashboard-currency-switch" role="group" aria-label="Devise du tableau de bord">{["USD", "CDF"].map((item) => <button key={item} type="button" className={currency === item ? "active" : ""} onClick={() => setCurrency(item)}>{item}</button>)}</div>
          <button className="secondary-button" type="button" onClick={refresh}>Rafraîchir</button>
          <button className="primary-button" type="button" onClick={() => { beginCreateInvoiceWithPreset(); navigate("/invoices"); }}>Nouvelle facture</button>
        </div>
      </header>

      <div className="page-scroll">
        {isHydrating ? <DataLoadingState label="Chargement du tableau de bord…" className="page-loading-state" /> : <>
        <section className="dashboard-summary-grid" aria-label="Synthèse financière">
          <article className="panel dashboard-financial-summary dashboard-primary-summary"><div className="dashboard-summary-top"><div><span>Recettes du jour ({currency})</span><strong>{money(dailyReceivedAmount, currency)}</strong></div></div><div className="dashboard-summary-net"><span>Net après sorties</span><strong>{money(dailyNetAmount, currency)}</strong></div></article>
          <article className="panel dashboard-financial-summary dashboard-secondary-summary"><div className="dashboard-summary-card-title">Caisse du jour ({otherCurrency})</div><div className="dashboard-secondary-breakdown"><div><span>Recettes</span><strong>{money(otherDailyReceivedAmount, otherCurrency)}</strong></div><div><span>Dépenses</span><strong>{money(otherDisbursedAmount, otherCurrency)}</strong></div><div><span>Solde net</span><strong className={otherDailyNetAmount < 0 ? "financial-overdue" : ""}>{money(otherDailyNetAmount, otherCurrency)}</strong></div></div></article>
        </section>
        <section className="activity-priorities" aria-label="Priorités financières">
          <button type="button" className="activity-priority outstanding" onClick={() => navigate("/invoices?status=open")}>
            <span>Encours à encaisser</span><strong className="financial-outstanding">{money(receivable, currency)}</strong><small>{currentInvoices.length} facture{currentInvoices.length > 1 ? "s" : ""} à suivre</small>
          </button>
          <button type="button" className="activity-priority outstanding" onClick={() => navigate("/invoices?status=open")}>
            <span>Factures ouvertes</span><strong className="financial-outstanding">{openInvoices.length}</strong><small>À suivre</small>
          </button>
          <button type="button" className="activity-priority overdue" onClick={() => navigate("/invoices?status=unpaid")}>
            <span>Factures impayées</span><strong className={unpaidAmount ? "financial-overdue" : ""}>{money(unpaidAmount, currency)}</strong><small>{openInvoices.length ? `${openInvoices.length} facture${openInvoices.length > 1 ? "s" : ""} en retard` : "Aucun retard"}</small>
          </button>
          {canManageCash && <button type="button" className="activity-priority" onClick={() => navigate("/cash")}>
            <span>Sorties / décaissements</span><strong>{money(disbursedAmount, currency)}</strong><small>{matchingDisbursements.length} sortie{matchingDisbursements.length > 1 ? "s" : ""} en {currency}</small>
          </button>}
        </section>

        <section className="activity-charts" aria-label="Analyse financière">
          <div className="panel activity-revenue-panel">
            <div className="dashboard-chart-heading"><h2>Chiffre d’affaires mensuel</h2><span>12 derniers mois</span></div>
            <div className="activity-revenue-chart">
              <div className="revenue-chart" role="img" aria-label={`Chiffre d’affaires mensuel en ${currency}`}>
                <ResponsiveContainer width="100%" height={190}>
                  <LineChart data={monthlyRevenue} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 2" />
                    <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border)" }} tickLine={false} interval={0} />
                    <YAxis hide domain={[0, maxRevenue]} />
                    <Tooltip formatter={(value) => money(value, currency)} labelFormatter={(label) => label} contentStyle={{ background: "var(--panel-strong)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--text)" }} />
                    <Line type="monotone" dataKey="value" stroke="var(--accent-color)" strokeWidth={2} dot={{ r: 3, fill: "var(--panel-strong)", stroke: "var(--accent-color)", strokeWidth: 2 }} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="panel dashboard-action-panel">
            <SectionHeader title="À traiter" />
            <div className="dashboard-action-stack">
              <div className="dashboard-action-card"><strong>{openInvoices.length ? `${openInvoices.length} facture${openInvoices.length > 1 ? "s" : ""} en attente` : "Aucune facture en attente"}</strong><p>{openInvoices.length ? `Montant restant : ${money(receivable, currency)}` : "Tous les paiements sont reçus. Créez une facture pour la prochaine vente."}</p><button className="primary-button" type="button" onClick={() => openInvoices.length ? navigate("/invoices?status=open") : (beginCreateInvoiceWithPreset(), navigate("/invoices"))}>{openInvoices.length ? "Voir les factures" : "Nouvelle facture"}</button></div>
              {canManageCash && <div className="dashboard-action-card"><strong>Caisse</strong><p>Ouvrez la caisse pour enregistrer les encaissements et les sorties du jour.</p><button className="secondary-button" type="button" onClick={() => navigate("/cash-register")}>Ouvrir la caisse</button></div>}
            </div>
          </div>
        </section>

        {overdueInvoices.length > 0 && <section className="activity-alert">
          <div><strong>{overdueInvoices.length} facture{overdueInvoices.length > 1 ? "s" : ""} en retard</strong><span>Montant restant : {money(overdueInvoices.reduce((sum, invoice) => sum + Number(invoice.balanceDue ?? invoice.total ?? 0), 0), currency)}</span></div>
          <button className="text-button" type="button" onClick={() => navigate("/invoices?status=unpaid", { state: { invoiceAction: { id: overdueInvoices[0].id, mode: "payments" } } })}>Ouvrir une facture impayée</button>
        </section>}

        <section className="panel entity-list-panel dashboard-invoices-panel">
          <SectionHeader title="Factures du jour" buttonLabel="Voir toutes les factures" onButtonClick={() => navigate("/invoices")} />
          {activityInvoices.filter((invoice) => (invoice.currency || "USD") === currency).length ? <Table className="entity-list-table dashboard-invoices-table" columns={["Numéro", "Client", "Date", "Statut", "Montant"]} rows={activityInvoices.filter((invoice) => (invoice.currency || "USD") === currency).slice(0, 5).map((invoice) => [invoice.number, clientName(invoice), formatDate(invoice.issueDate || invoice.createdAt), <span className="badge status-paid">{invoice.status === "paid" || Number(invoice.balanceDue || 0) <= 0 ? "Payée" : "À suivre"}</span>, <strong>{money(invoice.total, currency)}</strong>])} /> : <div className="empty-state">Aucune facture aujourd’hui en {currency}.</div>}
        </section>
        </>}
      </div>
      <OverlayDialog open={cashPromptOpen} title="Session de caisse" onClose={() => setCashPromptOpen(false)} topbarActions={<><button className="secondary-button" type="button" onClick={() => setCashPromptOpen(false)}>Non</button><button className="primary-button" type="button" onClick={() => { setCashPromptOpen(false); setCashOpeningOpen(true); }}>Oui, ouvrir</button></>}>
        <div className="cash-opening-intro">Aucune session de caisse n’est ouverte pour votre journée. Voulez-vous ouvrir la caisse maintenant ?</div>
      </OverlayDialog>
      <OverlayDialog open={cashOpeningOpen} title="Ouvrir une session de caisse" onClose={() => setCashOpeningOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="dashboard-cash-opening-form" disabled={cashSaving}>Ouvrir la caisse</OverlayActionButton>}>
        <form id="dashboard-cash-opening-form" className="stack-form cash-opening-form" onSubmit={confirmCashOpening}>
          <div className="cash-opening-intro">Définissez le fonds de départ et la devise de la session.</div>
          <label>Devise<select value={cashCurrency} onChange={(event) => setCashCurrency(event.target.value)}><option value="USD">USD — Dollar américain</option><option value="CDF">CDF — Franc congolais</option></select></label>
          <label>Fonds de départ ({cashCurrency})<input autoFocus type="number" min="0" step="0.01" required value={cashOpening} onChange={(event) => setCashOpening(event.target.value)} /></label>
        </form>
      </OverlayDialog>
    </div>
  );
}
