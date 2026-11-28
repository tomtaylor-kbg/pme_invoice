const { serializeUser } = require("../utils/serializers");
const { normalizePasswordForStorage } = require("../utils/password");

const ALLOWED_ROLES = new Set(["order_manager", "order_operator", "admin", "director", "receptionist", "accountant", "cashier"]);
const ALLOWED_STATUSES = new Set(["active", "inactive"]);

function normalizeRole(role) {
  return ALLOWED_ROLES.has(role) ? role : "order_operator";
}

function normalizeStatus(status) {
  return ALLOWED_STATUSES.has(status) ? status : "active";
}

async function listUsers(prisma, workspaceId, organizationId) {
  const users = await prisma.user.findMany({
    where: {
      memberships: {
        some: { workspaceId, status: "active" }
      }
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      username: true,
      name: true,
      email: true,
      role: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      memberships: {
        where: { workspace: { organizationId } },
        include: { workspace: true },
        orderBy: { createdAt: "asc" }
      }
    }
  });

  return users.map(serializeUser);
}

async function createUser(prisma, data) {
  const { workspaceAssignments, ...userData } = data;
  const user = await prisma.user.create({
    data: {
      ...userData,
      email: String(userData.email || "").trim() || null,
      role: normalizeRole(userData.role),
      status: normalizeStatus(userData.status),
      passwordHash: normalizePasswordForStorage(userData.passwordHash) || "",
      ...(Array.isArray(workspaceAssignments) && workspaceAssignments.length ? {
        memberships: {
          create: workspaceAssignments.map((assignment) => ({
            workspaceId: assignment.workspaceId,
            role: normalizeRole(assignment.role || userData.role),
            status: normalizeStatus(assignment.status)
          }))
        }
      } : {})
    }
  });
  const enriched = await prisma.user.findUnique({ where: { id: user.id }, include: { memberships: { include: { workspace: true } } } });
  return serializeUser(enriched || user);
}

async function updateUser(prisma, id, data) {
  const { workspaceAssignments, ...userData } = data;
  const user = await prisma.user.update({
    where: { id },
    data: {
      ...userData,
      ...(userData.email !== undefined ? { email: String(userData.email || "").trim() || null } : {}),
      ...(userData.role !== undefined ? { role: normalizeRole(userData.role) } : {}),
      ...(userData.status !== undefined ? { status: normalizeStatus(userData.status) } : {}),
      ...(userData.passwordHash !== undefined && userData.passwordHash !== "" ? { passwordHash: normalizePasswordForStorage(userData.passwordHash) } : {})
    }
  });

  if (Array.isArray(workspaceAssignments)) {
    await prisma.workspaceMembership.deleteMany({ where: { userId: id } });
    if (workspaceAssignments.length) {
      await prisma.workspaceMembership.createMany({
        data: workspaceAssignments.map((assignment) => ({
          userId: id,
          workspaceId: assignment.workspaceId,
          role: normalizeRole(assignment.role || user.role),
          status: normalizeStatus(assignment.status)
        }))
      });
    }
  }
  const enriched = await prisma.user.findUnique({ where: { id }, include: { memberships: { include: { workspace: true } } } });
  return serializeUser(enriched || user);
}

async function deleteUser(prisma, id) {
  await prisma.user.delete({ where: { id } });
}

module.exports = {
  listUsers,
  createUser,
  updateUser,
  deleteUser
};
