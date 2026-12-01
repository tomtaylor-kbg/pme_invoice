import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { listItems, request, formatAmount } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { useThemeStyles } from "../styles";

const statusLabels = { pending: "En attente d’encaissement", ready: "Prête pour production", assigned: "Assignée", processing: "En cours", blocked: "Bloquée", completed: "Terminée", validated: "Validée", delivered: "Livrée", invoiced: "Facturée" };
function statusColor(status) { return { pending: "#b45309", ready: "#2563eb", assigned: "#b45309", processing: "#2563eb", blocked: "#b42318", completed: "#15803d", delivered: "#15803d", invoiced: "#7c3aed" }[status] || "#64748b"; }
function elapsedLabel(value, referenceTime) { const createdAt = new Date(value).getTime(); if (!Number.isFinite(createdAt)) return "Heure indisponible"; const minutes = Math.max(0, Math.floor((referenceTime - createdAt) / 60000)); if (minutes < 1) return "à l’instant"; if (minutes < 60) return `il y a ${minutes} min`; const hours = Math.floor(minutes / 60); return hours < 24 ? `il y a ${hours} h` : `il y a ${Math.floor(hours / 24)} j`; }

export function OrdersScreen({ apiUrl, token, onOrderPress }) {
  const styles = useThemeStyles();
  const [items, setItems] = useState([]);
  const [referenceTime, setReferenceTime] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  async function load(refresh = false) {
    if (refresh) setRefreshing(true); else setLoading(true);
    try { const payload = await request(apiUrl, "/api/orders?page=1&pageSize=25", { token }); setItems(listItems(payload)); setError(""); } catch (requestError) { setError(requestError.message); } finally { setLoading(false); setRefreshing(false); }
  }
  useEffect(() => { load(); }, [apiUrl, token]);
  useEffect(() => { const timer = setInterval(() => setReferenceTime(Date.now()), 60000); return () => clearInterval(timer); }, []);
  if (loading) return <Loading />;
  return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setReferenceTime(Date.now()); load(true); }} />}><SectionTitle title="Commandes" /><Text style={styles.subtitle}>Suivi des commandes en cours</Text>{error ? <Text style={styles.error}>{error}</Text> : items.length ? items.map((order) => <ListRow key={order.id} title={order.number} subtitle={`${order.client?.displayName || order.client?.company || "Client"} · ${elapsedLabel(order.createdAt || order.issueDate, referenceTime)}`} meta={(order.lines || []).map((line) => `${line.quantity} × ${line.description}`).join(" · ")} right={<View><Text style={[styles.orderStatus, { color: statusColor(order.status) }]}>{statusLabels[order.status] || order.status}</Text>{order.total !== undefined ? <Text style={styles.rowAmount}>{formatAmount(order.total, order.currency || "USD")}</Text> : null}</View>} onPress={() => onOrderPress?.(order)} />) : <Text style={styles.muted}>Aucune commande à afficher.</Text>}</ScrollView>;
}
