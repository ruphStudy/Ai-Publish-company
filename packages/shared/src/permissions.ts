export enum AppPermission {
  ANALYTICS_READ = 'analytics:read',
  ANALYTICS_FINANCIAL_READ = 'analytics:financial:read',
  BOOKS_READ = 'books:read',
  BOOKS_CREATE = 'books:create',
  CATEGORIES_READ = 'categories:read',
  CATEGORIES_WRITE = 'categories:write',
  CATEGORIES_DELETE = 'categories:delete',
  PUBLISHING_READ = 'publishing:read',
  PUBLISHING_WRITE = 'publishing:write',
  OPPORTUNITIES_READ = 'opportunities:read',
  OPPORTUNITIES_WRITE = 'opportunities:write',
  AI_INSIGHTS_READ = 'ai-insights:read',
  JOBS_READ = 'jobs:read',
  JOBS_TRIGGER = 'jobs:trigger',
  JOBS_CANCEL = 'jobs:cancel',
  RECOVERY_READ = 'recovery:read',
  RECOVERY_MANAGE = 'recovery:manage',
  SETTINGS_READ = 'settings:read',
  SETTINGS_UPDATE = 'settings:update',
  USERS_READ = 'users:read',
  USERS_WRITE = 'users:write',
  PLATFORM_READ = 'platform:read',
}

export type AppRole = 'admin' | 'author';

export const rolePermissions: Record<AppRole, AppPermission[]> = {
  admin: Object.values(AppPermission),
  author: [
    AppPermission.ANALYTICS_READ,
    AppPermission.BOOKS_READ,
    AppPermission.BOOKS_CREATE,
    AppPermission.CATEGORIES_READ,
    AppPermission.PLATFORM_READ,
  ],
};

export function permissionsForRoles(roles: readonly string[] = []): AppPermission[] {
  return [...new Set(roles.flatMap((role) => rolePermissions[role as AppRole] ?? []))];
}
