import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loginPathFor, LOGIN_REDIRECT_PARAM } from "./loginRedirect";

/**
 * Signing in used to throw away wherever you were going.
 *
 * The guards navigated to a bare `/login` with `replace`, so Login.tsx fell
 * back to "/" - the dashboard - and Back could not recover the address either.
 * On the published site that is a session expiring mid-shift and dumping
 * whoever it was onto the dashboard; on a patient-version link opened in a tab
 * with no session, the destination is the only reason the tab exists.
 */

/** What Login.tsx does with the parameter, copied from Login.tsx:23-24. */
function whereLoginLands(loginPath: string): string {
  const search = new URLSearchParams(loginPath.split("?")[1] || "");
  const redirect = search.get(LOGIN_REDIRECT_PARAM) || "";
  return redirect.startsWith("/") && !redirect.startsWith("//") ? redirect : "/";
}

describe("carrying the destination to the sign-in screen", () => {
  it("carries the path", () => {
    expect(loginPathFor({ pathname: "/knowledge/a1/patient" }))
      .toBe("/login?redirect=%2Fknowledge%2Fa1%2Fpatient");
  });

  it("carries the query string with it", () => {
    // ?service= and ?patient= are what make the patient page show the right
    // heading and offer the WhatsApp button. A path without them is a different
    // page.
    const path = loginPathFor({ pathname: "/knowledge/a1/patient", search: "?service=EXCIMER&patient=p1" });
    expect(whereLoginLands(path)).toBe("/knowledge/a1/patient?service=EXCIMER&patient=p1");
  });

  it("encodes it, so the redirect's own query is not read as the login page's", () => {
    const path = loginPathFor({ pathname: "/x", search: "?a=1&b=2" });
    expect(new URLSearchParams(path.split("?")[1]).get("redirect")).toBe("/x?a=1&b=2");
  });

  it("lands exactly where it came from", () => {
    for (const target of ["/knowledge/a1/patient?patient=p1", "/patients/7", "/admin/portal-modules"]) {
      const [pathname, search] = target.split(/(?=\?)/);
      expect(whereLoginLands(loginPathFor({ pathname, search }))).toBe(target);
    }
  });
});

describe("what it refuses to carry", () => {
  it("carries nothing from the dashboard, which is where sign-in lands anyway", () => {
    expect(loginPathFor({ pathname: "/" })).toBe("/login");
  });

  it("does not send the login page back to itself", () => {
    // A loop: /login?redirect=/login, signed in, back to /login.
    expect(loginPathFor({ pathname: "/login" })).toBe("/login");
    expect(loginPathFor({ pathname: "/login", search: "?redirect=%2Fx" })).toBe("/login");
  });

  it("carries nothing when there is no location to carry", () => {
    expect(loginPathFor({})).toBe("/login");
  });

  it("cannot be used to bounce staff off the site", () => {
    // Login.tsx's own check is what refuses these; this proves the two ends
    // agree, so a protocol-relative or absolute URL still lands on "/".
    for (const hostile of ["//evil.example", "https://evil.example/x"]) {
      expect(whereLoginLands(loginPathFor({ pathname: hostile }))).toBe("/");
    }
  });
});

describe("the guards that send people there", () => {
  /**
   * Source text, not behaviour: whether a guard carries the destination is one
   * JSX attribute in a file of three hundred routes, and a test that renders
   * the whole app to find out would prove less. The helper's own behaviour is
   * covered above; this is only that all three guards use it.
   */
  const strip = (f: string) =>
    readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const guards = {
    "src/App.tsx": strip("src/App.tsx"),
    "src/components/layout/AppLayout.tsx": strip("src/components/layout/AppLayout.tsx"),
  };

  it("no longer sends a signed-out person to a bare /login, which is what lost the destination", () => {
    // Every guard's redirect, by the condition that triggers it. The /signup
    // route is also a <Navigate to="/login">, and that one is a plain alias
    // with no destination to carry, so it is matched out rather than asserted
    // against.
    const bare = Object.entries(guards).flatMap(([file, source]) =>
      [...source.matchAll(/<Navigate to="\/login"/g)].map(() => file),
    );
    expect(bare).toEqual(["src/App.tsx"]);
    expect(guards["src/App.tsx"]).toContain('<Route path="/signup" element={<Navigate to="/login" replace />} />');
  });

  it("builds the sign-in address through this helper, in every guard", () => {
    for (const [file, source] of Object.entries(guards)) {
      expect(source, file).toContain("loginPathFor(location)");
    }
    // AdminRoute and ProtectedRoute in App.tsx, and AppLayout's own check.
    expect(guards["src/App.tsx"].match(/loginPathFor\(location\)/g)).toHaveLength(2);
  });
});
