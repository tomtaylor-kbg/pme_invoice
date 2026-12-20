import { useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { getUserFacingError, listItems, request, formatAmount } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { PaginationControls } from "../components/PaginationControls";
import { useTheme, useThemeStyles } from "../styles";

const statusLabels = {
  pending: "En attente d’encaissement",
  ready: "Prête pour production",
  assigned: "Assignée",
  processing: "En cours",
  blocked: "Bloquée",
  completed: "Terminée",
  validated: "Validée",
  delivered: "Livrée",
  invoiced: "Facturée",
};
const PAGE_SIZE = 10;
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
function elapsedLabel(value, referenceTime) {
  const createdAt = new Date(value).getTime();
  if (!Number.isFinite(createdAt)) return "Heure indisponible";
  const minutes = Math.max(0, Math.floor((referenceTime - createdAt) / 60000));
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? `il y a ${hours} h`
    : `il y a ${Math.floor(hours / 24)} j`;
}

export function OrdersScreen({ apiUrl, token, onOrderPress, syncKey = 0 }) {
  const styles = useThemeStyles();
  const { theme } = useTheme();
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [referenceTime, setReferenceTime] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  async function load(refresh = false, targetPage = page, silent = false) {
    if (refresh && !silent) setRefreshing(true);
    else if (!silent) setLoading(true);
    try {
      const payload = await request(
        apiUrl,
        `/api/orders?page=${targetPage}&pageSize=${PAGE_SIZE}`,
        { token },
      );
      setItems(listItems(payload));
      setPagination(payload.pagination || null);
      setPage(targetPage);
      setError("");
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }
  useEffect(() => {
    load();
  }, [apiUrl, token]);
  useEffect(() => {
    if (syncKey > 0) load(false, page, true);
  }, [syncKey]);
  useEffect(() => {
    const timer = setInterval(() => setReferenceTime(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  if (loading) return <Loading />;
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setReferenceTime(Date.now());
            load(true, 1);
          }}
        />
      }
    >
      <SectionTitle title="Commandes" />
      <Text style={styles.subtitle}>
        Suivi des commandes en cours · {pagination?.total || items.length}{" "}
        commande(s)
      </Text>
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : items.length ? (
        items.map((order) => (
          <ListRow
            key={order.id}
            title={order.number}
            subtitle={`${order.client?.displayName || order.client?.company || "Client"} · ${elapsedLabel(order.createdAt || order.issueDate, referenceTime)}`}
            meta={(order.lines || [])
              .map((line) => `${line.quantity} × ${line.description}`)
              .join(" · ")}
            right={
              <View>
                <Text
                  style={[
                    styles.orderStatus,
                    { color: statusColor(order.status, theme === "dark") },
                  ]}
                >
                  {statusLabels[order.status] || order.status}
                </Text>
                {order.total !== undefined ? (
                  <Text style={styles.rowAmount}>
                    {formatAmount(order.total, order.currency || "USD")}
                  </Text>
                ) : null}
              </View>
            }
            onPress={() => onOrderPress?.(order)}
          />
        ))
      ) : (
        <Text style={styles.muted}>Aucune commande à afficher.</Text>
      )}
      {pagination ? (
        <PaginationControls
          pagination={{ ...pagination, page }}
          onPrevious={() => load(false, page - 1)}
          onNext={() => load(false, page + 1)}
        />
      ) : null}
    </ScrollView>
  );
}
