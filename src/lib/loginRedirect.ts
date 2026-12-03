/**
 * Where to send somebody who has to sign in first, and how to get them back.
 *
 * The guards used to navigate to a bare `/login`, so whatever the person was
 * trying to open was simply lost - they signed in and landed on the dashboard.
 * With `replace` on the redirect, Back could not recover it either. That is
 * merely annoying when a session expires mid-shift; it is the whole bug when a
 * link is opened in a tab that has no session yet, because the destination is
 * the only reason the tab exists.
 *
 * Login.tsx has read a `?redirect=` parameter for a while, and validates it -
 * in-app paths only, so it cannot be used to bounce staff off-site. It just had
 * one producer, the OAuth consent screen. This is the other end of it.
 */

/** The query parameter Login.tsx already reads. Named once, used by both ends. */
export const LOGIN_REDIRECT_PARAM = "redirect";

/**
 * `/login`, carrying where to come back to.
 *
 * Returns a bare `/login` when there is nothing worth carrying: the dashboard
 * is where sign-in lands anyway, and a redirect back to `/login` would be a
 * loop. The path is encoded, so a query string of its own survives.
 */
export function loginPathFor(location: { pathname?: string; search?: string }): string {
  const target = `${location.pathname ?? ""}${location.search ?? ""}`;
  if (!target || target === "/") return "/login";
  // Not a loop, and not a login page carrying a redirect to another login page.
  if (target === "/login" || target.startsWith("/login?") || target.startsWith("/login/")) return "/login";
  return `/login?${LOGIN_REDIRECT_PARAM}=${encodeURIComponent(target)}`;
}
