import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { UserSettingsModal } from "../src/components/UserSettingsModal";

jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  setNotificationHandler: jest.fn(),
}));

describe("UserSettingsModal P2-A", () => {
  function renderModal(overrides = {}) {
    return render(
      <UserSettingsModal
        visible
        apiUrl="https://api.example.test"
        token="session-token"
        theme="light"
        onThemeChange={jest.fn()}
        onUserChange={jest.fn()}
        onLogout={jest.fn()}
        onClearCache={jest.fn()}
        onClose={jest.fn()}
        {...overrides}
      />,
    );
  }

  test("attend la fin de onLogout dans la modale de confirmation avant de fermer", async () => {
    let resolveLogout;
    const onLogout = jest.fn(
      () => new Promise((resolve) => {
        resolveLogout = resolve;
      }),
    );

    const { getByRole, getByText } = await renderModal({ onLogout });
    await act(async () => {
      fireEvent.press(getByText("Se déconnecter"));
    });
    await waitFor(() => expect(getByRole("button", { name: "Oui" })).toBeTruthy());
    await act(async () => {
      fireEvent.press(getByRole("button", { name: "Oui" }));
    });
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(getByText("Déconnexion ?")).toBeTruthy();
    await act(async () => {
      resolveLogout();
    });
  });

  test("utilise onRegisterPushToken et masque une erreur annulée par la déconnexion", async () => {
    const cancelledError = Object.assign(new Error("API 401"), {
      diagnosticStep: "api",
      status: 401,
      cancelledByLogout: true,
    });
    const onRegisterPushToken = jest.fn().mockRejectedValueOnce(cancelledError);
    const { getByText, queryByText } = await renderModal({ onRegisterPushToken });

    await act(async () => {
      fireEvent.press(getByText("Notifications"));
    });

    expect(onRegisterPushToken).toHaveBeenCalledWith(
      "https://api.example.test",
      "session-token",
    );
    expect(queryByText("Échec du diagnostic")).toBeNull();
    expect(queryByText(/session a expiré/i)).toBeNull();
  });
});
