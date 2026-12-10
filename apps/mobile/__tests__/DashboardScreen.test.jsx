import { render, waitFor } from "@testing-library/react-native";
import { DashboardScreen } from "../src/screens/DashboardScreen";

jest.mock("../src/api", () => ({
  cacheKey: (path) => path,
  formatAmount: (amount, currency) => `${amount} ${currency}`,
  request: jest.fn(() =>
    Promise.resolve({
      metrics: {
        dailyCollectedAmounts: { CDF: 77000 },
        dailyNetAmounts: { CDF: -794500 },
        dailyDepositAmounts: { CDF: 871500 },
        cashBalance: { CDF: 0 },
      },
      cashDisbursements: [
        {
          id: "external-deposit",
          kind: "external_deposit",
          amount: 871500,
          currency: "CDF",
        },
      ],
      recentInvoices: [],
      outstandingInvoices: [],
    }),
  ),
}));

jest.mock("../src/storage", () => ({
  getCachedJson: jest.fn().mockResolvedValue(null),
  setCachedJson: jest.fn().mockResolvedValue(undefined),
}));

describe("DashboardScreen cash summary", () => {
  test("shows the cash balance and separates external deposits from expenses", async () => {
    const { getAllByText, getByText, queryByText } = await render(
      <DashboardScreen
        apiUrl="https://api.example.test"
        token="token"
        onInvoicePress={jest.fn()}
        onViewInvoices={jest.fn()}
      />,
    );

    await waitFor(() => expect(getByText("Solde du jour")).toBeTruthy());

    expect(getByText("Versements")).toBeTruthy();
    expect(getByText("871500 CDF")).toBeTruthy();
    expect(getAllByText("0 CDF")).toHaveLength(2);
    expect(queryByText("-794500 CDF")).toBeNull();
    expect(getByText("Aucune dépense aujourd’hui en CDF.")).toBeTruthy();
  });
});
