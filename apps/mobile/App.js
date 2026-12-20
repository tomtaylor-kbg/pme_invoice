import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Pressable,
  StatusBar,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { request, setCurrentUserScope, setCurrentWorkspaceId } from "./src/api";
import * as Notifications from "expo-notifications";
import { LoginScreen } from "./src/screens/LoginScreen";
import { WorkspaceScreen } from "./src/screens/WorkspaceScreen";
import {
  clearStoredCache,
  deleteStoredValue,
  getStoredValue,
  setStoredValue,
} from "./src/storage";
import {
  createNotificationIntentQueue,
  registerForPushNotifications,
  removePushToken,
} from "./src/notifications";
import { styles, ThemeProvider, useTheme, useThemeStyles } from "./src/styles";

const API_URL = (process.env.EXPO_PUBLIC_API_URL || "")
  .trim()
  .replace(/\/$/, "");
const TOKEN_KEY = "facturation.mobile.session";
const THEME_KEY = "facturation.mobile.theme";
const WORKSPACE_KEY = "facturation.mobile.workspace";
const PUSH_REGISTRATION_WAIT_TIMEOUT_MS = 2500;

function UnavailableScreen({ kind, onRetry, onThemeChange }) {
  const isNetwork = kind === "network";
  const themeStyles = useThemeStyles();
  const { theme } = useTheme();
  return (
    <SafeAreaView style={themeStyles.safe}>
      <View style={themeStyles.unavailablePage}>
        <View style={themeStyles.unavailableTopbar}>
          <View style={themeStyles.unavailableBrand}>
            <View style={themeStyles.unavailableBrandMark}>
              <Image
                source={require("./assets/ozotoo-icon.png")}
                style={themeStyles.unavailableBrandImage}
                resizeMode="contain"
              />
            </View>
            <Text style={themeStyles.unavailableBrandName}>Ozotoo Invoice</Text>
          </View>
          <Pressable
            onPress={() => onThemeChange?.(theme === "dark" ? "light" : "dark")}
            style={themeStyles.themeToggle}
            accessibilityRole="button"
            accessibilityLabel={
              theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre"
            }
          >
            <Ionicons
              name={theme === "dark" ? "sunny-outline" : "moon-outline"}
              size={19}
              color={theme === "dark" ? "#fbbf24" : "#2563eb"}
            />
          </Pressable>
        </View>
        <View style={themeStyles.unavailableContent}>
          <View style={themeStyles.unavailableIcon}>
            <Ionicons
              name={isNetwork ? "cloud-offline-outline" : "server-outline"}
              size={38}
              color="#2563eb"
            />
          </View>
          <Text style={themeStyles.unavailableEyebrow}>
            {isNetwork ? "Connexion réseau" : "Service de données"}
          </Text>
          <Text style={themeStyles.unavailableTitle}>
            {isNetwork ? "Vous êtes hors ligne" : "Service temporairement indisponible"}
          </Text>
          <Text style={themeStyles.unavailableDescription}>
            {isNetwork
              ? "Nous n’arrivons pas à joindre le serveur. Vérifiez votre connexion Internet puis réessayez."
              : "Le serveur ou la base de données ne répond pas pour le moment. Vos données locales sont conservées."
            }
          </Text>
          <Pressable onPress={onRetry} style={themeStyles.unavailableRetry}>
            <Ionicons name="refresh-outline" size={19} color="#fff" />
            <Text style={themeStyles.unavailableRetryText}>Réessayer</Text>
          </Pressable>
          <Text style={themeStyles.unavailableHint}>
            Contactez le support si le problème persiste.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

function selectWorkspace(user, storedId) {
  const workspaces = Array.isArray(user?.workspaces) ? user.workspaces : [];
  return (
    workspaces.find((workspace) => workspace.id === storedId) ||
    workspaces.find((workspace) => workspace.isDefault) ||
    workspaces[0] ||
    null
  );
}

function AppContent() {
  const themeStyles = useThemeStyles();
  const [bootstrap, setBootstrap] = useState({
    status: "loading",
    apiUrl: API_URL,
    theme: "light",
    session: null,
    error: "",
    errorKind: "service",
  });
  const [notificationIntent, setNotificationIntent] = useState(null);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const pushTokenRef = useRef(null);
  const inFlightPushRegistrationsRef = useRef(new Set());
  const logoutInFlightRef = useRef(false);
  const sessionGenerationRef = useRef(0);
  const activeSessionTokenRef = useRef("");
  const notificationIntentRef = useRef(null);
  const notificationQueueRef = useRef(null);
  const previousNotificationSessionRef = useRef("");
  if (!notificationQueueRef.current) {
    notificationQueueRef.current = createNotificationIntentQueue();
  }

  function deliverNextNotificationIntent() {
    if (notificationIntentRef.current || !activeSessionTokenRef.current) return;
    const nextIntent = notificationQueueRef.current.takeForSession(activeSessionTokenRef.current);
    if (!nextIntent) return;
    notificationIntentRef.current = nextIntent;
    setNotificationIntent(nextIntent);
  }

  function handleNotificationResponse(response) {
    if (!notificationQueueRef.current.receive(response)) return;
    deliverNextNotificationIntent();
  }

  function handleNotificationHandled() {
    notificationIntentRef.current = null;
    setNotificationIntent(null);
    deliverNextNotificationIntent();
  }

  function handlePushTokenRegistered(
    pushToken,
    registeredForSessionToken = activeSessionTokenRef.current,
  ) {
    if (!pushToken || logoutInFlightRef.current) return;
    if (
      !activeSessionTokenRef.current ||
      registeredForSessionToken !== activeSessionTokenRef.current
    ) {
      return;
    }
    pushTokenRef.current = pushToken;
  }

  function runPushRegistration(
    targetApiUrl,
    targetSessionToken,
    { generation = sessionGenerationRef.current, isManual = false } = {},
  ) {
    const shouldContinue = () =>
      !logoutInFlightRef.current &&
      sessionGenerationRef.current === generation &&
      activeSessionTokenRef.current === targetSessionToken;

    if (!targetApiUrl || !targetSessionToken || !shouldContinue()) {
      return Promise.resolve(null);
    }

    let rawPromise;
    try {
      rawPromise = registerForPushNotifications(
        targetApiUrl,
        targetSessionToken,
        { shouldContinue },
      );
    } catch (error) {
      if (isManual && !shouldContinue() && error && typeof error === "object") {
        error.cancelledByLogout = true;
      }
      return Promise.reject(error);
    }

    const entry = { sessionToken: targetSessionToken, generation, promise: null };
    const trackedPromise = Promise.resolve(rawPromise)
      .then((pushToken) => {
        if (pushToken && shouldContinue()) {
          handlePushTokenRegistered(pushToken, targetSessionToken);
        }
        return pushToken || null;
      })
      .catch((error) => {
        if (isManual && !shouldContinue() && error && typeof error === "object") {
          error.cancelledByLogout = true;
        }
        throw error;
      })
      .finally(() => {
        inFlightPushRegistrationsRef.current.delete(entry);
      });

    entry.promise = trackedPromise.catch(() => null);
    inFlightPushRegistrationsRef.current.add(entry);
    return trackedPromise;
  }

  function handleManualPushRegistration(targetApiUrl, targetSessionToken) {
    return runPushRegistration(targetApiUrl, targetSessionToken, {
      generation: sessionGenerationRef.current,
      isManual: true,
    });
  }

  function retryBootstrap() {
    setBootstrap((current) => ({ ...current, status: "loading" }));
    setBootstrapAttempt((attempt) => attempt + 1);
  }

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const [token, savedTheme, savedWorkspaceId] = await Promise.all([
          getStoredValue(TOKEN_KEY),
          getStoredValue(THEME_KEY),
          getStoredValue(WORKSPACE_KEY),
        ]);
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
          } catch (error) {
            if (error.status !== 401) throw error;
            await deleteStoredValue(TOKEN_KEY);
          }
        }
        if (active) {
          sessionGenerationRef.current += 1;
          activeSessionTokenRef.current = session?.token || "";
          pushTokenRef.current = null;
          setBootstrap({ status: "ready", apiUrl, theme, session, error: "" });
        }
      } catch (error) {
        if (active) {
          setBootstrap((current) => ({
            ...current,
            status: "error",
            error: error.message || "Impossible de vérifier la session.",
            errorKind: error.kind || (error.status >= 500 ? "service" : "network"),
          }));
        }
      }
    }

    void restoreSession();
    return () => {
      active = false;
    };
  }, [bootstrapAttempt]);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse,
    );
    Notifications.getLastNotificationResponseAsync()
      .then(handleNotificationResponse)
      .catch(() => {});
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const sessionToken = bootstrap.session?.token || "";
    const previousSessionToken = previousNotificationSessionRef.current;
    if (previousSessionToken && sessionToken && previousSessionToken !== sessionToken) {
      notificationQueueRef.current.clearSession();
      notificationIntentRef.current = null;
      setNotificationIntent(null);
    }
    previousNotificationSessionRef.current = sessionToken;
    if (sessionToken) {
      activeSessionTokenRef.current = sessionToken;
      deliverNextNotificationIntent();
    }
  }, [bootstrap.session?.token]);

  useEffect(() => {
    if (bootstrap.status !== "error") return undefined;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") retryBootstrap();
    });
    return () => subscription.remove();
  }, [bootstrap.status]);

  useEffect(() => {
    if (!bootstrap.session || !bootstrap.apiUrl) {
      activeSessionTokenRef.current = "";
      pushTokenRef.current = null;
      return undefined;
    }
    let active = true;
    const sessionToken = bootstrap.session.token;
    const generation = sessionGenerationRef.current;
    activeSessionTokenRef.current = sessionToken;
    runPushRegistration(bootstrap.apiUrl, sessionToken, { generation })
      .then((pushToken) => {
        if (active && sessionGenerationRef.current === generation) {
          handlePushTokenRegistered(pushToken, sessionToken);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bootstrap.apiUrl, bootstrap.session?.token]);

  function saveTheme(value) {
    const theme = value === "dark" ? "dark" : "light";
    setBootstrap((current) => ({ ...current, theme }));
    void setStoredValue(THEME_KEY, theme);
  }

  function handleLogin(user, token) {
    const workspace = selectWorkspace(user);
    sessionGenerationRef.current += 1;
    activeSessionTokenRef.current = token || "";
    pushTokenRef.current = null;
    setCurrentUserScope(user?.id);
    setCurrentWorkspaceId(workspace?.id);
    if (workspace?.id) void setStoredValue(WORKSPACE_KEY, workspace.id);
    setBootstrap((current) => ({
      ...current,
      session: { user, token, workspaceId: workspace?.id || "" },
    }));
  }

  function switchWorkspace(workspaceId) {
    const workspace = selectWorkspace(bootstrap.session?.user, workspaceId);
    if (!workspace) return;
    setCurrentWorkspaceId(workspace.id);
    void setStoredValue(WORKSPACE_KEY, workspace.id);
    setBootstrap((current) => ({
      ...current,
      session: { ...current.session, workspaceId: workspace.id },
    }));
  }

  async function handleLogout() {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    const logoutGeneration = sessionGenerationRef.current;
    sessionGenerationRef.current += 1;
    activeSessionTokenRef.current = "";

    const sessionToken = bootstrap.session?.token || "";
    const apiUrl = bootstrap.apiUrl;
    const pendingRegistrations = [...inFlightPushRegistrationsRef.current]
      .filter((entry) => entry.sessionToken === sessionToken && entry.generation === logoutGeneration)
      .map((entry) => entry.promise);
    const pushTokensToRemove = new Set();
    if (pushTokenRef.current) pushTokensToRemove.add(pushTokenRef.current);
    let logoutError = null;
    try {
      if (pendingRegistrations.length > 0) {
        let timeoutId = null;
        try {
          const waitPromise = Promise.allSettled(pendingRegistrations);
          const timeoutPromise = new Promise((resolve) => {
            timeoutId = setTimeout(() => resolve(null), PUSH_REGISTRATION_WAIT_TIMEOUT_MS);
          });
          const settled = await Promise.race([waitPromise, timeoutPromise]);
          if (Array.isArray(settled)) {
            for (const result of settled) {
              if (result.status === "fulfilled" && result.value) pushTokensToRemove.add(result.value);
            }
          }
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
        }
      }
      if (apiUrl && sessionToken && pushTokensToRemove.size > 0) {
        for (const pushToken of pushTokensToRemove) {
          try {
            await removePushToken(apiUrl, sessionToken, pushToken);
          } catch {
            // Une erreur réseau ou 401 sur le nettoyage push ne doit pas bloquer la déconnexion.
          }
        }
      }
      pushTokenRef.current = null;
      notificationQueueRef.current.clearSession();
      notificationIntentRef.current = null;
      setNotificationIntent(null);
      if (apiUrl && sessionToken) {
      try {
        await request(apiUrl, "/api/auth/logout", {
          token: sessionToken,
          method: "POST",
        });
      } catch (error) {
        if (error?.status !== 401) logoutError = error;
      }
      }
    } finally {
      pushTokenRef.current = null;
      try {
      await Promise.all([
        deleteStoredValue(TOKEN_KEY),
        deleteStoredValue(WORKSPACE_KEY),
      ]);
      } catch (error) {
        logoutError = logoutError || error;
      }
      setCurrentUserScope("");
      setCurrentWorkspaceId("");
      setBootstrap((current) => ({ ...current, session: null }));
      logoutInFlightRef.current = false;
    }
    if (logoutError) {
      Alert.alert(
        "Déconnexion incomplète",
        `Le serveur n’a pas confirmé la révocation de la session. ${logoutError.message}`,
      );
    }
  }

  return (
    <ThemeProvider theme={bootstrap.theme}>
      <StatusBar
        barStyle={bootstrap.theme === "dark" ? "light-content" : "dark-content"}
        backgroundColor={bootstrap.theme === "dark" ? "#111827" : "#f3f5f2"}
      />
      {bootstrap.status === "loading" ? (
        <SafeAreaView style={themeStyles.safe}>
          <View style={themeStyles.loading}>
            <Image
              source={require("./assets/ozotoo-icon.png")}
              style={themeStyles.loadingLogo}
              resizeMode="contain"
            />
            <ActivityIndicator
              size="large"
              color={bootstrap.theme === "dark" ? "#60a5fa" : "#126f5b"}
              style={themeStyles.loadingSpinner}
            />
          </View>
        </SafeAreaView>
      ) : bootstrap.status === "error" ? (
        <UnavailableScreen
          kind={bootstrap.errorKind}
          onRetry={retryBootstrap}
          onThemeChange={saveTheme}
        />
      ) : !bootstrap.apiUrl ? (
        <SafeAreaView style={styles.safe}>
          <View style={styles.setupInner}>
            <Text style={styles.title}>Configuration indisponible</Text>
            <Text style={styles.subtitle}>
              L’adresse EXPO_PUBLIC_API_URL n’est pas définie pour cette version
              de l’application.
            </Text>
          </View>
        </SafeAreaView>
      ) : !bootstrap.session ? (
        <LoginScreen
          apiUrl={bootstrap.apiUrl}
          tokenKey={TOKEN_KEY}
          onLogin={handleLogin}
          onThemeChange={saveTheme}
        />
      ) : (
        <WorkspaceScreen
          key={bootstrap.session.workspaceId || "default-workspace"}
          apiUrl={bootstrap.apiUrl}
          token={bootstrap.session.token}
          user={bootstrap.session.user}
          workspaceId={bootstrap.session.workspaceId}
          theme={bootstrap.theme}
          onThemeChange={saveTheme}
          onUserChange={(user) =>
            setBootstrap((current) => ({
              ...current,
              session: { ...current.session, user },
            }))
          }
          onWorkspaceChange={switchWorkspace}
          onRegisterPushToken={handleManualPushRegistration}
          onPushTokenRegistered={handlePushTokenRegistered}
          onClearCache={clearStoredCache}
          onLogout={handleLogout}
          notificationOrderId={notificationIntent?.type === "order" ? notificationIntent.id : null}
          notificationIntent={notificationIntent}
          onNotificationHandled={handleNotificationHandled}
          appVersion="1.0.0"
        />
      )}
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}
