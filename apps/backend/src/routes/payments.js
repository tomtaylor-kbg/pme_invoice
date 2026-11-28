const express = require("express");
const { validatePaymentBody } = require("../validators/payments");
const {
  listInvoicePayments,
  createInvoicePayment,
  updateInvoicePayment,
  deleteInvoicePayment
  , getPaymentReceipt
} = require("../services/invoicesService");
const { requireRole } = require("../middleware/requireRole");

function createPaymentsRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);

  router.get("/invoices/:invoiceId/payments", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const payments = await listInvoicePayments(prisma, req.params.invoiceId, req.workspace.id);
      if (!payments) {
        return res.status(404).json({ message: "Facture introuvable." });
      }
      res.json(payments);
    } catch (error) { next(error); }
  });

  router.post("/invoices/:invoiceId/payments", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const validationError = validatePaymentBody(req.body);
      if (validationError) {
        return res.status(400).json({ message: validationError });
      }

      const payment = await createInvoicePayment(prisma, req.params.invoiceId, {
        ...req.body,
        userId: req.user?.id
      }, req.workspace.id);

      if (!payment) {
        return res.status(404).json({ message: "Facture introuvable." });
      }

      res.status(201).json(payment);
    } catch (error) {
      if (error.code === "PAYMENT_EXCEEDS_BALANCE") return res.status(409).json({ message: error.message });
      next(error);
    }
  });

  router.patch("/payments/:id", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const validationError = validatePaymentBody(req.body, { requireAmount: false });
      if (validationError) {
        return res.status(400).json({ message: validationError });
      }

      const payment = await updateInvoicePayment(prisma, req.params.id, { ...(req.body || {}), userId: req.user?.id }, req.workspace.id);
      if (!payment) {
        return res.status(404).json({ message: "Paiement introuvable." });
      }

      res.json(payment);
    } catch (error) {
      if (error.code === "PAYMENT_EXCEEDS_BALANCE") return res.status(409).json({ message: error.message });
      next(error);
    }
  });

  router.delete("/payments/:id", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const deleted = await deleteInvoicePayment(prisma, req.params.id, req.workspace.id);
      if (!deleted) {
        return res.status(404).json({ message: "Paiement introuvable." });
      }
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  router.get("/payments/:id/receipt", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const receipt = await getPaymentReceipt(prisma, req.params.id, req.workspace.id);
      if (!receipt) return res.status(404).json({ message: "Reçu introuvable." });
      res.json(receipt);
    } catch (error) { next(error); }
  });

  return router;
}

module.exports = { createPaymentsRouter };
