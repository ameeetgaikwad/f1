# L3 · Gameplay mix

## Goal

Show how people play in a private Gameplay mix panel at order 300 on `/admin`. Split solo and online starts by difficulty, lap count, qualifying, gearbox, controls and device. Show totals and daily shares since rollout. Count each start once, keep existing race totals intact, and let gameplay continue if any reporting fails.

## Plan and implementation

1. Read the settings at the existing start points in `src/main.js` and `server/index.js`. Solo starts, restarts and practice already post to `/api/raced`. The host's accepted start creates one online race state. Qualifying and its race share that start.
2. Send one extra `X-Mix` header on solo and practice starts. For example, `difficulty=beginner&laps=1&qualifying=off&gearbox=manual&input=keyboard&device=desktop`. Keep the race method, origin, kind and status checks. Parse the mix only after a successful race write. Ignore finishes. A repeated field becomes `other`. Discard a mix longer than 256 characters as `other` while keeping the race.
3. Capture online input and device in the existing create, join and choose messages. Keep only the two checked values in a WeakMap keyed by the live player object. They stay out of the lobby, race snapshots and logs. A returning seat keeps the same player. A garage change replaces it and retains previous values if the field is missing. Use the actual room settings and human players when the host starts. A WeakSet of race states prevents duplicate counts and allows a new rematch.
4. Record each value with `bump()` at a single timestamp for the whole start. The fixed lists in `server/gameplay-mix.js` produce 75 names of the form `mix.<mode>.<dimension>.<value>`. Each dimension also accepts `unknown` for missing data and `other` for invalid data. Neither the key nor its value can introduce arbitrary names.

   | Dimension  | Values                       | Source                       |
   | ---------- | ---------------------------- | ---------------------------- |
   | Difficulty | beginner, intermediate, hard | Game difficulty keys         |
   | Laps       | 1, 3, 5                      | Race length                  |
   | Qualifying | on, off                      | One flying lap or off        |
   | Gearbox    | manual, automatic            | Garage choice                |
   | Controls   | keyboard, controller, touch  | Menu input and control hints |
   | Device     | mobile, tablet, desktop      | Touch layout and screen size |

5. Keep the first start in the existing `stats_notes` table under `mix-since`. An earlier version used `race_notes`, which broke the existing database preservation test. The final design leaves all existing counter rows and the CLI unchanged. The new note is optional and cannot turn off trends.
6. Sum the whitelisted rows in `stats_slots` for all time. Send the last 32 days of slots for local-day grouping with the admin kit. Show the start time, counts, shares, and a table for each dimension. Unavailable data stays distinct from zero.
7. Verify the whitelist, old clients, lifecycle, failure handling, timestamps and race totals. Drive the real game menus in Chrome with a temporary database. Compare the signed-in panel to the expected starts and CLI before injecting older slots to distinguish the ranges.

## Assumptions

- Practice includes pit drills in its own mode because both use the existing practice report. Omit laps and qualifying because neither applies. To exclude these sessions, skip practice recording in `server/gameplay-mix.js` and remove the mode in `server/admin/public/panels/mix.js`.
- Online difficulty, laps and qualifying count races. Gearbox, controls and device count human driver starts because drivers can choose differently. Repeated drivers count again each race. To change the unit, adjust the online recorder in `server/gameplay-mix.js` and the panel labels and denominators in `server/admin/public/panels/mix.js`.
- Input describes menu use at solo start or the last online create, join or garage save. Gamepad navigation wins, then the touch layout unless the last press was a key or mouse. Other input counts as keyboard. A touch layout with a short screen side under 600 CSS pixels counts as mobile, other touch layouts as tablet, and the rest as desktop. This reuses the game's own hints and avoids extra requests and device identifiers. Adjust `src/net/race-count.js` to change the threshold or omit online mix fields in `src/main.js` to record unknown. Mid-race switches are outside this measure.
- The all-time view limits its expandable daily tables to the latest 30 days to bound transfer and rendering cost. All-time totals still include every slot. Extend the series window in `server/admin/panels/mix.js` and daily table range in `server/admin/public/panels/mix.js` to show more.

## Needs a decision

None open.
