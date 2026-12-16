# L9 · Multiplayer

## Goal

Show how online rooms are used, from creation and joining through racing, finishing, dropping and coming back. Put private all-time totals and 7- and 30-day trends in Multiplayer at order 250 on `/admin`. Count from deployment with no stored room codes or identities. Keep game behaviour, race totals and the other panels intact.

## Plan

1. Map the events below. Test the fixed vocabulary, first starts, rematches, lobby and grid buckets, invalid flags, disconnects, seat expiry and recovery.
2. Add constant-time server hooks and a two-value join hint. Use L1's UTC half-hour store and a separate start note. Register a server panel and use L1's tiles, charts and local-day helpers in the browser.
3. Exercise real rooms and classification against a disposable server, sign in with Chromium, compare the panel and race CLI, capture both themes at phone and desktop sizes and check existing suites. Seek an independent read-only review before merging.

## Metrics and hook points

All keys below have the prefix `multi.`. The only persisted event fields are the UTC half hour, a fixed metric and its count.

| Event | Keys | Hook |
| --- | --- | --- |
| New room | `created` | Successful create after inserting the room. Keep its creation time only in memory. |
| First start or rematch | `started`, `rematch` | After the host successfully creates the race. Only an accepted `again` can reopen a raced lobby. |
| Unused lobby | `abandoned` | Last socket leaves before any start. An empty held room already raced. |
| Wait for first start | `wait.under1`, `wait.1-5`, `wait.5-15`, `wait.15plus` | Minute boundaries of 1, 5 and 15 on first start only. |
| Successful join | `join.invite`, `join.code`, `join.unknown` | Admitted guest only. A host or resumed seat never joins here. |
| Rejected join | `fail.missing`, `fail.full`, `fail.started`, `fail.other` | Existing join rejection branches, including unavailable rooms. |
| Starting grid | `humans.1`, `humans.2`, `humans.3-4`, `humans.5plus`, `ai`, `human-only` | Count connected seats and the actual AI field on each start. |
| Classification | `finished` | Existing once-only completion branch. No work on regular ticks or inputs. |
| Recovery | `drop`, `resume`, `expired` | Active car in leave, successful resumeSeat, hold timer still matching that seat. |

## Assumptions

- A link join means the submitted code matches the current URL's room parameter after normalisation. The lobby also uses its mutable input to redraw, so comparing against that input would misclassify typed codes. Missing and unrecognised hints count as unknown. Malformed codes count as other failures with the existing error text. Change the comparisons in `src/main.js` and `server/multiplayer-stats.js` to change this attribution.
- Count socket closes for unfinished human cars during a race or qualifying, including deliberate departures. The server counts the qualifying session and race as one start. Exclude lineup, completed cars, results and superseded transports. Count any successful resume and only holds actually expired by the timer. Change the drop predicate in `server/multiplayer-stats.js` or the timer and resume hooks in `server/index.js` to revise those definitions.
- Use all-time rates since Multiplayer began, so a race crossing midnight cannot lift today's finish rate above 100%. Count starts as first starts plus rematches and use a separate finish metric to exclude older races in the deployment slot. Change the aggregation in `server/admin/public/panels/multiplayer.js` to use another window. Keep this panel's start in `stats_notes` independently of the older L1 date.
- Skip optional median room lifetime. Exact medians would need additional duration data. A later approximation could add a fixed histogram on room closure in `server/multiplayer-stats.js` and `server/index.js`.

## Needs a decision

None open.
