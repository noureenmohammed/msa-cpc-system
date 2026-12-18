import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { callerOf, requireRole } from './common/caller';
import type { Body as Fields } from './common/validate';
import { LevelsService } from './levels.service';
import { MAX_IMAGE_BYTES, StudentsService, toSide } from './students.service';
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
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly levels: LevelsService,
  ) {}

  @Get('me')
  me(@Req() req: Request) {
    return this.students.me(callerOf(req).id);
  }

  @Patch('me')
  update(@Req() req: Request, @Body() body: Fields) {
    return this.students.updateMe(callerOf(req).id, body ?? {});
  }

  @Post('me/national-id/:side')
  @UseInterceptors(FileInterceptor('file', imageUpload))
  upload(@Req() req: Request, @Param('side') side: string, @UploadedFile() file?: { buffer: Buffer }) {
    return this.students.saveImage(callerOf(req).id, toSide(side), file);
  }

  @Get('me/ecpc-eligibility')
  eligibility(@Req() req: Request) {
    return this.students.eligibility(callerOf(req).id);
  }

  @Post('me/advance')
  advance(@Req() req: Request) {
    return this.levels.advance(callerOf(req).id);
  }

  @Get()
  list(@Req() req: Request, @Query() query: Fields) {
    requireRole(req, 'admin');
    return this.students.list(query);
  }

  @Get('export.csv')
  async export(@Req() req: Request, @Query() query: Fields, @Res() res: Response) {
    requireRole(req, 'admin');
    const file = await this.students.exportCsv(query);
    download(res, 'text/csv; charset=utf-8', file.csv, file.filename);
  }

  @Get('national-id-archive')
  async archive(@Req() req: Request, @Res() res: Response) {
    requireRole(req, 'admin');
    const filename = `national-id-images-${new Date().toISOString().slice(0, 10)}.zip`;
    download(res, 'application/zip', await this.students.archive(), filename);
  }

  @Post('bulk-level')
  @HttpCode(200)
  bulk(@Req() req: Request, @Body() body: Fields) {
    requireRole(req, 'admin');
    return this.levels.assignMany(body ?? {});
  }

  @Get(':id')
  detail(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.students.detail(id, requireRole(req, 'staff').role === 'admin');
  }

  @Get(':id/enrollments')
  history(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    requireRole(req, 'staff');
    return this.levels.history(id);
  }

  @Delete(':id')
  remove(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.students.remove(id, requireRole(req, 'admin').id);
  }

  @Patch(':id/national-id-verified')
  verify(@Req() req: Request, @Param('id', ParseIntPipe) id: number, @Body() body: Fields) {
    requireRole(req, 'admin');
    return this.students.setVerified(id, body?.verified);
  }

  @Get(':id/national-id/:side')
  async image(@Req() req: Request, @Param('id', ParseIntPipe) id: number, @Param('side') side: string, @Res() res: Response) {
    requireRole(req, 'admin');
    const image = await this.students.image(id, toSide(side));
    download(res, image.contentType, image.data);
  }

  @Put(':id/level')
  level(@Req() req: Request, @Param('id', ParseIntPipe) id: number, @Body() body: Fields) {
    requireRole(req, 'admin');
    return this.levels.assign(id, body?.level);
  }
}

@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly levels: LevelsService) {}

  @Post()
  register(@Req() req: Request, @Body() body: Fields) {
    return this.levels.register(callerOf(req).id, body ?? {});
  }

  @Get()
  pending(@Req() req: Request) {
    requireRole(req, 'admin');
    return this.levels.pending();
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    requireRole(req, 'admin');
    return this.levels.approve(id);
  }

  @Delete(':id')
  deny(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    requireRole(req, 'admin');
    return this.levels.deny(id);
  }
}

@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly levels: LevelsService) {}

  @Get('me')
  mine(@Req() req: Request) {
    return this.levels.mine(callerOf(req).id);
  }

  @Get()
  roster(@Req() req: Request, @Query() query: Fields) {
    requireRole(req, 'staff');
    return this.levels.roster(query);
  }

  @Patch(':id/status')
  status(@Req() req: Request, @Param('id', ParseIntPipe) id: number, @Body() body: Fields) {
    requireRole(req, 'staff');
    return this.levels.setStatus(id, body?.status);
  }
}

@Controller('academic-years')
export class YearsController {
  constructor(private readonly years: YearsService) {}

  @Get()
  list(@Req() req: Request) {
    callerOf(req);
    return this.years.list();
  }

  @Get('current')
  current(@Req() req: Request) {
    callerOf(req);
    return this.years.current();
  }

  @Patch('current')
  update(@Req() req: Request, @Body() body: Fields) {
    requireRole(req, 'admin');
    return this.years.updateCurrent(body ?? {});
  }

  @Post()
  create(@Req() req: Request, @Body() body: Fields) {
    requireRole(req, 'admin');
    return this.years.create(body ?? {});
  }
}
