const API_BASE = import.meta.env.VITE_API_URL || "";
const WORKSPACE_STORAGE_KEY = "facturation_current_workspace";

async function request(path, { token, method = "GET", body } = {}) {
  const workspaceId = typeof window !== "undefined" ? window.localStorage.getItem(WORKSPACE_STORAGE_KEY) : "";
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(workspaceId ? { "X-Workspace-Id": workspaceId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(payload.message || "La requête n’a pas pu aboutir.");
    error.status = response.status;
    throw error;
  }

  return payload;
}

export function login(username, password) {
  return request("/api/auth/login", {
    method: "POST",
    body: { username, password }
  });
}

export function logout(token) {
  return request("/api/auth/logout", { token, method: "POST" });
}

export function getMe(token) {
  return request("/api/auth/me", { token });
}

export function getWorkspaces(token) {
  return request("/api/workspaces", { token });
}

export function createWorkspace(token, data) {
  return request("/api/workspaces", { token, method: "POST", body: data });
}

export function updateWorkspace(token, id, data) {
  return request(`/api/workspaces/${id}`, { token, method: "PATCH", body: data });
}

export function deleteWorkspace(token, id) {
  return request(`/api/workspaces/${id}`, { token, method: "DELETE" });
}

export function getDashboard(token) {
  return request("/api/dashboard", { token });
}

export function getAuditLogs(token, params = {}) {
  return request(`/api/audit-logs${listQuery(params)}`, { token });
}

export function getWorkspaceSettings(token) {
  return request("/api/workspace-settings", { token });
}

export function updateWorkspaceSettings(token, data) {
  return request("/api/workspace-settings", { token, method: "PATCH", body: data });
}

function listQuery(params = {}) {
  const query = new URLSearchParams();
  if (params.page !== undefined) query.set("page", String(params.page));
  if (params.pageSize !== undefined) query.set("pageSize", String(params.pageSize));
  for (const key of ["status", "priority", "operatorId", "clientId", "search", "view", "date", "currency", "issueFrom", "issueTo"]) {
    if (params[key] !== undefined && params[key] !== null && String(params[key]).trim() !== "") query.set(key, String(params[key]));
  }
  return query.toString() ? `?${query}` : "";
}

export function getClients(token, params = {}) {
  return request(`/api/clients${listQuery(params)}`, { token });
}

export function createClient(token, data) {
  return request("/api/clients", { token, method: "POST", body: data });
}

export function updateClient(token, id, data) {
  return request(`/api/clients/${id}`, { token, method: "PATCH", body: data });
}

export function deleteClient(token, id) {
  return request(`/api/clients/${id}`, { token, method: "DELETE" });
}

export function getUsers(token) {
  return request("/api/users", { token });
}

export function createUser(token, data) {
  return request("/api/users", { token, method: "POST", body: data });
}

export function updateUser(token, id, data) {
  return request(`/api/users/${id}`, { token, method: "PATCH", body: data });
}

export function deleteUser(token, id) {
  return request(`/api/users/${id}`, { token, method: "DELETE" });
}

export function getInvoices(token, params = {}) {
  return request(`/api/invoices${listQuery(params)}`, { token });
}

export function getInvoice(token, id) {
  return request(`/api/invoices/${id}`, { token });
}

export function getInvoiceNextNumber(token, params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      query.set(key, String(value));
    }
  });
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return request(`/api/invoices/next-number${suffix}`, { token });
}

export function createInvoice(token, data) {
  return request("/api/invoices", { token, method: "POST", body: data });
}

export function updateInvoice(token, id, data) {
  return request(`/api/invoices/${id}`, { token, method: "PATCH", body: data });
}

export function deleteInvoice(token, id) {
  return request(`/api/invoices/${id}`, { token, method: "DELETE" });
}

export function cancelInvoice(token, id) {
  return request(`/api/invoices/${id}/cancel`, { token, method: "POST" });
}

export function getProformas(token, params = {}) {
  return request(`/api/proformas${listQuery(params)}`, { token });
}

export function getProforma(token, id) {
  return request(`/api/proformas/${id}`, { token });
}

export function createProforma(token, data) {
  return request("/api/proformas", { token, method: "POST", body: data });
}

export function updateProforma(token, id, data) {
  return request(`/api/proformas/${id}`, { token, method: "PATCH", body: data });
}

export function deleteProforma(token, id) {
  return request(`/api/proformas/${id}`, { token, method: "DELETE" });
}

export function convertProforma(token, id) {
  return request(`/api/proformas/${id}/convert`, { token, method: "POST" });
}

export function getDeliveryNotes(token) { return request("/api/delivery-notes", { token }); }
export function getDeliveryNoteNextNumber(token, params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") query.set(key, String(value));
  });
  const suffix = query.toString() ? `?${query}` : "";
  return request(`/api/delivery-notes/next-number${suffix}`, { token });
}
export function createDeliveryNote(token, data) { return request("/api/delivery-notes", { token, method: "POST", body: data }); }
export function updateDeliveryNote(token, id, data) { return request(`/api/delivery-notes/${id}`, { token, method: "PATCH", body: data }); }
export function deleteDeliveryNote(token, id) { return request(`/api/delivery-notes/${id}`, { token, method: "DELETE" }); }
export function convertDeliveryNote(token, id) { return request(`/api/delivery-notes/${id}/convert`, { token, method: "POST" }); }

