import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Link2, Plus, RefreshCw } from 'lucide-react';
import { api, ApiError, cash, errorText, label, num, str, type WorkRecord } from './api';
import { suggestDrawing } from './drawings';
import { input } from './fields';
import { BuildPicture } from './pictures';
import { filamentsOf } from './request-form';
import { requestProgress, RequestSteps } from './requests';
import { colourOf, CopyLink, Feedback, Form, Pill } from './ui';

type Mine = { workshop: string; workspace?: string; name: string | null; pin: boolean; signInKey?: string; requests: WorkRecord[] };

export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),byte => byte.toString(16).padStart(2,'0')).join('');

// This browser holds one key for its list of requests, and the link it last used to send one.
const currentWorkshop = () => new URLSearchParams(location.search).get('workspace') ?? 'personal';
const slot = (name: 'list' | 'form',workspace = currentWorkshop()) => 'makerhub-requests-' + name + ':' + workspace;
const read = (key: string) => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } };
const write = (key: string,value: string) => { try { if (value) localStorage.setItem(key,value); else localStorage.removeItem(key); } catch { /* The tracking link still works without storage. */ } };
export const deviceKey = (workspace?: string) => read(slot('list',workspace));
export const rememberDevice = (key: string,workspace?: string) => write(slot('list',workspace),key);
export const rememberForm = (link: string,workspace?: string) => write(slot('form',workspace),link);
export const workspaceSearch = (workspace: string,path = '/') => workspace === 'personal' ? path : path + '?' + new URLSearchParams({ workspace });
export const requestsPath = (workspace = currentWorkshop()) => workspaceSearch(workspace,'/request');

function openPrivateLink(value: string) {
  const url = new URL(value);
  const [page,query] = url.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  const key = params.get('key') ?? '';
  const invite = /^[a-f0-9]{64}$/.test(key) && (page === 'mine' || page === 'request');
  const signIn = page === 'mine' && /^[A-Za-z0-9_-]{43}$/.test(params.get('pin') ?? '');
  if (url.origin !== location.origin || url.username || url.password ||
    !['/','/request','/request/'].includes(url.pathname) || (!invite && !signIn)) {
    throw new Error('Paste a My requests sign-in link or the request link from this workshop.');
  }
  const hash = invite ? 'key=' + key : 'pin=' + params.get('pin');
  location.assign(requestsPath(new URLSearchParams(url.search).get('workspace') ?? 'personal') + '#mine?' + hash);
}

/** What a friend should know or do next, in the fewest words. */
export const nextStep: Record<string,string> = {
  Draft:'The workshop cannot see this request yet. Add a model file, then send it.',
  Submitted:'The workshop has your request and will review it.',
  'Under review':'The workshop is looking at your request.',
  'Awaiting clarification':'The workshop has a question. Reply below.',
  Quoted:'The workshop has sent a price. Accept it to go ahead, or reply below to change something.',
  Approved:'Your request is approved and waiting to join the print queue.',
  Queued:'Your print is in the queue.',
  Printing:'Your print is in progress.',
  Completed:'Your print is finished. Arrange collection with the workshop.',
  Rejected:'The workshop cannot take this request.',
};
const brief: Record<string,string> = {
  Draft:'Not sent yet. Open it to finish.','Awaiting clarification':'The workshop has a question for you.',Quoted:'There is a price for you to accept.',
  Completed:'Ready to collect.',Collected:'Collected.',Cancelled:'You cancelled this.',
};
const groups = [
  { title:'Needs you',statuses:['Awaiting clarification','Quoted','Draft'] },
  { title:'On the way',statuses:['Completed','Printing','Queued','Approved','Under review','Submitted'] },
  { title:'Finished',statuses:['Collected','Rejected','Cancelled'] },
];

function PinForm({ submit,help,name = '',send,close }: { submit: string; help?: string; name?: string; send: (name: string,pin: string) => Promise<void>; close?: () => void }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);setError('');
    // The API names the field first. Both fields are right here, so the advice alone is enough.
    send(String(values.get('name')),String(values.get('pin'))).catch(failure => setError(errorText(failure).replace(/^\w+ — /,''))).finally(() => setBusy(false));
  }
  return <form className="pin-form" onSubmit={save} onChange={() => setError('')}>
    <Feedback error={error} />
    <label className="field">Your name<input name="name" required maxLength={80} autoComplete="name" defaultValue={name} /></label>
    <label className="field">6-digit PIN<input name="pin" required inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="off" title="Six digits" /></label>
    <button className="button primary" disabled={busy}>{submit}</button>{close && <button type="button" className="button" disabled={busy} onClick={close}>Cancel</button>}
    {help && <small>{help}</small>}
  </form>;
}

