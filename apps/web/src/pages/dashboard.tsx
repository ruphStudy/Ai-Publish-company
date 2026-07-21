import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ArrowUpRight, BookOpen, Clock, Send, Sparkles, TrendingUp, Zap } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { dashboardQueryKeys, fetchDashboardSummary } from '@/features/dashboard/dashboard-api';
import { launchQuickActions } from '@/app/routes';
import { useDashboardPermissions } from '@/features/analytics-dashboard/hooks/use-dashboard-permissions';
import { hasPermissions } from '@/features/analytics-dashboard/lib/permissions';
import { useAuth } from '@/features/auth/auth-provider';
import { isAuthorUser } from '@/features/auth/role-routing';
import { fetchProjects, projectQueryKeys, type BookProject } from '@/features/projects/project-api';

export function DashboardPage() {
  const auth = useAuth();
  if (isAuthorUser(auth.user) && !auth.user?.roles?.includes('admin')) {
    return <AuthorDashboardPage />;
  }

  const permissions = useDashboardPermissions();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: dashboardQueryKeys.summary, queryFn: fetchDashboardSummary });
  const actions = launchQuickActions.filter((action) => hasPermissions(action.permission ? [action.permission] : undefined, permissions));

  if (isLoading) return <div className="space-y-6"><Skeleton className="h-20" /><div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-32" />)}</div><Skeleton className="h-80" /></div>;
  if (isError) return <Card><CardContent className="py-10 text-center text-destructive">Unable to load dashboard. <Button variant="link" onClick={() => refetch()}>Retry</Button></CardContent></Card>;

  const cards = [
    { title: 'Total Categories', value: data?.kpis.categories.value ?? 0, helper: 'Database-backed taxonomy records', icon: BookOpen },
    { title: 'Book Projects', value: data?.kpis.projects.value ?? 0, helper: `${data?.kpis.projects.active ?? 0} active projects`, icon: Sparkles },
    { title: 'Publishing Queue', value: data?.kpis.publishingQueue.value ?? 0, helper: `${data?.kpis.publishingQueue.running ?? 0} running • ${data?.kpis.publishingQueue.failed ?? 0} failed`, icon: TrendingUp },
    { title: 'AI Insights', value: data?.kpis.aiInsights.value ?? 0, helper: 'Active generated insights', icon: Zap },
  ];

  return (
    <div className="space-y-6">
      <div><h1 className="text-3xl font-bold tracking-tight">Dashboard</h1><p className="text-muted-foreground">Publishing overview from live APC data.</p></div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => <Card key={card.title}><CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2"><CardTitle className="text-sm font-medium">{card.title}</CardTitle><card.icon className="h-4 w-4 text-muted-foreground" /></CardHeader><CardContent><div className="text-2xl font-bold">{card.value.toLocaleString()}</div><p className="text-xs text-muted-foreground">{card.helper}</p></CardContent></Card>)}
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-7">
        <Card className="col-span-4">
          <CardHeader><CardTitle>Recent Projects</CardTitle><CardDescription>Latest book projects from the database</CardDescription></CardHeader>
          <CardContent>
            {!data?.recentProjects.length ? <p className="py-8 text-center text-sm text-muted-foreground">No book projects yet.</p> : <div className="space-y-4">{data.recentProjects.map((project) => <div key={project.id} className="flex items-center justify-between gap-4"><div className="min-w-0 space-y-1"><p className="truncate text-sm font-medium leading-none">{project.title}</p><p className="text-sm text-muted-foreground">{project.projectCode} • {project.currentStage}</p></div><div className="flex items-center gap-2"><Badge variant={project.status === 'PUBLISHED' ? 'default' : project.status === 'REVIEWING' ? 'secondary' : 'outline'}>{project.status}</Badge><span className="text-xs text-muted-foreground">{new Date(project.updatedAt).toLocaleDateString()}</span></div></div>)}</div>}
          </CardContent>
        </Card>

        <Card className="col-span-3">
          <CardHeader><CardTitle>Quick Actions</CardTitle><CardDescription>Available actions for your role</CardDescription></CardHeader>
          <CardContent className="space-y-2">{actions.length ? actions.map((action) => <Button key={action.id} asChild className="h-auto w-full justify-between p-4 text-left" variant="outline"><Link to={action.path}><span><span className="block font-medium">{action.label}</span><span className="block text-xs text-muted-foreground">{action.description}</span></span><ArrowUpRight className="h-4 w-4" /></Link></Button>) : <p className="py-8 text-center text-sm text-muted-foreground">No quick actions available.</p>}</CardContent>
        </Card>
      </div>

      <Card className="bg-gradient-to-br from-primary/10 via-secondary/10 to-background">
        <CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" />AI-Powered Insights</CardTitle><CardDescription>Latest validated insight records</CardDescription></CardHeader>
        <CardContent className="space-y-3">{!data?.recentInsights.length ? <p className="py-8 text-center text-sm text-muted-foreground">No AI insights available yet.</p> : data.recentInsights.map((insight) => <div key={insight.id} className="rounded-lg border bg-card p-4"><div className="flex items-center justify-between gap-3"><p className="font-medium">{insight.title}</p><Badge variant={insight.priority === 'CRITICAL' || insight.priority === 'HIGH' ? 'warning' : 'secondary'}>{insight.priority}</Badge></div><p className="mt-2 text-sm text-muted-foreground">{insight.summary}</p><p className="mt-2 text-xs text-muted-foreground">Confidence {Math.round(insight.confidence)}% • {new Date(insight.generatedAt).toLocaleDateString()}</p></div>)}</CardContent>
      </Card>
    </div>
  );
}

