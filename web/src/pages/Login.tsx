import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { saveAuth, type Auth } from '../auth';
import { go } from '../router';
import { Icon } from '../ui';

export default function Login({ onAuth }: { onAuth: (a: Auth) => void }) {
  const [signup, setSignup] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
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
      <div className="field">
        <label htmlFor="pw">Password</label>
        <div className="pw">
          <input id="pw" name="password" type={show ? 'text' : 'password'} minLength={6} required autoComplete={signup ? 'new-password' : 'current-password'} aria-describedby="pwhint" />
          <button type="button" className="eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}>
            <Icon name={show ? 'eyeoff' : 'eye'} />
          </button>
        </div>
        <small id="pwhint">At least 6 characters</small>
      </div>
      {err && <p role="alert" className="err">{err}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Log in'}</button>
      <button type="button" className="link" onClick={() => { setSignup(!signup); setErr(''); setShow(false); }}>{signup ? 'I already have an account' : 'New here? Create an account'}</button>
    </form>
  );
}
