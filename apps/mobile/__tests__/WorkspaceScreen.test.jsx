import { act, render, waitFor } from "@testing-library/react-native";
import { AppState, Text } from "react-native";
import { WorkspaceScreen } from "../src/screens/WorkspaceScreen";
import { request } from "../src/api";
import { notifyLocalOrderBadge } from "../src/notifications";

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("../src/api", () => ({
  listItems: (payload) => payload?.items || payload?.data || [],
  request: jest.fn().mockResolvedValue({ items: [] }),
}));

jest.mock("../src/notifications", () => ({
  notifyLocalOrderBadge: jest.fn(),
}));

jest.mock("../src/screens/OrderDetailScreen", () => ({
  OrderDetailScreen: ({ orderId }) => {
    const { Text: MockText } = require("react-native");
    return <MockText>{`order-detail:${orderId}`}</MockText>;
  },
}));
jest.mock("../src/screens/NeedRequestsScreen", () => ({
  NeedRequestsScreen: ({ notificationNeedRequestId }) => {
    const { Text: MockText } = require("react-native");
    return <MockText>{`need-section:${notificationNeedRequestId || "none"}`}</MockText>;
  },
}));
jest.mock("../src/screens/CashScreen", () => ({
  CashScreen: ({ notificationSessionId }) => {
    const { Text: MockText } = require("react-native");
    return <MockText>{`cash-section:${notificationSessionId || "none"}`}</MockText>;
  },
}));
jest.mock("../src/screens/DashboardScreen", () => ({ DashboardScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>dashboard</MockText>; } }));
jest.mock("../src/screens/OrdersDashboardScreen", () => ({ OrdersDashboardScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>orders-dashboard</MockText>; } }));
jest.mock("../src/screens/OrdersScreen", () => ({ OrdersScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>orders</MockText>; } }));
jest.mock("../src/screens/InvoicesScreen", () => ({ InvoicesScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>invoices</MockText>; } }));
jest.mock("../src/screens/ClientsScreen", () => ({ ClientsScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>clients</MockText>; } }));
jest.mock("../src/screens/ClientDetailScreen", () => ({ ClientDetailScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>client-detail</MockText>; } }));
jest.mock("../src/screens/InvoiceDetailScreen", () => ({ InvoiceDetailScreen: () => { const { Text: MockText } = require("react-native"); return <MockText>invoice-detail</MockText>; } }));
jest.mock("../src/components/UserSettingsModal", () => ({ UserSettingsModal: () => null }));
jest.mock("../src/components/UserProfileModal", () => ({ UserProfileModal: () => null }));
jest.mock("../src/components/ConfirmationModal", () => ({ ConfirmationModal: () => null }));

function props(overrides = {}) {
  return {
    apiUrl: "https://api.example.test",
    token: "token",
    user: { id: "user-1", role: "admin", workspaces: [{ id: "workspace-1", name: "Bureau 1" }] },
    workspaceId: "workspace-1",
    theme: "light",
    onNotificationHandled: jest.fn(),
    ...overrides,
  };
}

