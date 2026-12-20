const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  sendNewOrderNotification,
  sendOrderAssignmentNotification,
  sendOrderResumeNotification,
  sendOrderStatusNotification,
  sendNeedRequestSubmittedNotification,
  sendCashSessionNotification,
  sendTestPushNotification
} = require("./pushNotificationsService");
const { createPushTokensRouter } = require("../routes/pushTokens");

async function invokeTestPushRoute(prisma) {
  const router = createPushTokensRouter({
    prisma,
    requireAuth: (req, _res, next) => {
      req.user = { id: "user-1" };
      next();
    }
  });
  const routeLayer = router.stack.find((layer) => layer.route?.path === "/test");
  const handler = routeLayer.route.stack[0].handle;
  const response = { statusCode: 200, payload: undefined };
  const res = {
    status(code) {
      response.statusCode = code;
      return res;
    },
    json(payload) {
      response.payload = payload;
      return res;
    }
  };

  await handler({ user: { id: "user-1" } }, res, (error) => {
    throw error;
  });
  return response;
}

test("une adhésion historique order_operator utilise le rôle global pour notifier le gestionnaire", async (t) => {
  const sentUsers = [];
  let userQuery;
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
      findMany: async (args) => {
        userQuery = args;
        return [
        {
          id: "manager-1",
          role: "order_manager",
          memberships: [{ workspaceId: "bureau-a", role: "order_operator" }]
        }
        ];
      }
    },
    pushToken: {
      findMany: async ({ where }) => [{ token: `ExpoPushToken[${where.userId}]` }]
    }
  };

  await sendNewOrderNotification(prisma, { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" }, "cashier-1");

  assert.equal(userQuery.where.status, "active");
  assert.deepEqual(sentUsers, ["ExpoPushToken[manager-1]"]);
});

test("le rôle global n’accorde pas le rôle gestionnaire si l’utilisateur a plusieurs bureaux", async (t) => {
  const sentUsers = [];
  let userQuery;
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
      findMany: async (args) => {
        userQuery = args;
        return [
        {
          id: "manager-1",
          role: "order_manager",
          memberships: [
            { workspaceId: "bureau-a", role: "order_operator" },
            { workspaceId: "bureau-b", role: "order_operator" }
          ]
        }
        ];
      }
    },
    pushToken: {
      findMany: async () => [{ token: "ExpoPushToken[manager-1]" }]
    }
  };

  await sendNewOrderNotification(prisma, { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" });

  assert.equal(userQuery.where.status, "active");
  assert.deepEqual(sentUsers, []);
});

