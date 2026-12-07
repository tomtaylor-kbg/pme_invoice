const { test } = require("node:test");
const assert = require("node:assert/strict");
const { sendNewOrderNotification } = require("./pushNotificationsService");

test("une adhésion historique order_operator utilise le rôle global pour notifier le gestionnaire", async (t) => {
  const sentUsers = [];
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (_url, options) => {
    sentUsers.push(...JSON.parse(options.body).map((message) => message.to));
    return { ok: true, json: async () => ({ data: [{ status: "ok" }] }) };
  };

  const prisma = {
    user: {
      findMany: async () => [
        {
          id: "manager-1",
          role: "order_manager",
          memberships: [{ workspaceId: "bureau-a", role: "order_operator" }]
        }
      ]
    },
    pushToken: {
      findMany: async ({ where }) => [{ token: `ExpoPushToken[${where.userId}]` }]
    }
  };

  await sendNewOrderNotification(prisma, { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" }, "cashier-1");

  assert.deepEqual(sentUsers, ["ExpoPushToken[manager-1]"]);
});

test("le rôle global n’accorde pas le rôle gestionnaire si l’utilisateur a plusieurs bureaux", async (t) => {
  const sentUsers = [];
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (_url, options) => {
    sentUsers.push(...JSON.parse(options.body).map((message) => message.to));
    return { ok: true, json: async () => ({ data: [{ status: "ok" }] }) };
  };

  const prisma = {
    user: {
      findMany: async () => [
        {
          id: "manager-1",
          role: "order_manager",
          memberships: [
            { workspaceId: "bureau-a", role: "order_operator" },
            { workspaceId: "bureau-b", role: "order_operator" }
          ]
        }
      ]
    },
    pushToken: {
      findMany: async () => [{ token: "ExpoPushToken[manager-1]" }]
    }
  };

  await sendNewOrderNotification(prisma, { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" });

  assert.deepEqual(sentUsers, []);
});
