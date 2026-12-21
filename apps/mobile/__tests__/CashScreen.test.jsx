import { render, waitFor } from "@testing-library/react-native";
import { CashScreen } from "../src/screens/CashScreen";
import { request } from "../src/api";

jest.mock("../src/api", () => ({
  formatAmount: (amount, currency) => `${amount} ${currency}`,
  listItems: (payload) => payload.data || payload.items || [],
  request: jest.fn((apiUrl, path) => {
    if (path === "/api/cash-register/active") return Promise.resolve(null);
    if (path.startsWith("/api/cash-register/reports/daily")) {
      return Promise.resolve({
        inTotals: { USD: 25 },
        outTotals: {},
        depositTotals: { USD: 30 },
        netTotals: { USD: -5 },
        totals: { USD: 25 },
        carryForward: { balances: { USD: 100 } },
        sessions: [{ movements: [{ id: "deposit-1", amount: 30, currency: "USD", cashDepositId: "deposit-1", description: "Versement VER-2026-00001 · banque" }] }],
      });
    }
    if (path.startsWith("/api/cash-register/reports/monthly")) {
      return Promise.resolve({ netTotals: {} });
    }
    return Promise.resolve({ data: [], pagination: null });
  }),
}));

describe("CashScreen", () => {
  test("shows the actual daily balance separately from external deposits", async () => {
    const { getAllByText, getByText, queryByText } = await render(
      <CashScreen apiUrl="https://api.example.test" token="token" />,
    );

    await waitFor(() => expect(getByText("Synthèse du jour")).toBeTruthy());

    expect(getAllByText("Versements")).toHaveLength(2);
    expect(getAllByText("Report / fonds de départ")).toHaveLength(2);
    expect(getByText("100 USD")).toBeTruthy();
    expect(getByText("Versements externes")).toBeTruthy();
    expect(getByText("Versement VER-2026-00001 · banque")).toBeTruthy();
    expect(getAllByText("30 USD")).toHaveLength(2);
    expect(getAllByText("Solde")).toHaveLength(2);
    expect(getAllByText("25 USD")).toHaveLength(2);
    expect(queryByText("-5 USD")).toBeNull();
  });

  test("cible la session active depuis une intention de notification", async () => {
    request.mockImplementation((apiUrl, path) => {
      if (path === "/api/cash-register/active") return Promise.resolve({ id: "session-1", currency: "USD" });
      if (path.startsWith("/api/cash-register/reports/daily")) return Promise.resolve({ inTotals: {}, outTotals: {}, depositTotals: {}, totals: {} });
      if (path.startsWith("/api/cash-register/reports/monthly")) return Promise.resolve({ netTotals: {} });
      return Promise.resolve({ data: [], pagination: null });
    });
    const onNotificationHandled = jest.fn();

    const { getAllByText, getByText } = await render(
      <CashScreen
        apiUrl="https://api.example.test"
        token="token"
        notificationSessionId="session-1"
        onNotificationHandled={onNotificationHandled}
      />,
    );

    await waitFor(() => expect(getByText("Session ciblée")).toBeTruthy());
    expect(getAllByText("Session active")).toHaveLength(2);
    expect(onNotificationHandled).toHaveBeenCalledTimes(1);
  });

  test("signale une session absente ou inaccessible sans répéter la consommation", async () => {
    request.mockImplementation((apiUrl, path) => {
      if (path === "/api/cash-register/active") return Promise.resolve(null);
      if (path.startsWith("/api/cash-register/reports/daily")) return Promise.resolve({ inTotals: {}, outTotals: {}, depositTotals: {}, totals: {} });
      if (path.startsWith("/api/cash-register/reports/monthly")) return Promise.resolve({ netTotals: {} });
      return Promise.resolve({ data: [], pagination: null });
    });
    const onNotificationHandled = jest.fn();

    const { getByText, rerender } = await render(
      <CashScreen
        apiUrl="https://api.example.test"
        token="token"
        notificationSessionId="missing-session"
        onNotificationHandled={onNotificationHandled}
      />,
    );

    await waitFor(() => expect(getByText("Session de caisse introuvable ou inaccessible.")).toBeTruthy());
    rerender(
      <CashScreen
        apiUrl="https://api.example.test"
        token="token"
        notificationSessionId="missing-session"
        onNotificationHandled={onNotificationHandled}
      />,
    );
    expect(onNotificationHandled).toHaveBeenCalledTimes(1);
  });
});
