const express = require("express");

function serializeWorkspaceMembership(membership) {
  return {
    id: membership.workspace.id,
    organizationId: membership.workspace.organizationId,
    name: membership.workspace.name,
    code: membership.workspace.code,
    type: membership.workspace.type,
    status: membership.workspace.status,
    isDefault: membership.workspace.isDefault,
    role: membership.role,
    membershipId: membership.id
  };
}

function normalizeWorkspacePayload(body = {}) {
  const name = String(body.name || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  const type = String(body.type || "point_of_sale").trim();
  if (!name || !code) {
    const error = new Error("Le nom et le code du Bureau sont obligatoires.");
    error.status = 400;
    throw error;
  }
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) {
    const error = new Error("Le code du Bureau doit contenir 2 à 30 caractères alphanumériques.");
    error.status = 400;
    throw error;
  }
  return { name, code, type };
}

function createWorkspacesRouter({ prisma, requireAuth, requireWorkspace, requireAdmin }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);

  router.get("/", async (req, res, next) => {
    try {
      const memberships = await prisma.workspaceMembership.findMany({
        where: {
          userId: req.user.id,
          status: "active",
          workspace: { status: "active" }
        },
        include: { workspace: true },
        orderBy: [{ workspace: { isDefault: "desc" } }, { workspace: { name: "asc" } }]
      });
      res.json(memberships.map(serializeWorkspaceMembership));
    } catch (error) {
      next(error);
    }
  });

  router.post("/", requireAdmin, async (req, res, next) => {
    try {
      const data = normalizeWorkspacePayload(req.body);
      const sourceSettings = await prisma.workspaceSetting.findFirst({ where: { workspaceId: req.workspace.id } });
      const workspace = await prisma.$transaction(async (tx) => {
        const createdWorkspace = await tx.workspace.create({
          data: {
            organizationId: req.workspace.organizationId,
            ...data,
            memberships: { create: { userId: req.user.id, role: req.workspace.role === "director" ? "director" : "admin" } }
          }
        });
        await tx.workspaceSetting.create({
          data: {
            id: `${createdWorkspace.id}_settings`,
            workspaceId: createdWorkspace.id,
            setupCompleted: sourceSettings?.setupCompleted ?? true,
            companyName: sourceSettings?.companyName,
            companyAcronym: sourceSettings?.companyAcronym,
            logoDataUrl: sourceSettings?.logoDataUrl,
            businessSector: sourceSettings?.businessSector,
            vatRate: sourceSettings?.vatRate,
            defaultCurrency: sourceSettings?.defaultCurrency,
            exchangeRateCdfPerUsd: sourceSettings?.exchangeRateCdfPerUsd,
            phone: sourceSettings?.phone,
            phone2: sourceSettings?.phone2,
            email: sourceSettings?.email,
            website: sourceSettings?.website,
            rccm: sourceSettings?.rccm,
            bankNumber1: sourceSettings?.bankNumber1,
            bankNumber2: sourceSettings?.bankNumber2,
            idNat: sourceSettings?.idNat,
            taxNumber: sourceSettings?.taxNumber,
            invoicePrefix: sourceSettings?.invoicePrefix,
            paymentTermsDays: sourceSettings?.paymentTermsDays
          }
        });
        return createdWorkspace;
      });
      res.status(201).json({ ...workspace, role: req.workspace.role === "director" ? "director" : "admin" });
    } catch (error) {
      if (error?.code === "P2002") {
        error.status = 409;
        error.message = "Ce code de Bureau existe déjà dans l’organisation.";
      }
      next(error);
    }
  });

  router.patch("/:id", requireAdmin, async (req, res, next) => {
    try {
      const current = await prisma.workspace.findFirst({ where: { id: req.params.id, organizationId: req.workspace.organizationId, status: "active" } });
      if (!current) return res.status(404).json({ message: "Bureau introuvable." });
      const data = normalizeWorkspacePayload(req.body);
      const workspace = await prisma.workspace.update({ where: { id: current.id }, data });
      res.json({ ...workspace, role: req.workspace.role === "director" ? "director" : "admin" });
    } catch (error) {
      if (error?.code === "P2002") {
        error.status = 409;
        error.message = "Ce code de Bureau existe déjà dans l’organisation.";
      }
      next(error);
    }
  });

  router.delete("/:id", requireAdmin, async (req, res, next) => {
    try {
      const current = await prisma.workspace.findFirst({ where: { id: req.params.id, organizationId: req.workspace.organizationId, status: "active" } });
      if (!current) return res.status(404).json({ message: "Bureau introuvable." });
      if (current.isDefault) return res.status(400).json({ message: "Le Bureau principal ne peut pas être supprimé." });
      await prisma.workspace.update({ where: { id: current.id }, data: { status: "inactive" } });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createWorkspacesRouter };
