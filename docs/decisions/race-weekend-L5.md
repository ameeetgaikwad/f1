# L5 · Race difficulty

## Goal

Give the solo driver and private-room host a choice of Beginner, Intermediate or Hard AI at Sepang. Keep human controls and race rules unchanged. Supply the same setting to qualifying when L4 integrates L2.

## Plan

1. Measure the original AI with fixed entries and setups over complete 5,543 m laps. Verify Hard against that reference.
2. Tune the computer drivers' speed targets. Check valid laps, clean overtakes and full-distance races with the actual 60 Hz simulation.
3. Add an accessible pre-race choice, a saved solo preference, server validation and a read-only guest view. Test malformed inputs, reconnects and rematches.
4. Run the Node suite, production build, Playwright and two-client WebSocket races. Record measurements and integration instructions here.

## Assumptions and reversals

- The original pace is Hard. Keep it when scripts omit the setting. Reduce the AI speed target for the other levels in `src/sim.js`. To reverse the tuning, set the pace factors in `src/difficulty.js` to 1. No physics or human assists change.
- A fresh solo profile and a new room each start at Intermediate. Keep the solo preference separate from server settings so a host cannot change another driver's next solo race. Adjust the default in the shared validation module or remove the solo preference read and write in `src/main.js` to undo persistence.
- A room keeps its choice with AI off or every seat occupied. Explain that it has no effect there. Change that presentation in `src/interface.js` if needed. Hosts update the setting only in the lobby, using the existing settings message in `server.js`.
- An automatic substitute for a disconnected seat in a human-only race keeps its old pace. `src/race.js` records whether the starting field includes AI so a later connection loss cannot activate a dormant setting. Remove the `aiField` check to use the room pace for every substitute.

## Needs a decision

No blocking decision. For an empty AI field, the options are to hide the saved choice or to keep it visible with an inactive explanation. I recommend the latter so switching the field back on is predictable. That is the interim behavior.

## Integration for qualifying and controller navigation

- `src/difficulty.js` defines `beginner`, `intermediate` and `hard`. Use `validDifficulty(value)` to normalize storage and session inputs. Invalid input falls back to Intermediate. Partial or invalid settings updates preserve the room's last valid value.
- Pass the selected value to `race(entries, laps, difficulty)` in solo and on the server. Keep the same `state.difficulty` when qualifying changes the grid. For a qualifying AI lap use `botInput(car, cars, dt, state.difficulty)` with the same car setup and driver variation. The speed plan already accounts for wear, damage, traffic and the original variation by grid index. Do not scale times or apply a second modifier. The optional arguments default to Hard for old scripts.
- The server includes `difficulty` in every lobby and race snapshot. Only a host's lobby `settings` message updates it. Freeze it when qualifying or the race starts. Carry the field into the new race state after qualifying. Preserve the room's value through rematches.
- The buttons use `data-a="difficulty-beginner"`, `data-a="difficulty-intermediate"` and `data-a="difficulty-hard"` with `aria-pressed`. Handle them like gearbox choices. Read-only guests and human-only rooms have no difficulty buttons. Preserve focus across the menu redraw and the host's settings acknowledgement.

## Sepang measurements

In `tests/difficulty.test.js`, a fixed balanced car uses the same 60 Hz input path in isolation. Timing runs from the line to the next crossing. The driver starts in slot one and runs three laps without a tow. The first braking point is measured from the start line when brake pressure exceeds 5%.

| AI difficulty | Speed target factor | First brake | Lap 1     | Lap 2     | Lap 3     | Valid laps |
| ------------- | ------------------- | ----------- | --------- | --------- | --------- | ---------- |
| Beginner      | 0.80                | 181.8 m     | 137.284 s | 136.870 s | 139.068 s | 3/3        |
| Intermediate  | 0.91                | 199.9 m     | 124.911 s | 124.031 s | 126.109 s | 3/3        |
| Hard          | 1.00                | 212.0 m     | 117.684 s | 116.481 s | 118.477 s | 3/3        |

Hard matched the pre-change run. All nine timed laps were free of contact, repairs and penalties. In separate five-lap races, seven AI drivers passed a player who launched 12 seconds late. All eight cars finished at each level, with 105 valid AI laps across the three fields, overtaking and no repairs. AI finish times ranged from 674.553 to 706.045 s on Beginner, 615.343 to 641.556 s on Intermediate and 584.353 to 606.117 s on Hard. Close racing can still produce contact.

## Verification log

- Base `d511062` on `feature/difficulty`, Node 24.22.0. Installed with `npm ci`. All 67 base tests passed. Local production checks used port 55185.
- `npm test` passed 73 tests, including matching car states for automatic and manual inputs, braking, damage, practice and a temporary substitute. A separate check keeps player progress outside local traffic from changing AI commands. `npm run build` passed and `npm run test:assets` matched all 27 files.
- Chrome's `npm run test:difficulty` read the first AI marker on the cockpit map 25 s after lights-out. The three positions were about 12.6%, 14.6% and 16.1% around the circuit. Keyboard selection, phone taps in both orientations, a reload, bad storage, the guest view and both players' separate solo choices passed. `npm run test:browser` also passed.
- A 320 × 568 phone host plus seven WebSocket clients filled the room. The inactive message appeared, Hard returned when a seat opened, the scrolled lobby stayed in place and all seven clients received matching human-only starting snapshots. Mobile WebKit emulation passed the phone setup check and `npm run test:webkit` after a startup timeout.
- `npm run test:reconnect` passed after the test was updated to wait for a replacement socket's first snapshot before reading its car. Both the on-grid and stopped-wreck reconnects preserved Beginner. The seat, jump penalty, damage, position, recovery and exit checks passed. The adjusted 1152 × 720 screen showed all race setup and launch instructions without scrolling.
- The first real-time races timed out during heavy machine load. With both front-row players holding still, AI queued behind them. A simulation confirmed they moved once a lane opened. The second pass used one normal launch and one late start. AI finished but the scripted clients fell behind under renewed load. The checks keep the original timeout and require every driver to finish a valid lap.
- Pending a quiet test window, run `npm run test:race` with `DIFFICULTY` set to each of the three values. Check the two clients' classifications, six AI finish times and matching rematch rooms. Physical devices, the combined qualifying flow and controller menu navigation are outside this isolated verification.
