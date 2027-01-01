import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { browserSupportsWebAuthn, startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Copy, Download, KeyRound } from 'lucide-react';
import { api, ApiError, counted, dateLabel, errorText, post, type Session } from './api';
import { openGoogle, type GoogleResult } from './google-sign-in';
import { Feedback, Modal } from './ui';

type Passkey = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

type Security = { passkeysAvailable: boolean; passkeys: Passkey[]; recoveryCodes: number; google?: { available: boolean; email: string | null; active: boolean }; emailRecovery?: { available:boolean;email:string | null } };

export const canUsePasskeys = browserSupportsWebAuthn;

function passkeyProblem(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'InvalidStateError') return 'This device already has a passkey for MakerHub.';
  if (name === 'NotAllowedError' || name === 'AbortError') return 'The passkey was cancelled or timed out. Try again when you are ready.';
  return 'This device could not use a passkey here. Try again or use your password.';
}

async function fromDevice<T>(ask: () => Promise<T>) {
  try { return await ask(); }
  catch (error) { throw new Error(passkeyProblem(error),{ cause:error }); }
}

/** Asks the device for a saved passkey and sends its answer to the server. */
export async function usePasskey<T>(path: string,extra: object = {}) {
  const optionsJSON = await post<PublicKeyCredentialRequestOptionsJSON>(path + '-options');
  return post<T>(path,{ response:await fromDevice(() => startAuthentication({ optionsJSON })),...extra });
}

async function makePasskey() {
  const optionsJSON = await post<PublicKeyCredentialCreationOptionsJSON>('security/passkey-options');
  return post<Security>('security/passkey',{ response:await fromDevice(() => startRegistration({ optionsJSON })),name:deviceName() });
}

function deviceName() {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return 'iPhone';
  // An iPad describes itself as a Mac, but a Mac has no touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'iPad';
  return ([[/Android/,'Android'],[/Macintosh/,'Mac'],[/Windows/,'Windows'],[/CrOS/,'Chromebook'],[/Linux/,'Linux']] as const).find(([pattern]) => pattern.test(agent))?.[1] ?? 'this device';
}

function NewPassword() {
  const [shown,setShown] = useState(false);
  return <>
    <label className="field">New password<input name="password" type={shown ? 'text' : 'password'} autoComplete="new-password" required maxLength={256} aria-describedby="password-hint" /></label>
    <p className="muted-text" id="password-hint">Use at least 14 characters. Your password manager can suggest one.</p>
    <label className="check-field"><input type="checkbox" checked={shown} onChange={event => setShown(event.target.checked)} />Show what I type</label>
  </>;
}

export function ForgotPassword({ username, remember, emailRecovery, signed, close }: { username: string; remember: boolean; emailRecovery?:boolean; signed: (session: Session) => void; close: () => void }) {
  const [byEmail,setByEmail] = useState(Boolean(emailRecovery));
  const [sent,setSent] = useState(false);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();setBusy(true);setError('');
    const form = new FormData(event.currentTarget);
    try {
      if (byEmail) {
        await post('session/recovery-email',{ email:form.get('email') });
        setSent(true);
      } else signed(await post<Session>('session/recovery',{ username:form.get('username'),code:form.get('code'),password:form.get('password'),remember }));
    }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  if (byEmail) return <section className="login-form panel" aria-label="Recover your account"><h2>Recover your account</h2>
    {sent ? <Feedback>If this address is linked to MakerHub, you’ll receive your username and a password reset link. If no email arrives, check the address or use a recovery code.</Feedback>
      : <><p>Enter the recovery email you saved in Settings.</p><form onSubmit={submit}>
        <Feedback error={error} />
        <label className="field">Recovery email<input type="email" name="email" autoComplete="email" required maxLength={254} /></label>
        <button className="button primary" disabled={busy}>Send recovery email</button>
      </form></>}
    <button className="text-action" disabled={busy} onClick={() => { setError('');setByEmail(false); }}>Use a recovery code</button>
    <button className="text-action" onClick={close}>Back to sign in</button>
  </section>;
  return <section className="login-form panel" aria-label="Forgot your password"><h2>Set a new password</h2>
    <p>Use one of the recovery codes you saved from Settings. This signs out your other devices.</p>
    <form onSubmit={submit}><Feedback error={error} />
      <label className="field">Username<input name="username" required autoComplete="username" defaultValue={username} /></label>
      <label className="field">Recovery code<input name="code" required maxLength={80} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" /></label>
      <NewPassword />
      <button className="button primary" disabled={busy}>{busy ? 'Setting password…' : 'Set new password'}</button>
    </form>
    {emailRecovery && <button className="text-action" disabled={busy} onClick={() => { setSent(false);setError('');setByEmail(true); }}>Use recovery email</button>}
    <button className="text-action" onClick={close}>Back to sign in</button>
    <p className="login-help">No codes left? Whoever runs this MakerHub can set a new password from the terminal.</p>
  </section>;
}

