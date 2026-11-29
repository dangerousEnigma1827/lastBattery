export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export interface DifficultyPreset {
  readonly rooms: readonly [number, number];
  readonly astronauts: readonly [number, number];
  /** Most rooms a single (possibly branching) corridor may reach. Layout shaping only, never a cost. */
  readonly maxRoomsPerCorridor: number;
  /** Percent chance that a new room branches off an existing corridor instead of a room. */
  readonly branchChance: number;
  readonly loops: readonly [number, number];
  /** Target share of astronauts the optimal plan can save, in percent. */
  readonly targetRescuePercent: readonly [number, number];
  /** Whether the optimum may save everyone. */
  readonly allowRescueAll: boolean;
  /** Minimum quality score to accept a map without falling back to best-of-N. */
  readonly scoreThreshold: number;
}

export const PRESETS: Readonly<Record<Difficulty, DifficultyPreset>> = {
  easy: {
    rooms: [8, 10], astronauts: [4, 7], maxRoomsPerCorridor: 3, branchChance: 20, loops: [1, 1],
    targetRescuePercent: [85, 100], allowRescueAll: true, scoreThreshold: 45,
  },
  normal: {
    rooms: [9, 13], astronauts: [6, 11], maxRoomsPerCorridor: 3, branchChance: 25, loops: [1, 2],
    targetRescuePercent: [55, 75], allowRescueAll: false, scoreThreshold: 60,
  },
  hard: {
    rooms: [11, 15], astronauts: [8, 14], maxRoomsPerCorridor: 4, branchChance: 30, loops: [2, 3],
    targetRescuePercent: [40, 60], allowRescueAll: false, scoreThreshold: 70,
  },
};

/** Hard constraints shared by every difficulty. */
export const POD_DISTANCE: readonly [number, number] = [3, 7];
export const MIN_SLACK = 2;
export const MIN_OPPORTUNITY_ROOMS = 2;
