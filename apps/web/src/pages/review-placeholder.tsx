import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenCheck, ChevronLeft, ChevronRight, List } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  fetchBookReviewItem,
  fetchBookReviewSummary,
  projectQueryKeys,
} from '@/features/projects/project-api';
import type { BookReviewItem, ReviewNavigationItem, StructuredContentBlock } from '@/features/projects/project-api';
import { StructuredContentBlockView } from '@/features/projects/components/structured-content-block';

function qualityLabel(status?: string | null) {
  if (status === 'PASS') return 'Quality checks passed';
  if (status === 'PASS_WITH_WARNINGS') return 'Ready for review with suggestions';
  return null;
}

function firstMeaningful(items: ReviewNavigationItem[]) {
  return items.find((item) => ['preface', 'introduction'].includes(item.key.toLowerCase())) ?? items.find((item) => item.type === 'chapter') ?? items[0];
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function list(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : [];
}

function StructuredContent({ item }: { item: BookReviewItem }) {
  const content = item.content ?? {};
  if (item.type !== 'chapter') {
    return (
      <article className="prose prose-slate max-w-none dark:prose-invert">
        <h1>{item.title}</h1>
        {text(content.content).split('\n').filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </article>
    );
  }
  const sections = Array.isArray(content.sections) ? content.sections.filter((section): section is Record<string, unknown> => Boolean(section) && typeof section === 'object' && !Array.isArray(section)) : [];
  const blocks = Array.isArray(content.contentBlocks)
    ? content.contentBlocks.filter((block): block is StructuredContentBlock => Boolean(block) && typeof block === 'object' && !Array.isArray(block) && typeof (block as unknown as { type?: unknown }).type === 'string').sort((a, b) => a.order - b.order)
    : [];
  return (
    <article className="prose prose-slate max-w-none dark:prose-invert">
      {item.partTitle ? <p className="text-sm font-medium text-muted-foreground">{item.partTitle}</p> : null}
      <h1>{text(content.title) || item.title}</h1>
      {blocks.length ? blocks.map((block) => <StructuredContentBlockView key={block.id} block={block} />) : <>
      {text(content.introduction) ? <p>{text(content.introduction)}</p> : null}
      {text(content.body) ? text(content.body).split('\n').filter(Boolean).map((paragraph, index) => <p key={`body-${index}`}>{paragraph}</p>) : null}
      {sections.map((section, index) => (
        <section key={index}>
          <h2>{text(section.title) || `Section ${index + 1}`}</h2>
          {text(section.content).split('\n').filter(Boolean).map((paragraph, paragraphIndex) => <p key={paragraphIndex}>{paragraph}</p>)}
        </section>
      ))}
      {list(content.examples).length ? <section><h2>Examples</h2><ul>{list(content.examples).map((itemText, index) => <li key={index}>{itemText}</li>)}</ul></section> : null}
      {list(content.caseStudies).length ? <section><h2>Case Studies</h2><ul>{list(content.caseStudies).map((itemText, index) => <li key={index}>{itemText}</li>)}</ul></section> : null}
      {list(content.actionSteps).length ? <section><h2>Action Steps</h2><ul>{list(content.actionSteps).map((itemText, index) => <li key={index}>{itemText}</li>)}</ul></section> : null}
      {text(content.chapterSummary) ? <section><h2>Chapter Summary</h2><p>{text(content.chapterSummary)}</p></section> : null}
      {text(content.transitionToNextChapter) ? <section><h2>Next</h2><p>{text(content.transitionToNextChapter)}</p></section> : null}
      </>}
    </article>
  );
}

export function ReviewPlaceholderPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReviewNavigationItem | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const summary = useQuery({ queryKey: projectQueryKeys.reviewSummary(id), queryFn: () => fetchBookReviewSummary(id), enabled: Boolean(id) });
  const navigation = summary.data?.navigation ?? [];
  const active = selected ?? firstMeaningful(navigation);
  const activeIndex = useMemo(() => navigation.findIndex((item) => item.type === active?.type && item.key === active?.key), [active?.key, active?.type, navigation]);
  const previous = activeIndex > 0 ? navigation[activeIndex - 1] : null;
  const next = activeIndex >= 0 && activeIndex < navigation.length - 1 ? navigation[activeIndex + 1] : null;
  const item = useQuery({
    queryKey: projectQueryKeys.reviewItem(id, active?.type, active?.key),
    queryFn: () => fetchBookReviewItem(id, active!.type, active!.key),
    enabled: Boolean(id && active),
  });

  useEffect(() => {
    if (!selected && navigation.length) setSelected(firstMeaningful(navigation));
  }, [navigation, selected]);

  useEffect(() => {
    if (next) void queryClient.prefetchQuery({ queryKey: projectQueryKeys.reviewItem(id, next.type, next.key), queryFn: () => fetchBookReviewItem(id, next.type, next.key) });
  }, [id, next, queryClient]);

  if (summary.isLoading) return <Skeleton className="h-96" />;

  if (!summary.data) {
    return <Card><CardContent className="space-y-4 py-10 text-center text-muted-foreground"><p>Review-ready manuscript not found.</p><Button asChild variant="outline"><Link to="/my-books">Back to My Books</Link></Button></CardContent></Card>;
  }

  const quality = qualityLabel(summary.data.qualityStatus);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-3xl"><BookOpenCheck className="h-7 w-7 text-primary" />{summary.data.refinedTitle}</CardTitle>
              {summary.data.subtitle ? <CardDescription>{summary.data.subtitle}</CardDescription> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge>Ready for Review</Badge>
              <Badge variant="outline">Version {summary.data.manuscriptVersion}</Badge>
              {quality ? <Badge variant="outline">{quality}</Badge> : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span>{summary.data.totalChapters} chapters</span>
            <span>{summary.data.actualTotalWords.toLocaleString()} words</span>
            {summary.data.reviewReadyAt ? <span>Ready {new Date(summary.data.reviewReadyAt).toLocaleDateString()}</span> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><Link to="/my-books">Back to My Books</Link></Button>
            <Button variant="outline" onClick={() => setTocOpen((value) => !value)}><List className="mr-2 h-4 w-4" />Table of Contents</Button>
          </div>
        </CardHeader>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <aside className={`${tocOpen ? 'block' : 'hidden'} lg:block`}>
          <Card>
            <CardHeader><CardTitle className="text-lg">Contents</CardTitle></CardHeader>
            <CardContent className="space-y-1">
              {navigation.map((entry) => {
                const current = active?.type === entry.type && active.key === entry.key;
                return (
                  <button key={`${entry.type}-${entry.key}`} className={`w-full rounded-md px-3 py-2 text-left text-sm transition hover:bg-muted ${current ? 'bg-muted font-medium' : ''}`} onClick={() => { setSelected(entry); setTocOpen(false); }}>
                    <span className="block text-xs uppercase text-muted-foreground">{entry.type === 'front' ? 'Front Matter' : entry.type === 'back' ? 'Back Matter' : `Chapter ${entry.order}`}</span>
                    {entry.title}
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </aside>

        <Card>
          <CardContent className="p-6 md:p-10">
            {item.isLoading ? <Skeleton className="h-96" /> : item.data ? <StructuredContent item={item.data} /> : <div className="py-12 text-center text-muted-foreground">Content is unavailable.</div>}
            <div className="mt-10 flex flex-wrap justify-between gap-2 border-t pt-6">
              <Button variant="outline" disabled={!previous} onClick={() => previous && setSelected(previous)}><ChevronLeft className="mr-2 h-4 w-4" />Previous</Button>
              <Button variant="outline" disabled={!next} onClick={() => next && setSelected(next)}>Next<ChevronRight className="ml-2 h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
