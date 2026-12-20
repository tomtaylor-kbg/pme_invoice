import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { cacheKey, formatAmount, getUserFacingError, request } from "../api";
import {
  InvoiceRows,
  Loading,
  ListRow,
  OutstandingInvoiceRows,
  SectionTitle,
  displayInvoiceNumber,
} from "../components/Common";
import { getCachedJson, setCachedJson } from "../storage";

const makeCacheKey = typeof cacheKey === "function" ? cacheKey : (path) => path;
import { useThemeStyles } from "../styles";

function clientName(invoice) {
  return invoice?.client?.company || invoice?.client?.displayName || "Client";
}

export function DashboardScreen({
  apiUrl,
  token,
  onInvoicePress,
  onViewInvoices,
}) {
  const styles = useThemeStyles();
  const [payload, setPayload] = useState(null);
  const [currency, setCurrency] = useState("CDF");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(refresh = false) {
    const key = makeCacheKey("dashboard");
    if (!refresh) {
      const cached = await getCachedJson(key);
      if (cached) {
        setPayload(cached);
        setLoading(false);
      } else setLoading(true);
    }
    try {
      const fresh = await request(apiUrl, "/api/dashboard", { token });
      setPayload(fresh);
      await setCachedJson(key, fresh);
      setError("");
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);
  const metrics = payload?.metrics || {};
  const receipts = Number(metrics.dailyCollectedAmounts?.[currency] || 0);
  const deposits = Number(metrics.dailyDepositAmounts?.[currency] || 0);
  const expenses = (payload?.cashDisbursements || [])
    .filter(
      (record) =>
        (record.currency || "USD") === currency &&
        record.kind !== "external_deposit",
    )
    .reduce((sum, record) => sum + Number(record.amount || 0), 0);
  const balance = Number(
    metrics.cashBalance?.[currency] ?? receipts - expenses,
  );
  const todayInvoices = (payload?.recentInvoices || []).filter(
    (invoice) => (invoice.currency || "USD") === currency,
  );
  const outstanding = (payload?.outstandingInvoices || [])
    .filter((invoice) => (invoice.currency || "USD") === currency)
    .map((invoice) => ({
      id: invoice.id,
      title: displayInvoiceNumber(invoice.number),
      subtitle: clientName(invoice),
      currency: invoice.currency,
      invoice,
    }));
  const todaysExpenses = (payload?.cashDisbursements || []).filter(
    (record) =>
      (record.currency || "USD") === currency &&
      record.kind !== "external_deposit",
  );
  const cashSummary = useMemo(
    () => [
      ["Solde du jour", balance, styles.cashSummaryBalance],
      ["Recettes", receipts, styles.cashSummaryIn],
      ["Dépenses", expenses, styles.cashSummaryOut],
      ["Versements", deposits, styles.cashSummaryOut],
    ],
    [
      balance,
      receipts,
      expenses,
      deposits,
      styles.cashSummaryBalance,
      styles.cashSummaryIn,
      styles.cashSummaryOut,
    ],
  );

  if (loading) return <Loading />;

  return (
    <ScrollView
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      contentContainerStyle={styles.content}
    >
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.cashDashboardHeader}>
        <View>
          <Text style={styles.cashDashboardEyebrow}>Trésorerie</Text>
          <Text style={styles.sectionTitle}>État de la caisse</Text>
          <Text style={styles.muted}>Recettes, dépenses et solde du jour</Text>
        </View>
        <View style={styles.currencyFilters} accessibilityRole="tablist">
          {["CDF", "USD"].map((item) => (
            <Pressable
              key={item}
              onPress={() => setCurrency(item)}
              style={[
                styles.currencyFilter,
                currency === item && styles.currencyFilterActive,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: currency === item }}
            >
              <Text
                style={[
                  styles.currencyFilterText,
                  currency === item && styles.currencyFilterTextActive,
                ]}
              >
                {item}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={[styles.cashSummaryCard, { flexWrap: "wrap", gap: 12 }]}>
        {cashSummary.map(([label, amount, amountStyle]) => (
          <View
            style={[
              styles.cashSummaryItem,
              { flexBasis: "45%", flexGrow: 1 },
            ]}
            key={label}
          >
            <Text style={styles.cashSummaryLabel}>{label}</Text>
            <Text style={[styles.cashSummaryAmount, amountStyle]}>
              {formatAmount(amount, currency)}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.dashboardSectionHeader}>
        <SectionTitle title="Factures du jour" />
        <Pressable onPress={onViewInvoices}>
          <Text style={styles.link}>Voir tout</Text>
        </Pressable>
      </View>
      <View style={styles.dashboardListCard}>
        <InvoiceRows
          invoices={todayInvoices.slice(0, 5)}
          empty={`Aucune facture aujourd’hui en ${currency}.`}
          onInvoicePress={onInvoicePress}
        />
      </View>
      <View style={styles.dashboardSectionHeader}>
        <SectionTitle title="Impayées et partiellement payées" />
      </View>
      <View style={styles.dashboardListCard}>
        <OutstandingInvoiceRows
          operations={outstanding.slice(0, 5)}
          empty={`Aucune facture à encaisser en ${currency}.`}
          onInvoicePress={onInvoicePress}
        />
      </View>
      <View style={styles.dashboardSectionHeader}>
        <SectionTitle title="Dépenses du jour" />
      </View>
      <View style={styles.dashboardListCard}>
        {todaysExpenses.length ? (
          todaysExpenses
            .slice(0, 5)
            .map((record) => (
              <ListRow
                key={record.id}
                title={record.number || "Dépense"}
                subtitle={record.beneficiary || "Sortie de caisse"}
                meta={record.reason || "Dépense du jour"}
                right={
                  <Text style={styles.cashExpenseAmount}>
                    −{formatAmount(record.amount, currency)}
                  </Text>
                }
              />
            ))
        ) : (
          <Text style={styles.muted}>
            Aucune dépense aujourd’hui en {currency}.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}
