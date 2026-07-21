import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { createUser, fetchUsers, updateUser, type ManagedUser } from '@/features/users/user-api';

function UserForm({ user, onSubmit, onCancel }: { user?: ManagedUser | null; onSubmit: (payload: { fullName: string; email?: string; password?: string; roles: Array<'admin' | 'author'>; isActive: boolean }) => void; onCancel: () => void }) {
  const [fullName, setFullName] = useState(user ? `${user.firstName} ${user.lastName}` : '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'author'>(user?.roles.includes('admin') ? 'admin' : 'author');
  const [isActive, setIsActive] = useState(user?.isActive ?? true);
  return (
    <div className="space-y-4">
      <div className="space-y-2"><Label>Full name</Label><Input value={fullName} onChange={(event) => setFullName(event.target.value)} /></div>
      {!user && <div className="space-y-2"><Label>Email</Label><Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></div>}
      <div className="space-y-2"><Label>{user ? 'Reset password' : 'Password'}</Label><Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></div>
      <div className="space-y-2"><Label>Role</Label><Select value={role} onValueChange={(value) => setRole(value as 'admin' | 'author')}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="author">AUTHOR</SelectItem><SelectItem value="admin">ADMIN</SelectItem></SelectContent></Select></div>
      <label className="flex items-center justify-between text-sm"><span>Active</span><Switch checked={isActive} onCheckedChange={setIsActive} /></label>
      <DialogFooter><Button variant="outline" onClick={onCancel}>Cancel</Button><Button onClick={() => onSubmit({ fullName, email, password: password || undefined, roles: [role], isActive })} disabled={!fullName.trim() || (!user && (!email.trim() || password.length < 8))}><Save className="mr-2 h-4 w-4" />Save</Button></DialogFooter>
    </div>
  );
}

export function UsersPage() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ManagedUser | null | undefined>(undefined);
  const users = useQuery({ queryKey: ['users'], queryFn: fetchUsers });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['users'] });
  const createMutation = useMutation({ mutationFn: createUser, onSuccess: () => { invalidate(); setEditing(undefined); } });
  const updateMutation = useMutation({ mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof updateUser>[1] }) => updateUser(id, payload), onSuccess: () => { invalidate(); setEditing(undefined); } });
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><div><h1 className="text-3xl font-bold tracking-tight">User Management</h1><p className="text-muted-foreground">ADMIN-managed APC users and roles.</p></div><Button onClick={() => setEditing(null)}><Plus className="mr-2 h-4 w-4" />Create user</Button></div>
      <div className="grid gap-4">{(users.data ?? []).map((user) => <Card key={user.id}><CardHeader className="flex flex-row items-center justify-between"><div><CardTitle>{user.firstName} {user.lastName}</CardTitle><p className="text-sm text-muted-foreground">{user.email}</p></div><div className="flex items-center gap-2"><Badge>{user.roles.join(', ')}</Badge><Badge variant={user.isActive ? 'success' : 'outline'}>{user.isActive ? 'active' : 'inactive'}</Badge><Button variant="outline" onClick={() => setEditing(user)}>Edit</Button></div></CardHeader></Card>)}</div>
      <Dialog open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)}><DialogContent><DialogHeader><DialogTitle>{editing ? 'Edit user' : 'Create user'}</DialogTitle></DialogHeader><UserForm user={editing} onCancel={() => setEditing(undefined)} onSubmit={(payload) => editing ? updateMutation.mutate({ id: editing.id, payload }) : createMutation.mutate({ fullName: payload.fullName, email: payload.email ?? '', password: payload.password ?? '', roles: payload.roles, isActive: payload.isActive })} /></DialogContent></Dialog>
    </div>
  );
}
