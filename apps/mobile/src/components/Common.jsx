import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { formatAmount } from "../api";
import { useTheme, useThemeStyles } from "../styles";
export function Loading() {
  const styles = useThemeStyles();
  const { theme } = useTheme();
  return (
    <View style={styles.loading}>
      <ActivityIndicator
        size="large"
        color={theme === "dark" ? "#60a5fa" : "#2563eb"}
      />
    </View>
  );
}
export function SectionTitle({ title }) {
  const styles = useThemeStyles();
  return <Text style={styles.sectionTitle}>{title}</Text>;
}
export function Metric({ label, value }) {
  const styles = useThemeStyles();
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}
export function ListRow({ title, subtitle, meta, leading, right, onPress }) {
  const styles = useThemeStyles();
  const content = (
    <>
      {leading ? <View style={styles.listRowLeading}>{leading}</View> : null}
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
        {meta ? <Text style={styles.muted}>{meta}</Text> : null}
      </View>
      {right ? <View style={styles.listRowRight}>{right}</View> : null}
    </>
  );
  return onPress ? (
    <Pressable
      style={styles.dataListRow}
      onPress={onPress}
      accessibilityRole="button"
    >
      {content}
    </Pressable>
  ) : (
    <View style={styles.dataListRow}>{content}</View>
  );
}
export function InvoiceSummary({ summary }) {
  const styles = useThemeStyles();
  const paid = summary?.statuses?.paid?.count || 0;
  const overdue = summary?.statuses?.overdue?.count || 0;
  const tracked =
    (summary?.statuses?.sent?.count || 0) +
    (summary?.statuses?.draft?.count || 0);
  return (
    <View style={styles.invoiceSummary}>
      <Text style={styles.summaryHeading}>Synthèse des factures</Text>
      <View style={styles.summaryGrid}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{summary?.total || 0}</Text>
          <Text style={styles.muted}>Total</Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{paid}</Text>
          <Text style={styles.muted}>Payées</Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{tracked}</Text>
          <Text style={styles.muted}>À suivre</Text>
        </View>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{overdue}</Text>
          <Text style={styles.muted}>En retard</Text>
        </View>
      </View>
      {Object.entries(summary?.collectedAmounts || {}).map(([currency, amount]) => (
        <Text style={styles.summaryAmount} key={currency}>
          Montant encaissé · {formatAmount(amount, currency)}
        </Text>
      ))}
    </View>
  );
}
const invoiceStatusLabels = {
  paid: "Payée",
  partial: "Partiellement payée",
  unpaid: "Impayée",
  overdue: "En retard",
  open: "Ouverte",
  draft: "Brouillon",
  cancelled: "Annulée",
};
export function displayInvoiceNumber(number) {
  const value = String(number || "").trim();
  if (!value) return "Facture";
  if (/^FACTURE-/i.test(value)) return value.toUpperCase();
  if (/^\d{4}-\d{2}-\d+$/.test(value)) return `FACTURE-${value}`;
  return value;
}
export { invoiceStatusLabels };
export function getInvoicePaymentStatus(invoice = {}) {
  if (invoice.status === "cancelled") return "cancelled";
  if (invoice.status === "draft") return "draft";
  if (Number(invoice.balanceDue || 0) <= 0 || invoice.status === "paid")
    return "paid";
  if (Number(invoice.amountPaid || 0) > 0) return "partial";
  return "unpaid";
}
export function InvoiceRows({ invoices, empty, onInvoicePress }) {
  const styles = useThemeStyles();
  if (!invoices.length) return <Text style={styles.muted}>{empty}</Text>;
  return invoices.map((invoice) => {
    const paymentStatus = getInvoicePaymentStatus(invoice);
    return (
      <ListRow
        key={invoice.id}
        title={displayInvoiceNumber(invoice.number)}
        subtitle={`${invoice.client?.displayName || invoice.client?.company || "Client"} · ${invoice.issueDate ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(invoice.issueDate)) : "—"}`}
        meta={invoiceStatusLabels[paymentStatus]}
        right={
          <Text style={styles.rowAmount}>
            {formatAmount(invoice.total, invoice.currency || "USD")}
          </Text>
        }
        onPress={onInvoicePress ? () => onInvoicePress(invoice) : undefined}
      />
    );
  });
}
export function OperationRows({ operations, empty, onInvoicePress }) {
  const styles = useThemeStyles();
  if (!operations.length) return <Text style={styles.muted}>{empty}</Text>;
  return operations.map((operation) => {
    const isEntry = operation.direction === "in";
    const invoiceStatus = isEntry
      ? invoiceStatusLabels[getInvoicePaymentStatus(operation.invoice)]
      : null;
    return (
      <ListRow
        key={`${operation.type}-${operation.id}`}
        title={operation.title || (isEntry ? "Facture" : "Sortie de caisse")}
        subtitle={operation.subtitle || ""}
        meta={isEntry ? `Entrée · ${invoiceStatus}` : "Sortie"}
        right={
          <Text
            style={[styles.rowAmount, !isEntry && styles.operationOutAmount]}
          >
            {isEntry ? "+" : "−"}
            {formatAmount(operation.amount, operation.currency || "USD")}
          </Text>
        }
        onPress={
          isEntry && onInvoicePress
            ? () => onInvoicePress(operation.invoice)
            : undefined
        }
      />
    );
  });
}
export function OutstandingInvoiceRows({ operations, empty, onInvoicePress }) {
  const styles = useThemeStyles();
  if (!operations.length) return <Text style={styles.muted}>{empty}</Text>;
  return operations.map((operation) => {
    const invoice = operation.invoice || {};
    const partiallyPaid = Number(invoice.amountPaid || 0) > 0;
    return (
      <ListRow
        key={`outstanding-${operation.id}`}
        title={displayInvoiceNumber(operation.title || invoice.number)}
        subtitle={operation.subtitle || "Client"}
        meta={partiallyPaid ? "Partiellement payée" : "Impayée"}
        right={
          <Text style={styles.rowAmount}>
            {formatAmount(invoice.balanceDue, operation.currency || "USD")}
          </Text>
        }
        onPress={onInvoicePress ? () => onInvoicePress(invoice) : undefined}
      />
    );
  });
}
