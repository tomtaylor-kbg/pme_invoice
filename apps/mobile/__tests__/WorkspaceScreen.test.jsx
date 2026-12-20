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
