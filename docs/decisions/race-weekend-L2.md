# L2 · One-lap qualifying

## Goal

Let a solo driver or private-room host choose one flying lap before a race. The authoritative times must place the same drivers and setups into fresh cars on the actual grid. No skipping or restarting qualifying. Keep the existing quick race and both practice sessions available.

## Plan

1. Keep a single simulation for the browser and server. Add an isolated rolling approach, one measured lap, a short grid reveal and the normal competitive start.
2. Separate room ownership from car order. Bind controls, reconnects and rematches to the driver's original identity and reject stale qualifying input.
3. Show the choice, rules, crossings, remaining time, classification and race position on desktop and touch.
4. Prove actual grid coordinates, start and classification in simulation, synchronized clients and Playwright. Run regression tests and a production build before handoff.

## Assumptions and reversals

- Use the existing solo P4 and room entry order to resolve equal milliseconds and all no-times, after valid times. This preserves the old grid as the fallback. Change `qualifyingOrder` in `src/qualifying.js` and its tests to use a different seed.
- Start together 400 m before the line at 216 km/h. All drivers get the same clean air and initial conditions. All eight AI starting slots completed a clean simulated lap in about 112–115 seconds in a baseline probe. A three-minute session and 20 seconds stationary or disconnected allow recovery while bounding the wait. Adjust `flyingStart`, `SESSION_SECONDS` and `IDLE_SECONDS` in `src/qualifying.js` and the gameplay documentation to retune them.
- A cut, recovery or pit entry invalidates the whole attempt, including the approach. Finish the lap or time out. The racing car, penalties, personal-best logic and five lights begin afresh. Change the validity rules in `src/race.js` and the setup copy in `src/interface.js` to relax them.
- Use an automatic seven-second grid reveal. This lets drivers read their place without another vote or an idle-player block. Adjust `LINEUP_SECONDS` in `src/qualifying.js` to change the delay.
- Preserve the existing seat reservation and host succession policy. Freeze an absent qualifier while the shared session continues, so a replacement computer cannot earn pole for a disconnected driver. Restore normal AI takeover for the race. Change the qualifying branch of `server.js` leave/resume and the `absent` check in `src/race.js` to change this policy.

## Integration

The race options accept `{ qualifying, difficulty }`. The same `botInput` path receives the difficulty in both sessions. Combine the independent menu and room difficulty settings with these options. Complete or skip any tutorial before calling `solo` in `src/main.js` so it never consumes the lap clock. Preserve focus handling for the `qualifying-off` and `qualifying-one` buttons. The pause menu has no restart in the qualifying or lineup phase.

## Needs a decision

None outstanding. The user chose exactly one flying lap. For timing ties the alternatives are order of crossing or original grid order. The recommendation and interim implementation use original grid order so network delays cannot decide a tie.

## Verification

- `npm test` passed 76 checks, including timing interpolation, a clean simulated driver moving from P4 to pole, a recovery dropping the same entry to P8, ties, missing times, a final-tick cut, a pit entry, damage, timed repairs, penalties and host-only rematches. A network test covers a disconnect during qualifying.
- `npm run build` passed. `npm run test:assets` matched all 27 assets. `npm run test:browser` passed the existing desktop and touch paths.
- The solo Playwright run checked that Off opens the P4 grid, both practice modes start directly, and a player with an invalid attempt takes P8 behind seven valid laps. A held simulated R2 did not incur a jump penalty. The launch capture was delayed until a Turn 1 crash, so the test now lifts sooner and checks for a clean launch before capture.
- Both network clients observed a guest lap of 1:56.243 taking P1 at (−5, −2.65) m and the host's invalid lap taking P2 at (−12, 2.65) m. After a host reconnect and the five lights, the two starting positions advanced to 21.1968 m and −8.5587 m. Only the deliberate early press received five seconds.
- Pending a quiet testing window, verify the network race through classification and rematch, the paired browser journey, the revised launch capture and the browser reconnect regression. Earlier real-time runs encountered a barrier impact or timeout during heavy concurrent rendering. Keep the full assertions and time limits.
