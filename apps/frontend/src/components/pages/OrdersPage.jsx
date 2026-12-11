import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { createDeliveryNote, createOrder, getClients, getOrder, getOrderOperators, getOrders, payOrder, transitionOrder, updateOrder } from "../../api";
import { useWorkspace } from "../WorkspaceProvider";
import { DataLoadingState, OverlayActionButton, OverlayDialog, OverlaySaveIcon, PaginationControls, Table, TableAction } from "../ui";
import { money, todayISO } from "../../utils/formatters";
import { buildThermalInvoiceHtml } from "../../utils/print/invoicePrintThermal";
import { buildThermalOrderHtml } from "../../utils/print/thermalTicketPrint";

const managerColumns = [["pending", "À encaisser"], ["ready", "Prêtes"], ["assigned", "Assignées"], ["processing", "En cours"], ["blocked", "Bloquées"], ["completed", "Terminées"], ["delivered", "Livrées"]];
const operatorColumns = [["assigned", "À démarrer"], ["processing", "En cours"], ["blocked", "Bloquées"], ["completed", "Terminées"]];
const priorityLabels = { low: "Basse", normal: "Normale", high: "Haute", urgent: "Urgente" };
const statusLabels = { pending: "En attente d’encaissement", ready: "Prête pour production", assigned: "Affectée", processing: "En cours", blocked: "Bloquée", completed: "Terminée", validated: "Validée", delivered: "Livrée", invoiced: "Facturée", cancelled: "Annulée" };
const actionLabels = { created: "Créée", assigned: "Affectée", unassigned: "Désaffectée", paid: "Encaissée", released: "Remise à la production", started: "Démarrée", blocked: "Bloquée", resumed: "Reprise", completed: "Terminée", validated: "Validée", delivered: "Livrée", invoiced: "Facturée", cancelled: "Annulée", status_changed: "Statut modifié", updated: "Modifiée" };
const roleLabels = { admin: "Administrateur", director: "Directeur", receptionist: "Réceptionniste", accountant: "Comptable", cashier: "Caissier", order_manager: "Gestionnaire des commandes", order_operator: "Opérateur de commande" };
const progressSteps = [["pending", "À encaisser"], ["ready", "Encaissée"], ["assigned", "À produire"], ["processing", "En cours"], ["completed", "Terminée"], ["delivered", "Livrée"]];
const progressRanks = { pending: 0, ready: 1, assigned: 2, processing: 3, blocked: 3, completed: 4, delivered: 5 };
const currencies = ["USD", "CDF"];
function blankLine() { return { description: "", quantity: "1", unit: "unité", unitPrice: "" }; }
const paymentMethodLabels = { cash: "Espèces", card: "Carte", bank_transfer: "Virement bancaire", mobile_money: "Mobile money", check: "Chèque", other: "Autre" };

function orderDateLabel(value) {
  if (!value) return { label: "—", overdue: false };
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { label: "—", overdue: false };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const target = new Date(date); target.setHours(0, 0, 0, 0);
  const diff = Math.round((target - today) / 86400000);
  if (diff === 0) return { label: "Aujourd’hui", overdue: false };
  if (diff === 1) return { label: "Demain", overdue: false };
  return { label: new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(date).replace(".", ""), overdue: diff < 0 };
}

function orderCreatedLabel(value) {
  if (!value) return "Heure indisponible";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Heure indisponible";
  const dateLabel = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(date).replace(".", "");
  const timeLabel = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(date);
  return `Créée le ${dateLabel} · ${timeLabel}`;
}

function elapsedOrderLabel(value, referenceTime) {
  const createdAt = new Date(value).getTime();
  if (!Number.isFinite(createdAt)) return "Temps écoulé indisponible";
  const elapsedMinutes = Math.max(0, Math.floor((referenceTime - createdAt) / 60000));
  if (elapsedMinutes < 1) return "Temps écoulé : moins d’une minute";
  if (elapsedMinutes < 60) return `Temps écoulé : ${elapsedMinutes} min`;
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  if (hours < 24) return `Temps écoulé : ${hours} h${minutes ? ` ${String(minutes).padStart(2, "0")}` : ""}`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return `Temps écoulé : ${days} j${remainingHours ? ` ${remainingHours} h` : ""}`;
}

