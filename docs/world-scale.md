# Last Battery — World-Scale Reference

**1 grid cell = 1 metre = 16 world units.** Every renderer dimension derives from this. Collision and generation already use it.

## Why the first prototype felt wrong (measured)

| Element | Prototype v1 | Real-world target | Problem |
|---|---|---|---|
| Astronaut height | 27 u (1.7 m) | 1.55 m (25 u) | fine on its own |
| Astronaut body width | 16 u (**1.0 m**) | 0.55 m (9 u) | twice as wide as a person |
| Helmet diameter | 15 u (**0.94 m**) | 0.62 m (10 u) | a head as wide as a desk |
| Back-wall height | 22 u (**1.4 m**) | 2.4 m (38 u) | walls shorter than the crew made everyone look like giants |
| Hospital bed | 2 × 3 m | 0.95 × 2.05 m | furniture at the wrong scale too |
| Camera | ~24 × 15 cells | ~21 × 12.5 cells, larger cells | characters were small on screen but large relative to the room |

## Reference dimensions (metres → world units)

| Thing | Width × depth × height | Notes |
|---|---|---|
| Astronaut | 0.55 × 0.35 × 1.55 m → 9 × 6 × 25 u | helmet 0.62 m (10 u); feet box (collision) 0.62 × 0.37 m (unchanged) |
| Doorway | 2.0 m wide, 2.1 m clear | 2 cells, lintel above |
| Corridor | 2.0 m wide | bulkhead ribs every 3 m |
| Back / side wall | 2.4 m (38 u) | cut-away front walls 0.45 m (7 u) |
| Room | 7–12 × 6–10 m | unchanged (generator) |
| Hospital bed | 0.95 × 2.05 × 0.65 m (mattress) | head section raised 0.35 m |
| Nightstand | 0.6 × 0.5 × 0.7 m | |
| Diagnostic pod | 1.0 × 2.2 × 1.1 m | canopy + overhead arm 2.0 m |
| Supply cabinet | 0.9 × 0.45 × 1.9 m | glass doors |
| Medical sink | 0.8 × 0.55 × 0.9 m | |
| Workstation desk | 1.4 × 0.7 × 0.75 m | monitors to 1.25 m, chair seat 0.5 m |
| Pod seat | 0.6 × 0.6 × 0.5 m (seat) / 1.2 m (headrest) | |
| Locker | 0.9 × 0.5 × 1.9 m | |
| Tank / fuel cell | ⌀ 0.7 × 1.6 m | |
| Plant | ⌀ 0.45 × 1.1 m | |

## Rules

- Props sit inside their logic footprint at their real size, aligned to the wall they back onto, with leftover space shown as floor. They are never stretched to fill the footprint.
- Heights are drawn straight up with the same scale as the floor (`screen y = y − height`).
- The camera shows about 21 × 12.5 cells, with cells of 34–72 px.
