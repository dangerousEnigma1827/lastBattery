// Art-direction constants (see docs/art-direction.md). One place for every colour and height.

/** Projection heights in world units (1 cell = 1 m = 16 units, docs/world-scale.md). */
export const WALL_H = 38; // 2.4 m back and side walls
export const LOW_WALL_H = 7; // 0.45 m cut-away front walls, so rooms stay visible
export const CHAR_H = 25; // 1.55 m astronaut

export const HULL = {
  panel: '#ebe4d6',
  panelShade: '#d8cfbd',
  seam: '#b9af9c',
  baseboard: '#8b8274',
  top: '#46434a',
  topLight: '#6d6971',
  topEdge: '#2a282e',
  trim: '#b08a5a',
  exterior: '#9aa0a6',
  exteriorShade: '#7b8188',
};

/** The game's display face (also used by the DOM UI), for in-world signs, labels and prompts. */
export const DISPLAY_FONT = '"Lilita One", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';

export const SPACE = { top: '#1b1233', bottom: '#07080f', star: '#f3ecff' };
export const KEY_LIGHT = '#fff1d6';
export const SHADOW = 'rgba(28, 20, 36, 0.32)';

export const ACCENT = { amber: '#e3a72f', red: '#d64545', teal: '#2a9d8f', orange: '#e2701d', violet: '#7d5ba6', brass: '#c9a227' };

export interface RoomTheme {
  /** Floor base and its pattern colours. */
  readonly floor: string;
  readonly floorAlt: string;
  readonly floorLine: string;
  readonly pattern: 'tiles' | 'plate' | 'grate' | 'planks' | 'rubber' | 'vinyl' | 'chevron' | 'carpet';
  /** Accent stripe on the wall panels and signs. */
  readonly accent: string;
  /** Colour of the room's ceiling light pools. */
  readonly light: string;
  readonly sign: string;
}

export const ROOM_THEMES: Readonly<Record<string, RoomTheme>> = {
  medbay: { floor: '#dcece6', floorAlt: '#d2e5de', floorLine: '#b4cdc4', pattern: 'tiles', accent: ACCENT.teal, light: '#f4fffb', sign: 'MEDBAY' },
  engine: { floor: '#868a90', floorAlt: '#7c8086', floorLine: '#5f636a', pattern: 'plate', accent: ACCENT.amber, light: '#ffe2b0', sign: 'ENGINES' },
  reactor: { floor: '#7a5643', floorAlt: '#6c4a38', floorLine: '#3e2a20', pattern: 'grate', accent: '#f07a2a', light: '#ffc79a', sign: 'REACTOR' },
  control: { floor: '#7a5a46', floorAlt: '#715240', floorLine: '#5a4033', pattern: 'carpet', accent: ACCENT.brass, light: '#ffe9c4', sign: 'CONTROL' },
  comms: { floor: '#b86a4d', floorAlt: '#ad6146', floorLine: '#8f4c36', pattern: 'rubber', accent: ACCENT.teal, light: '#ffe6d6', sign: 'COMMS' },
  lab: { floor: '#cfe0cf', floorAlt: '#c5d8c5', floorLine: '#a9c1aa', pattern: 'vinyl', accent: ACCENT.violet, light: '#f6fff4', sign: 'LAB' },
  storage: { floor: '#bfa266', floorAlt: '#b3965c', floorLine: '#8d7546', pattern: 'plate', accent: '#3b3a36', light: '#fff0cf', sign: 'STORAGE' },
  cargo: { floor: '#c3a052', floorAlt: '#b7954b', floorLine: '#8e733a', pattern: 'plate', accent: ACCENT.amber, light: '#fff0cf', sign: 'CARGO' },
  crewQuarters: { floor: '#b68a60', floorAlt: '#a97f57', floorLine: '#8a6644', pattern: 'planks', accent: '#c0473a', light: '#ffe3bd', sign: 'QUARTERS' },
  cryoBay: { floor: '#dde7ee', floorAlt: '#d2dde6', floorLine: '#b5c4cf', pattern: 'tiles', accent: '#5aa7c9', light: '#f2f8ff', sign: 'CRYO' },
  escapePod: { floor: '#ecedf0', floorAlt: '#e2e4e8', floorLine: '#c3c7ce', pattern: 'chevron', accent: ACCENT.orange, light: '#fff4e6', sign: 'ESCAPE POD' },
};

export const CORRIDOR_THEME: RoomTheme = {
  floor: '#8f949b', floorAlt: '#878c93', floorLine: '#6b7077', pattern: 'plate', accent: ACCENT.amber, light: '#fff3dc', sign: '',
};

export const themeFor = (type: string): RoomTheme => ROOM_THEMES[type] ?? ROOM_THEMES.storage!;

export interface Suit {
  readonly body: string;
  readonly shade: string;
  readonly accent: string;
  readonly visorLight: string;
  readonly visorDark: string;
}

export const PLAYER_SUIT: Suit = { body: '#f5f2ea', shade: '#d7d0c2', accent: '#e2701d', visorLight: '#ffc766', visorDark: '#9c4f0f' };

/** Stranded crew: distinct suit colours, cool silver visors (so they read as "not you"). */
export const CREW_SUITS: readonly Suit[] = [
  { body: '#2a9d8f', shade: '#1f7a6f', accent: '#e9f5f2', visorLight: '#d9ecf7', visorDark: '#4b6475' },
  { body: '#e9c46a', shade: '#c9a24c', accent: '#5a4a1f', visorLight: '#d9ecf7', visorDark: '#4b6475' },
  { body: '#8e5a9b', shade: '#70457b', accent: '#f1e4f4', visorLight: '#d9ecf7', visorDark: '#4b6475' },
  { body: '#e76f51', shade: '#c4553a', accent: '#fbe7df', visorLight: '#d9ecf7', visorDark: '#4b6475' },
  { body: '#6c8ea4', shade: '#557487', accent: '#eef4f8', visorLight: '#d9ecf7', visorDark: '#4b6475' },
];

/** Small deterministic hash for visual-only variation (never used for gameplay). */
export function hash2(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Mixes two hex colours (t = 0..1). */
export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round((((pa >> s) & 255) * (1 - t)) + (((pb >> s) & 255) * t));
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`;
}
