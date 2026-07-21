import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from './decorators/current-user.decorator';
import { Roles } from './decorators/roles.decorator';
import { User, UserRole } from './entities/user.entity';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { AuthService } from './auth.service';

@ApiTags('users')
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class UserAdminController {
  constructor(private readonly authService: AuthService) {}

  @Get()
  @Roles(UserRole.ADMIN)
  listUsers() {
    return this.authService.listUsers();
  }

  @Post()
  @Roles(UserRole.ADMIN)
  createUser(
    @Body() dto: { fullName: string; email: string; password: string; roles?: UserRole[]; isActive?: boolean },
    @CurrentUser() user: User,
  ) {
    return this.authService.createUser(dto, user.id);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  updateUser(
    @Param('id') id: string,
    @Body() dto: { fullName?: string; roles?: UserRole[]; isActive?: boolean; password?: string },
    @CurrentUser() user: User,
  ) {
    return this.authService.updateUser(id, dto, user.id);
  }
}
