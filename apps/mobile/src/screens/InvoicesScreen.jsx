import { useContext, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { cacheKey, getUserFacingError, listItems, request } from "../api";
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

function invoiceQuery(page, currency, period, paymentStatus) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (currency !== "all") params.set("currency", currency);
  if (paymentStatus !== "all") params.set("paymentStatus", paymentStatus);
  const bounds = periodBounds(period);
  if (bounds) {
    params.set("issueFrom", bounds.from);
    params.set("issueTo", bounds.to);
  }
  return `?${params.toString()}`;
}

export function InvoicesScreen({ apiUrl, token, onInvoicePress }) {
  const styles = useThemeStyles();
  const insets = useContext(SafeAreaInsetsContext) || { bottom: 0 };
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [currency, setCurrency] = useState("all");
  const [paymentStatus, setPaymentStatus] = useState("all");
  const [period, setPeriod] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState({
    currency: "all",
    period: "all",
    paymentStatus: "all",
  });

  const activeFilterCount = [currency, period, paymentStatus].filter(
    (value) => value !== "all",
  ).length;

  function openFilters() {
    setDraftFilters({ currency, period, paymentStatus });
    setFiltersOpen(true);
  }

  function closeFilters() {
    setFiltersOpen(false);
  }

  function resetDraftFilters() {
    setDraftFilters({ currency: "all", period: "all", paymentStatus: "all" });
  }

  function applyDraftFilters() {
    if (
      draftFilters.currency !== currency ||
      draftFilters.period !== period ||
      draftFilters.paymentStatus !== paymentStatus
    ) {
      setPage(1);
    }
    setCurrency(draftFilters.currency);
    setPeriod(draftFilters.period);
    setPaymentStatus(draftFilters.paymentStatus);
    setFiltersOpen(false);
  }
  useEffect(() => {
    let active = true;
    const query = invoiceQuery(page, currency, period, paymentStatus);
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
      .catch((requestError) => setError(getUserFacingError(requestError)))
      .finally(() => setLoading(false));
    return () => {
      active = false;
    };
  }, [apiUrl, token, page, currency, period, paymentStatus]);
  if (loading) return <Loading />;
  const visibleItems = items.filter(
    (invoice) =>
      (currency === "all" || (invoice.currency || "USD") === currency) &&
      (paymentStatus === "all" ||
        getInvoicePaymentStatus(invoice) === paymentStatus),
  );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.sectionTitleRow}>
        <SectionTitle title="Factures" />
        <Pressable
          style={styles.invoiceFilterButton}
          onPress={openFilters}
          accessibilityRole="button"
          accessibilityLabel={
            activeFilterCount > 0
              ? `Filtrer, ${activeFilterCount} filtre${activeFilterCount > 1 ? "s" : ""} actif${activeFilterCount > 1 ? "s" : ""}`
              : "Filtrer"
          }
        >
          <Text style={styles.invoiceFilterButtonText}>Filtrer</Text>
          {activeFilterCount > 0 ? (
            <View style={styles.invoiceFilterBadge}>
              <Text style={styles.invoiceFilterBadgeText}>{activeFilterCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <>
          <InvoiceSummary summary={summary} />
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
      <Modal
        visible={filtersOpen}
        transparent
        animationType="slide"
        onRequestClose={closeFilters}
      >
        <View style={styles.invoiceFilterModal}>
          <Pressable
            style={styles.invoiceFilterBackdrop}
            onPress={closeFilters}
            accessibilityLabel="Fermer les filtres"
          />
          <View
            style={[
              styles.invoiceFilterSheet,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            <View style={styles.invoiceFilterHeader}>
              <Text style={styles.invoiceFilterTitle}>Filtres</Text>
              <Pressable
                onPress={closeFilters}
                style={styles.invoiceFilterClose}
                accessibilityRole="button"
                accessibilityLabel="Fermer"
              >
                <Text style={styles.invoiceFilterCloseText}>Fermer</Text>
              </Pressable>
            </View>
            <ScrollView
              style={styles.invoiceFilterScroll}
              contentContainerStyle={styles.invoiceFilterContent}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.invoiceFilterSection}>
                <Text style={styles.invoiceFilterSectionTitle}>Devise</Text>
                <View style={styles.invoiceFilterOptions}>
                  {["all", "USD", "CDF"].map((value) => {
                    const active = draftFilters.currency === value;
                    return (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        onPress={() => setDraftFilters((current) => ({ ...current, currency: value }))}
                        style={[styles.currencyFilter, active && styles.currencyFilterActive]}
                      >
                        <Text style={[styles.currencyFilterText, active && styles.currencyFilterTextActive]}>
                          {value === "all" ? "Toutes" : value}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View style={styles.invoiceFilterSection}>
                <Text style={styles.invoiceFilterSectionTitle}>Période</Text>
                <View style={styles.invoiceFilterOptions}>
                  {[
                    ["all", "Toutes les dates"],
                    ["2days", "2 derniers jours"],
                    ["week", "Cette semaine"],
                    ["month", "Ce mois"],
                  ].map(([value, label]) => {
                    const active = draftFilters.period === value;
                    return (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        onPress={() => setDraftFilters((current) => ({ ...current, period: value }))}
                        style={[styles.currencyFilter, active && styles.currencyFilterActive]}
                      >
                        <Text style={[styles.currencyFilterText, active && styles.currencyFilterTextActive]}>
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View style={styles.invoiceFilterSection}>
                <Text style={styles.invoiceFilterSectionTitle}>Statut</Text>
                <View style={styles.invoiceFilterOptions}>
                  {[
                    ["all", "Tous les statuts"],
                    ["unpaid", "Impayées"],
                    ["partial", "Avec acompte"],
                    ["paid", "Payées"],
                  ].map(([value, label]) => {
                    const active = draftFilters.paymentStatus === value;
                    return (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        onPress={() => setDraftFilters((current) => ({ ...current, paymentStatus: value }))}
                        style={[styles.currencyFilter, active && styles.currencyFilterActive]}
                      >
                        <Text style={[styles.currencyFilterText, active && styles.currencyFilterTextActive]}>
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
            <View style={styles.invoiceFilterActions}>
              <Pressable
                style={styles.invoiceFilterReset}
                onPress={resetDraftFilters}
                accessibilityRole="button"
              >
                <Text style={styles.invoiceFilterResetText}>Réinitialiser</Text>
              </Pressable>
              <Pressable
                style={styles.invoiceFilterApply}
                onPress={applyDraftFilters}
                accessibilityRole="button"
              >
                <Text style={styles.invoiceFilterApplyText}>Appliquer</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
