import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { InvoicesScreen } from "../src/screens/InvoicesScreen";

jest.mock("../src/api", () => ({
  formatAmount: (amount, currency) => `${amount} ${currency}`,
  listItems: (payload) => payload.data || payload.items || [],
  request: jest.fn((apiUrl, path) => {
    if (path === "/api/invoices/summary") {
      return Promise.resolve({ total: 3, statuses: {}, amounts: {} });
    }

    return Promise.resolve({
      data: [
        {
          id: "unpaid",
          number: "FACTURE-IMPAYEE",
          status: "open",
          total: 100,
          balanceDue: 100,
          amountPaid: 0,
          currency: "USD",
          issueDate: "2026-11-07T08:00:00.000Z",
        },
        {
          id: "partial",
          number: "FACTURE-PARTIELLE",
          status: "open",
          total: 100,
          balanceDue: 60,
          amountPaid: 40,
          currency: "USD",
          issueDate: "2026-11-07T09:00:00.000Z",
        },
        {
          id: "paid",
          number: "FACTURE-PAYEE",
          status: "paid",
          total: 100,
          balanceDue: 0,
          amountPaid: 100,
          currency: "USD",
          issueDate: "2026-11-07T10:00:00.000Z",
        },
      ],
      pagination: { page: 1, pageCount: 1 },
    });
  }),
}));

describe("InvoicesScreen integration", () => {
  test("loads invoices and filters unpaid invoices", async () => {
    const { getByText, queryByText } = await render(
      <InvoicesScreen apiUrl="https://api.example.test" token="token" />,
    );

    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    expect(getByText("FACTURE-PAYEE")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByText("Impayées"));
    });

    await waitFor(() => expect(queryByText("FACTURE-PARTIELLE")).toBeNull());
    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    expect(queryByText("FACTURE-PARTIELLE")).toBeNull();
    expect(queryByText("FACTURE-PAYEE")).toBeNull();
  });

  test("filters partially paid invoices", async () => {
    const { getByText, queryByText } = await render(
      <InvoicesScreen apiUrl="https://api.example.test" token="token" />,
    );

    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByText("Partielles"));
    });

    await waitFor(() => expect(queryByText("FACTURE-IMPAYEE")).toBeNull());
    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    expect(queryByText("FACTURE-IMPAYEE")).toBeNull();
    expect(queryByText("FACTURE-PAYEE")).toBeNull();
  });
});
