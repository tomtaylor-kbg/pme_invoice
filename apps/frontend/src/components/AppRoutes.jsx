import { lazy, Suspense, useState } from "react";
import { Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { LoginPanel } from "./LoginPanel";
import { AppLayout } from "./AppLayout";
import { WorkspaceProvider, useWorkspace } from "./WorkspaceProvider";
import { DataLoadingState } from "./ui";
import { getSessionRecoveryViewModel } from "../utils/sessionRecovery";

const DashboardPage = lazy(() => import("./pages/DashboardPage").then(({ DashboardPage: page }) => ({ default: page })));
const ToolsPage = lazy(() => import("./pages/ToolsPage").then(({ ToolsPage: page }) => ({ default: page })));
const ClientsPage = lazy(() => import("./pages/ClientsPage").then(({ ClientsPage: page }) => ({ default: page })));
const UsersPage = lazy(() => import("./pages/UsersPage").then(({ UsersPage: page }) => ({ default: page })));
const InvoicesPage = lazy(() => import("./pages/InvoicesPage").then(({ InvoicesPage: page }) => ({ default: page })));
const AuditLogPage = lazy(() => import("./pages/AuditLogPage").then(({ AuditLogPage: page }) => ({ default: page })));
const DeliveryNotesPage = lazy(() => import("./pages/DeliveryNotesPage").then(({ DeliveryNotesPage: page }) => ({ default: page })));
const SetupPage = lazy(() => import("./pages/SetupPage").then(({ SetupPage: page }) => ({ default: page })));
const OrdersPage = lazy(() => import("./pages/OrdersPage").then(({ OrdersPage: page }) => ({ default: page })));
const CashRegisterPage = lazy(() => import("./pages/CashRegisterPage").then(({ CashRegisterPage: page }) => ({ default: page })));
const CashReportsPage = lazy(() => import("./pages/CashReportsPage").then(({ CashReportsPage: page }) => ({ default: page })));
const CashDepositsPage = lazy(() => import("./pages/CashDepositsPage").then(({ CashDepositsPage: page }) => ({ default: page })));
const NeedRequestsPage = lazy(() => import("./pages/NeedRequestsPage").then(({ NeedRequestsPage: page }) => ({ default: page })));
const ProformasPage = lazy(() => import("./pages/ProformasPage").then(({ ProformasPage: page }) => ({ default: page })));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage").then(({ NotFoundPage: page }) => ({ default: page })));

function RouteFallback() {
  return <DataLoadingState label="Chargement de la page…" className="full-screen-loading" />;
}

function roleHomePath(role) {
  if (role === "accountant") return "/cash-reports";
  if (["order_manager", "order_operator"].includes(role)) return "/orders";
  return "/dashboard";
}

function LoginRoute() {
  const navigate = useNavigate();
  const { token, authenticate, loading, error, notifySuccess } = useWorkspace();

  if (token) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <LoginPanel
      loading={loading}
      error={error}
      onSubmit={async (username, password) => {
        const success = await authenticate(username, password);
        if (success) {
          notifySuccess("Connexion réussie", "Bienvenue sur le tableau de bord.");
          const workspaceRole = success.workspaces?.find((workspace) => workspace.isDefault)?.role || success.workspaces?.[0]?.role || success.role;
          navigate(roleHomePath(workspaceRole), { replace: true });
        }
      }}
    />
  );
}

function RequireAuth() {
  const { token, user, loading } = useWorkspace();
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  if (!user) {
    if (loading) return <DataLoadingState label="Chargement de votre espace…" className="full-screen-loading" />;
    return <SessionRecoveryState />;
  }
  return <Outlet />;
}

function SessionRecoveryState() {
  const { error, sessionIssue, loading, refresh, logout } = useWorkspace();
  const [loggingOut, setLoggingOut] = useState(false);
  const recovery = getSessionRecoveryViewModel({ sessionIssue, error });
  const busy = loading || loggingOut;

  async function handleLogout() {
    if (busy) return;
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="session-recovery-card" role="alert">
        <h1>{recovery.title}</h1>
        <p>{recovery.message}</p>
        <div className="session-recovery-actions">
          <button
            className="primary-button"
            type="button"
            disabled={busy}
            onClick={() => void refresh()}
          >
            {loading ? "Chargement…" : "Réessayer"}
          </button>
          {recovery.showLogout && (
            <button
              className="secondary-button"
              type="button"
              disabled={busy}
              onClick={() => void handleLogout()}
            >
              {loggingOut ? "Déconnexion…" : "Se déconnecter"}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

function RequireRoles({ allowedRoles, children }) {
  const { user, token, loading } = useWorkspace();
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  if (loading && !user) {
    return null;
  }
  if (!allowedRoles.includes(user?.role) && !(user?.role === "director" && allowedRoles.includes("admin"))) {
    return <Navigate to={user?.role === "cashier" ? "/dashboard" : roleHomePath(user?.role)} replace />;
  }
  return children;
}

function RequireSetupComplete() {
  const { user, workspaceSettings } = useWorkspace();
  if (!workspaceSettings.setupCompleted) return <Navigate to="/setup" replace />;
  return <Outlet />;
}

function HomeRedirect() {
  const { user } = useWorkspace();
  return <Navigate to={user?.role === "cashier" ? "/dashboard" : roleHomePath(user?.role)} replace />;
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/" element={<HomeRedirect />} />
      <Route element={<RequireAuth />}>
        <Route path="/setup" element={<SetupPage />} />
        <Route element={<RequireSetupComplete />}>
          <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<RequireRoles allowedRoles={["admin", "receptionist", "cashier"]}><DashboardPage /></RequireRoles>} />
          <Route path="/tools" element={<RequireRoles allowedRoles={["admin"]}><ToolsPage /></RequireRoles>} />
          <Route path="/clients" element={<RequireRoles allowedRoles={["admin", "receptionist", "order_manager"]}><ClientsPage /></RequireRoles>} />
          <Route path="/logs" element={<RequireRoles allowedRoles={["admin"]}><AuditLogPage /></RequireRoles>} />
          <Route path="/users" element={<RequireRoles allowedRoles={["admin"]}><UsersPage /></RequireRoles>} />
          <Route path="/invoices" element={<RequireRoles allowedRoles={["admin", "director", "cashier"]}><InvoicesPage /></RequireRoles>} />
          <Route path="/proformas" element={<RequireRoles allowedRoles={["admin"]}><ProformasPage /></RequireRoles>} />
          <Route path="/delivery-notes" element={<RequireRoles allowedRoles={["admin", "director", "receptionist", "order_manager"]}><DeliveryNotesPage /></RequireRoles>} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/cash-register" element={<RequireRoles allowedRoles={["admin", "director", "accountant", "cashier"]}><CashRegisterPage /></RequireRoles>} />
          <Route path="/cash-reports" element={<RequireRoles allowedRoles={["admin", "director", "accountant", "cashier"]}><CashReportsPage /></RequireRoles>} />
          <Route path="/cash" element={<RequireRoles allowedRoles={["admin", "director", "cashier"]}><Navigate to="/need-requests" replace /></RequireRoles>} />
          <Route path="/cash-deposits" element={<RequireRoles allowedRoles={["admin", "director", "cashier"]}><CashDepositsPage /></RequireRoles>} />
          <Route path="/need-requests" element={<RequireRoles allowedRoles={["admin", "director", "cashier"]}><NeedRequestsPage /></RequireRoles>} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export function AppShell() {
  return (
    <WorkspaceProvider>
      <AppRoutes />
    </WorkspaceProvider>
  );
}
