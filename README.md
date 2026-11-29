# Last Battery

A browser spaceship-escape game (React + Canvas 2D, no game engine). Rescue as many astronauts as you can on a limited battery, then reach the escape pod. A Dynamic Programming solver then shows the best possible result on the same map.

## Battery rule

- Walking inside rooms and through corridors is free.
- Every entry into a different room costs 1.
- Every rescue costs 1.

**Total battery spent = room-to-room transitions + astronauts rescued.**

## Status

- **Phase 1 (logic core):** RNG, rules, transition tracking, DP solver and map metrics in `src/core`.
- **Phase 2 (procedural generation):** seeded ship layouts, corridors (branching and L-shaped), room graph derived from the real corridors, astronaut distribution, battery calibration and validation in `src/gen`.

- **Phase 3 (greybox gameplay):** room props, feet-box collision, 4-direction movement, room tracking through the Phase 1 rules, locked doors at 0 battery, rescues, escape pod, follow camera and a playable greybox in `src/game`, `src/render` and `src/main.ts`.

Art, audio, menus and the DP results screen follow in later phases.

## Play the greybox

```sh
npm run dev   # then open the printed URL, e.g. http://localhost:5173
```

Controls: WASD or arrow keys move (4 directions), E or Space rescues the nearest astronaut / launches the pod, R twice restarts the same map, N twice starts a new map, G toggles the debug overlay (room ids and graph edges). Add `?seed=LB-XXXX&d=easy|normal|hard` to the URL to replay a specific map.

## Commands

```sh
npm install
npm test           # full test suite
npm run typecheck  # TypeScript, no emit
npm run sweep      # 2000 fully verified seeds per difficulty, prints a report
```
