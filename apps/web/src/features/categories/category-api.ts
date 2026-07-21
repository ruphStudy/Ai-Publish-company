import { api } from '@/lib/api-client';

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId?: string | null;
  displayOrder: number;
  status: 'active' | 'inactive';
  icon: string | null;
  color: string | null;
  level?: number;
  rank?: number;
  trendScore?: number;
  demandScore?: number;
  competitionScore?: number;
  opportunityScore?: number;
  market?: string | null;
  language?: string | null;
  lastVerifiedAt?: string | null;
  confidence?: number;
  children?: Category[];
  createdAt: string;
  updatedAt: string;
}

export interface CategoryListResponse {
  data: Category[];
  meta: { total: number; page: number; limit: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
}

export const categoryQueryKeys = {
  list: (params: Record<string, unknown>) => ['categories', params] as const,
  children: (params: Record<string, unknown>) => ['categories', 'children', params] as const,
};

export async function fetchCategories(params: Record<string, unknown>) {
  const { data } = await api.get<CategoryListResponse>('/categories', { params });
  return data;
}

export async function fetchActiveCategoryLevel(parentId: string | null) {
  return (await fetchActiveCategoryLevelPage({ parentId })).data;
}

export async function fetchActiveCategoryLevelPage({
  parentId,
  page = 1,
  limit = 24,
  market = 'US',
  language = 'en',
}: {
  parentId: string | null;
  page?: number;
  limit?: number;
  market?: string;
  language?: string;
}) {
  const { data } = await api.get<CategoryListResponse>('/categories', {
    params: {
      status: 'active',
      parentId: parentId ?? 'root',
      page,
      limit,
      market,
      language,
      sortBy: 'rank',
      sortOrder: 'asc',
    },
  });
  return data;
}

export async function fetchCategoryHierarchy(params: Record<string, unknown> = {}) {
  const { data } = await api.get<Category[]>('/categories/hierarchy', { params });
  return data;
}

export interface CategoryDiscoveryStatus {
  status: 'NEVER_RUN' | 'READY' | 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'DEAD_LETTERED' | 'CANCELLED';
  progress: number;
  currentStage: string | null;
  checkpointSummary: Record<string, unknown>;
  lastRefreshAt: string | null;
  nextRefreshAt: string | null;
  refreshIntervalDays: number;
  lastFailureReason: string | null;
  latestExecutionId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  retryAvailable: boolean;
}

export async function fetchCategoryDiscoveryAdmin(params: Record<string, unknown> = {}) {
  const { data } = await api.get<{ status: CategoryDiscoveryStatus; data: Category[] }>('/categories/admin/discovery', { params });
  return data;
}

export async function refreshCategoryDiscovery(payload: { market?: string; language?: string } = {}) {
  const { data } = await api.post('/categories/admin/discovery/refresh', payload);
  return data;
}

export async function retryCategoryDiscovery(payload: { market?: string; language?: string } = {}) {
  const { data } = await api.post('/categories/admin/discovery/retry', payload);
  return data;
}

export async function createCategory(payload: Partial<Category>) {
  const { data } = await api.post<Category>('/categories', payload);
  return data;
}

export async function updateCategory(id: string, payload: Partial<Category>) {
  const { data } = await api.patch<Category>(`/categories/${id}`, payload);
  return data;
}

export async function deleteCategory(id: string) {
  await api.delete(`/categories/${id}`);
}

export async function restoreCategory(id: string) {
  const { data } = await api.patch<Category>(`/categories/${id}/restore`);
  return data;
}
