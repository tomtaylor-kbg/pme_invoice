const { test } = require("node:test");
const assert = require("node:assert/strict");
const { listClients, updateClient } = require("./clientsService");
const { createInvoice, getInvoice } = require("./invoicesService");
const { listOrders, createOrder } = require("./ordersService");
const { listProformas, getProforma, createProforma } = require("./proformasService");
const { createDeliveryNote } = require("./deliveryNotesService");

const bureauA = "bureau-a";
const bureauB = "bureau-b";

test("les clients sont toujours lus dans le Bureau courant", async () => {
  const calls = [];
  const prisma = {
    client: {
      findMany: async (args) => {
        calls.push(args);
        return [];
      },
      findFirst: async (args) => {
        calls.push(args);
        return null;
      }
    }
  };

  await listClients(prisma, bureauA);
  assert.deepEqual(calls[0].where, { workspaceId: bureauA });

  assert.equal(await updateClient(prisma, bureauA, "client-from-b", { firstName: "Intrus" }), null);
  assert.deepEqual(calls[1].where, { id: "client-from-b", workspaceId: bureauA });
});

test("une facture d'un autre Bureau est invisible et un client croisé est refusé", async () => {
  let transactionStarted = false;
  let invoiceLookup;
  const prisma = {
    invoice: {
      findFirst: async (args) => {
        invoiceLookup = args;
        return null;
      }
    },
    client: {
      findFirst: async () => null
    },
    $transaction: async () => {
      transactionStarted = true;
    }
  };

  assert.equal(await getInvoice(prisma, "invoice-from-b", bureauA), null);
  assert.deepEqual(invoiceLookup.where, { id: "invoice-from-b", workspaceId: bureauA });

  await assert.rejects(
    createInvoice(prisma, { clientId: "client-from-b" }, bureauA),
    /n’appartient pas à ce Bureau/
  );
  assert.equal(transactionStarted, false);
});

test("la liste des commandes combine le Bureau et le périmètre opérateur", async () => {
  let where;
  const prisma = {
    order: {
      findMany: async (args) => {
        where = args.where;
        return [];
      }
    }
  };

  await listOrders(prisma, { id: "operator-1", role: "order_operator", workspaceId: bureauA });
  assert.deepEqual(where, { workspaceId: bureauA, operatorId: "operator-1" });
});

test("une commande ne peut pas utiliser un client ou une pro forma d'un autre Bureau", async () => {
  let clientLookup;
  let transactionStarted = false;
  const prisma = {
    client: {
      findFirst: async (args) => {
        clientLookup = args;
        return null;
      }
    },
    $transaction: async () => {
      transactionStarted = true;
    }
  };

  await assert.rejects(
    createOrder(prisma, {
      clientId: "client-from-b",
      proformaId: "proforma-from-b",
      lines: [{ description: "Affiche", quantity: 1, unitPrice: 10 }]
    }, { id: "reception-1", role: "receptionist", workspaceId: bureauA }),
    /n’appartient pas à ce Bureau/
  );
  assert.deepEqual(clientLookup.where, { id: "client-from-b", workspaceId: bureauA });
  assert.equal(transactionStarted, false);
});

test("les pro forma sont filtrées par Bureau et refusent un client croisé", async () => {
  let listWhere;
  let detailWhere;
  const prisma = {
    proforma: {
      findMany: async (args) => {
        listWhere = args.where;
        return [];
      },
      findFirst: async (args) => {
        detailWhere = args.where;
        return null;
      }
    },
    client: {
      findFirst: async () => null
    }
  };

  assert.deepEqual(await listProformas(prisma, bureauA), []);
  assert.deepEqual(listWhere, { workspaceId: bureauA });
  assert.equal(await getProforma(prisma, "proforma-from-b", bureauA), null);
  assert.deepEqual(detailWhere, { id: "proforma-from-b", workspaceId: bureauA });

  await assert.rejects(
    createProforma(prisma, { clientMode: "crm", clientId: "client-from-b", lines: [] }, "user-1", bureauA),
    /n’appartient pas à ce Bureau/
  );
});

test("un bon de livraison ne peut pas référencer une commande d'un autre Bureau", async () => {
  let orderLookup;
  let transactionStarted = false;
  const prisma = {
    order: {
      findFirst: async (args) => {
        orderLookup = args;
        return null;
      }
    },
    $transaction: async () => {
      transactionStarted = true;
    }
  };

  await assert.rejects(
    createDeliveryNote(prisma, {
      customerName: "Client comptoir",
      orderId: "order-from-b",
      lines: [{ description: "Affiche", quantity: 1 }]
    }, "user-1", bureauA),
    /n’appartient pas à ce Bureau/
  );
  assert.deepEqual(orderLookup.where, { id: "order-from-b", workspaceId: bureauA });
  assert.equal(transactionStarted, false);
});
