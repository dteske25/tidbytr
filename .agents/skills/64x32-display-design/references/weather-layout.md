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

Known icons loop through sixteen 125 ms steps. Only the icon animates while the overview is visible. When daily data is available, the overview runs for four seconds before a cut to the forecast. The forecast holds for eleven seconds. Its 21-pixel columns center weekday labels, small condition icons, amber highs, and blue lows. Missing values use dashes.

Use the latest usable station observation for NOW. Use the forecast period's day/night flag when the station report omits it. Keep daily temperatures paired by the NWS period's local date. Adjacent identical frames may be coalesced, so verify total duration and pixel differences.