export function ResetEmailPassword({ token, close }: { token:string;close:() => void }) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [username,setUsername] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();setBusy(true);setError('');
    try {
      const data = new FormData(event.currentTarget);
      const account = await post<{ username:string }>('session/reset-email',{ token,password:data.get('password') });
      history.replaceState(null,'','/');
      setUsername(account.username);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <section className="login-form panel" aria-label="Reset your password"><h1>Reset your password</h1>
    {username ? <Feedback>Password set. Sign in as <strong>{username}</strong> with your new password.</Feedback> : <form onSubmit={submit}>
      <p>This signs out your other devices.</p><Feedback error={error} />
      <NewPassword />
      <button className="button primary" disabled={busy}>Set new password</button>
    </form>}
    <button className="text-action" onClick={close}>Back to sign in</button>
  </section>;
}

function ConfirmIdentity({ username, passkeys, confirmed, close }: { username: string; passkeys: boolean; confirmed: () => void; close: () => void }) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function confirm(attempt: () => Promise<unknown>) {
    setBusy(true);setError('');
    try { await attempt();confirmed(); }
    catch (failure) { setError(errorText(failure));setBusy(false); }
  }
  return <Modal title="Confirm it is you" onClose={close}><form className="editor" onSubmit={event => {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    void confirm(() => post('security/confirm',{ password }));
  }}>
    <p>It has been a while since you signed in on this device.</p>
    <Feedback error={error} />
    <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
    <label className="field">Password<input name="password" type="password" autoComplete="current-password" required autoFocus maxLength={256} /></label>
    <div className="inline-actions">
      <button className="button primary" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
      {passkeys && <button type="button" className="button" disabled={busy} onClick={() => void confirm(() => usePasskey('security/confirm'))}><KeyRound size={16} />Use a passkey</button>}
    </div>
  </form></Modal>;
}

type Part = 'passkeys' | 'password' | 'codes' | 'google' | 'email';
type Result = { part: Part; error?: string; message?: string };

