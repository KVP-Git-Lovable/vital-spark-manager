import type { ReactNode } from "react";
import { Navigate, useLocation } from "@/lib/router-compat";
import { useAuth } from "@/hooks/useAuth";
import { AppLoadingScreen } from "@/components/shared/AppLoadingScreen";
import { staffAccess } from "@/lib/staffAccess";
import { loginPathFor } from "@/lib/loginRedirect";
import AccessDenied from "@/pages/AccessDenied";

/** Signed in, but the staff record has been switched off. */
export function DeactivatedNotice() {
  const { signOut } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <h1 className="text-lg font-semibold">This account has been deactivated</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Ask an administrator to reactivate it if you still need access.
        </p>
        <button className="mt-4 text-sm text-primary hover:underline" onClick={() => signOut()}>
          Sign out
        </button>
      </div>
    </div>
  );
}

// Signed in, but not a clinic staff member (for example a patient who created an
// account). The clinic app is for staff only; the database refuses these accounts too.
export function NotStaffNotice() {
  const { signOut } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <h1 className="text-lg font-semibold">This app is for clinic staff only</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Your account does not have access. Patients can use the patient portal instead.
        </p>
        <div className="mt-4 flex items-center justify-center gap-4 text-sm">
          <a className="text-primary hover:underline" href="/portal">Go to patient portal</a>
          <button className="text-primary hover:underline" onClick={() => signOut()}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

/** Admin-only routes (user & profile management). */
export function AdminRoute({ children }: { children: ReactNode }) {
  const { isAdmin, staffDeactivated, staffProfile, loading, session } = useAuth();
  // Where to come back to after signing in. Without this the destination was
  // simply lost, which is merely annoying when a session expires mid-shift and
  // is the whole story when a link is opened in a tab that has no session yet.
  const location = useLocation();
  if (loading) return <AppLoadingScreen />;
  if (!session) return <Navigate to={loginPathFor(location)} replace />;
  if (staffDeactivated) return <DeactivatedNotice />;
  if (!staffProfile) return <NotStaffNotice />;
  return isAdmin ? <>{children}</> : <AccessDenied />;
}

export function ProtectedRoute({ moduleKey, children }: { moduleKey: string; children: ReactNode }) {
  const { isAdmin, permissions, staffDeactivated, staffProfile, loading, session } = useAuth();
  const location = useLocation();
  if (loading) return <AppLoadingScreen />;
  const access = staffAccess({
    hasSession: !!session,
    isStaff: !!staffProfile,
    staffDeactivated,
    isAdmin,
    permissions,
    moduleKey,
  });
  if (access === "sign_in") return <Navigate to={loginPathFor(location)} replace />;
  if (access === "deactivated") return <DeactivatedNotice />;
  if (access === "not_staff") return <NotStaffNotice />;
  if (access === "allowed") return <>{children}</>;
  return <AccessDenied />;
}
