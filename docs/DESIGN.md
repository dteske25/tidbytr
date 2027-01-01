# Dashboard design

The original portfolio palette supplied local colors but no bundled fonts or shared control states. The approved dashboard refresh adopts the dteske crimson brand, dark appearance and comfortable density from [Teske Design 0.1.0-preview.1](https://github.com/dteske25/design.dteske.dev/tree/82695d0a432325d86db370d6a129c76551d15545). Use the app profile's native CSS subset. Keep hash links instead of tab widgets because these are Ingress destinations. No new client framework or network dependency.

The first task is comparing the last sent frame with a local preview. Keep the 2:1 pixel image, selected screen, delivery state and explicit send action distinct. Use Geist for interface text, Geist Mono for time and local status. The pixel T, empty matrix, Ingress layout and warm header glow are product overrides. The active link has a filled surface and aria-current. Keyboard users can skip to main. Keep switches, time inputs and disclosures native, visible focus, coarse targets and reduced motion. Preserve the distinction between delivery errors and an offline dashboard.

## Source ownership

The foundation, dteske theme, action, feedback, form and font files in src/web/design are local copies. Keep adjacent font license text and distribute both with the build. Import from src/web/src/theme.css and load product styles last in styles.css. On explicit upgrades compare against the pinned source, review differences and update this record. Preserve local overrides. Test the release build and read-only sample separately, inspect phone and desktop layouts, keyboard order, narrow fields, empty states and disabled writes.

For panel changes apply the [display design skill](../.agents/skills/64x32-display-design/SKILL.md) and inspect actual size and enlarged animated output. This dashboard decision leaves device rendering unchanged.
