const { Prisma } = require("@prisma/client");
const { paginateResult } = require("../utils/pagination");
const { sendOrderAssignmentNotification, sendOrderResumeNotification, sendOrderStatusNotification, sendOrderManagerStatusNotification, sendNewOrderNotification } = require("./pushNotificationsService");
const { buildInvoiceNumber } = require("../utils/invoiceNumber");

const ORDER_STATUSES = new Set(["pending", "ready", "assigned", "processing", "blocked", "completed", "validated", "delivered", "invoiced", "cancelled"]);
const ORDER_CURRENCIES = new Set(["USD", "CDF"]);
const MANAGER_ROLES = new Set(["admin", "director", "receptionist", "order_manager"]);
const OPERATOR_TRANSITIONS = {
  assigned: new Set(["processing"]),
  processing: new Set(["blocked", "completed"]),
  blocked: new Set(["processing"])
};
const MANAGER_TRANSITIONS = {
  pending: new Set(["assigned", "cancelled"]),
  assigned: new Set(["processing", "cancelled"]),
  processing: new Set(["blocked", "completed", "cancelled"]),
  blocked: new Set(["processing", "cancelled"]),
  completed: new Set(["validated", "cancelled"]),
  validated: new Set(["delivered", "invoiced"]),
  delivered: new Set(["invoiced"])
};
const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 30000 };

function normalizeLines(lines = []) {
  return lines.map((line) => ({
    description: String(line.description || "").trim(),
    quantity: Math.max(1, Number(line.quantity || 0)),
    unit: String(line.unit || "unité").trim() || "unité",
    unitPrice: new Prisma.Decimal(line.unitPrice || 0)
  })).filter((line) => line.description);
}

function totalOf(lines) {
  return lines.reduce((total, line) => total + Number(line.unitPrice) * line.quantity, 0);
}

function normalizeCustomerSnapshot(data = {}) {
  return {
    customerName: String(data.manualClientName || data.customerName || "").trim() || null,
    customerCompany: String(data.manualClientCompany || data.customerCompany || "").trim() || null,
    customerEmail: String(data.manualClientEmail || data.customerEmail || "").trim() || null,
    customerPhone: String(data.manualClientPhone || data.customerPhone || "").trim() || null,
    customerAddress: String(data.manualClientAddress || data.customerAddress || "").trim() || null
  };
}

function serializeOrder(order, { hideAmount = false } = {}) {
  const customer = order.client || (order.customerName || order.customerCompany || order.customerEmail || order.customerPhone || order.customerAddress
    ? {
        id: null,
        firstName: order.customerName || "",
        lastName: null,
        displayName: order.customerName || order.customerCompany || "",
        company: order.customerCompany || null,
        email: order.customerEmail || "",
        phone: order.customerPhone || null,
        address: order.customerAddress || null,
        clientType: order.customerCompany ? "company" : "individual",
        isPunctual: true
      }
    : null);
  return {
    ...order,
    ...(hideAmount ? { total: undefined, currency: undefined } : { total: Number(order.total) }),
    issueDate: order.issueDate.toISOString(),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    dueDate: order.dueDate?.toISOString() || null,
    events: (order.events || []).map((event) => ({
      ...event,
      createdAt: event.createdAt.toISOString(),
      user: event.user ? { id: event.user.id, name: event.user.name, email: event.user.email, role: event.user.role } : null
    })),
    lines: (order.lines || []).map((line) => ({ ...line, ...(hideAmount ? { unitPrice: undefined } : { unitPrice: Number(line.unitPrice) }) })),
    operator: order.operator ? { id: order.operator.id, name: order.operator.name, email: order.operator.email } : null,
    manager: order.manager ? { id: order.manager.id, name: order.manager.name, email: order.manager.email } : null,
    client: customer,
    customer,
    proforma: order.proforma ? { id: order.proforma.id, number: order.proforma.number, status: order.proforma.status } : null,
    convertedInvoice: order.convertedInvoice ? { id: order.convertedInvoice.id, number: order.convertedInvoice.number } : null
  };
}

