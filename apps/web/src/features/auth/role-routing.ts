import type { AuthUser } from './auth-api';

export function isAdminUser(user?: Pick<AuthUser, 'roles'>) {
  return user?.roles?.includes('admin') ?? false;
}

export function isAuthorUser(user?: Pick<AuthUser, 'roles'>) {
  return user?.roles?.includes('author') ?? false;
}

export function postLoginPath(user?: Pick<AuthUser, 'roles'>) {
  return isAdminUser(user) ? '/dashboard' : '/dashboard';
}
