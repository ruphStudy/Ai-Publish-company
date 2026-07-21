import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Search, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { bookSetupConfig } from '@/features/book-setup/book-setup-config';
import { categoryQueryKeys, fetchActiveCategoryLevelPage, type Category } from '@/features/categories/category-api';
import { createGenerationRequest } from '@/features/projects/project-api';
import { cn } from '@/lib/utils';

const pageSize = 24;

type WizardStep = 'category' | 'setup';

interface BookSetupValues {
  title: string;
  language: string;
  bookLength: string;
  targetAudience: string;
  writingStyle: string;
  additionalInstructions: string;
}

export function GenerateBookPage() {
  const navigate = useNavigate();
  const [wizardStep, setWizardStep] = useState<WizardStep>('category');
  const [path, setPath] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [setup, setSetup] = useState<BookSetupValues>({
    title: '',
    language: bookSetupConfig.languages[0]?.value ?? '',
    bookLength: '',
    targetAudience: '',
    writingStyle: '',
    additionalInstructions: '',
  });
  const parent = path[path.length - 1] ?? null;
  const parentId = parent?.id ?? null;
  const limit = page * pageSize;
  const categories = useQuery({
    queryKey: categoryQueryKeys.children({ parentId: parentId ?? 'root', page: 1, limit, market: 'US', language: 'en' }),
    queryFn: () => fetchActiveCategoryLevelPage({ parentId, page: 1, limit, market: 'US', language: 'en' }),
    enabled: wizardStep === 'category',
  });
  const items = categories.data?.data ?? [];
  const visibleCategories = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return items;
    return items.filter((category) => `${category.name} ${category.description ?? ''}`.toLowerCase().includes(query));
  }, [items, search]);
  const leafSelected = path.length > 0 && !categories.isLoading && !categories.isError && items.length === 0;
  const levelTitle = leafSelected ? 'Final category selected' : path.length === 0 ? 'Choose a category' : path.length === 1 ? 'Choose a subcategory' : 'Choose the next category';
  const setupValid = Boolean(setup.language && setup.bookLength && setup.targetAudience && setup.writingStyle);
  const generationMutation = useMutation({
    mutationFn: createGenerationRequest,
    onSuccess: (response) => navigate(`/generation-status/${response.project.id}`, { replace: true }),
  });

  const selectCategory = (category: Category) => {
    setPath((value) => [...value, category]);
    setSearch('');
    setPage(1);
  };

  const selectBreadcrumb = (index: number) => {
    setPath((value) => value.slice(0, index + 1));
    setSearch('');
    setPage(1);
  };

  const goBack = () => {
    setPath((value) => value.slice(0, -1));
    setSearch('');
    setPage(1);
  };

  const updateSetup = <Key extends keyof BookSetupValues>(key: Key, value: BookSetupValues[Key]) => {
    setSetup((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Generate a New Book</h1>
        <p className="text-muted-foreground">Choose a profitable category to begin creating your AI-generated book.</p>
      </div>

      {wizardStep === 'category' ? <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" />Category selection</CardTitle>
          <CardDescription>Browse active database categories one level at a time.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="rounded-lg border p-3">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Selected hierarchy</div>
            {!path.length ? <div className="mt-2 text-sm text-muted-foreground">No category selected</div> : (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {path.map((category, index) => (
                  <div key={category.id} className="flex items-center gap-2">
                    <button type="button" className="rounded-md px-2 py-1 text-sm font-medium hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring" onClick={() => selectBreadcrumb(index)}>{category.name}</button>
                    {index < path.length - 1 ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">{levelTitle}</h2>
              <p className="text-sm text-muted-foreground">{leafSelected ? `${parent?.name ?? 'This category'} has no further active children.` : parent ? `Parent: ${parent.name}` : 'Start with a broad market category.'}</p>
            </div>
            {!leafSelected ? <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9" placeholder="Search visible categories" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div> : null}
          </div>

          {categories.isLoading ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-40" />)}</div> : null}
          {categories.isError ? <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-6 text-center text-sm text-destructive">Unable to load categories.</div> : null}
          {!categories.isLoading && !categories.isError && !path.length && !items.length ? <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">No categories are currently available.</div> : null}
          {!categories.isLoading && !categories.isError && path.length > 0 && !items.length ? <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">No further categories available.</div> : null}
          {!categories.isLoading && !categories.isError && Boolean(items.length) && !visibleCategories.length ? <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">No categories match your search.</div> : null}

          {!leafSelected ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleCategories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => selectCategory(category)}
                className={cn('rounded-xl border bg-card p-5 text-left shadow-sm transition hover:border-primary hover:bg-primary/5 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2')}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold leading-tight">{category.name}</h3>
                    <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{category.description || 'No description available.'}</p>
                  </div>
                  <span className="rounded-full border p-1 text-muted-foreground"><ArrowRight className="h-4 w-4" /></span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Badge variant="info">Trend {score(category.trendScore)}</Badge>
                  <Badge variant="success">Opportunity {score(category.opportunityScore)}</Badge>
                </div>
              </button>
            ))}
          </div> : (
            <div className="rounded-xl border border-primary bg-primary/10 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold leading-tight">{parent?.name}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{parent?.description || 'Final selected category.'}</p>
                </div>
                <span className="rounded-full bg-primary p-1 text-primary-foreground"><Check className="h-4 w-4" /></span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Badge variant="info">Trend {score(parent?.trendScore)}</Badge>
                <Badge variant="success">Opportunity {score(parent?.opportunityScore)}</Badge>
              </div>
            </div>
          )}

          {!leafSelected && categories.data?.meta.hasNextPage ? <div className="flex justify-center"><Button variant="outline" onClick={() => setPage((value) => value + 1)}>Load More</Button></div> : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Button variant="outline" disabled={!path.length} onClick={goBack}><ArrowLeft className="mr-2 h-4 w-4" />Back</Button>
            <Button disabled={!leafSelected} onClick={() => setWizardStep('setup')}>Continue<ArrowRight className="ml-2 h-4 w-4" /></Button>
          </div>
        </CardContent>
      </Card> : null}

      {wizardStep === 'setup' ? <Card>
        <CardHeader>
          <CardTitle>Book Setup</CardTitle>
          <CardDescription>Confirm the category and provide the minimum setup details for the next workflow step.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <CategoryBreadcrumb path={path} />

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="book-title">Book Title</Label>
              <Input id="book-title" value={setup.title} onChange={(event) => updateSetup('title', event.target.value)} placeholder="Optional working title" />
            </div>

            <div className="space-y-2">
              <Label>Language</Label>
              <Select value={setup.language} onValueChange={(value) => updateSetup('language', value)}>
                <SelectTrigger><SelectValue placeholder="Select language" /></SelectTrigger>
                <SelectContent>{bookSetupConfig.languages.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Book Length</Label>
              <Select value={setup.bookLength} onValueChange={(value) => updateSetup('bookLength', value)}>
                <SelectTrigger><SelectValue placeholder="Select book length" /></SelectTrigger>
                <SelectContent>{bookSetupConfig.bookLengths.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Target Audience</Label>
              <Select value={setup.targetAudience} onValueChange={(value) => updateSetup('targetAudience', value)}>
                <SelectTrigger><SelectValue placeholder="Select target audience" /></SelectTrigger>
                <SelectContent>{bookSetupConfig.targetAudiences.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Writing Style</Label>
              <Select value={setup.writingStyle} onValueChange={(value) => updateSetup('writingStyle', value)}>
                <SelectTrigger><SelectValue placeholder="Select writing style" /></SelectTrigger>
                <SelectContent>{bookSetupConfig.writingStyles.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="additional-instructions">Additional Instructions</Label>
              <Textarea id="additional-instructions" value={setup.additionalInstructions} onChange={(event) => updateSetup('additionalInstructions', event.target.value)} placeholder="Optional guidance for the next workflow step" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Button variant="outline" onClick={() => setWizardStep('category')}><ArrowLeft className="mr-2 h-4 w-4" />Back</Button>
            <Button
              disabled={!setupValid || generationMutation.isPending}
              onClick={() => generationMutation.mutate({
                categoryHierarchy: path.map((category) => ({ id: category.id, name: category.name, slug: category.slug, level: category.level ?? null })),
                bookSetup: {
                  title: setup.title || undefined,
                  language: setup.language,
                  bookLength: setup.bookLength,
                  targetAudience: setup.targetAudience,
                  writingStyle: setup.writingStyle,
                  additionalInstructions: setup.additionalInstructions || undefined,
                },
                orchestrationMetadata: {
                  workflowVersion: 'book-generation-v1',
                  generationStrategy: 'AUTHOR_GUIDED_SETUP',
                  currentStage: 'PREPARED',
                  progress: 0,
                  retryCount: 0,
                },
              })}
            >Generate Book<ArrowRight className="ml-2 h-4 w-4" /></Button>
          </div>
          {generationMutation.isError ? <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">Unable to create the book project. Please review the setup and try again.</div> : null}
        </CardContent>
      </Card> : null}
    </div>
  );
}

function score(value?: number) {
  return typeof value === 'number' ? Math.round(value) : 0;
}

function CategoryBreadcrumb({ path }: { path: Category[] }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Selected category</div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {path.map((category, index) => (
          <div key={category.id} className="flex items-center gap-2">
            <span className="rounded-md bg-muted px-2 py-1 text-sm font-medium">{category.name}</span>
            {index < path.length - 1 ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
