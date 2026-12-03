/**
 * The one URL the service worker must never answer from its precached shell.
 *
 * ── Why this exists ──
 *
 * "Show patient version" opens a new tab. On the published site that tab came
 * back as the clinic app with a sidebar and a 404, because the navigation was
 * answered by the service worker out of the precached index.html of whatever
 * build the installed worker belongs to - an older one, with no
 * /knowledge/:id/patient route in it. The tab that opened the link was running
 * a newer bundle, which is why the button existed at all.
 *
 * Workbox's router returns the FIRST matching route, and vite-plugin-pwa
 * defaults workbox.navigateFallback to "index.html", which registers a
 * NavigationRoute matching every navigation before anything else. The
 * NetworkFirst navigate rule in vite.config.ts was written to stop exactly
 * this, and never fires. Naming this path in navigateFallbackDenylist makes
 * the NavigationRoute stand down for it, so the request falls through to that
 * NetworkFirst rule: the browser fetches the current index.html, with the
 * current chunk hashes, and the route exists.
 *
 * Scoped deliberately to this one page. Every other navigation keeps the
 * behaviour it has today.
 *
 * ── Why it is its own module ──
 *
 * vite.config.ts imports it by relative path - the "@" alias does not exist
 * inside the config file - and patientArticlePath.test.ts checks it against
 * the URL patientVersionUrl() actually builds, so the button's address and the
 * worker's exception cannot drift apart.
 */

/**
 * Matches the patient-version page, as workbox tests it.
 *
 * `(\?|$)` and not `$`: NavigationRoute tests its denylist against
 * `url.pathname + url.search` (workbox-routing/NavigationRoute.js:85-87), so a
 * pattern anchored straight after "patient" would never match the real URL -
 * which always carries ?service= - and the whole exception would silently do
 * nothing.
 */
export const PATIENT_ARTICLE_NAVIGATION = /^\/knowledge\/[^/]+\/patient(\?|$)/;
