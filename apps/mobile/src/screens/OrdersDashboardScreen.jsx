import { useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { cacheKey, getUserFacingError, listItems, request } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { useTheme, useThemeStyles } from "../styles";
import { getCachedJson, setCachedJson } from "../storage";

const makeCacheKey = typeof cacheKey === "function" ? cacheKey : (path) => path;

const statusLabels = {
  all: "Toutes",
  pending: "Non assignées",
  ready: "Prêtes",
  assigned: "Assignées",
  processing: "En cours",
  blocked: "Bloquées",
  completed: "Terminées",
  delivered: "Livrées",
  invoiced: "Facturées",
};
const managerStatuses = [
  "all",
  "pending",
  "ready",
  "assigned",
  "processing",
  "blocked",
  "completed",
];
const operatorStatuses = [
  "all",
  "assigned",
  "processing",
  "blocked",
  "completed",
];
const PAGE_SIZE = 10;

function todayISO() {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}
function clientLabel(order) {
  return (
    order?.client?.company ||
    order?.client?.displayName ||
    order?.customerName ||
    order?.customerCompany ||
    "Client ponctuel"
  );
}
function elapsedLabel(value) {
  const createdAt = new Date(value).getTime();
  if (!Number.isFinite(createdAt)) return "Heure indisponible";
  const minutes = Math.max(0, Math.floor((Date.now() - createdAt) / 60000));
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? `il y a ${hours} h`
    : `il y a ${Math.floor(hours / 24)} j`;
}
function statusColor(status, isDark) {
  const colors = isDark
    ? {
        pending: "#fbbf24",
        ready: "#60a5fa",
        assigned: "#fbbf24",
        processing: "#60a5fa",
        blocked: "#fca5a5",
        completed: "#86efac",
        delivered: "#86efac",
        invoiced: "#c4b5fd",
      }
    : {
        pending: "#b45309",
        ready: "#2563eb",
        assigned: "#b45309",
        processing: "#2563eb",
        blocked: "#b42318",
        completed: "#15803d",
        delivered: "#15803d",
        invoiced: "#7c3aed",
      };
  return (
    colors[status] || (isDark ? "#94a3b8" : "#64748b")
  );
}

function TaskList({ items, styles, onOrderPress, empty, isDark }) {
  if (!items.length) return <Text style={styles.muted}>{empty}</Text>;
  return items.map((order) => (
    <ListRow
      key={order.id}
      title={order.number}
      subtitle={`${clientLabel(order)} · ${elapsedLabel(order.createdAt || order.issueDate)}`}
      meta={
        (order.lines || [])
          .map((line) => `${line.quantity} × ${line.description}`)
          .join(" · ") || "Travail à préciser"
      }
      right={
        <Text
          style={[
            styles.orderStatus,
            { color: statusColor(order.status, isDark) },
          ]}
        >
          {statusLabels[order.status] || order.status}
        </Text>
      }
      onPress={() => onOrderPress?.(order)}
    />
  ));
}

export function OrdersDashboardScreen({
  apiUrl,
  token,
  role,
  onOrderPress,
  syncKey = 0,
}) {
  const styles = useThemeStyles();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [items, setItems] = useState([]);
  const [assignedItems, setAssignedItems] = useState([]);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState("");
  const isOperator = role === "order_operator";
  const statuses = isOperator ? operatorStatuses : managerStatuses;
  const title = isOperator ? "Mes tâches du jour" : "Tâches du jour";
  const subtitle = isOperator
    ? "Les commandes qui vous sont attribuées aujourd’hui."
    : "Toutes les commandes opérationnelles de la journée.";
  async function loadToday(
    refresh = false,
    targetPage = page,
    targetStatus = filterStatus,
    silent = false,
  ) {
    const statusQuery = targetStatus === "all" ? "" : `&status=${targetStatus}`;
    const listPath = `/api/orders?view=today&date=${todayISO()}&page=${targetPage}&pageSize=${PAGE_SIZE}${statusQuery}`;
    const assignedPath = "/api/orders?view=assigned&page=1&pageSize=5";
    if (refresh && !silent) setRefreshing(true);
    else if (!silent) {
      const cached = await getCachedJson(makeCacheKey(listPath));
      if (cached) {
        setItems(listItems(cached));
        setPagination(cached.pagination || null);
        setLoading(false);
      } else setLoading(true);
    } else {
      const cached = await getCachedJson(makeCacheKey(listPath));
      if (cached) {
        setItems(listItems(cached));
        setPagination(cached.pagination || null);
      }
    }
    try {
      const payload = await request(apiUrl, listPath, { token });
      setItems(listItems(payload));
      setPagination(payload.pagination || null);
      await setCachedJson(makeCacheKey(listPath), payload);
      if (isOperator) {
        const assignedPayload = await request(apiUrl, assignedPath, { token });
        setAssignedItems(listItems(assignedPayload));
        await setCachedJson(makeCacheKey(assignedPath), assignedPayload);
      }
      setError("");
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      if (!silent) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }
  async function selectFilter(value) {
    setFilterStatus(value);
    setPage(1);
    await loadToday(false, 1, value);
  }
  async function loadHistory() {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const payload = await request(
        apiUrl,
        `/api/orders?view=history&date=${todayISO()}&page=1&pageSize=25`,
        { token },
      );
      setHistoryItems(listItems(payload));
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setHistoryLoading(false);
    }
  }
  useEffect(() => {
    loadToday();
  }, [apiUrl, token, role]);
  useEffect(() => {
    if (syncKey > 0) loadToday(false, page, filterStatus, true);
  }, [syncKey]);
  if (loading) return <Loading />;
  const pageCount = pagination?.pageCount || 1;
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => loadToday(true)}
        />
      }
    >
      <View style={styles.dashboardSectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <Pressable
          style={styles.iconButton}
          onPress={() => loadToday(true)}
          accessibilityRole="button"
          accessibilityLabel="Actualiser les commandes"
        >
          <Ionicons
            name="refresh-outline"
            size={22}
            color={isDark ? "#60a5fa" : "#2563eb"}
          />
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {isOperator && assignedItems.length ? (
        <>
          <View style={styles.dashboardSectionHeader}>
            <SectionTitle title="Nouvelles affectations" />
            <Text
              style={[
                styles.orderStatus,
                { color: statusColor("assigned", isDark) },
              ]}
            >
              {assignedItems.length}
            </Text>
          </View>
          <View style={styles.dashboardListCard}>
            {assignedItems.map((order) => (
              <ListRow
                key={order.id}
                title="Commande affectée"
                subtitle={`${order.number} · ${clientLabel(order)}`}
                meta={(order.lines || [])
                  .map((line) => `${line.quantity} × ${line.description}`)
                  .join(" · ")}
                right={
                  <Text
                    style={[
                      styles.orderStatus,
                      { color: statusColor("assigned", isDark) },
                    ]}
                  >
                    À démarrer
                  </Text>
                }
                onPress={() => onOrderPress?.(order)}
              />
            ))}
          </View>
        </>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.currencyFilters}
      >
        {statuses.map((status) => (
          <Pressable
            key={status}
            onPress={() => selectFilter(status)}
            style={[
              styles.currencyFilter,
              filterStatus === status && styles.currencyFilterActive,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: filterStatus === status }}
          >
            <Text
              style={[
                styles.currencyFilterText,
                filterStatus === status && styles.currencyFilterTextActive,
              ]}
            >
              {statusLabels[status]}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.dashboardSectionHeader}>
        <SectionTitle title="Suivi des tâches" />
        <Text style={styles.muted}>{pagination?.total || 0} résultat(s)</Text>
      </View>
      <View style={styles.dashboardListCard}>
        <TaskList
          items={items}
          styles={styles}
          onOrderPress={onOrderPress}
          empty="Aucune commande pour ce filtre."
          isDark={isDark}
        />
      </View>
      {pageCount > 1 ? (
        <View style={styles.pagination}>
          <Pressable
            style={[
              styles.paginationButton,
              page <= 1 && styles.paginationButtonDisabled,
            ]}
            disabled={page <= 1}
            onPress={() => {
              const nextPage = page - 1;
              setPage(nextPage);
              loadToday(false, nextPage);
            }}
            accessibilityLabel="Page précédente"
          >
            <Ionicons
              name="chevron-back"
              size={18}
              color={isDark ? "#60a5fa" : "#2563eb"}
            />
          </Pressable>
          <Text style={styles.paginationLabel}>
            Page {page} / {pageCount}
          </Text>
          <Pressable
            style={[
              styles.paginationButton,
              page >= pageCount && styles.paginationButtonDisabled,
            ]}
            disabled={page >= pageCount}
            onPress={() => {
              const nextPage = page + 1;
              setPage(nextPage);
              loadToday(false, nextPage);
            }}
            accessibilityLabel="Page suivante"
          >
            <Ionicons
              name="chevron-forward"
              size={18}
              color={isDark ? "#60a5fa" : "#2563eb"}
            />
          </Pressable>
        </View>
      ) : null}
      <Pressable style={styles.secondary} onPress={loadHistory}>
        <Text style={styles.secondaryText}>
          {historyOpen
            ? "Masquer l’historique"
            : "Voir les tâches terminées des jours passés"}
        </Text>
      </Pressable>
      {historyOpen ? (
        <>
          <View style={styles.dashboardSectionHeader}>
            <SectionTitle title="Historique terminé" />
          </View>
          <View style={styles.dashboardListCard}>
            {historyLoading ? (
              <Loading />
            ) : (
              <TaskList
                items={historyItems}
                styles={styles}
                onOrderPress={onOrderPress}
                empty="Aucune tâche terminée les jours précédents."
                isDark={isDark}
              />
            )}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}