function serializeOrderList(order, { hideAmount = false } = {}) {
  const customer = order.client ? { id: order.client.id, firstName: order.client.firstName, lastName: order.client.lastName, company: order.client.company, displayName: [order.client.firstName, order.client.lastName].filter(Boolean).join(" ").trim() } : (order.customerName || order.customerCompany ? { id: null, firstName: order.customerName || "", lastName: null, company: order.customerCompany || null, displayName: order.customerName || order.customerCompany || "", isPunctual: true } : null);
  return {
    id: order.id, number: order.number, clientId: order.clientId, customerName: order.customerName, customerCompany: order.customerCompany, customerEmail: order.customerEmail, customerPhone: order.customerPhone, customerAddress: order.customerAddress, status: order.status, priority: order.priority,
    issueDate: order.issueDate.toISOString(), dueDate: order.dueDate?.toISOString() || null,
    ...(hideAmount ? {} : { total: Number(order.total), currency: order.currency }), notes: order.notes,
    blockedReason: order.blockedReason, createdAt: order.createdAt.toISOString(), updatedAt: order.updatedAt.toISOString(),
    lines: (order.lines || []).map((line) => ({ id: line.id, description: line.description, quantity: line.quantity, unit: line.unit, ...(hideAmount ? {} : { unitPrice: Number(line.unitPrice) }) })),
    operator: order.operator ? { id: order.operator.id, name: order.operator.name, email: order.operator.email } : null,
    manager: order.manager ? { id: order.manager.id, name: order.manager.name, email: order.manager.email } : null,
    client: customer,
    customer,
    proforma: order.proforma ? { id: order.proforma.id, number: order.proforma.number, status: order.proforma.status } : null,
    convertedInvoice: order.convertedInvoice ? { id: order.convertedInvoice.id, number: order.convertedInvoice.number } : null
  };
}

function orderInclude() {
  return { client: true, creator: true, manager: true, operator: true, proforma: true, lines: true, convertedInvoice: true, events: { include: { user: true }, orderBy: { createdAt: "desc" } } };
}

function orderListSelect() {
  return {
    id: true, number: true, clientId: true, customerName: true, customerCompany: true, customerEmail: true, customerPhone: true, customerAddress: true, status: true, paymentStatus: true, paidAt: true, releasedAt: true, completedAt: true, deliveredAt: true, priority: true, issueDate: true, dueDate: true,
    total: true, currency: true, notes: true, blockedReason: true, createdAt: true, updatedAt: true,
    client: { select: { id: true, firstName: true, lastName: true, company: true } },
    operator: { select: { id: true, name: true, email: true } }, manager: { select: { id: true, name: true, email: true } },
    proforma: { select: { id: true, number: true, status: true } }, convertedInvoice: { select: { id: true, number: true } },
    lines: { select: { id: true, description: true, quantity: true, unit: true } }
  };
}

function dayRange(dateValue) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateValue || "")) ? new Date(`${dateValue}T00:00:00.000Z`) : new Date();
  if (Number.isNaN(date.getTime())) return null;
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

