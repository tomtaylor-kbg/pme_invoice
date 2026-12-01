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

  // Before multi-Bureau support, the user's global role was the only role
  // stored. A single-Bureau account can therefore still have the membership
  // default (`order_operator`) even though its real role is receptionist,
  // manager or administrator. Keep the membership role authoritative for
  // multi-Bureau accounts, but repair this legacy single-Bureau case so a
  // receptionist is not rejected by otherwise valid routes such as clients.
  const legacySingleWorkspaceRole = memberships.length === 1
    && workspace.role === "order_operator"
    && req.user?.role
    && req.user.role !== "order_operator"
    ? req.user.role
    : workspace.role;
  const effectiveWorkspace = { ...workspace, role: legacySingleWorkspaceRole };

  req.workspace = effectiveWorkspace;
  req.user = { ...req.user, role: effectiveWorkspace.role, globalRole: req.user.role, workspaceId: effectiveWorkspace.id };
  return next();
}

module.exports = { requireWorkspace };
