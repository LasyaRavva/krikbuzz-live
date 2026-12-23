import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { saveAuth, type Auth } from '../auth';
import { go } from '../router';

export default function Login({ onAuth }: { onAuth: (a: Auth) => void }) {
  const [signup, setSignup] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(''); setBusy(true);
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const a = await api<Auth>(`/api/auth/${signup ? 'signup' : 'login'}`, null, f);
      saveAuth(a); onAuth(a); go('live');
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="card narrow">
      <h1>{signup ? 'Create account' : 'Welcome back'}</h1>
      {signup && <label>Name<input name="name" required autoComplete="name" /></label>}
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      <label>Password<input name="password" type="password" minLength={6} required autoComplete={signup ? 'new-password' : 'current-password'} /><small>At least 6 characters</small></label>
      {err && <p role="alert" className="err">{err}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Log in'}</button>
      <button type="button" className="link" onClick={() => { setSignup(!signup); setErr(''); }}>{signup ? 'I already have an account' : 'New here? Create an account'}</button>
    </form>
  );
}
