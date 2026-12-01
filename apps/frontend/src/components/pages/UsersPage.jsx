import { useState } from "react";
import { useWorkspace } from "../WorkspaceProvider";
import { OverlayActionButton, OverlayDialog, OverlaySaveIcon, SectionHeader } from "../ui";

const roleLabels = { admin: "Administrateur", director: "Directeur", receptionist: "Réceptionniste", accountant: "Comptable", cashier: "Caissier", order_manager: "Gestionnaire des commandes", order_operator: "Opérateur de commande" };
const statusLabels = { active: "Actif", inactive: "Inactif" };
const bureauTypeLabels = { headquarters: "Siège", branch: "Agence", point_of_sale: "Point de vente" };

export function UsersPage() {
  const { data, forms, setForms, editor, beginCreateUser, beginEditUser, saveUser, removeUser, loading, closeEditor, workspaces, createWorkspace, updateWorkspace, deleteWorkspace, refresh: refreshWorkspace } = useWorkspace();
  const [activeTab, setActiveTab] = useState("users");
  const [bureauOpen, setBureauOpen] = useState(false);
  const [editingBureauId, setEditingBureauId] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [bureauForm, setBureauForm] = useState({ name: "", code: "", type: "branch" });

  const isEditing = editor.kind === "user" && Boolean(editor.id);

  function openCreateBureau() {
    setEditingBureauId(null);
    setBureauForm({ name: "", code: "", type: "branch" });
    setBureauOpen(true);
  }

  function openEditBureau(workspace) {
    setEditingBureauId(workspace.id);
    setBureauForm({ name: workspace.name || "", code: workspace.code || "", type: workspace.type || "branch" });
    setBureauOpen(true);
  }

  async function saveBureau(event) {
    event.preventDefault();
    try {
      if (editingBureauId) await updateWorkspace(editingBureauId, bureauForm);
      else await createWorkspace(bureauForm);
      setBureauOpen(false);
    } catch {
      // Le contexte affiche déjà l’erreur.
    }
  }

  return (
    <div className="page-shell users-page">
      <header className="hero list-page-header">
        <div>
          <span className="eyebrow">Administration</span>
          <h1>Utilisateurs</h1>
          <p>Gérez les accès et les rôles de l’espace de travail.</p>
        </div>
        <div className="hero-actions">
          <button className="secondary-button" type="button" onClick={() => refreshWorkspace()} disabled={loading}>{loading ? "Actualisation…" : "Actualiser"}</button>
          {activeTab === "users" ? <button className="primary-button" type="button" onClick={beginCreateUser}>Nouvel utilisateur</button> : <button className="primary-button" type="button" onClick={openCreateBureau}>Nouveau Bureau</button>}
        </div>
      </header>

      <div className="page-scroll">
        <nav className="settings-tabs users-tabs" aria-label="Sections de l’administration">
          <button type="button" className={activeTab === "users" ? "active" : ""} onClick={() => setActiveTab("users")}>Utilisateurs</button>
          <button type="button" className={activeTab === "workspaces" ? "active" : ""} onClick={() => setActiveTab("workspaces")}>Bureaux</button>
        </nav>
        {activeTab === "users" ? <section className="panel users-panel">
          <SectionHeader title="Utilisateurs de l’espace" />
          <div className="users-grid">
            {data.users.length ? data.users.map((item) => (
              <article className="user-card" key={item.id}>
                <div className="user-card-head">
                  <span className="user-avatar" aria-hidden="true">{String(item.name || item.email || "U").trim().slice(0, 1).toUpperCase()}</span>
                  <div className="user-card-copy">
                    <strong>{item.name || "Utilisateur"}</strong>
                    <span>Identifiant : {item.username}</span>
                    <span>{item.email}</span>
                  </div>
                </div>
                <span className={`user-role role-${item.role}`}>{roleLabels[item.role] || roleLabels.order_operator}</span>
                <span className={`user-status user-status-${item.status === "inactive" ? "inactive" : "active"}`}>{statusLabels[item.status] || statusLabels.active}</span>
                <div className="user-card-actions">
                  <button type="button" className="text-button" onClick={() => beginEditUser(item)}>Modifier</button>
                  <button type="button" className="text-button danger" onClick={() => removeUser(item.id)} disabled={loading}>Supprimer</button>
                </div>
              </article>
            )) : <div className="empty-state">Aucun utilisateur enregistré.</div>}
          </div>
        </section> : <section className="panel users-panel">
          <SectionHeader title="Bureaux de l’espace" />
          <div className="workspace-management-list">
            {workspaces.length ? workspaces.map((workspace) => <article className="workspace-management-card" key={workspace.id}>
              <div>
                <span className="workspace-management-type">{bureauTypeLabels[workspace.type] || "Bureau"}</span>
                <h3>{workspace.name}</h3>
                <p>Code : <strong>{workspace.code}</strong>{workspace.isDefault ? " · Bureau principal" : ""}</p>
              </div>
              <div className="user-card-actions">
                <button type="button" className="text-button" onClick={() => openEditBureau(workspace)}>Modifier</button>
                <button type="button" className="text-button danger" onClick={() => { if (window.confirm(`Supprimer le Bureau « ${workspace.name} » ?`)) deleteWorkspace(workspace.id); }} disabled={loading || workspace.isDefault}>Supprimer</button>
              </div>
            </article>) : <div className="empty-state">Aucun Bureau enregistré.</div>}
          </div>
        </section>}
      </div>

      <OverlayDialog
        open={bureauOpen}
        title={editingBureauId ? "Modifier le Bureau" : "Créer un Bureau"}
        onClose={() => setBureauOpen(false)}
        topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="workspace-form" disabled={loading}>{editingBureauId ? "Enregistrer" : "Créer le Bureau"}</OverlayActionButton>}
      >
        <form id="workspace-form" className="stack-form" onSubmit={saveBureau}>
          <p className="overlay-hint">Un Bureau est un siège, une agence ou un point de vente. Il aura ses propres opérations, paramètres et compteurs.</p>
          <label>
            Nom du Bureau
            <input required value={bureauForm.name} onChange={(event) => setBureauForm((current) => ({ ...current, name: event.target.value }))} placeholder="Point de vente Centre" />
          </label>
          <label>
            Code
            <input required pattern="[A-Za-z0-9_\-]{2,30}" value={bureauForm.code} onChange={(event) => setBureauForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))} placeholder="CENTRE" />
            <span className="field-hint">2 à 30 caractères : lettres, chiffres, tiret ou underscore.</span>
          </label>
          <label>
            Type de Bureau
            <select value={bureauForm.type} onChange={(event) => setBureauForm((current) => ({ ...current, type: event.target.value }))}>
              <option value="headquarters">Siège</option>
              <option value="branch">Agence</option>
              <option value="point_of_sale">Point de vente</option>
            </select>
          </label>
        </form>
      </OverlayDialog>

      <OverlayDialog
        open={editor.kind === "user"}
        title={isEditing ? "Modifier utilisateur" : "Créer utilisateur"}
        onClose={closeEditor}
        topbarActions={null}
        >
        <form id="user-form" className="stack-form user-form-grid" onSubmit={(event) => { event.preventDefault(); saveUser(); }}>
          <label className="user-form-field">
            Nom d’utilisateur (identifiant de connexion)
            <input
              name="account-identifier"
              autoComplete="off"
              data-1p-ignore="true"
              data-lpignore="true"
              data-bwignore="true"
              value={forms.user.username}
              onChange={(event) => setForms((current) => ({
                ...current,
                user: { ...current.user, username: event.target.value }
              }))}
            />
          </label>
          <label className="user-form-field">
            Nom et prénom
            <input
              name="new-user-name"
              autoComplete="off"
              value={forms.user.name}
              onChange={(event) => setForms((current) => ({
                ...current,
                user: { ...current.user, name: event.target.value }
              }))}
            />
          </label>
          <label className="user-form-field">
            Email (facultatif)
            <input
              name="new-user-email"
              type="email"
              autoComplete="off"
              value={forms.user.email}
              onChange={(event) => setForms((current) => ({
                ...current,
                user: { ...current.user, email: event.target.value }
              }))}
            />
          </label>
          <label className="user-form-field">
            Rôle
            <select
              value={forms.user.role}
              onChange={(event) => setForms((current) => ({
                ...current,
                user: { ...current.user, role: event.target.value }
              }))}
            >
              <option value="order_manager">Gestionnaire des commandes</option>
              <option value="order_operator">Opérateur de commande</option>
              <option value="admin">Administrateur</option>
              <option value="director">Directeur</option>
              <option value="receptionist">Réceptionniste</option>
              <option value="accountant">Comptable</option>
              <option value="cashier">Caissier</option>
            </select>
          </label>
          <label className="user-form-field user-form-span-2">
            Bureaux attribués
            <div className="workspace-assignment-list">
              {workspaces.map((workspace) => <label className="workspace-assignment" key={workspace.id}>
                <input
                  type="checkbox"
                  checked={forms.user.workspaceIds.includes(workspace.id)}
                  onChange={(event) => setForms((current) => ({
                    ...current,
                    user: {
                      ...current.user,
                      workspaceIds: event.target.checked
                        ? [...new Set([...current.user.workspaceIds, workspace.id])]
                        : current.user.workspaceIds.filter((id) => id !== workspace.id)
                    }
                  }))}
                />
                <span>{workspace.name} <small>{workspace.code}</small></span>
              </label>)}
            </div>
          </label>
          <label className="user-form-field">
            Statut
            <select
              value={forms.user.status}
              onChange={(event) => setForms((current) => ({
                ...current,
                user: { ...current.user, status: event.target.value }
              }))}
            >
              <option value="active">Actif</option>
              <option value="inactive">Inactif</option>
            </select>
          </label>
          <label className="user-form-field">
            Mot de passe
            <div className="user-password-field">
              <input
                name="new-user-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={forms.user.passwordHash}
                onChange={(event) => setForms((current) => ({
                  ...current,
                  user: { ...current.user, passwordHash: event.target.value }
                }))}
              />
              <button type="button" className="user-password-toggle" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={showPassword}>{showPassword ? "Masquer" : "Afficher"}</button>
            </div>
          </label>
          <div className="user-form-actions user-form-span-2"><button type="button" className="secondary-button" onClick={closeEditor}>Annuler</button><button type="submit" className="primary-button" disabled={loading}><OverlaySaveIcon />{loading ? "Enregistrement…" : isEditing ? "Enregistrer" : "Créer utilisateur"}</button></div>
        </form>
      </OverlayDialog>
    </div>
  );
}
