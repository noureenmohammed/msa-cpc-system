import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { Caller } from './common/caller';
import { CurrentCaller, Roles, RolesGuard } from './common/roles.guard';
import { SidePipe } from './common/side.pipe';
import type { Body as Fields } from './common/validate';
import { bodyPipe } from './common/validation.pipe';
import { AssignLevelDto, BulkLevelDto, EnrollmentStatusDto, RegisterLevelDto, VerifyNationalIdDto } from './dto/level.dto';
import { UpdateProfileDto } from './dto/student.dto';
import { CreateYearDto, UpdateYearDto } from './dto/year.dto';
import { LevelsService } from './levels.service';
import { MAX_IMAGE_BYTES, StudentsService } from './students.service';
import { Side } from './types';
import { YearsService } from './years.service';

const imageUpload = { limits: { fileSize: MAX_IMAGE_BYTES * 3, files: 1 } };

function download(res: Response, contentType: string, data: Buffer | string, filename?: string) {
  res.set({
    'Content-Type': contentType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(filename && { 'Content-Disposition': `attachment; filename="${filename}"` }),
  });
  res.send(data);
}

@Controller('students')
@UseGuards(RolesGuard)
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly levels: LevelsService,
  ) {}

  @Get('me')
  me(@CurrentCaller() caller: Caller) {
    return this.students.me(caller.id);
  }

  @Patch('me')
  update(@CurrentCaller() caller: Caller, @Body(bodyPipe) body: UpdateProfileDto) {
    return this.students.updateMe(caller.id, body as Fields);
  }

  @Post('me/national-id/:side')
  @UseInterceptors(FileInterceptor('file', imageUpload))
  upload(@CurrentCaller() caller: Caller, @Param('side', SidePipe) side: Side, @UploadedFile() file?: { buffer: Buffer }) {
    return this.students.saveImage(caller.id, side, file);
  }

  @Get('me/ecpc-eligibility')
  eligibility(@CurrentCaller() caller: Caller) {
    return this.students.eligibility(caller.id);
  }

  @Post('me/advance')
  advance(@CurrentCaller() caller: Caller) {
    return this.levels.advance(caller.id);
  }

  @Get()
  @Roles('admin')
  list(@Query() query: Fields) {
    return this.students.list(query);
  }

  @Get('export.csv')
  @Roles('admin')
  async export(@Query() query: Fields, @Res() res: Response) {
    const file = await this.students.exportCsv(query);
    download(res, 'text/csv; charset=utf-8', file.csv, file.filename);
  }

  @Get('national-id-archive')
  @Roles('admin')
  async archive(@Res() res: Response) {
    const filename = `national-id-images-${new Date().toISOString().slice(0, 10)}.zip`;
    download(res, 'application/zip', await this.students.archive(), filename);
  }

  @Post('bulk-level')
  @HttpCode(200)
  @Roles('admin')
  bulk(@Body(bodyPipe) body: BulkLevelDto) {
    return this.levels.assignMany(body as object as Fields);
  }

  @Get(':id')
  @Roles('staff')
  detail(@CurrentCaller() caller: Caller, @Param('id', ParseIntPipe) id: number) {
    return this.students.detail(id, caller.role === 'admin');
  }

  @Get(':id/enrollments')
  @Roles('staff')
  history(@Param('id', ParseIntPipe) id: number) {
    return this.levels.history(id);
  }

  @Delete(':id')
  @Roles('admin')
  remove(@CurrentCaller() caller: Caller, @Param('id', ParseIntPipe) id: number) {
    return this.students.remove(id, caller.id);
  }

  @Patch(':id/national-id-verified')
  @Roles('admin')
  verify(@Param('id', ParseIntPipe) id: number, @Body(bodyPipe) body: VerifyNationalIdDto) {
    return this.students.setVerified(id, body.verified);
  }

  @Get(':id/national-id/:side')
  @Roles('admin')
  async image(@Param('id', ParseIntPipe) id: number, @Param('side', SidePipe) side: Side, @Res() res: Response) {
    const image = await this.students.image(id, side);
    download(res, image.contentType, image.data);
  }

  @Put(':id/level')
  @Roles('admin')
  level(@Param('id', ParseIntPipe) id: number, @Body(bodyPipe) body: AssignLevelDto) {
    return this.levels.assign(id, body.level);
  }
}

@Controller('registrations')
@UseGuards(RolesGuard)
export class RegistrationsController {
  constructor(private readonly levels: LevelsService) {}

  @Post()
  register(@CurrentCaller() caller: Caller, @Body(bodyPipe) body: RegisterLevelDto) {
    return this.levels.register(caller.id, body as Fields);
  }

  @Get()
  @Roles('admin')
  pending() {
    return this.levels.pending();
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Roles('admin')
  approve(@Param('id', ParseIntPipe) id: number) {
    return this.levels.approve(id);
  }

  @Delete(':id')
  @Roles('admin')
  deny(@Param('id', ParseIntPipe) id: number) {
    return this.levels.deny(id);
  }
}

@Controller('enrollments')
@UseGuards(RolesGuard)
export class EnrollmentsController {
  constructor(private readonly levels: LevelsService) {}

  @Get('me')
  mine(@CurrentCaller() caller: Caller) {
    return this.levels.mine(caller.id);
  }

  @Get()
  @Roles('staff')
  roster(@Query() query: Fields) {
    return this.levels.roster(query);
  }

  @Patch(':id/status')
  @Roles('staff')
  status(@Param('id', ParseIntPipe) id: number, @Body(bodyPipe) body: EnrollmentStatusDto) {
    return this.levels.setStatus(id, body.status);
  }
}

@Controller('academic-years')
@UseGuards(RolesGuard)
export class YearsController {
  constructor(private readonly years: YearsService) {}

  @Get()
  list() {
    return this.years.list();
  }

  @Get('current')
  current() {
    return this.years.current();
  }

  @Patch('current')
  @Roles('admin')
  update(@Body(bodyPipe) body: UpdateYearDto) {
    return this.years.updateCurrent(body as Fields);
  }

  @Post()
  @Roles('admin')
  create(@Body(bodyPipe) body: CreateYearDto) {
    return this.years.create(body as object as Fields);
  }
}