async function listOrders(prisma, user, pagination = null, filters = {}) {
  const range = dayRange(filters.date);
  const todayTaskStatuses = ["pending", "ready", "assigned", "processing", "blocked", "completed"];
  const historyStatuses = ["completed", "validated", "delivered", "invoiced"];
  const view = filters.view === "history" ? "history" : filters.view === "today" ? "today" : filters.view === "assigned" ? "assigned" : "all";
  const where = {
    ...(user?.workspaceId ? { workspaceId: user.workspaceId } : {}),
    ...(user?.role === "order_operator" ? { operatorId: user.id } : {}),
    ...(view === "history"
      ? { status: { in: historyStatuses }, completedAt: { lt: range.start } }
      : view === "today" ? {
          status: { in: todayTaskStatuses },
          OR: [
            { dueDate: { gte: range.start, lt: range.end } },
            { dueDate: null, issueDate: { gte: range.start, lt: range.end } }
          ]
        } : view === "assigned" ? { status: "assigned" } : {})
  };
  if (filters.status && ["pending", "ready", "assigned", "processing", "blocked", "completed", "validated", "delivered", "invoiced", "cancelled"].includes(filters.status)) where.status = filters.status;
  if (filters.priority && ["low", "normal", "high", "urgent"].includes(filters.priority)) where.priority = filters.priority;
  if (filters.operatorId) where.operatorId = filters.operatorId;
  const search = String(filters.search || "").trim();
  if (search) where.AND = [{ OR: [
    { number: { contains: search, mode: "insensitive" } },
    { customerName: { contains: search, mode: "insensitive" } },
    { customerCompany: { contains: search, mode: "insensitive" } },
    { client: { is: { firstName: { contains: search, mode: "insensitive" } } } },
    { client: { is: { lastName: { contains: search, mode: "insensitive" } } } },
    { client: { is: { company: { contains: search, mode: "insensitive" } } } },
    { lines: { some: { description: { contains: search, mode: "insensitive" } } } }
  ] }];
  const ordersQuery = prisma.order.findMany({ where, orderBy: { createdAt: "desc" }, select: orderListSelect() });
  const countPromise = pagination ? prisma.order.count({ where }) : null;
  const orders = await ordersQuery;
  const statusPriority = ["pending", "ready", "assigned", "processing", "blocked", "completed", "validated", "delivered", "invoiced", "cancelled"];
  orders.sort((left, right) => {
    const priorityDifference = statusPriority.indexOf(left.status) - statusPriority.indexOf(right.status);
    if (priorityDifference) return priorityDifference;
    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
  });
  const visibleOrders = pagination ? orders.slice(pagination.skip, pagination.skip + pagination.take) : orders;
  const items = visibleOrders.map((order) => serializeOrderList(order, { hideAmount: ["order_operator", "order_manager"].includes(user?.role) }));
  if (!pagination) return items;
  return paginateResult(items, await countPromise, pagination);
}

async function getOrder(prisma, id, user) {
  const order = user?.workspaceId
    ? await prisma.order.findFirst({ where: { id, workspaceId: user.workspaceId }, include: orderInclude() })
    : await prisma.order.findUnique({ where: { id }, include: orderInclude() });
  return order ? serializeOrder(order, { hideAmount: ["order_operator", "order_manager"].includes(user?.role) }) : null;
}

