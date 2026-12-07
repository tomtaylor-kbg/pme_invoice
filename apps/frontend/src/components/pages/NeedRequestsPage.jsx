import { useEffect, useMemo, useState } from "react";
import { createNeedRequest, deleteNeedRequest, getNeedRequests, rejectNeedRequest, submitNeedRequest, updateNeedRequest, validateNeedRequest } from "../../api";
import { useWorkspace } from "../WorkspaceProvider";
import { CashSubtabs, DataLoadingState, OverlayActionButton, OverlayDialog, OverlaySaveIcon, Table, TableAction } from "../ui";
import { money, todayISO } from "../../utils/formatters";
import { buildNeedRequestPrintHtml } from "../../utils/print/needRequestPrint";

const statusLabels = { draft: "Brouillon", submitted: "Soumis", disbursed: "Décaissement effectué", rejected: "Rejeté" };
const priorityLabels = { low: "Basse", normal: "Normale", high: "Haute", urgent: "Urgente" };
const categoryLabels = { achats: "Achats et fournitures", transport: "Transport", salaires: "Salaires et avances", loyer: "Loyer et charges", entretien: "Entretien", autre: "Autre" };
function emptyLine() { return { description: "", quantity: "1", unit: "unité", unitPrice: "" }; }

export function NeedRequestsPage() {
  const { token, dataRefreshVersion, user, data, workspaceSettings, notifySuccess, notifyError } = useWorkspace();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ department: "", category: "achats", purpose: "", issueDate: todayISO(), priority: "normal", currency: workspaceSettings.defaultCurrency || "USD", notes: "", lines: [emptyLine()] });
  const [filter, setFilter] = useState("all");
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  async function refresh() { setLoading(true); try { setRecords(await getNeedRequests(token)); } catch (error) { notifyError("États de besoins indisponibles", error.message); } finally { setLoading(false); } }
  useEffect(() => { refresh(); }, [token, dataRefreshVersion]);
  const filtered = useMemo(() => records.filter((record) => (user?.role !== "director" || ["submitted", "rejected", "disbursed"].includes(record.status)) && (filter === "all" || record.status === filter)), [records, filter, user?.role]);
  const total = form.lines.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.unitPrice || 0), 0);
  function updateLine(index, key, value) { setForm((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line) })); }
  function resetForm() { setForm({ department: "", category: "achats", purpose: "", issueDate: todayISO(), priority: "normal", currency: workspaceSettings.defaultCurrency || "USD", notes: "", lines: [emptyLine()] }); }
  function beginCreate() { setSelected(null); resetForm(); setOpen(true); }
  function beginEdit(record) { setSelected(record); setForm({ department: record.department, category: record.category || "achats", purpose: record.purpose, issueDate: record.issueDate.slice(0, 10), priority: record.priority || "normal", currency: record.currency || "USD", notes: record.notes || "", lines: record.lines.map((line) => ({ description: line.description, quantity: String(line.quantity), unit: line.unit || "unité", unitPrice: String(line.unitPrice) })) }); setOpen(true); }
  async function save(event) { event.preventDefault(); if (saving) return; setSaving(true); try { const saved = selected ? await updateNeedRequest(token, selected.id, form) : await createNeedRequest(token, form); setRecords((current) => selected ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]); setOpen(false); setSelected(null); notifySuccess(selected ? "État modifié" : "État de besoins créé", "Il est enregistré comme brouillon."); } catch (error) { notifyError("Enregistrement impossible", error.message); } finally { setSaving(false); } }
  async function remove(record) { if (!window.confirm(`Supprimer l’état ${record.number} ?`)) return; try { await deleteNeedRequest(token, record.id); setRecords((current) => current.filter((item) => item.id !== record.id)); notifySuccess("État supprimé", record.number); } catch (error) { notifyError("Suppression impossible", error.message); } }
  function print(record) { const printWindow = window.open("", "_blank"); if (!printWindow) { notifyError("Impression impossible", "Autorisez les fenêtres contextuelles."); return; } const director = user?.role === "director" ? user : (data.users || []).find((item) => item.role === "director") || null; printWindow.document.open(); printWindow.document.write(buildNeedRequestPrintHtml({ record, director, settings: workspaceSettings })); printWindow.document.close(); printWindow.focus(); window.setTimeout(() => { if (!printWindow.closed) printWindow.print(); }, 250); }
  async function action(record, type) {
    try {
      let updated;
      if (type === "submit") updated = await submitNeedRequest(token, record.id);
      if (type === "validate") updated = await validateNeedRequest(token, record.id);
      if (type === "reject") { setRejectTarget(record); setRejectReason(record.rejectedReason || ""); return; }
      setRecords((current) => current.map((item) => item.id === record.id ? updated : item));
      notifySuccess(type === "validate" ? "Décaissement effectué" : type === "reject" ? "État rejeté" : "État soumis", updated.cashDisbursement ? `Bon ${updated.cashDisbursement.number}` : updated.number);
    } catch (error) { notifyError("Action impossible", error.message); }
  }
  async function confirmReject(event) {
    event.preventDefault();
    if (!rejectTarget || !rejectReason.trim()) return;
    try {
      const updated = await rejectNeedRequest(token, rejectTarget.id, rejectReason.trim());
      setRecords((current) => current.map((item) => item.id === updated.id ? updated : item));
      setRejectTarget(null);
      setRejectReason("");
      notifySuccess("État rejeté", updated.number);
    } catch (error) {
      notifyError("Rejet impossible", error.message);
    }
  }
  return <div className="page-shell cash-page">
    <CashSubtabs />
    <header className="hero list-page-header"><div><span className="eyebrow">Achats et dépenses</span><h1>États de besoins</h1><p>Le caissier établit le besoin ; seul le Directeur peut le valider et le décaisser.</p></div><div className="hero-actions"><button className="secondary-button" type="button" onClick={refresh} disabled={loading}>{loading ? "Actualisation…" : "Actualiser"}</button>{user?.role !== "director" && <button className="primary-button list-action-button" type="button" onClick={beginCreate}>Nouvel état de besoins</button>}</div></header>
    <div className="page-scroll"><section className="list-view-content"><div className="filters-panel list-filters"><label className="filter-field">Statut<select className="filter-select" value={filter} onChange={(event) => setFilter(event.target.value)}>{user?.role !== "director" && <option value="all">Tous les statuts</option>}{(user?.role === "director" ? [["submitted", statusLabels.submitted], ["rejected", statusLabels.rejected], ["disbursed", statusLabels.disbursed]] : Object.entries(statusLabels)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><div className="cash-total-line"><span>{filtered.length} état{filtered.length === 1 ? "" : "s"}</span></div></div>{loading ? <DataLoadingState label="Chargement des états de besoins…" /> : filtered.length ? <div className="panel entity-list-panel"><Table columns={["N°", "Date", "Service demandeur / bénéficiaire", "Catégorie", "Motif de sortie", "Montant", "Statut", "Actions"]} rows={filtered.map((record) => [<strong>{record.number}</strong>, record.issueDate.slice(0, 10), record.department, categoryLabels[record.category] || record.category, <span className="need-request-purpose">{record.purpose}{record.status === "rejected" && record.rejectedReason && <small className="need-request-rejection-reason">Motif du rejet : {record.rejectedReason}</small>}</span>, <strong>{money(record.total, record.currency)}</strong>, <span className={`badge status-${record.status}`}>{statusLabels[record.status] || record.status}</span>, <div className="table-row-actions"><TableAction icon="print" label="Imprimer" onClick={() => print(record)} />{["draft", "rejected"].includes(record.status) && user?.role !== "director" && <TableAction icon="edit" label={record.status === "rejected" ? "Corriger" : "Modifier"} onClick={() => beginEdit(record)} />}{record.status === "draft" && <><TableAction icon="delete" label="Supprimer" danger onClick={() => remove(record)} /><TableAction icon="play" label="Soumettre" onClick={() => action(record, "submit")} /> </>}{record.status === "submitted" && user?.role === "director" && <><TableAction icon="check" label="Valider et décaisser" onClick={() => action(record, "validate")} /><TableAction icon="block" label="Rejeter" danger onClick={() => action(record, "reject")} /></>}{record.cashDisbursement && <small>Bon : {record.cashDisbursement.number}</small>}</div>])} /></div> : <div className="empty-card-state">Aucun état de besoins à afficher.</div>}</section></div>
    <OverlayDialog open={open} title={selected ? `Modifier ${selected.number}` : "Nouvel état de besoins"} onClose={() => { setOpen(false); setSelected(null); }} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="need-request-form" disabled={saving}>{selected ? "Enregistrer" : "Créer l’état"}</OverlayActionButton>}><form id="need-request-form" className="stack-form invoice-form-grid" onSubmit={save}><label className="invoice-form-field">Service demandeur / bénéficiaire<input required maxLength="120" value={form.department} onChange={(event) => setForm({ ...form, department: event.target.value })} /></label><label className="invoice-form-field">Date<input type="date" required value={form.issueDate} onChange={(event) => setForm({ ...form, issueDate: event.target.value })} /></label><label className="invoice-form-field">Catégorie<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="invoice-form-field invoice-form-wide">Motif de sortie<input required maxLength="240" value={form.purpose} onChange={(event) => setForm({ ...form, purpose: event.target.value })} /></label><label className="invoice-form-field">Priorité<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="invoice-form-field">Devise<select value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value })}><option>USD</option><option>CDF</option></select></label><div className="proforma-lines invoice-form-wide"><div className="section-header"><h3>Liste des besoins</h3><button className="text-button" type="button" onClick={() => setForm((current) => ({ ...current, lines: [...current.lines, emptyLine()] }))}>+ Ajouter</button></div>{form.lines.map((line, index) => <div className="proforma-line" key={index}><label>Désignation<input required value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)} /></label><label>Qté<input required type="number" min="1" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} /></label><label>Prix unitaire<input required type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => updateLine(index, "unitPrice", event.target.value)} /></label></div>)}<strong>Total général : {money(total, form.currency)}</strong></div><label className="invoice-form-field invoice-form-wide">Observations<textarea rows="3" maxLength="1000" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label></form></OverlayDialog>
    <OverlayDialog open={Boolean(rejectTarget)} title="Rejeter l’état de besoins" onClose={() => { setRejectTarget(null); setRejectReason(""); }} topbarActions={<><button className="secondary-button" type="button" onClick={() => { setRejectTarget(null); setRejectReason(""); }}>Annuler</button><button className="danger-button" type="submit" form="reject-need-request-form" disabled={!rejectReason.trim()}>Rejeter</button></>}><form id="reject-need-request-form" className="stack-form" onSubmit={confirmReject}><p className="dialog-note">Indiquez le motif du rejet. Le demandeur pourra le consulter.</p><label>Motif du rejet<textarea required autoFocus rows="5" maxLength="1000" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="Précisez le motif du rejet" /></label></form></OverlayDialog>
    </div>;
}
