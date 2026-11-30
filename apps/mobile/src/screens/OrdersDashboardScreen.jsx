import { useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { listItems, request } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { useThemeStyles } from "../styles";

const statusLabels = {
  pending: "Non assignées",
  ready: "Prêtes",
  assigned: "Assignées",
  processing: "En cours",
  blocked: "Bloquées",
  completed: "Terminées",
  delivered: "Livrées",
  invoiced: "Facturées"
};

const managerStatuses = ["pending", "ready", "assigned", "processing", "blocked", "completed"];
const operatorStatuses = ["assigned", "processing", "blocked", "completed"];

function todayISO() {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function clientLabel(order) {
  return order?.client?.company || order?.client?.displayName || order?.customerName || order?.customerCompany || "Client ponctuel";
}

function elapsedLabel(value) {
  const createdAt = new Date(value).getTime();
  if (!Number.isFinite(createdAt)) return "Heure indisponible";
  const minutes = Math.max(0, Math.floor((Date.now() - createdAt) / 60000));
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `il y a ${hours} h` : `il y a ${Math.floor(hours / 24)} j`;
}

function TaskList({ items, styles, onOrderPress, empty }) {
  if (!items.length) return <Text style={styles.muted}>{empty}</Text>;
  return items.map((order) => <ListRow
    key={order.id}
    title={order.number}
    subtitle={`${clientLabel(order)} · ${elapsedLabel(order.createdAt || order.issueDate)}`}
    meta={(order.lines || []).map((line) => `${line.quantity} × ${line.description}`).join(" · ") || "Travail à préciser"}
    right={<Text style={styles.orderStatus}>{statusLabels[order.status] || order.status}
    </Text>}
    onPress={() => onOrderPress?.(order)}
  />);
}

export function OrdersDashboardScreen({ apiUrl, token, role, onOrderPress }) {
  const styles = useThemeStyles();
  const [todayItems, setTodayItems] = useState([]);
  const [assignedItems, setAssignedItems] = useState([]);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState("");
  const isOperator = role === "order_operator";
  const statuses = isOperator ? operatorStatuses : managerStatuses;
  const title = isOperator ? "Mes tâches du jour" : "Tâches du jour";
  const subtitle = isOperator ? "Les commandes qui vous sont attribuées aujourd’hui." : "Toutes les commandes opérationnelles de la journée.";
  const counts = useMemo(() => statuses.reduce((result, status) => ({ ...result, [status]: todayItems.filter((order) => order.status === status).length }), {}), [statuses, todayItems]);

  async function loadToday(refresh = false) {
    if (refresh) setRefreshing(true); else setLoading(true);
    try {
      const requests = [request(apiUrl, `/api/orders?view=today&date=${todayISO()}&page=1&pageSize=100`, { token })];
      if (isOperator) requests.push(request(apiUrl, "/api/orders?view=assigned&page=1&pageSize=100", { token }));
      const [payload, assignedPayload] = await Promise.all(requests);
      setTodayItems(listItems(payload));
      setAssignedItems(assignedPayload ? listItems(assignedPayload) : []);
      setError("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function loadHistory() {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const payload = await request(apiUrl, `/api/orders?view=history&date=${todayISO()}&page=1&pageSize=25`, { token });
      setHistoryItems(listItems(payload));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => { loadToday(); }, [apiUrl, token, role]);

  if (loading) return <Loading />;

  return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadToday(true)} />}>
    <View style={styles.dashboardSectionHeader}><View><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.subtitle}>{subtitle}</Text></View><Pressable onPress={() => loadToday(true)}><Text style={styles.link}>Actualiser</Text></Pressable></View>
    {error ? <Text style={styles.error}>{error}</Text> : null}
    {isOperator && assignedItems.length ? <><View style={styles.dashboardSectionHeader}><SectionTitle title="Notifications" /><Text style={styles.orderStatus}>{assignedItems.length}</Text></View><View style={styles.dashboardListCard}>{assignedItems.map((order) => <ListRow key={order.id} title="Nouvelle commande assignée" subtitle={`${order.number} · ${clientLabel(order)}`} meta={(order.lines || []).map((line) => `${line.quantity} × ${line.description}`).join(" · ")} right={<Text style={styles.orderStatus}>À démarrer</Text>} onPress={() => onOrderPress?.(order)} />)}</View></> : null}
    <View style={styles.metricGrid}>{statuses.map((status) => <View style={styles.metric} key={status}><Text style={styles.metricValue}>{counts[status] || 0}</Text><Text style={styles.muted}>{statusLabels[status]}</Text></View>)}</View>
    <View style={styles.dashboardSectionHeader}><SectionTitle title="Suivi des tâches" /></View>
    <View style={styles.dashboardListCard}><TaskList items={todayItems} styles={styles} onOrderPress={onOrderPress} empty="Aucune tâche pour aujourd’hui." /></View>
    <Pressable style={styles.secondary} onPress={loadHistory}><Text style={styles.secondaryText}>{historyOpen ? "Masquer l’historique" : "Voir les tâches terminées des jours passés"}</Text></Pressable>
    {historyOpen ? <><View style={styles.dashboardSectionHeader}><SectionTitle title="Historique terminé" /></View><View style={styles.dashboardListCard}>{historyLoading ? <Loading /> : <TaskList items={historyItems} styles={styles} onOrderPress={onOrderPress} empty="Aucune tâche terminée les jours précédents." />}</View></> : null}
  </ScrollView>;
}
