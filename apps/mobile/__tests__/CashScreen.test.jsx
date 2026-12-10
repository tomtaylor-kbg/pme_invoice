import { render, waitFor } from "@testing-library/react-native";
import { CashScreen } from "../src/screens/CashScreen";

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
    expect(getByText("30 USD")).toBeTruthy();
    expect(getAllByText("Solde")).toHaveLength(2);
    expect(getAllByText("25 USD")).toHaveLength(2);
    expect(queryByText("-5 USD")).toBeNull();
  });
});
