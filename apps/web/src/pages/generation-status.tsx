import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenCheck, ChevronRight, Clock, RotateCcw, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchGenerationStatus, projectQueryKeys, retryGeneration } from '@/features/projects/project-api';

const POLLING_INTERVAL_MS = Number(import.meta.env.VITE_GENERATION_STATUS_POLLING_INTERVAL_MS ?? 15000);
const ACTIVE_STATUSES = new Set(['PENDING', 'QUEUED', 'RUNNING', 'RETRY_PENDING']);
const TERMINAL_STATUSES = new Set(['COMPLETED', 'DEAD_LETTERED', 'FAILED_RECOVERABLE', 'FAILED_NON_RECOVERABLE', 'CANCELLED']);

function activityLabel(stage?: string | null, status?: string | null, bookStatus?: string | null) {
  if (status === 'CANCELLED') return 'Generation was cancelled';
  if (['DEAD_LETTERED', 'FAILED_RECOVERABLE', 'FAILED_NON_RECOVERABLE'].includes(status ?? '') || bookStatus === 'GENERATION_FAILED') return 'Generation could not be completed';
  if (status === 'RETRY_PENDING') return 'We hit a temporary issue and are trying again';
  if (status === 'COMPLETED' || bookStatus === 'REVIEW_READY') return 'Your book is ready for review';
  if (stage === 'RESEARCH' || stage === 'KNOWLEDGE' || stage === 'KNOWLEDGE_SYNTHESIS') return 'Researching your book';
  if (stage === 'BOOK_STRATEGY' || stage === 'BOOK_BLUEPRINT' || stage === 'BLUEPRINT' || stage === 'OUTLINE' || stage === 'CHAPTER_PLANNING') return 'Planning your book';
  if (stage === 'WRITING_READY') return 'Ready to write your book';
  if (stage === 'WRITING_COMPLETED') return 'Preparing your book for review';
  if (stage === 'MANUSCRIPT_ASSEMBLY') return 'Preparing your manuscript';
  if (stage === 'CONSISTENCY_REVIEW' || stage === 'DUPLICATION_REVIEW') return 'Reviewing your complete book';
  if (stage === 'FACTUAL_CONFIDENCE_REVIEW') return 'Checking content quality';
  if (stage === 'FRONT_MATTER_GENERATION' || stage === 'BACK_MATTER_GENERATION') return 'Completing your book';
  if (stage === 'LANGUAGE_AND_STYLE_PASS') return 'Polishing your writing';
  if (stage === 'FINAL_QUALITY_EVALUATION') return 'Performing final quality checks';
  if (stage === 'REVIEW_READY') return 'Your book is ready for review';
  if (stage === 'WRITING') return 'Writing your book';
  if (stage === 'QUALITY_REVIEW') return 'Reviewing quality';
  if (stage === 'PRODUCTION_READY') return 'Preparing your book for review';
  if (bookStatus === 'GENERATING') return 'Generating your book';
  return 'Preparing your book';
}

function statusLabel(status?: string | null) {
  const labels: Record<string, string> = {
    DRAFT: 'Draft',
    GENERATING: 'Generating',
    REVIEW_READY: 'Ready for Review',
    GENERATION_FAILED: 'Generation Failed',
    COMPLETED: 'Ready for Review',
    DEAD_LETTERED: 'Generation Failed',
    CANCELLED: 'Cancelled',
    RETRY_PENDING: 'Generating',
    PENDING: 'Generating',
    QUEUED: 'Generating',
    RUNNING: 'Generating',
  };
  return status ? labels[status] ?? status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (value) => value.toUpperCase()) : 'Generating';
}

function qualityLabel(status?: string | null) {
  if (status === 'PASS') return 'Quality checks passed';
  if (status === 'PASS_WITH_WARNINGS') return 'Ready for review with suggestions';
  return null;
}

function isComplete(status?: string | null, bookStatus?: string | null) {
  return status === 'COMPLETED' && bookStatus === 'REVIEW_READY';
}

function isTerminalFailure(status?: string | null, bookStatus?: string | null) {
  return ['DEAD_LETTERED', 'FAILED_RECOVERABLE', 'FAILED_NON_RECOVERABLE'].includes(status ?? '') || bookStatus === 'GENERATION_FAILED';
}