async function createOrder(prisma, data, userOrId) {
  const userId = typeof userOrId === "string" ? userOrId : userOrId?.id;
  const workspaceId = typeof userOrId === "string" ? data.workspaceId : userOrId?.workspaceId;
  const hideAmount = ["order_operator", "order_manager"].includes(userOrId?.role);
  const lines = normalizeLines(data.lines);
  if (!data.clientId && !String(data.manualClientName || "").trim()) throw new Error("Un client ou un nom de client ponctuel est obligatoire.");
  if (!lines.length) throw new Error("La commande doit contenir au moins une ligne.");
  if (data.operatorId) {
    const error = new Error("Une commande en attente d’encaissement doit être encaissée avant affectation.");
    error.code = "ORDER_ASSIGNMENT_PAYMENT_REQUIRED";
    throw error;
  }
  if (workspaceId && data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId }, select: { id: true } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }
  if (workspaceId && data.proformaId) {
    const proforma = await prisma.proforma.findFirst({ where: { id: data.proformaId, workspaceId }, select: { id: true } });
    if (!proforma) throw new Error("La pro forma sélectionnée n’appartient pas à ce Bureau.");
  }
  const issueDate = data.issueDate ? new Date(data.issueDate) : new Date();
  const year = issueDate.getUTCFullYear();
  const created = await prisma.$transaction(async (tx) => {
    const clientId = data.clientId || null;
    const customer = clientId ? {} : normalizeCustomerSnapshot(data);
    const counter = await tx.orderCounter.upsert({ where: workspaceId ? { workspaceId_year: { workspaceId, year } } : { year }, update: { currentSequence: { increment: 1 } }, create: { ...(workspaceId ? { workspaceId } : {}), year, currentSequence: 1 } });
    const created = await tx.order.create({
      data: {
        number: `CMD-${year}-${String(counter.currentSequence).padStart(4, "0")}`,
        ...(workspaceId ? { workspaceId } : {}),
        clientId,
        ...customer,
        userId: userId || null,
        proformaId: data.proformaId || null,
        managerId: data.managerId || userId || null,
        operatorId: data.operatorId || null,
        status: data.operatorId ? "assigned" : "pending",
        priority: ["low", "normal", "high", "urgent"].includes(data.priority) ? data.priority : "normal",
        issueDate,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        currency: ORDER_CURRENCIES.has(String(data.currency || "").toUpperCase()) ? String(data.currency).toUpperCase() : "USD",
        total: new Prisma.Decimal(totalOf(lines)),
        notes: data.notes || null,
        blockedReason: null,
        lines: { create: lines }
      },
      include: orderInclude()
    });
    const roleLabels = { admin: "Administrateur", director: "Directeur", receptionist: "Réceptionniste", accountant: "Comptable", cashier: "Caissier", order_manager: "Gestionnaire des commandes", order_operator: "Opérateur de commande" };
    const creatorName = created.creator?.name || created.creator?.email || "Utilisateur";
    const creatorRole = roleLabels[created.creator?.role] || "Utilisateur";
    await tx.orderEvent.create({ data: { orderId: created.id, userId: userId || null, action: "created", toStatus: created.status, note: `Créée par ${creatorRole} - ${creatorName}` } });
    return tx.order.findUnique({ where: { id: created.id }, include: orderInclude() });
  }, TRANSACTION_OPTIONS);
  if (data.operatorId) void sendOrderAssignmentNotification(prisma, created, data.operatorId).catch(() => {});
  void sendNewOrderNotification(prisma, created, userId).catch((error) => console.error("Unable to send new order notification", error));
  return serializeOrder(created, { hideAmount });
}

