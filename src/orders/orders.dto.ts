import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { Fulfillment } from '@prisma/client';

export class OrderLineDto {
  @IsString() itemId: string;
  @IsInt() @Min(1) @Max(50) quantity: number;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) choiceIds: string[];
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class CreateOrderDto {
  @IsString() @MinLength(2) @MaxLength(80) customerName: string;
  @IsString() @MaxLength(30) phone: string;
  @IsEnum(Fulfillment) fulfillment: Fulfillment;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(160) landmark?: string;
  @IsOptional() @IsString() @MaxLength(60) deliveryZone?: string;
  @IsOptional() @IsString() @MaxLength(400) notes?: string;
  @IsOptional() @IsDateString() scheduledFor?: string;
  @IsOptional() @IsBoolean() whatsappUpdates?: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => OrderLineDto) lines: OrderLineDto[];
  @IsInt() @Min(0) expectedTotalMinor: number;
  /** Honeypot: real users never fill this in. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}
