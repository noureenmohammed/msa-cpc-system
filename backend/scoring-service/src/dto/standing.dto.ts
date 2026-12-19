import { Allow, IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class UpsertStandingDto {
  @IsInt({ message: 'studentId must be a positive integer' })
  @Min(1, { message: 'studentId must be a positive integer' })
  studentId!: number;

  @IsString({ message: 'fullNameEn is required' })
  @IsNotEmpty({ message: 'fullNameEn is required' })
  fullNameEn!: string;

  @Allow() currentLevel?: number | null;
  @Allow() currentLevelStartedAt?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'isMaster must be true or false' })
  isMaster?: boolean;
}
