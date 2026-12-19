import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { exportFilename, STUDENT_EXPORT_HEADERS, studentExportCells, toCsv } from './common/csv';
import { bad, Body, checkFullName, FACULTIES, isOldEnough, optional, positive, text } from './common/validate';
import { zip } from './common/zip';
import { DatabaseService } from './database';
import { ServicesClient } from './services.client';
import { HIDDEN, Side, Student } from './types';
import { YearsService } from './years.service';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const BUCKET = 'national_id_images';

const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const gmailPattern = /^[^@\s]+@gmail\.com$/i;

function imageType(bytes: Buffer): { extension: string; contentType: string } | null {
  const at = (signature: number[], offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte);
  if (at([0xff, 0xd8, 0xff])) return { extension: 'jpg', contentType: 'image/jpeg' };
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { extension: 'png', contentType: 'image/png' };
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return { extension: 'webp', contentType: 'image/webp' };
  return null;
}

function view({ nationalIdFrontFileId, nationalIdBackFileId, universityYearConfirmedYearId: _year, ...student }: Student) {
  return { ...student, hasNationalIdFront: Boolean(nationalIdFrontFileId), hasNationalIdBack: Boolean(nationalIdBackFileId) };
}

const fileField = (side: Side) => (side === 'front' ? 'nationalIdFrontFileId' : 'nationalIdBackFileId');