async function updateOrder(prisma, id, data, user) {
  const existing = user?.workspaceId
    ? await prisma.order.findFirst({ where: { id, workspaceId: user.workspaceId }, include: { lines: true } })
    : await prisma.order.findUnique({ where: { id }, include: { lines: true } });
  if (!existing) return null;
  if (existing.paymentStatus === "paid") {
    const lockedFields = [
      "clientId", "customerName", "customerCompany", "customerEmail", "customerPhone", "customerAddress",
      "proformaId", "lines", "currency", "issueDate", "dueDate", "priority", "notes", "total"
    ];
    const requestedLockedField = lockedFields.find((field) => data[field] !== undefined);
    if (requestedLockedField) {
      const error = new Error("Cette commande est verrouillée après encaissement. Les informations facturées ne peuvent plus être modifiées.");
      error.code = "ORDER_PAID_LOCKED";
      throw error;
    }
  }
  if (user?.workspaceId && data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId: user.workspaceId }, select: { id: true } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }
  if (user?.workspaceId && data.proformaId) {
    const proforma = await prisma.proforma.findFirst({ where: { id: data.proformaId, workspaceId: user.workspaceId }, select: { id: true } });
    if (!proforma) throw new Error("La pro forma sélectionnée n’appartient pas à ce Bureau.");
  }
  if (user?.workspaceId && data.operatorId) {
    const operator = await prisma.user.findFirst({ where: { id: data.operatorId, memberships: { some: { workspaceId: user.workspaceId, status: "active", role: "order_operator" } } }, select: { id: true } });
    if (!operator) throw new Error("L’opérateur sélectionné n’appartient pas à ce Bureau.");
  }
  const requestedStatus = data.status;
  const isOperator = user?.role === "order_operator";
  if (data.operatorId && existing.status === "pending") {
    const error = new Error("Une commande en attente d’encaissement doit être encaissée avant affectation.");
    error.code = "ORDER_ASSIGNMENT_PAYMENT_REQUIRED";
    throw error;
  }
  if (data.operatorId !== undefined && ["completed", "validated", "delivered", "invoiced", "cancelled"].includes(existing.status)) {
    const error = new Error("L’affectation est verrouillée pour une commande terminée ou livrée.");
    error.code = "ORDER_OPERATOR_LOCKED";
    throw error;
  }
  if (data.operatorId !== undefined && !data.operatorId && ["processing", "blocked"].includes(existing.status)) {
    const error = new Error("Une commande en production doit rester affectée à un opérateur.");
    error.code = "ORDER_OPERATOR_REQUIRED";
    throw error;
  }
  if (isOperator && existing.operatorId !== user.id) {
    throw new Error("Cette commande ne vous est pas affectée.");
  }
  if (requestedStatus !== undefined) {
    const allowed = isOperator ? OPERATOR_TRANSITIONS[existing.status] : MANAGER_TRANSITIONS[existing.status];
    if (!allowed?.has(requestedStatus)) {
      throw new Error(`Transition impossible : ${existing.status} → ${requestedStatus}.`);
    }
  }
  if (isOperator && Object.keys(data).some((key) => !["status", "blockedReason"].includes(key))) {
    throw new Error("L’opérateur peut uniquement faire avancer sa commande ou signaler un blocage.");
  }
  const lines = Array.isArray(data.lines) ? normalizeLines(data.lines) : null;
  const resultingStatus = requestedStatus
    || (data.operatorId && ["pending", "ready"].includes(existing.status) ? "assigned" : null)
    || (!data.operatorId && existing.status === "assigned" ? "ready" : existing.status);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id }, data: {
      ...(requestedStatus !== undefined ? { status: requestedStatus } : {}),
      ...(data.managerId !== undefined ? { managerId: data.managerId || null } : {}),
      ...(data.priority !== undefined ? { priority: ["low", "normal", "high", "urgent"].includes(data.priority) ? data.priority : "normal" } : {}),
      ...(data.operatorId !== undefined ? { operatorId: data.operatorId || null } : {}),
      ...(data.operatorId !== undefined ? { status: resultingStatus } : {}),
      ...(data.blockedReason !== undefined ? { blockedReason: data.blockedReason || null } : {}),
      ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
      ...(data.issueDate !== undefined ? { issueDate: new Date(data.issueDate) } : {}),
      ...(data.dueDate !== undefined ? { dueDate: data.dueDate ? new Date(data.dueDate) : null } : {}),
      ...(lines ? { total: new Prisma.Decimal(totalOf(lines)) } : {})
    } });
    if (lines) {
      await tx.orderLine.deleteMany({ where: { orderId: id } });
      await tx.orderLine.createMany({ data: lines.map((line) => ({ ...line, orderId: id })) });
    }
    if (requestedStatus !== undefined || data.operatorId !== undefined || data.blockedReason !== undefined || data.priority !== undefined || data.dueDate !== undefined) {
      const action = requestedStatus ? (requestedStatus === "blocked" ? "blocked" : requestedStatus === "processing" ? "started" : requestedStatus === "completed" ? "completed" : requestedStatus === "validated" ? "validated" : requestedStatus === "delivered" ? "delivered" : requestedStatus === "cancelled" ? "cancelled" : "status_changed") : data.operatorId !== undefined ? (data.operatorId ? "assigned" : "unassigned") : "updated";
      await tx.orderEvent.create({ data: { orderId: id, userId: user?.id || null, action, fromStatus: existing.status, toStatus: resultingStatus, note: data.blockedReason || null } });
    }
    return tx.order.findUnique({ where: { id }, include: orderInclude() });
  }, TRANSACTION_OPTIONS);
  if (data.operatorId && data.operatorId !== existing.operatorId && resultingStatus === "assigned") void sendOrderAssignmentNotification(prisma, updated, data.operatorId).catch((error) => console.error("Unable to send order assignment notification", error));
  return serializeOrder(updated, { hideAmount: ["order_operator", "order_manager"].includes(user?.role) });
}