function orderEventActor(event) {
  const name = event.user?.name || "Système";
  const role = event.user?.role ? roleLabels[event.user.role] || event.user.role : null;
  const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.createdAt));
  return `${name}${role ? ` · ${role}` : ""} · ${date}`;
}

function OrderOverview({ orders, isOperator, activeStatus, onStatusChange, onRefresh, loading }) {
  const counts = orders.reduce((result, order) => { result[order.status] = (result[order.status] || 0) + 1; return result; }, {});
  const tabs = [["all", "Toutes", orders.length], ...(isOperator ? [] : [["pending", "À encaisser", counts.pending || 0], ["ready", "Prêtes", counts.ready || 0]]), ["assigned", "Assignées", counts.assigned || 0], ["processing", "En cours", counts.processing || 0], ["blocked", "Bloquées", counts.blocked || 0], ["completed", "Terminées", counts.completed || 0]];
  return <div className="order-status-tabs" role="tablist" aria-label="Filtrer les commandes">{tabs.map(([status, label, count]) => <button key={status} type="button" role="tab" aria-selected={activeStatus === status} className={`order-status-tab ${status} ${activeStatus === status ? "active" : ""}`} onClick={() => onStatusChange(status)}>{label} <span>{count}</span></button>)}<button className="secondary-button small order-refresh-button" type="button" onClick={() => onRefresh(true)} disabled={loading}>{loading ? "Actualisation…" : "Actualiser"}</button></div>;
}

function PaymentDialog({ order, form, setForm, saving, onClose, onSubmit }) {
  return <OverlayDialog open={Boolean(order)} title={order ? `Encaisser ${order.number}` : "Encaisser"} onClose={onClose} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="order-payment-form" disabled={saving}>Valider l’encaissement</OverlayActionButton>}>
    {order && <form id="order-payment-form" className="stack-form invoice-form-grid" onSubmit={onSubmit}>
      <div className="invoice-form-field"><span>Client</span><strong>{order.client?.company || order.client?.displayName || order.customerName || order.customerCompany || "Client ponctuel"}</strong></div>
      <div className="invoice-form-field"><span>Total à encaisser</span><strong>{money(order.total, order.currency)}</strong></div>
      <label className="invoice-form-field">Montant reçu<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} /></label>
      <label className="invoice-form-field">Moyen de paiement<select value={form.method} onChange={(event) => setForm((current) => ({ ...current, method: event.target.value }))}><option value="cash">Espèces</option><option value="card">Carte</option><option value="bank_transfer">Virement bancaire</option><option value="mobile_money">Mobile money</option><option value="check">Chèque</option><option value="other">Autre</option></select></label>
      <label className="invoice-form-field">Référence (facultatif)<input value={form.reference} onChange={(event) => setForm((current) => ({ ...current, reference: event.target.value }))} /></label>
      <label className="invoice-form-field invoice-form-wide">Notes (facultatif)<textarea rows="3" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} /></label>
    </form>}
  </OverlayDialog>;
}

