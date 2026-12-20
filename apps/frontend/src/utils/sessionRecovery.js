export const NO_WORKSPACE_MESSAGE = "Aucun Bureau actif n’est attribué à cet utilisateur.";

/**
 * Retourne vrai uniquement lorsque l'API rejette explicitement la requête
 * parce qu'aucun Bureau actif n'est attribué à l'utilisateur.
 */
export function isNoWorkspaceApiError(error) {
  if (error?.status !== 403) return false;
  const message = String(error?.message || "").toLowerCase();
  return message.includes("aucun bureau actif");
}

/**
 * Classe une erreur d'hydratation en problème métier d'absence de Bureau
 * ou en indisponibilité temporaire (jamais pour un 401 géré à part).
 */
export function classifySessionError(error) {
  return isNoWorkspaceApiError(error) ? "no_workspace" : "unavailable";
}

/**
 * Sélectionne le Bureau actif à partir du stockage local ou des défauts serveur,
 * et indique si une valeur stockée invalide ou obsolète doit être nettoyée.
 */
export function resolveWorkspaceSelection(availableWorkspaces, storedWorkspaceId = "") {
  const workspaces = (Array.isArray(availableWorkspaces) ? availableWorkspaces : []).filter(
    (workspace) => workspace?.id && (!workspace.status || workspace.status === "active"),
  );
  const normalizedStoredId = String(storedWorkspaceId || "").trim();
  if (!workspaces.length) {
    return {
      workspaces: [],
      selectedWorkspace: null,
      shouldClearStoredWorkspace: Boolean(normalizedStoredId),
    };
  }

  const matchedStored = normalizedStoredId
    ? workspaces.find((workspace) => workspace.id === normalizedStoredId) || null
    : null;
  const selectedWorkspace =
    matchedStored ||
    workspaces.find((workspace) => workspace.isDefault) ||
    workspaces[0] ||
    null;

  return {
    workspaces,
    selectedWorkspace,
    shouldClearStoredWorkspace: false,
  };
}

/**
 * Indique si la synchronisation périodique de session doit être active.
 */
export function shouldRunSessionPolling({ token, sessionIssue }) {
  return Boolean(token) && sessionIssue !== "no_workspace";
}

/**
 * Construit le modèle d'affichage de l'écran de récupération de session.
 */
export function getSessionRecoveryViewModel({ sessionIssue, error }) {
  if (sessionIssue === "no_workspace") {
    return {
      kind: "no_workspace",
      title: "Accès au Bureau requis",
      message: error || NO_WORKSPACE_MESSAGE,
      showLogout: true,
    };
  }

  return {
    kind: "unavailable",
    title: "Connexion momentanément indisponible",
    message: error || "Impossible de charger votre espace pour le moment.",
    showLogout: false,
  };
}
