import { describe, expect, it } from 'vitest';
import { corridorComponents, deriveEdges, floodWalkable } from './geometry';

/** Builds a grid from ASCII: '#' wall, digits = room floor of that room, ',' corridor, '+' door, ' ' void. */
function grid(rows: string[]) {
  const height = rows.length, width = rows[0]!.length;
  const cells = new Uint8Array(width * height);
  const roomOf = new Int16Array(width * height).fill(-1);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const i = y * width + x;
    if (ch === '#') cells[i] = 1;
    else if (ch === ',') cells[i] = 3;
    else if (ch === '+') cells[i] = 4;
    else if (/\d/.test(ch)) { cells[i] = 2; roomOf[i] = Number(ch); }
  }));
  return { width, height, cells, roomOf };
}

describe('deriveEdges (room adjacency from real corridors)', () => {
  it('a corridor between two rooms gives one edge', () => {
    const g = grid([
      '##########',
      '#00+,,+11#',
      '##########',
    ]);
    expect(deriveEdges(g)).toEqual([[0, 1]]);
  });

  it('a branching corridor reaching three rooms makes all three mutually adjacent', () => {
    const g = grid([
      '###########',
      '#00+,,,+11#',
      '####,#####',
      '    ,     ',
      '####+#####',
      '#222222222#',
      '###########',
    ].map((r) => r.padEnd(11, ' ')));
    expect(deriveEdges(g)).toEqual([[0, 1], [0, 2], [1, 2]]);
    expect(corridorComponents(g).map((c) => c.rooms)).toEqual([[0, 1, 2]]);
  });

  it('separate corridors stay separate; a room in between is not skipped', () => {
    const g = grid([
      '##############',
      '#00+,+11+,,+2#',
      '##############',
    ]);
    expect(deriveEdges(g)).toEqual([[0, 1], [1, 2]]);
  });

  it('a corridor that only touches a wall (no door) does not connect that room', () => {
    const g = grid([
      '#########',
      '#00+,,#1#',
      '#########',
    ]);
    expect(deriveEdges(g)).toEqual([]);
    expect(corridorComponents(g)[0]!.rooms).toEqual([0]);
  });
});

describe('floodWalkable', () => {
  it('walks floor, doors and corridors but not walls', () => {
    const g = grid([
      '#######',
      '#0+,+1#',
      '#######',
      '#2222##',
    ]);
    const seen = floodWalkable(g, 1, 1);
    expect(seen[1 * 7 + 5]).toBe(1); // room 1 reached through the corridor
    expect(seen[3 * 7 + 1]).toBe(0); // room 2 is walled off
    expect(floodWalkable(g, 0, 0).every((v) => v === 0)).toBe(true); // starting on a wall reaches nothing
  });
});
