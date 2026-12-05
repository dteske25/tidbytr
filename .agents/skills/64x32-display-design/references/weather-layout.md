# Weather pixel budget

Black background, with no decorative frame. Positions are native pixels from the top-left.

| Element | Origin | Budget | Style |
| --- | --- | --- | --- |
| Animated icon | 3,1 | 16x16 | Shared hand-authored sprites |
| Temperature | 26,0 | 36x12 | Pixlet 6x13, warm white |
| Source | 26,12 | 36x5 | NOW for a station reading, FCST for a forecast period |
| Condition | 3,18 | 58x6 | tom-thumb, bounded 13-character vocabulary |
| High | 3,25 | 28x6 | Amber HI label |
| Low | 35,25 | 28x6 | Blue LO label |

Sharp uses its 3x5 bitmap font, doubled temperature digits and a small F unit in the same regions. Wind and the full scrolling paragraph are intentionally omitted. Do not add another line without changing the pixel budget.

Known icons loop through sixteen 125 ms steps. Text stays still in both views.

With daily data, the overview uses a larger native bitmap temperature in x=25–62, y=7–23, a condition icon at x=4, y=7, a NOW or FCST label at x=2, y=0, and a summary at x=2, y=26. That overview runs for five seconds. The overview divider sits at y=5.

The forecast phase runs for ten seconds, including a 625 ms handoff. The outgoing icon gets smaller as it moves toward the first forecast column. Outgoing text dims in place, then complete forecast columns appear from left to right. The clock-led slot returns to the clock after one pass.

| Forecast element | Vertical position | Budget |
| --- | --- | --- |
| Day labels | y=2 | 11x5 |
| Animated icons | y=9 | Up to 13x9 |
| Highs and lows | y=19 and y=25 | 15x5 each |
| Dividers | y=2 | 1x28 between columns |

Column centers are spaced evenly for one, two, or three forecast days. Horizontal icon alignment uses the occupied bounds of the entire animation cycle to keep sprites from drifting when individual pixels change.

Sunny and partly sunny columns blink together. Other icons keep staggered phases. Missing values use dashes.

Use the latest usable station observation for NOW. Use the forecast period's day/night flag when the station report omits it. Keep daily temperatures paired by the NWS period's local date. Adjacent identical frames may be coalesced, so verify total duration and pixel differences.
