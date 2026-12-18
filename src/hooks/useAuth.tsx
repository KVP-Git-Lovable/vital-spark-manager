import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Session, User } from "@supabase/supabase-js";
import { resolveStoredSession, runWithTimeout } from "@/lib/authBootstrap";

interface StaffProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  roleName: string | null;
  roleId: string | null;
  initials: string;
}

/**
 * How much data the signed-in user's role may see. 'own' limits appointments,
 * procedures and invoices to the ones they performed or assisted on; patients stay
 * visible to everyone. Enforced in the database by RLS - this is only so the UI can
 * label and explain what is being filtered.
 */
export type DataScope = "all" | "own";

/**
 * Reporting date-range limit for this account. 'day' means reports may only cover a
 * single day at a time. It hangs off the staff row, not the role, because the
 * front-desk account shares the Admin role with a doctor who must keep full
 * reporting. Only the Reports module is affected.
 */
export type ReportPeriodLimit = "none" | "day";

type PermMap = Record<string, { can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean }>;

interface AuthContextType {
  session: Session | null;
  user: User | null;
  patientId: string | null;
  patientName: string | null;
  staffProfile: StaffProfile | null;
  permissions: PermMap;
  isAdmin: boolean;
  /** Signed in, and a staff record exists, but it has been deactivated. */
  staffDeactivated: boolean;
  /**
   * The staff lookup errored or timed out - so we do NOT know who this is.
   *
   * Deliberately separate from `staffProfile === null`, which means the lookup
   * succeeded and found nobody. Conflating the two showed a receptionist an
   * access error when their query had merely stalled.
   */
  profileUnavailable: boolean;
  /** Issued a password by an administrator; must set their own before using the app. */
  mustChangePassword: boolean;
  /** Re-reads the staff row, so a gate can lift without a full reload. */
  refreshStaffProfile: () => Promise<void>;
  dataScope: DataScope;
  /** May approve or reject somebody else's leave or attendance correction. */
  approvesRequests: boolean;
  reportPeriodLimit: ReportPeriodLimit;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  patientId: null,
  patientName: null,
  staffProfile: null,
  permissions: {},
  isAdmin: false,
  staffDeactivated: false,
  profileUnavailable: false,
  mustChangePassword: false,
  refreshStaffProfile: async () => {},
  dataScope: "all",
  approvesRequests: false,
  reportPeriodLimit: "none",
  loading: true,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

function getInitials(first: string, last: string, email?: string | null): string {
  if (first && last) return `${first[0]}${last[0]}`.toUpperCase();
  if (first) return first.slice(0, 2).toUpperCase();
  if (email) return email.slice(0, 2).toUpperCase();
  return "U";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [patientName, setPatientName] = useState<string | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffProfile | null>(null);
  const [permissions, setPermissions] = useState<PermMap>({});
  const [isAdmin, setIsAdmin] = useState(false);
  const [staffDeactivated, setStaffDeactivated] = useState(false);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [dataScope, setDataScope] = useState<DataScope>("all");
  const [reportPeriodLimit, setReportPeriodLimit] = useState<ReportPeriodLimit>("none");
  const [approvesRequests, setApprovesRequests] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadPatientProfile = async (u: User) => {
    const { data, error } = await supabase
      .from("patients")
      .select("id, first_name, last_name")
      .eq("auth_user_id", u.id)
      .maybeSingle();

    if (error) throw error;

    if (data) {
      setPatientId(data.id);
      setPatientName(`${data.first_name} ${data.last_name}`);
      return;
    }

    const email = u.email;
    if (email) {
      const { data: byEmail } = await supabase
        .from("patients")
        .select("id, first_name, last_name")
        .eq("email", email)
        .is("auth_user_id", null)
        .maybeSingle();

      if (byEmail) {
        const { error: updateError } = await supabase
          .from("patients")
          .update({ auth_user_id: u.id })
          .eq("id", byEmail.id);
        if (updateError) throw updateError;
        setPatientId(byEmail.id);
        setPatientName(`${byEmail.first_name} ${byEmail.last_name}`);
        return;
      }
    }

    // Don't auto-create patient for staff users
  };

  const loadStaffProfile = async (u: User) => {
    // Keep this select to columns that have always existed. Anything newer is looked
    // up separately below - a failed select here returns no row, which is
    // indistinguishable from "not a staff user" and would strip the user of every
    // permission they have.
    const { data: staffData, error: staffErr } = await supabase
      .from("staff")
      .select("id, first_name, last_name, email, phone, role_id, is_active, force_password_change, user_roles_config(id, name)")
      .eq("auth_user_id", u.id)
      .maybeSingle();

    // Thrown, not swallowed. It used to fall through to the branch below,
    // where a failed request is indistinguishable from "no such staff row" -
    // so a transient error cleared the profile, emptied the permission map and
    // showed a signed-in receptionist an access error. The caller turns this
    // into "we could not load your profile", which is both true and fixable.
    if (staffErr) throw new Error(staffErr.message);

    if (!staffData) {
      setStaffProfile(null);
      setPermissions({});
      setIsAdmin(false);
      setStaffDeactivated(false);
      setMustChangePassword(false);
      setDataScope("all");
      setReportPeriodLimit("none");
      return;
    }

    // Deactivated has to be its own state, not "no staff row". Filtering the
    // query on is_active would be worse than the bug: an empty permissions map
    // is treated as "allow every module" (see ProtectedRoute), so a deactivated
    // admin would have kept full access by a different route.
    if (staffData.is_active === false) {
      setStaffProfile(null);
      setPermissions({});
      setIsAdmin(false);
      setStaffDeactivated(true);
      setMustChangePassword(false);
      setDataScope("all");
      setReportPeriodLimit("none");
      return;
    }
    setStaffDeactivated(false);
    // Written by User Management when a login is created or a password reset,
    // and until now read by nothing - the flag reached the database and the
    // user was never asked for anything.
    setMustChangePassword(staffData.force_password_change === true);

    const role = staffData.user_roles_config as any;
    const roleName = role?.name || null;
    const profile: StaffProfile = {
      id: staffData.id,
      firstName: staffData.first_name,
      lastName: staffData.last_name,
      email: staffData.email,
      phone: staffData.phone,
      roleName,
      roleId: staffData.role_id,
      initials: getInitials(staffData.first_name, staffData.last_name, staffData.email),
    };
    setStaffProfile(profile);

    // Looked up on its own, and tolerant of failure: data_scope ships with a
    // migration, so until that migration is applied the column simply isn't there.
    // Falling back to "all" mirrors public.has_full_data_scope() - only an explicit
    // 'own' narrows anyone - and keeps sign-in working either way.
    // ── Why these run together ──
    //
    // They used to run one after another, and `loading` waits on all of them:
    // five round trips in series before the clinic's loading screen could
    // clear. Front desk felt it worst - the permission map is the fifth, and
    // only non-admins fetch it - which is why they were the ones who could not
    // get in on a slow morning.
    //
    // They stay four SEPARATE queries, deliberately. Folding a newly-migrated
    // column into the staff select above would turn a missing column into "no
    // row", which is indistinguishable from "not a staff user" and would strip
    // somebody of every permission they have. Nothing about that required them
    // to queue behind each other.
    const isAdminRole = roleName?.toLowerCase() === "admin";
    const [scopeRes, limitRes, approverRes, permsRes] = await Promise.all([
      staffData.role_id
        ? supabase.from("user_roles_config").select("data_scope").eq("id", staffData.role_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase.from("staff").select("report_period_limit").eq("id", staffData.id).maybeSingle(),
      supabase.from("staff").select("approves_requests").eq("id", staffData.id).maybeSingle(),
      // An admin's map is empty by design (see staffAccess.ts), so there is
      // nothing to fetch and nothing to wait for.
      !isAdminRole && staffData.role_id
        ? supabase
            .from("role_module_permissions")
            .select("module_key, can_view, can_create, can_edit, can_delete")
            .eq("role_id", staffData.role_id)
        : Promise.resolve({ data: null, error: null }),
    ]);

    // Tolerant of failure, exactly as before: data_scope ships with a
    // migration, so until that migration is applied the column is not there.
    // Falling back to "all" mirrors public.has_full_data_scope() - only an
    // explicit 'own' narrows anyone - and keeps sign-in working either way.
    let scope: DataScope = "all";
    if (scopeRes.error) {
      console.warn("data_scope unavailable, defaulting to full access", scopeRes.error.message);
    } else if ((scopeRes.data as { data_scope?: string } | null)?.data_scope === "own") {
      scope = "own";
    }
    setDataScope(scope);

    // Same tolerant treatment, same reason: unknown means unrestricted.
    let periodLimit: ReportPeriodLimit = "none";
    if (limitRes.error) {
      console.warn("report_period_limit unavailable, defaulting to unrestricted", limitRes.error.message);
    } else if ((limitRes.data as { report_period_limit?: string } | null)?.report_period_limit === "day") {
      periodLimit = "day";
    }
    setReportPeriodLimit(periodLimit);

    // Defaults FALSE, unlike the two above. They answer "how much may this
    // person see", where unknown has to mean unrestricted or an upgrade locks
    // people out of their own clinic. This answers "may this person decide for
    // somebody else", where unknown must mean no - and the buttons it hides
    // are only a courtesy anyway; may_decide_requests() in the database is
    // what actually refuses.
    let approver = false;
    if (approverRes.error) {
      console.warn("approves_requests unavailable, hiding the approve buttons", approverRes.error.message);
    } else {
      approver = (approverRes.data as { approves_requests?: boolean } | null)?.approves_requests === true;
    }
    setApprovesRequests(approver);

    setIsAdmin(isAdminRole);

    if (isAdminRole) {
      // Admin has full access
      setPermissions({});
      return;
    }

    const perms = permsRes.data as { module_key: string; can_view: boolean; can_create: boolean | null; can_edit: boolean; can_delete: boolean | null }[] | null;
    if (perms) {
      const map: PermMap = {};
      perms.forEach((p) => {
        map[p.module_key] = { can_view: p.can_view, can_create: p.can_create ?? false, can_edit: p.can_edit, can_delete: p.can_delete ?? false };
      });
      setPermissions(map);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const clearAll = () => {
      if (!isMounted) return;
      setPatientId(null);
      setPatientName(null);
      setStaffProfile(null);
      setPermissions({});
      setIsAdmin(false);
    };

    const syncSessionState = async (sess: Session | null) => {
      if (!isMounted) return;

      setSession(sess);
      setUser(sess?.user ?? null);

      if (!sess?.user) {
        clearAll();
        setLoading(false);
        return;
      }

      // ── Why this cannot be a bare await ──
      //
      // `loading` waits on exactly this, and the clinic's loading screen is
      // shown while it is true. These lookups had no timeout, so one stalled
      // request left staff on that screen for ever - and because the token
      // persists, reopening the app simply did it again. That is the morning
      // the front desk could not get in. See runWithTimeout in authBootstrap.
      const loadProfiles = () =>
        Promise.all([
          loadPatientProfile(sess.user!).catch(console.error),
          loadStaffProfile(sess.user!),
        ]);

      let outcome = await runWithTimeout(loadProfiles);
      // One retry, so an ordinary morning blip is invisible rather than a
      // panel somebody has to tap through.
      if (outcome !== "ok" && isMounted) outcome = await runWithTimeout(loadProfiles);

      if (!isMounted) return;
      if (outcome !== "ok") {
        console.error(`Could not load the signed-in profile (${outcome}).`);
        clearAll();
      }
      // Set from the outcome every time, so a successful retry clears a panel
      // the first attempt put up.
      setProfileUnavailable(outcome !== "ok");
      setLoading(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, sess) => {
      window.setTimeout(() => {
        void syncSessionState(sess);
      }, 0);
    });

    // Never bare .then(): loading starts true and App.tsx renders null while
    // it is, so a getSession() that rejects or never settles leaves every
    // protected route showing nothing, for ever. A few staff had exactly that
    // on their home-screen app, every time they opened it - the stored token
    // persists, so the same bad read happened on every launch. A failed check
    // means signed out, which lands on the login screen, and signing in writes
    // a fresh token over the bad one. See lib/authBootstrap.ts.
    void resolveStoredSession(() => supabase.auth.getSession()).then(({ session: s, reason }) => {
      if (reason !== "ok") {
        console.error(`Could not read the stored session (${reason}); treating as signed out.`);
      }
      void syncSessionState(s);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Re-read the staff row on demand, so a gate driven by it can lift without a
  // full page reload - the must-change-password screen uses this once the new
  // password is saved.
  const refreshStaffProfile = async () => {
    if (!user) return;
    // Through the same guard, and setting the flag from the result. This is
    // what the "Try again" button calls: loadStaffProfile now throws on a
    // failed lookup, so a bare await here would reject into nothing and leave
    // the panel up for ever - including when the retry actually worked.
    const outcome = await runWithTimeout(() => loadStaffProfile(user));
    setProfileUnavailable(outcome !== "ok");
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    // Clinic machines are shared, and the per-list preferences below are kept
    // per browser rather than per user. Left behind, one person's remembered
    // view and pinned filters became the next person's - which is how a login
    // that had never chosen "Todays Appointments" landed on it, filtered to a
    // date somebody else had pinned, and read 0 items. Signing out forgets
    // them; nothing stored on the server is touched.
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.endsWith(".activeListView") || key.endsWith(".pinnedFilters")) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Private windows and blocked site data: nothing to forget.
    }
    setSession(null);
    setUser(null);
    setPatientId(null);
    setPatientName(null);
    setStaffProfile(null);
    setPermissions({});
    setIsAdmin(false);
  };

  return (
    <AuthContext.Provider value={{ session, user, patientId, patientName, staffProfile, permissions, isAdmin, staffDeactivated, profileUnavailable, mustChangePassword, refreshStaffProfile, dataScope, approvesRequests, reportPeriodLimit, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
