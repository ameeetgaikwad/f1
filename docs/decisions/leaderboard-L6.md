# L6 · Public lap-time leaderboard

## Goal

Players can submit their best valid Sepang lap under a nickname and see it ranked, in game and on a public `/leaderboard` page. There is one board per difficulty (Beginner, Intermediate, Hard) with all-time and this-week views. The owner can hide abusive entries with a command run inside the service.

Decisions already made by the user (not reopened here): the browser reports the best valid lap from any mode, and that can be faked. Sanity limits apply: a floor from the simulation, invalid laps and unknown difficulties rejected, an in-memory per-IP rate limit, and one entry per browser per board that only improves. Players type a nickname the first time they rank a lap and can change it later. A small built-in word filter applies. The owner hides entries with a CLI inside the service, and L7 calls the same functions later. Public data is the nickname, lap time, difficulty, tags and date. Entries are keyed by a SHA-256 digest of a random per-browser secret. IPs are never stored. The leaderboard must never break a race or block the UI.

## Plan

1. Measure a lap-time floor per difficulty from the simulation. Write down the data model, keys and API.
2. Build the server: rules (`server/leaderboard-rules.js`), SQLite storage in `players.sqlite` (`server/leaderboard-store.js`), and HTTP routes plus the CLI (`server/leaderboard.js`). Write the unit tests first.
3. Report laps from the client on each new per-difficulty best in every mode (`src/net/leaderboard.js`). Prompt for a nickname only when the player is not driving.
4. Build the in-game Leaderboard screen (loaded on demand), the results and pause rank panel, and the public `/leaderboard` page. The page is server-rendered into a Vite-built shell and works without JavaScript.
5. Write the Playwright oracle, take screenshots, write the README section and run the full verification.

## Lap-time floor

The floors are **1:45.000 on Intermediate and Hard** and **1:56.000 on Beginner**. A submitted lap faster than its board's floor is rejected.

How they were measured. The scratch scripts were run with Node 24.22.0 against `src/race/race.js` and `src/sim/sim.js` at base `1c214ff`. `tests/unit/leaderboard-floor.test.js` repeats the key run.

- A single player car (not a bot) runs a practice session, fed `botInput(car, [], DT, 'hard')`. Its index is set to 3, the fastest AI pace slot: `0.95 + 0.016 × ((3 × 3) mod 5) = 1.014`. Each difficulty's own player rules apply: Beginner assists, Intermediate traction and stability control, and nothing on Hard.
- All three setups and both gearboxes were tried. Then the Hard AI pace was pushed up (`difficulties.hard.pace` 1.00 → 1.15) until the laps turned invalid on track limits.
- Fastest valid flying lap at the real Hard AI pace: Hard 112.713 s, Intermediate 112.280 s (High downforce), Beginner 122.363 s (Low drag).
- Pushed pace: at 1.06 the best valid lap is 110.728 s (Intermediate, High downforce). At 1.10 and above every Hard lap and almost every Intermediate lap is invalid. Beginner hardly changes (about 122.4–123.1 s) because automatic braking caps corner speed.
- Slipstream: `src/sim/contact.js` gives up to 23% less drag behind another car. As an impossible upper bound, the run was repeated with the full draft held for the whole lap. Best valid laps: Intermediate 110.193 s, Hard 110.482 s, Beginner 121.396 s.
- The floor is about 4.7% under that draft-assisted bound: 110.19 × 0.953 ≈ 105 s and 121.40 × 0.955 ≈ 116 s. The margin leaves room for a human line that beats the AI's line-following.
- Qualifying laps start rolling at 60 m/s, so they are slower than practice flying laps and need no separate floor.
- The unit test re-simulates the draft-assisted lap on every difficulty. It fails if a floor is no longer at least 4% under that lap, or if the floor is more than 15% under it and so meaningless.

## Data model, keys and API

All tables live in the existing `players.sqlite`. They are created by `server/leaderboard-store.js` and never touch the player or race tables.

- `leaderboard_drivers (owner BLOB PRIMARY KEY, nickname TEXT, named_at INTEGER)`. One row per browser that has chosen a nickname.
- `leaderboard_entries (id TEXT PRIMARY KEY, board TEXT, owner BLOB, ms INTEGER, gearbox TEXT, input TEXT, at INTEGER, hidden INTEGER, UNIQUE (board, owner))`. The all-time best: one row per browser per board. `id` is a random 8-character handle for the CLI and L7, and the public API never returns it. `hidden` is sticky across improvements and renames.
- `leaderboard_weeks (board TEXT, week INTEGER, owner BLOB, ms INTEGER, gearbox TEXT, input TEXT, at INTEGER, PRIMARY KEY (board, week, owner))`. The best lap in each UTC week, so the weekly view can show a slower lap set this week. A week starts on Monday at 00:00 UTC. Rows more than eight weeks old are pruned on write. Hiding the entry hides its weekly rows too.
- `owner` is SHA-256 of `"redline-gp leaderboard v1\n" + token`. `token` is 32 random hex characters kept in the browser's `rgp1-leaderboard-token`. It is separate from the player-count id, so the two tables cannot be joined, and it is sent only in the `X-Leaderboard-Token` header. If storage is blocked, nothing is submitted, so no new identity is minted on every visit.
- A lap without a nickname is stored at once but stays out of every public view until its browser chooses a name. Ranks are ordered by time, then by when the time was set, then by id.

Routes (all JSON unless noted):

