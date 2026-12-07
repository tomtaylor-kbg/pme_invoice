import { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Notifications from "expo-notifications";
import { request } from "../api";
import {
  registerForPushNotifications,
  requestLocalNotificationPermission,
  sendTestPushNotification,
} from "../notifications";
import { useThemeStyles } from "../styles";

export function UserSettingsModal({
  visible,
  apiUrl,
  token,
  user,
  theme,
  onThemeChange,
  onUserChange,
  onLogout,
  onClearCache,
  onClose,
  appVersion = "1.0.0",
}) {
  const styles = useThemeStyles();
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState("");
  const [notificationStatus, setNotificationStatus] = useState("Vérification…");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(user?.name || "");
    setEmail(user?.email || "");
    setCurrentPassword("");
    setNewPassword("");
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
  }, [visible, user]);

  async function saveProfile() {
    if (newPassword && !currentPassword)
      return setStatus("Saisissez votre mot de passe actuel pour le modifier.");
    setSaving(true);
    setStatus("");
    try {
      const updated = await request(apiUrl, "/api/auth/me", {
        method: "PATCH",
        token,
        body: {
          name,
          email,
          ...(newPassword ? { currentPassword, newPassword } : {}),
        },
      });
      onUserChange?.(updated);
      setCurrentPassword("");
      setNewPassword("");
      setStatus("Profil enregistré.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      setSaving(false);
    }
  }

  function confirmLogout() {
    Alert.alert(
      "Déconnexion ?",
      "Voulez-vous fermer votre session sur cet appareil ?",
      [
        { text: "Non", style: "cancel" },
        { text: "Oui", style: "destructive", onPress: onLogout },
      ],
    );
  }

  async function synchronize() {
    setStatus("Synchronisation en cours…");
    try {
      const refreshedUser = await request(apiUrl, "/api/auth/me", { token });
      onUserChange?.(refreshedUser);
      setStatus("Synchronisation terminée.");
    } catch (error) {
      setStatus(error.message);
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
      const pushToken = await registerForPushNotifications(apiUrl, token);
      setNotificationStatus(
        pushToken
          ? "Activées · token enregistré"
          : "Locales activées uniquement",
      );
      if (!pushToken)
        setStatus(
          "Diagnostic : aucun token distant n’a été généré. Vérifiez que l’application est installée sur un appareil physique.",
        );
    } catch (error) {
      setNotificationStatus("Échec du diagnostic");
      setStatus(
        error.message ||
          "Erreur inconnue lors de l’activation des notifications.",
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
      setNotificationStatus(error.message || "Test indisponible");
      setStatus(
        `Diagnostic du test : ${error.message || "requête impossible"}`,
      );
    }
  }

  return (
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
            <Text style={styles.eyebrow}>Mon compte</Text>
            <Text style={styles.modalTitle}>Paramètres utilisateur</Text>
            <Text style={styles.modalDescription}>
              Connecté en tant que {user?.username || "utilisateur"} ·{" "}
              {user?.role || "membre"}
            </Text>

            <Text style={styles.settingsSectionTitle}>Profil</Text>
            <Text style={styles.settingsLabel}>Nom</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              style={styles.input}
            />
            <Text style={styles.settingsLabel}>E-mail</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.input}
            />
            <Text style={styles.settingsLabel}>Mot de passe actuel</Text>
            <TextInput
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              style={styles.input}
              placeholder="Saisir le mot de passe actuel"
            />
            <Text style={styles.settingsLabel}>Nouveau mot de passe</Text>
            <TextInput
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              style={styles.input}
              placeholder="Saisir le nouveau mot de passe"
            />
            <Pressable
              onPress={saveProfile}
              disabled={saving}
              style={styles.primary}
            >
              <Text style={styles.primaryText}>
                {saving ? "Enregistrement…" : "Enregistrer le profil"}
              </Text>
            </Pressable>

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
  );
}
