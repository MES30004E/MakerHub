import { useEffect, useState, type FormEvent } from 'react';
import { api, dateLabel, errorText, patch, post, workshopUrl, type Session } from './api';
import { GoogleButton } from './google-sign-in';
import { Feedback, Modal } from './ui';

type Providers = { configured:boolean; available:boolean; email:boolean; signup:boolean; google:boolean; apple:boolean };
type Mode = 'sign-in' | 'sign-up' | 'verify' | 'recover' | 'reset' | 'finish';
const actions:Record<Mode,{ title:string; button:string }> = {
  finish:{ title:'Complete requester sign-in',button:'Finish signing in' },
  'sign-in':{ title:'Requester sign-in',button:'Sign in' },
  'sign-up':{ title:'Create your requester account',button:'Send verification code' },
  verify:{ title:'Verify your email',button:'Verify email' },
  recover:{ title:'Recover your password',button:'Send recovery code' },
  reset:{ title:'Set a new password',button:'Save new password' },
};

export function RequesterLogin({ invite, failed, resume, close, signed }: {
  invite?:string; failed:boolean; resume:boolean; close:() => void; signed:(session:Session) => void;
}) {
  const [providers,setProviders] = useState<Providers>();
  const [mode,setMode] = useState<Mode>(resume ? 'finish' : 'sign-in');
  const [email,setEmail] = useState('');
  const [error,setError] = useState(failed ? 'The sign-in link expired or could not be completed. Try again.' : '');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    api<Providers>('requester-auth',{ signal:request.signal }).then(setProviders)
      .catch(failure => { if (!request.signal.aborted) setError(errorText(failure)); });
    return () => request.abort();
  },[]);

  function change(next:Mode) {
    setError('');
    setMessage('');
    setMode(next);
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = fields.get('password');
    const code = fields.get('code');
    const common = { email,...(invite ? { invite } : {}) };
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'recover') {
        await post('requester-auth/recover',{ email });
        setMode('reset');
        setMessage('If this email can receive recovery codes, check your inbox.');
      } else if (mode === 'reset') {
        await post('requester-auth/reset',{ email,password,code });
        setMode('sign-in');
        setMessage('Password updated. Sign in with your new password.');
      } else if (mode === 'sign-up') {
        await post('requester-auth/sign-up',{ ...common,password });
        setMode('verify');
        setMessage('Check your email for a verification code.');
      } else {
        const input = mode === 'finish' ? {} : mode === 'verify' ? { ...common,code } : { ...common,password };
        const session = await post<Session & { workspace?:string }>('requester-auth/'+mode,input);
        const workspace = session.workspace ?? session.workspaces?.[0]?.id;
        history.replaceState(null,'',(workspace ? workshopUrl(workspace) : '/')+'#requests');
        signed(session);
      }
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function continueWith(provider:'google'|'apple') {
    setBusy(true);
    setError('');
    try {
      const result = await post<{ url:string }>('requester-auth/oauth',{ provider,...(invite ? { invite } : {}) });
      location.assign(result.url);
    } catch (failure) { setError(errorText(failure));setBusy(false); }
  }

  const active = providers?.available && providers.email;
  const password = mode === 'sign-in' || mode === 'sign-up' || mode === 'reset';
  const verification = mode === 'verify' || mode === 'reset';
  return <section className="login-form panel requester-login" aria-label="Requester account">
    <h2>{actions[mode].title}</h2>
    {invite && <p>Use the email address on your workshop invitation.</p>}
    <Feedback error={error}>{message}</Feedback>
    {!providers && !error && <p role="status">Checking sign-in options…</p>}
    {providers && !providers.available && <p>Requester sign-in is temporarily unavailable.</p>}
    {(active || mode === 'finish') && <form key={mode} onSubmit={submit}>
      {mode !== 'finish' && <label className="field">Email<input name="email" type="email" autoComplete="email" required maxLength={254} value={email}
        disabled={busy} onChange={event => setEmail(event.target.value)} /></label>}
      {verification && <label className="field">{mode === 'verify' ? 'Verification code' : 'Recovery code'}
        <input name="code" inputMode="numeric" autoComplete="one-time-code" required minLength={6} maxLength={10} disabled={busy} /></label>}
      {password && <label className="field">Password<input name="password" type="password" required
        autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} minLength={mode === 'sign-in' ? 1 : 14}
        maxLength={mode === 'sign-in' ? 256 : 72} disabled={busy} /></label>}
      <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : actions[mode].button}</button>
    </form>}
    <div className="requester-links">
      {mode === 'sign-in' ? <>
        {active && invite && providers?.signup && <button className="text-action" disabled={busy} onClick={() => change('sign-up')}>Create account</button>}
        {active && invite && <button className="text-action" disabled={busy} onClick={() => change('verify')}>Enter verification code</button>}
        {active && <button className="text-action" disabled={busy} onClick={() => change('recover')}>Forgot password</button>}
        {providers?.google && <GoogleButton disabled={busy} onClick={() => void continueWith('google')} />}
        {providers?.apple && <button className="button" disabled={busy} onClick={() => void continueWith('apple')}>Continue with Apple</button>}
      </> : <button className="text-action" disabled={busy} onClick={() => change('sign-in')}>Back to requester sign-in</button>}
      <button className="text-action" disabled={busy} onClick={close}>Local workshop sign-in</button>
    </div>
  </section>;
}

