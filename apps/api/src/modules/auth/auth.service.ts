import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { Model} from 'mongoose';
import { Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { permissionsForRoles } from '@ai-publishing/shared';

import { User, UserRole } from './entities/user.entity';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { AuthResponseDto } from './dto/auth-response.dto';
import { AuditService } from '../audit/audit.service';
import { AuditAction, AuditEntityType } from '../audit/entities/audit-log.entity';
import { SettingsService } from '../settings/settings.service';

export interface RequestContext {
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  private readonly accessTokenSecret: string;
  private readonly accessTokenExpiry: string;
  private readonly refreshTokenSecret: string;
  private readonly refreshTokenExpiry: string;

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
    private readonly settingsService: SettingsService,
  ) {
    this.accessTokenSecret = this.config.getOrThrow<string>('jwt.secret');
    this.accessTokenExpiry = this.config.getOrThrow<string>('jwt.expiresIn');
    this.refreshTokenSecret = this.config.getOrThrow<string>('jwt.refreshSecret');
    this.refreshTokenExpiry = this.config.getOrThrow<string>('jwt.refreshExpiresIn');
  }

  async register(
    dto: RegisterDto,
    context?: RequestContext,
  ): Promise<AuthResponseDto> {
    const registration = await this.settingsService.effectiveValue('auth.public_registration_enabled', {});
    if (registration.value !== true) {
      throw new ForbiddenException('Public registration is currently unavailable');
    }
    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Password confirmation does not match');
    }
    const email = this.normalizeEmail(dto.email);
    const { firstName, lastName } = this.splitName(dto.fullName);
    const existingUser = await this.userModel.findOne({ email });
    if (existingUser) {
      throw new ConflictException('An account with this email already exists');
    }

    const hashedPassword = await this.hashPassword(dto.password);

    const user = await this.userModel.create({
      email,
      password: hashedPassword,
      firstName,
      lastName,
      roles: [UserRole.AUTHOR],
      createdBy: null,
    });

    user.createdBy = user._id;
    await user.save();

    const response = await this.generateAuthResponse(user);

    await this.auditService.log({
      action: AuditAction.REGISTER,
      entityType: AuditEntityType.USER,
      entityId: user._id as Types.ObjectId,
      performedBy: user._id as Types.ObjectId,
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
      description: `New user registered: ${user.email}`,
    });

    return response;
  }

  async login(
    dto: LoginDto,
    context?: RequestContext,
  ): Promise<AuthResponseDto> {
    const user = await this.userModel
      .findOne({ email: this.normalizeEmail(dto.email) })
      .select('+password');

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Account is deactivated');
    }

    const isPasswordValid = await this.comparePasswords(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const response = await this.generateAuthResponse(user);

    await this.auditService.log({
      action: AuditAction.LOGIN,
      entityType: AuditEntityType.USER,
      entityId: user._id as Types.ObjectId,
      performedBy: user._id as Types.ObjectId,
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
      description: `User logged in: ${user.email}`,
    });

    return response;
  }

  async refreshToken(token: string): Promise<AuthResponseDto> {
    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret: this.refreshTokenSecret,
      });

      const user = await this.userModel
        .findById(payload.sub)
        .select('+refreshToken');

      if (!user || !user.isActive) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      if (!user.refreshToken) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      const isValid = await bcrypt.compare(token, user.refreshToken);
      if (!isValid) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      return this.generateAuthResponse(user);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  async logout(
    userId: string,
    context?: RequestContext,
  ): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, { refreshToken: null });

    await this.auditService.log({
      action: AuditAction.LOGOUT,
      entityType: AuditEntityType.USER,
      entityId: new Types.ObjectId(userId),
      performedBy: new Types.ObjectId(userId),
      ipAddress: context?.ipAddress,
      userAgent: context?.userAgent,
      description: 'User logged out',
    });
  }

  async registrationStatus() {
    const registration = await this.settingsService.effectiveValue('auth.public_registration_enabled', {});
    return { enabled: registration.value === true };
  }

  async validateUser(userId: string): Promise<User> {
    const user = await this.userModel.findById(userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }
    return user;
  }

  async listUsers() {
    const users = await this.userModel.find().sort({ createdAt: -1 }).lean().exec();
    return users.map((user) => this.safeUser(user as User));
  }

  async createUser(dto: { fullName: string; email: string; password: string; roles?: UserRole[]; isActive?: boolean }, adminId: string) {
    const email = this.normalizeEmail(dto.email);
    if (await this.userModel.findOne({ email })) throw new ConflictException('An account with this email already exists');
    const { firstName, lastName } = this.splitName(dto.fullName);
    const roles = this.normalizeRoles(dto.roles ?? [UserRole.AUTHOR]);
    const user = await this.userModel.create({ email, password: await this.hashPassword(dto.password), firstName, lastName, roles, isActive: dto.isActive ?? true, createdBy: new Types.ObjectId(adminId), updatedBy: new Types.ObjectId(adminId) });
    return this.safeUser(user);
  }

  async updateUser(id: string, dto: { fullName?: string; roles?: UserRole[]; isActive?: boolean; password?: string }, adminId: string) {
    const update: Record<string, unknown> = { updatedBy: new Types.ObjectId(adminId) };
    if (dto.fullName) Object.assign(update, this.splitName(dto.fullName));
    if (dto.roles) update.roles = this.normalizeRoles(dto.roles);
    if (dto.isActive !== undefined) update.isActive = dto.isActive;
    if (dto.password) update.password = await this.hashPassword(dto.password);
    const user = await this.userModel.findByIdAndUpdate(id, update, { new: true });
    if (!user) throw new BadRequestException('User not found');
    return this.safeUser(user);
  }

  private async generateAuthResponse(user: User): Promise<AuthResponseDto> {
    const payload = {
      sub: user.id,
      email: user.email,
      roles: user.roles,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.accessTokenSecret,
      expiresIn: this.accessTokenExpiry,
    });

    const refreshToken = await this.jwtService.signAsync(
      { sub: user.id },
      {
        secret: this.refreshTokenSecret,
        expiresIn: this.refreshTokenExpiry,
      },
    );

    const hashedRefreshToken = await bcrypt.hash(refreshToken, 10);
    await this.userModel.findByIdAndUpdate(user.id, {
      refreshToken: hashedRefreshToken,
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roles: user.roles,
        permissions: permissionsForRoles(user.roles),
      },
    };
  }

  private async hashPassword(password: string): Promise<string> {
    const salt = await bcrypt.genSalt(12);
    return bcrypt.hash(password, salt);
  }

  private async comparePasswords(plain: string, hashed: string): Promise<boolean> {
    return bcrypt.compare(plain, hashed);
  }

  private normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  private splitName(fullName: string) {
    const parts = fullName.trim().replace(/\s+/g, ' ').split(' ');
    const firstName = parts.shift() ?? 'Author';
    const lastName = parts.join(' ') || 'User';
    return { firstName: firstName.slice(0, 50), lastName: lastName.slice(0, 50) };
  }

  private normalizeRoles(roles: UserRole[]) {
    const allowed = roles.filter((role) => [UserRole.ADMIN, UserRole.AUTHOR].includes(role));
    return [...new Set(allowed.length ? allowed : [UserRole.AUTHOR])];
  }

  private safeUser(user: User) {
    return { id: user.id ?? String(user._id), email: user.email, firstName: user.firstName, lastName: user.lastName, roles: user.roles, isActive: user.isActive, permissions: permissionsForRoles(user.roles), createdAt: user.createdAt, updatedAt: user.updatedAt };
  }
}
