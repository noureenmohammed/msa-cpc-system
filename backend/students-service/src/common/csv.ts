const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?\d[\d ]*$/;

type Cell = string | number | null | undefined;

export function toCsv(header: readonly string[], rows: Cell[][]): string {
  const escape = (cell: Cell) => {
    let value = cell === null || cell === undefined ? '' : String(cell);
    if (typeof cell === 'string' && FORMULA_TRIGGER.test(value) && !PLAIN_NUMBER.test(value)) {
      value = `'${value}`;
    }
    return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  };
  const lines = [header as Cell[], ...rows].map((row) => row.map(escape).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export type StudentExportRecord = {
  id: number;
  fullNameEn: string;
  fullNameAr?: string | null;
  universityId: string;
  email: string;
  gmail?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  faculty?: string | null;
  universityYear?: number | null;
  phoneCountryCode?: string | null;
  phone?: string | null;
  phone2CountryCode?: string | null;
  phone2?: string | null;
  vjudgeHandle?: string | null;
  codeforcesHandle?: string | null;
  discordHandle?: string | null;
  icpcFullName?: string | null;
  icpcEmail?: string | null;
  nationalIdVerified?: boolean;
  currentLevel?: number | null;
  isMaster?: boolean;
};

export const STUDENT_EXPORT_HEADERS = [
  'Full name (EN)',
  'Full name (AR)',
  'University ID',
  'Email',
  'Gmail',
  'Gender',
  'Date of birth',
  'Faculty',
  'University year',
  'Phone',
  'Phone (second)',
  'Training level',
  'VJudge handle',
  'Codeforces handle',
  'Discord',
  'ICPC name',
  'ICPC email',
  'National ID verified',
] as const;

const GENDER_LABEL: Record<string, string> = { male: 'Male', female: 'Female' };
const UNIVERSITY_YEAR_LABEL: Record<number, string> = { 1: 'Year 1', 2: 'Year 2', 3: 'Year 3', 4: 'Year 4', 5: 'Year 5+' };

export function formatPhone(countryCode?: string | null, phone?: string | null): string {
  if (!phone) return '';
  return countryCode ? `${countryCode} ${phone}` : phone;
}

export function trainingLevelLabel(currentLevel?: number | null, isMaster?: boolean): string {
  if (isMaster) return 'Master';
  return currentLevel ? `Level ${currentLevel}` : 'Not registered';
}

export function studentExportCells(s: StudentExportRecord): Cell[] {
  return [
    s.fullNameEn,
    s.fullNameAr,
    s.universityId,
    s.email,
    s.gmail,
    s.gender ? (GENDER_LABEL[s.gender] ?? s.gender) : null,
    s.dateOfBirth,
    s.faculty,
    s.universityYear ? (UNIVERSITY_YEAR_LABEL[s.universityYear] ?? null) : null,
    formatPhone(s.phoneCountryCode, s.phone),
    formatPhone(s.phone2CountryCode, s.phone2),
    trainingLevelLabel(s.currentLevel, s.isMaster),
    s.vjudgeHandle,
    s.codeforcesHandle,
    s.discordHandle,
    s.icpcFullName,
    s.icpcEmail,
    s.nationalIdVerified ? 'Yes' : 'No',
  ];
}

export function exportFilename(subject: string, kind: string, date: Date = new Date()): string {
  const slug = subject.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'export';
  return `${slug}-${kind}-${date.toISOString().slice(0, 10)}.csv`;
}
