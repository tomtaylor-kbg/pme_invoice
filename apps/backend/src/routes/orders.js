const express = require("express");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");
const { listOrders, getOrder, createOrder, updateOrder, convertOrderToInvoice } = require("../services/ordersService");

function createOrdersRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);
  router.get("/", async (req, res, next) => { try { res.json(await listOrders(prisma, { ...req.user, workspaceId: req.workspace.id }, parsePagination(req.query))); } catch (error) { next(error); } });
  router.get("/operators", requireRole("admin", "receptionist", "order_manager"), async (req, res, next) => { try { res.json(await prisma.user.findMany({ where: { memberships: { some: { workspaceId: req.workspace.id, status: "active", role: "order_operator" } } }, select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" } })); } catch (error) { next(error); } });
  router.get("/:id", async (req, res, next) => { try { const order = await getOrder(prisma, req.params.id, { ...req.user, workspaceId: req.workspace.id }); if (!order) return res.status(404).json({ message: "Commande introuvable." }); res.json(order); } catch (error) { next(error); } });
  router.post("/", requireRole("admin", "receptionist", "order_manager"), async (req, res, next) => { try { res.status(201).json(await createOrder(prisma, req.body || {}, { ...req.user, workspaceId: req.workspace.id })); } catch (error) { next(error); } });
  router.patch("/:id", requireRole("admin", "receptionist", "order_manager", "order_operator"), async (req, res, next) => { try { const payload = req.user.role === "order_operator" ? { status: req.body?.status, blockedReason: req.body?.blockedReason } : (req.body || {}); const order = await updateOrder(prisma, req.params.id, payload, { ...req.user, workspaceId: req.workspace.id }); if (!order) return res.status(404).json({ message: "Commande introuvable." }); res.json(order); } catch (error) { if (error.message?.includes("Transition impossible") || error.message?.includes("affectée") || error.message?.includes("uniquement")) return res.status(409).json({ message: error.message }); next(error); } });
  router.post("/:id/convert-to-invoice", requireRole("admin", "receptionist", "order_manager"), async (req, res, next) => { try { const invoice = await convertOrderToInvoice(prisma, req.params.id, req.user.id, req.workspace.id); if (!invoice) return res.status(404).json({ message: "Commande introuvable." }); res.json(invoice); } catch (error) { next(error); } });
  return router;
}

module.exports = { createOrdersRouter };
