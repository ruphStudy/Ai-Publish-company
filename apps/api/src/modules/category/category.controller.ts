import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiBody,
} from '@nestjs/swagger';

import { CategoryService } from './category.service';
import { CategoryDiscoveryService } from './category-discovery.service';
import {
  CategoryQueryDto} from './dto';
import {
  CreateCategoryDto,
  UpdateCategoryDto,
  CategoryResponseDto,
  PaginatedCategoryResponseDto,
} from './dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/entities/user.entity';
import { User } from '../auth/entities/user.entity';

@ApiTags('categories')
@Controller('categories')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class CategoryController {
  constructor(
    private readonly categoryService: CategoryService,
    private readonly categoryDiscoveryService: CategoryDiscoveryService,
  ) {}

  @Get('hierarchy')
  @ApiOperation({ summary: 'Read active category hierarchy from database' })
  async hierarchy(
    @Query('market') market?: string,
    @Query('language') language?: string,
  ) {
    return this.categoryDiscoveryService.activeHierarchy({ market, language });
  }

  @Get('admin/discovery')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'View AI category discovery status and hierarchy' })
  async discoveryAdmin(
    @Query('market') market?: string,
    @Query('language') language?: string,
  ) {
    return this.categoryDiscoveryService.adminHierarchy({ market, language });
  }

  @Post('admin/discovery/refresh')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Trigger AI category discovery refresh' })
  async refreshDiscovery(
    @CurrentUser() user: User,
    @Body() body: { market?: string; language?: string },
  ) {
    return this.categoryDiscoveryService.enqueueRefresh({
      market: body?.market,
      language: body?.language,
      requestedBy: user.id,
    });
  }

  @Post('admin/discovery/run-if-due')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Run category discovery if refresh is due' })
  async runDiscoveryIfDue() {
    return this.categoryDiscoveryService.refreshIfDue();
  }

  @Post('admin/discovery/retry')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Retry the latest failed AI category discovery execution' })
  async retryDiscovery(
    @CurrentUser() user: User,
    @Body() body: { market?: string; language?: string },
  ) {
    return this.categoryDiscoveryService.retryLatest({
      market: body?.market,
      language: body?.language,
      requestedBy: user.id,
    });
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Create a new category',
    description: 'Create a new category. Requires ADMIN or EDITOR role.',
  })
  @ApiBody({ type: CreateCategoryDto })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: 'Category created successfully',
    type: CategoryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Category with name or slug already exists',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Forbidden - Requires ADMIN or EDITOR role',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Validation error',
  })
  async create(
    @Body() createDto: CreateCategoryDto,
    @CurrentUser() user: User,
  ): Promise<CategoryResponseDto> {
    return this.categoryService.create(createDto, user.id);
  }

  @Get()
  @ApiOperation({
    summary: 'List categories',
    description:
      'Retrieve all categories with pagination, full-text search, sorting, and status filtering.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Categories retrieved successfully',
    type: PaginatedCategoryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  async findAll(
    @Query() query: CategoryQueryDto,
  ): Promise<PaginatedCategoryResponseDto> {
    return this.categoryService.findAll(query);
  }

  @Get('slug/:slug')
  @ApiOperation({
    summary: 'Get a category by slug',
    description: 'Retrieve a single category by its slug',
  })
  @ApiParam({
    name: 'slug',
    description: 'Category slug',
    example: 'technology',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category retrieved successfully',
    type: CategoryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  async findBySlug(@Param('slug') slug: string): Promise<CategoryResponseDto> {
    return this.categoryService.findBySlug(slug);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a category by ID',
    description: 'Retrieve a single category by its ID',
  })
  @ApiParam({
    name: 'id',
    description: 'Category ID',
    example: '507f1f77bcf86cd799439011',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category retrieved successfully',
    type: CategoryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  async findOne(@Param('id') id: string): Promise<CategoryResponseDto> {
    return this.categoryService.findOne(id);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Update a category',
    description: 'Update an existing category. Requires ADMIN or EDITOR role.',
  })
  @ApiParam({
    name: 'id',
    description: 'Category ID',
    example: '507f1f77bcf86cd799439011',
  })
  @ApiBody({ type: UpdateCategoryDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category updated successfully',
    type: CategoryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Category with name or slug already exists',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Forbidden - Requires ADMIN or EDITOR role',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Validation error',
  })
  async update(
    @Param('id') id: string,
    @Body() updateDto: UpdateCategoryDto,
    @CurrentUser() user: User,
  ): Promise<CategoryResponseDto> {
    return this.categoryService.update(id, updateDto, user.id);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a category',
    description:
      'Soft delete a category (marks as deleted). Requires ADMIN role.',
  })
  @ApiParam({
    name: 'id',
    description: 'Category ID',
    example: '507f1f77bcf86cd799439011',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Category deleted successfully',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Forbidden - Requires ADMIN role',
  })
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ): Promise<void> {
    return this.categoryService.remove(id, user.id);
  }

  @Patch(':id/restore')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Restore a deleted category',
    description: 'Restore a soft-deleted category. Requires ADMIN role.',
  })
  @ApiParam({
    name: 'id',
    description: 'Category ID',
    example: '507f1f77bcf86cd799439011',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category restored successfully',
    type: CategoryResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found or cannot be restored',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Unauthorized',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Forbidden - Requires ADMIN role',
  })
  async restore(@Param('id') id: string): Promise<CategoryResponseDto> {
    return this.categoryService.restore(id);
  }
}
