# L3 · Gameplay mix

## Goal

As given in the brief: a "Gameplay mix" panel on `/admin` (order 300) showing how people play: difficulty, laps, qualifying on or off, manual vs automatic gearbox, keyboard vs controller vs touch, and mobile vs desktop. It splits solo from online, shows all-time totals and per-day shares, and is recorded privately from now on.

Rules from the brief:

- Count once per race start, never twice. Solo and practice starts add the mix to the browser's existing report. Online starts are recorded by the server when the host starts.
- Metric names follow a fixed whitelist. Unknown values are rejected or mapped to `other`. Recording uses `bump()` from `server/stats.js`, and all-time totals come from summing the stats store.
- Device and input are derived from what the game already knows, never from User-Agent parsing on the server. Keep them coarse: mobile, tablet or desktop; keyboard, controller or touch.
- Privacy: totals per category and half hour only, with no identity, IP or room code. Old clients that send no mix are still counted as races, with the mix recorded as unknown.
- The panel shows per-category share rows for all time and the last 7 and 30 days, split solo vs online, readable on a phone in light and dark mode, with a "since <date>" note.
- It never breaks gameplay. A failing report or stats write is dropped silently.

## Where each setting lives

| Setting    | Solo (browser)                                                                                                                                 | Online (server)                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Difficulty | `difficulty` in `src/main.js`, reset to Intermediate on Home                                                                                   | `room.difficulty`, set through `validDifficulty`    |
| Laps       | `laps` (1, 3 or 5)                                                                                                                             | `room.laps` (`[1, 3, 5]`)                           |
| Qualifying | `qualifying` (boolean)                                                                                                                         | `room.qualifying` (boolean)                         |
| Gearbox    | `manual` (garage, saved in `localStorage`)                                                                                                     | `ws.player.manual` from `entry()`                   |
| Input      | `data-gamepad` on `#app` (menu driven by a controller), `#app[data-input]` and the touch media query, the same rule as `src/ui/guide-hints.js` | sent by the client in `create`, `join` and `choose` |
| Device     | the touch media query plus the screen's short side                                                                                             | sent by the client with the input                   |

Practice and pit drills call `solo(true)` and report `practice`. They have no laps, qualifying or opponents.

## Plan

1. **Metric whitelist** (`server/gameplay-mix.js`). Names are `mix.<mode>.<dimension>.<value>`:
   - modes: `solo`, `online`, `practice`
   - `difficulty`: `beginner`, `intermediate`, `hard` (the keys of `src/race/difficulty.js`)
   - `laps`: `1`, `3`, `5` (not for practice)
   - `qualifying`: `on`, `off` (not for practice)
   - `gearbox`: `manual`, `automatic`
   - `input`: `keyboard`, `controller`, `touch`
   - `device`: `mobile`, `tablet`, `desktop`
   - every dimension also has `unknown` (the client sent nothing, as older game versions do) and `other` (it sent something outside the list)

   That is 6 + 6 + 4 dimensions and 98 names in all. Values are looked up in fixed tables, never used as object keys or concatenated from client text, so no other name can be created.

2. **One invariant.** Every counted start bumps exactly one value in each of its mode's dimensions. So in each mode, every dimension's values add up to the counted starts (races, or drivers for the driver dimensions). The tests and the panel both rely on it.
3. **Units.** Race settings (difficulty, laps, qualifying) count once per race. Driver choices (gearbox, input, device) count once per human driver. Solo has one driver per race, so both units match. An online room with two people adds 1 to each setting and 2 to each driver dimension. Computer drivers are never counted.
4. **Solo and practice transport.** The browser adds one header to its existing `POST /api/raced`: `X-Mix: difficulty=beginner&laps=1&qualifying=off&gearbox=manual&input=keyboard&device=desktop`. The server reads it only for `solo` and `practice`, and only after the race itself was stored. Each missing key becomes `unknown`. A repeated key or a value outside the list becomes `other`. A header longer than 256 characters is discarded as a whole and every dimension becomes `other`. Every existing check and status code of `/api/raced` is unchanged, so the race totals never depend on the mix.
5. **Online transport.** The client adds `mix: { input, device }` to the `create`, `join` and `choose` messages it already sends. The server keeps the checked values in a `WeakMap` keyed by the driver's player object. That object is never broadcast with the mix, and a resumed seat keeps the same object, so a reconnect keeps the driver's mix. When the host starts, one call next to `countRace('online')` records the room settings and each human driver's choices. It is guarded by the race state object, so the same race can never be recorded twice.
6. **Input and device in the browser.** Input follows the game's own rule for its control hints: a menu driven by a controller (`data-gamepad`) means controller; the touch layout (`(pointer: coarse), (hover: none)`, unless the last input was a key or mouse) means touch; anything else is keyboard. Device: without the touch layout it is desktop; with it, a screen whose short side is under 600 CSS px is mobile and anything larger is a tablet. `lastDevice` is not used: it defaults to keyboard until the first pedal press.
7. **Panel.** `server/admin/panels/mix.js` sends the all-time sums (`SUM(total) GROUP BY metric` over `stats_slots`, filtered through the whitelist), the raw half-hour slots for the last 32 days and the mix start time. `server/admin/public/panels/mix.js` groups the slots into local days like the trends panel and draws share rows per category. Choices pick the mode (solo, online, practice) and the range (today, 7 days, 30 days, all time).
8. **Since.** The race counter writes `mix-since` into `race_notes` the first time a server with this code starts, next to its existing `since`. The panel shows it. The race-count CLI reads only `since` and `baseline`, so its output is unchanged.
9. **Tests.** In-process tests for the whitelist, a fuzzed header and fuzzed online fields, and the online lifecycle (start, duplicate start, reconnect, rematch, old client). Spawned-server tests for solo, practice, old clients, cross-site, oversized and fuzzed requests, and an online room with a reconnect. A test that the race-count CLI prints the same totals with and without mix headers. A Playwright oracle (`tests/browser/mix.mjs`) runs the real game flows in Chrome and checks the signed-in panel, with screenshots at 390 px and desktop widths in light and dark.

## Assumptions

Filled in as the work lands.

## Needs a decision

Filled in as the work lands.