function RequestCard({ row }: { row: WorkRecord }) {
  const status = str(row,'status');
  return <li><a href={'#mine?request=' + row.id}>
    <span className={'my-request-picture' + (requestProgress(status).done ? '' : ' is-stopped')}><BuildPicture drawing={suggestDrawing(label(row),'3D printing')} {...requestProgress(status)} colours={filamentsOf(row).map(({ colour }) => colourOf(colour))} /></span>
    <span className="my-request-copy"><strong>{label(row)}</strong><Pill status={status} />
      <span>{brief[status] ?? nextStep[status]}</span>
      {typeof row.quote === 'number' && <small>{cash(row.quote)}{num(row,'due') > 0 && num(row,'due') !== row.quote ? ', ' + cash(num(row,'due')) + ' still to pay' : ''}</small>}
      <RequestSteps status={status} /></span>
    <ArrowRight size={18} /></a></li>;
}

export function MyRequests({ link,pinLink,moved }: { link: string; pinLink: string; moved: () => void }) {
  const [key,setKey] = useState(deviceKey);
  const [mine,setMine] = useState<Mine>();
  const [feedback,setFeedback] = useState<{ error?: string; message?: string }>({});
  const [panel,setPanel] = useState<'pin' | 'sign-in' | 'add' | 'forget'>();
  const [busy,setBusy] = useState(false);
  const form = link || read(slot('form'));
  const signInKey = pinLink || form;
  const signInLink = mine?.signInKey ? new URL(workspaceSearch(currentWorkshop()) + '#mine?pin=' + mine.signInKey,location.origin).href : '';
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!key) return;
    const turn = ++latest.current;
    try { const list = await api<Mine>('guest/mine',{ guestKey:key });if (turn === latest.current) setMine(list); }
    catch (failure) {
      if (turn !== latest.current) return;
      if (failure instanceof ApiError && failure.status === 404) { rememberDevice('');setKey('');setMine(undefined); }
      else setFeedback({ error:errorText(failure) });
    }
  },[key]);
  useEffect(() => {
    void load();
    const again = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = setInterval(again,60_000);
    document.addEventListener('visibilitychange',again);
    return () => { latest.current += 1;clearInterval(timer);document.removeEventListener('visibilitychange',again); };
  },[load]);

  async function signIn(name: string,pin: string) {
    const next = key || newKey();
    const list = await api<Mine>('guest/sign-in',{ method:'POST',guestKey:signInKey,data:{ name,pin,deviceKey:next } });
    rememberDevice(next,list.workspace);
    if (form && !pinLink) rememberForm(form,list.workspace);
    if (deviceKey(list.workspace) === next) {
      history.replaceState(null,'',requestsPath(list.workspace));moved();
    }
    latest.current += 1;setMine(list);setKey(next);setPanel(undefined);
    if (key) setFeedback({ message:'This device is linked to your requests.' });
  }

  async function addTrackingLink(value: string) {
    const url = new URL(value);
    const [page,query] = url.hash.slice(1).split('?');
    const trackingKey = new URLSearchParams(query).get('key') ?? '';
    const workshop = (address: Location | URL) => new URLSearchParams(address.search).get('workspace') ?? 'personal';
    if (url.origin !== location.origin || url.pathname !== '/' || page !== 'track' ||
      workshop(url) !== workshop(location) || !/^[a-f0-9]{64}$/.test(trackingKey)) {
      throw new Error('Paste the tracking link for one print from this workshop.');
    }
    const list = await api<Mine>('guest/follow',{ method:'POST',guestKey:key,data:{ trackingKey } });
    latest.current += 1;setMine(list);setPanel(undefined);
    setFeedback({ message:'Request list updated.' });
  }

  if (!key) return <section className="panel my-requests">
    <header><div><h1>My requests</h1><p>{signInKey ? 'See all your prints in one place.' : 'Nothing is saved on this device yet.'}</p></div></header>
    {signInKey ? <div className="my-requests-start"><section><h2>I have a PIN</h2>
      <PinForm submit="Show my requests" send={signIn} /></section>
      {form && <section><h2>No PIN yet</h2><p>Requests you send from this device appear here automatically. For an earlier print, open its tracking link and choose <strong>Save to My requests</strong>.</p>
        <a className="button" href={'#request?key=' + form}><Plus size={16} />Request a print</a></section>}</div>
      : <div className="my-requests-start"><section className="my-requests-connect">
        <h2>Connect this browser</h2>
        <p>Use your private sign-in link or the workshop’s request link once. Then bookmark this page to come back to your list.</p>
        <Form fields={[input('link','Private link',{ kind:'url',required:true,wide:true })]} submit="Continue" save={async values => openPrivateLink(String(values.link))} />
        <p>Only have a tracking link for one print? Open it and choose <strong>Save to My requests</strong>.</p>
      </section></div>}
  </section>;
  return <section className="panel my-requests">
    <header><div><h1>My requests</h1>{mine && <p>{mine.name ? mine.name + ', here' : 'Here'} is everything you asked {mine.workshop} to print.</p>}</div>
      <div className="inline-actions"><button className="button" disabled={busy} onClick={() => { setBusy(true);setFeedback({});void load().finally(() => setBusy(false)); }}><RefreshCw size={15} />Refresh</button>
        {form && <a className="button primary" href={'#request?key=' + form}><Plus size={16} />New request</a>}</div></header>
    <Feedback error={feedback.error}>{feedback.message}</Feedback>
    {!mine && !feedback.error && <p className="loading" role="status">Loading your requests…</p>}
    {mine && <section className="my-requests-actions" aria-label="Manage my requests">
      <div className="my-requests-access">
        <div><h2>{mine.pin ? 'Open these requests on another device' : 'Track on another device'}</h2>
          <p>{mine.pin ? (signInLink ? 'Use the sign-in link once on another device, then bookmark the My requests page there.' : 'Ask the workshop for an active request link to open this list on another device.')
            : 'Set a name and PIN to open this list on another phone or computer.'}</p></div>
        <div className="inline-actions">
          <button className="button" onClick={() => { setFeedback({});setPanel('pin'); }}>{mine.pin ? 'Change PIN' : 'Choose a PIN'}</button>
          {!mine.pin && signInKey && <button className="button" onClick={() => { setFeedback({});setPanel('sign-in'); }}>Link to an existing PIN</button>}
        </div>
        {panel === 'pin' ? <PinForm submit="Save PIN" name={mine.name ?? ''} help="Choose a different PIN from the one for your bank card or phone." close={() => setPanel(undefined)} send={async (name,pin) => {
          const list = await api<Mine>('guest/pin',{ method:'POST',guestKey:key,data:{ name,pin } });
          latest.current += 1;setMine(list);setPanel(undefined);
          setFeedback({ message:'PIN saved.' });
        }} />
          : panel === 'sign-in' ? <PinForm submit="Link these requests" close={() => setPanel(undefined)} send={signIn} />
          : signInLink && <CopyLink label="Sign-in link" value={signInLink} />}
      </div>
      {panel === 'add' ? <Form fields={[input('tracking','Tracking link',{ kind:'url',required:true,wide:true })]} submit="Add request"
        close={() => setPanel(undefined)} save={values => addTrackingLink(String(values.tracking))} />
        : <button className="button" onClick={() => { setFeedback({});setPanel('add'); }}><Link2 size={16} />Add an older request</button>}
    </section>}
    {mine && groups.map(({ title,statuses }) => {
      const rows = mine.requests.filter(row => statuses.includes(str(row,'status')));
      return rows.length > 0 && <section key={title} aria-label={title}><h2>{title}</h2><ul className="my-request-list">{rows.map(row => <RequestCard key={row.id} row={row} />)}</ul></section>;
    })}
    {mine && !mine.requests.length && <p className="loading">No requests here yet.</p>}
    {mine && <footer>
      {panel === 'forget' ? <><p>{mine.pin ? 'This device will forget your requests. Your name and PIN bring them back.' : 'This device will forget your requests. Keep your tracking links to bring them back.'}</p>
          <div className="inline-actions"><button className="button" disabled={busy} onClick={() => setPanel(undefined)}>Keep them here</button>
            <button className="button primary" disabled={busy} onClick={() => { setBusy(true);setFeedback({});
              api('guest/forget',{ method:'POST',guestKey:key,data:{} }).then(() => { rememberDevice('');setMine(undefined);setPanel(undefined);setKey(''); })
                .catch(failure => setFeedback({ error:errorText(failure) })).finally(() => setBusy(false)); }}>Forget on this device</button></div></>
        : <button className="button" onClick={() => { setFeedback({});setPanel('forget'); }}>Forget on this device</button>}
    </footer>}
  </section>;
}