@Injectable()
export class StudentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly years: YearsService,
    private readonly services: ServicesClient,
  ) {}

  private get students() {
    return this.db.collection<Student>('students');
  }

  async get(id: number): Promise<Student> {
    const student = await this.students.findOne({ id }, { projection: HIDDEN });
    if (!student) throw new NotFoundException('Student does not exist.');
    return student;
  }

  async many(ids: number[]) {
    const rows = await this.students.find({ id: { $in: ids } }, { projection: HIDDEN }).toArray();
    return new Map(rows.map((student) => [student.id, student]));
  }

  async refs(ids: number[]) {
    const rows = await this.many(ids);
    return new Map([...rows].map(([id, s]) => [id, { id, fullNameEn: s.fullNameEn, universityId: s.universityId }]));
  }

  standing(student: Student) {
    return {
      studentId: student.id,
      fullNameEn: student.fullNameEn,
      currentLevel: student.currentLevel,
      currentLevelStartedAt: student.currentLevelStartedAt,
      isMaster: student.isMaster,
    };
  }

  async create(body: Body) {
    const id = positive(body.id, 'id');
    const fullNameEn = text(body.fullNameEn);
    const universityId = text(body.universityId);
    const email = text(body.email).toLowerCase();
    if (!fullNameEn || !universityId || !email) bad('fullNameEn, universityId and email are required');
    const year = await this.years.findCurrent();
    const universityYear = Number(body.universityYear);
    const student: Student = {
      id,
      fullNameEn,
      fullNameAr: optional(body.fullNameAr),
      email,
      universityId,
      gmail: optional(body.gmail),
      gender: body.gender === 'male' || body.gender === 'female' ? body.gender : null,
      faculty: optional(body.faculty),
      dateOfBirth: optional(body.dateOfBirth),
      phoneCountryCode: optional(body.phoneCountryCode),
      phone: optional(body.phone),
      phone2CountryCode: optional(body.phone2CountryCode),
      phone2: optional(body.phone2),
      universityYear: [1, 2, 3, 4, 5].includes(universityYear) ? universityYear : null,
      universityYearConfirmedYearId: year?.id ?? null,
      universityJoinYear: null,
      universityJoinIntake: null,
      nationalId: null,
      nationalIdVerified: false,
      nationalIdFrontFileId: null,
      nationalIdBackFileId: null,
      discordHandle: null,
      icpcEmail: null,
      icpcFullName: null,
      vjudgeHandle: null,
      codeforcesHandle: null,
      hasProgrammingBackground: null,
      currentLevel: null,
      currentLevelStartedAt: null,
      isMaster: false,
      createdAt: new Date(),
    };
    try {
      await this.students.insertOne({ ...student });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new ConflictException('That student or MSA ID already exists.');
      throw error;
    }
    return { id };
  }

  async me(id: number) {
    let student = await this.get(id);
    const year = await this.years.findCurrent();
    const confirmed = student.universityYearConfirmedYearId;
    if (year && student.universityYear && confirmed !== year.id && year.currentSemester === 'first') {
      const universityYear = confirmed === null ? student.universityYear : Math.min(student.universityYear + 1, 5);
      await this.students.updateOne(
        { id, universityYearConfirmedYearId: confirmed },
        { $set: { universityYear, universityYearConfirmedYearId: year.id } },
      );
      student = await this.get(id);
    }
    return view(student);
  }

  async updateMe(id: number, body: Body) {
    const student = await this.get(id);
    const changes: Partial<Student> = {};
    const has = (field: string) => body[field] !== undefined;

    if (has('fullNameEn')) changes.fullNameEn = checkFullName(text(body.fullNameEn), 'latin');
    if (has('fullNameAr')) {
      changes.fullNameAr = text(body.fullNameAr) ? checkFullName(text(body.fullNameAr), 'arabic') : null;
    }
    if (has('universityId')) {
      const universityId = text(body.universityId);
      if (!universityId) bad('MSA ID is required.');
      if (universityId !== student.universityId) {
        if (await this.students.findOne({ universityId })) throw new ConflictException('That MSA ID is already registered.');
        changes.universityId = universityId;
      }
    }
    for (const field of ['phoneCountryCode', 'phone', 'phone2CountryCode', 'phone2', 'discordHandle', 'vjudgeHandle', 'codeforcesHandle', 'icpcEmail', 'icpcFullName', 'nationalId'] as const) {
      if (has(field)) changes[field] = optional(body[field]);
    }
    const phone2 = has('phone2') ? changes.phone2 : student.phone2;
    const phone2CountryCode = has('phone2CountryCode') ? changes.phone2CountryCode : student.phone2CountryCode;
    if (phone2 && !phone2CountryCode) bad('Pick a country code for the second WhatsApp number.');
    if (has('gmail')) {
      changes.gmail = optional(body.gmail);
      if (changes.gmail && !gmailPattern.test(changes.gmail)) bad('Gmail must be a valid @gmail.com address.');
    }
    if (has('dateOfBirth')) {
      changes.dateOfBirth = optional(body.dateOfBirth);
      if (changes.dateOfBirth && !isOldEnough(changes.dateOfBirth)) bad('You must be at least 16 years old.');
    }
    if (has('faculty')) {
      changes.faculty = optional(body.faculty);
      if (changes.faculty && !FACULTIES.includes(changes.faculty)) bad('Pick a faculty from the list.');
    }
    if (has('gender')) {
      const gender = optional(body.gender);
      if (gender !== null && gender !== 'male' && gender !== 'female') bad('Pick a gender.');
      changes.gender = gender;
    }
    if (has('universityJoinIntake')) {
      const intake = optional(body.universityJoinIntake);
      if (intake !== null && intake !== 'september' && intake !== 'february') bad('Pick a valid intake.');
      changes.universityJoinIntake = intake;
    }
    if (has('universityJoinYear')) {
      changes.universityJoinYear = body.universityJoinYear === null ? null : positive(body.universityJoinYear, 'universityJoinYear');
    }
    if (has('universityYear')) {
      const universityYear = Number(body.universityYear);
      if (![1, 2, 3, 4, 5].includes(universityYear)) bad('Pick a valid university level.');
      if (universityYear !== student.universityYear) {
        changes.universityYear = universityYear;
        changes.universityYearConfirmedYearId = (await this.years.findCurrent())?.id ?? null;
      }
    }
    if (has('email')) {
      const email = text(body.email).toLowerCase();
      if (!emailPattern.test(email)) bad('Enter a valid MSA Email.');
      if (email !== student.email) {
        await this.services.changeEmail(id, email);
        changes.email = email;
      }
    }

    if (Object.keys(changes).length) await this.students.updateOne({ id }, { $set: changes });
    const saved = { ...student, ...changes };
    if (saved.currentLevel && saved.fullNameEn !== student.fullNameEn) {
      await this.services.upsertStanding(this.standing(saved)).catch(() => {
        console.error(`students-service: leaderboard name not updated for student ${id}`);
      });
    }
    return view(saved);
  }

  async saveImage(id: number, side: Side, file?: { buffer: Buffer }) {
    const student = await this.get(id);
    if (!file?.buffer.length) bad('Choose an image to upload.');
    if (file.buffer.length > MAX_IMAGE_BYTES) bad('That image is too large. The limit is 8 MB.');
    const type = imageType(file.buffer);
    if (!type) bad('Only JPEG, PNG or WebP images are allowed.');
    const bucket = this.db.bucket(BUCKET);
    const upload = bucket.openUploadStream(`${id}/national_id_${side}.${type.extension}`);
    await new Promise<void>((resolve, reject) => {
      upload.on('error', reject).on('finish', () => resolve());
      upload.end(file.buffer);
    });
    await this.students.updateOne({ id }, { $set: { [fileField(side)]: upload.id.toString(), nationalIdVerified: false } });
    const previous = student[fileField(side)];
    if (previous) await bucket.delete(new ObjectId(previous)).catch(() => undefined);
    return { side, uploaded: true };
  }

  private async readFile(fileId: string) {
    const chunks: Buffer[] = [];
    for await (const chunk of this.db.bucket(BUCKET).openDownloadStream(new ObjectId(fileId))) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  async image(id: number, side: Side) {
    const fileId = (await this.get(id))[fileField(side)];
    if (!fileId) throw new NotFoundException('No image uploaded.');
    const data = await this.readFile(fileId);
    return { data, contentType: imageType(data)?.contentType ?? 'application/octet-stream' };
  }

  async archive() {
    const rows = await this.students
      .find({ nationalIdFrontFileId: { $ne: null }, nationalIdBackFileId: { $ne: null } })
      .sort({ universityId: 1 })
      .toArray();
    const files: { name: string; data: Buffer }[] = [];
    for (const student of rows) {
      const name = student.universityId.replace(/[^A-Za-z0-9_-]/g, '_');
      for (const side of ['front', 'back'] as const) {
        const data = await this.readFile(student[fileField(side)]!);
        files.push({ name: `${name}_${side}.${imageType(data)?.extension ?? 'bin'}`, data });
      }
    }
    return zip(files);
  }

  async setVerified(id: number, verified: unknown) {
    if (typeof verified !== 'boolean') bad('verified must be true or false');
    await this.get(id);
    await this.students.updateOne({ id }, { $set: { nationalIdVerified: verified } });
    return { id, nationalIdVerified: verified };
  }

  async eligibility(id: number) {
    const s = await this.get(id);
    const required: [unknown, string][] = [
      [s.fullNameEn, 'Full name (English)'],
      [s.fullNameAr, 'Full name (Arabic)'],
      [s.universityId, 'MSA ID'],
      [s.email, 'MSA Email'],
      [s.icpcEmail, 'ICPC account email'],
      [s.icpcFullName, 'ICPC account full name'],
      [s.phone, 'Phone number'],
      [s.nationalId, 'National ID number'],
      [s.dateOfBirth, 'Date of birth'],
      [s.universityJoinYear && s.universityJoinIntake, 'Date of joining the university'],
      [s.faculty, 'Faculty'],
      [s.universityYear, 'University level'],
    ];
    const missingStudentFields = required.filter(([value]) => !value).map(([, label]) => label);
    const missingAdminFields = s.nationalIdVerified ? [] : ['National ID images verified by admin'];
    return { eligible: !missingStudentFields.length && !missingAdminFields.length, missingStudentFields, missingAdminFields };
  }

  private search(query: Body) {
    const filter: Record<string, unknown> = {};
    const q = text(query.q).slice(0, 100);
    if (q) {
      const pattern = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      filter.$or = ['fullNameEn', 'email', 'universityId', 'vjudgeHandle', 'codeforcesHandle'].map((field) => ({ [field]: pattern }));
    }
    if (query.level === 'none') filter.currentLevel = null;
    else if (['1', '2', '3'].includes(text(query.level))) filter.currentLevel = Number(query.level);
    const sort: Record<string, 1 | -1> = query.sort === 'level' ? { currentLevel: -1, isMaster: -1, fullNameEn: 1 } : { fullNameEn: 1 };
    return this.students.find(filter, { projection: HIDDEN }).sort(sort);
  }

  async list(query: Body) {
    const limit = Math.min(Number(query.limit) || 200, 500);
    const page = Math.max(Number(query.page) || 1, 1);
    const rows = await this.search(query).skip((page - 1) * limit).limit(limit).toArray();
    return rows.map(({ id, fullNameEn, universityId, currentLevel, isMaster }) => ({ id, fullNameEn, universityId, currentLevel, isMaster }));
  }

  async exportCsv(query: Body) {
    const rows = await this.search(query).toArray();
    const scores = rows.length ? await this.services.scores(rows.map((row) => row.id)) : {};
    return {
      csv: toCsv([...STUDENT_EXPORT_HEADERS, 'Score'], rows.map((row) => [...studentExportCells(row), scores[row.id] ?? null])),
      filename: exportFilename(text(query.q) ? `students-${text(query.q)}` : 'students', 'list'),
    };
  }

  async detail(id: number, admin: boolean) {
    const full = view(await this.get(id));
    if (admin) return full;
    const { nationalId: _id, nationalIdVerified: _verified, hasNationalIdFront: _front, hasNationalIdBack: _back, ...rest } = full;
    return { ...rest, dateOfBirth: null };
  }

  async batch(ids: number[]) {
    const rows = [...(await this.many(ids)).values()];
    return rows.map((row) => {
      const { nationalId: _id, hasNationalIdFront: _front, hasNationalIdBack: _back, ...rest } = view(row);
      return rest;
    });
  }

  async names(ids: number[]) {
    return [...(await this.refs(ids)).values()];
  }

  async isUniversityIdTaken(universityId: string) {
    return { taken: Boolean(await this.students.findOne({ universityId })) };
  }

  async lookup(universityId: unknown) {
    const student = await this.students.findOne({ universityId: text(universityId) });
    if (!student) throw new NotFoundException('Student does not exist.');
    return { id: student.id };
  }

  async handles(id: number) {
    const { vjudgeHandle, codeforcesHandle } = await this.get(id);
    return { vjudgeHandle, codeforcesHandle };
  }

  allHandles() {
    return this.students
      .find(
        { $or: [{ vjudgeHandle: { $ne: null } }, { codeforcesHandle: { $ne: null } }] },
        { projection: { _id: 0, id: 1, vjudgeHandle: 1, codeforcesHandle: 1 } },
      )
      .sort({ id: 1 })
      .toArray();
  }

  async count() {
    return { count: await this.students.countDocuments() };
  }

  async remove(id: number, callerId: number) {
    if (id === callerId) bad('You cannot delete your own account.');
    const student = await this.get(id);
    const steps: [string, () => Promise<unknown>][] = [
      ['scoring', () => this.services.purgeScores(id)],
      ['ecpc-teams', () => this.services.removeData('ecpc-teams', id)],
      ['competitions', () => this.services.removeData('competitions', id)],
      ['training', () => this.services.removeData('training', id)],
    ];
    const failed: string[] = [];
    for (const [name, step] of steps) await step().catch(() => failed.push(name));
    if (failed.length) {
      throw new ServiceUnavailableException(`Not deleted: could not clean up ${failed.join(', ')}. Try again.`);
    }
    await this.services.removeAccount(id);
    await this.db.collection('level_enrollments').deleteMany({ studentId: id });
    const bucket = this.db.bucket(BUCKET);
    for (const fileId of [student.nationalIdFrontFileId, student.nationalIdBackFileId]) {
      if (fileId) await bucket.delete(new ObjectId(fileId)).catch(() => undefined);
    }
    await this.students.deleteOne({ id });
    return { removed: true };
  }
}
