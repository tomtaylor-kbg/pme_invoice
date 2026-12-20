import { useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { cacheKey, getUserFacingError, listItems, request } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { useThemeStyles } from "../styles";
import { getCachedJson, setCachedJson } from "../storage";
const makeCacheKey = typeof cacheKey === "function" ? cacheKey : (path) => path;
export function ClientsScreen({ apiUrl, token, onClientPress }) {
  const styles = useThemeStyles();
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  async function load(nextPage = 1, replace = true) {
    const path = `/api/clients?page=${nextPage}&pageSize=25`;
    if (nextPage === 1) setRefreshing(!replace);
    if (replace) {
      const cached = await getCachedJson(makeCacheKey(path));
      if (cached) {
        setItems(listItems(cached));
        setPagination(cached.pagination || null);
        setPage(nextPage);
        setLoading(false);
      }
    }
    try {
      const data = await request(apiUrl, path, { token });
      const next = listItems(data);
      setItems((current) => (replace ? next : [...current, ...next]));
      setPagination(data.pagination || null);
      setPage(nextPage);
      await setCachedJson(makeCacheKey(path), data);
      setError("");
    } catch (e) {
      setError(getUserFacingError(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }
  useEffect(() => {
    load();
  }, [apiUrl, token]);
  const query = search.trim().toLocaleLowerCase("fr-FR");
  const visible = items.filter((client) => {
    const email = String(client.email || "").toLowerCase();
    if (email.endsWith("local.invalid")) return false;
    return (
      !query ||
      [
        client.company,
        client.displayName,
        client.firstName,
        client.lastName,
        client.city,
        client.phone,
      ].some((value) =>
        String(value || "")
          .toLocaleLowerCase("fr-FR")
          .includes(query),
      )
    );
  });
  if (loading) return <Loading />;
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load(1, true)}
        />
      }
      onScroll={({ nativeEvent }) => {
        const nearEnd =
          nativeEvent.layoutMeasurement.height + nativeEvent.contentOffset.y >=
          nativeEvent.contentSize.height - 80;
        if (nearEnd && pagination && page < pagination.pageCount && !refreshing)
          load(page + 1, false);
      }}
      scrollEventThrottle={300}
    >
      <SectionTitle title="Clients" />
      <TextInput
        style={styles.input}
        value={search}
        onChangeText={setSearch}
        placeholder="Rechercher un client"
      />
      <Text style={styles.subtitle}>
        {pagination?.total || items.length} clients · recherche et défilement
        pour charger la suite
      </Text>
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : visible.length ? (
        visible.map((client) => {
          const name =
            client.company ||
            client.displayName ||
            `${client.firstName || ""} ${client.lastName || ""}`.trim() ||
            "Client";
          const email = String(client.email || "");
          return (
            <ListRow
              key={client.id}
              title={name}
              subtitle={
                client.phone ||
                (email && !email.endsWith("local.invalid") ? email : null)
              }
              leading={
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {name.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
              }
              onPress={() => onClientPress?.(client)}
            />
          );
        })
      ) : (
        <Text style={styles.muted}>Aucun client à afficher.</Text>
      )}
    </ScrollView>
  );
}
