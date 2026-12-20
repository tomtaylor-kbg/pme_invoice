import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { createNeedRequest, formatAmount, getNeedRequests, getUserFacingError, listItems, rejectNeedRequest, submitNeedRequest, updateNeedRequest, validateNeedRequest } from "../api";
import { ListRow, Loading } from "../components/Common";
import { ConfirmationModal } from "../components/ConfirmationModal";
import { NeedRequestDetailScreen } from "./NeedRequestDetailScreen";
import { useThemeStyles } from "../styles";

const statusLabels = { draft: "Brouillon", submitted: "Soumis", rejected: "Rejeté", disbursed: "Décaissement effectué" };
const categories = [["achats", "Achats"], ["transport", "Transport"], ["salaires", "Salaires"], ["loyer", "Loyer"], ["entretien", "Entretien"], ["autre", "Autre"]];
const priorities = [["low", "Basse"], ["normal", "Normale"], ["high", "Haute"], ["urgent", "Urgente"]];

function todayISO() { return new Date().toISOString().slice(0, 10); }
function emptyForm(currency = "USD") { return { department: "", category: "achats", purpose: "", issueDate: todayISO(), priority: "normal", currency, notes: "", lines: [{ description: "", quantity: "1", unit: "unité", unitPrice: "" }] }; }
function isLineComplete(line) { return Boolean(line.description?.trim() && line.quantity && Number(line.quantity) > 0 && line.unitPrice && Number(line.unitPrice) >= 0); }

