export type Level = 1 | 2 | 3;

export type Standing = {
  studentId: number;
  fullNameEn: string;
  currentLevel: Level | null;
  currentLevelStartedAt: Date | null;
  isMaster: boolean;
  updatedAt: Date;
};

export type Adjustment = {
  id: number;
  studentId: number;
  level: Level;
  points: number;
  reason: string | null;
  createdBy: number;
  createdAt: Date;
};

export const HIDDEN = { _id: 0, legacyId: 0 } as const;
