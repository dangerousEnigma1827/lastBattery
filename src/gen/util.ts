import type { RoomId } from '../core/types';

const norm = (edges: readonly (readonly [RoomId, RoomId])[]) =>
  edges.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`)).sort().join(' ');

export const edgesEqual = (a: readonly (readonly [RoomId, RoomId])[], b: readonly (readonly [RoomId, RoomId])[]) => norm(a) === norm(b);

/** FNV-1a over bytes; a cheap stable digest for determinism checks. */
export function digest(parts: readonly (string | ArrayLike<number>)[]): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h ^= v & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const part of parts) {
    if (typeof part === 'string') for (let i = 0; i < part.length; i++) { mix(part.charCodeAt(i)); mix(part.charCodeAt(i) >> 8); }
    else for (let i = 0; i < part.length; i++) { mix(part[i]!); mix(part[i]! >> 8); }
    mix(0x7c);
  }
  return h.toString(16).padStart(8, '0');
}
