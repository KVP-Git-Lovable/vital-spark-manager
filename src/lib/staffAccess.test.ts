import { describe, it, expect } from "vitest";
import { staffAccess } from "./staffAccess";

const base = {
  hasSession: true,
  isStaff: true,
  staffDeactivated: false,
  isAdmin: false,
  permissions: {},
  moduleKey: "patients",
};

describe("staffAccess", () => {
  it("sends a signed-out visitor to sign in", () => {
    expect(staffAccess({ ...base, hasSession: false, isStaff: false })).toBe("sign_in");
  });

  it("blocks a signed-in account that is not clinic staff, even with no permissions loaded", () => {
    expect(staffAccess({ ...base, isStaff: false })).toBe("not_staff");
  });

  it("blocks a deactivated staff member", () => {
    expect(staffAccess({ ...base, staffDeactivated: true })).toBe("deactivated");
  });

  it("lets staff in when their role can view the module", () => {
    expect(staffAccess({ ...base, permissions: { patients: { can_view: true } } })).toBe("allowed");
  });

  it("denies staff whose role cannot view the module", () => {
    expect(staffAccess({ ...base, permissions: { billing: { can_view: true } } })).toBe("denied");
  });
});

/**
 * A stalled staff lookup used to be indistinguishable from a patient account.
 *
 * On a slow clinic morning the query timed out, isStaff came back false, and a
 * receptionist was told the app was for staff only. These are the assertions
 * that stop that returning.
 */
describe("when the staff lookup did not answer", () => {
  it("says so, instead of claiming the person is not staff", () => {
    expect(staffAccess({ ...base, isStaff: false, profileUnavailable: true })).toBe("profile_unavailable");
  });

  it("outranks a would-be allow, since we do not know who this is yet", () => {
    expect(
      staffAccess({ ...base, profileUnavailable: true, permissions: { patients: { can_view: true } } }),
    ).toBe("profile_unavailable");
  });

  it("still sends a signed-out visitor to sign in first", () => {
    expect(staffAccess({ ...base, hasSession: false, profileUnavailable: true })).toBe("sign_in");
  });

  it("does not hide a deactivated account behind it", () => {
    // Deactivated is a real answer about a real row; unknown is not.
    expect(staffAccess({ ...base, staffDeactivated: true, profileUnavailable: true })).toBe("deactivated");
  });

  it("leaves a genuine non-staff account exactly as it was", () => {
    expect(staffAccess({ ...base, isStaff: false, profileUnavailable: false })).toBe("not_staff");
    expect(staffAccess({ ...base, isStaff: false })).toBe("not_staff");
  });

  it("changes nothing for a normal sign-in", () => {
    expect(staffAccess({ ...base, permissions: { patients: { can_view: true } } })).toBe("allowed");
  });
});