const ORDER_ACTIONS = {
  release: { from: "ready", to: "assigned", roles: ["admin", "director", "cashier"], action: "released" },
  start: { from: "assigned", to: "processing", roles: ["admin", "director", "cashier", "order_manager", "order_operator"], action: "started" },
  block: { from: "processing", to: "blocked", roles: ["admin", "director", "cashier", "order_manager", "order_operator"], action: "blocked" },
  resume: { from: "blocked", to: "processing", roles: ["admin", "director", "cashier", "order_manager", "order_operator"], action: "resumed" },
  complete: { from: "processing", to: "completed", roles: ["admin", "director", "cashier", "order_manager", "order_operator"], action: "completed" },
  deliver: { from: "completed", to: "delivered", roles: ["admin", "director", "receptionist", "cashier", "order_manager"], action: "delivered" },
  cancel: { from: ["pending", "ready", "assigned", "processing", "blocked"], to: "cancelled", roles: ["admin", "director", "cashier", "order_manager"], action: "cancelled" }
};

async function transitionOrder(prisma, id, actionName, data = {}, user) {
  const action = ORDER_ACTIONS[actionName];
  if (!action) throw new Error("Action de commande inconnue.");
  if (!action.roles.includes(user?.role)) {
    const error = new Error("Vous n’avez pas l’autorisation d’effectuer cette action.");
    error.code = "ORDER_ACTION_FORBIDDEN";
    throw error;
  }
  const existing = user?.workspaceId
    ? await prisma.order.findFirst({ where: { id, workspaceId: user.workspaceId }, include: { lines: true, client: true } })
    : await prisma.order.findUnique({ where: { id }, include: { lines: true, client: true } });
  if (!existing) return null;
  const allowedFrom = Array.isArray(action.from) ? action.from : [action.from];
  if (!allowedFrom.includes(existing.status)) {
    const error = new Error(`Action impossible pour une commande ${existing.status}.`);
    error.code = "ORDER_INVALID_TRANSITION";
    throw error;
  }
  if (["start", "block", "resume", "complete"].includes(actionName) && user?.role === "order_operator" && existing.operatorId !== user.id) {
    const error = new Error("Cette commande ne vous est pas affectée.");
    error.code = "ORDER_ACTION_FORBIDDEN";
    throw error;
  }
  if (actionName === "block" && !String(data.blockedReason || "").trim()) {
    const error = new Error("Un motif est obligatoire pour bloquer une commande.");
    error.code = "ORDER_BLOCK_REASON_REQUIRED";
    throw error;
  }
  if (actionName === "resume" && user?.role !== "order_operator" && !String(data.resumeReason || "").trim()) {
    const error = new Error("Un motif est obligatoire pour reprendre une commande en tant que gestionnaire.");
    error.code = "ORDER_RESUME_REASON_REQUIRED";
    throw error;
  }
  const timestamp = new Date();
  const updateData = { status: action.to };
  if (actionName === "block") updateData.blockedReason = String(data.blockedReason).trim();
  if (actionName === "resume") updateData.blockedReason = null;
  if (actionName === "release") { updateData.releasedAt = timestamp; updateData.releasedById = user?.id || null; }
  if (actionName === "complete") { updateData.completedAt = timestamp; updateData.completedById = user?.id || null; }
  if (actionName === "deliver") { updateData.deliveredAt = timestamp; updateData.deliveredById = user?.id || null; }
  const updated = await prisma.$transaction(async (tx) => {
    await tx.orderEvent.create({ data: { orderId: id, userId: user?.id || null, action: action.action, fromStatus: existing.status, toStatus: action.to, note: data.blockedReason ? String(data.blockedReason).trim() : data.resumeReason ? String(data.resumeReason).trim() : null } });
    return tx.order.update({ where: { id }, data: updateData, include: orderInclude() });
  }, TRANSACTION_OPTIONS);
  if (actionName === "resume" && existing.operatorId && ["admin", "director", "order_manager"].includes(user?.role)) void sendOrderResumeNotification(prisma, updated, existing.operatorId, data.resumeReason).catch(() => {});
  const statusLabels = { started: "en cours", blocked: "bloquée", resumed: "en cours", completed: "terminée", delivered: "livrée", cancelled: "annulée", released: "remise à la production" };
  if (user?.role === "order_operator" && statusLabels[action.action]) void sendOrderManagerStatusNotification(prisma, updated, action.action, statusLabels[action.action], updated.managerId).catch((error) => console.error("Unable to send order manager notification", error));
  if (user?.role !== "order_operator" && updated.operatorId && ["released", "delivered", "cancelled"].includes(action.action)) void sendOrderStatusNotification(prisma, updated, updated.operatorId, action.action, statusLabels[action.action]).catch(() => {});
  return serializeOrder(updated, { hideAmount: ["order_operator", "order_manager"].includes(user?.role) });
}

