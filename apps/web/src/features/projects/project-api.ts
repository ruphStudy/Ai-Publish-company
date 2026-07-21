import { api } from '@/lib/api-client';

export interface BookProject {
  id: string;
  projectCode: string;
  title: string;
  subtitle?: string | null;
  description?: string | null;
  categoryId: string;
  niche?: string | null;
  microNiche?: string | null;
  language: string;
  targetMarket: string;
  targetAudience?: string | null;
  writingStyle?: string | null;
  tone?: string | null;
  objective?: string | null;
  estimatedWordCount?: number | null;
  estimatedChapterCount?: number | null;
  status: string;
  progress: number;
  currentStage: string;
  metadata?: Record<string, unknown>;
  updatedAt: string;
  createdAt: string;
  version?: number;
}

export interface ProjectListResponse {
  data: BookProject[];
  meta: { total: number; page: number; limit: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
}

export interface ProjectPayload {
  title: string;
  subtitle?: string;
  description?: string;
  categoryId: string;
  niche?: string;
  microNiche?: string;
  language: string;
  targetMarket: string;
  targetAudience?: string;
  writingStyle?: string;
  tone?: string;
  objective?: string;
  estimatedWordCount?: number;
  estimatedChapterCount?: number;
  targetPlatforms?: string[];
  metadata?: Record<string, unknown>;
}

export interface GenerationRequestPayload {
  categoryHierarchy: Array<{ id: string; name: string; slug: string; level?: number | null }>;
  bookSetup: {
    title?: string;
    language: string;
    bookLength: string;
    targetAudience: string;
    writingStyle: string;
    additionalInstructions?: string;
  };
  orchestrationMetadata?: Record<string, unknown>;
}

export interface GenerationRequestResponse {
  project: BookProject;
  generationRequest: {
    id: string;
    projectId: string;
    status: string;
    workflowVersion: string;
    generationStrategy: string;
    currentStage: string;
    progress: number;
    retryCount: number;
    createdAt: string;
    updatedAt: string;
  };
}

export interface GenerationStatusResponse {
  book: BookProject;
  generationRequest: (GenerationRequestResponse['generationRequest'] & {
    totalChapters: number;
    completedChapters: number;
    lastError?: string | null;
    failedStage?: string | null;
    startedAt?: string | null;
    nextRetryAt?: string | null;
    completedAt?: string | null;
  }) | null;
  status: string;
  currentStage: string;
  friendlyActivity?: string;
  currentActivity?: string;
  currentChapterTitle?: string | null;
  qualityStatus?: string | null;
  reviewReady?: boolean;
  bookStatus?: string;
  generationRequestStatus?: string;
  progress: number;
  totalChapters: number;
  completedChapters: number;
  completedPlanningSteps?: number;
  totalPlanningSteps?: number;
  planningStep?: number;
  planningActivity?: string;
  chapterPlanningComplete?: boolean;
  retryCount: number;
  lastError?: string | null;
  failedStage?: string | null;
  startedAt?: string | null;
  updatedAt: string;
  completedAt?: string | null;
  nextRetryAt?: string | null;
  retryEligible?: boolean;
  developmentError?: {
    errorCode?: string | null;
    errorSummary?: string | null;
    failedStage?: string | null;
    failedChapterTitle?: string | null;
    retryCount?: number;
  } | null;
}

export interface GenerationRetryResponse {
  bookId: string;
  generationRequestId: string;
  status: string;
  progress: number;
  totalChapters: number;
  completedChapters: number;
  resumedFrom: string;
  queuedAt: string;
}

export interface ReviewNavigationItem {
  key: string;
  type: 'front' | 'chapter' | 'back';
  order: number;
  title: string;
}

export interface BookReviewSummary {
  bookId: string;
  originalTitle: string;
  refinedTitle: string;
  subtitle?: string | null;
  authorDisplayName?: string | null;
  language: string;
  categoryBreadcrumb: Array<{ id?: string; name?: string; slug?: string }>;
  bookStatus: string;
  manuscriptVersion: number;
  qualityStatus?: string | null;
  estimatedTotalWords: number;
  actualTotalWords: number;
  totalChapters: number;
  frontMatterSummary: ReviewNavigationItem[];
  orderedChapterSummaries: Array<ReviewNavigationItem & { chapterNumber?: number; actualWordCount?: number | null }>;
  backMatterSummary: ReviewNavigationItem[];
  navigation: ReviewNavigationItem[];
  createdAt: string;
  reviewReadyAt?: string | null;
}

export interface BookReviewItem {
  type: 'front' | 'chapter' | 'back';
  key: string;
  order: number;
  title: string;
  partTitle?: string | null;
  content: Record<string, unknown>;
}

export const projectQueryKeys = {
  list: (params: Record<string, unknown>) => ['projects', params] as const,
  detail: (id?: string) => ['projects', id] as const,
  generationStatus: (id?: string) => ['projects', id, 'generation-status'] as const,
  reviewSummary: (id?: string) => ['projects', id, 'review'] as const,
  reviewItem: (id?: string, type?: string, key?: string) => ['projects', id, 'review', type, key] as const,
};

export async function fetchProjects(params: Record<string, unknown>) {
  const { data } = await api.get<ProjectListResponse>('/book-projects', { params });
  return data;
}

export async function fetchProject(id: string) {
  const { data } = await api.get<BookProject>(`/book-projects/${id}`);
  return data;
}

export async function fetchGenerationStatus(id: string) {
  const { data } = await api.get<GenerationStatusResponse>(`/book-projects/${id}/generation-status`);
  return data;
}

export async function fetchBookReviewSummary(id: string) {
  const { data } = await api.get<BookReviewSummary>(`/book-projects/${id}/review`);
  return data;
}

export async function fetchBookReviewItem(id: string, type: ReviewNavigationItem['type'], key: string) {
  const { data } = await api.get<BookReviewItem>(`/book-projects/${id}/review/items/${type}/${encodeURIComponent(key)}`);
  return data;
}

export async function createProject(payload: ProjectPayload) {
  const { data } = await api.post<BookProject>('/book-projects', payload);
  return data;
}

export async function createGenerationRequest(payload: GenerationRequestPayload) {
  const { data } = await api.post<GenerationRequestResponse>('/book-projects/generation-requests', payload);
  return data;
}

export async function retryGeneration(id: string) {
  const { data } = await api.post<GenerationRetryResponse>(`/book-projects/${id}/generation/retry`);
  return data;
}

export async function updateProject(id: string, payload: Partial<ProjectPayload> & { status?: string; currentStage?: string; progress?: number }) {
  const { data } = await api.patch<BookProject>(`/book-projects/${id}`, payload);
  return data;
}

export async function deleteProject(id: string) {
  await api.delete(`/book-projects/${id}`);
}