test("transmet workspaceId dans les payloads métier sans perdre les identifiants", async (t) => {
  const payloads = [];
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (_url, options) => {
    payloads.push(...JSON.parse(options.body).map(({ data }) => data));
    return { ok: true, json: async () => ({ data: [{ status: "ok" }] }) };
  };
  const prisma = {
    user: {
      findMany: async () => [{ id: "recipient-1", role: "admin", memberships: [{ workspaceId: "bureau-a", role: "admin" }] }],
    },
    pushToken: { findMany: async ({ where }) => [{ token: `ExpoPushToken[${where.userId}]` }] },
  };
  const order = { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" };

  await sendOrderAssignmentNotification(prisma, order, "recipient-1");
  await sendOrderResumeNotification(prisma, order, "recipient-1");
  await sendOrderStatusNotification(prisma, order, "recipient-1", "completed", "terminée");
  await sendNewOrderNotification(prisma, order);
  await sendNeedRequestSubmittedNotification(prisma, { id: "need-1", number: "EB-2026-00001", workspaceId: "bureau-a" });
  await sendCashSessionNotification(prisma, { id: "session-open", workspaceId: "bureau-a", businessDate: "2026-12-20", currency: "USD" }, "opened");
  await sendCashSessionNotification(prisma, { id: "session-closed", workspaceId: "bureau-a", businessDate: "2026-12-20", closingBalances: { USD: 10 } }, "closed");

  assert.deepEqual(payloads, [
    { type: "order_assigned", orderId: "order-1", workspaceId: "bureau-a" },
    { type: "order_resumed", orderId: "order-1", workspaceId: "bureau-a" },
    { type: "order_completed", orderId: "order-1", workspaceId: "bureau-a" },
    { type: "order_created", orderId: "order-1", workspaceId: "bureau-a" },
    { type: "need_request_submitted", needRequestId: "need-1", workspaceId: "bureau-a" },
    { type: "cash_session_opened", sessionId: "session-open", workspaceId: "bureau-a" },
    { type: "cash_session_closed", sessionId: "session-closed", workspaceId: "bureau-a" },
  ]);
});

test("filtre les tokens directs sur le statut actif du propriétaire", async () => {
  let tokenQuery;
  const prisma = {
    pushToken: {
      findMany: async (args) => {
        tokenQuery = args;
        return [];
      },
    },
  };

  await sendTestPushNotification(prisma, "inactive-user");

  assert.equal(tokenQuery.where.userId, "inactive-user");
  assert.deepEqual(tokenQuery.where.user, { status: "active" });
});

test("filtre les adhésions inactives et les Bureaux inactifs", async () => {
  let userQuery;
  const prisma = {
    user: {
      findMany: async (args) => {
        userQuery = args;
        return [];
      },
    },
    pushToken: { findMany: async () => [] },
  };

  await sendNewOrderNotification(prisma, { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" });

  assert.equal(userQuery.where.status, "active");
  assert.equal(userQuery.where.memberships.some.status, "active");
  assert.deepEqual(userQuery.where.memberships.some.workspace, { status: "active" });
});

test("conserve l’isolation par workspace et l’exclusion de l’auteur", async (t) => {
  const sentUsers = [];
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (_url, options) => {
    sentUsers.push(...JSON.parse(options.body).map(({ to }) => to));
    return { ok: true, json: async () => ({ data: [{ status: "ok" }] }) };
  };
  const prisma = {
    user: {
      findMany: async ({ where }) => {
        assert.equal(where.status, "active");
        assert.equal(where.memberships.some.workspaceId, "bureau-a");
        return [
          { id: "author-1", role: "admin", memberships: [{ workspaceId: "bureau-a", role: "admin" }] },
          { id: "recipient-1", role: "admin", memberships: [{ workspaceId: "bureau-a", role: "admin" }] },
        ];
      },
    },
    pushToken: { findMany: async ({ where }) => [{ token: `ExpoPushToken[${where.userId}]` }] },
  };

  await sendNewOrderNotification(prisma, { id: "order-1", number: "CMD-2026-0001", workspaceId: "bureau-a" }, "author-1");

  assert.deepEqual(sentUsers, ["ExpoPushToken[recipient-1]"]);
});

test("sendTestPushNotification ne désactive pas les tokens sur InvalidCredentials et compte uniquement les tickets ok", async (t) => {
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  const disabledUpdates = [];
  t.after(() => {
    global.fetch = originalFetch;
    console.error = originalConsoleError;
  });
  console.error = () => {};
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      data: [
        { status: "error", details: { error: "InvalidCredentials" }, message: "Invalid FCM credentials" },
        { status: "error", details: { error: "DeviceNotRegistered" }, message: "Not registered" }
      ]
    })
  });

  const prisma = {
    pushToken: {
      findMany: async () => [
        { token: "ExponentPushToken[token-1]" },
        { token: "ExponentPushToken[token-2]" }
      ],
      updateMany: async (args) => {
        disabledUpdates.push(args);
        return { count: 1 };
      }
    }
  };

  const result = await sendTestPushNotification(prisma, "user-1");

  assert.equal(result.totalTokens, 2);
  assert.equal(result.sentCount, 0);
  assert.equal(disabledUpdates.length, 1);
  assert.deepEqual(disabledUpdates[0], {
    where: { token: { in: ["ExponentPushToken[token-2]"] } },
    data: { enabled: false }
  });
});

test("POST /api/push-tokens/test renvoie 502 si aucun ticket Expo n'a réussi malgré un token enregistré", async (t) => {
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  t.after(() => {
    global.fetch = originalFetch;
    console.error = originalConsoleError;
  });
  console.error = () => {};
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://exp.host")) {
      return {
        ok: true,
        json: async () => ({
          data: [{ status: "error", details: { error: "InvalidCredentials" } }]
        })
      };
    }
    return originalFetch(url, options);
  };

  const prisma = {
    pushToken: {
      findMany: async () => [{ token: "ExponentPushToken[token-1]" }],
      updateMany: async () => ({ count: 0 })
    }
  };

  const response = await invokeTestPushRoute(prisma);

  assert.equal(response.statusCode, 502);
  assert.match(response.payload.message, /identifiants push/i);
});

test("POST /api/push-tokens/test renvoie 404 si aucun token n'est enregistré", async (t) => {
  const prisma = {
    pushToken: {
      findMany: async () => []
    }
  };

  const response = await invokeTestPushRoute(prisma);

  assert.equal(response.statusCode, 404);
});
