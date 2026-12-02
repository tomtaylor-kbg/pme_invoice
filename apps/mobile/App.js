import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { request, setCurrentUserScope, setCurrentWorkspaceId } from "./src/api";
import * as Notifications from "expo-notifications";
import { LoginScreen } from "./src/screens/LoginScreen";
import { WorkspaceScreen } from "./src/screens/WorkspaceScreen";
import { clearStoredCache, deleteStoredValue, getStoredValue, setStoredValue } from "./src/storage";
import { registerForPushNotifications, removePushToken } from "./src/notifications";
import { styles, ThemeProvider } from "./src/styles";

const API_URL = (process.env.EXPO_PUBLIC_API_URL || "").trim().replace(/\/$/, "");
const TOKEN_KEY = "facturation.mobile.session";
const THEME_KEY = "facturation.mobile.theme";
const WORKSPACE_KEY = "facturation.mobile.workspace";

function selectWorkspace(user, storedId) {
  const workspaces = Array.isArray(user?.workspaces) ? user.workspaces : [];
  return workspaces.find((workspace) => workspace.id === storedId)
    || workspaces.find((workspace) => workspace.isDefault)
    || workspaces[0]
    || null;
}

function AppContent() {
  const [bootstrap, setBootstrap] = useState({ status: "loading", apiUrl: API_URL, theme: "light", session: null });
  const [notificationOrderId, setNotificationOrderId] = useState(null);
  const bootstrapPromise = useRef(null);

  useEffect(() => {
    if (!bootstrapPromise.current) {
      bootstrapPromise.current = Promise.all([getStoredValue(TOKEN_KEY), getStoredValue(THEME_KEY), getStoredValue(WORKSPACE_KEY)]).then(async ([token, savedTheme, savedWorkspaceId]) => {
        const apiUrl = API_URL;
        const theme = savedTheme === "dark" ? "dark" : "light";
        let session = null;
        if (apiUrl && token) {
          try {
            const user = await request(apiUrl, "/api/auth/me", { token });
            const workspace = selectWorkspace(user, savedWorkspaceId);
            setCurrentUserScope(user?.id);
            setCurrentWorkspaceId(workspace?.id);
            session = { token, user, workspaceId: workspace?.id || "" };
          } catch {
            await deleteStoredValue(TOKEN_KEY);
          }
        }
        return { status: "ready", apiUrl, theme, session };
      });
    }
    bootstrapPromise.current.then(setBootstrap).catch(() => setBootstrap((current) => ({ ...current, status: "ready" })));
  }, []);

  useEffect(() => {
    if (!bootstrap.session || !bootstrap.apiUrl) return undefined;
    let active = true;
    let registeredPushToken = null;
    registerForPushNotifications(bootstrap.apiUrl, bootstrap.session.token)
      .then((pushToken) => {
        registeredPushToken = pushToken;
        if (!active && pushToken) void removePushToken(bootstrap.apiUrl, bootstrap.session.token, pushToken).catch(() => {});
      })
      .catch(() => {});
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const orderId = response.notification.request.content.data?.orderId;
      if (orderId) setNotificationOrderId(String(orderId));
    });
    Notifications.getLastNotificationResponseAsync().then((response) => {
      const orderId = response?.notification?.request?.content?.data?.orderId;
      if (active && orderId) setNotificationOrderId(String(orderId));
    }).catch(() => {});
    return () => {
      active = false;
      subscription.remove();
      if (registeredPushToken) void removePushToken(bootstrap.apiUrl, bootstrap.session.token, registeredPushToken).catch(() => {});
    };
  }, [bootstrap.apiUrl, bootstrap.session?.token]);

  function saveTheme(value) {
    const theme = value === "dark" ? "dark" : "light";
    setBootstrap((current) => ({ ...current, theme }));
    void setStoredValue(THEME_KEY, theme);
  }

  function handleLogin(user, token) {
    const workspace = selectWorkspace(user);
    setCurrentUserScope(user?.id);
    setCurrentWorkspaceId(workspace?.id);
    if (workspace?.id) void setStoredValue(WORKSPACE_KEY, workspace.id);
    setBootstrap((current) => ({ ...current, session: { user, token, workspaceId: workspace?.id || "" } }));
  }

  function switchWorkspace(workspaceId) {
    const workspace = selectWorkspace(bootstrap.session?.user, workspaceId);
    if (!workspace) return;
    setCurrentWorkspaceId(workspace.id);
    void setStoredValue(WORKSPACE_KEY, workspace.id);
    setBootstrap((current) => ({ ...current, session: { ...current.session, workspaceId: workspace.id } }));
  }

  function handleLogout() {
    setCurrentUserScope("");
    setCurrentWorkspaceId("");
    void deleteStoredValue(TOKEN_KEY);
    void deleteStoredValue(WORKSPACE_KEY);
    setBootstrap((current) => ({ ...current, session: null }));
  }

  return <ThemeProvider theme={bootstrap.theme}>{bootstrap.status === "loading" ? <SafeAreaView style={styles.safe}><View style={styles.loading}><ActivityIndicator size="large" color="#126f5b" /></View></SafeAreaView> : !bootstrap.apiUrl ? <SafeAreaView style={styles.safe}><View style={styles.setupInner}><Text style={styles.title}>Configuration indisponible</Text><Text style={styles.subtitle}>L’adresse EXPO_PUBLIC_API_URL n’est pas définie pour cette version de l’application.</Text></View></SafeAreaView> : !bootstrap.session ? <LoginScreen apiUrl={bootstrap.apiUrl} tokenKey={TOKEN_KEY} onLogin={handleLogin} /> : <WorkspaceScreen key={bootstrap.session.workspaceId || "default-workspace"} apiUrl={bootstrap.apiUrl} token={bootstrap.session.token} user={bootstrap.session.user} workspaceId={bootstrap.session.workspaceId} theme={bootstrap.theme} onThemeChange={saveTheme} onUserChange={(user) => setBootstrap((current) => ({ ...current, session: { ...current.session, user } }))} onWorkspaceChange={switchWorkspace} onClearCache={clearStoredCache} onLogout={handleLogout} notificationOrderId={notificationOrderId} onNotificationHandled={() => setNotificationOrderId(null)} appVersion="1.0.0" />}</ThemeProvider>;
}

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}
