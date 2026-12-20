const express = require("express");
const { sendTestPushNotification } = require("../services/pushNotificationsService");

function formatTestPushFailure(errors = []) {
  if (errors.some((item) => item.code === "InvalidCredentials")) {
    return "Les identifiants push (FCM/APNs) côté serveur Expo sont invalides ou manquants.";
  }
  if (errors.some((item) => item.code === "DeviceNotRegistered")) {
    return "L’appareil enregistré n’est plus reconnu par le service push. Réactivez les notifications sur l’appareil.";
  }
  return "Le service Expo Push n’a pas pu livrer la notification de test.";
}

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
      const result = await sendTestPushNotification(prisma, req.user.id);
      if (!result || result.totalTokens === 0) {
        return res.status(404).json({ message: "Aucun appareil n’est enregistré pour les notifications." });
      }
      if (result.sentCount === 0) {
        return res.status(502).json({ message: formatTestPushFailure(result.errors) });
      }
      res.json({ sent: result.sentCount });
    } catch (error) {
      if (error?.status === 502) {
        return res.status(502).json({ message: error.message });
      }
      next(error);
    }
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
