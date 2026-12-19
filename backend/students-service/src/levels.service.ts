import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { bad, Body, idList, level as toLevel, positive, semester as toSemester, text } from './common/validate';
import { DatabaseService } from './database';
import { ServicesClient } from './services.client';
import { StudentsService } from './students.service';
import { Enrollment, HIDDEN, Level, Semester, Student } from './types';
import { YearsService } from './years.service';

const NOT_NOTIFIED = 'Level saved, but the leaderboard entry could not be updated.';

@Injectable()
export class LevelsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly years: YearsService,
    private readonly students: StudentsService,
    private readonly services: ServicesClient,
  ) {}

  private get enrollments() {
    return this.db.collection<Enrollment>('level_enrollments');
  }

  private get studentRows() {
    return this.db.collection<Student>('students');
  }

  private async notify(student: Student, isMaster = student.isMaster) {
    try {
      await this.services.upsertStanding({ ...this.students.standing(student), isMaster });
    } catch {
      throw new ServiceUnavailableException(NOT_NOTIFIED);
    }
  }

  private async hasPassedLevel(studentId: number, level: Level) {
    return Boolean(await this.enrollments.findOne({ studentId, level, status: 'passed' }));
  }

  async hasPassed(studentId: unknown, level: unknown) {
    return { passed: await this.hasPassedLevel(positive(studentId, 'studentId'), toLevel(level)) };
  }

  async register(studentId: number, body: Body) {
    const level = toLevel(body.level);
    const vjudgeHandle = text(body.vjudgeHandle);
    const codeforcesHandle = text(body.codeforcesHandle);
    if (!vjudgeHandle || !codeforcesHandle) bad('VJudge and Codeforces handles are both required.');
    const hasProgrammingBackground = body.hasProgrammingBackground === true || body.hasProgrammingBackground === 'yes';

    const student = await this.students.get(studentId);
    if (!student.universityYear) bad('Set your university year on your profile first.');
    await this.studentRows.updateOne({ id: studentId }, { $set: { vjudgeHandle, codeforcesHandle, hasProgrammingBackground } });

    const year = await this.years.findCurrent();
    if (!year) bad('There is no current academic year yet.');
    if (year.registrationsLocked) bad('Registrations are closed right now.');
    const slot = { studentId, academicYearId: year.id, semester: year.currentSemester };
    const duplicate = () => new ConflictException('You already have a request for this semester.');
    if (await this.enrollments.findOne(slot)) throw duplicate();
    if (level === 1 && year.currentSemester === 'second') bad('Level 1 is not offered in the second semester.');
    if (level === 2 && student.universityYear === 1 && !hasProgrammingBackground) {
      bad('Year-1 students without a programming background must register for Level 1 instead.');
    }
    if (level === 3 && !(await this.hasPassedLevel(studentId, 2))) bad('Level 3 requires having passed Level 2.');

    const enrollment: Enrollment = {
      id: await this.db.nextId('level_enrollments'),
      ...slot,
      level,
      status: 'pending',
      createdAt: new Date(),
    };
    try {
      await this.enrollments.insertOne({ ...enrollment });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw duplicate();
      throw error;
    }
    return enrollment;
  }

  async pending() {
    const rows = await this.enrollments.find({ status: 'pending' }, { projection: HIDDEN }).sort({ createdAt: 1, id: 1 }).toArray();
    const names = await this.students.refs(rows.map((row) => row.studentId));
    return rows.map(({ id, level, semester, createdAt, studentId }) => ({ id, level, semester, createdAt, student: names.get(studentId) }));
  }

  private async pendingById(id: number) {
    const enrollment = await this.enrollments.findOne({ id, status: 'pending' });
    if (!enrollment) throw new NotFoundException('That request no longer exists.');
    return enrollment;
  }

  async approve(id: number) {
    const enrollment = await this.pendingById(id);
    const student = await this.students.get(enrollment.studentId);
    const changes: Partial<Student> =
      student.currentLevel === enrollment.level
        ? {}
        : { currentLevel: enrollment.level, currentLevelStartedAt: new Date() };
    await this.db.transaction(async (session) => {
      await this.enrollments.updateOne({ id }, { $set: { status: 'active' } }, { session });
      if (changes.currentLevel) await this.studentRows.updateOne({ id: student.id }, { $set: changes }, { session });
    });
    await this.notify({ ...student, ...changes }, false);
    return { id, status: 'active' };
  }

  async deny(id: number) {
    await this.pendingById(id);
    await this.enrollments.deleteOne({ id });
    return { removed: true };
  }

  async assign(studentId: number, choice: unknown) {
    const isMaster = choice === 'master';
    const level: Level = isMaster ? 3 : toLevel(choice);
    const student = await this.students.get(studentId);
    const changed = student.currentLevel !== level || student.isMaster !== isMaster;
    const changes = {
      currentLevel: level,
      isMaster,
      currentLevelStartedAt: changed ? new Date() : (student.currentLevelStartedAt ?? new Date()),
    };
    const year = await this.years.findCurrent();
    const enrollmentId = year ? await this.db.nextId('level_enrollments') : 0;
    await this.db.transaction(async (session) => {
      await this.studentRows.updateOne({ id: studentId }, { $set: changes }, { session });
      if (!year) return;
      await this.enrollments.updateOne(
        { studentId, academicYearId: year.id, semester: year.currentSemester },
        { $set: { level, status: 'active' }, $setOnInsert: { id: enrollmentId, createdAt: new Date() } },
        { upsert: true, session },
      );
    });
    await this.notify({ ...student, ...changes });
    return { id: studentId, currentLevel: level, isMaster };
  }

  async assignMany(body: Body) {
    const studentIds = idList(body.studentIds, 'studentIds');
    if (body.level !== 'master') toLevel(body.level);
    const failed: number[] = [];
    for (const studentId of studentIds) {
      try {
        await this.assign(studentId, body.level);
      } catch {
        failed.push(studentId);
      }
    }
    return { assigned: studentIds.length - failed.length, failed };
  }

  async advance(studentId: number) {
    const student = await this.students.get(studentId);
    const level = student.currentLevel;
    if (!level) bad('You do not have a level yet.');
    if (student.isMaster) bad('You are already a Master.');
    if (!(await this.hasPassedLevel(studentId, level))) bad('You need to pass your current level first.');
    const changes: Partial<Student> =
      level === 3 ? { isMaster: true } : { currentLevel: (level + 1) as Level, currentLevelStartedAt: new Date() };
    await this.studentRows.updateOne({ id: studentId }, { $set: changes });
    await this.notify({ ...student, ...changes });
    return { id: studentId, ...changes };
  }

  async setStatus(id: number, status: unknown) {
    if (status !== 'passed' && status !== 'failed') bad('status must be passed or failed');
    const enrollment = await this.enrollments.findOne({ id, status: { $ne: 'pending' } });
    if (!enrollment) throw new NotFoundException('Enrollment does not exist.');
    if (status === 'passed') {
      const complete = await this.services.levelComplete(enrollment.level, enrollment.academicYearId, enrollment.semester);
      if (!complete) bad('Finish every topic in this level before marking students as passed.');
    }
    await this.enrollments.updateOne({ id }, { $set: { status } });
    return { id, status };
  }

  async history(studentId: number) {
    const rows = await this.enrollments.find({ studentId }, { projection: HIDDEN }).sort({ createdAt: -1, id: -1 }).toArray();
    const labels = await this.years.labels(rows.map((row) => row.academicYearId));
    return rows.map(({ studentId: _student, ...row }) => ({ ...row, academicYearLabel: labels.get(row.academicYearId) ?? '' }));
  }

  async mine(studentId: number) {
    const year = await this.years.findCurrent();
    const row = year
      ? await this.enrollments.findOne({ studentId, academicYearId: year.id, semester: year.currentSemester })
      : null;
    return {
      current: row && { id: row.id, level: row.level, status: row.status },
      history: await this.history(studentId),
    };
  }

  async roster(query: Body) {
    const level = toLevel(query.level);
    const year = query.academicYearId && query.semester ? null : await this.years.current();
    const academicYearId = query.academicYearId ? positive(query.academicYearId, 'academicYearId') : year!.id;
    const semester: Semester = query.semester ? toSemester(query.semester) : year!.currentSemester;
    const rows = await this.enrollments.find({ level, academicYearId, semester, status: { $ne: 'pending' } }).toArray();
    const students = await this.students.many(rows.map((row) => row.studentId));
    return rows
      .flatMap((row) => {
        const student = students.get(row.studentId);
        if (!student) return [];
        const { id: studentId, fullNameEn, vjudgeHandle, codeforcesHandle } = student;
        return [{ enrollmentId: row.id, studentId, fullNameEn, status: row.status, vjudgeHandle, codeforcesHandle }];
      })
      .sort((a, b) => a.fullNameEn.localeCompare(b.fullNameEn));
  }

  async isEnrolled(query: Body) {
    const enrolled = await this.enrollments.findOne({
      studentId: positive(query.studentId, 'studentId'),
      level: toLevel(query.level),
      academicYearId: positive(query.academicYearId, 'academicYearId'),
      semester: toSemester(query.semester),
      status: { $ne: 'pending' },
    });
    return { enrolled: Boolean(enrolled) };
  }
}
