# L7 · Leaderboard moderation

## Goal

Give the owner a signed-in list of visible and hidden laps with a reversible Hide or Restore action for one entry. Preserve the existing CLI, public ranking, name privacy, gameplay and other admin panels.

## Plan

1. Register a manual-refresh panel using the leaderboard store and add one protected visibility endpoint. Validate the session, request and exact target before writing.
2. Use the existing admin kit and themes. Support keyboard and touch, distinguish duplicate names, and cover empty, unavailable and retry states.
3. Exercise real routes, restarts and the public views on temporary databases. Capture Chromium evidence at 1280 and 390 CSS pixels in both themes. Recheck the latest main, run the regression suites and request one independent review after opening the PR.

## Assumptions and reversibility

- The handle identifies one browser on one difficulty. Show the all-time best, even when this week's best differs. Visibility follows the entry across both periods, improvements and renames. This is the existing CLI and store contract. Restore reverses Hide. Leave the schema and public routes alone.
- Use the existing admin session for reads and a dedicated JSON POST with an explicit boolean for writes. Repeated requests set the same state. Keep handles out of URLs and names out of requests to change visibility. Removing the route and panel leaves CLI moderation and saved visibility intact.
- Use manual refresh so entries stay put during review. Filter an authenticated snapshot locally and limit the number of rendered rows. The synchronous store lists all matching entries, so if the list grows large, add store-level paging before introducing polling.

## Decisions

No blocking decisions. For immediate changes versus a confirmation dialog, recommend immediate changes with a visible status and the opposite action available. This is the interim choice because the only change is reversible. Add confirmation in the browser module if accidental taps become a concern.

## Affected files

- `server/admin/index.js` for the protected write and `server/admin/panels/leaderboard.js` for registration and list data.
- `server/admin/public/app.js` for refresh coordination and `server/admin/public/panels/leaderboard.js` and `leaderboard.css` for presentation.
- `tests/unit/admin-leaderboard.test.js`, `tests/browser/admin-leaderboard.mjs` and their temporary fixture in `tests/support/admin-leaderboard.mjs`, plus `README.md` and this trail.

## Verification

- Started on main at `f81e665`, including L6's `1ccf771`. No project AGENTS.md or CLAUDE.md was present.
- On Node 24.22.0, the production build and four focused route tests passed. Checked disabled admin, anonymous and revoked cookies, wrong methods, malformed, oversized and cross-site changes, repeated actions, restart persistence, a locked writer and missing storage. No admin API paths, cookie name, static paths or entry styles were found in the Vite output.