function AuthorDashboardPage() {
  const auth = useAuth();
  const name = `${auth.user?.firstName ?? ''} ${auth.user?.lastName ?? ''}`.trim() || auth.user?.email || 'Author';
  const params = { page: 1, limit: 100, sortBy: 'updatedAt' as const, sortOrder: 'desc' as const };
  const projects = useQuery({ queryKey: projectQueryKeys.list(params), queryFn: () => fetchProjects(params) });
  const books = projects.data?.data ?? [];
  const recentBooks = books.slice(0, 6);
  const summary = createAuthorSummary(books, projects.data?.meta.total ?? books.length);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Welcome, {name}</h1>
          <p className="text-muted-foreground">Create, manage and publish your AI-generated books.</p>
        </div>
        <Button asChild>
          <Link to="/generate-book"><Sparkles className="mr-2 h-4 w-4" />Generate New Book</Link>
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {summary.map((item) => (
          <Card key={item.title}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{item.title}</CardTitle>
              <item.icon className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent><div className="text-2xl font-bold">{item.value.toLocaleString()}</div><p className="text-xs text-muted-foreground">{item.helper}</p></CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-7">
        <Card className="lg:col-span-4">
          <CardHeader><CardTitle>Recent Books</CardTitle><CardDescription>Your latest books and publishing projects.</CardDescription></CardHeader>
          <CardContent>
            {projects.isLoading ? <Skeleton className="h-32" /> : null}
            {projects.isError ? <p className="py-8 text-center text-sm text-destructive">Unable to load your books.</p> : null}
            {!projects.isLoading && !projects.isError && !recentBooks.length ? (
              <div className="py-10 text-center">
                <p className="text-sm text-muted-foreground">You have not created any books yet.</p>
                <Button asChild className="mt-4"><Link to="/generate-book">Generate Your First Book</Link></Button>
              </div>
            ) : null}
            <div className="space-y-4">
              {recentBooks.map((book) => (
                <div key={book.id} className="flex items-center justify-between gap-4 rounded-lg border p-4">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{book.title}</p>
                    <p className="text-sm text-muted-foreground">{book.currentStage} • Updated {new Date(book.updatedAt).toLocaleDateString()}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{book.status}</Badge>
                    <Button asChild size="sm" variant="outline"><Link to={`/generation/${book.id}`}>Continue<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader><CardTitle>Publishing Summary</CardTitle><CardDescription>Your publishing activity only.</CardDescription></CardHeader>
          <CardContent>
            {!books.length ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Publishing information will appear after you create and prepare a book.</p>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg border p-4"><div className="text-sm font-medium">Published books</div><div className="mt-1 text-2xl font-bold">{books.filter((book) => book.status === 'PUBLISHED').length}</div></div>
                <div className="rounded-lg border p-4"><div className="text-sm font-medium">Ready for publishing</div><div className="mt-1 text-2xl font-bold">{books.filter((book) => book.status === 'READY_FOR_PUBLISHING').length}</div></div>
                <p className="text-xs text-muted-foreground">Global publishing queues and system jobs are available only to administrators.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function createAuthorSummary(books: BookProject[], total: number) {
  const drafts = books.filter((book) => book.status === 'DRAFT').length;
  const published = books.filter((book) => book.status === 'PUBLISHED').length;
  const inProgress = books.filter((book) => !['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(book.status)).length;
  return [
    { title: 'Total Books', value: total, helper: 'Books you own', icon: BookOpen },
    { title: 'Drafts', value: drafts, helper: 'Started but not published', icon: Clock },
    { title: 'Published', value: published, helper: 'Live or completed books', icon: Send },
    { title: 'In Progress', value: inProgress, helper: 'Currently moving through production', icon: TrendingUp },
  ];
}
