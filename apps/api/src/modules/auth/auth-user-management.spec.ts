import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { UserRole } from './entities/user.entity';

function user(overrides: Record<string, unknown> = {}) {
  const base = {
    id: '507f1f77bcf86cd799439011',
    _id: '507f1f77bcf86cd799439011',
    email: 'author@example.com',
    firstName: 'Author',
    lastName: 'User',
    roles: [UserRole.AUTHOR],
    isActive: true,
    save: jest.fn(),
    ...overrides,
  };
  return base;
}

function service(overrides: Partial<{
  model: Record<string, jest.Mock>;
  settings: Record<string, jest.Mock>;
  jwt: Record<string, jest.Mock>;
}> = {}) {
  const model = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockImplementation(async (payload) => user(payload)),
    findByIdAndUpdate: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }) }) }),
    ...overrides.model,
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('token'), ...overrides.jwt };
  const config = { getOrThrow: jest.fn((key: string) => key.includes('Expiry') ? '15m' : 'secret-with-enough-length') };
  const audit = { log: jest.fn() };
  const settings = { effectiveValue: jest.fn().mockResolvedValue({ value: true }), ...overrides.settings };
  return { auth: new AuthService(model as never, jwt as never, config as never, audit as never, settings as never), model, jwt, settings, audit };
}

describe('AUTHOR registration and admin user management', () => {
  it('registers a normalized AUTHOR and never accepts role from public payload', async () => {
    const { auth, model } = service();
    const response = await auth.register({ fullName: 'New Author', email: ' New.Author@Example.COM ', password: 'Valid123!', confirmPassword: 'Valid123!', acceptTerms: true, role: UserRole.ADMIN as never });
    expect(model.findOne).toHaveBeenCalledWith({ email: 'new.author@example.com' });
    expect(model.create.mock.calls[0][0].roles).toEqual([UserRole.AUTHOR]);
    expect(response.user.roles).toEqual([UserRole.AUTHOR]);
    expect(response.user.email).toBe('new.author@example.com');
  });

  it('rejects duplicate email', async () => {
    const { auth } = service({ model: { findOne: jest.fn().mockResolvedValue(user()) } });
    await expect(auth.register({ fullName: 'New Author', email: 'author@example.com', password: 'Valid123!', confirmPassword: 'Valid123!', acceptTerms: true })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects password confirmation mismatch', async () => {
    const { auth } = service();
    await expect(auth.register({ fullName: 'New Author', email: 'author@example.com', password: 'Valid123!', confirmPassword: 'Other123!', acceptTerms: true })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects registration when disabled', async () => {
    const { auth } = service({ settings: { effectiveValue: jest.fn().mockResolvedValue({ value: false }) } });
    await expect(auth.register({ fullName: 'New Author', email: 'author@example.com', password: 'Valid123!', confirmPassword: 'Valid123!', acceptTerms: true })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows ADMIN to manually create AUTHOR and ADMIN users', async () => {
    const { auth, model } = service();
    await auth.createUser({ fullName: 'Manual Author', email: 'manual@example.com', password: 'Valid123!', roles: [UserRole.AUTHOR] }, '507f1f77bcf86cd799439011');
    expect(model.create.mock.calls[0][0].roles).toEqual([UserRole.AUTHOR]);
    await auth.createUser({ fullName: 'Manual Admin', email: 'admin2@example.com', password: 'Valid123!', roles: [UserRole.ADMIN] }, '507f1f77bcf86cd799439011');
    expect(model.create.mock.calls[1][0].roles).toEqual([UserRole.ADMIN]);
  });

  it('supports admin role assignment update', async () => {
    const updated = user({ roles: [UserRole.ADMIN] });
    const { auth, model } = service({ model: { findByIdAndUpdate: jest.fn().mockResolvedValue(updated) } });
    const result = await auth.updateUser('507f1f77bcf86cd799439012', { roles: [UserRole.ADMIN], isActive: true }, '507f1f77bcf86cd799439011');
    expect(model.findByIdAndUpdate.mock.calls[0][1].roles).toEqual([UserRole.ADMIN]);
    expect(result.roles).toEqual([UserRole.ADMIN]);
  });
});
