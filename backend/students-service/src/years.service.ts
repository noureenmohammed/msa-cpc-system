import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { bad, Body, isDate, optional, semester, text } from './common/validate';
import { DatabaseService } from './database';
import { AcademicYear, HIDDEN } from './types';

@Injectable()
export class YearsService {
  constructor(private readonly db: DatabaseService) {}

  private get years() {
    return this.db.collection<AcademicYear>('academic_years');
  }

  list() {
    return this.years.find({}, { projection: HIDDEN }).sort({ startsOn: -1 }).toArray();
  }

  findCurrent() {
    return this.years.findOne({ isCurrent: true }, { projection: HIDDEN });
  }

  async current() {
    const year = await this.findCurrent();
    if (!year) throw new NotFoundException('There is no current academic year.');
    return year;
  }

  async labels(ids: number[]) {
    const rows = await this.years.find({ id: { $in: ids } }).toArray();
    return new Map(rows.map((year) => [year.id, year.label]));
  }

  async create(body: Body) {
    const label = text(body.label);
    const startsOn = text(body.startsOn);
    const endsOn = text(body.endsOn);
    if (!label) bad('label is required');
    if (!isDate(startsOn) || !isDate(endsOn)) bad('startsOn and endsOn must be YYYY-MM-DD');
    if (endsOn <= startsOn) bad('endsOn must be after startsOn');
    if (await this.years.findOne({ label })) throw new ConflictException('That academic year already exists.');
    const isCurrent = body.isCurrent === true;
    const year: AcademicYear = {
      id: await this.db.nextId('academic_years'),
      label,
      startsOn,
      endsOn,
      isCurrent,
      currentSemester: 'first',
      attendanceThresholdPercent: 75,
      registrationsLocked: false,
      ecpcRegistrationOpen: false,
      nationalIdUploadFolderUrl: optional(body.nationalIdUploadFolderUrl),
      createdAt: new Date(),
    };
    await this.db.transaction(async (session) => {
      if (isCurrent) await this.years.updateMany({ isCurrent: true }, { $set: { isCurrent: false } }, { session });
      await this.years.insertOne({ ...year }, { session });
    });
    return year;
  }

  async updateCurrent(body: Body) {
    const year = await this.current();
    const changes: Partial<AcademicYear> = {};
    if (body.currentSemester !== undefined) changes.currentSemester = semester(body.currentSemester);
    if (body.attendanceThresholdPercent !== undefined) {
      const percent = body.attendanceThresholdPercent;
      if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 0 || percent > 100) {
        bad('attendanceThresholdPercent must be a whole number from 0 to 100');
      }
      changes.attendanceThresholdPercent = percent;
    }
    if (typeof body.registrationsLocked === 'boolean') changes.registrationsLocked = body.registrationsLocked;
    if (typeof body.ecpcRegistrationOpen === 'boolean') changes.ecpcRegistrationOpen = body.ecpcRegistrationOpen;
    if (Object.keys(changes).length) await this.years.updateOne({ id: year.id }, { $set: changes });
    return this.current();
  }
}
