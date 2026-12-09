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
    throw networkError;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      `API ${response.status} sur ${path} : ${payload.message || "la requête a été refusée"}`,
    );
    error.status = response.status;
    if (response.status >= 500) error.kind = "service";
    throw error;
  }
  return payload;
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
