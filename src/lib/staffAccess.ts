// Who may open a page of the clinic app. The database enforces the same rule
// (signed_in_must_be_staff), so this only decides what screen to show.
export type StaffAccess = "sign_in" | "deactivated" | "profile_unavailable" | "not_staff" | "allowed" | "denied";

export function staffAccess(input: {
  hasSession: boolean;
  isStaff: boolean;
  staffDeactivated: boolean;
  /** The staff lookup errored or timed out, so who this is remains unknown. */
  profileUnavailable?: boolean;
  isAdmin: boolean;
  permissions: Record<string, { can_view?: boolean } | undefined>;
  moduleKey: string;
}): StaffAccess {
  if (!input.hasSession) return "sign_in";
  if (input.staffDeactivated) return "deactivated";
  // Checked BEFORE isStaff, and this order is the whole point. A lookup that
  // failed leaves isStaff false, which is the same shape as a genuine patient
  // account - so without this a receptionist whose query stalled was told she
  // was not staff. "We could not load your profile" is the honest answer, and
  // unlike an access error it is one a retry can put right.
  if (input.profileUnavailable) return "profile_unavailable";
  // A signed-in account with no staff record (e.g. a patient) never gets in.
  if (!input.isStaff) return "not_staff";
  return canViewModule(input) ? "allowed" : "denied";
}

/**
 * Whether this person may see a module at all - the one answer behind both the
 * route guard above and the left-hand menu.
 *
 * It is a separate exported function, rather than the three lines inlined in
 * each place, because they were not the same three lines: AppSidebar's canView
 * was `return true` with a note saying "for now", so the menu offered all 47
 * pages to everyone and the route guard then refused most of them. A menu that
 * disagrees with the guard is worse than no menu gating at all - it sends
 * people to Access Denied and teaches them the app is broken.
 *
 * Two conventions it has to keep, both relied on elsewhere:
 *
 *   - An admin's permission map is EMPTY by design (useAuth sets `{}` and
 *     returns early), so admin is checked first and never through the map.
 *   - A non-admin with an empty map keeps full access. That is what a role
 *     nobody has configured yet looks like, and locking those people out of
 *     their own clinic on an upgrade would be the worse failure.
 */
export function canViewModule(input: {
  isAdmin: boolean;
  permissions: Record<string, { can_view?: boolean } | undefined>;
  moduleKey: string;
}): boolean {
  return canActOnModule({ ...input, action: "can_view" });
}

export type ModuleAction = "can_view" | "can_create" | "can_edit" | "can_delete";

/**
 * Whether this person may do a thing to a module - view, create, edit or
 * delete it.
 *
 * can_create, can_edit and can_delete have been stored on every role and
 * editable in User Management since the permission table was built, and
 * enforced NOWHERE: useCanEdit and its two siblings existed with not one
 * call site in the app. So a therapist's list offered New Appt, a pencil
 * and a delete button, and the only thing stopping them was that nobody
 * had tried.
 *
 * The same two conventions as viewing, and for the same reason - getting
 * either wrong does not show somebody too much, it locks real people out:
 *
 *   - an admin is decided first and never through the map, which useAuth
 *     leaves EMPTY for them on purpose;
 *   - a non-admin with an empty map is a role nobody has configured yet and
 *     keeps everything. The old useCanEdit read `?? false` here, which would
 *     have taken every button away from exactly those people.
 */
export function canActOnModule(input: {
  isAdmin: boolean;
  permissions: Record<string, { can_view?: boolean; can_create?: boolean; can_edit?: boolean; can_delete?: boolean } | undefined>;
  moduleKey: string;
  action: ModuleAction;
}): boolean {
  if (input.isAdmin) return true;
  if (input.permissions[input.moduleKey]?.[input.action]) return true;
  return Object.keys(input.permissions).length === 0;
}

/**
 * Is this role a doctor's?
 *
 * Three screens gate clinical authoring - editing a knowledge article, and
 * answering feedback on one - on `roleName?.toLowerCase() === "doctor"`.
 * dashboardScope.ts warns against exactly this: a name match "would work
 * today and break the first time the clinic makes a role of their own".
 * It did. "Doctor (own patients)", added so one doctor could be scoped to
 * her own patients, is a doctor by every clinical measure and was silently
 * refused by all three.
 *
 * This is a stopgap that restores the access a Doctor already has, nothing
 * wider. The proper fix is a `knowledge` module key in
 * role_module_permissions, which would put it in the User Management matrix
 * where the clinic can set it per role without a deploy - but that means
 * seeding a row for every role, so it is not something to bolt onto a change
 * about one person's patient list.
 */
export function isDoctorRole(roleName: string | null | undefined): boolean {
  const name = (roleName ?? "").trim().toLowerCase();
  // "Doctor", "Doctor (own patients)", "Senior Doctor" - but never
  // "Referring Doctor", who is not clinic staff at all.
  if (name.includes("referring") || name.includes("referral")) return false;
  return /(^|[^a-z])doctor([^a-z]|$)/.test(name);
}
