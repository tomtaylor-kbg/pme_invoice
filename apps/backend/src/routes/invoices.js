const express = require("express");
const { validateInvoiceCreate } = require("../validators/invoices");
const { listInvoices, getInvoiceSummary, getInvoice, previewNextInvoiceNumber, createInvoice, updateInvoice, deleteInvoice, cancelInvoice } = require("../services/invoicesService");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");

function createInvoicesRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);

  router.get("/", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      res.json(await listInvoices(prisma, req.workspace.id, parsePagination(req.query), { search: req.query.search, status: req.query.status, paymentStatus: req.query.paymentStatus, clientId: req.query.clientId, currency: req.query.currency, issueFrom: req.query.issueFrom, issueTo: req.query.issueTo }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/summary", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      res.json(await getInvoiceSummary(prisma, req.workspace.id, { currency: req.query.currency, issueFrom: req.query.issueFrom, issueTo: req.query.issueTo }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/next-number", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      res.json({
        number: await previewNextInvoiceNumber(prisma, req.workspace.id, req.query || {})
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:id", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const invoice = await getInvoice(prisma, req.params.id, req.workspace.id);
      if (!invoice) return res.status(404).json({ message: "Facture introuvable." });
      res.json(invoice);
    } catch (error) { next(error); }
  });

  router.post("/", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const validationError = validateInvoiceCreate(req.body);
      if (validationError) {
        return res.status(400).json({ message: validationError });
      }
      res.status(201).json(
        await createInvoice(prisma, {
          ...req.body,
          userId: req.user?.id
        }, req.workspace.id
        )
      );
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id", requireRole("admin", "director", "cashier"), async (req, res, next) => {
    try {
      const { id } = req.params;
      res.json(await updateInvoice(prisma, id, req.body || {}, req.workspace.id));
    } catch (error) {
      if (["INVOICE_SETTLED", "PAYMENT_EXCEEDS_BALANCE", "CASH_SESSION_REQUIRED", "CASH_SESSION_CLOSED"].includes(error.code)) {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  });

  router.post("/:id/cancel", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const { id } = req.params;
      res.locals.auditSource = await prisma.invoice.findFirst({ where: { id, workspaceId: req.workspace.id }, include: { lines: true, client: true } });
      res.json(await cancelInvoice(prisma, id, req.workspace.id));
    } catch (error) {
      if (error.code === "INVOICE_NOT_SETTLED") return res.status(409).json({ message: error.message });
      next(error);
    }
  });

  router.delete("/:id", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const { id } = req.params;
      res.locals.auditSource = await prisma.invoice.findUnique({
        where: { id, workspaceId: req.workspace.id },
        include: { lines: true, client: true }
      });
      await deleteInvoice(prisma, id, req.workspace.id);
      res.status(204).send();
    } catch (error) {
      if (error.code === "INVOICE_SETTLED") return res.status(409).json({ message: error.message });
      next(error);
    }
  });

  return router;
}

module.exports = { createInvoicesRouter };
