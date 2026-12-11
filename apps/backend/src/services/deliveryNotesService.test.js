const test = require("node:test");
const assert = require("node:assert/strict");
const { createDeliveryNote, previewNextDeliveryNoteNumber } = require("./deliveryNotesService");

test("un BL attribue un numero annuel automatiquement et conserve le nom d'un client ponctuel", async () => {
  const existingNotes = [
    { number: "BL-2026-0007" },
    { number: "BL-2025-0012" },
    { number: "BL-2026-custom" }
  ];
  let createdData;
  const findExistingNotes = async ({ where }) => existingNotes.filter(({ number }) =>
    number.startsWith(where.number.startsWith)
  );
  const prisma = {
    deliveryNoteCounter: { findUnique: async () => null },
    deliveryNote: {
      findMany: findExistingNotes,
      findUnique: async () => ({
        ...createdData,
        id: "delivery-note-1",
        client: null,
        creator: null,
        invoice: null,
        invoiceLinks: [],
        lines: createdData.lines.create,
        createdAt: new Date("2026-04-20T00:00:00.000Z"),
        updatedAt: new Date("2026-04-20T00:00:00.000Z")
      })
    },
    $transaction: async (callback) => callback({
      deliveryNoteCounter: {
        findUnique: async () => null,
        upsert: async ({ create }) => create
      },
      deliveryNote: {
        findMany: findExistingNotes,
        create: async ({ data }) => {
          createdData = data;
          return { id: "delivery-note-1" };
        }
      }
    })
  };

  assert.equal(await previewNextDeliveryNoteNumber(prisma, "workspace-1", { issueDate: "2026-04-20" }), "BL-2026-0008");
  const note = await createDeliveryNote(prisma, {
    manualClientName: "Client potentiel",
    issueDate: "2026-04-20",
    lines: [{ description: "Impression", quantity: 2 }]
  }, "user-1", "workspace-1");

  assert.equal(createdData.number, "BL-2026-0008");
  assert.equal(createdData.customerName, "Client potentiel");
  assert.equal(createdData.clientId, undefined);
  assert.equal(note.number, "BL-2026-0008");
  assert.equal(note.client.displayName, "Client potentiel");
});
