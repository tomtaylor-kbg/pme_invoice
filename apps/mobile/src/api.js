let currentWorkspaceId = "";
let currentUserScope = "";

export function setCurrentWorkspaceId(workspaceId) {
  currentWorkspaceId = String(workspaceId || "").trim();
}

export function setCurrentUserScope(userId) {
  currentUserScope = String(userId || "").trim();
}

export function cacheKey(path) {
  return `${currentWorkspaceId || "default"}:${currentUserScope || "anonymous"}:${path}`;
}

export async function request(
  apiUrl,
  path,
  { token, method = "GET", body, mobile = false } = {},
) {
  const url = `${apiUrl.replace(/\/$/, "")}${path}`;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(mobile ? { "X-Client": "mobile" } : {}),
        ...(currentWorkspaceId ? { "X-Workspace-Id": currentWorkspaceId } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    const networkError = new Error(
      `Réseau : impossible de joindre ${url}. ${error.message || error}`,
    );
    networkError.kind = "network";
    networkError.technicalMessage = networkError.message;
    throw networkError;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      `API ${response.status} sur ${path} : ${payload.message || "la requête a été refusée"}`,
    );
    error.status = response.status;
    error.path = path;
    error.apiMessage = payload.message || "";
    error.technicalMessage = error.message;
    if (response.status >= 500) error.kind = "service";
    throw error;
  }
  return payload;
}

export function getUserFacingError(error = {}) {
  if (error?.status === 403) {
    return "Vous n'avez pas accès à cette fonctionnalité.";
  }
  const apiMessage = String(error?.apiMessage || error?.message || "").toLowerCase();
  if (error?.status === 409 && apiMessage.includes("session de caisse")) {
    return "Aucune session de caisse ouverte. Ouvrez une session de caisse pour valider et décaisser cet état de besoins.";
  }
  if (error?.kind === "network") {
    return "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.";
  }
  return "Une erreur est survenue. Veuillez réessayer.";
}
export function listItems(payload) {
  return (
    payload?.items || payload?.data || (Array.isArray(payload) ? payload : [])
  );
}
export function formatAmount(value, currency = "USD") {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(
    Number(value || 0),
  );
}

export function getNeedRequests(apiUrl, token) {
  return request(apiUrl, "/api/need-requests", { token });
}

export function createNeedRequest(apiUrl, token, data) {
  return request(apiUrl, "/api/need-requests", { token, method: "POST", body: data });
}

export function updateNeedRequest(apiUrl, token, id, data) {
  return request(apiUrl, `/api/need-requests/${id}`, { token, method: "PATCH", body: data });
}

export function submitNeedRequest(apiUrl, token, id) {
  return request(apiUrl, `/api/need-requests/${id}/submit`, { token, method: "POST" });
}

export function validateNeedRequest(apiUrl, token, id) {
  return request(apiUrl, `/api/need-requests/${id}/validate`, { token, method: "POST" });
}

export function rejectNeedRequest(apiUrl, token, id, reason) {
  return request(apiUrl, `/api/need-requests/${id}/reject`, { token, method: "POST", body: { reason } });
}