describe("WorkspaceScreen notification destinations", () => {
  test("ouvre une commande et consomme une seule fois l'intention legacy-compatible", async () => {
    const onNotificationHandled = jest.fn();
    const screenProps = props({
      notificationOrderId: "order-1",
      notificationIntent: { type: "order", id: "order-1", workspaceId: null },
      onNotificationHandled,
    });
    const view = await render(<WorkspaceScreen {...screenProps} />);

    await waitFor(() => expect(view.getByText("order-detail:order-1")).toBeTruthy());
    expect(onNotificationHandled).toHaveBeenCalledTimes(1);
    await view.rerender(<WorkspaceScreen {...screenProps} />);
    expect(onNotificationHandled).toHaveBeenCalledTimes(1);
  });

  test("active la section des demandes de besoins et transmet son identifiant", async () => {
    const view = await render(
      <WorkspaceScreen {...props({ notificationIntent: { type: "need_request", id: "need-1", workspaceId: null } })} />,
    );

    await waitFor(() => expect(view.getByText("need-section:need-1")).toBeTruthy());
  });

  test("active la section caisse et transmet l'identifiant de session", async () => {
    const view = await render(
      <WorkspaceScreen {...props({ notificationIntent: { type: "cash_session", id: "session-1", workspaceId: null } })} />,
    );

    await waitFor(() => expect(view.getByText("cash-section:session-1")).toBeTruthy());
  });

  test("ne navigue pas vers une section interdite", async () => {
    const onNotificationHandled = jest.fn();
    const view = await render(
      <WorkspaceScreen
        {...props({
          user: { id: "user-1", role: "receptionist", workspaces: [{ id: "workspace-1", name: "Bureau 1" }] },
          notificationIntent: { type: "need_request", id: "need-1", workspaceId: null },
          onNotificationHandled,
        })}
      />,
    );

    await waitFor(() => expect(view.getByText("dashboard")).toBeTruthy());
    expect(view.queryByText("need-section:need-1")).toBeNull();
    expect(onNotificationHandled).toHaveBeenCalledTimes(1);
  });

  test("refuse une notification d'un autre Bureau sans changer de Bureau", async () => {
    const onNotificationHandled = jest.fn();
    const view = await render(
      <WorkspaceScreen
        {...props({
          notificationIntent: { type: "order", id: "order-other", workspaceId: "workspace-2" },
          onNotificationHandled,
        })}
      />,
    );

    await waitFor(() => expect(view.getByText(/Cette notification concerne un autre Bureau/i)).toBeTruthy());
    expect(view.queryByText("order-detail:order-other")).toBeNull();
    expect(onNotificationHandled).toHaveBeenCalledTimes(1);
  });
});
describe("WorkspaceScreen polling lifecycle", () => {
  let appStateHandler;
  let appStateSpy;
  let renderedViews;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    renderedViews = [];
    appStateHandler = null;
    appStateSpy = jest.spyOn(AppState, "addEventListener").mockImplementation((_event, handler) => {
      appStateHandler = handler;
      return { remove: jest.fn() };
    });
    AppState.currentState = "active";
    request.mockImplementation(async (_apiUrl, path) => {
      if (path.startsWith("/api/orders")) return { items: [] };
      return { items: [] };
    });
  });

  afterEach(async () => {
    for (const view of renderedViews) {
      await view.unmount();
    }
    appStateSpy.mockRestore();
    jest.useRealTimers();
  });

  async function flush() {
    await act(async () => {
      await Promise.resolve();
    });
  }

  async function renderPolling(overrides = {}) {
    const view = await render(
      <WorkspaceScreen
        {...props({
          notificationIntent: null,
          onNotificationHandled: undefined,
          ...overrides,
        })}
      />,
    );
    renderedViews.push(view);
    return view;
  }

  test("effectue le polling initial puis à chaque intervalle de 15 secondes", async () => {
    await renderPolling();
    await flush();
    expect(request.mock.calls.filter(([, path]) => path.startsWith("/api/orders"))).toHaveLength(1);

    await act(async () => {
      jest.advanceTimersByTime(15000);
      await Promise.resolve();
    });
    expect(request.mock.calls.filter(([, path]) => path.startsWith("/api/orders"))).toHaveLength(2);
  });

  test("nettoie le timer au démontage", async () => {
    const view = await renderPolling();
    await flush();
    await view.unmount();

    await act(async () => {
      jest.advanceTimersByTime(30000);
      await Promise.resolve();
    });
    expect(request.mock.calls.filter(([, path]) => path.startsWith("/api/orders"))).toHaveLength(1);
  });

  test("suspend le polling en arrière-plan et rafraîchit immédiatement au retour actif", async () => {
    await renderPolling();
    await flush();
    expect(appStateHandler).toEqual(expect.any(Function));

    await act(async () => {
      appStateHandler("background");
      jest.advanceTimersByTime(30000);
      await Promise.resolve();
    });
    expect(request.mock.calls.filter(([, path]) => path.startsWith("/api/orders"))).toHaveLength(1);

    await act(async () => {
      appStateHandler("active");
      await Promise.resolve();
    });
    expect(request.mock.calls.filter(([, path]) => path.startsWith("/api/orders"))).toHaveLength(2);
  });

  test("ne crée pas plusieurs timers lors de plusieurs transitions actives", async () => {
    await renderPolling();
    await flush();

    await act(async () => {
      appStateHandler("background");
      appStateHandler("active");
      appStateHandler("background");
      appStateHandler("active");
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(15000);
      await Promise.resolve();
    });
    expect(request.mock.calls.filter(([, path]) => path.startsWith("/api/orders"))).toHaveLength(4);
  });

  test.each([
    ["workspace", "workspace-a", "workspace-b"],
    ["session", "session-a", "session-b"],
  ])("ignore une réponse tardive après changement de %s", async (_label, firstToken, secondToken) => {
    const deferred = new Map();
    request.mockImplementation((_apiUrl, path, options) => {
      if (!path.startsWith("/api/orders")) return Promise.resolve({ items: [] });
      const token = options?.token;
      return new Promise((resolve) => {
        deferred.set(token, resolve);
      });
    });

    const firstProps = props({ token: firstToken, workspaceId: "workspace-a" });
    const view = await renderPolling(firstProps);
    await flush();
      await view.rerender(
      <WorkspaceScreen {...props({ token: secondToken, workspaceId: "workspace-b" })} />,
    );
    await flush();

    await act(async () => {
      deferred.get(firstToken)?.({ items: [{ id: "old-order", status: "pending" }] });
      deferred.get(secondToken)?.({ items: [] });
      await Promise.resolve();
    });

    expect(notifyLocalOrderBadge).not.toHaveBeenCalled();
  });

  test("ignore une réponse reçue après démontage", async () => {
    let resolveRequest;
    request.mockImplementation((_apiUrl, path) => {
      if (!path.startsWith("/api/orders")) return Promise.resolve({ items: [] });
      return new Promise((resolve) => {
        resolveRequest = resolve;
      });
    });
    const view = await renderPolling();
    await flush();
    await view.unmount();

    await act(async () => {
      resolveRequest({ items: [{ id: "late-order", status: "pending" }] });
      await Promise.resolve();
    });
    expect(notifyLocalOrderBadge).not.toHaveBeenCalled();
  });

  test("ne remet pas artificiellement le compteur à zéro après une erreur réseau", async () => {
    let calls = 0;
    request.mockImplementation(async (_apiUrl, path) => {
      if (!path.startsWith("/api/orders")) return { items: [] };
      calls += 1;
      if (calls === 2) throw new Error("network unavailable");
      return { items: [{ id: "order-1", status: "pending" }] };
    });
    const view = await renderPolling();
    await flush();
    expect(view.getByText("1")).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(15000);
      await Promise.resolve();
    });
    expect(view.getByText("1")).toBeTruthy();
  });

  test("une requête ancienne ne bloque pas le nouveau contexte", async () => {
    const deferred = new Map();
    request.mockImplementation((_apiUrl, path, options) => {
      if (!path.startsWith("/api/orders")) return Promise.resolve({ items: [] });
      return new Promise((resolve) => deferred.set(options?.token, resolve));
    });
    const view = await renderPolling({ token: "old-session" });
    await flush();
    await view.rerender(<WorkspaceScreen {...props({ token: "new-session" })} />);
    await flush();

    expect(deferred.has("new-session")).toBe(true);
    await act(async () => {
      deferred.get("new-session")({ items: [] });
      await Promise.resolve();
    });
    await view.unmount();
  });

  test("un changement de Bureau ne notifie pas à partir des données de l'ancien Bureau", async () => {
    const deferred = new Map();
    request.mockImplementation((_apiUrl, path, options) => {
      if (!path.startsWith("/api/orders")) return Promise.resolve({ items: [] });
      return new Promise((resolve) => deferred.set(options?.token, resolve));
    });
    const view = await renderPolling({ token: "session-a", workspaceId: "workspace-a" });
    await flush();
    await view.rerender(<WorkspaceScreen {...props({ token: "session-a", workspaceId: "workspace-b" })} />);
    await flush();
    await act(async () => {
      deferred.get("session-a")?.({ items: [{ id: "old-order", status: "ready" }] });
      await Promise.resolve();
    });
    expect(notifyLocalOrderBadge).not.toHaveBeenCalled();
    await view.unmount();
  });
});
