import { useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { getUserFacingError, request } from "../api";
import { useTheme, useThemeStyles } from "../styles";

const roleLabels = {
  admin: "Administrateur",
  director: "Directeur",
  receptionist: "Réceptionniste",
  accountant: "Comptable",
  cashier: "Caissier",
  order_manager: "Gestionnaire des commandes",
  order_operator: "Opérateur de commande",
};

export function UserProfileModal({
  visible,
  apiUrl,
  token,
  user,
  onUserChange,
  onClose,
}) {
  const styles = useThemeStyles();
  const { theme } = useTheme();
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(user?.name || "");
    setEmail(user?.email || "");
    setCurrentPassword("");
    setNewPassword("");
    setStatus("");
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
      setStatus(getUserFacingError(error));
    } finally {
      setSaving(false);
    }
  }

  const role = roleLabels[user?.role] || user?.role || "Membre";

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
              <View>
                <Text style={styles.eyebrow}>Compte utilisateur</Text>
                <Text style={styles.modalTitle}>Mon profil</Text>
              </View>
              <Pressable
                onPress={onClose}
                style={styles.settingsClose}
                accessibilityRole="button"
                accessibilityLabel="Fermer le profil"
              >
                <Text style={styles.settingsCloseText}>×</Text>
              </Pressable>
            </View>

            <View style={styles.profileSummary}>
              <View style={styles.profileAvatar}>
                <Ionicons
                  name="person-outline"
                  size={28}
                  color={theme === "dark" ? "#93c5fd" : "#2563eb"}
                />
              </View>
              <View style={styles.profileIdentity}>
                <Text style={styles.profileName}>
                  {user?.name || user?.username || "Utilisateur"}
                </Text>
                <Text style={styles.profileMeta}>
                  {user?.username ? `@${user.username} · ` : ""}
                  {role}
                </Text>
              </View>
            </View>

            <Text style={styles.settingsSectionTitle}>
              Informations personnelles
            </Text>
            <Text style={styles.settingsLabel}>Nom</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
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

            <Text style={styles.settingsSectionTitle}>
              Modifier le mot de passe
            </Text>
            <Text style={styles.settingsLabel}>Mot de passe actuel</Text>
            <TextInput
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              placeholder="Saisir le mot de passe actuel"
              placeholderTextColor={theme === "dark" ? "#cbd5e1" : "#718079"}
              style={styles.input}
            />
            <Text style={styles.settingsLabel}>Nouveau mot de passe</Text>
            <TextInput
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              placeholder="Saisir le nouveau mot de passe"
              placeholderTextColor={theme === "dark" ? "#cbd5e1" : "#718079"}
              style={styles.input}
            />

            <Pressable
              onPress={saveProfile}
              disabled={saving}
              style={[styles.primary, saving && styles.disabledButton]}
            >
              <Text style={styles.primaryText}>
                {saving ? "Enregistrement…" : "Enregistrer le profil"}
              </Text>
            </Pressable>
            {status ? (
              <Text style={styles.settingsStatus}>{status}</Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
