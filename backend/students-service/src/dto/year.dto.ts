import { Allow, IsBoolean, IsOptional, IsString } from 'class-validator';

export class CreateYearDto {
  @IsString() label!: string;
  @IsString() startsOn!: string;
  @IsString() endsOn!: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
  @IsOptional() @IsString() nationalIdUploadFolderUrl?: string | null;
}

export class UpdateYearDto {
  @Allow() currentSemester?: string;
  @Allow() attendanceThresholdPercent?: number;
  @IsOptional() @IsBoolean() registrationsLocked?: boolean;
  @IsOptional() @IsBoolean() ecpcRegistrationOpen?: boolean;
}