export function SignInSettings({ username, googleResult }: { username: string; googleResult?: GoogleResult }) {
  const [security,setSecurity] = useState<Security>();
  const [result,setResult] = useState<Result | undefined>(() => googleResult && { part:'google',error:googleResult.error,
    message:googleResult.error ? undefined : 'Google is connected. You can use it next time you sign in.' });
  const [busy,setBusy] = useState(false);
  const [waiting,setWaiting] = useState<() => void>();
  const [asking,setAsking] = useState<string>();
  const [codes,setCodes] = useState<string[]>();
  const [emailStep,setEmailStep] = useState<'address' | 'code'>();
  useEffect(() => {
    const request = new AbortController();
    api<Security>('security',{ signal:request.signal }).then(setSecurity)
      .catch(error => { if (!request.signal.aborted) setResult({ part:'passkeys',error:errorText(error) }); });
    return () => request.abort();
  },[]);

  /** Runs a change, first asking who is there when the server wants to know, then carrying on from where it stopped. */
  async function change(part: Part,task: () => Promise<Security | void>,message?: string) {
    setBusy(true);setResult(undefined);
    try {
      const updated = await task();
      if (updated) setSecurity(updated);
      setAsking(undefined);
      if (message) setResult({ part,message });
    } catch (error) {
      if (error instanceof ApiError && error.confirm) setWaiting(() => () => void change(part,task,message));
      else setResult({ part,error:errorText(error) });
    } finally { setBusy(false); }
  }
  const feedback = (part: Part) => result?.part === part ? <Feedback error={result.error}>{result.message}</Feedback> : null;
  const makeCodes = () => change('codes',async () => {
    const made = await post<Security & { codes: string[] }>('security/recovery-codes');
    setCodes(made.codes);
    return made;
  });
  if (!security) return <section className="panel inset">{feedback('passkeys') ?? <p role="status">Loading your sign-in settings…</p>}</section>;

  return <>
    {security.emailRecovery && <Part id="recovery-email-heading" title="Recovery email" about="Get your username and a password reset link if you forget how to sign in.">
      {feedback('email')}
      {security.emailRecovery.email && <p>Verified address <strong>{security.emailRecovery.email}</strong></p>}
      {!security.emailRecovery.available && <p className="muted-text">Email delivery is currently unavailable.</p>}
      {emailStep ? <form className="password-form" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (emailStep === 'address') void change('email',async () => {
          await post('security/recovery-email',{ email:data.get('email') });
          setEmailStep('code');
        },'Check your inbox for the verification code.');
        else void change('email',async () => {
          const updated = await post<Security>('security/verify-recovery-email',{ code:data.get('code') });
          setEmailStep(undefined);
          return updated;
        },'Recovery email verified.');
      }}>
        {emailStep === 'address' ? <label key="address" className="field">Email address<input type="email" name="email" autoComplete="email" required maxLength={254} /></label>
          : <label key="code" className="field">Verification code<input name="code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{8}" maxLength={8} /></label>}
        <div className="inline-actions">
          <button className="button primary" disabled={busy}>{emailStep === 'address' ? 'Send verification code' : 'Verify email'}</button>
          <button type="button" className="button" disabled={busy} onClick={() => { setEmailStep(undefined);setResult(undefined); }}>Cancel</button>
        </div>
      </form> : asking === 'email' ? <div className="confirm-row">
        <p>Remove this recovery email?</p>
        <button className="button" autoFocus onClick={() => setAsking(undefined)}>Keep email</button>
        <button className="button primary" disabled={busy} onClick={() => void change('email',() => api<Security>('security/recovery-email',{ method:'DELETE' }),'Recovery email removed.')}>Remove email</button>
      </div> : <div className="inline-actions">
        {security.emailRecovery.available && <button className="button" disabled={busy} onClick={() => { setResult(undefined);setEmailStep('address'); }}>{security.emailRecovery.email ? 'Change recovery email' : 'Add recovery email'}</button>}
        {security.emailRecovery.email && <button className="button" disabled={busy} onClick={() => setAsking('email')}>Remove</button>}
      </div>}
    </Part>}
    {security.google && <Part id="google-heading" title="Google" about="Use your Google account to sign in to MakerHub.">
      {feedback('google')}
      {security.google.email && <p className="google-email">Connected as <strong>{security.google.email}</strong></p>}
      {security.google.email && !security.google.active && <p className="muted-text">This connection is inactive. Disconnect it before connecting again.</p>}
      {security.google.email ? asking === 'google' ? <div className="confirm-row">
        <p>Disconnect this Google account from MakerHub?</p>
        <button className="button" autoFocus disabled={busy} onClick={() => setAsking(undefined)}>Keep connection</button>
        <button className="button primary" disabled={busy} onClick={() => void change('google',() => api<Security>('security/google',{ method:'DELETE' }),'Google disconnected.')}>Disconnect</button>
      </div> : <button className="button" disabled={busy} onClick={() => setAsking('google')}>Disconnect Google</button>
        : <button className="button" disabled={busy} onClick={() => void change('google',() => openGoogle('security/google'))}>Connect Google</button>}
    </Part>}
    <Part id="passkeys-heading" title="Passkeys" about="Sign in with Face ID, a fingerprint or your device’s PIN, with no password to type.">
      {feedback('passkeys')}
      {security.passkeys.length > 0 && <ul className="passkey-list">{security.passkeys.map(passkey => <li key={passkey.id}>
        <KeyRound size={18} /><span className="row-copy"><strong>Made on {passkey.name}</strong><small>{dateLabel(passkey.createdAt)}, {passkey.lastUsedAt ? 'last used ' + dateLabel(passkey.lastUsedAt) : 'never used'}</small></span>
        {asking !== passkey.id ? <button className="text-action" onClick={() => setAsking(passkey.id)}>Remove</button>
          : <div className="confirm-row"><p>Remove this passkey? It will stop working on every device that shares it.</p>
            <button className="button" autoFocus disabled={busy} onClick={() => setAsking(undefined)}>Keep passkey</button>
            <button className="button primary" disabled={busy} onClick={() => void change('passkeys',() => api<Security>('security/passkey/' + passkey.id,{ method:'DELETE' }),'Passkey removed. You can also delete it from your password manager.')}>Remove passkey</button></div>}
      </li>)}</ul>}
      {!security.passkeysAvailable ? <p className="muted-text">Passkeys need a named address. Open MakerHub at its web address, or at localhost on this computer.</p>
        : !canUsePasskeys() ? <p className="muted-text">This browser does not support passkeys.</p>
          : <button className={security.passkeys.length ? 'button' : 'button primary'} disabled={busy} onClick={() => void change('passkeys',makePasskey,'Passkey added. Next time, choose Sign in with a passkey.')}><KeyRound size={16} />Add a passkey</button>}
    </Part>

    <Part id="recovery-heading" title="Recovery codes" about="If you forget your password, one of these codes lets you set a new one. Each works once.">
      {feedback('codes')}
      {codes ? <NewCodes codes={codes} done={() => setCodes(undefined)} /> : <>
        <p>{security.recoveryCodes ? counted(security.recoveryCodes,'code') + ' left.' : 'You have no recovery codes yet.'}</p>
        {asking === 'codes' ? <div className="confirm-row"><p>Make a new set? Your current codes will stop working.</p>
          <button className="button" autoFocus disabled={busy} onClick={() => setAsking(undefined)}>Keep codes</button>
          <button className="button primary" disabled={busy} onClick={() => void makeCodes()}>Make a new set</button></div>
          : <button className={security.recoveryCodes ? 'button' : 'button primary'} disabled={busy} onClick={() => security.recoveryCodes ? setAsking('codes') : void makeCodes()}>{security.recoveryCodes ? 'Replace codes' : 'Make recovery codes'}</button>}
      </>}
    </Part>

    <Part id="password-heading" title="Password" about="Changing it signs out your other devices. Your other sign-in methods keep working.">
      {feedback('password')}
      <form className="password-form" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const password = new FormData(form).get('password');
        void change('password',async () => {
          const updated = await post<Security>('security/password',{ password });
          form.reset();
          return updated;
        },'Password changed. Your other devices were signed out.');
      }}>
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
        <NewPassword />
        <button className="button primary" disabled={busy}>Change password</button>
      </form>
    </Part>
    {waiting && <ConfirmIdentity username={username} passkeys={security.passkeysAvailable && security.passkeys.length > 0 && canUsePasskeys()}
      confirmed={() => { setWaiting(undefined);waiting(); }} close={() => setWaiting(undefined)} />}
  </>;
}

