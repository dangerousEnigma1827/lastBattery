# Last Battery

A browser spaceship-escape game (React + Canvas 2D, no game engine). Rescue as many astronauts as you can on a limited battery, then reach the escape pod. A Dynamic Programming solver then shows the best possible result on the same map.

## Battery rule

- Walking inside rooms and through corridors is free.
- Every entry into a different room costs 1.
- Every rescue costs 1.

**Total battery spent = room-to-room transitions + astronauts rescued.**

## Status

Phase 1 (logic core) is done: the RNG, rules, transition tracking, DP solver and map metrics live in `src/core`. Generation, gameplay and rendering follow in later phases.

## Commands

```sh
npm install
npm test           # full test suite
npm run typecheck  # TypeScript, no emit
```
