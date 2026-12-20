import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { request } from "../src/api";
import {
  createNotificationIntentQueue,
  normalizeNotificationIntent,
  registerForPushNotifications,
} from "../src/notifications";

jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: "ExponentPushToken[abc]" }),
}));
jest.mock("expo-device", () => ({ isDevice: true }));
jest.mock("expo-constants", () => ({
  expoConfig: { extra: { eas: { projectId: "eas-project-1" } } },
  easConfig: null,
}));
jest.mock("../src/api", () => ({
  request: jest.fn().mockResolvedValue(undefined),
}));

describe("notifications P2-A", () => {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = "android";
    Device.isDevice = true;
    Constants.expoConfig = { extra: { eas: { projectId: "eas-project-1" } } };
    Notifications.getPermissionsAsync.mockResolvedValue({ status: "granted" });
  });
  afterAll(() => {
    Platform.OS = originalOS;
  });

  test("n'envoie aucun POST si shouldContinue devient faux après getExpoPushTokenAsync", async () => {
    let continueFlag = true;
    let resolveToken;
    Notifications.getExpoPushTokenAsync.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveToken = resolve;
      }),
    );
    const pending = registerForPushNotifications("https://api.example.test", "tok", {
      shouldContinue: () => continueFlag,
    });
    continueFlag = false;
    resolveToken({ data: "ExponentPushToken[late-token]" });
    const result = await pending;
    expect(result).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  function response(data, identifier, content = {}) {
    return {
      notification: {
        date: "2026-12-20T10:00:00.000Z",
        request: { identifier, content: { ...content, data } },
      },
    };
  }

  test("normalise les trois types de notification métier", () => {
    expect(normalizeNotificationIntent(response({ type: "order_created", orderId: " order-1 " }))).toEqual({ type: "order", id: "order-1", workspaceId: null });
    expect(normalizeNotificationIntent(response({ type: "need_request_submitted", needRequestId: "need-1" }))).toEqual({ type: "need_request", id: "need-1", workspaceId: null });
    expect(normalizeNotificationIntent(response({ type: "cash_session_closed", sessionId: "session-1", workspaceId: "ws-1" }))).toEqual({ type: "cash_session", id: "session-1", workspaceId: "ws-1" });
  });

  test("rejette les identifiants manquants, les incohérences et les types inconnus", () => {
    expect(normalizeNotificationIntent(response({ type: "order_created" }))).toBeNull();
    expect(normalizeNotificationIntent(response({ type: "need_request_submitted", needRequestId: "   " }))).toBeNull();
    expect(normalizeNotificationIntent(response({ type: "order_created", sessionId: "session-1" }))).toBeNull();
    expect(normalizeNotificationIntent(response({ type: "unknown_event", orderId: "order-1" }))).toBeNull();
  });

  test("ignore les notifications de test", () => {
    expect(normalizeNotificationIntent(response({ type: "test_notification" }))).toBeNull();
    expect(normalizeNotificationIntent(response({ type: "order-badge", count: 2 }))).toBeNull();
  });

  test("déduplique listener et réponse initiale par identifiant Expo", () => {
    const queue = createNotificationIntentQueue();
    const notification = response({ type: "order_created", orderId: "order-1" }, "expo-1");
    expect(queue.receive(notification)).toEqual({ type: "order", id: "order-1", workspaceId: null });
    expect(queue.receive(notification)).toBeNull();
    expect(queue.pendingCount()).toBe(1);
  });

  test("utilise un fallback déterministe lorsque l'identifiant Expo est absent", () => {
    const queue = createNotificationIntentQueue();
    const notification = response({ type: "order_created", orderId: "order-1" });
    expect(queue.receive(notification)).not.toBeNull();
    expect(queue.receive(notification)).toBeNull();
    expect(queue.pendingCount()).toBe(1);
  });

  test("conserve deux événements distincts concernant la même commande", () => {
    const queue = createNotificationIntentQueue();
    queue.receive(response({ type: "order_created", orderId: "order-1" }, "expo-created"));
    queue.receive(response({ type: "order_resumed", orderId: "order-1" }, "expo-resumed"));
    expect(queue.pendingCount()).toBe(2);
    expect(queue.takeForSession("session-a")).toEqual({ type: "order", id: "order-1", workspaceId: null });
    expect(queue.takeForSession("session-a")).toEqual({ type: "order", id: "order-1", workspaceId: null });
  });

  test("conserve avant authentification puis transmet après disponibilité de la session", () => {
    const queue = createNotificationIntentQueue();
    queue.receive(response({ type: "need_request_submitted", needRequestId: "need-1" }, "expo-need"));
    expect(queue.pendingCount()).toBe(1);
    expect(queue.takeForSession("session-a")).toEqual({ type: "need_request", id: "need-1", workspaceId: null });
  });

  test("une intention est consommable une seule fois", () => {
    const queue = createNotificationIntentQueue();
    queue.receive(response({ type: "cash_session_opened", sessionId: "session-1" }, "expo-session"));
    expect(queue.takeForSession("session-a")).toEqual({ type: "cash_session", id: "session-1", workspaceId: null });
    expect(queue.takeForSession("session-a")).toBeNull();
  });

  test("ne transmet pas une intention à une nouvelle session sans contrôle", () => {
    const queue = createNotificationIntentQueue();
    queue.receive(response({ type: "order_created", orderId: "order-1" }, "expo-old"));
    expect(queue.takeForSession("session-a")).toEqual({ type: "order", id: "order-1", workspaceId: null });
    queue.receive(response({ type: "need_request_submitted", needRequestId: "need-old" }, "expo-pending"));
    expect(queue.takeForSession("session-b")).toBeNull();
    expect(queue.pendingCount()).toBe(0);
  });
});