type Profile = { email:string;displayName:string };
export function RequesterProfile({ close }: { close:() => void }) {
  const [profile,setProfile] = useState<Profile>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  useEffect(() => {
    const request = new AbortController();
    api<Profile>('requester-auth/profile',{ signal:request.signal }).then(setProfile)
      .catch(failure => { if (!request.signal.aborted) setError(errorText(failure)); });
    return () => request.abort();
  },[]);
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = new FormData(event.currentTarget).get('displayName');
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setProfile(await patch<Profile>('requester-auth/profile',{ displayName }));
      setMessage('Profile saved.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <Modal title="Requester profile" onClose={close}>
    <div className="editor">
      <Feedback error={error}>{message}</Feedback>
      {!profile && !error && <p role="status">Loading profile…</p>}
      {profile && <form className="editor" onSubmit={save}>
        <dl><dt>Email</dt><dd>{profile.email}</dd></dl>
        <label className="field">Display name<input name="displayName" defaultValue={profile.displayName} maxLength={120} disabled={busy} /></label>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
      </form>}
    </div>
  </Modal>;
}

type Invitation = { id:string;email:string;expires:number;status:'pending'|'used'|'revoked'|'expired' };
export function RequesterInvitations({ workshopId }: { workshopId:string }) {
  const path = 'workspaces/'+workshopId+'/invites';
  const [list,setList] = useState<Invitation[]>();
  const [link,setLink] = useState<{ id:string; value:string }>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  useEffect(() => {
    const request = new AbortController();
    api<Invitation[]>(path,{ signal:request.signal }).then(setList)
      .catch(failure => { if (!request.signal.aborted) setError(errorText(failure)); });
    return () => request.abort();
  },[path]);
  async function make(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = new FormData(form).get('email');
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const invited = await post<{ id:string;link:string }>(path,{ email });
      setLink({ id:invited.id,value:invited.link });
      form.reset();
      setList(await api<Invitation[]>(path));
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function revoke(id:string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setList(await patch<Invitation[]>(path,{ id }));
      if (link?.id === id) setLink(undefined);
      setMessage('Invitation revoked.');
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <div className="requester-invites">
    <h3>Requester invitations</h3>
    <Feedback error={error}>{message}</Feedback>
    <form className="editor" onSubmit={make}>
      <label className="field">Invite email<input name="email" type="email" required maxLength={254} disabled={busy} /></label>
      <button className="button" disabled={busy}>Create invitation</button>
    </form>
    {link && <div className="editor">
      <label className="field">Invitation link<input readOnly value={link.value} onFocus={event => event.currentTarget.select()} /></label>
      <button className="button" onClick={() => void navigator.clipboard.writeText(link.value)
        .then(() => setMessage('Invitation link copied.')).catch(() => setError('Select and copy the invitation link.'))}>Copy invitation link</button>
    </div>}
    {!!list?.length && <ul className="workshop-members">{list.map(invite => <li key={invite.id}>
      <span><strong>{invite.email}</strong> · {invite.status} · {dateLabel(new Date(invite.expires).toISOString())}</span>
      {invite.status === 'pending' && <button className="button" disabled={busy} onClick={() => void revoke(invite.id)}>Revoke</button>}
    </li>)}</ul>}
  </div>;
}
