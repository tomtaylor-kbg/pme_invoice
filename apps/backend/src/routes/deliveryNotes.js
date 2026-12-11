const express = require("express");
const { listDeliveryNotes, previewNextDeliveryNoteNumber, createDeliveryNote, updateDeliveryNote, deleteDeliveryNote, convertDeliveryNote } = require("../services/deliveryNotesService");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");

function validate(body = {}) {
  if ((!body.clientId && !String(body.manualClientName || body.customerName || body.manualClientCompany || body.customerCompany || "").trim()) || !body.issueDate) return "Le client (ou le nom du client ponctuel) et la date de livraison sont obligatoires.";
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.some((line) => !String(line.description || "").trim() || Number(line.quantity) <= 0)) return "Ajoutez au moins une ligne avec une quantité positive.";
  return null;
}

function createDeliveryNotesRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);
  router.get("/", requireRole("admin", "director", "receptionist", "order_manager"), async (req, res, next) => { try { res.json(await listDeliveryNotes(prisma, req.workspace.id, parsePagination(req.query))); } catch (error) { next(error); } });
  router.get("/next-number", requireRole("admin", "director", "receptionist", "order_manager"), async (req, res, next) => { try { res.json({ number: await previewNextDeliveryNoteNumber(prisma, req.workspace.id, req.query || {}) }); } catch (error) { next(error); } });
  router.post("/", requireRole("admin", "director", "receptionist", "cashier", "order_manager"), async (req, res, next) => { try { const error = validate(req.body); if (error) return res.status(400).json({ message: error }); res.status(201).json(await createDeliveryNote(prisma, req.body, req.user?.id, req.workspace.id)); } catch (error) { next(error); } });
  router.patch("/:id", requireRole("admin", "director", "receptionist", "order_manager"), async (req, res, next) => { try { const result = await updateDeliveryNote(prisma, req.params.id, req.body || {}, req.workspace.id); if (!result) return res.status(404).json({ message: "Bon de livraison introuvable." }); res.json(result); } catch (error) { if (error.message?.includes("facturé")) return res.status(409).json({ message: error.message }); next(error); } });
  router.delete("/:id", requireRole("admin"), async (req, res, next) => { try { res.locals.auditSource = await prisma.deliveryNote.findFirst({ where: { id: req.params.id, workspaceId: req.workspace.id }, include: { lines: true, client: true } }); await deleteDeliveryNote(prisma, req.params.id, req.workspace.id); res.status(204).send(); } catch (error) { next(error); } });
  router.post("/:id/convert", requireRole("admin", "director", "order_manager"), async (req, res, next) => { try { const invoice = await convertDeliveryNote(prisma, req.params.id, req.user?.id, req.workspace.id); if (!invoice) return res.status(404).json({ message: "Bon de livraison introuvable." }); res.json(invoice); } catch (error) { next(error); } });
  return router;
}

module.exports = { createDeliveryNotesRouter };
