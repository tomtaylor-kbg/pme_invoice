function requireWorkspace(req, res, next) {
  const memberships = Array.isArray(req.user?.workspaces) ? req.user.workspaces : [];
  if (!memberships.length) {
    return res.status(403).json({ message: "Aucun Bureau actif n’est attribué à cet utilisateur." });
  }

  const requestedId = String(req.get("X-Workspace-Id") || "").trim();
  const workspace = requestedId
    ? memberships.find((item) => item.id === requestedId)
    : memberships.find((item) => item.isDefault) || memberships[0];

  if (!workspace) {
    return res.status(403).json({ message: "Vous n’avez pas accès à ce Bureau." });
  }

  req.workspace = workspace;
  req.user = { ...req.user, role: workspace.role, globalRole: req.user.role, workspaceId: workspace.id };
  return next();
}

module.exports = { requireWorkspace };
