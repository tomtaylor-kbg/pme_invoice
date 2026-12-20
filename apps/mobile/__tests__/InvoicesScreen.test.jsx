import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { request } from "../src/api";
import { getInvoicePaymentStatus } from "../src/components/Common";
import { InvoicesScreen } from "../src/screens/InvoicesScreen";

jest.mock("../src/api", () => ({
  formatAmount: (amount, currency) => `${amount} ${currency}`,
  listItems: (payload) => payload.data || payload.items || [],
  request: jest.fn((apiUrl, path) => {
    if (path.startsWith("/api/invoices/summary")) {
      return Promise.resolve({ total: 5, statuses: {}, amounts: {} });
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
        {
          id: "draft",
          number: "FACTURE-BROUILLON",
          status: "draft",
          total: 100,
          balanceDue: 100,
          amountPaid: 0,
          currency: "USD",
          issueDate: "2026-11-07T11:00:00.000Z",
        },
        {
          id: "cancelled",
          number: "FACTURE-ANNULEE",
          status: "cancelled",
          total: 100,
          balanceDue: 100,
          amountPaid: 0,
          currency: "USD",
          issueDate: "2026-11-07T12:00:00.000Z",
        },
      ],
      pagination: { page: 1, pageCount: 1 },
    });
  }),
}));

test.each([
  ["draft", { status: "draft", total: 100, amountPaid: 0, balanceDue: 100 }, "unpaid"],
  ["sent", { status: "sent", total: 100, amountPaid: 0, balanceDue: 100 }, "unpaid"],
  ["partial", { status: "sent", total: 100, amountPaid: 40, balanceDue: 60 }, "partial"],
  ["paid", { status: "paid", total: 100, amountPaid: 100, balanceDue: 0 }, "paid"],
  ["cancelled", { status: "cancelled", total: 100, amountPaid: 0, balanceDue: 100 }, "cancelled"],
])("calcule le statut de paiement mobile pour une facture %s", (_name, invoice, expected) => {
  expect(getInvoicePaymentStatus(invoice)).toBe(expected);
});

describe("InvoicesScreen integration", () => {
  beforeEach(() => {
    request.mockClear();
  });

  test("loads invoices and filters unpaid invoices", async () => {
    const { getByRole, getByText, queryByText } = await render(
      <InvoicesScreen apiUrl="https://api.example.test" token="token" />,
    );

    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    expect(getByText("FACTURE-PAYEE")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Filtrer" }));
    });
    await waitFor(() => expect(getByRole("radio", { name: "Impayées" })).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByRole("radio", { name: "Impayées" }));
    });
    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Appliquer" }));
    });

    await waitFor(() => expect(queryByText("FACTURE-PARTIELLE")).toBeNull());
    expect(request.mock.calls.some(([, path]) => path.includes("paymentStatus=unpaid"))).toBe(true);
    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    expect(getByText("FACTURE-BROUILLON")).toBeTruthy();
    expect(queryByText("FACTURE-PARTIELLE")).toBeNull();
    expect(queryByText("FACTURE-PAYEE")).toBeNull();
  });

  test("filters partially paid invoices", async () => {
    const { getByRole, getByText, queryByText } = await render(
      <InvoicesScreen apiUrl="https://api.example.test" token="token" />,
    );

    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Filtrer" }));
    });
    await waitFor(() => expect(getByRole("radio", { name: "Avec acompte" })).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByRole("radio", { name: "Avec acompte" }));
    });
    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Appliquer" }));
    });

    await waitFor(() => expect(queryByText("FACTURE-IMPAYEE")).toBeNull());
    expect(request.mock.calls.some(([, path]) => path.includes("paymentStatus=partial"))).toBe(true);
    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    expect(queryByText("FACTURE-IMPAYEE")).toBeNull();
    expect(queryByText("FACTURE-PAYEE")).toBeNull();
  });

  test("abandons a temporary status filter when closing without applying", async () => {
    const { getByRole, getByText } = await render(
      <InvoicesScreen apiUrl="https://api.example.test" token="token" />,
    );

    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Filtrer" }));
    });
    await waitFor(() => expect(getByRole("radio", { name: "Impayées" })).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByRole("radio", { name: "Impayées" }));
      fireEvent.press(getByRole("button", { name: "Fermer" }));
    });

    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    expect(getByText("FACTURE-PAYEE")).toBeTruthy();
    expect(getByRole("button", { name: "Filtrer" })).toBeTruthy();
  });

  test("resets temporary filters before applying them", async () => {
    const { getByRole, getByText, queryByText } = await render(
      <InvoicesScreen apiUrl="https://api.example.test" token="token" />,
    );

    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Filtrer" }));
    });
    await waitFor(() => expect(getByRole("radio", { name: "Impayées" })).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByRole("radio", { name: "Impayées" }));
      fireEvent.press(getByRole("button", { name: "Réinitialiser" }));
    });

    expect(getByRole("radio", { name: "Tous les statuts", selected: true })).toBeTruthy();
    expect(getByRole("button", { name: "Appliquer" })).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Appliquer" }));
    });

    expect(getByText("FACTURE-IMPAYEE")).toBeTruthy();
    expect(getByText("FACTURE-PARTIELLE")).toBeTruthy();
    expect(getByText("FACTURE-PAYEE")).toBeTruthy();
    expect(queryByText("Appliquer")).toBeNull();
  });
});
