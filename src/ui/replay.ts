// Replay model for the debrief: both routes advance one action per step, so step k on the timeline
// is the same moment on the map. Time t runs from 0 (start) to N (all actions done); at t = k a
// route has completed exactly k actions. Pure, so it can be tested without a canvas.

import type { Action } from '../core/rules';
import type { LogicalMap } from '../core/types';
import type { Point } from '../gen/geometry';
import { pointAlong, polylineLength, type RouteLeg } from '../gen/paths';
import type { TrailPoint } from '../game/session';
import { roomLabel } from '../game/hud';

/** Splits the recorded walk into one leg per action (the walking done before that action). */
export function trailLegs(trail: readonly TrailPoint[], actionCount: number): Point[][] {
  const legs: Point[][] = [];
  let last: Point = trail[0] ?? { x: 0, y: 0 };
  for (let i = 0; i < actionCount; i++) {
    const pts: Point[] = [last];
    for (const p of trail) if (p.step === i) pts.push({ x: p.x, y: p.y });
    const next = trail.find((p) => p.step === i + 1);
    if (next) pts.push({ x: next.x, y: next.y }); // where the action happened
    legs.push(pts);
    last = pts[pts.length - 1]!;
  }
  return legs;
}

export const legPoints = (legs: readonly RouteLeg[]): Point[][] => legs.map((l) => [...l.points]);

/** Where a route's walker is at time t (clamped to its own length). */
export function positionAt(legs: readonly (readonly Point[])[], t: number, start: Point): Point {
  if (!legs.length || t <= 0) return legs[0]?.[0] ?? start;
  if (t >= legs.length) { const l = legs[legs.length - 1]!; return l[l.length - 1]!; }
  const i = Math.floor(t), leg = legs[i]!;
  return pointAlong(leg, polylineLength(leg) * (t - i));
}

/** The part of a route walked by time t, as polylines (whole legs, then the current partial one). */
export function walkedBy(legs: readonly (readonly Point[])[], t: number): Point[][] {
  const out: Point[][] = [];
  const done = Math.min(legs.length, Math.floor(Math.max(0, t)));
  for (let i = 0; i < done; i++) out.push([...legs[i]!]);
  if (done < legs.length && t > done) {
    const leg = legs[done]!, upto = polylineLength(leg) * (t - done);
    const part: Point[] = [leg[0]!];
    let acc = 0;
    for (let j = 1; j < leg.length; j++) {
      const seg = Math.hypot(leg[j]!.x - leg[j - 1]!.x, leg[j]!.y - leg[j - 1]!.y);
      if (acc + seg >= upto) { part.push(pointAlong(leg, upto)); break; }
      part.push(leg[j]!); acc += seg;
    }
    out.push(part);
  }
  return out;
}

/** What an action was, in the player's words ("Entered Medbay", "Rescued someone in Lab"). */
export function describeAction(map: LogicalMap, a: Action | null, roomBefore: number): string {
  if (!a) return 'Start';
  if (a.kind === 'enter') return `Entered ${roomLabel(map.rooms[a.to]!.type)}`;
  if (a.kind === 'rescue') return `Rescued someone in ${roomLabel(map.rooms[map.astronauts[a.astronaut]!.room]!.type)}`;
  void roomBefore;
  return "Launched the escape pod";
}
