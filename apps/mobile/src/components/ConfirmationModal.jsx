import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, Text, View } from "react-native";
import { useThemeStyles } from "../styles";

export function ConfirmationModal({
  visible,
  title,
  message,
  cancelLabel = "Annuler",
  confirmLabel = "Confirmer",
  onCancel,
  onConfirm,
  destructive = false,
  dismissible = false,
}) {
  const styles = useThemeStyles();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) setLoading(false);
  }, [visible]);

  async function confirm() {
    if (loading) return;
    setLoading(true);
    try {
      const result = await onConfirm?.();
      if (result !== false) onCancel?.();
    } catch {
      // The caller owns the error message; keep the confirmation open.
    } finally {
      setLoading(false);
    }
  }

  function cancel() {
    if (!loading) onCancel?.();
  }

  return (
    <Modal
      transparent
      animationType="fade"
      testID="confirmation-modal"
      visible={visible}
      onRequestClose={cancel}
    >
      <Pressable
        style={styles.modalBackdrop}
        onPress={dismissible ? cancel : undefined}
      >
        <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
          <Text style={styles.modalTitle}>{title}</Text>
          <Text style={styles.modalDescription}>{message}</Text>
          <View style={styles.modalActions}>
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              style={[styles.modalCancel, loading && styles.disabledButton]}
              onPress={cancel}
            >
              <Text style={styles.modalCancelText}>{cancelLabel}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              style={[
                styles.modalConfirm,
                destructive && styles.modalConfirmDestructive,
                loading && styles.disabledButton,
              ]}
              onPress={confirm}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.modalConfirmText}>{confirmLabel}</Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
