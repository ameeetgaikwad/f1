# L11 · Race room roster

## Goal

A driver sharing an invite should be able to see who joined without losing their place in the race settings. Keep the car visible, distinguish connected people from projected AI and keep the host’s Start and Garage actions in place as the room fills.

## Plan

1. Start from public main. Inspect the room, the L6 identity and notification rules, controller navigation and the circuit backdrop.
2. Capture disposable local rooms and measure where the controls sit after the fonts load. Exercise a host and guest and fill the remaining seats with WebSocket clients.
3. Group the live count, list and guidance once. Place that group on the right when there is room. Preserve the existing reading and interaction order in the compact sheet.
4. Check the built game, transitions, small screens, focus and invitations. Keep captures and test logs outside the commit.

## Assumptions and decisions

- The screenshot shows a crop of the room. Use the space available in the viewport to choose the layout. Keep the existing dark broadcast surfaces, team colours, driver tags and names, role labels and blue count. No extra ready step or change to room rules.
- A connected player is one human seat in the lobby. Keep the count, projected AI, roles and start guidance from the existing room and player label code. In `src/ui/interface.js`, keep a single semantic list after the invite and before the settings. Removing the grouping element and corresponding layout rules in `src/ui/player-labels.css` restores the inline presentation.
- Split the room at 960 px wide and 601 px tall, above the existing 96:100 portrait boundary. This leaves room for the longest driver name alongside the role and space between the two columns to drag the car. Only the roster uses fixed positioning. The setup sheet remains the scroll container, and the compact layout keeps the list directly below the invite. Change the wide media query and the boundary cases in the player test together to move the split.
- The AI explanation disappears when the eighth person joins. Reserve two lines of difficulty text on desktop, or three for Hard in the narrower column. Removing the difficulty marker and the minimum heights would let the controls below that text move again.
- Keep the existing room notifications. Position them next to the desktop tools and outside the compact scroll area. The room-specific notice and controller guide selectors can be removed independently. On short screens, the smaller code type leaves enough space for the action and copy icon.
- Exercise the layout in `tests/browser/players.mjs` alongside the existing real local room lifecycle. Compare the same host at one, two, eight and back to two connected drivers. To reverse the layout expectation, remove the position checks and the extra fill and leave cycle while retaining the original identity and driving assertions.

## Needs a decision

None pending. Moving only the count would separate a number from the names it describes. Keep the names and guidance beside it, with the invite and all interactive settings in their current order.

## Evidence

### Before

In the production build of public `9044149`, the full eight-person host sheet overflowed by 149 px at 1152 × 720 and 154 px at 1280 × 720. At 1280 × 720 the top of Start race moved from 575 px with one player to 743 px with eight. The last human seat also removed the AI difficulty sentence. On a 320 × 568 guest screen, Copy invite could wrap to two lines.

### First pass

The placement assertion failed on the original room at 960 × 640. The first two-column build kept the control positions fixed through one, two and eight players. The left column covered too much of the car near the breakpoint, so both columns were narrowed. The initial width check also counted the intentional slant of the command backgrounds as overflow. The regression now measures that slant from the actual transform and checks both edges against the sheet, as well as checking content overflow.

### Second pass

The quick player run passed. A wider check in Chrome and WebKit found two issues. At 1280 × 720 the general two-line rule overrode the extra line that Hard needs when AI return. At 600 × 620 an invisible venue element left too little width for the footer driver, so the name wrapped into the setup area. Give the Hard rule priority and remove the hidden venue from the room’s footer layout. The player test now covers the full-to-two-player transition on Hard with qualifying enabled and checks access to the controls at 600 × 620.

The narrow landscape sheet keeps its dark wash behind the role labels. On desktop, compositing the roster background over solid white gives a contrast ratio above 10:1 for the blue count and tags, the least contrasting text on the roster.

### Third pass

On public main `bdbea28`, the player regression passed through one, two, eight and back to two humans in the same room. At 1280 × 720 the invite, Start race and Change car & driver stayed at 181, 462 and 520 px from the top. At 1152 × 720 they stayed at 176, 457 and 515 px. The full list needed no scrolling at either size. The Hard qualifying controls stayed in place when six drivers left. In the one-person capture the panel ended just below the invite guidance, above the car.

The regression checks the single visible player list and role labels, the two columns at 960 × 640, 1152 × 720, 1280 × 720, 1440 × 900 and 1920 × 1080, and a full compact room at 959 × 640, 768 × 1024, 600 × 620, 740 × 360, 568 × 320, 390 × 844 and 320 × 568. It scrolls each row and control into view and checks its bounds against the sheet, header, driver, notification and controller guide.

Additional local checks in Chrome and WebKit covered 32 distinct viewport sizes, each with one and eight players, all three difficulty levels, driver colours, long sample host notifications and space to drag the car. At 11 sizes, Chrome Tab navigation and a simulated controller in both browsers reached Garage with the focus outline visible. Inspected host, guest and host transfer captures from the built game. Phone and controller checks used emulation.

The production build, 201 unit tests, player, gamepad, input mode and invite checks passed. The local three-driver qualifying check also passed with the host rejoining in P2. All game runs used disposable loopback rooms and ran one at a time.

### Browser input check

The broader browser suite timed out at different start cues during the solo keyboard, solo touch and Hard multiplayer runs. A diagnostic capture showed both browser clients switching to controller cues partway through the run. For example, the host had “Press R2” while the test was waiting for “Press W”. The complete suite passed with no gamepad exposed to its keyboard, mouse and touch sessions. No game code or test assertions were changed for that run. Controller navigation, racing and input handoff passed separately with simulated controllers.

### Integration

Fast-forwarded the public base to `50c1254`, including the first-visit slides, Beginner and Intermediate driving updates and the solo difficulty reset. Kept the returning-driver setup for the host and tested fresh invite tabs. The build, all 224 unit tests, players, browser, social invites, gamepad, input modes and three-driver room qualifying checks passed. The keyboard, mouse and touch browser profile exposed no physical gamepad. The simulated-controller checks ran separately. Chrome and WebKit passed the viewport and focus checks again. The measured controls, list, count and footer matched the third pass in all 32 host, guest and transfer captures.
