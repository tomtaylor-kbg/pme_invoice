import { render } from "@testing-library/react-native";
import { UserProfileModal } from "../src/components/UserProfileModal";
import { UserSettingsModal } from "../src/components/UserSettingsModal";

jest.mock("../src/api", () => ({
  request: jest.fn(),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: () => null,
}));

jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
}));

jest.mock("../src/notifications", () => ({
  registerForPushNotifications: jest.fn(),
  requestLocalNotificationPermission: jest.fn(),
  sendTestPushNotification: jest.fn(),
}));

describe("UserProfileModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("shows account details and editable fields in the profile view", async () => {
    const updatedUser = {
      username: "tom",
      name: "Tom Taylor",
      email: "tom@example.test",
      role: "order_manager",
    };
    const { getByDisplayValue, getByText } = await render(
      <UserProfileModal
        visible
        apiUrl="https://api.example.test"
        token="session-token"
        user={updatedUser}
        onUserChange={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    expect(getByText("@tom · Gestionnaire des commandes")).toBeTruthy();
    expect(getByDisplayValue("Tom Taylor")).toBeTruthy();
    expect(getByDisplayValue("tom@example.test")).toBeTruthy();
    expect(getByText("Enregistrer le profil")).toBeTruthy();
  });

  test("keeps personal information out of the general settings modal", async () => {
    const { getByText, queryByText } = await render(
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
      />,
    );

    expect(getByText("Apparence")).toBeTruthy();
    expect(queryByText("Paramètres utilisateur")).toBeNull();
    expect(queryByText("Nom")).toBeNull();
    expect(queryByText("E-mail")).toBeNull();
  });
});
