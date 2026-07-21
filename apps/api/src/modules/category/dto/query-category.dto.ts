import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsEnum, IsInt, Min, Max, IsIn } from 'class-validator';
import { Type } from 'class-transformer';

import { CategoryStatus } from '../entities/category.entity';

export class CategoryQueryDto {
  @ApiPropertyOptional({
    description: 'Full-text search across name and description',
    example: 'technology',
  })
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({
    description: 'Filter by category status',
    enum: CategoryStatus,
    example: CategoryStatus.ACTIVE,
  })
  @IsEnum(CategoryStatus, { message: 'status must be active or inactive' })
  @IsOptional()
  status?: CategoryStatus;

  @ApiPropertyOptional({
    description: 'Filter by parent category ID. Use root for top-level categories.',
    example: 'root',
  })
  @IsString()
  @IsOptional()
  parentId?: string;

  @ApiPropertyOptional({
    description: 'Filter by category hierarchy level',
    example: 0,
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  @IsOptional()
  level?: number;

  @ApiPropertyOptional({
    description: 'Filter by market',
    example: 'US',
  })
  @IsString()
  @IsOptional()
  market?: string;

  @ApiPropertyOptional({
    description: 'Filter by language',
    example: 'en',
  })
  @IsString()
  @IsOptional()
  language?: string;

  @ApiPropertyOptional({
    description: 'Field to sort by',
    enum: ['name', 'displayOrder', 'createdAt', 'updatedAt', 'rank', 'opportunityScore', 'trendScore'],
    default: 'displayOrder',
    example: 'displayOrder',
  })
  @IsIn(['name', 'displayOrder', 'createdAt', 'updatedAt', 'rank', 'opportunityScore', 'trendScore'], {
    message: 'sortBy must be one of: name, displayOrder, createdAt, updatedAt, rank, opportunityScore, trendScore',
  })
  @IsOptional()
  sortBy?: string;

  @ApiPropertyOptional({
    description: 'Sort direction',
    enum: ['asc', 'desc'],
    default: 'asc',
    example: 'asc',
  })
  @IsIn(['asc', 'desc'], { message: 'sortOrder must be asc or desc' })
  @IsOptional()
  sortOrder?: 'asc' | 'desc';

  @ApiPropertyOptional({
    description: 'Page number (1-based)',
    minimum: 1,
    default: 1,
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number;

  @ApiPropertyOptional({
    description: 'Results per page (max 100)',
    minimum: 1,
    maximum: 100,
    default: 10,
    example: 10,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  limit?: number;
}
