const express = require("express");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");
const { validateNeedRequest } = require("../validators/needRequests");
const { listNeedRequests, createNeedRequest, updateNeedRequest, deleteNeedRequest, submitNeedRequest, validateNeedRequestAndDisburse, rejectNeedRequest } = require("../services/needRequestsService");

function createNeedRequestsRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace, requireRole("admin", "director", "cashier"));
  router.get("/", async (req, res, next) => { try { res.json(await listNeedRequests(prisma, req.workspace.id, parsePagination(req.query), req.user)); } catch (error) { next(error); } });
  router.post("/", requireRole("admin", "cashier"), async (req, res, next) => { try { const validationError = validateNeedRequest(req.body); if (validationError) return res.status(400).json({ message: validationError }); res.status(201).json(await createNeedRequest(prisma, req.body, req.user?.id, req.workspace.id)); } catch (error) { next(error); } });
  router.patch("/:id", requireRole("admin", "cashier"), async (req, res, next) => { try { const current = await prisma.needRequest.findFirst({ where: { id: req.params.id, workspaceId: req.workspace.id }, include: { lines: true } }); if (!current) return res.status(404).json({ message: "État de besoins introuvable." }); const payload = { ...req.body, issueDate: req.body?.issueDate || current.issueDate.toISOString().slice(0, 10), lines: req.body?.lines || current.lines }; const validationError = validateNeedRequest(payload); if (validationError) return res.status(400).json({ message: validationError }); res.json(await updateNeedRequest(prisma, req.params.id, payload, req.workspace.id)); } catch (error) { next(error); } });
  router.delete("/:id", requireRole("admin", "cashier"), async (req, res, next) => { try { res.locals.auditSource = await prisma.needRequest.findFirst({ where: { id: req.params.id, workspaceId: req.workspace.id } }); const deleted = await deleteNeedRequest(prisma, req.params.id, req.workspace.id); if (!deleted) return res.status(404).json({ message: "État de besoins introuvable." }); res.status(204).send(); } catch (error) { next(error); } });
  router.post("/:id/submit", requireRole("admin", "cashier"), async (req, res, next) => { try { const result = await submitNeedRequest(prisma, req.params.id, req.workspace.id, req.user?.id); if (!result) return res.status(404).json({ message: "État de besoins introuvable." }); res.json(result); } catch (error) { next(error); } });
  router.post("/:id/validate", requireRole("director"), async (req, res, next) => { try { const result = await validateNeedRequestAndDisburse(prisma, req.params.id, req.user?.id, req.workspace.id); if (!result) return res.status(404).json({ message: "État de besoins introuvable." }); res.json(result); } catch (error) { next(error); } });
  router.post("/:id/reject", requireRole("director"), async (req, res, next) => { try { const result = await rejectNeedRequest(prisma, req.params.id, req.body?.reason, req.workspace.id); if (!result) return res.status(404).json({ message: "État de besoins introuvable." }); res.json(result); } catch (error) { next(error); } });
  return router;
}

module.exports = { createNeedRequestsRouter };
