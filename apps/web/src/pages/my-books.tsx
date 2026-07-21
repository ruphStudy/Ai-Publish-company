import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, RotateCcw, Search, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchProjects, projectQueryKeys, retryGeneration } from '@/features/projects/project-api';

const STATUS_OPTIONS = ['ALL', 'DRAFT', 'GENERATING', 'REVIEW_READY', 'GENERATION_FAILED', 'CANCELLED', 'PUBLISHED', 'ARCHIVED'];

function statusLabel(project: { status: string; currentStage?: string; progress?: number }) {
  const labels: Record<string, string> = {
    DRAFT: 'Draft',
    GENERATING: 'Generating',
    REVIEW_READY: 'Ready for Review',
    GENERATION_FAILED: 'Generation Failed',
    CANCELLED: 'Cancelled',
    RESEARCHING: 'Generating',
    OUTLINE_READY: 'Ready for Outline',
    WRITING: 'Writing',
    REVIEWING: 'Reviewing',
    READY_FOR_PUBLISHING: 'Ready for Publishing',
    PUBLISHED: 'Published',
    ARCHIVED: 'Archived',
  };
  if (project.status === 'GENERATING') {
    if (Number(project.progress ?? 0) >= 85 || project.currentStage === 'FINALIZING' || project.currentStage === 'QUALITY_REVIEW' || project.currentStage === 'PRODUCTION_READY') return 'Finalizing';
    if (Number(project.progress ?? 0) >= 55 || project.currentStage === 'WRITING') return 'Generating';
    return 'Planning';
  }
  return labels[project.status] ?? project.status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (value) => value.toUpperCase());
}

function statusOptionLabel(status: string) {
  if (status === 'ALL') return 'All statuses';
  return statusLabel({ status });
}

function primaryAction(project: { id: string; status: string }) {
  if (project.status === 'DRAFT') return { label: 'Continue Setup', path: `/generation/${project.id}` };
  if (project.status === 'GENERATING') return { label: 'View Progress', path: `/generation-status/${project.id}` };
  if (project.status === 'REVIEW_READY') return { label: 'Review Book', path: `/books/${project.id}/review` };
  if (project.status === 'GENERATION_FAILED') return { label: 'View Status', path: `/generation-status/${project.id}` };
  return { label: 'Continue', path: `/generation/${project.id}` };
}

export function MyBooksPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [retryBookId, setRetryBookId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const params = useMemo(() => ({ search: search || undefined, status: status === 'ALL' ? undefined : status, page, limit: 10, sortBy: 'updatedAt' as const, sortOrder: 'desc' as const }), [search, status, page]);
  const projects = useQuery({ queryKey: projectQueryKeys.list(params), queryFn: () => fetchProjects(params) });
  const retryMutation = useMutation({
    mutationFn: (id: string) => retryGeneration(id),
    onSuccess: async () => {
      setRetryBookId(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });
  const books = projects.data?.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h1 className="text-3xl font-bold tracking-tight">My Books</h1><p className="text-muted-foreground">View and continue the books you created.</p></div>
        <Button asChild><Link to="/generate-book"><Sparkles className="mr-2 h-4 w-4" />Generate New Book</Link></Button>
      </div>

      <Card><CardContent className="grid gap-4 pt-6 md:grid-cols-[1fr_220px]"><div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search my books" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></div><Select value={status} onValueChange={(value) => { setStatus(value); setPage(1); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{STATUS_OPTIONS.map((item) => <SelectItem key={item} value={item}>{statusOptionLabel(item)}</SelectItem>)}</SelectContent></Select></CardContent></Card>

      {projects.isLoading ? <div className="space-y-3">{Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-32" />)}</div> : null}
      {projects.isError ? <Card><CardContent className="py-10 text-center text-destructive">Unable to load your books. <Button variant="link" onClick={() => projects.refetch()}>Retry</Button></CardContent></Card> : null}
      {!projects.isLoading && !projects.isError && !books.length ? (
        <Card><CardContent className="py-12 text-center"><BookOpen className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-4 text-sm text-muted-foreground">You have not created any books yet.</p><Button asChild className="mt-4"><Link to="/generate-book">Generate Your First Book</Link></Button></CardContent></Card>
      ) : null}

      <div className="space-y-4">
        {books.map((project) => {
          const action = primaryAction(project);
          return (
            <Card key={project.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div><CardTitle>{project.title}</CardTitle><CardDescription>{project.projectCode} • Updated {new Date(project.updatedAt).toLocaleDateString()}</CardDescription></div>
                <Badge>{statusLabel(project)}</Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                <Progress value={project.progress ?? 0} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button asChild variant="outline"><Link to={`/projects/${project.id}`}>View<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                  {project.status === 'GENERATION_FAILED' ? <Button variant="outline" onClick={() => setRetryBookId(project.id)} disabled={retryMutation.isPending}><RotateCcw className="mr-2 h-4 w-4" />Retry Generation</Button> : null}
                  <Button asChild><Link to={action.path}>{action.label}</Link></Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {projects.data && projects.data.meta.totalPages > 1 ? <div className="flex justify-end gap-2"><Button variant="outline" disabled={!projects.data.meta.hasPrevPage} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button><Button variant="outline" disabled={!projects.data.meta.hasNextPage} onClick={() => setPage((value) => value + 1)}>Next</Button></div> : null}
      <Dialog open={Boolean(retryBookId)} onOpenChange={(open) => !open && setRetryBookId(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Retry Generation</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Retry generation from the last completed step? Your completed chapters will be preserved.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRetryBookId(null)} disabled={retryMutation.isPending}>Cancel</Button>
            <Button onClick={() => retryBookId && retryMutation.mutate(retryBookId)} disabled={!retryBookId || retryMutation.isPending}>Retry Generation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
