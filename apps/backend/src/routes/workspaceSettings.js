const express = require("express");
const {
  getWorkspaceSettings,
  updateWorkspaceSettings
} = require("../services/workspaceSettingsService");

function canManageWorkspaceSettings(user) {
  return ["admin", "director"].includes(user?.role);
}

function createWorkspaceSettingsRouter({ prisma, requireAuth, requireWorkspace }) {
  const router = express.Router();

  router.get("/", requireAuth, requireWorkspace, async (req, res, next) => {
    try {
      const payload = await getWorkspaceSettings(prisma, req.workspace.id);
      res.json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch("/", requireAuth, requireWorkspace, async (req, res, next) => {
    try {
      if (!canManageWorkspaceSettings(req.user)) {
        return res.status(403).json({ message: "Accès réservé à l’administrateur." });
      }

      const logoDataUrl = String(req.body?.logoDataUrl || "");
      if (logoDataUrl && (logoDataUrl.length > 550000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(logoDataUrl))) {
        return res.status(400).json({ message: "Logo must be a PNG, JPEG or WebP image smaller than 400 KB" });
      }

      res.json({
        settings: await updateWorkspaceSettings(prisma, req.workspace.id, req.body || {})
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createWorkspaceSettingsRouter };
