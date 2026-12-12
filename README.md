# Redline GP

[Play on Railway](https://redline-gp.up.railway.app/)

A browser racing game set on a 3.337 km interpretation of Monaco. Select a team and driver in **Garage**, then choose a balanced, high-downforce or low-drag setup. Drag the live car view to look around it.

## Racing

- **Single player** offers 1, 3 or 5 laps against seven AI cars, plus untimed free practice with a lap clock. The browser stores your personal best and preferences.
- **Multiplayer** lets the host copy an invitation link or send a five-character room code. Guests open the link and press **Join**. Duplicate entries are assigned an available driver. Each player can change seats before the host starts.
- The host can switch off **AI field** to limit the race to the people in the room. With AI on, the remaining seats fill automatically. Eight cars fit on the grid.
- A disconnected player hands control to the computer. In a lobby, hosting passes to the next person. A running race is closed to new arrivals. After the first human finishes, other players get up to 75 seconds to finish. The host can take the room back to the lobby for another race.

### Controls

| Action | Keyboard |
| --- | --- |
| Accelerate | W or ↑ |
| Brake | S, ↓ or Space |
| Steer | A and D or ← and → |
| Cycle chase, cockpit and close chase | C |
| Reset to the track | R |
| Open race menu | Esc |

Touch devices show separate pedals and steering buttons. Landscape gives the widest view. Solo sessions pause in the race menu. Online races keep running.

**First lap tip.** Start in free practice with high downforce. When all five lights go out, accelerate. Follow the gentle kink to the right before Sainte Dévote. Brake in a straight line when you see the red cue. Release the brake and use short taps to turn in. The speed shown for a corner is a guide from the simulation. Gears are automatic.

## Local development

Use Node 24 and npm. Run these commands in the project root.

```sh
npm ci
npm run dev
```

Open http://localhost:5173. The Node process hosts the Vite middleware and the socket endpoint on the same port. For a production build run `npm run build`, followed by `npm start`. Override the port with `PORT`.

## Verification

- `npm test` checks driving, grid selection, lap timing, contact, a keyboard-only lap and room behaviour. The room test starts a server on a free port.
- With the server running, `npm run test:browser` exercises the garage, driving, camera, room invite, multiplayer and mobile touch controls in Chrome via Playwright. Screenshots go to `test-results/`. Use `CHANNEL=chromium` to target an installed Playwright Chromium.
- `node tests/full-race.mjs` drives two automated WebSocket clients through a one-lap race in real time, compares their results and tests returning to the lobby. Allow several minutes. Set `URL` for either browser or full-race tests to use a server you manage.

## Implementation

The client draws an original open-wheel car, buildings, palms, boats and trackside scenery in Three.js. The engine and tyre sounds use Web Audio. The driving model simulates lateral tyre slip, weight transfer, aerodynamic grip, slipstream, braking, contact and hills. A speed-sensitive steering rack helps resolve short keyboard inputs. There is no automatic braking or steering around corners.

The server owns multiplayer physics at 60 Hz and sends snapshots at 20 Hz. Clients predict short intervals between snapshots. Solo play runs the same simulation in the browser. A single Node process serves the built files, `/health` and `/race` on Railway. Keep a single replica until room state is shared. Rooms live in memory and expire when the last player leaves or the service restarts.

## Scope and credits

This independent prototype has no official affiliation. The street layout is smoothed, road widths and elevation are approximated, and the scenery is interpretive. Cars share a physics model, with adjustable aerodynamics. Names and numbers identify entries in the interface. All helmets and car designs are original. The first build omits tyre wear, pit strategies, damage simulation and public matchmaking.

- The roster uses the [published 2026 opening lineup](https://www.formula1.com/en/latest/article/all-the-2026-f1-driver-numbers-confirmed-in-full.5rh7o9mPntG7NerzVk9onc).
- The centreline was derived from [Tomislav Bacinger's Circuit de Monaco data](https://github.com/bacinger/f1-circuits/blob/master/circuits/mc-1929.geojson), distributed under the [MIT licence](public/circuit-license.txt).
- The panorama and material maps use [Alps Field by Andreas Mischok](https://polyhaven.com/a/alps_field) and [Clean Asphalt by Dimitrios Savva](https://polyhaven.com/a/clean_asphalt) from Poly Haven under CC0.
- Type uses Anybody, Barlow and Barlow Condensed via Fontsource. The project depends on Three.js, ws, Vite and Playwright.
