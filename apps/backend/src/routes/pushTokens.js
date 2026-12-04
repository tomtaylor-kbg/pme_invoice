const express = require("express");
const { sendTestPushNotification } = require("../services/pushNotificationsService");

function createPushTokensRouter({ prisma, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  router.post("/", async (req, res, next) => {
    try {
      const token = String(req.body?.token || "").trim();
      if (!/^(Exponent|Expo)PushToken\[.+\]$/.test(token)) return res.status(400).json({ message: "Token de notification invalide." });
      await prisma.pushToken.upsert({
        where: { token },
        update: { userId: req.user.id, platform: req.body?.platform ? String(req.body.platform).slice(0, 30) : null, enabled: true },
        create: { userId: req.user.id, token, platform: req.body?.platform ? String(req.body.platform).slice(0, 30) : null }
      });
      res.status(204).send();
    } catch (error) { next(error); }
  });

  router.post("/test", async (req, res, next) => {
    try {
      const sent = await sendTestPushNotification(prisma, req.user.id);
      if (!sent) return res.status(404).json({ message: "Aucun appareil n’est enregistré pour les notifications." });
      res.json({ sent });
    } catch (error) { next(error); }
  });

  router.delete("/", async (req, res, next) => {
    try {
      const token = String(req.body?.token || "").trim();
      if (token) await prisma.pushToken.deleteMany({ where: { userId: req.user.id, token } });
      res.status(204).send();
    } catch (error) { next(error); }
  });

  return router;
}

module.exports = { createPushTokensRouter };