export function NeedRequestsScreen({ apiUrl, token, role, onPendingCountChange, notificationNeedRequestId, onNotificationHandled }) {
  const styles = useThemeStyles();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detailRecord, setDetailRecord] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [form, setForm] = useState(emptyForm());
  const [confirmation, setConfirmation] = useState(null);
  const handledNotificationId = useRef("");
  const canCreate = ["admin", "cashier"].includes(role);
  const canValidate = role === "director";
  const canAccess = ["admin", "director", "cashier"].includes(role);

  const refresh = useCallback(async () => {
    if (!canAccess) {
      setLoading(false);
      setLoadError(true);
      return;
    }
    setLoading(true);
    try { setRecords(listItems(await getNeedRequests(apiUrl, token))); setError(""); setLoadError(false); }
    catch (requestError) { setError(getUserFacingError(requestError)); setLoadError(true); }
    finally { setLoading(false); }
  }, [apiUrl, token, canAccess]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const id = notificationNeedRequestId ? String(notificationNeedRequestId) : "";
    if (!id) {
      handledNotificationId.current = "";
      return;
    }
    if (loading || handledNotificationId.current === id) return;
    const record = records.find((item) => String(item.id) === id);
    handledNotificationId.current = id;
    if (record) {
      setError("");
      setDetailRecord(record);
    } else {
      setError("État de besoins introuvable ou inaccessible.");
    }
    onNotificationHandled?.();
  }, [notificationNeedRequestId, loading, records, onNotificationHandled]);
  useEffect(() => {
    onPendingCountChange?.(records.filter((record) => record.status === "submitted").length);
  }, [onPendingCountChange, records]);

  const visibleRecords = useMemo(
    () => records.filter((record) => statusFilter === "all" || record.status === statusFilter),
    [records, statusFilter],
  );

  function openCreate() { setEditing(null); setForm(emptyForm()); setEditorOpen(true); }
  function openEdit(record) {
    setEditing(record);
    setForm({ department: record.department, category: record.category || "achats", purpose: record.purpose, issueDate: record.issueDate.slice(0, 10), priority: record.priority || "normal", currency: record.currency || "USD", notes: record.notes || "", lines: (record.lines || []).map((line) => ({ description: line.description, quantity: String(line.quantity), unit: line.unit || "unité", unitPrice: String(line.unitPrice) })) });
    setEditorOpen(true);
  }
  function updateField(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  function updateLine(index, key, value) { setForm((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line) })); }
  function addLine() {
    if (!form.lines.every(isLineComplete)) {
      setError("Terminez la ligne de dépense avant d’en ajouter une autre.");
      return;
    }
    setForm((current) => ({ ...current, lines: [...current.lines, { description: "", quantity: "1", unit: "unité", unitPrice: "" }] }));
    setError("");
  }
  function removeLine(index) { setForm((current) => current.lines.length <= 1 ? current : { ...current, lines: current.lines.filter((_, lineIndex) => lineIndex !== index) }); }

  async function save() {
    if (!form.department.trim() || !form.purpose.trim() || form.lines.some((line) => !isLineComplete(line))) return setError("Renseignez le service, le motif et chaque ligne de dépense.");
    try {
      const saved = editing ? await updateNeedRequest(apiUrl, token, editing.id, form) : await createNeedRequest(apiUrl, token, form);
      setRecords((current) => editing ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]);
      if (detailRecord && saved.id === detailRecord.id) setDetailRecord(saved);
      setEditorOpen(false);
      setError("");
    } catch (requestError) { setError(getUserFacingError(requestError)); }
  }

  async function action(record, type, openDetail = false) {
    const label = type === "submit" ? "Soumettre cet état de besoins ?" : type === "validate" ? "Valider et déclencher le décaissement ?" : "Rejeter cet état de besoins ?";
    setConfirmation({
      title: "Confirmation",
      message: label,
      destructive: type === "reject",
      onConfirm: async () => {
      try {
        const updated = type === "submit" ? await submitNeedRequest(apiUrl, token, record.id) : type === "validate" ? await validateNeedRequest(apiUrl, token, record.id) : await rejectNeedRequest(apiUrl, token, record.id, "Rejeté depuis l’application mobile");
        setRecords((current) => current.map((item) => item.id === updated.id ? updated : item));
        if (openDetail) setDetailRecord(updated);
        return true;
      } catch (requestError) { setError(getUserFacingError(requestError)); return false; }
      },
    });
  }

  const confirmationModal = <ConfirmationModal visible={Boolean(confirmation)} title={confirmation?.title} message={confirmation?.message} destructive={confirmation?.destructive} onCancel={() => setConfirmation(null)} onConfirm={confirmation?.onConfirm} />;

  if (loading) return <Loading />;
  if (detailRecord) return <>{confirmationModal}<NeedRequestDetailScreen record={detailRecord} role={role} error={error} onBack={() => { setDetailRecord(null); setError(""); }} onEdit={() => { setDetailRecord(null); openEdit(detailRecord); }} onAction={(type) => { setError(""); return action(detailRecord, type, true); }} /></>;
  return <ScrollView contentContainerStyle={styles.content}>
    {canCreate ? <Pressable style={styles.primary} onPress={openCreate}><Text style={styles.primaryText}>Nouvel état de besoins</Text></Pressable> : null}
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.currencyFilters} accessibilityRole="tablist">
      {[['all', 'Tous'], ['draft', 'Brouillons'], ['submitted', 'À valider'], ['rejected', 'Rejetés'], ['disbursed', 'Décaissements']].filter(([value]) => role !== "director" || ["all", "submitted", "rejected", "disbursed"].includes(value)).map(([value, label]) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: statusFilter === value }} style={[styles.currencyFilter, statusFilter === value && styles.currencyFilterActive]} onPress={() => setStatusFilter(value)}><Text style={[styles.currencyFilterText, statusFilter === value && styles.currencyFilterTextActive]}>{label}</Text></Pressable>)}
    </ScrollView>
    {!loadError && visibleRecords.length ? visibleRecords.map((record) => <View key={record.id} style={styles.needRequestCard}>
      <ListRow title={record.number} subtitle={`${record.department} · ${record.issueDate.slice(0, 10)}`} meta={record.purpose} right={<View style={styles.needRequestRowRight}><Text style={styles.rowAmount}>{formatAmount(record.total, record.currency || "USD")}</Text><Ionicons name="chevron-forward" size={18} color="#2563eb" /></View>} onPress={() => { setError(""); setDetailRecord(record); }} style={styles.needRequestRow} />
      <Text style={styles.statusPill}>{statusLabels[record.status] || record.status}</Text>
      {record.rejectedReason ? <Text style={styles.error}>{record.rejectedReason}</Text> : null}
      <View style={styles.detailActions}>
        {canCreate && ["draft", "rejected"].includes(record.status) ? <Pressable style={styles.detailActionSecondary} onPress={() => openEdit(record)}><Text style={styles.detailActionSecondaryText}>Modifier</Text></Pressable> : null}
        {canCreate && ["draft", "rejected"].includes(record.status) ? <Pressable style={styles.detailActionPrimary} onPress={() => action(record, "submit")}><Text style={styles.detailActionPrimaryText}>Soumettre</Text></Pressable> : null}
        {canValidate && record.status === "submitted" ? <><Pressable style={styles.detailActionSecondary} onPress={() => action(record, "reject")}><Text style={styles.detailActionSecondaryText}>Rejeter</Text></Pressable><Pressable style={styles.detailActionPrimary} onPress={() => action(record, "validate")}><Text style={styles.detailActionPrimaryText}>Valider et décaisser</Text></Pressable></> : null}
      </View>
    </View>) : !loadError ? <Text style={styles.muted}>Aucun état de besoins pour ce filtre.</Text> : null}
    {confirmationModal}
    <Modal visible={editorOpen} transparent animationType="slide" onRequestClose={() => setEditorOpen(false)}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard}><ScrollView contentContainerStyle={styles.modalContent}>
        <Text style={styles.modalTitle}>{editing ? "Modifier l’état de besoins" : "Nouvel état de besoins"}</Text>
        <Text style={styles.settingsLabel}>Service demandeur</Text><TextInput style={styles.input} value={form.department} onChangeText={(value) => updateField("department", value)} placeholder="Ex. Administration" />
        <Text style={styles.settingsLabel}>Date du besoin</Text><TextInput style={styles.input} value={form.issueDate} onChangeText={(value) => updateField("issueDate", value)} placeholder="AAAA-MM-JJ" />
        <Text style={styles.settingsLabel}>Motif</Text><TextInput style={styles.input} value={form.purpose} onChangeText={(value) => updateField("purpose", value)} placeholder="Objet de la dépense" />
        <Text style={styles.settingsLabel}>Catégorie</Text><View style={styles.categoryFilters}>{categories.map(([value, label]) => <Pressable key={value} style={[styles.preferenceButton, form.category === value && styles.tabActive]} onPress={() => updateField("category", value)}><Text style={styles.preferenceButtonText}>{label}</Text></Pressable>)}</View>
        <Text style={styles.settingsLabel}>Priorité</Text><View style={styles.categoryFilters}>{priorities.map(([value, label]) => <Pressable key={value} style={[styles.preferenceButton, form.priority === value && styles.tabActive]} onPress={() => updateField("priority", value)}><Text style={styles.preferenceButtonText}>{label}</Text></Pressable>)}</View>
        <Text style={styles.settingsLabel}>Devise</Text><View style={styles.currencyFilters}>{["USD", "CDF"].map((value) => <Pressable key={value} style={[styles.preferenceButton, form.currency === value && styles.tabActive]} onPress={() => updateField("currency", value)}><Text style={styles.preferenceButtonText}>{value}</Text></Pressable>)}</View>
        <Text style={styles.settingsLabel}>Dépenses</Text>{form.lines.map((line, index) => <View key={index} style={styles.needRequestFormLine}><TextInput style={styles.input} value={line.description} onChangeText={(value) => updateLine(index, "description", value)} placeholder="Désignation" /><View style={styles.needRequestLineFields}><TextInput style={[styles.input, styles.needRequestQuantity]} keyboardType="decimal-pad" value={line.quantity} onChangeText={(value) => updateLine(index, "quantity", value)} placeholder="Qté" /><TextInput style={[styles.input, styles.needRequestUnit]} value={line.unit} onChangeText={(value) => updateLine(index, "unit", value)} placeholder="Unité" /><TextInput style={[styles.input, styles.needRequestPrice]} keyboardType="decimal-pad" value={line.unitPrice} onChangeText={(value) => updateLine(index, "unitPrice", value)} placeholder={`Prix en ${form.currency}`} /></View>{form.lines.length > 1 ? <Pressable style={styles.backButton} onPress={() => removeLine(index)}><Text style={styles.backText}>Supprimer cette ligne</Text></Pressable> : null}</View>)}<Pressable style={[styles.secondary, !form.lines.every(isLineComplete) && styles.disabledButton]} disabled={!form.lines.every(isLineComplete)} onPress={addLine}><Text style={styles.secondaryText}>Ajouter une ligne</Text></Pressable>
        <Text style={styles.settingsLabel}>Observations</Text><TextInput style={[styles.input, styles.needRequestNotes]} multiline value={form.notes} onChangeText={(value) => updateField("notes", value)} placeholder="Informations complémentaires" />
        <View style={styles.modalActions}><Pressable style={styles.modalCancel} onPress={() => setEditorOpen(false)}><Text style={styles.modalCancelText}>Annuler</Text></Pressable><Pressable style={styles.modalConfirm} onPress={save}><Text style={styles.modalConfirmText}>Enregistrer</Text></Pressable></View>
      </ScrollView></View></View>
    </Modal>
  </ScrollView>;
}