export function GenerationStatusPage() {
  const { id = '' } = useParams();
  const [confirmRetry, setConfirmRetry] = useState(false);
  const queryClient = useQueryClient();
  const generationStatus = useQuery({
    queryKey: projectQueryKeys.generationStatus(id),
    queryFn: () => fetchGenerationStatus(id),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      const bookStatus = query.state.data?.book.status;
      if (query.state.fetchStatus === 'fetching') return false;
      if (TERMINAL_STATUSES.has(String(status)) || bookStatus === 'REVIEW_READY' || bookStatus === 'GENERATION_FAILED') return false;
      return ACTIVE_STATUSES.has(String(status)) || bookStatus === 'GENERATING' ? POLLING_INTERVAL_MS : false;
    },
  });
  const retryMutation = useMutation({
    mutationFn: () => retryGeneration(id),
    onSuccess: async () => {
      setConfirmRetry(false);
      await queryClient.invalidateQueries({ queryKey: projectQueryKeys.generationStatus(id) });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });
  const project = generationStatus.data?.book;
  const requestStatus = generationStatus.data?.status;
  const bookStatus = project?.status;
  const friendlyActivity = generationStatus.data?.currentActivity ?? generationStatus.data?.friendlyActivity ?? activityLabel(generationStatus.data?.currentStage, requestStatus, bookStatus);
  const rawProgress = generationStatus.data?.progress ?? project?.progress ?? 0;
  const completed = generationStatus.data?.reviewReady === true || isComplete(requestStatus, bookStatus);
  const maximumProgress = useRef({ projectId: id, value: 0 });
  if (maximumProgress.current.projectId !== id) maximumProgress.current = { projectId: id, value: 0 };
  if (completed) maximumProgress.current.value = 100;
  else maximumProgress.current.value = Math.max(maximumProgress.current.value, rawProgress);
  const progress = maximumProgress.current.value;
  const terminalFailure = isTerminalFailure(requestStatus, bookStatus);
  const cancelled = requestStatus === 'CANCELLED';
  const retrying = requestStatus === 'RETRY_PENDING';
  const retryEligible = generationStatus.data?.retryable === true || generationStatus.data?.retryEligible === true;
  const retryReason = generationStatus.data?.retryReason;
  const chapterPlanningComplete = generationStatus.data?.chapterPlanningComplete === true;
  const planningStep = Math.min(
    generationStatus.data?.planningStep ?? (generationStatus.data?.completedPlanningSteps ?? 0) + 1,
    generationStatus.data?.totalPlanningSteps ?? 6,
  );
  const planningActivity = generationStatus.data?.planningActivity ?? friendlyActivity;
  const authorActivity = !chapterPlanningComplete && !retrying ? planningActivity : friendlyActivity;
  const currentChapter = generationStatus.data?.currentChapterTitle
    ?? generationStatus.data?.currentChapter
    ?? (chapterPlanningComplete && (generationStatus.data?.totalChapters ?? 0) > 0 && !completed
      ? `Chapter ${Math.min((generationStatus.data?.completedChapters ?? 0) + 1, generationStatus.data?.totalChapters ?? 1)}`
      : null);
  const quality = qualityLabel(generationStatus.data?.qualityStatus);
  const categoryHierarchy = useMemo(() => {
    const metadata = project?.metadata;
    const hierarchy = metadata && Array.isArray(metadata.categoryHierarchy) ? metadata.categoryHierarchy : [];
    return hierarchy.filter((item): item is { id: string; name: string; slug: string } => Boolean(item && typeof item === 'object' && 'name' in item));
  }, [project?.metadata]);

  useEffect(() => {
    if (completed || terminalFailure || cancelled) {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    }
  }, [cancelled, completed, queryClient, terminalFailure]);

  if (generationStatus.isLoading) return <Skeleton className="h-96" />;

  if (!project) {
    return <Card><CardContent className="py-10 text-center text-muted-foreground">Book project not found.</CardContent></Card>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Book Generation Progress</h1>
        <p className="text-muted-foreground">You can safely leave this page and return later.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" />{project.title}</CardTitle>
          <CardDescription>{authorActivity}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="rounded-lg border p-3">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Selected Category</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {categoryHierarchy.length ? categoryHierarchy.map((category, index) => (
                <div key={`${category.id}-${index}`} className="flex items-center gap-2">
                  <span className="rounded-md bg-muted px-2 py-1 text-sm font-medium">{category.name}</span>
                  {index < categoryHierarchy.length - 1 ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : null}
                </div>
              )) : <span className="text-sm text-muted-foreground">No category metadata available.</span>}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Status</div><Badge className="mt-2">{statusLabel(completed ? 'REVIEW_READY' : terminalFailure ? 'GENERATION_FAILED' : cancelled ? 'CANCELLED' : bookStatus)}</Badge></div>
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Current Activity</div><div className="mt-2 font-medium">{authorActivity}</div></div>
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Progress</div><div className="mt-2 font-medium">{progress}%</div></div>
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Started</div><div className="mt-2 flex items-center gap-2 font-medium"><Clock className="h-4 w-4 text-muted-foreground" />{generationStatus.data?.startedAt ? new Date(generationStatus.data.startedAt).toLocaleString() : 'Waiting to start'}</div></div>
          </div>

          <Progress value={progress} aria-label="Book generation progress" />

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {chapterPlanningComplete ? (
              <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Chapters</div><div className="mt-2 font-medium">{generationStatus.data?.completedChapters ?? 0}/{generationStatus.data?.totalChapters ?? 0}</div></div>
            ) : (
              <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Planning Progress</div><div className="mt-2 font-medium">Planning step {planningStep} of {generationStatus.data?.totalPlanningSteps ?? 6}</div><div className="mt-1 text-sm text-muted-foreground">{planningActivity}</div></div>
            )}
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Book Status</div><div className="mt-2 font-medium">{statusLabel(bookStatus)}</div></div>
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Last Updated</div><div className="mt-2 font-medium">{generationStatus.data?.lastActivityAt ? new Date(generationStatus.data.lastActivityAt).toLocaleString() : generationStatus.data?.updatedAt ? new Date(generationStatus.data.updatedAt).toLocaleString() : new Date(project.updatedAt).toLocaleString()}</div></div>
            <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Completed</div><div className="mt-2 font-medium">{generationStatus.data?.completedAt ? new Date(generationStatus.data.completedAt).toLocaleString() : terminalFailure || cancelled ? 'Not completed' : 'In progress'}</div></div>
          </div>

          {currentChapter ? <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Current Chapter</div><div className="mt-2 font-medium">{currentChapter}</div></div> : null}
          {quality ? <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Quality Status</div><div className="mt-2 font-medium">{quality}</div></div> : null}

          <div className={`rounded-lg border border-dashed p-8 text-center ${completed ? 'border-green-500/40 bg-green-500/10' : terminalFailure ? 'border-destructive/40 bg-destructive/10' : ''}`}>
            {completed ? (
              <div className="space-y-3">
                <BookOpenCheck className="mx-auto h-10 w-10 text-green-500" />
                <p className="font-medium">Your book is ready for review.</p>
                {quality ? <p className="text-sm text-muted-foreground">{quality}</p> : null}
                <p className="text-sm text-muted-foreground">Open the review workspace to continue.</p>
              </div>
            ) : terminalFailure ? (
              <div className="space-y-2">
                <p className="font-medium text-destructive">We could not complete this book generation.</p>
                <p className="text-sm text-muted-foreground">{retryEligible ? 'You can retry from the last completed step. Completed chapters will be preserved.' : retryReason ?? 'This generation cannot be retried safely.'}</p>
                {generationStatus.data?.developmentError?.errorSummary ? <div className="mx-auto max-w-xl rounded-md border p-3 text-left text-xs text-muted-foreground"><div>{generationStatus.data.developmentError.errorCode}</div><div>{generationStatus.data.developmentError.errorSummary}</div><div>{generationStatus.data.developmentError.failedStage}</div><div>Retries: {generationStatus.data.developmentError.retryCount ?? 0}</div></div> : null}
              </div>
            ) : cancelled ? (
              <div className="space-y-2">
                <p className="font-medium">This generation was cancelled.</p>
                <p className="text-sm text-muted-foreground">Your book remains available in My Books.</p>
              </div>
            ) : retrying ? (
              <div className="space-y-2">
                <p className="font-medium">Temporary connection issue. Your completed work is safe. We will retry automatically.</p>
                {generationStatus.data?.nextRetryAt ? <p className="text-sm text-muted-foreground">Next retry: {new Date(generationStatus.data.nextRetryAt).toLocaleString()}</p> : null}
                <p className="text-sm text-muted-foreground">You can safely leave this page and return later.</p>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="font-medium">{authorActivity}</p>
                <p className="text-sm text-muted-foreground">You can safely leave this page and return later.</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button asChild variant="outline"><Link to="/my-books">View My Books</Link></Button>
            {terminalFailure && retryEligible ? <Button onClick={() => setConfirmRetry(true)} disabled={retryMutation.isPending}><RotateCcw className="mr-2 h-4 w-4" />Retry Generation</Button> : null}
            {completed && project.status === 'REVIEW_READY' ? <Button asChild><Link to={`/books/${project.id}/review`}>Review Book</Link></Button> : null}
          </div>
        </CardContent>
      </Card>
      <Dialog open={confirmRetry} onOpenChange={setConfirmRetry}>
        <DialogContent>
          <DialogHeader><DialogTitle>Retry Generation</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Retry generation from the last completed step? Your completed chapters will be preserved.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRetry(false)} disabled={retryMutation.isPending}>Cancel</Button>
            <Button onClick={() => retryMutation.mutate()} disabled={retryMutation.isPending}>Retry Generation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
