export type Level = 1 | 2 | 3;
export type Semester = 'first' | 'second';
export type Status = 'pending' | 'active' | 'passed' | 'failed';
export type Side = 'front' | 'back';

export type Student = {
  id: number;
  fullNameEn: string;
  fullNameAr: string | null;
  email: string;
  universityId: string;
  gmail: string | null;
  gender: 'male' | 'female' | null;
  faculty: string | null;
  dateOfBirth: string | null;
  phoneCountryCode: string | null;
  phone: string | null;
  phone2CountryCode: string | null;
  phone2: string | null;
  universityYear: number | null;
  universityYearConfirmedYearId: number | null;
  universityJoinYear: number | null;
  universityJoinIntake: 'september' | 'february' | null;
  nationalId: string | null;
  nationalIdVerified: boolean;
  nationalIdFrontFileId: string | null;
  nationalIdBackFileId: string | null;
  discordHandle: string | null;
  icpcEmail: string | null;
  icpcFullName: string | null;
  vjudgeHandle: string | null;
  codeforcesHandle: string | null;
  hasProgrammingBackground: boolean | null;
  currentLevel: Level | null;
  currentLevelStartedAt: Date | null;
  isMaster: boolean;
  createdAt: Date;
};

export type AcademicYear = {
  id: number;
  label: string;
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
  currentSemester: Semester;
  attendanceThresholdPercent: number;
  registrationsLocked: boolean;
  ecpcRegistrationOpen: boolean;
  nationalIdUploadFolderUrl: string | null;
  createdAt: Date;
};

export type Enrollment = {
  id: number;
  studentId: number;
  academicYearId: number;
  semester: Semester;
  level: Level;
  status: Status;
  createdAt: Date;
};

export const HIDDEN = { _id: 0, legacyId: 0 } as const;
