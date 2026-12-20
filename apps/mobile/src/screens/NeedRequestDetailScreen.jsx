import { Pressable, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatAmount } from "../api";
import { useThemeStyles } from "../styles";

const statusLabels = { draft: "Brouillon", submitted: "Soumis", rejected: "Rejeté", disbursed: "Décaissement effectué" };
const categoryLabels = { achats: "Achats et fournitures", transport: "Transport", salaires: "Salaires et avances", loyer: "Loyer et charges", entretien: "Entretien", autre: "Autre" };
const priorityLabels = { low: "Basse", normal: "Normale", high: "Haute", urgent: "Urgente" };

function formatDate(value) { return value ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(value)) : "—"; }

function DetailField({ label, value }) {
  const styles = useThemeStyles();
  return <View style={styles.detailField}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value || "—"}</Text></View>;
}

export function NeedRequestDetailScreen({ record, role, error, onBack, onEdit, onAction }) {
  const styles = useThemeStyles();
  const canCreate = ["admin", "cashier"].includes(role);
  const canValidate = role === "director";
  const canEdit = canCreate && ["draft", "rejected"].includes(record.status);
  const currency = record.currency || "USD";
  return <ScrollView contentContainerStyle={styles.content}>
    <Pressable onPress={onBack} style={styles.backButton}><Text style={styles.backText}>‹ Retour aux états de besoins</Text></Pressable>
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <View style={styles.invoiceDetailCard}>
      <View style={styles.detailTopline}>
        <View><Text style={styles.detailEyebrow}>État de besoins</Text><Text style={styles.detailNumber}>{record.number}</Text></View>
        <Text style={styles.statusPill}>{statusLabels[record.status] || record.status}</Text>
      </View>
      <Text style={styles.detailTotal}>{formatAmount(record.total, currency)}</Text>
      <Text style={styles.muted}>{record.purpose || "Motif non renseigné"}</Text>
      <View style={styles.detailSection}>
        <Text style={styles.detailSectionTitle}>Informations</Text>
        <View style={styles.detailGrid}>
          <DetailField label="Service demandeur" value={record.department} />
          <DetailField label="Date" value={formatDate(record.issueDate)} />
          <DetailField label="Catégorie" value={categoryLabels[record.category] || record.category} />
          <DetailField label="Priorité" value={priorityLabels[record.priority] || record.priority} />
        </View>
      </View>
      <View style={styles.detailSection}>
        <Text style={styles.detailSectionTitle}>Dépenses</Text>
        {record.lines?.length ? record.lines.map((line, index) => <View style={styles.detailLine} key={line.id || `${line.description}-${index}`}>
          <View style={styles.rowBody}><Text style={styles.rowTitle}>{line.description || "Dépense"}</Text><Text style={styles.muted}>{line.quantity || 0} {line.unit || "unité"} × {formatAmount(line.unitPrice, currency)}</Text></View>
          <Text style={styles.rowAmount}>{formatAmount(line.lineTotal ?? Number(line.quantity || 0) * Number(line.unitPrice || 0), currency)}</Text>
        </View>) : <Text style={styles.muted}>Aucune ligne détaillée.</Text>}
        <View style={styles.detailTotalRow}><Text style={styles.detailTotalLabel}>Total</Text><Text style={styles.detailTotalValue}>{formatAmount(record.total, currency)}</Text></View>
      </View>
      {record.notes ? <View style={styles.detailSection}><Text style={styles.detailSectionTitle}>Observations</Text><Text style={styles.detailValue}>{record.notes}</Text></View> : null}
      {record.rejectedReason ? <View style={styles.detailSection}><Text style={styles.detailSectionTitle}>Motif du rejet</Text><Text style={styles.error}>{record.rejectedReason}</Text></View> : null}
      {canEdit ? <View style={styles.detailActions}><Pressable style={styles.detailActionSecondary} onPress={onEdit}><Text style={styles.detailActionSecondaryText}>Modifier</Text></Pressable><Pressable style={styles.detailActionPrimary} onPress={() => onAction("submit")}><Text style={styles.detailActionPrimaryText}>Soumettre</Text></Pressable></View> : null}
      {canValidate && record.status === "submitted" ? <View style={styles.detailActions}><Pressable style={styles.detailActionSecondary} onPress={() => onAction("reject")}><Text style={styles.detailActionSecondaryText}>Rejeter</Text></Pressable><Pressable style={styles.detailActionPrimary} onPress={() => onAction("validate")}><Text style={styles.detailActionPrimaryText}>Valider et décaisser</Text></Pressable></View> : null}
    </View>
  </ScrollView>;
}
