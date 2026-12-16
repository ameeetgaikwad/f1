# L12 · Fastest laps on Home

## Goal and plan

Show the first three public laps on the main menu, with a single action to open the existing in-game leaderboard. Keep Single player first and the car visible. Leave the first-visit briefing, direct invitations, room setup and racing alone.

1. Inspect the built game at desktop, portrait and short landscape sizes. Check keyboard, touch and controller routing.
2. Share the existing board read, rendering only three rows on Home. Keep the preview read-only and preserve the existing full-board recovery flow.
3. Exercise the built game with a temporary local database, run regressions and inspect captures. Review and verify against current main before merging. Check production with read-only requests.

## Assumptions and reversibility

- Use the in-game board's difficulty, initially Intermediate, then the last difficulty driven or selected on that board. Returning from an unstarted solo setup still resets that setup. Home always shows All time, including on return from This week.
- Replace the small Leaderboard link with one View full leaderboard button. Keep the server's ordering for ties, omit missing places and leave long names available on the full board.
- Share the current read across the immediate transition between Home and the matching board. Revalidate on later visits, tab changes and completed submissions. No timer, polling, new endpoint, new storage or analytics.
- Home, Back and preview reads never retry a submission. The coordinator confirmed that explicitly opening the full board should retain its existing pending-lap retry. Reverting the feature restores the old link. No migration or infrastructure change is involved.

## Verification

Baseline inspected at 1440×900, 1024×768, 768×1024, 390×844, 320×568, 812×375, 568×320 and 480×320. Use Node 24, the production build and the shared browser test lock.

## Decisions needed

None.
