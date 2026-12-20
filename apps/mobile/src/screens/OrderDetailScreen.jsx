import { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatAmount, getUserFacingError, listItems, request } from "../api";
import { Loading } from "../components/Common";
import { ConfirmationModal } from "../components/ConfirmationModal";
import { useThemeStyles } from "../styles";

const statusLabels = {
  pending: "En attente d’encaissement",
  ready: "Prête pour production",
  assigned: "Affectée",
  processing: "En cours",
  blocked: "Bloquée",
  completed: "Terminée",
  validated: "Validée",
  delivered: "Livrée",
  invoiced: "Facturée",
  cancelled: "Annulée",
};
const actionLabels = {
  created: "Créée",
  assigned: "Affectée",
  unassigned: "Désaffectée",
  paid: "Encaissée",
  released: "Remise à la production",
  started: "Démarrée",
  blocked: "Bloquée",
  resumed: "Reprise",
  completed: "Terminée",
  validated: "Validée",
  delivered: "Livrée",
  invoiced: "Facturée",
  cancelled: "Annulée",
  status_changed: "Statut modifié",
  updated: "Modifiée",
};
const roleLabels = {
  admin: "Administrateur",
  director: "Directeur",
  receptionist: "Réceptionniste",
  accountant: "Comptable",
  cashier: "Caissier",
  order_manager: "Gestionnaire des commandes",
  order_operator: "Opérateur de commande",
};
const progress = [
  ["pending", "À encaisser"],
  ["ready", "Encaissée"],
  ["assigned", "À produire"],
  ["processing", "En cours"],
  ["completed", "Terminée"],
  ["delivered", "Livrée"],
];

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function clientName(order) {
  return (
    order.client?.company ||
    order.client?.displayName ||
    order.customerName ||
    order.customerCompany ||
    "Client ponctuel"
  );
}
function orderEventActor(event) {
  const name = event.user?.name || "Système";
  const role = event.user?.role
    ? roleLabels[event.user.role] || event.user.role
    : null;
  return `${name}${role ? ` · ${role}` : ""} · ${formatDate(event.createdAt)}`;
}

