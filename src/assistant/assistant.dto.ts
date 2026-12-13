import { IsString, MaxLength, MinLength } from 'class-validator';

export class CustomerMessageDto {
  @IsString() @MinLength(1) @MaxLength(600) content: string;
}

export class StaffReplyDto {
  @IsString() @MinLength(1) @MaxLength(2000) content: string;
}
