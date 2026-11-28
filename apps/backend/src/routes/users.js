const express = require("express");
const { validateUserCreate } = require("../validators/users");
const { listUsers, createUser, updateUser, deleteUser } = require("../services/usersService");
const { requireRole } = require("../middleware/requireRole");

function createUsersRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  const allowedRoles = new Set(["order_manager", "order_operator", "admin", "director", "receptionist", "accountant", "cashier"]);
  router.use(requireAuth, requireWorkspace, requireRole("admin"));

  async function resolveWorkspaceAssignments(req, body, fallbackRole) {
    const requested = Array.isArray(body?.workspaceAssignments) && body.workspaceAssignments.length
      ? body.workspaceAssignments
      : (Array.isArray(body?.workspaceIds) && body.workspaceIds.length
        ? body.workspaceIds.map((workspaceId) => ({ workspaceId, role: fallbackRole }))
        : [{ workspaceId: req.workspace.id, role: fallbackRole }]);
    const workspaceIds = [...new Set(requested.map((assignment) => String(assignment.workspaceId || "").trim()).filter(Boolean))];
    const workspaces = await prisma.workspace.findMany({ where: { id: { in: workspaceIds }, organizationId: req.workspace.organizationId, status: "active" }, select: { id: true } });
    if (workspaces.length !== workspaceIds.length) return { error: "Un ou plusieurs Bureaux sélectionnés sont invalides." };
    return { assignments: requested.map((assignment) => ({ workspaceId: String(assignment.workspaceId), role: assignment.role, status: assignment.status })) };
  }

  router.get("/", async (req, res, next) => {
    try {
      res.json(await listUsers(prisma, req.workspace.id, req.workspace.organizationId));
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const validationError = validateUserCreate(req.body);
      if (validationError) {
        return res.status(400).json({ message: validationError });
      }
      const { username, name, email, role = "order_operator", status = "active", passwordHash = "" } = req.body || {};
      if (!allowedRoles.has(role)) {
        return res.status(400).json({ message: "role must be order_manager, order_operator, admin, director, receptionist, accountant or cashier" });
      }
      if (!["active", "inactive"].includes(status)) {
        return res.status(400).json({ message: "status must be active or inactive" });
      }
      const assignmentsResult = await resolveWorkspaceAssignments(req, req.body, role);
      if (assignmentsResult.error) return res.status(400).json({ message: assignmentsResult.error });
      res.status(201).json(
        await createUser(prisma, {
          username,
          name,
          email,
          role,
          status,
          passwordHash,
          workspaceAssignments: assignmentsResult.assignments
        })
      );
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const { id } = req.params;
      const { username, name, email, role, status, passwordHash } = req.body || {};
      if (role !== undefined && !allowedRoles.has(role)) {
        return res.status(400).json({ message: "role must be order_manager, order_operator, admin, director, receptionist, accountant or cashier" });
      }
      if (status !== undefined && !["active", "inactive"].includes(status)) {
        return res.status(400).json({ message: "status must be active or inactive" });
      }
      const assignmentsResult = req.body?.workspaceAssignments || req.body?.workspaceIds
        ? await resolveWorkspaceAssignments(req, req.body, role || "order_operator")
        : { assignments: undefined };
      if (assignmentsResult.error) return res.status(400).json({ message: assignmentsResult.error });
      res.json(
        await updateUser(prisma, id, {
          ...(username !== undefined ? { username } : {}),
          ...(name !== undefined ? { name } : {}),
          ...(email !== undefined ? { email } : {}),
          ...(role !== undefined ? { role } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(passwordHash !== undefined ? { passwordHash } : {}),
          ...(assignmentsResult.assignments !== undefined ? { workspaceAssignments: assignmentsResult.assignments } : {})
        })
      );
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const { id } = req.params;
      await deleteUser(prisma, id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createUsersRouter };
