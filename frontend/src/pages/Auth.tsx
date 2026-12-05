import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '../components/brand/Logo';
import { HeroArt } from '../components/brand/HeroArt';
import { Button, FormError, TextField } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { firstName } from '../lib/format';

// Demo accounts seeded by the backend on startup (backend/app/main.py → _ensure_demo_auth_accounts)
const DEMO = [
  { label: 'Operator demo', email: 'jerome.antony@chargesync.in', password: 'Admin@123' },
  { label: 'Driver demo', email: 'ananya.rao@evdriver.in', password: 'User@123' },
];

function useNextPath() {
  const [params] = useSearchParams();
  const next = params.get('next');
  return next && next.startsWith('/app') ? next : '/app';
}

function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth__form-side">
        <Logo />
        <div className="auth__form-wrap">{children}</div>
      </div>
      <div className="auth__art" aria-hidden>
        <HeroArt display="On" caption="ready to charge" />
      </div>
    </div>
  );
}

export function Login() {
  const { user, login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const next = useNextPath();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  const doLogin = async (e: string, p: string) => {
    setBusy(true);
    setError(null);
    try {
      const u = await login(e, p);
      toast.success(`Welcome back, ${firstName(u)}.`);
      navigate(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    doLogin(email, password);
  };

  return (
    <AuthLayout>
      <h1>Sign in</h1>
      <p>Book chargers, track your sessions and see your payments.</p>
      <form className="stack" onSubmit={submit}>
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={4}
          required
        />
        <FormError message={error} />
        <Button type="submit" size="lg" loading={busy}>
          Sign in
        </Button>
      </form>
      <p className="auth__switch">
        New to ChargeSync? <Link to={`/register${next !== '/app' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
      </p>
      <div className="demo-accounts">
        <p>Trying the demo? Sign in with a seeded account:</p>
        <div className="demo-accounts__row">
          {DEMO.map((d) => (
            <Button key={d.email} variant="secondary" size="sm" disabled={busy} onClick={() => doLogin(d.email, d.password)}>
              {d.label}
            </Button>
          ))}
        </div>
      </div>
    </AuthLayout>
  );
}

export function Register() {
  const { user, register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const next = useNextPath();
  const [form, setForm] = useState({ fname: '', lname: '', email: '', phone_no: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const phoneError = form.phone_no && !/^\+?[0-9\-\s]{7,20}$/.test(form.phone_no.trim()) ? 'Use 7–20 digits; +, - and spaces are allowed.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (phoneError) return;
    setBusy(true);
    setError(null);
    try {
      const u = await register(form);
      toast.success(`Account created. Welcome, ${firstName(u)}.`);
      navigate(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <h1>Create your account</h1>
      <p>Takes a minute. You can add your vehicle straight after.</p>
      <form className="form-grid" onSubmit={submit}>
        <TextField label="First name" autoComplete="given-name" value={form.fname} onChange={set('fname')} maxLength={60} required />
        <TextField label="Last name" autoComplete="family-name" value={form.lname} onChange={set('lname')} maxLength={60} required />
        <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} required className="span-2" />
        <TextField
          label="Phone"
          type="tel"
          autoComplete="tel"
          value={form.phone_no}
          onChange={set('phone_no')}
          placeholder="+91-9876543210"
          error={phoneError}
          required
          className="span-2"
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={set('password')}
          minLength={6}
          hint="At least 6 characters."
          required
          className="span-2"
        />
        <div className="span-2">
          <FormError message={error} />
        </div>
        <Button type="submit" size="lg" loading={busy} className="span-2">
          Create account
        </Button>
      </form>
      <p className="auth__switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