export function OrdersPage() {
  const { token, data, dataRefreshVersion, user, workspaceSettings, currentWorkspace, notifySuccess, notifyError, refresh: refreshWorkspace } = useWorkspace();
  const isManager = ["admin", "director", "receptionist", "cashier", "order_manager"].includes(user?.role);
  const isOperator = user?.role === "order_operator";
  const isCashier = user?.role === "cashier";
  const isAdmin = ["admin", "director", "cashier"].includes(user?.role);
  const canViewOrderAmount = ["admin", "director", "receptionist", "cashier"].includes(user?.role);
  const columns = isManager ? managerColumns : operatorColumns;
  const [orders, setOrders] = useState([]);
  const [operators, setOperators] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterPriority, setFilterPriority] = useState("all");
  const [filterOperator, setFilterOperator] = useState("all");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [paymentOrder, setPaymentOrder] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ amount: "", method: "cash", reference: "", notes: "" });
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [referenceTime, setReferenceTime] = useState(() => Date.now());
  const [searchParams, setSearchParams] = useSearchParams();
  const [clientSearch, setClientSearch] = useState("");
  const [clientOptions, setClientOptions] = useState([]);
  const [clientSearchLoading, setClientSearchLoading] = useState(false);
  const loadedKey = useRef("");
  const [form, setForm] = useState({ clientMode: "crm", clientId: "", manualClientName: "", manualClientEmail: "", manualClientCompany: "", issueDate: todayISO(), dueDate: todayISO(), priority: "normal", currency: currencies.includes(workspaceSettings.defaultCurrency) ? workspaceSettings.defaultCurrency : "USD", notes: "", lines: [blankLine()] });
  const orderTotal = form.lines.reduce((sum, line) => sum + Math.max(0, Number(line.quantity || 0)) * Math.max(0, Number(line.unitPrice || 0)), 0);

  useEffect(() => {
    if (!open || form.clientMode !== "crm") return undefined;
    const query = clientSearch.trim();
    if (query.length < 2) {
      setClientOptions([]);
      setClientSearchLoading(false);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setClientSearchLoading(true);
      try {
        const payload = await getClients(token, { page: 1, pageSize: 10, search: query });
        if (!cancelled) setClientOptions(payload?.items || payload || []);
      } catch {
        if (!cancelled) setClientOptions([]);
      } finally {
        if (!cancelled) setClientSearchLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, form.clientMode, clientSearch, token]);

  useEffect(() => {
    const timer = window.setInterval(() => setReferenceTime(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  function replaceOrder(updated) { if (!updated?.id) return; setOrders((current) => current.some((order) => order.id === updated.id) ? current.map((order) => order.id === updated.id ? updated : order) : [updated, ...current]); setSelectedOrder((current) => current?.id === updated.id ? updated : current); }
  async function refresh(force = false) { const key = `${token}:${currentWorkspace?.id || ""}:${user?.role || ""}:${page}:${filterStatus}:${filterPriority}:${filterOperator}:${search}`; if (!force && loadedKey.current === key) return; loadedKey.current = key; setLoading(true); try { const requests = [getOrders(token, { page, pageSize: 25, status: filterStatus !== "all" ? filterStatus : undefined, priority: filterPriority !== "all" ? filterPriority : undefined, operatorId: filterOperator !== "all" ? filterOperator : undefined, search })]; if (isManager) requests.push(getOrderOperators(token)); const [loadedOrders, loadedOperators = []] = await Promise.all(requests); setOrders(loadedOrders.items || loadedOrders); setPagination(loadedOrders.pagination || null); setOperators(loadedOperators); } catch (error) { loadedKey.current = ""; notifyError("Commandes indisponibles", error.message); } finally { setLoading(false); } }
  useEffect(() => { setOrders([]); setSelectedOrder(null); setPagination(null); loadedKey.current = ""; refresh(); if (!isManager) setOperators([]); }, [token, currentWorkspace?.id, user?.role, page, filterStatus, filterPriority, filterOperator, search, dataRefreshVersion]);
  useEffect(() => {
    if (!selectedOrder || selectedOrder.events) return undefined;
    let cancelled = false;
    getOrder(token, selectedOrder.id).then((detail) => { if (!cancelled) setSelectedOrder(detail); }).catch((error) => { if (!cancelled) notifyError("Détails indisponibles", error.message); });
    return () => { cancelled = true; };
  }, [selectedOrder?.id, selectedOrder?.events, token]);
  const filteredOrders = useMemo(() => orders.filter((order) => { const query = search.trim().toLowerCase(); const matchesSearch = !query || [order.number, order.client?.displayName, order.client?.company, ...order.lines.map((line) => line.description)].some((value) => String(value || "").toLowerCase().includes(query)); return matchesSearch && (filterStatus === "all" || order.status === filterStatus) && (filterPriority === "all" || order.priority === filterPriority) && (filterOperator === "all" || order.operator?.id === filterOperator); }), [orders, search, filterStatus, filterPriority, filterOperator]);
  function updateLine(index, key, value) { setForm((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line) })); }
  function removeLine(index) { setForm((current) => ({ ...current, lines: current.lines.filter((_line, lineIndex) => lineIndex !== index) })); }
  async function save(event) { event.preventDefault(); if (saving) return; setSaving(true); try { const created = await createOrder(token, { ...form, ...(form.clientMode === "manual" ? { clientId: "", manualClientName: form.manualClientName, manualClientEmail: form.manualClientEmail, manualClientCompany: form.manualClientCompany } : {}), lines: form.lines, managerId: user?.id }); replaceOrder(created); setOpen(false); notifySuccess("Commande créée", "La commande est en attente d’affectation."); } catch (error) { notifyError("Commande non enregistrée", error.message); } finally { setSaving(false); } }
  async function runAction(order, action, body = {}, title = "Action impossible") { try { const result = await transitionOrder(token, order.id, action, body); replaceOrder(result); return result; } catch (error) { notifyError(title, error.message); return null; } }
  async function cancelOrder(order) { if (!window.confirm(`Annuler définitivement la commande ${order.number} ?`)) return; const cancelled = await runAction(order, "cancel", {}, "Annulation impossible"); if (cancelled) notifySuccess("Commande annulée", order.number); }
  function canCancel(order) { return ["admin", "director", "cashier", "order_manager"].includes(user?.role) && ["pending", "ready", "assigned", "processing", "blocked"].includes(order.status); }
  async function assignOperator(order, operatorId) { if (order.status === "pending") { notifyError("Affectation impossible", "La commande doit être encaissée avant d’être affectée."); return; } if (["completed", "validated", "delivered", "invoiced", "cancelled"].includes(order.status)) { notifyError("Affectation verrouillée", "Cette commande est terminée ou livrée."); return; } try { replaceOrder(await updateOrder(token, order.id, { operatorId: operatorId || null })); } catch (error) { notifyError("Affectation impossible", error.message); } }
  async function blockOrder(order) { const blockedReason = window.prompt("Motif du blocage :", order.blockedReason || ""); if (blockedReason === null || !blockedReason.trim()) return; await runAction(order, "block", { blockedReason: blockedReason.trim() }, "Blocage impossible"); }
  async function resumeOrder(order) { const resumeReason = window.prompt("Motif de la reprise :", ""); if (resumeReason === null || !resumeReason.trim()) return; await runAction(order, "resume", { resumeReason: resumeReason.trim() }, "Reprise impossible"); }
  function pay(order) { setSelectedOrder(null); setPaymentOrder(order); setPaymentForm({ amount: String(order.total), method: "cash", reference: "", notes: "" }); }
  async function submitPayment(event) { event.preventDefault(); if (!paymentOrder || paymentSaving) return; setPaymentSaving(true); try { const result = await payOrder(token, paymentOrder.id, { ...paymentForm, amount: Number(paymentForm.amount) }); replaceOrder(result.order); setPaymentOrder(null); const printWindow = window.open("", "_blank", "width=420,height=800"); if (printWindow) { printWindow.document.open(); printWindow.document.write(buildThermalInvoiceHtml({ invoice: result.invoice, client: result.invoice.client || result.invoice, settings: workspaceSettings })); printWindow.document.close(); printWindow.focus(); window.setTimeout(() => { if (!printWindow.closed) printWindow.print(); }, 350); } const receiptWindow = window.open("", "_blank", "width=420,height=700"); if (receiptWindow) { const clientLabel = result.invoice.client?.company || result.invoice.client?.displayName || result.invoice.customerName || result.invoice.customerCompany || "Client"; receiptWindow.document.open(); receiptWindow.document.write(`<html><head><title>${result.receipt.number}</title><style>body{font:14px Arial;max-width:520px;margin:40px auto;color:#17202a}h1{border-bottom:2px solid #17202a;padding-bottom:12px}.amount{font-size:24px;font-weight:bold;margin:28px 0}</style></head><body><h1>REÇU DE PAIEMENT</h1><p><strong>${result.receipt.number}</strong><br>Client : ${clientLabel}<br>Facture : ${result.invoice.number}<br>Date : ${new Date(result.receipt.receivedAt).toLocaleString("fr-FR")}<br>Moyen : ${paymentMethodLabels[result.receipt.method] || result.receipt.method}</p><p class="amount">Montant reçu : ${money(result.receipt.amount, result.invoice.currency)}</p><p>Solde restant : ${money(result.receipt.balanceDue, result.invoice.currency)}</p><button onclick="window.print()">Imprimer</button></body></html>`); receiptWindow.document.close(); receiptWindow.focus(); } notifySuccess("Commande encaissée", `Facture ${result.invoice.number} · reçu ${result.receipt.number}`); } catch (error) { notifyError("Encaissement impossible", error.message); } finally { setPaymentSaving(false); } }
  async function deliver(order) { try { await createDeliveryNote(token, { ...(order.clientId ? { clientId: order.clientId } : { manualClientName: order.customerName, manualClientCompany: order.customerCompany, manualClientEmail: order.customerEmail, manualClientPhone: order.customerPhone, manualClientAddress: order.customerAddress }), orderId: order.id, currency: order.currency || "USD", issueDate: todayISO(), orderReference: order.number, notes: `Commande ${order.number}`, lines: order.lines.map((line) => ({ description: line.description, orderedQuantity: line.quantity, quantity: line.quantity, unit: line.unit, unitPrice: line.unitPrice })) }); const delivered = await runAction(order, "deliver", {}, "Livraison impossible"); if (!delivered) return; notifySuccess("Commande livrée", `Le bon de livraison de ${order.number} a été créé.`); } catch (error) { notifyError("Livraison impossible", error.message); } }
  async function deliverWithoutNote(order) { if (!window.confirm(`Livrer la commande ${order.number} sans créer de bon de livraison ?`)) return; const delivered = await runAction(order, "deliver", {}, "Livraison impossible"); if (delivered) notifySuccess("Commande livrée", `${order.number} a été livrée sans bon de livraison.`); }
  function printThermalOrder(order) {
    const printWindow = window.open("", "_blank", "width=420,height=800");
    if (!printWindow) {
      notifyError("Impression impossible", "Autorisez les fenêtres contextuelles pour imprimer le ticket.");
      return;
    }
    printWindow.document.open();
    printWindow.document.write(buildThermalOrderHtml({
      order,
      client: order.client,
      settings: workspaceSettings
    }));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => {
      if (!printWindow.closed) printWindow.print();
    }, 350);
  }
  async function openOrderDetail(order) { try { setSelectedOrder(await getOrder(token, order.id)); } catch (error) { notifyError("Détails indisponibles", error.message); } }
  function renderActions(order) {
    const canProduce = isOperator || isAdmin || user?.role === "order_manager";
    const actionProps = { iconOnly: true };
    if (isCashier && order.status === "pending") return <TableAction {...actionProps} icon="cash" label="Encaisser et facturer" onClick={() => pay(order)} />;
    if (isCashier && order.status === "ready") return <TableAction {...actionProps} icon="play" label="Remettre à la production" onClick={() => runAction(order, "release", {}, "Remise impossible")} />;
    if (canProduce && order.status === "assigned") return <TableAction {...actionProps} icon="play" label="Commencer" onClick={() => runAction(order, "start", {}, "Démarrage impossible")} />;
    if (canProduce && order.status === "processing") return <><TableAction {...actionProps} icon="check" label="Terminer" onClick={() => runAction(order, "complete", {}, "Finalisation impossible")} /><TableAction {...actionProps} icon="block" label="Bloquer" danger onClick={() => blockOrder(order)} /></>;
    if (canProduce && order.status === "blocked") return <TableAction {...actionProps} icon="play" label="Reprendre" onClick={() => resumeOrder(order)} />;
    if (!isOperator && order.status === "completed") return <><TableAction {...actionProps} icon="delivery" label="Livrer sans BL" onClick={() => deliverWithoutNote(order)} /><TableAction {...actionProps} icon="invoice" label="Créer le BL et livrer" onClick={() => deliver(order)} /></>;
    return null;
  }
  function detailActions(order) {
    const canProduce = isOperator || isAdmin || user?.role === "order_manager";
    const actionProps = { iconOnly: true };
    const cancelAction = canCancel(order)
      ? <TableAction {...actionProps} icon="cancel" label="Annuler la commande" danger onClick={() => cancelOrder(order)} />
      : null;
    if (isCashier && order.status === "pending") return <><TableAction {...actionProps} icon="cash" label="Encaisser et facturer" onClick={() => pay(order)} />{cancelAction}</>;
    if (isCashier && order.status === "ready") return <><TableAction {...actionProps} icon="play" label="Remettre à la production" onClick={() => runAction(order, "release", {}, "Remise impossible")} />{cancelAction}</>;
    if (order.status === "assigned" && canProduce) return <><TableAction {...actionProps} icon="play" label="Démarrer" onClick={() => runAction(order, "start", {}, "Démarrage impossible")} />{cancelAction}</>;
    if (order.status === "processing" && canProduce) return <><TableAction {...actionProps} icon="check" label="Terminer" onClick={() => runAction(order, "complete", {}, "Finalisation impossible")} /><TableAction {...actionProps} icon="block" label="Bloquer" onClick={() => blockOrder(order)} />{cancelAction}</>;
    if (order.status === "blocked" && canProduce) return <><TableAction {...actionProps} icon="play" label="Reprendre" onClick={() => resumeOrder(order)} />{cancelAction}</>;
    if (order.status === "completed" && !isOperator) return <><TableAction {...actionProps} icon="delivery" label="Livrer sans BL" onClick={() => deliverWithoutNote(order)} /><TableAction {...actionProps} icon="invoice" label="Créer le BL et livrer" onClick={() => deliver(order)} /></>;
    return cancelAction;
  }
  function openCreate() {
    const initialClient = data.clients.find((client) => client.id === requestedClientId) || null;
    setClientSearch(initialClient ? (initialClient.company || initialClient.displayName || `${initialClient.firstName} ${initialClient.lastName}`) : "");
    setClientOptions(initialClient ? [initialClient] : []);
    setForm({ clientMode: "crm", clientId: initialClient?.id || "", manualClientName: "", manualClientEmail: "", manualClientCompany: "", issueDate: todayISO(), dueDate: todayISO(), priority: "normal", currency: currencies.includes(workspaceSettings.defaultCurrency) ? workspaceSettings.defaultCurrency : "USD", notes: "", lines: [blankLine()] });
    setOpen(true);
  }
  const createRequested = searchParams.get("new") === "1";
  const requestedOrderId = searchParams.get("open");
  const requestedClientId = searchParams.get("clientId");
  const requestedStatus = searchParams.get("status");
  const paymentRequested = searchParams.get("pay");
  useEffect(() => {
    if (!requestedOrderId || !orders.length) return;
    const order = orders.find((item) => item.id === requestedOrderId);
    if (!order) return;
    openOrderDetail(order);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("open");
    setSearchParams(nextParams, { replace: true });
  }, [requestedOrderId, orders]);
  useEffect(() => {
    if (!requestedStatus || !["all", ...managerColumns.map(([status]) => status)].includes(requestedStatus)) return;
    setFilterStatus(requestedStatus);
  }, [requestedStatus]);
  useEffect(() => {
    if (!paymentRequested || !isCashier || !orders.length) return;
    const order = orders.find((item) => item.id === paymentRequested);
    if (!order) return;
    pay(order);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("pay");
    setSearchParams(nextParams, { replace: true });
  }, [paymentRequested, isCashier, orders]);
  useEffect(() => {
    if (!createRequested || !isManager) return;
    openCreate();
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("new");
    nextParams.delete("clientId");
    setSearchParams(nextParams, { replace: true });
  }, [createRequested, isManager]);

  return <><PaymentDialog order={paymentOrder} form={paymentForm} setForm={setPaymentForm} saving={paymentSaving} onClose={() => setPaymentOrder(null)} onSubmit={submitPayment} /><div className="page-shell workspace-page">
    <header className="orders-page-header"><div><h1>{isOperator ? "Mes commandes" : "Commandes"}</h1><p>{isOperator ? "Consultez et faites avancer les commandes qui vous sont affectées." : "De la réception à la facturation"}</p></div><div className="hero-actions">{isManager && <button className="primary-button" type="button" onClick={openCreate}>＋ Nouvelle commande</button>}</div></header>
    <div className="page-scroll"><div className="panel order-list-panel"><OrderOverview orders={orders} isOperator={isOperator} activeStatus={filterStatus} onStatusChange={setFilterStatus} onRefresh={refresh} loading={loading} /><div className="filters-panel list-filters order-filters"><div className="filters-grid"><label className="filter-field search"><span className="sr-only">Rechercher</span><input className="filter-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="N° commande, client, travail" /></label><select className="filter-select" aria-label="Filtrer par priorité" value={filterPriority} onChange={(event) => setFilterPriority(event.target.value)}><option value="all">Priorité</option>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>{isManager && <select className="filter-select" aria-label="Filtrer par opérateur" value={filterOperator} onChange={(event) => setFilterOperator(event.target.value)}><option value="all">Opérateur</option>{operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name || operator.email}</option>)}</select>}</div></div>
      {loading ? <DataLoadingState label="Chargement des commandes…" /> : <div className="entity-list-panel orders-table-panel"><Table className="entity-list-table" columns={["Commande", "Travail demandé", "Statut", ...(isManager ? ["Opérateur"] : []), "Échéance", ...(canViewOrderAmount ? ["Montant"] : [])]} rows={filteredOrders.map((order) => { const due = orderDateLabel(order.dueDate); return [<button className="order-clickable-cell" type="button" onClick={() => openOrderDetail(order)}><strong>{order.number}</strong><small>{order.client?.company || order.client?.displayName || "Client"}</small><small>{orderCreatedLabel(order.createdAt || order.issueDate)}</small><small>{elapsedOrderLabel(order.createdAt || order.issueDate, referenceTime)}</small></button>, <button className="order-clickable-cell order-table-work" type="button" onClick={() => openOrderDetail(order)}>{order.lines.map((line) => <span key={line.id}>{line.quantity} × {line.description}</span>)}{order.status === "blocked" && <small className="order-blocked-reason">{order.blockedReason || "Blocage non précisé"}</small>}</button>, <button className="order-clickable-cell" type="button" onClick={() => openOrderDetail(order)}><span className={`badge order-status-${order.status}`}>{statusLabels[order.status] || order.status}</span><span className={`order-priority ${order.priority === "urgent" ? "urgent" : ""}`}>{priorityLabels[order.priority] || "Normale"}</span></button>, ...(isManager ? [!["pending", "cancelled"].includes(order.status) ? <select className="order-table-operator" value={order.operator?.id || ""} onClick={(event) => event.stopPropagation()} onChange={(event) => assignOperator(order, event.target.value)}><option value="">Non assigné</option>{operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name || operator.email}</option>)}</select> : <span className="order-table-operator-empty">—</span>] : []), <button className={`order-clickable-cell order-due-date ${due.overdue ? "overdue" : ""}`} type="button" onClick={() => openOrderDetail(order)}>{due.label}</button>, ...(canViewOrderAmount ? [<button className="order-clickable-cell order-amount" type="button" onClick={() => openOrderDetail(order)}><strong>{money(order.total, order.currency)}</strong></button>] : [])]; })} /></div>}
      <PaginationControls pagination={pagination} onPageChange={setPage} label="commandes" />
    </div></div>
    <OverlayDialog open={open} title="Nouvelle commande" onClose={() => setOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="order-form" disabled={saving}>Créer la commande</OverlayActionButton>}><form id="order-form" className="stack-form invoice-form-grid" onSubmit={save}><div className="invoice-form-field order-client-type"><label htmlFor="order-client-mode">Type de client</label><select id="order-client-mode" value={form.clientMode} onChange={(event) => { setForm({ ...form, clientMode: event.target.value, clientId: "" }); setClientSearch(""); setClientOptions([]); }}><option value="crm">Client enregistré</option><option value="manual">Client ponctuel</option></select></div>{form.clientMode === "manual" ? <><label className="invoice-form-field">Nom du client<input required value={form.manualClientName} onChange={(event) => setForm({ ...form, manualClientName: event.target.value })} /></label><label className="invoice-form-field">Société (facultatif)<input value={form.manualClientCompany} onChange={(event) => setForm({ ...form, manualClientCompany: event.target.value })} /></label><label className="invoice-form-field">E-mail (facultatif)<input type="email" value={form.manualClientEmail} onChange={(event) => setForm({ ...form, manualClientEmail: event.target.value })} /></label></> : <div className="invoice-form-field order-client-picker"><label htmlFor="order-client-search">Client enregistré</label><input id="order-client-search" required={!form.clientId} value={clientSearch} onChange={(event) => { setClientSearch(event.target.value); setForm((current) => ({ ...current, clientId: "" })); }} placeholder="Rechercher par nom ou société" autoComplete="off" />{clientSearchLoading && <small className="overlay-hint">Recherche…</small>}{clientSearch.trim().length < 2 && !form.clientId && <small className="overlay-hint">Saisissez au moins 2 caractères.</small>}{clientSearch.trim().length >= 2 && !clientSearchLoading && !clientOptions.length && <small className="overlay-hint">Aucun client trouvé.</small>}{clientOptions.length > 0 && !form.clientId && <div className="order-client-results" role="listbox">{clientOptions.map((client) => { const label = client.company || client.displayName || `${client.firstName || ""} ${client.lastName || ""}`.trim(); return <button key={client.id} type="button" role="option" className="order-client-result" onClick={() => { setForm((current) => ({ ...current, clientId: client.id })); setClientSearch(label); setClientOptions([client]); }}>{label}<small>{client.phone || client.email || "Client enregistré"}</small></button>; })}</div>}{form.clientId && <small className="overlay-hint">Client sélectionné : {clientSearch}</small>}</div>}<label className="invoice-form-field">Date de création<input type="date" required value={form.issueDate} onChange={(event) => setForm({ ...form, issueDate: event.target.value })} /></label><label className="invoice-form-field">Date prévue<input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label><label className="invoice-form-field">Devise<select value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value })}>{currencies.map((value) => <option key={value} value={value}>{value}</option>)}</select></label><label className="invoice-form-field">Priorité<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><div className="proforma-lines invoice-form-wide"><div className="section-header"><div><h3>Travail demandé</h3></div><button className="text-button" type="button" onClick={() => setForm((current) => ({ ...current, lines: [...current.lines, blankLine()] }))}>+ Ajouter</button></div>{form.lines.map((line, index) => <div className="proforma-line" key={index}><label>Description<input required value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)} /></label><label>Qté<input required type="number" min="1" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} /></label><label>Prix unitaire<input required type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => updateLine(index, "unitPrice", event.target.value)} /></label><button className="text-button" type="button" onClick={() => removeLine(index)} disabled={form.lines.length === 1} aria-label={`Supprimer la ligne ${index + 1}`}>Supprimer</button></div>)}</div><div className="invoice-form-wide order-final-grid"><label className="invoice-form-field order-notes-field">Notes<textarea rows="3" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label><div className="order-total-row"><span>Total de la commande</span><strong>{money(orderTotal, form.currency)}</strong></div></div></form></OverlayDialog>
    <button className={`order-drawer-backdrop ${selectedOrder ? "open" : ""}`} type="button" aria-label="Fermer le détail" onClick={() => setSelectedOrder(null)} />
    {selectedOrder && <aside className="order-detail-drawer" aria-label={`Détail de la commande ${selectedOrder.number}`}><div className="order-drawer-head"><div><h2>{selectedOrder.number}</h2><p>{selectedOrder.client?.company || selectedOrder.client?.displayName || "Client"}, {money(selectedOrder.total, selectedOrder.currency)} · échéance {orderDateLabel(selectedOrder.dueDate).label}</p></div><button type="button" className="ghost-button" onClick={() => setSelectedOrder(null)} aria-label="Fermer">×</button></div><div className="order-drawer-actions">{isManager && <label className="order-assign-field"><span>Opérateur</span><select value={selectedOrder.operator?.id || ""} onChange={(event) => assignOperator(selectedOrder, event.target.value)}><option value="">Non assigné</option>{operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name || operator.email}</option>)}</select></label>}<TableAction icon="print" label="Imprimer ticket" iconOnly onClick={() => printThermalOrder(selectedOrder)} />{detailActions(selectedOrder)}</div><div className="order-progress" aria-label="Progression de la commande">{progressSteps.map(([status, label]) => <div className={`order-progress-step ${selectedOrder.status === status ? "current" : ""} ${progressRanks[selectedOrder.status] >= progressRanks[status] ? "passed" : ""}`} key={status}><span>{selectedOrder.status === status ? "●" : "○"}</span>{label}</div>)}</div><div className="order-drawer-summary"><div><span>Client</span><strong>{selectedOrder.client?.company || selectedOrder.client?.displayName || "Client"}</strong></div><div><span>Priorité</span><strong className={selectedOrder.priority === "urgent" ? "text-danger" : ""}>{priorityLabels[selectedOrder.priority] || "Normale"}</strong></div><div><span>État</span><strong>{statusLabels[selectedOrder.status] || selectedOrder.status}</strong></div>{canViewOrderAmount && <div><span>Montant</span><strong>{money(selectedOrder.total, selectedOrder.currency)}</strong></div>}</div><h3>Travail demandé</h3><ul className="order-drawer-lines">{selectedOrder.lines.map((line) => <li key={line.id}>{line.quantity} × {line.description}</li>)}</ul>{selectedOrder.blockedReason && <p className="order-blocked-reason">Blocage : {selectedOrder.blockedReason}</p>}<h3>Historique</h3><div className="order-history">{selectedOrder.events?.length ? selectedOrder.events.map((event) => <div className="order-history-item" key={event.id}><strong>{actionLabels[event.action] || event.action}</strong><span>{orderEventActor(event)}</span>{event.note && !(event.action === "created" && event.note.startsWith("Créée par ")) && <small>{event.note}</small>}</div>) : <p className="text-muted">Aucun historique disponible.</p>}</div></aside>}
  </div></>;
}
