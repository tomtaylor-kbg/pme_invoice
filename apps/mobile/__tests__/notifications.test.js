import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { request } from "../src/api";
import { registerForPushNotifications } from "../src/notifications";

jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: "ExponentPushToken[abc]" }),
}));
jest.mock("expo-device", () => ({ isDevice: true }));
jest.mock("expo-constants", () => ({
  expoConfig: { extra: { eas: { projectId: "eas-project-1" } } },
  easConfig: null,
}));
jest.mock("../src/api", () => ({
  request: jest.fn().mockResolvedValue(undefined),
}));

describe("notifications P2-A", () => {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = "android";
    Device.isDevice = true;
    Constants.expoConfig = { extra: { eas: { projectId: "eas-project-1" } } };
    Notifications.getPermissionsAsync.mockResolvedValue({ status: "granted" });
  });
  afterAll(() => {
    Platform.OS = originalOS;
  });

  test("n'envoie aucun POST si shouldContinue devient faux après getExpoPushTokenAsync", async () => {
    let continueFlag = true;
    let resolveToken;
    Notifications.getExpoPushTokenAsync.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveToken = resolve;
      }),
    );
    const pending = registerForPushNotifications("https://api.example.test", "tok", {
      shouldContinue: () => continueFlag,
    });
    continueFlag = false;
    resolveToken({ data: "ExponentPushToken[late-token]" });
    const result = await pending;
    expect(result).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});
