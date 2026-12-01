const express = require("express");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");
const { listOrders, getOrder, createOrder, updateOrder, transitionOrder } = require("../services/ordersService");
const { payOrder } = require("../services/orderPaymentService");

function createOrdersRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);
  router.get("/", async (req, res, next) => { try { res.json(await listOrders(prisma, { ...req.user, workspaceId: req.workspace.id }, parsePagination(req.query), { view: req.query.view, date: req.query.date, status: req.query.status, priority: req.query.priority, operatorId: req.query.operatorId, search: req.query.search })); } catch (error) { next(error); } });
  router.get("/operators", requireRole("admin", "receptionist", "cashier", "order_manager"), async (req, res, next) => { try { res.json(await prisma.user.findMany({ where: { memberships: { some: { workspaceId: req.workspace.id, status: "active", role: "order_operator" } } }, select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" } })); } catch (error) { next(error); } });
  router.get("/:id", async (req, res, next) => { try { const order = await getOrder(prisma, req.params.id, { ...req.user, workspaceId: req.workspace.id }); if (!order) return res.status(404).json({ message: "Commande introuvable." }); res.json(order); } catch (error) { next(error); } });
  router.post("/:id/pay", requireRole("admin", "director", "cashier"), async (req, res, next) => { try { const result = await payOrder(prisma, req.params.id, req.body || {}, req.user, req.workspace.id); if (!result) return res.status(404).json({ message: "Commande introuvable." }); res.status(201).json(result); } catch (error) { next(error); } });
  for (const action of ["release", "start", "block", "resume", "complete", "deliver", "cancel"]) {
    router.post(`/:id/${action}`, async (req, res, next) => {
      try {
        const result = await transitionOrder(prisma, req.params.id, action, req.body || {}, { ...req.user, workspaceId: req.workspace.id });
        if (!result) return res.status(404).json({ message: "Commande introuvable." });
        res.json(result);
      } catch (error) { next(error); }
    });
  }
  router.post("/", requireRole("admin", "receptionist", "cashier", "order_manager"), async (req, res, next) => { try { res.status(201).json(await createOrder(prisma, req.body || {}, { ...req.user, workspaceId: req.workspace.id })); } catch (error) { next(error); } });
  router.patch("/:id", requireRole("admin", "director", "receptionist", "cashier", "order_manager"), async (req, res, next) => { try { if (req.body?.status !== undefined) return res.status(400).json({ message: "Utilisez l’action dédiée pour changer le statut de la commande." }); const order = await updateOrder(prisma, req.params.id, req.body || {}, { ...req.user, workspaceId: req.workspace.id }); if (!order) return res.status(404).json({ message: "Commande introuvable." }); res.json(order); } catch (error) { if (["ORDER_PAID_LOCKED", "ORDER_OPERATOR_REQUIRED", "ORDER_RESUME_REASON_REQUIRED", "ORDER_OPERATOR_LOCKED", "ORDER_ASSIGNMENT_PAYMENT_REQUIRED"].includes(error.code) || error.message?.includes("Transition impossible") || error.message?.includes("affectée") || error.message?.includes("uniquement") || error.message?.includes("opérateur sélectionné") || error.message?.includes("Affectation est verrouillée") || error.message?.includes("avant affectation")) return res.status(409).json({ message: error.message }); next(error); } });
  return router;
}

module.exports = { createOrdersRouter };
