# L10 · Retention and the play funnel

## Goal

Add a private Retention panel at order 150 to show whether players come back and where they drop off. Show DAU, WAU, new and returning profiles, D1 and days 2–7 retention, and daily visits, drivers, race starts and finishes. Count existing profiles as returning and exclude them from cohorts. Keep the game playable without storage and send only aggregates to the signed-in panel.

## Plan

1. Test the production schema, CLI output, IST midnight, duplicate reports, return windows, write failures and the authenticated response.
2. Keep the original players table intact. In the same SQLite file, add a first and latest driving day per digest plus daily totals. Use the original insert result to distinguish new profiles. The previous active day tells whether this is the first return in days 2–7. Count WAU from the latest day.
3. Send a visit once when the game loads and report driving again across IST midnight. Combine the visit and race slots with daily activity in the panel. Keep both requests independent of gameplay.
4. Use the admin kit for the tiles, chart, cohort table and daily funnel. Exercise the real routes under a test clock, inspect phone and desktop screenshots, document privacy and run the existing checks. Request one independent Astra review and merge through the PR after checks.

## Assumptions

- **IST and rolling weeks.** A day is the integer number of days since the Unix epoch after adding 330 minutes. This matches the owner's midnight, including for browsers elsewhere. WAU includes today and six previous days. Files are `server/retention.js`, `src/net/player-count.js` and the retention panels. Change the offset on both sides or the week length on the server to change future grouping. Historical day totals cannot be split into another timezone.
- **Completed windows and weighted rates.** A player counts once on the next day and independently once during days 2–7. Divide all returns by all eligible new profiles, giving each profile equal weight. Show the latest 14 non-empty cohorts and 14 calendar days of activity. This avoids counting partial windows as misses. Change the queries in `server/retention.js` and labels in the browser panel to change the weighting or range.
- **Anonymous visits.** L4 is absent from main. A same-origin POST on game load counts reloads and skips obvious bots. Compare counts across steps without linking visits or races to players. Multiple starts, online rooms and midnight can produce ratios above 100%. To switch to L4, replace the visit series in the server panel and remove the visit handler in `server/index.js` and `server/retention.js` and the call and helper in `src/main.js` and `src/net/player-count.js`.

## Needs a decision

None open.
