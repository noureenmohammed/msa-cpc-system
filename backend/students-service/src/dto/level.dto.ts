import { Allow, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';

export class RegisterLevelDto {
  @Allow() level?: number | string;
  @IsOptional() @IsString() vjudgeHandle?: string;
  @IsOptional() @IsString() codeforcesHandle?: string;
  @Allow() hasProgrammingBackground?: boolean | string;
}

export class AssignLevelDto {
  @Allow() level?: number | string;
}

export class BulkLevelDto {
  @IsArray({ message: 'studentIds must be a non-empty list' })
  @ArrayNotEmpty({ message: 'studentIds must be a non-empty list' })
  studentIds!: (number | string)[];

  @Allow() level?: number | string;
}

export class EnrollmentStatusDto {
  @IsIn(['passed', 'failed'], { message: 'status must be passed or failed' })
  status!: 'passed' | 'failed';
}

export class VerifyNationalIdDto {
  @IsBoolean({ message: 'verified must be true or false' })
  verified!: boolean;
}