async function convertOrderToInvoice(prisma, id, userId, workspaceId) {
  const order = await prisma.order.findFirst({ where: { id, ...(workspaceId ? { workspaceId } : {}) }, include: { lines: true, convertedInvoice: true, client: true } });
  if (!order) return null;
  if (order.convertedInvoice) return order.convertedInvoice;
  if (!["validated", "delivered"].includes(order.status)) throw new Error("Seules les commandes validées peuvent être facturées.");

  const settings = await prisma.workspaceSetting.findFirst({ where: { workspaceId: workspaceId || order.workspaceId } });
  const invoiceDate = new Date();
  const invoice = await prisma.$transaction(async (tx) => {
    const counter = await tx.invoiceCounter.upsert({ where: { workspaceId: workspaceId || order.workspaceId }, update: { currentSequence: { increment: 1 } }, create: { workspaceId: workspaceId || order.workspaceId, currentSequence: 1 } });
    const created = await tx.invoice.create({ data: {
      number: buildInvoiceNumber(invoiceDate, counter.currentSequence),
      clientId: order.clientId,
      ...(workspaceId || order.workspaceId ? { workspaceId: workspaceId || order.workspaceId } : {}),
      customerName: order.customerName,
      customerCompany: order.customerCompany,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone,
      customerAddress: order.customerAddress,
      userId: userId || order.userId,
      orderId: order.id,
      status: "sent",
      currency: order.currency,
      issueDate: invoiceDate,
      dueDate: new Date(invoiceDate.getTime() + Number(settings?.paymentTermsDays || 30) * 86400000),
      total: order.total,
      taxRate: new Prisma.Decimal(settings?.vatRate || 20),
      notes: order.notes ? `Commande ${order.number}\n${order.notes}` : `Commande ${order.number}`,
      lines: { create: order.lines.map((line) => ({ description: line.description, quantity: line.quantity, unitPrice: line.unitPrice })) }
    } });
    await tx.order.update({ where: { id: order.id }, data: { status: "invoiced" } });
    await tx.orderEvent.create({ data: { orderId: order.id, userId: userId || null, action: "invoiced", fromStatus: order.status, toStatus: "invoiced", note: `Facture ${created.number} générée.` } });
    return created;
  }, TRANSACTION_OPTIONS);
  return invoice;
}

module.exports = { listOrders, getOrder, createOrder, updateOrder, transitionOrder, convertOrderToInvoice, serializeOrder };
