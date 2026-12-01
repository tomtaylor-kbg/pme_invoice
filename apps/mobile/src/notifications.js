import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { request } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true })
});

export async function registerForPushNotifications(apiUrl, token) {
  if (Platform.OS === "web" || !Device.isDevice) return null;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("orders", {
      name: "Commandes",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#2563eb"
    });
  }
  const current = await Notifications.getPermissionsAsync();
  let permission = current.status;
  if (permission !== "granted") permission = (await Notifications.requestPermissionsAsync()).status;
  if (permission !== "granted") return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
  if (!projectId) throw new Error("Le projectId Expo est manquant.");
  const pushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await request(apiUrl, "/api/push-tokens", { token, method: "POST", body: { token: pushToken, platform: Platform.OS } });
  return pushToken;
}

export async function removePushToken(apiUrl, token, pushToken) {
  if (!pushToken) return;
  await request(apiUrl, "/api/push-tokens", { token, method: "DELETE", body: { token: pushToken } });
}