export function getOrders(token, params = {}) { return request(`/api/orders${listQuery(params)}`, { token }); }
export function getOrder(token, id) { return request(`/api/orders/${id}`, { token }); }
export function createOrder(token, data) { return request("/api/orders", { token, method: "POST", body: data }); }
export function updateOrder(token, id, data) { return request(`/api/orders/${id}`, { token, method: "PATCH", body: data }); }
export function convertOrderToInvoice(token, id) { return request(`/api/orders/${id}/convert-to-invoice`, { token, method: "POST" }); }
export function payOrder(token, id, data) { return request(`/api/orders/${id}/pay`, { token, method: "POST", body: data }); }
export function transitionOrder(token, id, action, data = {}) { return request(`/api/orders/${id}/${action}`, { token, method: "POST", body: data }); }
export function getOrderOperators(token) { return request("/api/orders/operators", { token }); }

export function getActiveCashSession(token) { return request("/api/cash-register/active", { token }); }
export function getCashSessions(token) { return request("/api/cash-register/sessions", { token }); }
export function getCashCarryForward(token) { return request("/api/cash-register/sessions/carry-forward", { token }); }
export function getDailyCashReport(token, date) { return request(`/api/cash-register/reports/daily${date ? `?date=${encodeURIComponent(date)}` : ""}`, { token }); }
export function getMonthlyCashReport(token, month) { return request(`/api/cash-register/reports/monthly${month ? `?month=${encodeURIComponent(month)}` : ""}`, { token }); }
export function getCashReportHistory(token) { return request("/api/cash-register/reports/history", { token }); }
export function openCashSession(token, data) { return request("/api/cash-register/sessions", { token, method: "POST", body: data }); }
export function closeCashSession(token, id, data) { return request(`/api/cash-register/sessions/${id}/close`, { token, method: "POST", body: data }); }
export function addCashMovement(token, data) { return request("/api/cash-register/movements", { token, method: "POST", body: data }); }
export function createCashCurrencyConversion(token, data) { return request("/api/cash-register/conversions", { token, method: "POST", body: data }); }
export function deleteCashMovement(token, id) { return request(`/api/cash-register/movements/${id}`, { token, method: "DELETE" }); }
export function resetCashRegister(token, confirmation) { return request("/api/cash-register/reset", { token, method: "POST", body: { confirmation } }); }

export function getCashDisbursements(token, params = {}) {
  return request(`/api/cash-disbursements${listQuery(params)}`, { token });
}

export function createCashDisbursement(token, data) {
  return request("/api/cash-disbursements", { token, method: "POST", body: data });
}

export function updateCashDisbursement(token, id, data) {
  return request(`/api/cash-disbursements/${id}`, { token, method: "PATCH", body: data });
}

export function deleteCashDisbursement(token, id) {
  return request(`/api/cash-disbursements/${id}`, { token, method: "DELETE" });
}

export function getCashDeposits(token, params = {}) { return request(`/api/cash-deposits${listQuery(params)}`, { token }); }
export function createCashDeposit(token, data) { return request("/api/cash-deposits", { token, method: "POST", body: data }); }
export function validateCashDeposit(token, id) { return request(`/api/cash-deposits/${id}/validate`, { token, method: "POST" }); }
export function cancelCashDeposit(token, id) { return request(`/api/cash-deposits/${id}/cancel`, { token, method: "POST" }); }

export function getNeedRequests(token, params = {}) { return request(`/api/need-requests${listQuery(params)}`, { token }); }
export function createNeedRequest(token, data) { return request("/api/need-requests", { token, method: "POST", body: data }); }
export function updateNeedRequest(token, id, data) { return request(`/api/need-requests/${id}`, { token, method: "PATCH", body: data }); }
export function deleteNeedRequest(token, id) { return request(`/api/need-requests/${id}`, { token, method: "DELETE" }); }
export function submitNeedRequest(token, id) { return request(`/api/need-requests/${id}/submit`, { token, method: "POST" }); }
export function validateNeedRequest(token, id) { return request(`/api/need-requests/${id}/validate`, { token, method: "POST" }); }
export function rejectNeedRequest(token, id, reason) { return request(`/api/need-requests/${id}/reject`, { token, method: "POST", body: { reason } }); }

export function getInvoicePayments(token, invoiceId) {
  return request(`/api/invoices/${invoiceId}/payments`, { token });
}

export function createInvoicePayment(token, invoiceId, data) {
  return request(`/api/invoices/${invoiceId}/payments`, { token, method: "POST", body: data });
}

export function updateInvoicePayment(token, id, data) {
  return request(`/api/payments/${id}`, { token, method: "PATCH", body: data });
}

export function deleteInvoicePayment(token, id) {
  return request(`/api/payments/${id}`, { token, method: "DELETE" });
}
