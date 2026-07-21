import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { registrationStatus } from '@/features/auth/auth-api';
import { useAuth } from '@/features/auth/auth-provider';

export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const status = useQuery({ queryKey: ['auth', 'registration-status'], queryFn: registrationStatus, retry: false });
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (auth.isAuthenticated) return <Navigate to="/dashboard" replace />;

  const submit = async () => {
    setError(null);
    if (!fullName.trim() || !email.trim() || !password || !confirmPassword) return setError('Please complete all required fields.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Please enter a valid email address.');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!acceptTerms) return setError('Please accept the terms to continue.');
    try {
      await auth.register({ fullName: fullName.trim(), email: email.trim().toLowerCase(), password, confirmPassword, acceptTerms });
      navigate('/dashboard', { replace: true });
    } catch {
      setError('Registration failed. If this email is already registered, please sign in.');
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-900">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Create your APC account</CardTitle>
          <CardDescription>Register as an author to start creating publishing projects.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status.data?.enabled === false ? <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">Registration is currently unavailable.</div> : null}
          <div className="space-y-2"><Label>Full name</Label><Input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" /></div>
          <div className="space-y-2"><Label>Email</Label><Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></div>
          <div className="space-y-2"><Label>Password</Label><Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></div>
          <div className="space-y-2"><Label>Confirm password</Label><Input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" /></div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={acceptTerms} onChange={(event) => setAcceptTerms(event.target.checked)} />I accept the terms.</label>
          {error && <p className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</p>}
          <Button className="w-full" disabled={status.data?.enabled === false} onClick={submit}><UserPlus className="mr-2 h-4 w-4" />Register</Button>
          <p className="text-center text-sm text-muted-foreground">Already have an account? <Link className="font-medium text-primary" to="/auth/login">Sign in</Link></p>
        </CardContent>
      </Card>
    </main>
  );
}
