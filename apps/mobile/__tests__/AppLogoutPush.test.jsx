import { act, render, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";

process.env.EXPO_PUBLIC_API_URL = "https://api.example.test";

let latestWorkspaceProps = null;
let latestLoginProps = null;

jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
}));

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }) => children,
  SafeAreaView: ({ children }) => children,
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
}));

jest.mock("../src/api", () => ({
  request: jest.fn(),
  setCurrentUserScope: jest.fn(),
  setCurrentWorkspaceId: jest.fn(),
}));

jest.mock("../src/storage", () => ({
  clearStoredCache: jest.fn().mockResolvedValue(undefined),
  deleteStoredValue: jest.fn().mockResolvedValue(undefined),
  getStoredValue: jest.fn(),
  setStoredValue: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../src/notifications", () => ({
  registerForPushNotifications: jest.fn(),
  removePushToken: jest.fn(),
  createNotificationIntentQueue: () => ({
    receive: jest.fn(() => null),
    takeForSession: jest.fn(() => null),
    clearSession: jest.fn(),
  }),
}));

jest.mock("../src/screens/WorkspaceScreen", () => ({
  WorkspaceScreen: (props) => {
    latestWorkspaceProps = props;
    return null;
  },
}));

jest.mock("../src/screens/LoginScreen", () => ({
  LoginScreen: (props) => {
    latestLoginProps = props;
    return null;
  },
}));

const App = require("../App").default;
const { request, setCurrentUserScope, setCurrentWorkspaceId } = require("../src/api");
const { deleteStoredValue, getStoredValue } = require("../src/storage");
const { registerForPushNotifications, removePushToken } = require("../src/notifications");

