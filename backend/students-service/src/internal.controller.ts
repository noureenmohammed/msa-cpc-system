import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { IdListPipe } from './common/id-list.pipe';
import type { Body as Fields } from './common/validate';
import { bodyPipe } from './common/validation.pipe';
import { CreateStudentDto } from './dto/student.dto';
import { LevelsService } from './levels.service';
import { StudentsService } from './students.service';
import { YearsService } from './years.service';

@Controller('internal')
export class InternalController {
  constructor(
    private readonly students: StudentsService,
    private readonly levels: LevelsService,
    private readonly years: YearsService,
  ) {}

  @Post('students')
  create(@Body(bodyPipe) body: CreateStudentDto) {
    return this.students.create(body as object as Fields);
  }

  @Get('students/university-id-taken/:universityId')
  taken(@Param('universityId') universityId: string) {
    return this.students.isUniversityIdTaken(universityId);
  }

  @Get('students/lookup')
  lookup(@Query('universityId') universityId?: string) {
    return this.students.lookup(universityId);
  }

  @Get('students/names')
  names(@Query('ids', IdListPipe) list: number[]) {
    return this.students.names(list);
  }

  @Get('students/batch')
  batch(@Query('ids', IdListPipe) list: number[]) {
    return this.students.batch(list);
  }

  @Get('students/handles')
  allHandles() {
    return this.students.allHandles();
  }

  @Get('students/count')
  count() {
    return this.students.count();
  }

  @Get('students/:id/handles')
  handles(@Param('id', ParseIntPipe) id: number) {
    return this.students.handles(id);
  }

  @Get('students/:id/ecpc-eligibility')
  eligibility(@Param('id', ParseIntPipe) id: number) {
    return this.students.eligibility(id);
  }

  @Get('academic-years/current')
  currentYear() {
    return this.years.current();
  }

  @Get('enrollments/check')
  check(@Query() query: Fields) {
    return this.levels.isEnrolled(query);
  }

  @Get('enrollments/has-passed')
  hasPassed(@Query() query: Fields) {
    return this.levels.hasPassed(query.studentId, query.level);
  }
}
