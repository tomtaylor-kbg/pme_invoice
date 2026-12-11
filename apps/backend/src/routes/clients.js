const express = require("express");
const { validateClientCreate } = require("../validators/clients");
const { listClients, createClient, updateClient, deleteClient } = require("../services/clientsService");
const { requireRole } = require("../middleware/requireRole");
const { parsePagination } = require("../utils/pagination");

function createClientsRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();
  router.use(requireAuth, requireWorkspace);

  router.get("/", requireRole("admin", "director", "receptionist", "cashier", "order_manager"), async (req, res, next) => {
    try {
      res.json(await listClients(prisma, req.workspace.id, parsePagination(req.query), { search: req.query.search, status: req.query.status, clientType: req.query.clientType }));
    } catch (error) {
      next(error);
    }
  });

  router.post("/", requireRole("admin", "receptionist", "order_manager"), async (req, res, next) => {
    try {
      const validationError = validateClientCreate(req.body);
      if (validationError) {
        return res.status(400).json({ message: validationError });
      }
      const { firstName, lastName, company, email, phone, city, status = "active", clientType = "individual" } = req.body || {};
      res.status(201).json(
        await createClient(prisma, req.workspace.id, {
          firstName: String(firstName || "").trim(),
          lastName: String(lastName || "").trim(),
          company,
          email: String(email || "").trim() || null,
          phone: phone || null,
          city: city || null,
          status,
          clientType
        })
      );
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:id", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const { id } = req.params;
      const { firstName, lastName, company, email, phone, city, status, clientType } = req.body || {};
      const currentClient = await prisma.client.findFirst({ where: { id, workspaceId: req.workspace.id } });
      if (currentClient) {
        const validationError = validateClientCreate({ ...currentClient, ...req.body });
        if (validationError) {
          return res.status(400).json({ message: validationError });
        }
      }
      const updated = await updateClient(prisma, req.workspace.id, id, {
          ...(firstName !== undefined ? { firstName: String(firstName).trim() } : {}),
          ...(lastName !== undefined ? { lastName: String(lastName).trim() } : {}),
          ...(company !== undefined ? { company } : {}),
          ...(email !== undefined ? { email: String(email || "").trim() || null } : {}),
          ...(phone !== undefined ? { phone: phone || null } : {}),
          ...(city !== undefined ? { city: city || null } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(clientType !== undefined ? { clientType } : {})
      });
      if (!updated) return res.status(404).json({ message: "Client introuvable." });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:id", requireRole("admin", "director"), async (req, res, next) => {
    try {
      const { id } = req.params;
      const result = await deleteClient(prisma, req.workspace.id, id);
      if (!result) return res.status(404).json({ message: "Client introuvable." });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createClientsRouter };