function flushPromises() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("App push token lifecycle and logout", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    latestWorkspaceProps = null;
    latestLoginProps = null;
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    getStoredValue.mockImplementation(async (key) => {
      if (key === "facturation.mobile.session") return "session-a";
      if (key === "facturation.mobile.theme") return "light";
      return null;
    });
    request.mockImplementation(async (_apiUrl, path) => {
      if (path === "/api/auth/me") {
        return { id: "user-a", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] };
      }
      return undefined;
    });
    registerForPushNotifications.mockResolvedValue("ExponentPushToken[device-1]");
    removePushToken.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("1, 3, 4 & 10: enregistrement auto puis DELETE push avant POST logout sans DELETE au cleanup", async () => {
    const callOrder = [];
    removePushToken.mockImplementation(async (_apiUrl, token, pushToken) => {
      callOrder.push(["removePushToken", token, pushToken]);
    });
    request.mockImplementation(async (_apiUrl, path, options) => {
      if (path === "/api/auth/me") {
        return { id: "user-a", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] };
      }
      callOrder.push(["request", path, options?.token]);
      return undefined;
    });

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await waitFor(() =>
      expect(registerForPushNotifications).toHaveBeenCalledWith(
        "https://api.example.test",
        "session-a",
        expect.objectContaining({ shouldContinue: expect.any(Function) }),
      ),
    );
    await act(async () => {
      await flushPromises();
    });

    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });

    expect(callOrder).toEqual([
      ["removePushToken", "session-a", "ExponentPushToken[device-1]"],
      ["request", "/api/auth/logout", "session-a"],
    ]);
    expect(removePushToken).toHaveBeenCalledTimes(1);
    expect(latestLoginProps).not.toBeNull();
  });

  test("2: enregistrement manuel transmis à App.js puis nettoyé à la déconnexion", async () => {
    registerForPushNotifications.mockRejectedValueOnce(new Error("initial failure"));
    const callOrder = [];
    removePushToken.mockImplementation(async (_apiUrl, token, pushToken) => {
      callOrder.push(["removePushToken", token, pushToken]);
    });
    request.mockImplementation(async (_apiUrl, path, options) => {
      if (path === "/api/auth/me") {
        return { id: "user-a", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] };
      }
      callOrder.push(["request", path, options?.token]);
      return undefined;
    });

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());

    await act(async () => {
      latestWorkspaceProps.onPushTokenRegistered("ExponentPushToken[manual-1]", "session-a");
    });

    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });

    expect(callOrder).toEqual([
      ["removePushToken", "session-a", "ExponentPushToken[manual-1]"],
      ["request", "/api/auth/logout", "session-a"],
    ]);
  });

  test("5: échec réseau du DELETE n'empêche ni logout serveur ni nettoyage local", async () => {
    removePushToken.mockRejectedValueOnce(Object.assign(new Error("Network error"), { kind: "network" }));

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await act(async () => {
      await flushPromises();
    });

    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });

    expect(request).toHaveBeenCalledWith("https://api.example.test", "/api/auth/logout", {
      token: "session-a",
      method: "POST",
    });
    expect(deleteStoredValue).toHaveBeenCalledWith("facturation.mobile.session");
    expect(deleteStoredValue).toHaveBeenCalledWith("facturation.mobile.workspace");
    expect(setCurrentUserScope).toHaveBeenCalledWith("");
    expect(setCurrentWorkspaceId).toHaveBeenCalledWith("");
    expect(latestLoginProps).not.toBeNull();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test("6 & 7: DELETE et logout en 401 garantissent le nettoyage local sans alerte bloquante", async () => {
    removePushToken.mockRejectedValueOnce(Object.assign(new Error("Unauthorized"), { status: 401 }));
    request.mockImplementation(async (_apiUrl, path) => {
      if (path === "/api/auth/me") {
        return { id: "user-a", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] };
      }
      if (path === "/api/auth/logout") {
        throw Object.assign(new Error("Unauthorized"), { status: 401 });
      }
      return undefined;
    });

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await act(async () => {
      await flushPromises();
    });

    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });

    expect(deleteStoredValue).toHaveBeenCalledWith("facturation.mobile.session");
    expect(deleteStoredValue).toHaveBeenCalledWith("facturation.mobile.workspace");
    expect(latestLoginProps).not.toBeNull();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test("8: double appel rapide à handleLogout n'exécute qu'une seule séquence", async () => {
    let resolveDelete;
    removePushToken.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveDelete = resolve;
      }),
    );

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await act(async () => {
      await flushPromises();
    });

    const onLogout = latestWorkspaceProps.onLogout;
    let firstPromise;
    let secondPromise;
    await act(async () => {
      firstPromise = onLogout();
      secondPromise = onLogout();
    });

    expect(removePushToken).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveDelete();
      await Promise.all([firstPromise, secondPromise]);
    });

    const logoutCalls = request.mock.calls.filter(([, path]) => path === "/api/auth/logout");
    expect(logoutCalls).toHaveLength(1);
  });

  test("9: un enregistrement asynchrone terminé après changement de session ne pollue pas la nouvelle session", async () => {
    let resolveSessionARegistration;
    registerForPushNotifications
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveSessionARegistration = resolve;
        }),
      )
      .mockResolvedValueOnce("ExponentPushToken[session-b-token]");

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());

    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });
    expect(latestLoginProps).not.toBeNull();

    await act(async () => {
      latestLoginProps.onLogin(
        { id: "user-b", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] },
        "session-b",
      );
    });
    await waitFor(() => expect(latestWorkspaceProps?.token).toBe("session-b"));

    // Ancienne inscription de la session A qui se résout tardivement après connexion de B
    await act(async () => {
      resolveSessionARegistration("ExponentPushToken[stale-a-token]");
      await flushPromises();
    });

    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });

    expect(removePushToken).toHaveBeenCalledTimes(1);
    expect(removePushToken).toHaveBeenCalledWith(
      "https://api.example.test",
      "session-b",
      "ExponentPushToken[session-b-token]",
    );
    expect(removePushToken).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      "ExponentPushToken[stale-a-token]",
    );
  }, 10000);

  test("P2-A.1 (1, 4, 5): attend l'enregistrement automatique en vol avant DELETE puis logout", async () => {
    let resolveAutoRegistration;
    const callOrder = [];
    registerForPushNotifications.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAutoRegistration = resolve;
        }),
    );
    removePushToken.mockImplementation(async (_apiUrl, token, pushToken) => {
      callOrder.push(["removePushToken", token, pushToken]);
    });
    request.mockImplementation(async (_apiUrl, path, options) => {
      if (path === "/api/auth/me") {
        return { id: "user-a", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] };
      }
      callOrder.push(["request", path, options?.token]);
      return undefined;
    });

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await waitFor(() => expect(registerForPushNotifications).toHaveBeenCalledTimes(1));

    let logoutPromise;
    await act(async () => {
      logoutPromise = latestWorkspaceProps.onLogout();
      await flushPromises();
    });

    // Tant que l'enregistrement en vol n'est pas résolu, DELETE et logout n'ont pas encore démarré.
    expect(removePushToken).not.toHaveBeenCalled();
    expect(callOrder).toEqual([]);

    await act(async () => {
      callOrder.push(["registrationResolved", "ExponentPushToken[inflight-auto]"]);
      resolveAutoRegistration("ExponentPushToken[inflight-auto]");
      await logoutPromise;
    });

    expect(callOrder).toEqual([
      ["registrationResolved", "ExponentPushToken[inflight-auto]"],
      ["removePushToken", "session-a", "ExponentPushToken[inflight-auto]"],
      ["request", "/api/auth/logout", "session-a"],
    ]);
  });

  test("P2-A.1 (2, 4, 5, 6): attend l'enregistrement manuel en vol et déduplique les DELETE", async () => {
    let resolveManualRegistration;
    const callOrder = [];
    registerForPushNotifications
      .mockResolvedValueOnce("ExponentPushToken[device-1]")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveManualRegistration = resolve;
          }),
      );
    removePushToken.mockImplementation(async (_apiUrl, token, pushToken) => {
      callOrder.push(["removePushToken", token, pushToken]);
    });
    request.mockImplementation(async (_apiUrl, path, options) => {
      if (path === "/api/auth/me") {
        return { id: "user-a", role: "admin", workspaces: [{ id: "ws-1", isDefault: true }] };
      }
      callOrder.push(["request", path, options?.token]);
      return undefined;
    });

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await act(async () => {
      await flushPromises();
    });

    let manualPromise;
    await act(async () => {
      manualPromise = latestWorkspaceProps.onRegisterPushToken(
        "https://api.example.test",
        "session-a",
      );
    });

    let logoutPromise;
    await act(async () => {
      logoutPromise = latestWorkspaceProps.onLogout();
      await flushPromises();
    });

    // Le DELETE attend la fin du POST manuel même si un token était déjà connu.
    expect(removePushToken).not.toHaveBeenCalled();

    await act(async () => {
      callOrder.push(["manualResolved", "ExponentPushToken[device-1]"]);
      resolveManualRegistration("ExponentPushToken[device-1]");
      await Promise.all([manualPromise, logoutPromise]);
    });

    // Même token obtenu avant et pendant l'attente : un seul DELETE.
    expect(removePushToken).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual([
      ["manualResolved", "ExponentPushToken[device-1]"],
      ["removePushToken", "session-a", "ExponentPushToken[device-1]"],
      ["request", "/api/auth/logout", "session-a"],
    ]);
  });

  test("P2-A.1 (3): shouldContinue passé à registerForPushNotifications passe à faux dès handleLogout", async () => {
    let capturedOptions = null;
    let resolveRegistration;
    registerForPushNotifications.mockImplementationOnce(
      (_apiUrl, _token, options) => {
        capturedOptions = options;
        return new Promise((resolve) => {
          resolveRegistration = resolve;
        });
      },
    );

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await waitFor(() => expect(capturedOptions).not.toBeNull());

    expect(capturedOptions.shouldContinue()).toBe(true);

    let logoutPromise;
    await act(async () => {
      logoutPromise = latestWorkspaceProps.onLogout();
    });

    expect(capturedOptions.shouldContinue()).toBe(false);

    await act(async () => {
      resolveRegistration(null);
      await logoutPromise;
    });
  });

  test("P2-A.1 (7): dépassement du timeout de 2500 ms ne bloque pas la déconnexion", async () => {
    registerForPushNotifications.mockImplementationOnce(() => new Promise(() => {}));

    await render(<App />);
    await waitFor(() => expect(latestWorkspaceProps).not.toBeNull());
    await waitFor(() => expect(registerForPushNotifications).toHaveBeenCalledTimes(1));

    const start = Date.now();
    await act(async () => {
      await latestWorkspaceProps.onLogout();
    });
    const elapsed = Date.now() - start;

    expect(elapsed).toBeGreaterThanOrEqual(2400);
    expect(elapsed).toBeLessThan(4500);
    expect(request).toHaveBeenCalledWith("https://api.example.test", "/api/auth/logout", {
      token: "session-a",
      method: "POST",
    });
    expect(deleteStoredValue).toHaveBeenCalledWith("facturation.mobile.session");
    expect(latestLoginProps).not.toBeNull();
  }, 10000);
});
