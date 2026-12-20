import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_WORKSPACE_MESSAGE,
  classifySessionError,
  getSessionRecoveryViewModel,
  isNoWorkspaceApiError,
  resolveWorkspaceSelection,
  shouldRunSessionPolling,
} from "./sessionRecovery.js";

test("resolveWorkspaceSelection signale noWorkspace et nettoie le stockage quand aucun Bureau actif n'est disponible", () => {
  const result = resolveWorkspaceSelection([], "bureau_supprime");
  assert.deepEqual(result, {
    workspaces: [],
    selectedWorkspace: null,
    shouldClearStoredWorkspace: true,
  });

  const inactiveOnly = resolveWorkspaceSelection([{ id: "b1", status: "inactive" }], "b1");
  assert.deepEqual(inactiveOnly, {
    workspaces: [],
    selectedWorkspace: null,
    shouldClearStoredWorkspace: true,
  });

  const withoutStored = resolveWorkspaceSelection([], "");
  assert.equal(withoutStored.shouldClearStoredWorkspace, false);
});

test("resolveWorkspaceSelection conserve un Bureau stocké valide et bascule sinon vers le défaut", () => {
  const workspaces = [
    { id: "b1", name: "Bureau 1", isDefault: true },
    { id: "b2", name: "Bureau 2", isDefault: false },
  ];

  const valid = resolveWorkspaceSelection(workspaces, "b2");
  assert.equal(valid.selectedWorkspace?.id, "b2");
  assert.equal(valid.shouldClearStoredWorkspace, false);

  const stale = resolveWorkspaceSelection(workspaces, "bureau_inconnu");
  assert.equal(stale.selectedWorkspace?.id, "b1");
  assert.equal(stale.shouldClearStoredWorkspace, false);
});

test("distingue le 403 d'absence de Bureau des autres HTTP 403 et erreurs temporaires", () => {
  const noWorkspaceErr = Object.assign(new Error(NO_WORKSPACE_MESSAGE), { status: 403 });
  assert.equal(isNoWorkspaceApiError(noWorkspaceErr), true);
  assert.equal(classifySessionError(noWorkspaceErr), "no_workspace");

  const otherForbiddenErr = Object.assign(new Error("Vous n’avez pas accès à ce Bureau."), { status: 403 });
  assert.equal(isNoWorkspaceApiError(otherForbiddenErr), false);
  assert.equal(classifySessionError(otherForbiddenErr), "unavailable");

  const serviceErr = Object.assign(new Error("Service indisponible"), { status: 503 });
  assert.equal(classifySessionError(serviceErr), "unavailable");

  const networkErr = new TypeError("Failed to fetch");
  assert.equal(classifySessionError(networkErr), "unavailable");
});

test("getSessionRecoveryViewModel affiche le titre adapté et la déconnexion uniquement en absence de Bureau", () => {
  const noWorkspaceView = getSessionRecoveryViewModel({
    sessionIssue: "no_workspace",
    error: NO_WORKSPACE_MESSAGE,
  });
  assert.deepEqual(noWorkspaceView, {
    kind: "no_workspace",
    title: "Accès au Bureau requis",
    message: NO_WORKSPACE_MESSAGE,
    showLogout: true,
  });

  const temporaryView = getSessionRecoveryViewModel({
    sessionIssue: "unavailable",
    error: "Base de données temporairement indisponible.",
  });
  assert.deepEqual(temporaryView, {
    kind: "unavailable",
    title: "Connexion momentanément indisponible",
    message: "Base de données temporairement indisponible.",
    showLogout: false,
  });
});

test("shouldRunSessionPolling désactive le polling en absence de Bureau ou sans session", () => {
  assert.equal(shouldRunSessionPolling({ token: "cookie-session", sessionIssue: "no_workspace" }), false);
  assert.equal(shouldRunSessionPolling({ token: "", sessionIssue: null }), false);
  assert.equal(shouldRunSessionPolling({ token: "cookie-session", sessionIssue: null }), true);
  assert.equal(shouldRunSessionPolling({ token: "cookie-session", sessionIssue: "unavailable" }), true);
});
