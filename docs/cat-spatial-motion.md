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

## Stage 2: adjacent-area transitions and car occlusion

An animation requires consecutive confirmed hours, the same cat in both snapshots, a known LOT↔ALLEY change, clear surveyed ground and no other cat in either affected area. It starts from the last painted pose on its surveyed ground path. No such route is inferred on first load, stale/failed reads, skipped hours, or an unsurveyed starting pose. Cats no longer observable are removed immediately rather than held visibly through the transition.

The connector crosses the forecourt on the open side of the car. Where the short under-bumper excursion is enabled, the car silhouette and post clip the crouching sprite and exposure is reduced; the footpath avoids the wheels. This is a visual interpretation of the recorded transition, not its real route or evidence that the cat went under the car. Reduced motion uses the existing discrete placement. Reverting the Stage 2 Web commit restores the previous renderer; do not change the feed or data.

The Stage 2 extension surveys the paved car-side apron and a deeper ALLEY route; it deliberately excludes the unseen rear of the vehicle and any passage through masonry. A separate short singleton LOT shelter scene can pause beneath the visible front bumper, with rain shortening its wait and modestly lengthening shelter time. The confirmed count and area hint continue to come from the same feed. The renderer's visible/occluded breakdown is labeled cosmetic and does not diagnose missing data. A confirmed consecutive disappearance may dissolve at its last local pose in under 0.62 seconds, not move to an unobserved destination. During sources unavailable or reduced motion old actors are removed immediately.

## Stage 3: surveyed low stone cap

The ALLEY vignette follows the paved route to the low foreground stone cap, then uses a short takeoff, airborne arc, supported landing and two measured cap footpoints before resting. It returns along the same surveyed route. The ground projection and rendered elevation are separate so a shadow stays on the current supporting surface and an airborne cat does not walk. The higher right wall is not used without a proven route. Stage 3 does not infer or publish a route, action or elevation in the underlying cat records; only a singleton in a currently confirmed area is eligible. Revert the Stage 3 Web commit to disable this vignette while keeping approved Stage 2 behavior.

## Stage 4: quiet activity and shared ground

The body presentation is scheduled locally by ID, and uses the existing atlas with subtle pose and breathing/ear/tail variation rather than adding network loads. It does not override explicit source actions, verified changes, under-car shelter, or wall scenes. Shared-area motion uses the fixed collision-aware layout and short tested ground clearance; when clearance cannot be established cats keep their separate resting positions. The crowded-area effect does not imply competition or social ties. Narrow viewports use a slower presentation cadence; visibility updates never change weather/position polling. Changes can be rolled back by reverting the Stage 4 Web commit.

### Quiet rhythm (v28)
The browser opts into `quiet:true` for body state, surveyed movement, crowd,
shelter and perch. No feed field, Cat ID, atlas size, geography or schedule is
changed. Reverting this release commit restores the prior visuals without
reverting the v3 feed, weather code or LINE.
- Solo: starts seated (2–15 min) or sleeping (15–45 min), then walks at the
  existing depth-scaled speed on the surveyed loop, with multi-minute rest
  away from the anchor. Washing can end in a seated hold rather than a walk.
- Crowd: the first attempt is delayed 3–7 min; completed attempts wait 8–16
  min. Only a freely standing/looking cat can start. A safe returning loop
  uses a different line rather than retracing the outgoing steps where possible.
- Shelter: about 5–29 min (rain extends the hold); perch: about 3–20 min
  supported, after a grooming bout. Cooldowns are at least 18–25 min for
  shelter (depending on rain) and 30 min for perch. Changed authoritative
  location/action still preempts a vignette.
- Postures progress on the existing foreground animation clock, expressed in
  milliseconds, without accelerated animation time. Background tabs and
  sleep do not fast-forward the staged cats; the forecast and latest feed
  still refresh on resume. The motion code never writes to the feed.

### Neighborhood routes (v29)
These are Web-only footpoint coordinates on the fixed image, with no
meaning as engine coordinates. `neighborhoodLoops` lists all available
ground waypoints and their verified connections, `scenicRest` lists
crowded rest pins, and `stageThreeGeometry` and `stageTwoShelterPath`
retain the low left ledge and under-bumper paths.
- ALLEY: near roadway, across the foreground, middle and far mouth, and
  right road edge (not the right stone wall). LOT: drive/front apron and
  outer edge; no path across adjoining ALLEY simply to fill the image.
- ID deterministically favors one route twice per itinerary; other routes
  remain available. The first view can open on a full-duration rest away
  from the representative point. A valid same-area reread keeps that pose.
- One eligible ALLEY cat can take the existing climb at a grounded look
  opportunity after a rest, after 8 minutes of visible eligibility, with
  at least 30 minutes from the previous visit's end. Route time pauses
  during a climb or shelter visit, then continues back at the same pin.
  The right wall, loading platform, and indoor/air-conditioner territory
  remain excluded when a physically grounded route cannot be certified.
- A scope-limited revert of v29 returns to v28. Feed, simulation and
  layout's sprite sizing remain unchanged.
