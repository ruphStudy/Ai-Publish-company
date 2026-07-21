import { BarChart3 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function AuthorAnalyticsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Analytics</h1>
        <p className="text-muted-foreground">Your book performance and publishing insights.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5 text-primary" />Author analytics</CardTitle>
          <CardDescription>Only your books and publishing activity will be shown here.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
            Author-specific analytics will appear after your books have sales, publishing or engagement data.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
