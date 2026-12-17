const express = require("express");
const { listProformas, getProforma, createProforma, updateProforma, deleteProforma, convertProforma } = require("../services/proformasService");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");

function validate(body = {}) {
  const hasClient = body.clientMode === "manual" ? String(body.manualClientName || "").trim() : body.clientId;
  if (!hasClient || !body.issueDate || !body.validUntil) return "Client, date et date de validité sont obligatoires.";
  if (body.manualClientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.manualClientEmail).trim())) return "L’adresse e-mail du client est invalide.";
  if (!Array.isArray(body.lines) || !body.lines.length) return "Ajoutez au moins une ligne à la pro forma.";
  if (body.lines.some((line) => {
    const quantity = String(line.quantity ?? "").trim();
    const unitPrice = String(line.unitPrice ?? "").trim();
    return !String(line.description || "").trim() || quantity === "" || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0 || unitPrice === "" || !Number.isFinite(Number(unitPrice)) || Number(unitPrice) < 0;
  })) {
    return "Chaque ligne doit contenir une description, une quantité positive et un prix valide.";
  }
  if (body.paymentMethod !== undefined && !["cash", "card", "bank_transfer", "mobile_money", "check", "other"].includes(String(body.paymentMethod))) return "Le mode de paiement est invalide.";
  return null;
}

function createProformasRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);

  router.get("/", requireRole("admin", "director"), async (req, res, next) => {
    try { res.json(await listProformas(prisma, req.workspace.id, parsePagination(req.query))); } catch (error) { next(error); }
  });

  router.get("/:id", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const record = await getProforma(prisma, req.params.id, req.workspace.id);
      if (!record) return res.status(404).json({ message: "Pro forma introuvable." });
      res.json(record);
    } catch (error) { next(error); }
  });

  router.post("/", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const validationError = validate(req.body);
      if (validationError) return res.status(400).json({ message: validationError });
      res.status(201).json(await createProforma(prisma, req.body, req.user?.id, req.workspace.id));
    } catch (error) { next(error); }
  });

  router.patch("/:id", requireRole("admin", "director"), async (req, res, next) => {
    try {
      if (req.body?.clientId || req.body?.clientMode === "manual" || req.body?.lines || req.body?.paymentMethod !== undefined) {
        const current = await prisma.proforma.findFirst({ where: { id: req.params.id, workspaceId: req.workspace.id }, include: { lines: true } });
        if (!current) return res.status(404).json({ message: "Pro forma introuvable." });
        const validationError = validate({
          clientId: req.body.clientId || (req.body.clientMode === "manual" ? undefined : current.clientId),
          clientMode: req.body.clientMode,
          manualClientName: req.body.manualClientName,
          issueDate: req.body.issueDate || current.issueDate,
          validUntil: req.body.validUntil || current.validUntil,
          paymentMethod: req.body.paymentMethod,
          lines: req.body.lines || current.lines
        });
        if (validationError) return res.status(400).json({ message: validationError });
      }
      const result = await updateProforma(prisma, req.params.id, req.body || {}, req.workspace.id);
      if (!result) return res.status(404).json({ message: "Pro forma introuvable." });
      res.json(result);
    } catch (error) { next(error); }
  });

  router.delete("/:id", requireRole("admin", "director"), async (req, res, next) => {
    try {
      res.locals.auditSource = await prisma.proforma.findFirst({ where: { id: req.params.id, workspaceId: req.workspace.id }, include: { lines: true, client: true } });
      await deleteProforma(prisma, req.params.id, req.workspace.id);
      res.status(204).send();
    } catch (error) { next(error); }
  });

  router.post("/:id/convert", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const invoice = await convertProforma(prisma, req.params.id, req.user?.id, req.workspace.id);
      if (!invoice) return res.status(404).json({ message: "Pro forma introuvable." });
      res.json(invoice);
    } catch (error) {
      if (error.message?.includes("acceptées")) return res.status(409).json({ message: error.message });
      next(error);
    }
  });

  return router;
}

module.exports = { createProformasRouter };