function Part({ id, title, about, children }: { id: string; title: string; about: string; children: ReactNode }) {
  return <section className="panel inset" aria-labelledby={id}><div><h2 id={id}>{title}</h2><p className="muted-text">{about}</p></div>{children}</section>;
}

function NewCodes({ codes, done }: { codes: string[]; done: () => void }) {
  const [copied,setCopied] = useState('');
  function save() {
    const text = 'MakerHub recovery codes for ' + location.host + '\nEach code sets a new password once.\n\n' + codes.join('\n') + '\n';
    const url = URL.createObjectURL(new Blob([text],{ type:'text/plain' }));
    const link = Object.assign(document.createElement('a'),{ href:url,download:'makerhub-recovery-codes.txt' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  return <>
    <p><strong>Save these now.</strong> They are not shown again. Keep them in your password manager or on paper, away from this device.</p>
    <ul className="recovery-codes">{codes.map(code => <li key={code}>{code}</li>)}</ul>
    <div className="inline-actions">
      <button className="button" onClick={() => {
        if (!navigator.clipboard) { setCopied('Select and copy the codes.');return; }
        navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied('Copied.')).catch(() => setCopied('Select and copy the codes.'));
      }}><Copy size={16} />Copy</button>
      <button className="button" onClick={save}><Download size={16} />Save as a file</button>
      <button className="button primary" onClick={done}>I have saved them</button>
      <small role="status">{copied}</small>
    </div>
  </>;
}