export function OrderDetailScreen({ apiUrl, token, orderId, role, onBack }) {
  const styles = useThemeStyles();
  const [order, setOrder] = useState(null);
  const [operators, setOperators] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [operatorModal, setOperatorModal] = useState(false);
  const [blockModal, setBlockModal] = useState(false);
  const [reasonMode, setReasonMode] = useState("block");
  const [blockedReason, setBlockedReason] = useState("");
  const [resumeReason, setResumeReason] = useState("");
  const [confirmation, setConfirmation] = useState(null);
  const isManager = [
    "admin",
    "director",
    "receptionist",
    "cashier",
    "order_manager",
  ].includes(role);
  const isOperator = role === "order_operator";
  const canProduce =
    isOperator || ["admin", "director", "order_manager"].includes(role);
  async function load() {
    try {
      const detail = await request(
        apiUrl,
        `/api/orders/${encodeURIComponent(orderId)}`,
        { token },
      );
      setOrder(detail);
      setError("");
      if (isManager)
        setOperators(
          listItems(await request(apiUrl, "/api/orders/operators", { token })),
        );
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    }
  }
  useEffect(() => {
    load();
  }, [apiUrl, orderId, token, role]);
  const currentStep = useMemo(
    () => progress.findIndex(([value]) => value === order?.status),
    [order?.status],
  );
  async function runAction(action, body = {}) {
    if (saving) return false;
    setSaving(true);
    try {
      const updated = await request(
        apiUrl,
        `/api/orders/${encodeURIComponent(order.id)}/${action}`,
        { token, method: "POST", body },
      );
      setOrder(updated);
      setError("");
      return true;
    } catch (requestError) {
      setError(getUserFacingError(requestError));
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function assign(operatorId) {
    setSaving(true);
    try {
      const updated = await request(
        apiUrl,
        `/api/orders/${encodeURIComponent(order.id)}`,
        { token, method: "PATCH", body: { operatorId: operatorId || null } },
      );
      setOrder(updated);
      setOperatorModal(false);
      setError("");
    } catch (requestError) {
      setError(getUserFacingError(requestError));
    } finally {
      setSaving(false);
    }
  }
  function submitBlock() {
    if (!blockedReason.trim()) return;
    setBlockModal(false);
    void runAction("block", { blockedReason: blockedReason.trim() });
    setBlockedReason("");
  }
  function submitResume() {
    if (!resumeReason.trim()) return;
    setBlockModal(false);
    void runAction("resume", { resumeReason: resumeReason.trim() });
    setResumeReason("");
  }
  function actionButton(action, label, secondary = false) {
    return (
      <Pressable
        key={action}
        disabled={saving}
        style={[
          secondary ? styles.detailActionSecondary : styles.detailActionPrimary,
          saving && styles.disabledButton,
        ]}
        onPress={() => {
          if (action === "block") {
            setReasonMode("block");
            setBlockModal(true);
          } else if (action === "resume" && !isOperator) {
            setReasonMode("resume");
            setBlockModal(true);
          } else if (action === "cancel") {
            setConfirmation({
              title: "Annuler la commande ?",
              message: "Cette action est définitive.",
              onConfirm: () => runAction(action),
            });
          } else runAction(action);
        }}
      >
        <Text
          style={
            secondary
              ? styles.detailActionSecondaryText
              : styles.detailActionPrimaryText
          }
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function actions() {
    if (!order) return null;
    const buttons = [];
    if (
      ["admin", "director", "cashier"].includes(role) &&
      order.status === "ready"
    )
      buttons.push(actionButton("release", "Remettre à la production"));
    if (canProduce && order.status === "assigned")
      buttons.push(actionButton("start", "Démarrer"));
    if (canProduce && order.status === "processing") {
      buttons.push(actionButton("complete", "Terminer"));
      buttons.push(actionButton("block", "Bloquer", true));
    }
    if (canProduce && order.status === "blocked")
      buttons.push(actionButton("resume", "Reprendre"));
    if (
      [
        "admin",
        "director",
        "receptionist",
        "cashier",
        "order_manager",
      ].includes(role) &&
      order.status === "completed"
    )
      buttons.push(actionButton("deliver", "Marquer comme livrée"));
    if (
      ["admin", "director", "cashier", "order_manager"].includes(role) &&
      [
        "pending",
        "ready",
        "assigned",
        "processing",
        "blocked",
        "completed",
      ].includes(order.status)
    )
      buttons.push(actionButton("cancel", "Annuler la commande", true));
    return buttons.length ? (
      <View style={styles.detailActions}>{buttons}</View>
    ) : null;
  }
  if (!order && !error) return <Loading />;
  if (error && !order)
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹ Retour aux commandes</Text>
        </Pressable>
        <Text style={styles.error}>{error}</Text>
      </ScrollView>
    );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.invoiceDetailShell}>
        <View style={styles.invoiceDetailHeader}>
          <Pressable
            onPress={onBack}
            style={styles.invoiceDetailBack}
            accessibilityLabel="Retour aux commandes"
          >
            <Ionicons name="arrow-back" size={21} color="#a3aebf" />
          </Pressable>
          <Text style={styles.invoiceDetailHeaderTitle}>
            {order.number || "Commande"}
          </Text>
          <View style={styles.invoiceDetailMenu} />
        </View>
        <View style={styles.invoiceDetailBody}>
          <View style={styles.orderDetailHeading}>
            <View>
              <Text style={styles.detailNumber}>
                {order.number || "Commande"}
              </Text>
              <Text style={styles.muted}>
                {clientName(order)}
                {order.total !== undefined
                  ? ` · ${formatAmount(order.total, order.currency || "USD")}`
                  : ""}
              </Text>
            </View>
            <Text
              style={[
                styles.statusPill,
                order.status === "blocked" && styles.orderDetailBlocked,
              ]}
            >
              {statusLabels[order.status] || order.status || "—"}
            </Text>
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.orderProgress}>
            {progress.map(([value, label], index) => (
              <View style={styles.orderProgressStep} key={value}>
                <View
                  style={[
                    styles.orderProgressDot,
                    index <= currentStep && styles.orderProgressDotActive,
                    order.status === "blocked" &&
                      value === "processing" &&
                      styles.orderProgressDotBlocked,
                  ]}
                />
                <Text
                  style={[
                    styles.orderProgressLabel,
                    index === currentStep && styles.orderProgressLabelActive,
                  ]}
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
          {isManager ? (
            <View style={styles.detailSection}>
              <Text style={styles.detailSectionTitle}>Affectation</Text>
              <Text style={styles.detailLabel}>Opérateur responsable</Text>
              {order.status === "pending" ? (
                <View style={styles.assignmentButton}>
                  <Text style={styles.assignmentButtonText}>
                    Disponible après encaissement
                  </Text>
                  <Text style={styles.muted}>Commande à encaisser</Text>
                </View>
              ) : [
                  "completed",
                  "validated",
                  "delivered",
                  "invoiced",
                  "cancelled",
                ].includes(order.status) ? (
                <View style={styles.assignmentButton}>
                  <Text style={styles.assignmentButtonText}>
                    {order.operator?.name || "Affectation verrouillée"}
                  </Text>
                  <Text style={styles.muted}>Verrouillée</Text>
                </View>
              ) : (
                <Pressable
                  style={styles.assignmentButton}
                  onPress={() => setOperatorModal(true)}
                >
                  <Text style={styles.assignmentButtonText}>
                    {order.operator?.name || "Choisir un opérateur"}
                  </Text>
                  <Text style={styles.assignmentChevron}>›</Text>
                </Pressable>
              )}
            </View>
          ) : null}
          {actions()}
          <View style={styles.detailSection}>
            <Text style={styles.detailSectionTitle}>Résumé</Text>
            <View style={styles.detailGrid}>
              <View style={styles.detailField}>
                <Text style={styles.detailLabel}>Client</Text>
                <Text style={styles.detailValue}>{clientName(order)}</Text>
              </View>
              <View style={styles.detailField}>
                <Text style={styles.detailLabel}>Échéance</Text>
                <Text style={styles.detailValue}>
                  {formatDate(order.dueDate)}
                </Text>
              </View>
              <View style={styles.detailField}>
                <Text style={styles.detailLabel}>Priorité</Text>
                <Text style={styles.detailValue}>
                  {order.priority === "urgent"
                    ? "Urgente"
                    : order.priority === "high"
                      ? "Haute"
                      : order.priority === "low"
                        ? "Basse"
                        : "Normale"}
                </Text>
              </View>
              <View style={styles.detailField}>
                <Text style={styles.detailLabel}>Opérateur</Text>
                <Text style={styles.detailValue}>
                  {order.operator?.name || "Non assigné"}
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.detailSection}>
            <Text style={styles.detailSectionTitle}>Travail demandé</Text>
            {order.lines?.length ? (
              order.lines.map((line, index) => (
                <View
                  style={styles.detailLine}
                  key={line.id || `${line.description}-${index}`}
                >
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle}>
                      {line.description || "Travail"}
                    </Text>
                    <Text style={styles.muted}>
                      {line.quantity || 0} × {line.unit || "unité"}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.muted}>Aucun travail détaillé.</Text>
            )}
          </View>
          <View style={styles.detailSection}>
            <Text style={styles.detailSectionTitle}>Historique</Text>
            {order.events?.length ? (
              order.events.map((event) => (
                <View style={styles.detailLine} key={event.id}>
                  <View style={styles.rowBody}>
                    <Text style={styles.rowTitle}>
                      {actionLabels[event.action] ||
                        event.action ||
                        "Mise à jour"}
                    </Text>
                    <Text style={styles.muted}>{orderEventActor(event)}</Text>
                    {event.note &&
                    !(
                      event.action === "created" &&
                      event.note.startsWith("Créée par ")
                    ) ? (
                      <Text style={styles.muted}>{event.note}</Text>
                    ) : null}
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.muted}>Aucun historique disponible.</Text>
            )}
          </View>
        </View>
      </View>
      <Modal
        transparent
        animationType="slide"
        visible={operatorModal}
        onRequestClose={() => setOperatorModal(false)}
      >
        <Pressable
          style={styles.moreBackdrop}
          onPress={() => setOperatorModal(false)}
        >
          <View style={styles.moreSheet}>
            <Text style={styles.modalTitle}>Affecter la commande</Text>
            <Pressable style={styles.moreAction} onPress={() => assign(null)}>
              <Text style={styles.moreActionText}>Retirer l’affectation</Text>
            </Pressable>
            {operators.map((operator) => (
              <Pressable
                key={operator.id}
                style={styles.moreAction}
                onPress={() => assign(operator.id)}
              >
                <Text style={styles.moreActionText}>
                  {operator.name || operator.email}
                </Text>
                {operator.id === order.operator?.id ? (
                  <Text style={styles.muted}>Affecté actuellement</Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
      <Modal
        transparent
        animationType="fade"
        visible={blockModal}
        onRequestClose={() => setBlockModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {reasonMode === "resume"
                ? "Reprendre la commande"
                : "Bloquer la commande"}
            </Text>
            <Text style={styles.modalDescription}>
              {reasonMode === "resume"
                ? "Expliquez la décision afin de notifier l’opérateur."
                : "Indiquez la raison du blocage afin que le gestionnaire puisse agir."}
            </Text>
            <TextInput
              autoFocus
              multiline
              value={reasonMode === "resume" ? resumeReason : blockedReason}
              onChangeText={
                reasonMode === "resume" ? setResumeReason : setBlockedReason
              }
              placeholder={
                reasonMode === "resume"
                  ? "Ex. Matière première reçue"
                  : "Ex. Fichier client incomplet"
              }
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                style={styles.modalCancel}
                onPress={() => setBlockModal(false)}
              >
                <Text style={styles.modalCancelText}>Annuler</Text>
              </Pressable>
              <Pressable
                style={styles.modalConfirm}
                disabled={
                  !(reasonMode === "resume"
                    ? resumeReason.trim()
                    : blockedReason.trim())
                }
                onPress={reasonMode === "resume" ? submitResume : submitBlock}
              >
                <Text style={styles.modalConfirmText}>
                  {reasonMode === "resume" ? "Reprendre" : "Bloquer"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <ConfirmationModal
        visible={Boolean(confirmation)}
        title={confirmation?.title}
        message={confirmation?.message}
        destructive
        cancelLabel="Garder"
        confirmLabel="Annuler la commande"
        onCancel={() => setConfirmation(null)}
        onConfirm={confirmation?.onConfirm}
      />
    </ScrollView>
  );
}
