# Spatial motion in the current observation window

The public feed establishes which cats were observable in which area at the last checkpoint. Normalized footpoints, motion, facing, gait and rest in the browser are scenery presentation only. They are not an observation of actual paths, coordinates, or individual behavior.

## Stage 1: small ground routes

- Surveyed ALLEY road and LOT forecourt paths use the fixed 1672×941 camera plate. The paths exclude the car, post, curb, and wall ground footprints. The parking path stays in front of the car; no under-car or high-level path is enabled.
- Only a clear single-cat canonical street placement in an area is eligible for a ground route. A shared zone uses the existing separated layout, and an unsupported feed layout does not get a speculative route.
- Position animation is driven by the existing foreground renderer's elapsed clock and is independent of weather and network refreshes. The motion module has no I/O or scheduling authority. No history is generated or written back. Existing weather and per-position lighting remain active.
- A freshly unavailable or non-observable cat is still removed per the existing feed rules. Actual inter-zone transitions are not rendered as a path in this stage.
- Existing shared-area placements, visibility, hint markers, and the source of the weather and cat feed remain unchanged.

## Rollback

Revert the Stage 1 Web commit on main. This only restores the renderer version and removes the new motion module; do not change the current v3 Apps Script endpoint, the feed contract, scheduled transitions, data, or LINE. Check GitHub Pages deployment, then reload `/cat/` to confirm the previous renderer and current feed.
