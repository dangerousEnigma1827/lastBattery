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

Gameplay, rendering and UI follow in later phases.

## Commands

```sh
npm install
npm test           # full test suite
npm run typecheck  # TypeScript, no emit
npm run sweep      # 2000 fully verified seeds per difficulty, prints a report
```
