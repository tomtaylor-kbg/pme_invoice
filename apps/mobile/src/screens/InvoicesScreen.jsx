import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { cacheKey, listItems, request } from "../api";
import {
  getInvoicePaymentStatus,
  InvoiceRows,
  InvoiceSummary,
  Loading,
  SectionTitle,
} from "../components/Common";
import { PaginationControls } from "../components/PaginationControls";
import { useThemeStyles } from "../styles";
import { getCachedJson, setCachedJson } from "../storage";

const makeCacheKey = typeof cacheKey === "function" ? cacheKey : (path) => path;
const PAGE_SIZE = 10;

function periodBounds(period) {
  if (period === "all") return null;
  const today = new Date();
  const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  let from = new Date(day);
  let to = new Date(day);
  if (period === "2days") {
    from.setUTCDate(from.getUTCDate() - 1);
  } else if (period === "week") {
    from.setUTCDate(from.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    to = new Date(from);
    to.setUTCDate(to.getUTCDate() + 6);
  } else if (period === "month") {
    from = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    to = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0));
  }
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

function invoiceQuery(page, currency, period) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (currency !== "all") params.set("currency", currency);
  const bounds = periodBounds(period);
  if (bounds) {
    params.set("issueFrom", bounds.from);
    params.set("issueTo", bounds.to);
  }
  return `?${params.toString()}`;
}

export function InvoicesScreen({ apiUrl, token, onInvoicePress }) {
  const styles = useThemeStyles();
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [currency, setCurrency] = useState("all");
  const [paymentStatus, setPaymentStatus] = useState("all");
  const [period, setPeriod] = useState("all");
  useEffect(() => {
    let active = true;
    const query = invoiceQuery(page, currency, period);
    const listKey = makeCacheKey(`/api/invoices${query}`);
    const summaryKey = makeCacheKey(`/api/invoices/summary${query}`);
    Promise.all([getCachedJson(listKey), getCachedJson(summaryKey)]).then(
      ([cachedList, cachedSummary]) => {
        if (!active) return;
        if (cachedList) {
          setItems(listItems(cachedList));
          setPagination(cachedList.pagination || null);
          setLoading(false);
        }
        if (cachedSummary) setSummary(cachedSummary);
      },
    );
    Promise.all([
      request(apiUrl, `/api/invoices${query}`, {
        token,
      }),
      request(apiUrl, `/api/invoices/summary${query}`, { token }),
    ])
      .then(async ([list, invoiceSummary]) => {
        if (!active) return;
        setItems(listItems(list));
        setPagination(list.pagination || null);
        setSummary(invoiceSummary);
        await Promise.all([
          setCachedJson(listKey, list),
          setCachedJson(summaryKey, invoiceSummary),
        ]);
      })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
    return () => {
      active = false;
    };
  }, [apiUrl, token, page, currency, period]);
  if (loading) return <Loading />;
  const visibleItems = items.filter(
    (invoice) =>
      (currency === "all" || (invoice.currency || "USD") === currency) &&
      (paymentStatus === "all" ||
        getInvoicePaymentStatus(invoice) === paymentStatus),
  );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SectionTitle title="Factures" />
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <>
          <InvoiceSummary summary={summary} />
          <View style={styles.currencyFilters}>
            {["all", "USD", "CDF"].map((value) => {
              const active = currency === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => {
                    setCurrency(value);
                    setPage(1);
                  }}
                  style={[
                    styles.currencyFilter,
                    active && styles.currencyFilterActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.currencyFilterText,
                      active && styles.currencyFilterTextActive,
                    ]}
                  >
                    {value === "all" ? "Toutes" : value}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.currencyFilters}>
            {[
              ["all", "Toutes les dates"],
              ["2days", "2 derniers jours"],
              ["week", "Cette semaine"],
              ["month", "Ce mois"],
            ].map(([value, label]) => {
              const active = period === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => {
                    setPeriod(value);
                    setPage(1);
                  }}
                  style={[styles.currencyFilter, active && styles.currencyFilterActive]}
                >
                  <Text style={[styles.currencyFilterText, active && styles.currencyFilterTextActive]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.currencyFilters}>
            {[
              ["all", "Tous les statuts"],
              ["unpaid", "Impayées"],
              ["partial", "Partielles"],
              ["paid", "Payées"],
            ].map(([value, label]) => {
              const active = paymentStatus === value;
              return (
                <Pressable
                  key={value}
                  onPress={() => {
                    setPaymentStatus(value);
                    setPage(1);
                  }}
                  style={[
                    styles.currencyFilter,
                    active && styles.currencyFilterActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.currencyFilterText,
                      active && styles.currencyFilterTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.subtitle}>
            Page {pagination?.page || page} · {visibleItems.length}{" "}
            facture(s){" "}
          </Text>
          <InvoiceRows
            invoices={visibleItems}
            empty="Aucune facture pour ces filtres."
            onInvoicePress={onInvoicePress}
          />
          <PaginationControls
            pagination={pagination}
            onPrevious={() => setPage((current) => Math.max(1, current - 1))}
            onNext={() => setPage((current) => current + 1)}
          />
        </>
      )}
    </ScrollView>
  );
}