- `POST /api/leaderboard/laps` takes `{ board, ms, invalid: false, gearbox, input, nickname? }`. It returns `{ board, best, improved, rank, week: { best, improved, rank }, named, nickname }`. A rank counts only visible entries and is `null` when the entry is hidden. A valid `nickname` renames all of this browser's entries, even when the lap is slower, so a rename reaches the board on the next submission.
- `POST /api/leaderboard/nickname` takes `{ nickname }` and returns `{ nickname }`. This is interim: once L8's driver name ships, names travel only with laps (see below).
- `GET /api/leaderboard?board=&period=all|week` returns `{ board, period, week, total, entries: [top 50], you }`. `you` is filled only when the token header is sent.
- `GET /leaderboard[?board=&period=]` is a server-rendered HTML page.
- Status codes: 400 malformed request or missing token, 403 cross-site, 405 wrong method, 408 slow upload, 413 body over 1 KiB, 415 not JSON, 422 a broken rule (`{ error, reason? }`), 429 rate-limited, 503 storage unavailable.

## Assumptions (what, why, files, how to reverse)

- **Railway's `X-Real-IP` header is the client address for rate limiting.** Behind Railway's proxy every socket comes from the edge, so a socket-address limit would put every player in one bucket. Railway's networking docs list `X-Real-IP` as the client's remote IP. Without that header, the limit falls back to the socket address. The key is a salted SHA-256 held in memory for one minute and never written or logged. Files: `server/leaderboard.js` (`clientKey`). To reverse, key on `req.socket.remoteAddress` only.
- **The limit is 12 write requests per minute per client, and reads are not limited.** A real player sets at most one best per lap, and nickname changes are rare. Files: `server/leaderboard.js` (`WRITES_PER_MINUTE`). To reverse, change the constant.
- **A hide applies to one entry (one browser on one board), in both views.** That matches "hide <entry>" and "one entry per browser per board". See Needs a decision for hiding per browser. Files: `server/leaderboard-store.js`. To reverse, hide by `owner` instead of `id`.
- **A nickname belongs to the browser, not the board.** Renaming updates every board at once. Files: `server/leaderboard-store.js`. To reverse, add `board` to `leaderboard_drivers`.
- **Names are interim until lane L8 ships driver names (coordinator, 2026-12-16).** L8 owns the localStorage driver name, the prompt at Play, the settings field and the shared validator and word filter. Until then the leaderboard keeps its own nickname handling behind two swap points: `leaderboardName()` in `src/net/leaderboard.js` (client) and `checkNickname()` in `server/leaderboard-rules.js` (server). The name travels with every lap. On the swap: `leaderboardName()` returns L8's `getDriverName()`; the results, pause and Leaderboard nickname forms call L8's prompt and then resend the lap; `checkNickname()` delegates to L8's validator; `/api/leaderboard/nickname` and this word list go. To reverse, keep the interim forms.
- **Nickname rules (interim).** NFKC normalisation, collapsed whitespace and trimming, then 2–16 characters. Allowed: Unicode letters, decimal digits, combining marks (at most two in a row) and single `space . _ ' -` between them. A name must start and end with a letter or digit. A small built-in list blocks slurs, sexual terms and impersonation of staff, matched after case folding, accent stripping and common digit swaps. Files: `server/leaderboard-rules.js`. To reverse, edit the patterns or lists.
- **Tags are gearbox (`automatic` or `manual`) and input (`keyboard`, `controller` or `touch`, from the last device used).** Files: `src/net/leaderboard.js`, `server/leaderboard-rules.js`. To reverse, drop the columns from the view.
- **The public page is indexable and listed in the sitemap.** Files: `public/sitemap.xml`, `leaderboard.html`, `tests/browser/seo.mjs`. To reverse, add `noindex` and remove the sitemap line. See Needs a decision.
- **Public responses use `Cache-Control: no-cache` (page) and `no-store` (API),** so a hide disappears at once. Files: `server/leaderboard.js`.

## Needs a decision

- **Hide granularity.** Options: (a) per entry, one browser on one board (current); (b) per browser across all boards. Recommendation: keep (a) and add (b) only if repeat abuse appears. With (a) an abusive name needs up to three `--hide` commands. Meanwhile (a) is built, and `--list` shows every entry of a nickname together.
- **Public page indexing.** Options: (a) indexable and in the sitemap (current); (b) `noindex`. Recommendation: (a), because the content is public by design and helps people find the game. Meanwhile (a) is built, and it is one line to reverse.

## Rounds

### Round 1

- Built the rules, store, routes, page, CLI, reporter, rank panel and in-game screen. Rebased on `github/main` after L1's admin panel landed (`aa9be9c`); `server/index.js` and the README merged by keeping both sides.
- `npm test`: 322 pass, 0 fail (leaderboard rules, floor, store, routes and CLI, client reporter, plus every existing suite).
- `npm run build`: pass. The game's entry chunk grows by about 7.4 kB (2.7 kB gzip) for the reporter and rank panel, plus a shared 2.9 kB view chunk. The screen itself is a separate 1.4 kB chunk loaded on demand.
- `node tests/browser/player-count.mjs` and `node tests/browser/race-count.mjs`: pass.
- `npm run test:leaderboard`: pass. A real Beginner lap of 2:06.510 in a local room (emulated controller, no hits) was ranked P1 under "Oracle Racer" on the results screen, the in-game board and `/leaderboard` in a fresh context. A server with a missing data directory showed an unavailable board after one request, and practice ran.
