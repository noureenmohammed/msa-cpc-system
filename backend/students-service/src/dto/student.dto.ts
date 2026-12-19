import { Allow, IsEmail, IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class CreateStudentDto {
  @IsInt() @Min(1) id!: number;
  @IsString() @IsNotEmpty() fullNameEn!: string;
  @IsString() @IsNotEmpty() universityId!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() fullNameAr?: string | null;
  @IsOptional() @IsString() gmail?: string | null;
  @Allow() gender?: string | null;
  @IsOptional() @IsString() faculty?: string | null;
  @IsOptional() @IsString() dateOfBirth?: string | null;
  @IsOptional() @IsString() phoneCountryCode?: string | null;
  @IsOptional() @IsString() phone?: string | null;
  @IsOptional() @IsString() phone2CountryCode?: string | null;
  @IsOptional() @IsString() phone2?: string | null;
  @Allow() universityYear?: number | string | null;
}

export class UpdateProfileDto {
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() universityId?: string;
  @IsOptional() @IsString() fullNameEn?: string;
  @IsOptional() @IsString() fullNameAr?: string | null;
  @IsOptional() @IsString() gmail?: string | null;
  @IsOptional() @IsString() phone?: string | null;
  @IsOptional() @IsString() phoneCountryCode?: string | null;
  @IsOptional() @IsString() phone2?: string | null;
  @IsOptional() @IsString() phone2CountryCode?: string | null;
  @IsOptional() @IsString() discordHandle?: string | null;
  @IsOptional() @IsString() vjudgeHandle?: string | null;
  @IsOptional() @IsString() codeforcesHandle?: string | null;
  @IsOptional() @IsString() icpcEmail?: string | null;
  @IsOptional() @IsString() icpcFullName?: string | null;
  @IsOptional() @IsString() nationalId?: string | null;
  @IsOptional() @IsString() dateOfBirth?: string | null;
  @IsOptional() @IsString() faculty?: string | null;
  @IsOptional() @IsString() gender?: string | null;
  @IsOptional() @IsString() universityJoinIntake?: string | null;
  @Allow() universityJoinYear?: number | string | null;
  @Allow() universityYear?: number | string | null;
}
