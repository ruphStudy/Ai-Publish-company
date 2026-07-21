import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/components/providers/theme-provider';
import { DashboardLayout } from '@/components/layouts/dashboard-layout';
import { AuthProvider, useAuth } from '@/features/auth/auth-provider';
import { isAdminUser, isAuthorUser } from '@/features/auth/role-routing';

const DashboardPage = lazy(() => import('@/pages/dashboard').then((module) => ({ default: module.DashboardPage })));
const CategoriesPage = lazy(() => import('@/pages/categories').then((module) => ({ default: module.CategoriesPage })));
const SettingsPage = lazy(() => import('@/pages/settings').then((module) => ({ default: module.SettingsPage })));
const AnalyticsDashboardPage = lazy(() => import('@/pages/analytics').then((module) => ({ default: module.AnalyticsDashboardPage })));
const ExecutiveDashboardPage = lazy(() => import('@/features/executive-dashboard').then((module) => ({ default: module.ExecutiveDashboardPage })));
const UserDashboardPage = lazy(() => import('@/features/user-dashboard').then((module) => ({ default: module.UserDashboardPage })));
const SalesDashboardPage = lazy(() => import('@/features/sales-dashboard').then((module) => ({ default: module.SalesDashboardPage })));
const RevenueDashboardPage = lazy(() => import('@/features/revenue-dashboard').then((module) => ({ default: module.RevenueDashboardPage })));
const EntityAnalyticsDashboardPage = lazy(() => import('@/features/entity-analytics-dashboard').then((module) => ({ default: module.EntityAnalyticsDashboardPage })));
const OpportunityDashboardPage = lazy(() => import('@/features/opportunity-ai-dashboards').then((module) => ({ default: module.OpportunityDashboardPage })));
const AIInsightsDashboardPage = lazy(() => import('@/features/opportunity-ai-dashboards').then((module) => ({ default: module.AIInsightsDashboardPage })));
const OperationsDashboardPage = lazy(() => import('@/features/operations-admin-dashboards').then((module) => ({ default: module.OperationsDashboardPage })));
const AdministrationDashboardPage = lazy(() => import('@/features/operations-admin-dashboards').then((module) => ({ default: module.AdministrationDashboardPage })));
const BackgroundJobsPage = lazy(() => import('@/features/background-jobs').then((module) => ({ default: module.BackgroundJobsPage })));
const ResiliencePage = lazy(() => import('@/features/resilience').then((module) => ({ default: module.ResiliencePage })));
const LoginPage = lazy(() => import('@/pages/login').then((module) => ({ default: module.LoginPage })));
const RegisterPage = lazy(() => import('@/pages/register').then((module) => ({ default: module.RegisterPage })));
const ProjectsPage = lazy(() => import('@/pages/projects').then((module) => ({ default: module.ProjectsPage })));
const ProjectDetailPage = lazy(() => import('@/pages/projects').then((module) => ({ default: module.ProjectDetailPage })));
const UsersPage = lazy(() => import('@/pages/users').then((module) => ({ default: module.UsersPage })));
const GenerateBookPage = lazy(() => import('@/pages/generate-book').then((module) => ({ default: module.GenerateBookPage })));
const GenerationStatusPage = lazy(() => import('@/pages/generation-status').then((module) => ({ default: module.GenerationStatusPage })));
const MyBooksPage = lazy(() => import('@/pages/my-books').then((module) => ({ default: module.MyBooksPage })));
const AuthorAnalyticsPage = lazy(() => import('@/pages/author-analytics').then((module) => ({ default: module.AuthorAnalyticsPage })));
const ProfilePage = lazy(() => import('@/pages/profile').then((module) => ({ default: module.ProfilePage })));
const ReviewPlaceholderPage = lazy(() => import('@/pages/review-placeholder').then((module) => ({ default: module.ReviewPlaceholderPage })));

function ProtectedRoutes() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.isLoading) return <div className="p-6 text-sm text-muted-foreground">Loading session…</div>;
  if (!auth.isAuthenticated) return <Navigate to="/auth/login" replace state={{ from: location }} />;
  return <Outlet />;
}

function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const auth = useAuth();
  if (!auth.permissions.includes(permission)) return <div className="rounded-lg border bg-card p-10 text-center"><h1 className="text-2xl font-semibold">Access denied</h1><p className="mt-2 text-muted-foreground">You do not have permission to view this page.</p></div>;
  return children;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (!isAdminUser(auth.user)) return <div className="rounded-lg border bg-card p-10 text-center"><h1 className="text-2xl font-semibold">Access denied</h1><p className="mt-2 text-muted-foreground">You do not have permission to view this page.</p></div>;
  return children;
}

