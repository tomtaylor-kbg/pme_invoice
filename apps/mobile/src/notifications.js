import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { getUserFacingError, request } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

async function ensureNotificationPermissions() {
  if (Platform.OS === "web") return false;
  if (Platform.OS === "android") {
    try {
      await Notifications.setNotificationChannelAsync("orders", {
        name: "Commandes",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#2563eb",
      });
    } catch {
      // Expo Go peut ne pas exposer correctement le gestionnaire de canaux.
      // Les notifications locales peuvent toutefois continuer sans ce canal.
    }
  }
  const current = await Notifications.getPermissionsAsync();
  let permission = current.status;
  if (permission !== "granted")
    permission = (await Notifications.requestPermissionsAsync()).status;
  return permission === "granted";
}

function createDiagnosticError(step, userMessage, cause = null) {
  const detail = cause instanceof Error ? cause.message : cause ? String(cause) : "";
  const error = new Error(detail ? `${userMessage} ${detail}` : userMessage);
  error.diagnosticStep = step;
  error.userMessage = userMessage;
  error.cause = cause;
  if (cause && typeof cause === "object") {
    if (cause.status !== undefined) error.status = cause.status;
    if (cause.kind !== undefined) error.kind = cause.kind;
    if (cause.apiMessage !== undefined) error.apiMessage = cause.apiMessage;
  }
  return error;
}

export function formatNotificationDiagnosticError(error) {
  if (!error) {
    return "Une erreur est survenue lors du diagnostic des notifications.";
  }

  if (error.diagnosticStep === "api") {
    if (error.status === 401) {
      return "Étape API : votre session a expiré. Reconnectez-vous puis réessayez.";
    }
    if (error.status === 403) {
      return "Étape API : accès refusé pour enregistrer cet appareil.";
    }
    if (error.kind === "network") {
      return "Étape API : impossible de joindre le serveur. Vérifiez votre connexion Internet et réessayez.";
    }
    if (error.status === 400) {
      return `Étape API : ${error.apiMessage || "token de notification invalide."}`;
    }
    if (error.status) {
      return `Étape API : le serveur a refusé l’enregistrement (HTTP ${error.status}).`;
    }
    return error.userMessage || "Étape API : token généré mais non enregistré sur le backend.";
  }

  const rawCause = String(error.cause?.message || error.cause || error.message || "").trim();

  if (error.diagnosticStep === "expo") {
    if (/expo go/i.test(rawCause)) {
      return "Étape Expo : les notifications push Android ne sont pas disponibles dans Expo Go. Utilisez une build APK/EAS.";
    }
    if (/service_not_available|missing_instanceid_service|google play|\bgms\b/i.test(rawCause)) {
      return "Étape Expo : Google Play Services est indisponible sur cet appareil.";
    }
    if (/firebase|fcm|default firebaseapp/i.test(rawCause)) {
      return "Étape Expo : configuration Firebase/FCM absente ou invalide dans cette build.";
    }
    if (error.userMessage && rawCause && rawCause !== error.userMessage) {
      return `${error.userMessage} (${rawCause.slice(0, 140)})`;
    }
    return error.userMessage || error.message;
  }

  if (error.diagnosticStep === "permission") {
    if (rawCause && rawCause !== error.userMessage) {
      return `${error.userMessage} (${rawCause.slice(0, 120)})`;
    }
    return error.userMessage || error.message;
  }

  return getUserFacingError(error);
}

export function formatNotificationTestError(error) {
  if (error?.status === 404) {
    return {
      statusLabel: "Appareil non enregistré",
      detail:
        "Diagnostic du test : aucun appareil n’est enregistré. Appuyez d’abord sur « Notifications » pour l’enregistrer.",
    };
  }
  if (error?.status === 502) {
    return {
      statusLabel: "Échec d’envoi Expo",
      detail: `Diagnostic du test : ${error.apiMessage || "le service Expo Push a refusé l’envoi."}`,
    };
  }
  if (error?.status === 401) {
    return {
      statusLabel: "Session expirée",
      detail: "Diagnostic du test : votre session a expiré. Reconnectez-vous puis réessayez.",
    };
  }
  if (error?.kind === "network") {
    return {
      statusLabel: "Serveur injoignable",
      detail: "Diagnostic du test : impossible de joindre le serveur. Vérifiez votre connexion Internet.",
    };
  }
  return {
    statusLabel: "Échec du test",
    detail: `Diagnostic du test : ${error?.apiMessage || getUserFacingError(error)}`,
  };
}

export async function requestLocalNotificationPermission() {
  try {
    return await ensureNotificationPermissions();
  } catch (error) {
    throw createDiagnosticError(
      "permission",
      "Étape permission : le système n’a pas pu traiter la demande de notification.",
      error,
    );
  }
}

export async function notifyLocalOrderBadge(
  count,
  previousCount,
  title = "Nouvelles commandes",
  type = "order-badge",
  added = count - previousCount,
) {
  if (added <= 0 || !(await ensureNotificationPermissions())) return false;
  await Notifications.setBadgeCountAsync(count);
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body: `${added} commande${added > 1 ? "s" : ""} à suivre.`,
      sound: "default",
      badge: count,
      data: { type, count },
    },
    trigger: null,
  });
  return true;
}

export async function registerForPushNotifications(apiUrl, token, options = {}) {
  if (Platform.OS === "web" || !Device.isDevice) return null;
  const shouldContinue =
    typeof options?.shouldContinue === "function"
      ? options.shouldContinue
      : () => true;
  if (!shouldContinue()) return null;
  let permissionsGranted;
  try {
    permissionsGranted = await ensureNotificationPermissions();
  } catch (error) {
    throw createDiagnosticError(
      "permission",
      "Étape permission : le système n’a pas pu traiter la demande de notification.",
      error,
    );
  }
  if (!permissionsGranted || !shouldContinue()) return null;
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.easConfig?.projectId;
  if (!projectId)
    throw createDiagnosticError(
      "expo",
      "Étape Expo : le projectId EAS est manquant dans la build installée.",
    );
  let pushToken;
  try {
    pushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (error) {
    throw createDiagnosticError(
      "expo",
      "Étape Expo : impossible de générer le token push.",
      error,
    );
  }
  if (!shouldContinue()) return null;
  try {
    await request(apiUrl, "/api/push-tokens", {
      token,
      method: "POST",
      body: { token: pushToken, platform: Platform.OS },
    });
  } catch (error) {
    throw createDiagnosticError(
      "api",
      "Étape API : token généré mais non enregistré sur le backend.",
      error,
    );
  }
  return pushToken;
}

export async function removePushToken(apiUrl, token, pushToken) {
  if (!pushToken || !token) return;
  await request(apiUrl, "/api/push-tokens", {
    token,
    method: "DELETE",
    body: { token: pushToken },
  });
}

export async function sendTestPushNotification(apiUrl, token) {
  return request(apiUrl, "/api/push-tokens/test", { token, method: "POST" });
}
