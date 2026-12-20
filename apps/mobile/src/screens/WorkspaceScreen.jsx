import { useEffect, useRef, useState } from "react";
import {
  AppState,
  BackHandler,
  Modal,
  PanResponder,
  Pressable,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { CashScreen } from "./CashScreen";
import { ClientDetailScreen } from "./ClientDetailScreen";
import { ClientsScreen } from "./ClientsScreen";
import { InvoicesScreen } from "./InvoicesScreen";
import { OrdersScreen } from "./OrdersScreen";
import { OrderDetailScreen } from "./OrderDetailScreen";
import { DashboardScreen } from "./DashboardScreen";
import { OrdersDashboardScreen } from "./OrdersDashboardScreen";
import { InvoiceDetailScreen } from "./InvoiceDetailScreen";
import { NeedRequestsScreen } from "./NeedRequestsScreen";
import { UserSettingsModal } from "../components/UserSettingsModal";
import { ConfirmationModal } from "../components/ConfirmationModal";
import { UserProfileModal } from "../components/UserProfileModal";
import { useThemeStyles } from "../styles";
import { listItems, request } from "../api";
import { notifyLocalOrderBadge } from "../notifications";

const tabLabels = {
  dashboard: "Accueil",
  invoices: "Factures",
  orders: "Commandes",
  cash: "Caisse",
  needRequests: "États de besoins",
};

export function WorkspaceScreen({
  apiUrl,
  token,
  user,
  workspaceId,
  theme,
  onThemeChange,
  onUserChange,
  onWorkspaceChange,
  onRegisterPushToken,
  onPushTokenRegistered,
  onClearCache,
  onLogout,
  notificationOrderId,
  notificationIntent,
  onNotificationHandled,
  appVersion,
}) {
  const styles = useThemeStyles();
  const insets = useSafeAreaInsets();
  const [route, setRoute] = useState({ type: "tab", view: "dashboard" });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [quitConfirmation, setQuitConfirmation] = useState(false);
  const [orderBadgeCount, setOrderBadgeCount] = useState(0);
  const [needRequestBadgeCount, setNeedRequestBadgeCount] = useState(0);
  const [notificationWorkspaceMessage, setNotificationWorkspaceMessage] = useState("");
  const [dataSyncKey, setDataSyncKey] = useState(0);
  const previousBadgeCount = useRef(null);
  const previousReadyCount = useRef(null);
  const previousOtherCount = useRef(null);
  const handledNotificationKey = useRef("");
  const pollingContextRef = useRef(null);
  const badgeScope = useRef("");
  const workspaces = Array.isArray(user?.workspaces) ? user.workspaces : [];
  const currentWorkspace =
    workspaces.find((workspace) => workspace.id === workspaceId) ||
    workspaces[0];
  const canAccessNeedRequests = ["admin", "director", "cashier"].includes(user?.role);
  function isCurrentPollingContext(context) {
    return pollingContextRef.current === context && context.mounted && context.active;
  }
  async function refreshOrderBadge(context) {
    if (!isCurrentPollingContext(context)) return;
    if (context.inFlight) {
      context.refreshRequested = true;
      return;
    }
    context.inFlight = true;
    context.refreshRequested = false;
    const requestGeneration = context.lifecycleGeneration;
    try {
      const path =
        user?.role === "order_operator"
          ? "/api/orders?view=assigned&page=1&pageSize=1"
          : "/api/orders?page=1&pageSize=100";
      const payload = await request(apiUrl, path, { token });
      if (!isCurrentPollingContext(context) || requestGeneration !== context.lifecycleGeneration) return;
      const items = listItems(payload);
      const isOperator = user?.role === "order_operator";
      const count = isOperator
        ? payload?.pagination?.total || items.length
        : items.filter((order) =>
            new Set([
              "pending",
              "ready",
              "assigned",
              "processing",
              "blocked",
            ]).has(order.status),
          ).length;
      const readyCount = isOperator
        ? 0
        : items.filter((order) => order.status === "ready").length;
      const otherCount = count - readyCount;
      const scope = `${user?.id || ""}:${workspaceId || ""}`;
      if (badgeScope.current !== scope) {
        badgeScope.current = scope;
        previousBadgeCount.current = null;
        previousReadyCount.current = null;
        previousOtherCount.current = null;
      }
      if (
        previousReadyCount.current !== null &&
        readyCount > previousReadyCount.current
      ) {
        void notifyLocalOrderBadge(
          count,
          previousBadgeCount.current,
          "Commandes prêtes",
          "ready-orders",
          readyCount - previousReadyCount.current,
        ).catch(() => {});
      }
      if (
        previousOtherCount.current !== null &&
        otherCount > previousOtherCount.current
      ) {
        void notifyLocalOrderBadge(
          count,
          previousBadgeCount.current ?? 0,
          "Nouvelles commandes",
          "order-badge",
          otherCount - previousOtherCount.current,
        ).catch(() => {});
      }
      previousBadgeCount.current = count;
      previousReadyCount.current = readyCount;
      previousOtherCount.current = otherCount;
      setOrderBadgeCount(count);
      setDataSyncKey((current) => current + 1);
    } catch {
      // Une erreur réseau ne modifie ni les compteurs ni les références courantes.
    } finally {
      context.inFlight = false;
      if (isCurrentPollingContext(context) && context.refreshRequested) {
        context.refreshRequested = false;
        void refreshOrderBadge(context);
      }
    }
  }
  async function refreshNeedRequestBadge() {
    if (!canAccessNeedRequests) return;
    try {
      const payload = await request(apiUrl, "/api/need-requests", { token });
      setNeedRequestBadgeCount(listItems(payload).filter((record) => record.status === "submitted").length);
    } catch {
      setNeedRequestBadgeCount(0);
    }
  }
  useEffect(() => {
    const context = {
      key: `${apiUrl}:${token}:${user?.id || ""}:${workspaceId || ""}`,
      mounted: true,
      active: (AppState.currentState || "active") === "active",
      inFlight: false,
      refreshRequested: false,
      lifecycleGeneration: 0,
      timer: null,
    };
    pollingContextRef.current = context;
    const startTimer = () => {
      if (!context.active || !context.mounted || context.timer) return;
      context.timer = setInterval(() => {
        void refreshOrderBadge(context);
      }, 15000);
    };
    const stopTimer = () => {
      if (!context.timer) return;
      clearInterval(context.timer);
      context.timer = null;
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (pollingContextRef.current !== context || !context.mounted) return;
      if (state === "active") {
        context.lifecycleGeneration += 1;
        context.active = true;
        void refreshOrderBadge(context);
        startTimer();
      } else {
        context.lifecycleGeneration += 1;
        context.active = false;
        stopTimer();
      }
    });
    if (context.active) {
      void refreshOrderBadge(context);
      startTimer();
    }
    return () => {
      context.mounted = false;
      context.active = false;
      context.lifecycleGeneration += 1;
      stopTimer();
      subscription.remove();
      if (pollingContextRef.current === context) pollingContextRef.current = null;
    };
  }, [apiUrl, token, user?.id, user?.role, workspaceId]);
  useEffect(() => {
    refreshNeedRequestBadge();
    const timer = setInterval(refreshNeedRequestBadge, 15000);
    return () => clearInterval(timer);
  }, [apiUrl, token, user?.id, user?.role, workspaceId, canAccessNeedRequests]);
  function openInvoice(invoice) {
    const invoiceId = invoice?.id || invoice?.invoiceId;
    if (invoiceId) setRoute({ type: "invoice", invoiceId, returnRoute: route });
  }
  function openClient(client) {
    setRoute({ type: "client", client, returnRoute: route });
  }
  function openOrder(order) {
    if (order?.id)
      setRoute({ type: "order", orderId: order.id, returnRoute: route });
  }
  useEffect(() => {
    if (!notificationIntent && !notificationOrderId) {
      handledNotificationKey.current = "";
      return;
    }
    const intent = notificationIntent || {
      type: "order",
      id: notificationOrderId,
      workspaceId: null,
    };
    const intentKey = `${intent.type}:${intent.id}:${intent.workspaceId || ""}`;
    if (!intent.id || handledNotificationKey.current === intentKey) return;
    handledNotificationKey.current = intentKey;
    if (intent.workspaceId && intent.workspaceId !== workspaceId) {
      setNotificationWorkspaceMessage(
        "Cette notification concerne un autre Bureau. Sélectionnez ce Bureau pour consulter son contenu.",
      );
      onNotificationHandled?.();
      return;
    }
    setNotificationWorkspaceMessage("");
    if (intent.type === "order") {
      openOrder({ id: intent.id });
      onNotificationHandled?.();
      return;
    }
    if (intent.type === "need_request") {
      if (!canAccessNeedRequests) {
        onNotificationHandled?.();
        return;
      }
      setRoute({ type: "tab", view: "needRequests" });
      return;
    }
    if (intent.type === "cash_session") {
      const canAccessCash = ["admin", "director", "accountant", "cashier"].includes(user?.role);
      if (!canAccessCash) {
        onNotificationHandled?.();
        return;
      }
      setRoute({ type: "tab", view: "cash" });
      return;
    }
    onNotificationHandled?.();
  }, [notificationIntent, notificationOrderId, canAccessNeedRequests, user?.role]);
  useEffect(() => {
    if (route.type === "tab" && route.view === "needRequests" && !canAccessNeedRequests) {
      setRoute({ type: "tab", view: "dashboard" });
    }
  }, [route.type, route.view, canAccessNeedRequests]);
  function goBack() {
    setRoute(route.returnRoute || { type: "tab", view: "dashboard" });
  }
  function quitApplication() {
    setQuitConfirmation(true);
  }
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (route.type !== "tab") {
          goBack();
        } else {
          quitApplication();
        }
        return true;
      },
    );
    return () => subscription.remove();
  }, [route]);
  const view =
    route.type === "tab" ? route.view : route.returnRoute?.view || "dashboard";
  const dashboard = ["order_manager", "order_operator"].includes(user?.role) ? (
    <OrdersDashboardScreen
      apiUrl={apiUrl}
      token={token}
      role={user.role}
      onOrderPress={openOrder}
      syncKey={dataSyncKey}
    />
  ) : (
    <DashboardScreen
      apiUrl={apiUrl}
      token={token}
      onInvoicePress={openInvoice}
      onViewInvoices={() => setRoute({ type: "tab", view: "invoices" })}
    />
  );
  const content =
    route.type === "invoice" ? (
      <InvoiceDetailScreen
        apiUrl={apiUrl}
        token={token}
        invoiceId={route.invoiceId}
        onBack={goBack}
      />
    ) : route.type === "client" ? (
      <ClientDetailScreen client={route.client} onBack={goBack} />
    ) : route.type === "order" ? (
      <OrderDetailScreen
        apiUrl={apiUrl}
        token={token}
        orderId={route.orderId}
        role={user?.role}
        onBack={goBack}
      />
    ) : (
      {
        dashboard,
        invoices: (
          <InvoicesScreen
            apiUrl={apiUrl}
            token={token}
            onInvoicePress={openInvoice}
          />
        ),
        orders: (
          <OrdersScreen
            apiUrl={apiUrl}
            token={token}
            onOrderPress={openOrder}
            syncKey={dataSyncKey}
          />
        ),
        clients: (
          <ClientsScreen
            apiUrl={apiUrl}
            token={token}
            onClientPress={openClient}
          />
        ),
        cash: (
          <CashScreen
            apiUrl={apiUrl}
            token={token}
            notificationSessionId={notificationIntent?.type === "cash_session" ? notificationIntent.id : null}
            onNotificationHandled={onNotificationHandled}
          />
        ),
        needRequests: (
          <NeedRequestsScreen
            apiUrl={apiUrl}
            token={token}
            role={user?.role}
            onPendingCountChange={setNeedRequestBadgeCount}
            notificationNeedRequestId={notificationIntent?.type === "need_request" ? notificationIntent.id : null}
            onNotificationHandled={onNotificationHandled}
          />
        ),
      }[view]
    );
  const title =
    route.type === "invoice"
      ? "Détail facture"
      : route.type === "client"
        ? "Fiche client"
        : route.type === "order"
          ? "Détail commande"
          : tabLabels[view];
  const operationalRole = ["order_manager", "order_operator"].includes(
    user?.role,
  );
  const tabs = [
    ["dashboard", "Accueil", "home-outline", "home"],
    ["invoices", "Factures", "receipt-outline", "receipt"],
    ["orders", "Commandes", "clipboard-outline", "clipboard"],
    ["cash", "Caisse", "wallet-outline", "wallet"],
  ].filter(([key]) => !operationalRole || !["invoices", "cash"].includes(key));
  const swipeResponder = PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gestureState) =>
      route.type === "tab" &&
      Math.abs(gestureState.dx) > Math.abs(gestureState.dy) &&
      Math.abs(gestureState.dx) > 24,
    onPanResponderRelease: (_event, gestureState) => {
      if (Math.abs(gestureState.dx) < 60) return;
      const index = tabs.findIndex(([key]) => key === view);
      if (index === -1) return;
      const nextIndex = gestureState.dx < 0 ? index + 1 : index - 1;
      const nextTab = tabs[nextIndex];
      if (nextTab) setRoute({ type: "tab", view: nextTab[0] });
    },
  });
  function selectMore(action) {
    setMoreOpen(false);
    if (action === "clients" && user?.role !== "order_operator")
      setRoute({ type: "tab", view: "clients" });
    if (action === "needRequests" && canAccessNeedRequests)
      setRoute({ type: "tab", view: "needRequests" });
    if (action === "settings") setSettingsOpen(true);
  }
  const activeTabIconStyle = { borderRadius: 15, overflow: "visible" };
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.workspace}>
        <View style={styles.workspaceHeader}>
          <View>
            <Text style={styles.workspaceTitle}>{title}</Text>
            {route.type !== "tab" ? (
              <Text style={styles.muted}>Informations complètes</Text>
            ) : null}
            {currentWorkspace ? (
              <Pressable
                onPress={() => workspaces.length > 1 && setWorkspaceOpen(true)}
                accessibilityRole="button"
              >
                <Text style={styles.muted}>
                  Bureau : {currentWorkspace.name}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setProfileOpen(true)}
              style={styles.profileButton}
              accessibilityRole="button"
              accessibilityLabel="Ouvrir mon profil"
            >
              <Ionicons
                name="person-circle-outline"
                size={23}
                color={theme === "dark" ? "#93c5fd" : "#2563eb"}
              />
            </Pressable>
            <Pressable
              onPress={() => setSettingsOpen(true)}
              style={styles.settingsButton}
              accessibilityLabel="Ouvrir les paramètres utilisateur"
            >
              <Ionicons
                name="settings-outline"
                size={21}
                color={theme === "dark" ? "#93c5fd" : "#2563eb"}
              />
            </Pressable>
          </View>
        </View>
        <View style={styles.viewArea} {...swipeResponder.panHandlers}>
          {notificationWorkspaceMessage ? (
            <Text style={styles.error}>{notificationWorkspaceMessage}</Text>
          ) : null}
          {content}
        </View>
        {route.type === "tab" ? (
          <View
            style={[
              styles.tabbar,
              { paddingBottom: Math.max(insets.bottom, 8) },
            ]}
          >
            {tabs.map(([key, label, icon, activeIcon]) => (
              <Pressable
                key={key}
                onPress={() => setRoute({ type: "tab", view: key })}
                style={styles.tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: view === key }}
              >
                <View
                  style={[
                    styles.tabIcon,
                    view === key && styles.tabIconActive,
                    view === key && activeTabIconStyle,
                  ]}
                >
                  <Ionicons
                    name={view === key ? activeIcon : icon}
                    size={21}
                    color={
                      view === key
                        ? theme === "dark"
                          ? "#93c5fd"
                          : "#2563eb"
                        : theme === "dark"
                          ? "#cbd5e1"
                          : "#718079"
                    }
                  />
                  {key === "orders" && orderBadgeCount > 0 ? (
                    <View style={styles.tabBadge}>
                      <Text style={styles.tabBadgeText}>
                        {orderBadgeCount > 99 ? "99+" : orderBadgeCount}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  style={[styles.tabText, view === key && styles.tabTextActive]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setMoreOpen(true)}
              style={styles.tab}
              accessibilityRole="button"
            >
              <View style={styles.tabIcon}>
                <Text style={styles.moreIcon}>•••</Text>
              </View>
              <Text style={styles.tabText}>Plus</Text>
            </Pressable>
          </View>
        ) : null}
        <Modal
          animationType="slide"
          transparent
          visible={moreOpen}
          onRequestClose={() => setMoreOpen(false)}
        >
          <Pressable
            style={styles.moreBackdrop}
            onPress={() => setMoreOpen(false)}
          >
            <View style={styles.moreSheet}>
              <Text style={styles.modalTitle}>Plus</Text>
              <Pressable
                style={styles.moreAction}
                onPress={() => selectMore("clients")}
              >
                <View style={styles.moreActionContent}>
                  <Ionicons name="people-outline" size={21} color={styles.moreActionIcon.color} />
                  <Text style={styles.moreActionText}>Clients</Text>
                </View>
              </Pressable>
              {canAccessNeedRequests ? <Pressable style={styles.moreAction} onPress={() => selectMore("needRequests")}><View style={styles.moreActionRow}><View style={styles.moreActionContent}><Ionicons name="clipboard-outline" size={21} color={styles.moreActionIcon.color} /><Text style={styles.moreActionText}>États de besoins</Text></View>{needRequestBadgeCount > 0 ? <View style={styles.moreBadge}><Text style={styles.moreBadgeText}>{needRequestBadgeCount > 99 ? "99+" : needRequestBadgeCount}</Text></View> : null}</View></Pressable> : null}
              <Pressable
                style={styles.moreAction}
                onPress={() => selectMore("settings")}
              >
                <View style={styles.moreActionContent}>
                  <Ionicons name="settings-outline" size={21} color={styles.moreActionIcon.color} />
                  <Text style={styles.moreActionText}>Réglages</Text>
                </View>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
        <Modal
          animationType="slide"
          transparent
          visible={workspaceOpen}
          onRequestClose={() => setWorkspaceOpen(false)}
        >
          <Pressable
            style={styles.moreBackdrop}
            onPress={() => setWorkspaceOpen(false)}
          >
            <View style={styles.moreSheet}>
              <Text style={styles.modalTitle}>Choisir un Bureau</Text>
              {workspaces.map((workspace) => (
                <Pressable
                  key={workspace.id}
                  style={styles.moreAction}
                  onPress={() => {
                    setWorkspaceOpen(false);
                    onWorkspaceChange?.(workspace.id);
                  }}
                >
                  <Text style={styles.moreActionText}>
                    {workspace.name}
                    {workspace.id === workspaceId ? " · actif" : ""}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Modal>
        <UserSettingsModal
          visible={settingsOpen}
          apiUrl={apiUrl}
          token={token}
          theme={theme}
          onThemeChange={onThemeChange}
          onUserChange={onUserChange}
          onRegisterPushToken={onRegisterPushToken}
          onPushTokenRegistered={onPushTokenRegistered}
          onClearCache={onClearCache}
          appVersion={appVersion}
          onLogout={onLogout}
          onClose={() => setSettingsOpen(false)}
        />
        <ConfirmationModal
          visible={quitConfirmation}
          title="Voulez-vous quitter ?"
          message="Votre session restera enregistrée sur cet appareil."
          cancelLabel="Rester"
          confirmLabel="Quitter"
          destructive
          onCancel={() => setQuitConfirmation(false)}
          onConfirm={() => {
            BackHandler.exitApp();
            return true;
          }}
        />
        <UserProfileModal
          visible={profileOpen}
          apiUrl={apiUrl}
          token={token}
          user={user}
          onUserChange={onUserChange}
          onClose={() => setProfileOpen(false)}
        />
      </View>
    </SafeAreaView>
  );
}
