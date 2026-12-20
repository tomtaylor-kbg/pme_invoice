import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { LoginScreen } from "../src/screens/LoginScreen";
import { request } from "../src/api";

jest.mock("../src/api", () => ({
  request: jest.fn(),
  getUserFacingError: (error) =>
    error?.kind === "network"
      ? "Impossible de joindre le serveur. Vérifiez votre connexion Internet et réessayez."
      : "Une erreur est survenue. Veuillez réessayer.",
}));

jest.mock("../src/storage", () => ({
  setStoredValue: jest.fn(),
}));

jest.mock("../src/styles", () => ({
  useTheme: () => ({ theme: "light" }),
  useThemeStyles: () => ({}),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
}));

describe("LoginScreen errors", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("explains that the server is unreachable instead of reporting bad credentials", async () => {
    request.mockRejectedValueOnce({ kind: "network", message: "network unavailable" });
    const { getByText } = await render(
      <LoginScreen
        apiUrl="https://api.example.test"
        tokenKey="session"
        onLogin={jest.fn()}
      />,
    );

    await act(async () => {
      fireEvent.press(getByText("Se connecter"));
    });

    await waitFor(() => {
      expect(
        getByText(
          "Impossible de joindre le serveur. Vérifiez votre connexion Internet et réessayez.",
        ),
      ).toBeTruthy();
    });
  });

  test("keeps invalid credentials distinct from network errors", async () => {
    const error = new Error("Unauthorized");
    error.status = 401;
    request.mockRejectedValueOnce(error);
    const { getByText } = await render(
      <LoginScreen
        apiUrl="https://api.example.test"
        tokenKey="session"
        onLogin={jest.fn()}
      />,
    );

    await act(async () => {
      fireEvent.press(getByText("Se connecter"));
    });

    await waitFor(() => {
      expect(
        getByText("Nom d’utilisateur ou mot de passe incorrect."),
      ).toBeTruthy();
    });
  });
});