function RequireAuthor({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (!isAuthorUser(auth.user) || isAdminUser(auth.user)) return <div className="rounded-lg border bg-card p-10 text-center"><h1 className="text-2xl font-semibold">Access denied</h1><p className="mt-2 text-muted-foreground">You do not have permission to view this page.</p></div>;
  return children;
}

function AnalyticsLanding() {
  const auth = useAuth();
  return isAdminUser(auth.user) ? <Navigate to="/analytics/executive" replace /> : <AuthorAnalyticsPage />;
}

function ProjectsLanding() {
  const auth = useAuth();
  return isAdminUser(auth.user) ? <ProjectsPage /> : <Navigate to="/my-books" replace />;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 30,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
});

export function App() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="theme">
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
              <Routes>
                <Route path="/auth/login" element={<LoginPage />} />
                <Route path="/auth/register" element={<RegisterPage />} />
                <Route element={<ProtectedRoutes />}>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route element={<DashboardLayout />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/generate-book" element={<RequireAuthor><GenerateBookPage /></RequireAuthor>} />
                <Route path="/generation-status/:id" element={<RequireAuthor><GenerationStatusPage /></RequireAuthor>} />
                <Route path="/my-books" element={<RequireAuthor><MyBooksPage /></RequireAuthor>} />
                <Route path="/books/:id/review" element={<RequireAuthor><ReviewPlaceholderPage /></RequireAuthor>} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/analytics" element={<AnalyticsLanding />} />
                <Route path="/analytics/overview" element={<AnalyticsLanding />} />
                <Route path="/analytics/executive" element={<RequireAdmin><ExecutiveDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/user" element={<RequireAdmin><UserDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/sales" element={<RequireAdmin><SalesDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/revenue" element={<RequireAdmin><RevenueDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/books" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="book-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/editions" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="edition-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/authors" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="author-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/series" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="series-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/providers" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="provider-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/marketplaces" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="marketplace-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/geography" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="geographic-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/formats" element={<RequireAdmin><EntityAnalyticsDashboardPage dashboardKey="format-analytics-dashboard" /></RequireAdmin>} />
                <Route path="/analytics/opportunities" element={<RequireAdmin><OpportunityDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/ai-insights" element={<RequireAdmin><AIInsightsDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/operations" element={<RequireAdmin><OperationsDashboardPage /></RequireAdmin>} />
                <Route path="/analytics/administration" element={<RequireAdmin><AdministrationDashboardPage /></RequireAdmin>} />
                <Route path="/operations/jobs" element={<RequirePermission permission="jobs:read"><BackgroundJobsPage /></RequirePermission>} />
                <Route path="/operations/resilience" element={<RequirePermission permission="recovery:read"><ResiliencePage /></RequirePermission>} />
                <Route path="/analytics/:dashboardKey" element={<RequireAdmin><AnalyticsDashboardPage /></RequireAdmin>} />
                <Route path="/categories" element={<RequirePermission permission="categories:write"><CategoriesPage /></RequirePermission>} />
                <Route path="/users" element={<RequirePermission permission="users:read"><UsersPage /></RequirePermission>} />
                <Route path="/projects" element={<ProjectsLanding />} />
                <Route path="/projects/:id" element={<ProjectDetailPage />} />
                <Route path="/books" element={<ProjectsLanding />} />
                <Route path="/books/:id" element={<ProjectDetailPage />} />
                <Route path="/generation/:id" element={<ProjectDetailPage initialTab="generation" />} />
                <Route path="/production/:id" element={<ProjectDetailPage initialTab="production" />} />
                <Route path="/publishing/:id" element={<ProjectDetailPage initialTab="publishing" />} />
                <Route path="/export/:id" element={<ProjectDetailPage initialTab="export" />} />
                <Route path="/settings" element={<RequirePermission permission="settings:read"><SettingsPage /></RequirePermission>} />
                <Route path="*" element={<div className="rounded-lg border bg-card p-10 text-center"><h1 className="text-2xl font-semibold">Not found</h1><p className="mt-2 text-muted-foreground">This route is not available in the launch workspace.</p></div>} />
                  </Route>
                </Route>
              </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
