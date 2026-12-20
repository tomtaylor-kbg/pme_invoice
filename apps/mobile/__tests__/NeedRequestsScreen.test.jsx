import { render, waitFor } from "@testing-library/react-native";
import { NeedRequestsScreen } from "../src/screens/NeedRequestsScreen";
import { getNeedRequests } from "../src/api";

jest.mock("../src/api", () => {
  const actual = jest.requireActual("../src/api");
  return {
    ...actual,
    createNeedRequest: jest.fn(),
    getNeedRequests: jest.fn(),
    rejectNeedRequest: jest.fn(),
    submitNeedRequest: jest.fn(),
    updateNeedRequest: jest.fn(),
    validateNeedRequest: jest.fn(),
  };
});

describe("NeedRequestsScreen", () => {
  beforeEach(() => {
    getNeedRequests.mockReset();
  });

  test("traduit un refus d'accès et ne présente pas une liste vide", async () => {
    getNeedRequests.mockRejectedValue({
      status: 403,
      message: "API 403 sur /api/need-requests",
    });

    const { getByText, queryByText } = await render(
      <NeedRequestsScreen apiUrl="https://api.example.test" token="token" role="director" />,
    );

    await waitFor(() => {
      expect(getByText("Vous n'avez pas accès à cette fonctionnalité.")).toBeTruthy();
    });
    expect(queryByText("Aucun état de besoins pour ce filtre.")).toBeNull();
    expect(queryByText(/API 403|\/api\/need-requests/)).toBeNull();
  });

  test("ne charge pas les états de besoins pour un rôle non autorisé", async () => {
    const { queryByText } = await render(
      <NeedRequestsScreen apiUrl="https://api.example.test" token="token" role="receptionist" />,
    );

    await waitFor(() => expect(getNeedRequests).not.toHaveBeenCalled());
    expect(queryByText("Aucun état de besoins pour ce filtre.")).toBeNull();
  });
});
