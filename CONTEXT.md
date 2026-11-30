# Queue Helper: context for a new session

## The project
- **Queue Helper** is an oss!idle add-on. It forecasts what your queue does to your strain and XP. It replaces Queue Strain (`RaiLTC/queue-strain`, paused at 1.4.013).
- **Repos:**
  - `RaiLTC/queue-helper-beta`: where work happens. New versions are tested here first.
  - `RaiLTC/queue-helper`: the public one. 1.0.0 was pushed to main (`50c7c93`).
  - 7K Score Tracker (`7k-score-tracker`) is the model for how the window behaves: header drag, one fixed size, number fields, cursor.
- **Version:** 1.0.0 is on beta main (`8409767`) and public main. The `v1.0.0` tag is **not made yet**. The cloud session's git proxy only allows branch pushes (`ERR push contains a ref outside refs/heads/*`). Tag from a local machine:
  `git tag v1.0.0 origin/main && git push origin v1.0.0`
- **Public-repo differences:**
  - The README has no "beta repository" line.
  - `package.json` repository URL and `src/text.ts` changelog `fullUrl` point to `queue-helper`, not `queue-helper-beta`.
  - Keep these when copying beta to public.

## How the user works
- Reply in **caveman style**: short sentences, small words, few bullets. Stop only if told "talk normal".
- **Never commit or tag until the user says so.** Don't ask either. Answer the Stop hook's "commit" nag with one line: "Hook say commit. You say wait. No commit."
- When the user asks for the `.js` to test, build it (`npm run build`) and send `dist/queue-helper.js`.
- UI text follows Primer writing rules:
  - labels 3 words or fewer
  - short captions that don't repeat the label
  - no semicolons
- Motion follows the standards:
  - animate transform and opacity only
  - use the tokens `--dur-1..4`, `--ease-out`, `--ease-pop`
  - honor the kill switches: `.window.still`, reduced motion, and the `no-pages/no-charts/no-controls/no-particles/no-glow/no-xp-colors` classes

## Build and test
- `npm run build` writes `dist/queue-helper.js`.
- `npx tsc --noEmit -p .` type-checks.
- `node --test test/*.test.js` runs the tests (5 pass). Don't use plain `npm test`: it fails on Node 22, and that was true before this work.
- Stack: oss!idle add-on SDK (`@oss-idle/addon-sdk` 0.9.0, ReactAddon), shadow-root overlay `#queue-helper`, esbuild.

## Code map
- `src/QueueHelper.tsx`: the add-on.
  - scan / suggest / jam runs, each wrapped in `untilStopped` so Stop is instant
  - character picker
  - cursor z-index handling
- `src/core/`:
  - `scan.js`: `prepareScan`, `runScan`, `gainsOf`. Has the `MAX_QUEUE_HOURS = 3` guard.
  - `forecast.js`: simulator, cache, calibration.
  - `suggest.js`, `jam.js`, `levels.js`, `rules/routes.js`, `backgrounds.js`, `game.js`.
- `src/ui/App.tsx`: the window.
  - header drag through `--dx/--dy` and the CSS `translate` property
  - closing animations, fade
- `src/ui/pages/`: `XpPage` (Per Skill / Per Map, Check), `LevelsPage`, `SuggestPage`, `JamPage`, `SettingsPage`.
- `src/ui/components/`: `QueueForecast`, `MapDetail`, `Gauge`, `StrainBar`, `StrainGraph`, `StageFx`, `ScanBar`, `Header`, `controls` (`NumberField`), `Icon`, `ClosingFx`.
- `src/ui/motion.ts`: `useMotion`, `useCountUp`, `useLinger`, `useFoldList` (picked-map lists).

## Work since 1.0.0 (UNCOMMITTED in the cloud session, lost unless pushed)
The user's list, all done and checked in a Playwright preview, **not yet tested in game**:
1. **Stop** ends Scan / Suggest / Jam at once. The work underneath stops at its next check.
2. **Long-queue guard:** a queue over 3 h a pass gives the error `queueTooLong`.
3. **NumberField typing bug fixed:**
   - The game steals focus and hands it back mid-typing, which re-selected the number.
   - Now it selects only when clicked into (like 7K).
   - A blur counts only if focus is really gone 150 ms later.
4. **Window drag** by the header (not its buttons or picker). It stays on screen and keeps its place between opens.
5. **One fixed window size**, like 7K: `height: min(860px, 92vh)`. `.content` scrolls, and the header and rail stay put. This also stops 0-XP maps from resizing the window.
6. **Picked map:** Queue Forecast and Per Map both use `useFoldList`.
   - Only rows in view fold away. The others get `.gone`, which is `display: none`.
   - So there's no full-queue flash and less lag.
   - "All maps" scrolls back to where you were.
7. **Cursor on open:**
   - The overlay sits at z-index 99999, under the game cursor (100000), until the first mouse move.
   - Then it goes to 100001, so the system cursor shows.
8. **Cold snow:** the falling layer no longer rotates, since that swung flakes around the card's middle. Each flake spins on its own (`fx-spin`).

Changed files: `src/QueueHelper.tsx`, `src/core/scan.js`, `src/text.ts`, `src/ui/App.tsx`, `src/ui/components/Header.css`, `QueueForecast.tsx`, `StageFx.css`, `controls.tsx`, `src/ui/motion.ts`, `src/ui/pages/XpPage.css`, `XpPage.tsx`, `src/ui/styles.css`.

## Next
- The user tests the `.js` in game. Fix what they report.
- When they say commit: add a CHANGELOG entry, bump the version, push beta main, then copy to public `queue-helper` main with the public-repo differences above. The user tags.
