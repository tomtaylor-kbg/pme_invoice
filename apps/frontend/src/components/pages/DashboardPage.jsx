import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../WorkspaceProvider";
import { DataLoadingState, OverlayActionButton, OverlayDialog, OverlaySaveIcon, SectionHeader, Table } from "../ui";
import { buildMonthlyRevenueSeries, formatDate, money } from "../../utils/formatters";
import { getActiveCashSession, getOrders, openCashSession } from "../../api";

function clientName(invoice) {
  const client = invoice.client || {};
  return client.company || [client.firstName, client.lastName].filter(Boolean).join(" ") || "Client";
}

function ReceptionistDashboard({ orders, refresh, navigate, isHydrating, loading }) {
  const statuses = orders.reduce((result, order) => ({ ...result, [order.status]: Number(result[order.status] || 0) + 1 }), {});
  const latestOrders = [...orders].sort((left, right) => new Date(right.createdAt || right.issueDate) - new Date(left.createdAt || left.issueDate)).slice(0, 6);
  const orderStatusLabels = { pending: "À encaisser", ready: "Encaissée", assigned: "Affectée", processing: "En production", blocked: "Bloquée", completed: "Terminée", delivered: "Livrée", cancelled: "Annulée" };
  const total = Object.entries(statuses).filter(([status]) => status !== "cancelled").reduce((sum, [, count]) => sum + Number(count || 0), 0);
  const pending = Number(statuses.pending || 0);
  const active = ["ready", "assigned", "processing", "blocked"].reduce((sum, status) => sum + Number(statuses[status] || 0), 0);
  const processing = Number(statuses.processing || 0) + Number(statuses.blocked || 0);
  const completed = Number(statuses.completed || 0);
  const delivered = Number(statuses.delivered || 0);

  return <div className="page-shell dashboard-page receptionist-dashboard">
    <header className="hero activity-header">
      <div><span className="eyebrow">Réception</span><h1>Suivi des commandes</h1><p>Vue globale de l’activité et de l’avancement des travaux.</p></div>
      <div className="hero-actions"><button className="secondary-button" type="button" onClick={refresh}>Rafraîchir</button><button className="primary-button" type="button" onClick={() => navigate("/orders?new=1")}>Nouvelle commande</button></div>
    </header>
    <div className="page-scroll">
      {isHydrating || loading ? <DataLoadingState label="Chargement du suivi des commandes…" className="page-loading-state" /> : <>
        <section className="receptionist-order-summary" aria-label="Indicateurs des commandes">
          <article className="panel receptionist-order-card"><span>Total commandes</span><strong>{total}</strong><small>Toutes les commandes actives</small></article>
          <article className="panel receptionist-order-card pending"><span>À encaisser</span><strong>{pending}</strong><small>En attente de paiement</small></article>
          <article className="panel receptionist-order-card processing"><span>En cours</span><strong>{processing}</strong><small>En production ou bloquées</small></article>
          <article className="panel receptionist-order-card completed"><span>Terminées</span><strong>{completed}</strong><small>Prêtes pour livraison</small></article>
          <article className="panel receptionist-order-card delivered"><span>Livrées</span><strong>{delivered}</strong><small>Commandes clôturées</small></article>
        </section>
        <section className="panel receptionist-order-followup">
          <SectionHeader title="État du parcours" buttonLabel="Voir les commandes" onButtonClick={() => navigate("/orders")} />
          <div className="receptionist-order-steps">
            <div><span>À encaisser</span><strong>{pending}</strong></div>
            <div><span>Encaissées / à produire</span><strong>{Number(statuses.ready || 0)}</strong></div>
            <div><span>Affectées</span><strong>{Number(statuses.assigned || 0)}</strong></div>
            <div><span>En production</span><strong>{processing}</strong></div>
            <div><span>Terminées</span><strong>{completed}</strong></div>
          </div>
          <p className="receptionist-order-note">Utilisez cette vue pour repérer rapidement les commandes qui attendent un encaissement ou qui nécessitent un suivi auprès de la production.</p>
        </section>
        <section className="panel entity-list-panel receptionist-latest-orders">
          <SectionHeader title="Dernières commandes" buttonLabel="Voir toutes les commandes" onButtonClick={() => navigate("/orders")} />
          {latestOrders.length ? <Table className="entity-list-table" columns={["Commande", "Client", "Travail demandé", "Statut", "Échéance"]} rows={latestOrders.map((order) => [
            <div className="table-primary-cell"><strong>{order.number}</strong><small>{formatDate(order.createdAt || order.issueDate)}</small></div>,
            order.client?.company || order.client?.displayName || order.customerName || order.customerCompany || "Client ponctuel",
            order.lines?.map((line) => `${line.quantity} × ${line.description}`).join(", ") || "—",
            <span className={`badge order-status-${order.status}`}>{orderStatusLabels[order.status] || order.status}</span>,
            order.dueDate ? formatDate(order.dueDate) : "—"
          ])} /> : <div className="empty-state">Aucune commande récente.</div>}
        </section>
      </>}
    </div>
  </div>;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { token, data, refresh, beginCreateInvoiceWithPreset, workspaceSettings, user, isHydrating } = useWorkspace();
  const canManageCash = ["admin", "director", "cashier"].includes(user?.role);
  const canBePromptedToOpenCash = ["admin", "director", "cashier"].includes(user?.role);
  const invoices = data.invoices || [];
  const currencies = [...new Set([workspaceSettings.defaultCurrency, "USD", "CDF", ...invoices.map((invoice) => invoice.currency)].filter(Boolean))];
  const [currency, setCurrency] = useState(workspaceSettings.defaultCurrency || currencies[0] || "EUR");
  const [cashPromptOpen, setCashPromptOpen] = useState(false);
  const [cashOpeningOpen, setCashOpeningOpen] = useState(false);
  const [cashOpening, setCashOpening] = useState("");
  const [cashCurrency, setCashCurrency] = useState(workspaceSettings.defaultCurrency || "EUR");
  const [cashSaving, setCashSaving] = useState(false);
  const [receptionOrders, setReceptionOrders] = useState([]);
  const [receptionOrdersLoading, setReceptionOrdersLoading] = useState(false);
  const disbursements = data.cashDisbursements || [];
  const matchingInvoices = invoices.filter((invoice) => (invoice.currency || "EUR") === currency);
  const activityInvoices = data.recentInvoices || [];
  const matchingDisbursements = disbursements.filter((record) => (record.currency || "EUR") === currency);
  const disbursedAmount = matchingDisbursements.reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const otherCurrency = currency === "USD" ? "CDF" : "USD";
  const otherDisbursements = disbursements.filter((record) => (record.currency || "EUR") === otherCurrency);
  const otherDisbursedAmount = otherDisbursements.reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const monthlyRevenue = buildMonthlyRevenueSeries(matchingInvoices, 12);
  const maxRevenue = Math.max(...monthlyRevenue.map((point) => point.value), 1);
  const chartPoints = monthlyRevenue.map((point, index) => ({
    ...point,
    x: monthlyRevenue.length === 1 ? 50 : index / (monthlyRevenue.length - 1) * 100,
    y: 92 - point.value / maxRevenue * 78
  }));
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
    return <ReceptionistDashboard orders={receptionOrders} refresh={async () => { await refresh(); await loadReceptionOrders(); }} navigate={navigate} isHydrating={isHydrating} loading={receptionOrdersLoading} />;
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
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Chiffre d’affaires mensuel en ${currency}`}>
                <line x1="0" y1="92" x2="100" y2="92" className="revenue-axis" />
                <line x1="0" y1="53" x2="100" y2="53" className="revenue-grid-line" />
                <line x1="0" y1="14" x2="100" y2="14" className="revenue-grid-line" />
                <polyline points={chartPoints.map((point) => `${point.x},${point.y}`).join(" ")} className="revenue-line" />
                {chartPoints.map((point) => <circle key={point.key} cx={point.x} cy={point.y} r="1.4" className="revenue-point"><title>{`${point.label}: ${money(point.value, currency)}`}</title></circle>)}
              </svg>
              <div className="activity-revenue-labels">
                {chartPoints.map((point) => <span key={point.key} title={money(point.value, currency)}>{point.label}</span>)}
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
          {activityInvoices.filter((invoice) => (invoice.currency || "EUR") === currency).length ? <Table className="entity-list-table dashboard-invoices-table" columns={["Numéro", "Client", "Date", "Statut", "Montant"]} rows={activityInvoices.filter((invoice) => (invoice.currency || "EUR") === currency).slice(0, 5).map((invoice) => [invoice.number, clientName(invoice), formatDate(invoice.issueDate || invoice.createdAt), <span className="badge status-paid">{invoice.status === "paid" || Number(invoice.balanceDue || 0) <= 0 ? "Payée" : "À suivre"}</span>, <strong>{money(invoice.total, currency)}</strong>])} /> : <div className="empty-state">Aucune facture aujourd’hui en {currency}.</div>}
        </section>
        </>}
      </div>
      <OverlayDialog open={cashPromptOpen} title="Session de caisse" onClose={() => setCashPromptOpen(false)} topbarActions={<><button className="secondary-button" type="button" onClick={() => setCashPromptOpen(false)}>Non</button><button className="primary-button" type="button" onClick={() => { setCashPromptOpen(false); setCashOpeningOpen(true); }}>Oui, ouvrir</button></>}>
        <div className="cash-opening-intro">Aucune session de caisse n’est ouverte pour votre journée. Voulez-vous ouvrir la caisse maintenant ?</div>
      </OverlayDialog>
      <OverlayDialog open={cashOpeningOpen} title="Ouvrir une session de caisse" onClose={() => setCashOpeningOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="dashboard-cash-opening-form" disabled={cashSaving}>Ouvrir la caisse</OverlayActionButton>}>
        <form id="dashboard-cash-opening-form" className="stack-form cash-opening-form" onSubmit={confirmCashOpening}>
          <div className="cash-opening-intro">Définissez le fonds de départ et la devise de la session.</div>
          <label>Devise<select value={cashCurrency} onChange={(event) => setCashCurrency(event.target.value)}><option value="EUR">EUR — Euro</option><option value="USD">USD — Dollar américain</option><option value="CDF">CDF — Franc congolais</option></select></label>
          <label>Fonds de départ ({cashCurrency})<input autoFocus type="number" min="0" step="0.01" required value={cashOpening} onChange={(event) => setCashOpening(event.target.value)} /></label>
        </form>
      </OverlayDialog>
    </div>
  );
}
