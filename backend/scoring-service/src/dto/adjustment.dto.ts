import { IsInt, IsOptional, IsString, Min, NotEquals } from 'class-validator';

export class CreateAdjustmentDto {
  @IsInt({ message: 'studentId must be a positive integer' })
  @Min(1, { message: 'studentId must be a positive integer' })
  studentId!: number;

  @IsInt({ message: 'createdBy must be a positive integer' })
  @Min(1, { message: 'createdBy must be a positive integer' })
  createdBy!: number;

  @IsInt({ message: 'points must be a non-zero integer' })
  @NotEquals(0, { message: 'points must be a non-zero integer' })
  points!: number;

  @IsOptional()
  @IsString({ message: 'reason must be text' })
  reason?: string | null;
}
