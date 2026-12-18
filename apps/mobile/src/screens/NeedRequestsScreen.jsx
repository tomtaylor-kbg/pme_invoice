import { useCallback, useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { createNeedRequest, getNeedRequests, listItems, rejectNeedRequest, request, submitNeedRequest, updateNeedRequest, validateNeedRequest } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { useThemeStyles } from "../styles";

const statusLabels = { draft: "Brouillon", submitted: "Soumis", rejected: "Rejeté", disbursed: "Décaissement effectué" };
const categories = [["achats", "Achats"], ["transport", "Transport"], ["salaires", "Salaires"], ["loyer", "Loyer"], ["entretien", "Entretien"], ["autre", "Autre"]];

function todayISO() { return new Date().toISOString().slice(0, 10); }
function emptyForm(currency = "USD") { return { department: "", category: "achats", purpose: "", issueDate: todayISO(), priority: "normal", currency, notes: "", lines: [{ description: "", quantity: "1", unit: "unité", unitPrice: "" }] }; }

export function NeedRequestsScreen({ apiUrl, token, role }) {
  const styles = useThemeStyles();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const canCreate = ["admin", "cashier"].includes(role);
  const canValidate = role === "director";

  const refresh = useCallback(async () => {
    setLoading(true);
    try { setRecords(listItems(await getNeedRequests(apiUrl, token))); setError(""); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [apiUrl, token]);

  useEffect(() => { refresh(); }, [refresh]);

  function openCreate() { setEditing(null); setForm(emptyForm()); setEditorOpen(true); }
  function openEdit(record) {
    setEditing(record);
    setForm({ department: record.department, category: record.category || "achats", purpose: record.purpose, issueDate: record.issueDate.slice(0, 10), priority: record.priority || "normal", currency: record.currency || "USD", notes: record.notes || "", lines: (record.lines || []).map((line) => ({ description: line.description, quantity: String(line.quantity), unit: line.unit || "unité", unitPrice: String(line.unitPrice) })) });
    setEditorOpen(true);
  }
  function updateField(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  function updateLine(index, key, value) { setForm((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line) })); }
  function addLine() { setForm((current) => ({ ...current, lines: [...current.lines, { description: "", quantity: "1", unit: "unité", unitPrice: "" }] })); }
  function removeLine(index) { setForm((current) => current.lines.length <= 1 ? current : { ...current, lines: current.lines.filter((_, lineIndex) => lineIndex !== index) }); }

  async function save() {
    if (!form.department.trim() || !form.purpose.trim() || form.lines.some((line) => !line.description.trim() || !line.unitPrice)) return setError("Renseignez le service, le motif et chaque ligne de dépense.");
    try {
      const saved = editing ? await updateNeedRequest(apiUrl, token, editing.id, form) : await createNeedRequest(apiUrl, token, form);
      setRecords((current) => editing ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]);
      setEditorOpen(false);
      setError("");
    } catch (requestError) { setError(requestError.message); }
  }

  async function action(record, type) {
    const label = type === "submit" ? "Soumettre cet état de besoins ?" : type === "validate" ? "Valider et déclencher le décaissement ?" : "Rejeter cet état de besoins ?";
    Alert.alert("Confirmation", label, [{ text: "Annuler", style: "cancel" }, { text: "Confirmer", style: "default", onPress: async () => {
      try {
        const updated = type === "submit" ? await submitNeedRequest(apiUrl, token, record.id) : type === "validate" ? await validateNeedRequest(apiUrl, token, record.id) : await rejectNeedRequest(apiUrl, token, record.id, "Rejeté depuis l’application mobile");
        setRecords((current) => current.map((item) => item.id === updated.id ? updated : item));
      } catch (requestError) { setError(requestError.message); }
    } }]);
  }

  if (loading) return <Loading />;
  return <ScrollView contentContainerStyle={styles.content}>
    <SectionTitle title="États de besoins" />
    {canCreate ? <Pressable style={styles.primary} onPress={openCreate}><Text style={styles.primaryText}>Nouvel état de besoins</Text></Pressable> : null}
    {error ? <Text style={styles.error}>{error}</Text> : null}
    {records.length ? records.map((record) => <View key={record.id} style={styles.reportCard}>
      <ListRow title={record.number} subtitle={`${record.department} · ${record.issueDate.slice(0, 10)}`} meta={record.purpose} right={<Text style={styles.rowAmount}>{formatAmountSafe(record.total, record.currency)}</Text>} />
      <Text style={styles.statusPill}>{statusLabels[record.status] || record.status}</Text>
      {record.rejectedReason ? <Text style={styles.error}>{record.rejectedReason}</Text> : null}
      <View style={styles.modalActions}>
        {canCreate && ["draft", "rejected"].includes(record.status) ? <Pressable style={styles.secondary} onPress={() => openEdit(record)}><Text style={styles.secondaryText}>Modifier</Text></Pressable> : null}
        {canCreate && ["draft", "rejected"].includes(record.status) ? <Pressable style={styles.primary} onPress={() => action(record, "submit")}><Text style={styles.primaryText}>Soumettre</Text></Pressable> : null}
        {canValidate && record.status === "submitted" ? <><Pressable style={styles.secondary} onPress={() => action(record, "reject")}><Text style={styles.secondaryText}>Rejeter</Text></Pressable><Pressable style={styles.primary} onPress={() => action(record, "validate")}><Text style={styles.primaryText}>Valider et décaisser</Text></Pressable></> : null}
      </View>
    </View>) : <Text style={styles.muted}>Aucun état de besoins.</Text>}
    <Modal visible={editorOpen} transparent animationType="slide" onRequestClose={() => setEditorOpen(false)}>
      <View style={styles.modalBackdrop}><ScrollView contentContainerStyle={styles.modalCard}>
        <Text style={styles.modalTitle}>{editing ? "Modifier l’état de besoins" : "Nouvel état de besoins"}</Text>
        <Text style={styles.settingsLabel}>Service demandeur</Text><TextInput style={styles.input} value={form.department} onChangeText={(value) => updateField("department", value)} placeholder="Ex. Administration" />
        <Text style={styles.settingsLabel}>Motif</Text><TextInput style={styles.input} value={form.purpose} onChangeText={(value) => updateField("purpose", value)} placeholder="Objet de la dépense" />
        <Text style={styles.settingsLabel}>Catégorie</Text><View style={styles.currencyFilters}>{categories.map(([value, label]) => <Pressable key={value} style={[styles.preferenceButton, form.category === value && styles.tabActive]} onPress={() => updateField("category", value)}><Text style={styles.preferenceButtonText}>{label}</Text></Pressable>)}</View>
        <Text style={styles.settingsLabel}>Devise</Text><View style={styles.currencyFilters}>{["USD", "CDF"].map((value) => <Pressable key={value} style={[styles.preferenceButton, form.currency === value && styles.tabActive]} onPress={() => updateField("currency", value)}><Text style={styles.preferenceButtonText}>{value}</Text></Pressable>)}</View>
        <Text style={styles.settingsLabel}>Dépenses</Text>{form.lines.map((line, index) => <View key={index}><TextInput style={styles.input} value={line.description} onChangeText={(value) => updateLine(index, "description", value)} placeholder="Désignation" /><TextInput style={styles.input} keyboardType="decimal-pad" value={line.unitPrice} onChangeText={(value) => updateLine(index, "unitPrice", value)} placeholder={`Montant en ${form.currency}`} />{form.lines.length > 1 ? <Pressable style={styles.backButton} onPress={() => removeLine(index)}><Text style={styles.backText}>Supprimer cette ligne</Text></Pressable> : null}</View>)}<Pressable style={styles.secondary} onPress={addLine}><Text style={styles.secondaryText}>Ajouter une ligne</Text></Pressable>
        <View style={styles.modalActions}><Pressable style={styles.modalCancel} onPress={() => setEditorOpen(false)}><Text style={styles.modalCancelText}>Annuler</Text></Pressable><Pressable style={styles.modalConfirm} onPress={save}><Text style={styles.modalConfirmText}>Enregistrer</Text></Pressable></View>
      </ScrollView></View>
    </Modal>
  </ScrollView>;
}

function formatAmountSafe(value, currency) {
  return `${Number(value || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} ${currency || "USD"}`;
}
