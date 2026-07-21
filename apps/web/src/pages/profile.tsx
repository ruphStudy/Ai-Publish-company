import { UserCircle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/features/auth/auth-provider';

export function ProfilePage() {
  const auth = useAuth();
  const fullName = `${auth.user?.firstName ?? ''} ${auth.user?.lastName ?? ''}`.trim() || 'Not provided';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Profile</h1>
        <p className="text-muted-foreground">View your APC account details.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><UserCircle className="h-5 w-5 text-primary" />Account details</CardTitle>
          <CardDescription>Your role is managed by an administrator.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Full name</div><div className="mt-1 font-medium">{fullName}</div></div>
          <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Email</div><div className="mt-1 break-all font-medium">{auth.user?.email ?? 'Not available'}</div></div>
          <div className="rounded-lg border p-4"><div className="text-xs uppercase tracking-wide text-muted-foreground">Role</div><div className="mt-2 flex flex-wrap gap-2">{(auth.user?.roles ?? []).map((role) => <Badge key={role}>{role}</Badge>)}</div></div>
        </CardContent>
      </Card>
    </div>
  );
}
