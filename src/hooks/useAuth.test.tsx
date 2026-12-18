import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

/**
 * Regression cover for the sign-in path losing every permission when a column the
 * select referenced did not exist yet (data_scope ships with a migration, so there is
 * always a window where the deployed frontend is ahead of the database). PostgREST
 * answers with an error and no row, which the caller cannot tell apart from "this
 * user is not staff" - the user was left with isAdmin false and no permissions, i.e.
 * Access Denied on every module.
 */

const STAFF_ROW = {
  id: "staff-1",
  first_name: "Vindhya",
  last_name: "Pai",
  email: "drvindhyapai@gmail.com",
  phone: null,
  role_id: "role-admin",
  user_roles_config: { id: "role-admin", name: "Admin" },
};

const PERMISSION_ROWS = [
  { module_key: "user_management", can_view: true, can_create: true, can_edit: true, can_delete: true },
];

/** true => user_roles_config selects fail, as they do before the migration lands. */
let dataScopeColumnMissing = true;
/** false => the staff record has been switched off in User Management. */
let staffIsActive = true;
/** true => an administrator issued this password; the user must pick their own. */
let forcePasswordChange = false;
/** true => the staff lookup never answers, as on a stalled morning connection. */
let staffHangs = false;
/** true => the staff lookup comes back with an error rather than a row. */
let staffErrors = false;
/** How many times the staff row was asked for, so a retry is visible. */
let staffReads = 0;
/** The listener useAuth registers, so a test can fire a later auth event. */
let authListener: ((event: string, session: unknown) => void) | null = null;

/** A query that never answers at all - the shape this whole fix is about. */
function makeHang() {
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit", "update"]) {
    builder[m] = () => builder;
  }
  const never = () => new Promise(() => {});
  builder.maybeSingle = never;
  builder.single = never;
  builder.then = never;
  return builder;
}

function makeThenable(result: unknown) {
  // Every builder method returns the same object, so any chain length resolves.
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit", "update"]) {
    builder[m] = () => builder;
  }
  builder.maybeSingle = () => Promise.resolve(result);
  builder.single = () => Promise.resolve(result);
  builder.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      getSession: () => Promise.resolve({ data: { session: { user: { id: "auth-1", email: STAFF_ROW.email } } } }),
      signOut: () => Promise.resolve({ error: null }),
    },
    from: (table: string) => {
      if (table === "staff") {
        staffReads += 1;
        if (staffHangs) return makeHang();
        if (staffErrors) return makeThenable({ data: null, error: { message: "network error" } });
        return makeThenable({ data: { ...STAFF_ROW, is_active: staffIsActive, force_password_change: forcePasswordChange }, error: null });
      }
      if (table === "user_roles_config") {
        return dataScopeColumnMissing
          ? makeThenable({ data: null, error: { message: 'column user_roles_config.data_scope does not exist' } })
          : makeThenable({ data: { data_scope: "own" }, error: null });
      }
      if (table === "role_module_permissions") return makeThenable({ data: PERMISSION_ROWS, error: null });
      return makeThenable({ data: null, error: null });
    },
  },
}));

import { AuthProvider, useAuth } from "./useAuth";

function Probe() {
  const { isAdmin, dataScope, staffProfile, permissions, staffDeactivated, mustChangePassword, loading, profileUnavailable, refreshStaffProfile } = useAuth();
  return (
    <>
    <button data-testid="retry" onClick={() => void refreshStaffProfile()}>Try again</button>
    <output data-testid="out">
      {JSON.stringify({
        loading,
        profileUnavailable,
        isAdmin,
        dataScope,
        staffDeactivated,
        mustChangePassword,
        role: staffProfile?.roleName ?? null,
        canOpenUserManagement: isAdmin || !!permissions.user_management?.can_view,
        // What ProtectedRoute does with an empty permissions map.
        emptyPermissions: Object.keys(permissions).length === 0,
      })}
    </output>
    </>
  );
}

const read = () => JSON.parse(screen.getByTestId("out").textContent || "{}");

// Module-level flags, so they have to be reset for EVERY test and not just the
// ones in the first describe - a stall left switched on leaks into the next
// test and fails it somewhere else entirely.
beforeEach(() => {
  staffIsActive = true;
  forcePasswordChange = false;
  staffHangs = false;
  staffErrors = false;
  staffReads = 0;
  authListener = null;
});

