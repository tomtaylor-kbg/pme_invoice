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
  useEffect(() => {
    let active = true;
    const listKey = makeCacheKey(
      `/api/invoices?page=${page}&pageSize=${PAGE_SIZE}`,
    );
    const summaryKey = makeCacheKey("/api/invoices/summary");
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
      request(apiUrl, `/api/invoices?page=${page}&pageSize=${PAGE_SIZE}`, {
        token,
      }),
      request(apiUrl, "/api/invoices/summary", { token }),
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
  }, [apiUrl, token, page]);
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
