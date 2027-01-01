# Changelog

## 0.13.3

- Adopt Teske Design across the dashboard, with local Geist fonts, larger touch controls, clearer delivery and preview states, and keyboard navigation. The 64×32 display output is unchanged.

## 0.13.2

- Add contributor workflows and automated checks for architectural boundaries and tested behavior. Display and dashboard behavior are unchanged.

## 0.13.0

- Add an optional Spotify and Steam now-playing ticker to the clock through Home Assistant. Refresh the ticker when activity changes during a clock slot.

## 0.12.3

- Blink alternating sun rays on the current and three-day forecast screens.

## 0.12.2

- Arrange the three-day weather forecast in centered columns with amber highs and blue lows.

## 0.12.1

- Apply the shared charcoal and deep red theme to the web dashboard.

## 0.12.0

- Show current NWS station conditions with a larger temperature for five seconds, then animate into a ten-second three-day forecast.
- Use one row per forecast day, with aligned highs and lows and native pixel animations.

## 0.11.0

- Organize the dashboard into Display, Screens, Settings, and Diagnostics.
- Add persistent switches for each screen type, including clock, with settings retained when turned off.
- Distinguish the last sent image, local preview, and predicted next selection. Skip targets the currently sent screen.

## 0.10.2

- Keep the sport visible on upcoming matchups and display each team's season record and top-25 ranking when available.

## 0.10.1

- Use two team rows for upcoming games, live scores, and finals, with ESPN logos and right-aligned scores.
- Show current-set points prominently during live volleyball with sets won below each abbreviation.
- Download and cache logos in the background so scores can render while artwork loads.

## 0.10.0

- Add six selectable college favorites across Nebraska, Iowa State, and Kansas.
- Rotate upcoming and final games alongside the clock. Keep live scores on screen during play. Show local start times and last-hour countdowns.
- Request immediate display on score changes, including volleyball set points, while honoring critical warnings, manual holds, quiet hours, and snooze.

## 0.9.0

- Configure multiple children in Personal screens or HA, with a name, birth date, and boy (blue), girl (pink), or neutral (green) style for each.
- Rotate children across age slots while preserving clock gaps, weather/stars cadence, and per-child history.
- Preserve legacy single-child configuration; removing all children disables age screens.

## 0.8.3

- Speed up star flight with 20 fps motion, 64 stars, and longer speed-linked trails. Preserve the seamless four-second loop and existing screen timings.

## 0.8.2

- Simplify the 12-hour clock to white time and a centered white date, separated by a one-pixel red line. Remove the top green bar, bottom blue rule, and AM/PM label in both rendering backends.

## 0.8.1

- Set default rotation to 30 seconds of clock between each 15-second weather, baby-age, and star-flight screen. Existing saved durations remain editable in Rotation.

## 0.8.0

- Default to a clock-led cycle with longer clock slots between weather, baby age, and stars (60/20 seconds).
- Add Rotation timing/mode controls and HA options; retain priority scheduling as an alternative.
- Persist the cycle cursor, preserve slot starts through data refreshes, skip unavailable items, and resume through clock after interruptions.
- Request foreground delivery at slot transitions, with background updates within a slot. Document physical timing limits and app-rotation setup.
- Add boundary-aware timers, graceful rendering-failure handling, and scheduler/runtime regression timelines.


## 0.7.0

- Change clock rendering to 12-hour time with AM/PM and no leading zero in both backends.
- Add a configurable baby-age screen with calendar-correct months/days, optional name, and local-timezone day changes.
- Add native animated star flight with a smooth four-second perspective loop.
- Add Personal screens settings, HA options, and a Personal & ambient source toggle. Both new screens follow quiet hours, snooze, cooldowns, and alert precedence.
- Migrate saved screen-policy keys and add real render/calendar/animation tests and previews.


## 0.6.0

- Restore stock-firmware Tidbyt API delivery through a stable installation alongside Store apps.
- Preserve scheduling, provider caches, quiet hours, and controls. Background ordinary updates coexist with Store apps; manual shows and critical alerts request immediate display.
- Add bounded cloud retries, credential redaction, HA credential migration/key rotation, and honest API-acceptance status. Remove the HDK listener and port 8788.
- Redesign weather with shared condition-specific day/night pixel artwork, readable temperature/high/low rows, and two-second icon animation while text stays still.
- Add a reusable pixel-display design skill, animation tests, and native/GIF review fixtures. Update installation and migration documentation.


## 0.5.0

- Add configurable priorities, dwell/cooldown rules, meaningful-change scheduling, and display history.
- Refresh providers independently with bounded requests and partial failure handling.
- Reject stale, corrupt, and superseded frames; automatically render a fresh clock fallback.
- Apply actions immediately, consume skips, expire manual holds, and preserve dashboard settings on restart.
- Separate published screens, previews, next candidates, freshness, and polling status.
- Bundle reviewed source for HA builds and require real Pixlet integration in release checks.

## 0.4.0

- Replace Tidbyt cloud push delivery with HDK local pull from `/current.webp`.
- Add a read-only display listener on port `8788` while keeping the Ingress dashboard on `8787`.
- Add `display_base_url` configuration and remove Tidbyt cloud credential options.
- Track last publish, current frame, last firmware pull, and polling-based online status.

## 0.3.0

- Add deterministic Pixlet display payloads so screen rendering can be tested reliably.
- Add renderer fixture tooling for reviewing panel WebP and PNG output.
- Add optional Pixlet visual layout tests for clock, forecast, NWS alert, and live score panels.
- Migrate upcoming game, live score, and final score panels to Pixlet templates.

## 0.2.0

- Add a Pixlet-backed renderer for clock, forecast, and NWS alert panels.
- Bundle pinned Pixlet 0.34.0 in the Home Assistant add-on image for amd64 and aarch64.
- Keep the existing Sharp renderer as a development and sports-panel fallback.
- Record scheduled render failures as not shown while returning concise preview render errors.

## 0.1.3

- Fix the default Tidbyt installation ID so it is alphanumeric and accepted by the Tidbyt API.
- Migrate the previous built-in `tidbytr-main` default to `tidbytrmain` during option normalization.
- Avoid Home Assistant add-on build failures before a matching release tag exists by making the Docker source ref configurable.

## 0.1.2

- Fix the dashboard white screen under Home Assistant Ingress by using relative Vite assets and Ingress-aware API URLs.
- Pin the add-on Docker source download to the matching release tag for reproducible Home Assistant builds.

## 0.1.1

- Fix Home Assistant add-on Docker builds by making the Dockerfile valid from the add-on folder build context.
- Remove deprecated `armv7` architecture from the add-on metadata.

## 0.1.0

- Initial V1 add-on package.
- Fastify API and React dashboard.
- 64x32 WebP renderer.
- Priority scheduler with skip, snooze, source toggles, and history.
- NWS weather and ESPN-style sports provider interfaces.
