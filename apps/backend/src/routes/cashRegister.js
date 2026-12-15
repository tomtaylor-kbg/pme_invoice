const express = require("express");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");
const { getActiveSession, openSession, listSessions, getCarryForward, getDailyReport, getMonthlyReport, getReportHistory, closeSession, addMovement, deleteMovement, resetCashRegisterData } = require("../services/cashRegisterService");
const { createCashCurrencyConversion } = require("../services/cashCurrencyConversionsService");

function createCashRegisterRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace, requireRole("admin", "director", "accountant", "cashier"));
  router.get("/active", async (req, res, next) => { try { res.json(await getActiveSession(prisma, req.user.id, req.workspace.id)); } catch (error) { next(error); } });
  router.get("/sessions", async (req, res, next) => { try { res.json(await listSessions(prisma, req.user.id, req.workspace.id)); } catch (error) { next(error); } });
  router.get("/sessions/carry-forward", async (req, res, next) => { try { res.json(await getCarryForward(prisma, req.user.id, req.workspace.id)); } catch (error) { next(error); } });
  router.get("/reports/daily", async (req, res, next) => { try { res.json(await getDailyReport(prisma, req.user, req.query?.date || new Date(), req.workspace.id)); } catch (error) { next(error); } });
  router.get("/reports/monthly", async (req, res, next) => { try { res.json(await getMonthlyReport(prisma, req.user, req.query?.month || new Date().toISOString().slice(0, 7), req.workspace.id)); } catch (error) { next(error); } });
  router.get("/reports/history", async (req, res, next) => { try { res.json(await getReportHistory(prisma, req.user, parsePagination(req.query), req.workspace.id)); } catch (error) { next(error); } });
  router.post("/reset", requireRole("admin"), async (req, res, next) => {
    try {
      if (req.body?.confirmation !== "SUPPRIMER CAISSE") {
        return res.status(400).json({ message: "Confirmation invalide. Saisissez SUPPRIMER CAISSE." });
      }
      const deleted = await resetCashRegisterData(prisma, req.workspace.id);
      res.json({ message: "Les données de caisse ont été supprimées.", deleted });
    } catch (error) {
      next(error);
    }
  });
  router.post("/sessions", requireRole("admin", "director", "cashier"), async (req, res, next) => { try { res.status(201).json(await openSession(prisma, req.user.id, req.body || {}, req.workspace.id)); } catch (error) { next(error); } });
  router.post("/sessions/:id/close", requireRole("admin", "director", "cashier"), async (req, res, next) => { try { const result = await closeSession(prisma, req.params.id, req.user.id, req.body || {}, req.workspace.id); if (!result) return res.status(404).json({ message: "Session introuvable." }); res.json(result); } catch (error) { next(error); } });
  router.post("/movements", requireRole("admin", "director", "cashier"), async (req, res, next) => { try { res.status(201).json(await addMovement(prisma, req.user.id, req.body || {}, req.workspace.id)); } catch (error) { next(error); } });
  router.post("/conversions", requireRole("admin", "director", "cashier"), async (req, res, next) => { try { res.status(201).json(await createCashCurrencyConversion(prisma, req.body || {}, req.user.id, req.workspace.id)); } catch (error) { next(error); } });
  router.delete("/movements/:id", requireRole("admin"), async (req, res, next) => {
    try {
      res.locals.auditSource = await prisma.cashRegisterMovement.findFirst({ where: { id: req.params.id, workspaceId: req.workspace.id } });
      const result = await deleteMovement(prisma, req.params.id, req.workspace.id);
      if (!result) return res.status(404).json({ message: "Mouvement introuvable." });
      res.status(204).send();
    } catch (error) { next(error); }
  });
  return router;
}

module.exports = { createCashRegisterRouter };
