import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { request } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true })
});

async function ensureNotificationPermissions() {
  if (Platform.OS === "web") return false;
  if (Platform.OS === "android") {
    try {
      await Notifications.setNotificationChannelAsync("orders", {
        name: "Commandes",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#2563eb"
      });
    } catch {
      // Expo Go peut ne pas exposer correctement le gestionnaire de canaux.
      // Les notifications locales peuvent toutefois continuer sans ce canal.
    }
  }
  const current = await Notifications.getPermissionsAsync();
  let permission = current.status;
  if (permission !== "granted") permission = (await Notifications.requestPermissionsAsync()).status;
  return permission === "granted";
}

export async function requestLocalNotificationPermission() {
  return ensureNotificationPermissions();
}

export async function notifyLocalOrderBadge(count, previousCount, title = "Nouvelles commandes", type = "order-badge", added = count - previousCount) {
  if (added <= 0 || !(await ensureNotificationPermissions())) return false;
  await Notifications.setBadgeCountAsync(count);
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body: `${added} commande${added > 1 ? "s" : ""} à suivre.`,
      sound: "default",
      badge: count,
      data: { type, count }
    },
    trigger: null
  });
  return true;
}

export async function registerForPushNotifications(apiUrl, token) {
  if (Platform.OS === "web" || !Device.isDevice) return null;
  if (!(await ensureNotificationPermissions())) return null;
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
