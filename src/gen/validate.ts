// Structural checks tying the visual geometry to the logical map (plan §5.4, structural part).

import { edgesEqual } from './util';
import type { LogicalMap } from '../core/types';
import {
  cellOf, corridorComponents, deriveEdges, DOOR, FLOOR, floodWalkable, isWalkable, OBSTACLE, VOID,
  type WorldGeometry,
} from './geometry';

export function geometryProblems(
  logical: LogicalMap, g: WorldGeometry, trackedComponents: readonly (readonly number[])[], maxRoomsPerCorridor: number,
): string[] {
  const p: string[] = [];
  const { width, height, cells, roomOf } = g;
  if (cells.length !== width * height || roomOf.length !== width * height) return ['grid size mismatch'];
  if (g.rooms.length !== logical.rooms.length) p.push('room count differs between geometry and logical map');
  const at = (x: number, y: number) => cells[y * width + x]!;

  // Room floors: exactly the rectangles (floor or obstacles), labelled with their room id.
  let labelled = 0;
  const isRoomCell = (k: number) => k === FLOOR || k === OBSTACLE;
  g.rooms.forEach((r, id) => {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (!isRoomCell(at(x, y)) || roomOf[y * width + x] !== id) p.push(`room ${id} floor broken at (${x}, ${y})`);
        else labelled++;
      }
    }
  });
  let floorCells = 0;
  for (let i = 0; i < cells.length; i++) {
    if (isRoomCell(cells[i]!)) floorCells++;
    else if (roomOf[i] !== -1) p.push(`non-floor cell ${i} has a room label`);
  }
  if (floorCells !== labelled) p.push('floor cells exist outside room rectangles (rooms overlap or leak)');

  // Enclosure: walkable space never touches the void or the grid border.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isWalkable(at(x, y))) continue;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) { p.push(`walkable cell on grid border (${x}, ${y})`); continue; }
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (at(nx, ny) === VOID) p.push(`walkable cell (${x}, ${y}) opens onto the void`);
      }
    }
  }

  // Doors sit between their room's floor and corridor space.
  for (const d of g.doors) {
    for (const [x, y] of d.cells) {
      if (at(x, y) !== DOOR) { p.push(`door ${d.id} cell (${x}, ${y}) is not a door`); continue; }
      const touchesRoom = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([nx, ny]) => roomOf[ny! * width + nx!] === d.room);
      if (!touchesRoom) p.push(`door ${d.id} does not touch room ${d.room}`);
    }
  }

  // Everything walkable is reachable from the spawn.
  const [sx, sy] = cellOf(g.spawn);
  if (roomOf[sy * width + sx] !== logical.start) p.push('spawn is not in the start room');
  const reach = floodWalkable(g, sx, sy);
  for (let i = 0; i < cells.length; i++) {
    if (isWalkable(cells[i]!) && !reach[i]) { p.push(`walkable cell ${i} unreachable from spawn`); break; }
  }
  const [px, py] = cellOf(g.podConsole);
  if (roomOf[py * width + px] !== logical.pod) p.push('pod console is not in the pod room');
  else if (!reach[py * width + px]) p.push('pod console is blocked');

  // Astronauts: on their own room's floor, reachable, not stacked.
  if (g.astronauts.length !== logical.astronauts.length) p.push('astronaut count differs');
  g.astronauts.forEach((pt, id) => {
    const [cx, cy] = cellOf(pt);
    const room = logical.astronauts[id]?.room;
    if (cx < 0 || cy < 0 || cx >= width || cy >= height || roomOf[cy * width + cx] !== room) p.push(`astronaut ${id} is not on room ${room} floor`);
    else if (!reach[cy * width + cx]) p.push(`astronaut ${id} unreachable`);
    g.astronauts.forEach((q, j) => {
      if (j <= id) return;
      const [qx, qy] = cellOf(q);
      if (Math.max(Math.abs(qx - cx), Math.abs(qy - cy)) < 2) p.push(`astronauts ${id} and ${j} too close`);
    });
  });

  // Props: solid, inside their room, never on a door's inner cell.
  for (const pr of g.props) {
    const room = g.rooms[pr.room]!;
    const inside = pr.rect.x >= room.x && pr.rect.y >= room.y && pr.rect.x + pr.rect.w <= room.x + room.w && pr.rect.y + pr.rect.h <= room.y + room.h;
    if (!inside) p.push(`prop ${pr.id} leaves room ${pr.room}`);
    for (let y = pr.rect.y; y < pr.rect.y + pr.rect.h; y++) for (let x = pr.rect.x; x < pr.rect.x + pr.rect.w; x++) {
      if (at(x, y) !== OBSTACLE) p.push(`prop ${pr.id} cell (${x}, ${y}) is not solid`);
    }
  }
  const propCells = g.props.reduce((n, pr) => n + pr.rect.w * pr.rect.h, 0);
  if (propCells !== cells.filter((k) => k === OBSTACLE).length) p.push('obstacle cells without a prop (or overlapping props)');

  // Corridors: the grid's actual corridor stretches match the layout's bookkeeping and the logical edges.
  const comps = corridorComponents(g).map((c) => c.rooms);
  const key = (rs: readonly (readonly number[])[]) => rs.map((r) => r.join(',')).sort().join('|');
  if (key(comps) !== key(trackedComponents)) p.push('corridor stretches on the grid differ from the layout (accidental merge or split)');
  for (const c of comps) {
    if (c.length < 2) p.push(`a corridor reaches only ${c.length} room(s)`);
    if (c.length > maxRoomsPerCorridor) p.push(`a corridor reaches ${c.length} rooms (max ${maxRoomsPerCorridor})`);
  }
  if (!edgesEqual(deriveEdges(g), logical.edges)) p.push('logical edges differ from corridor connectivity');
  return p;
}
