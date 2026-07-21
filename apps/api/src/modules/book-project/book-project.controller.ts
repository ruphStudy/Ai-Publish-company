import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { User} from '../auth/entities/user.entity';
import { UserRole } from '../auth/entities/user.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  BookProjectQueryDto} from './dto';
import {
  BookProjectResponseDto,
  CreateBookProjectDto,
  CreateGenerationRequestDto,
  PaginatedBookProjectResponseDto,
  UpdateBookProjectDto,
} from './dto';
import { BookProjectService } from './book-project.service';
import { BookReviewReaderService } from './book-review-reader.service';

@ApiTags('book-projects')
@Controller('book-projects')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class BookProjectController {
  constructor(
    private readonly service: BookProjectService,
    private readonly reviewReader: BookReviewReaderService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.AUTHOR)
  @ApiOperation({ summary: 'Create a book project' })
  @ApiBody({ type: CreateBookProjectDto })
  @ApiResponse({ status: HttpStatus.CREATED, type: BookProjectResponseDto })
  async create(
    @Body() dto: CreateBookProjectDto,
    @CurrentUser() user: User,
  ): Promise<BookProjectResponseDto> {
    return this.service.create(dto, user.id);
  }

  @Post('generation-requests')
  @Roles(UserRole.AUTHOR)
  @ApiOperation({ summary: 'Create a draft book project and generation request' })
  async createGenerationRequest(
    @Body() dto: CreateGenerationRequestDto,
    @CurrentUser() user: User,
  ) {
    return this.service.createGenerationRequest(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'List book projects' })
  @ApiResponse({ status: HttpStatus.OK, type: PaginatedBookProjectResponseDto })
  async findAll(
    @Query() query: BookProjectQueryDto,
    @CurrentUser() user: User,
  ): Promise<PaginatedBookProjectResponseDto> {
    return this.service.findAll(query, user);
  }

  @Get('code/:projectCode')
  @ApiOperation({ summary: 'Get a book project by project code' })
  @ApiParam({ name: 'projectCode' })
  @ApiResponse({ status: HttpStatus.OK, type: BookProjectResponseDto })
  async findByProjectCode(
    @Param('projectCode') projectCode: string,
    @CurrentUser() user: User,
  ): Promise<BookProjectResponseDto> {
    return this.service.findByProjectCode(projectCode, user);
  }

  @Get(':id/generation-status')
  @Roles(UserRole.ADMIN, UserRole.AUTHOR)
  @ApiOperation({ summary: 'Get generation status for a book project' })
  @ApiParam({ name: 'id' })
  async generationStatus(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ) {
    return this.service.generationStatus(id, user);
  }

  @Post(':id/generation/retry')
  @Roles(UserRole.ADMIN, UserRole.AUTHOR)
  @ApiOperation({ summary: 'Retry a failed book generation from the last completed step' })
  @ApiParam({ name: 'id' })
  async retryGeneration(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ) {
    return this.service.retryGeneration(id, user);
  }

  @Get(':id/review')
  @Roles(UserRole.ADMIN, UserRole.AUTHOR)
  @ApiOperation({ summary: 'Get review-ready manuscript summary' })
  @ApiParam({ name: 'id' })
  async reviewSummary(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ) {
    return this.reviewReader.summary(id, user);
  }

  @Get(':id/review/items/:type/:key')
  @Roles(UserRole.ADMIN, UserRole.AUTHOR)
  @ApiOperation({ summary: 'Get review-ready manuscript item content' })
  async reviewItem(
    @Param('id') id: string,
    @Param('type') type: 'front' | 'chapter' | 'back',
    @Param('key') key: string,
    @CurrentUser() user: User,
  ) {
    return this.reviewReader.item(id, type, key, user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a book project by ID' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: HttpStatus.OK, type: BookProjectResponseDto })
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ): Promise<BookProjectResponseDto> {
    return this.service.findOne(id, user);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN, UserRole.AUTHOR)
  @ApiOperation({ summary: 'Update a book project' })
  @ApiParam({ name: 'id' })
  @ApiBody({ type: UpdateBookProjectDto })
  @ApiResponse({ status: HttpStatus.OK, type: BookProjectResponseDto })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateBookProjectDto,
    @CurrentUser() user: User,
  ): Promise<BookProjectResponseDto> {
    return this.service.update(id, dto, user);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Soft delete a book project' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ): Promise<void> {
    return this.service.remove(id, user.id);
  }

  @Patch(':id/restore')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Restore a soft-deleted book project' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: HttpStatus.OK, type: BookProjectResponseDto })
  async restore(@Param('id') id: string): Promise<BookProjectResponseDto> {
    return this.service.restore(id);
  }
}