describe("useAuth staff profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    staffIsActive = true;
    forcePasswordChange = false;
    staffHangs = false;
    staffErrors = false;
  });

  it("keeps admin access when the data_scope column does not exist yet", async () => {
    dataScopeColumnMissing = true;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().role).toBe("Admin"));
    const out = read();
    expect(out.isAdmin).toBe(true);
    expect(out.canOpenUserManagement).toBe(true);
    // Unknown scope must fail open, matching public.has_full_data_scope().
    expect(out.dataScope).toBe("all");
  });

  it("applies the role's scope once the column is there", async () => {
    dataScopeColumnMissing = false;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().dataScope).toBe("own"));
    expect(read().isAdmin).toBe(true);
  });

  it("shuts a deactivated staff member out instead of letting them fall through", async () => {
    // The trap: filtering the staff query on is_active would look like "not a
    // staff user", and ProtectedRoute treats an empty permissions map as
    // "allow every module" - so a deactivated admin would have kept full
    // access by a different route. Deactivated has to be its own state.
    dataScopeColumnMissing = false;
    staffIsActive = false;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().staffDeactivated).toBe(true));
    const out = read();
    expect(out.isAdmin).toBe(false);
    expect(out.role).toBe(null);
    expect(out.canOpenUserManagement).toBe(false);
    // Still empty, which is exactly why staffDeactivated is checked first.
    expect(out.emptyPermissions).toBe(true);
  });

  it("leaves an active staff member alone", async () => {
    dataScopeColumnMissing = false;
    staffIsActive = true;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().role).toBe("Admin"));
    expect(read().staffDeactivated).toBe(false);
    expect(read().isAdmin).toBe(true);
  });

  it("asks for a new password when an administrator issued the current one", async () => {
    // force_password_change has been written since April and read by nothing,
    // so an admin-set password stayed in place indefinitely.
    dataScopeColumnMissing = false;
    forcePasswordChange = true;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().mustChangePassword).toBe(true));
    // Still a normal signed-in admin otherwise - the gate is a screen, not a
    // loss of permissions.
    expect(read().isAdmin).toBe(true);
    expect(read().staffDeactivated).toBe(false);
  });

  it("does not ask a user who already chose their own password", async () => {
    dataScopeColumnMissing = false;
    forcePasswordChange = false;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().role).toBe("Admin"));
    expect(read().mustChangePassword).toBe(false);
  });

  it("does not ask a deactivated account to set a password", async () => {
    // Deactivation wins: there is nothing for them to come back to, and the
    // password screen would be a dead end.
    dataScopeColumnMissing = false;
    staffIsActive = false;
    forcePasswordChange = true;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().staffDeactivated).toBe(true));
    expect(read().mustChangePassword).toBe(false);
  });
});

/**
 * The morning the front desk could not get in.
 *
 * `loading` is what the clinic's loading screen waits on, and it waited on
 * these lookups with no timeout on any of them. One stalled request and the
 * screen stayed up for ever - and because the stored token persists, closing
 * and reopening the app simply did it again, which is exactly what was
 * reported: "how much ever they try".
 */
describe("when the staff lookup stalls", () => {
  it("stops waiting instead of leaving the loading screen up for ever", async () => {
    vi.useFakeTimers();
    try {
      staffHangs = true;
      render(<AuthProvider><Probe /></AuthProvider>);

      expect(read().loading).toBe(true);
      // Two attempts: the first try and the one retry.
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.advanceTimersByTimeAsync(10_000);

      await vi.waitFor(() => expect(read().loading).toBe(false));
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the profile is unavailable, so nobody is told they are not staff", async () => {
    vi.useFakeTimers();
    try {
      staffHangs = true;
      render(<AuthProvider><Probe /></AuthProvider>);
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.advanceTimersByTimeAsync(10_000);

      await vi.waitFor(() => expect(read().profileUnavailable).toBe(true));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("when the staff lookup errors", () => {
  it("does not strip the person of their identity and call them a non-staff account", async () => {
    // It used to: an error left staffData null, which takes the same branch as
    // "no such row", so a transient failure showed an access error.
    staffErrors = true;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().loading).toBe(false));
    expect(read().profileUnavailable).toBe(true);
  });

  it("lets Try again actually clear the panel", async () => {
    // Found by mutation testing: loadStaffProfile throws now, so a bare await
    // in refreshStaffProfile rejected into nothing and the panel stayed up
    // even when the retry had succeeded.
    staffErrors = true;
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(read().profileUnavailable).toBe(true));

    staffErrors = false;
    fireEvent.click(screen.getByTestId("retry"));

    await waitFor(() => expect(read().profileUnavailable).toBe(false));
    expect(read().role).toBe("Admin");
  });

  it("puts the panel back up if Try again fails too", async () => {
    staffErrors = true;
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(read().profileUnavailable).toBe(true));

    fireEvent.click(screen.getByTestId("retry"));

    await waitFor(() => expect(read().profileUnavailable).toBe(true));
  });

  it("clears the flag again once the lookup works", async () => {
    staffErrors = false;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().role).toBe("Admin"));
    expect(read().profileUnavailable).toBe(false);
    expect(read().loading).toBe(false);
  });
});

describe("recovering without anyone tapping anything", () => {
  it("tries a second time before giving up", async () => {
    // One automatic retry, so an ordinary morning blip never reaches the
    // clinic as a panel they have to deal with.
    staffErrors = true;
    render(<AuthProvider><Probe /></AuthProvider>);

    await waitFor(() => expect(read().profileUnavailable).toBe(true));
    expect(staffReads).toBeGreaterThanOrEqual(2);
  });

  it("clears the panel when a later auth event succeeds", async () => {
    // A token refresh re-runs the whole sync. If the flag only ever went up,
    // a session that recovered by itself would still show the panel.
    staffErrors = true;
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(read().profileUnavailable).toBe(true));

    staffErrors = false;
    authListener?.("TOKEN_REFRESHED", { user: { id: "auth-1", email: STAFF_ROW.email } });

    await waitFor(() => expect(read().profileUnavailable).toBe(false));
    expect(read().role).toBe("Admin");
  });
});
