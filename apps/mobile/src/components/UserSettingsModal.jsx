import { useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import * as Notifications from "expo-notifications";
import { getUserFacingError, request } from "../api";
import {
  formatNotificationDiagnosticError,
  formatNotificationTestError,
  registerForPushNotifications,
  requestLocalNotificationPermission,
  sendTestPushNotification,
} from "../notifications";
import { useThemeStyles } from "../styles";
import { ConfirmationModal } from "./ConfirmationModal";

export function UserSettingsModal({
  visible,
  apiUrl,
  token,
  theme,
  onThemeChange,
  onUserChange,
  onRegisterPushToken,
  onPushTokenRegistered,
  onLogout,
  onClearCache,
  onClose,
  appVersion = "1.0.0",
}) {
  const styles = useThemeStyles();
  const [status, setStatus] = useState("");
  const [notificationStatus, setNotificationStatus] = useState("Vérification…");
  const [saving, setSaving] = useState(false);
  const [logoutConfirmation, setLogoutConfirmation] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setStatus("");
    Notifications.getPermissionsAsync()
      .then((permission) =>
        setNotificationStatus(
          permission.status === "granted"
            ? "Activées"
            : permission.status === "denied"
              ? "Bloquées"
              : "À activer",
        ),
      )
      .catch(() => setNotificationStatus("Indisponibles"));
  }, [visible]);

  function confirmLogout() {
    setLogoutConfirmation(true);
  }

  async function synchronize() {
    setStatus("Synchronisation en cours…");
    try {
      const refreshedUser = await request(apiUrl, "/api/auth/me", { token });
      onUserChange?.(refreshedUser);
      setStatus("Synchronisation terminée.");
    } catch (error) {
      setStatus(getUserFacingError(error));
    }
  }

  async function clearCache() {
    await onClearCache?.();
    setStatus(
      "Cache local vidé. Les données seront rechargées depuis le serveur.",
    );
  }

  async function enableNotifications() {
    setNotificationStatus("Activation…");
    setStatus("");
    try {
      const enabled = await requestLocalNotificationPermission();
      if (!enabled) {
        setNotificationStatus("Permission refusée ou non accordée");
        return setStatus(
          "Diagnostic : l’autorisation système des notifications n’est pas accordée.",
        );
      }
      const pushToken = onRegisterPushToken
        ? await onRegisterPushToken(apiUrl, token)
        : await registerForPushNotifications(apiUrl, token);
      if (pushToken) {
        onPushTokenRegistered?.(pushToken, token);
      }
      setNotificationStatus(
        pushToken
          ? "Activées · token enregistré"
          : "Locales activées uniquement",
      );
      setStatus(
        pushToken
          ? "Diagnostic : appareil enregistré pour les notifications push."
          : "Diagnostic : aucun token distant n’a été généré. Vérifiez que l’application est installée sur un appareil physique.",
      );
    } catch (error) {
      if (error?.cancelledByLogout) {
        return;
      }
      setNotificationStatus("Échec du diagnostic");
      setStatus(
        typeof formatNotificationDiagnosticError === "function"
          ? formatNotificationDiagnosticError(error)
          : getUserFacingError(error),
      );
    }
  }

  async function testNotifications() {
    setNotificationStatus("Envoi du test…");
    try {
      await sendTestPushNotification(apiUrl, token);
      setNotificationStatus("Test envoyé");
      setStatus(
        "Diagnostic : la requête a été acceptée par le backend. Vérifiez l’arrivée de la notification sur l’appareil.",
      );
    } catch (error) {
      const formatted =
        typeof formatNotificationTestError === "function"
          ? formatNotificationTestError(error)
          : {
              statusLabel: "Échec du test",
              detail: `Diagnostic du test : ${getUserFacingError(error)}`,
            };
      setNotificationStatus(formatted.statusLabel);
      setStatus(formatted.detail);
    }
  }

  return (
    <>
      <Modal
      animationType="slide"
      transparent
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <ScrollView
            contentContainerStyle={styles.settingsContent}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.settingsTopbar}>
              <Text style={styles.modalTitle}>Réglages</Text>
              <Pressable onPress={onClose} style={styles.settingsClose}>
                <Text style={styles.settingsCloseText}>×</Text>
              </Pressable>
            </View>

            <Text style={styles.settingsSectionTitle}>Apparence</Text>
            <View style={styles.themeChoices}>
              <Pressable
                onPress={() => onThemeChange("light")}
                style={[
                  styles.themeChoice,
                  theme === "light" && styles.themeChoiceActive,
                ]}
              >
                <Text
                  style={[
                    styles.themeChoiceText,
                    theme === "light" && styles.themeChoiceActiveText,
                  ]}
                >
                  Claire
                </Text>
              </Pressable>
              <Pressable
                onPress={() => onThemeChange("dark")}
                style={[
                  styles.themeChoice,
                  theme === "dark" && styles.themeChoiceActive,
                ]}
              >
                <Text
                  style={[
                    styles.themeChoiceText,
                    theme === "dark" && styles.themeChoiceActiveText,
                  ]}
                >
                  Sombre
                </Text>
              </Pressable>
            </View>

            <Text style={styles.settingsSectionTitle}>
              Synchronisation et données
            </Text>
            <View style={styles.settingsGroup}>
              <Pressable onPress={synchronize} style={styles.settingsAction}>
                <Text style={styles.settingsActionText}>
                  Synchroniser maintenant
                </Text>
              </Pressable>
              <Pressable onPress={clearCache} style={styles.settingsAction}>
                <Text style={styles.settingsActionText}>
                  Vider le cache local
                </Text>
              </Pressable>
            </View>

            <Text style={styles.settingsSectionTitle}>
              Sécurité et notifications
            </Text>
            <View style={styles.settingsGroup}>
              <View style={styles.settingsComingSoon}>
                <Text style={styles.settingsLabel}>
                  Verrouillage biométrique
                </Text>
                <Text style={styles.settingsHint}>Bientôt</Text>
              </View>
              <Pressable
                style={styles.settingsComingSoon}
                onPress={enableNotifications}
              >
                <Text style={styles.settingsLabel}>Notifications</Text>
                <Text style={styles.settingsHint}>{notificationStatus}</Text>
              </Pressable>
              <Pressable
                style={styles.settingsAction}
                onPress={testNotifications}
              >
                <Text style={styles.settingsActionText}>
                  Tester les notifications
                </Text>
              </Pressable>
            </View>

            <Text style={styles.settingsSectionTitle}>Support</Text>
            <Text style={styles.settingsHint}>Version {appVersion}</Text>
            <Text style={styles.settingsHint}>
              Pour assistance, contactez votre administrateur.
            </Text>
            {status ? (
              <Text style={styles.settingsStatus}>{status}</Text>
            ) : null}
            <View style={styles.modalActions}>
              <Pressable onPress={confirmLogout} style={styles.logoutButton}>
                <Text style={styles.logoutButtonText}>Se déconnecter</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
      </Modal>
      <ConfirmationModal
        visible={logoutConfirmation}
        title="Déconnexion ?"
        message="Voulez-vous fermer votre session sur cet appareil ?"
        cancelLabel="Non"
        confirmLabel="Oui"
        destructive
        onCancel={() => setLogoutConfirmation(false)}
        onConfirm={async () => {
          await onLogout?.();
          return true;
        }}
      />
    </>
  );
}
