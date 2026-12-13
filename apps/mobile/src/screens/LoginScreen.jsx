import { useRef, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { request } from "../api";
import { setStoredValue } from "../storage";
import { useTheme, useThemeStyles } from "../styles";

export function LoginScreen({ apiUrl, tokenKey, onLogin, onThemeChange }) {
  const styles = useThemeStyles();
  const { theme } = useTheme();
  const scrollRef = useRef(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);

  async function submit() {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const result = await request(apiUrl, "/api/auth/login", {
        method: "POST",
        body: { username: username.trim(), password },
        mobile: true,
      });
      if (!result.token)
        throw new Error("Le serveur n’a pas fourni de session mobile.");
      await setStoredValue(tokenKey, result.token);
      onLogin(result.user, result.token);
    } catch (requestError) {
      setError(
        requestError.message.includes("session mobile")
          ? requestError.message
          : requestError.status === 401
            ? "Nom d’utilisateur ou mot de passe incorrect."
            : requestError.status
              ? requestError.message
              : "Impossible de joindre le serveur. Vérifiez votre connexion Internet et réessayez.",
      );
    } finally {
      setLoading(false);
    }
  }

  function keepPasswordVisible() {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 180);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={12}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.loginPage, { minHeight: "100%" }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <Pressable
            onPress={() => onThemeChange?.(theme === "dark" ? "light" : "dark")}
            style={styles.themeToggle}
            accessibilityRole="button"
            accessibilityLabel={
              theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre"
            }
          >
            <Ionicons
              name={theme === "dark" ? "sunny-outline" : "moon-outline"}
              size={19}
              color={theme === "dark" ? "#fbbf24" : "#2563eb"}
            />
          </Pressable>
          <View style={styles.loginContent}>
            <View style={styles.loginCard}>
              <View style={styles.loginBrand}>
                <View style={styles.loginBrandMark}>
                  <Image
                    source={require("../../assets/ozotoo-icon.png")}
                    style={styles.loginBrandImage}
                    resizeMode="contain"
                  />
                </View>
                <Text style={styles.loginLogo}>Ozotoo Invoice</Text>
                <Text style={styles.loginSubtitle}>
                  Connectez-vous pour continuer
                </Text>
              </View>
              {error ? (
                <View style={styles.loginError}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={15}
                    color={theme === "dark" ? "#fca5a5" : "#b42318"}
                  />
                  <Text style={styles.loginErrorText}>{error}</Text>
                </View>
              ) : null}
              <Text style={styles.loginFieldLabel}>Nom d’utilisateur</Text>
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                value={username}
                onChangeText={setUsername}
                style={[styles.input, error && styles.inputError]}
              />
              <Text style={styles.loginFieldLabel}>Mot de passe</Text>
              <View
                style={[styles.passwordInputRow, error && styles.inputError]}
              >
                <TextInput
                  secureTextEntry={!passwordVisible}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="current-password"
                  textContentType="password"
                  returnKeyType="done"
                  onSubmitEditing={submit}
                  value={password}
                  onChangeText={setPassword}
                  onFocus={keepPasswordVisible}
                  style={styles.passwordInput}
                />
                <Pressable
                  onPress={() => setPasswordVisible((current) => !current)}
                  hitSlop={10}
                  accessibilityLabel={
                    passwordVisible
                      ? "Masquer le mot de passe"
                      : "Afficher le mot de passe"
                  }
                >
                  <Ionicons
                    name={passwordVisible ? "eye-off-outline" : "eye-outline"}
                    size={20}
                    color={theme === "dark" ? "#cbd5e1" : "#64716c"}
                  />
                </Pressable>
              </View>
              <Pressable
                onPress={submit}
                disabled={loading}
                style={[
                  styles.primary,
                  styles.loginSubmit,
                  loading && styles.disabledButton,
                ]}
              >
                <Text style={styles.primaryText}>
                  {loading ? "Connexion en cours…" : "Se connecter"}
                </Text>
              </Pressable>
              <Text style={styles.loginHelp}>
                Mot de passe oublié ? Contactez votre administrateur.
              </Text>
              <Text style={styles.loginVersion}>Version 1.0.0</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
