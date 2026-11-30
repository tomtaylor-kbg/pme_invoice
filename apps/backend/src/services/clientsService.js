const { serializeClient } = require("../utils/serializers");
const { paginateResult } = require("../utils/pagination");

async function listClients(prisma, workspaceId, pagination = null, filters = {}) {
  const where = { workspaceId };
  if (filters.status && ["active", "inactive"].includes(filters.status)) where.status = filters.status;
  if (filters.clientType && ["individual", "company"].includes(filters.clientType)) where.clientType = filters.clientType;
  const search = String(filters.search || "").trim();
  if (search) where.OR = [
    { firstName: { contains: search, mode: "insensitive" } },
    { lastName: { contains: search, mode: "insensitive" } },
    { company: { contains: search, mode: "insensitive" } },
    { email: { contains: search, mode: "insensitive" } },
    { phone: { contains: search, mode: "insensitive" } },
    { city: { contains: search, mode: "insensitive" } }
  ];
  const query = prisma.client.findMany({
    where,
    orderBy: { createdAt: "desc" },
    ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    select: { id: true, firstName: true, lastName: true, email: true, phone: true, company: true, clientType: true, status: true, city: true, createdAt: true, updatedAt: true, _count: { select: { invoices: true, orders: true } } }
  });

  const countPromise = pagination ? prisma.client.count({ where }) : null;
  const clients = await query;
  const items = clients.map(serializeClient);
  if (!pagination) return items;
  const total = await countPromise;
  return paginateResult(items, total, pagination);
}

async function createClient(prisma, workspaceId, data) {
  const client = await prisma.client.create({ data: { ...data, workspaceId } });
  return serializeClient({ ...client, _count: { invoices: 0, orders: 0 } });
}

async function updateClient(prisma, workspaceId, id, data) {
  const current = await prisma.client.findFirst({ where: { id, workspaceId } });
  if (!current) return null;
  const client = await prisma.client.update({
    where: { id },
    data,
    include: { _count: { select: { invoices: true, orders: true } } }
  });

  return serializeClient(client);
}

async function deleteClient(prisma, workspaceId, id) {
  const client = await prisma.client.findFirst({ where: { id, workspaceId }, include: { _count: { select: { invoices: true, orders: true } } } });
  if (!client) return null;
  if (client._count.invoices || client._count.orders) {
    const archived = await prisma.client.update({ where: { id }, data: { status: "inactive" }, include: { _count: { select: { invoices: true, orders: true } } } });
    return { archived: true, client: serializeClient(archived) };
  }
  await prisma.client.delete({ where: { id } });
  return { archived: false };
}

module.exports = {
  listClients,
  createClient,
  updateClient,
  deleteClient
};
