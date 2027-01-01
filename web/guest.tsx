import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, File, ListChecks, RefreshCw } from 'lucide-react';
import { api, errorText, label, str, type Message, type Payments, type Pricing, type WorkRecord } from './api';
import { input, notes } from './fields';
import { modelFormats } from './files';
import { deviceKey, MyRequests, newKey, nextStep, rememberDevice, rememberForm, requestsPath, workspaceSearch } from './my-requests';
import { GuestAlerts, useNotificationOpened } from './notifications';
import { PaymentPanel } from './payments';
import { GuestPhotos } from './photos';
import { suggestDrawing } from './drawings';
import { BuildPicture } from './pictures';
import { QuotePanel } from './quotes';
import { filamentsOf, RequestForm } from './request-form';
import { RequestFacts, RequestMessages, requestProgress, RequestSteps } from './requests';
import { colourOf, CopyLink, Feedback, FileInput, Form, Pill } from './ui';

type GuestRequest = WorkRecord & { messages:Message[]; pricing:Pricing | null; payments?:Payments; workshop:string; workspace?:string; files:{ id:string;name:string;size:number }[]; photos?:{ id:string;name:string;size:number }[] };
type Route = { page:'request' | 'track' | 'mine'; key:string; request:string; pin:string };
type GuestHeader = (requestsHref?: string) => ReactNode;

export function guestRoute(): Route | null {
  const [fragment,query] = location.hash.slice(1).split('?');
  const page = fragment || (location.pathname === '/request' || location.pathname === '/request/' ? 'mine' : '');
  const params = new URLSearchParams(query);
  return page === 'request' || page === 'track' || page === 'mine'
    ? { page,key:params.get('key') ?? '',request:params.get('request') ?? '',pin:params.get('pin') ?? '' } : null;
}

const guestFields = [
  input('guestName','Your name',{ required:true }),
  input('contact','Contact details',{ help:'Optional. An email address or a Telegram or WhatsApp name.' }),
];
const nextSteps = [
  ['It is saved in My requests','See all your prints there on this device, or add a PIN for another one.'],
  ['The workshop checks it','You see a price or a question on that page.'],
  ['It gets printed','Nothing is printed until the workshop approves it.'],
];

export function GuestPage({ route,moved,header }: { route:Route; moved:() => void; header:GuestHeader }) {
  const [notice,setNotice] = useState<{ error?:string; message?:string }>({});
  useEffect(() => { window.scrollTo(0,0); },[route.page,route.request,route.key,route.pin]);
  useNotificationOpened(useCallback(hash => { location.hash = hash; },[]));
  if (route.page === 'request') return <GuestForm key={route.key} link={route.key} header={header} sent={(key,workspace,error) => {
    setNotice(error ? { error } : { message:'Request sent.' });
    history.replaceState(null,'',workspaceSearch(workspace) + '#track?key=' + key);
    moved();
  }} />;
  return <>{header()}<div className="guest-page">
    {route.page === 'mine' && (!route.request || !deviceKey()) ? <MyRequests link={route.key} pinLink={route.pin} moved={moved} />
      : <GuestTracking key={route.key + route.request} link={route.request ? deviceKey() : route.key} request={route.request} notice={route.request ? {} : notice} />}</div></>;
}

function GuestForm({ link,sent,header }: { link:string; sent:(key:string,workspace:string,error?:string) => void; header:GuestHeader }) {
  const [workshop,setWorkshop] = useState<string>();
  const [workspaceId,setWorkspaceId] = useState('personal');
  const [error,setError] = useState('');
  const attempt = useRef<{ payload:string; clientRequestId:string; trackingKey:string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<{ workshop:string; workspace:string }>('guest/form',{ guestKey:link,signal:controller.signal }).then(result => { rememberForm(link,result.workspace);setWorkspaceId(result.workspace);setWorkshop(result.workshop); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[link]);
  const form = !workshop ? <section className="panel inset"><h1>Request a print</h1>{error ? <Feedback error={error} /> : <p role="status">Loading the form…</p>}</section> : <section className="panel guest-form">
    <header><div><h1>Request a print</h1><p>Send a model to {workshop}. You do not need an account.</p></div></header>
    <RequestForm preview people={guestFields} submit="Send request" save={async (values,file) => {
      const data = { ...values,uploadExpected:Boolean(file) };
      const payload = JSON.stringify(data);
      // Keeping the same ID and key makes a retry after a lost response return the first request.
      if (attempt.current?.payload !== payload) attempt.current = { payload,clientRequestId:crypto.randomUUID(),trackingKey:newKey() };
      const { clientRequestId,trackingKey } = attempt.current;
      const list = deviceKey(workspaceId) || newKey();
      const saved = await api<GuestRequest>('guest/requests',{ method:'POST',guestKey:link,data:{ ...data,clientRequestId,trackingKey,deviceKey:list } });
      const workspace = saved.workspace ?? 'personal';
      rememberDevice(list,workspace);
      if (!file) { sent(trackingKey,workspace);return; }
      try {
        const query = '?' + new URLSearchParams({ name:file.name,workspace });
        await api('guest/files' + query,{ method:'POST',file,guestKey:trackingKey });
        await api('guest/submit?' + new URLSearchParams({ workspace }),{ method:'POST',data:{},guestKey:trackingKey });
        sent(trackingKey,workspace);
      } catch (failure) { sent(trackingKey,workspace,'Your request is saved but not sent. ' + errorText(failure)); }
    }} />
    <footer><h2>What happens next</h2><ol>{nextSteps.map(([title,text]) => <li key={title}><strong>{title}</strong><span>{text}</span></li>)}</ol></footer>
  </section>;
  return <>{header(workshop ? requestsPath(workspaceId) : undefined)}<div className="guest-page">{form}</div></>;
}

function GuestTracking({ link,request,notice }: { link:string; request:string; notice:{ error?:string; message?:string } }) {
  // From the list, this browser's own key opens the request. From a tracking link, the link does.
  const at = useCallback((step:string,query:Record<string,string> = {}) => {
    const params = new URLSearchParams({ ...query,...(request && { request }) });
    return 'guest/' + step + (params.size ? '?' + params : '');
  },[request]);
  const [listed,setListed] = useState<boolean | undefined>(() => deviceKey() ? undefined : false);
  const [record,setRecord] = useState<GuestRequest>();
  const [feedback,setFeedback] = useState(notice);
  const [busy,setBusy] = useState(false);
  const [confirming,setConfirming] = useState(false);
  const [file,setFile] = useState<File | null>(null);
  const [version,setVersion] = useState(0);
  const load = useCallback((signal?:AbortSignal) => api<GuestRequest>(at('request'),{ guestKey:link,signal }).then(setRecord),[link,at]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(failure => { if (!controller.signal.aborted) setFeedback({ error:errorText(failure) }); });
    return () => controller.abort();
  },[load]);
  useNotificationOpened(useCallback(() => void load().catch(() => undefined),[load]));
  const id = record?.id;
  useEffect(() => {
    const key = deviceKey();
    if (request || !id || !key) return;
    const controller = new AbortController();
    api<{ requests:WorkRecord[] }>('guest/mine',{ guestKey:key,signal:controller.signal })
      .then(list => { if (!controller.signal.aborted) setListed(list.requests.some(row => row.id === id)); })
      .catch(() => { if (!controller.signal.aborted) setListed(false); });
    return () => controller.abort();
  },[request,id]);
  const requestsLink = useRef<HTMLAnchorElement>(null);
  const linkJustSaved = useRef(false);
  useEffect(() => {
    if (listed && linkJustSaved.current) {
      linkJustSaved.current = false;
      requestsLink.current?.focus({ preventScroll:true });
    }
  },[listed]);
  async function run(action:() => Promise<string | void>) {
    setBusy(true);setFeedback({});
    try { const message = await action();if (message) setFeedback({ message }); }
    catch (failure) { setFeedback({ error:errorText(failure) }); }
    finally { setBusy(false); }
  }
  const act = async (step:string,data:unknown = {}) => setRecord(await api<GuestRequest>(at(step),{ method:'POST',data,guestKey:link }));
  async function sendFile(file:File) {
    if (file.size > 20 * 1024 * 1024) throw new Error('Choose a model file smaller than 20 MiB.');
    await api(at('files',{ name:file.name }),{ method:'POST',file,guestKey:link });
  }
  if (!record) return <section className="panel inset"><h1>Your print request</h1>{feedback.error ? <Feedback error={feedback.error} /> : <p role="status">Loading your request…</p>}</section>;
  const status = str(record,'status');
  const open = !['Draft','Collected','Cancelled','Rejected'].includes(status);
  const canAttach = ['Draft','Submitted','Awaiting clarification'].includes(status) && record.files.length < 3;
  const filaments = filamentsOf(record);
  const files = <section><h2>Model files</h2>
    {record.files.length ? <ul className="attachment-list">{record.files.map(row => <li key={row.id}><File size={17} /><span className="row-copy"><strong>{row.name}</strong><small>{(row.size / 1024).toFixed(1)} KiB</small></span></li>)}</ul>
      : <p className="muted-text">No files attached.</p>}
    {canAttach && <form className="upload-controls" onSubmit={event => {
      event.preventDefault();
      if (file) void run(async () => { await sendFile(file);setFile(null);setVersion(value => value + 1);await load();return file.name + ' added.'; });
    }}><FileInput key={version} label="Add a model file" onChange={setFile} accept={modelFormats} disabled={busy} /><button className="button" disabled={busy || !file}>Upload</button></form>}
  </section>;
  return <section className="panel guest-track">
    {request && <a className="track-back" href={requestsPath()}><ArrowLeft size={16} />Back to My requests</a>}
    <header className="track-hero">
      <div className="track-copy"><p>Print request to {record.workshop}</p><h1>{label(record)}</h1>
        <div className="guest-status"><Pill status={status} />{nextStep[status] && <p>{nextStep[status]}</p>}</div>
        <button className="button" disabled={busy} onClick={() => void run(async () => { await load();return 'Status updated.'; })}><RefreshCw size={15} />Refresh</button></div>
      <BuildPicture drawing={suggestDrawing(label(record),'3D printing')} {...requestProgress(status)} colours={filaments.map(({ colour }) => colourOf(colour))} />
    </header>
    <div className="track-top">
      <Feedback error={feedback.error}>{feedback.message}</Feedback>
      {!request && <section className="track-link" aria-labelledby="track-list-heading" aria-busy={listed === undefined}>
        <div aria-live="polite">
          <h2 id="track-list-heading">{listed ? 'Saved in My requests' : 'Track your prints together'}</h2>
          <p>{listed ? 'See the progress of all your requests in one place.' : 'Save this print alongside the other requests on this device.'}</p>
        </div>
        {listed ? <a ref={requestsLink} className="button primary" href={requestsPath()}><ListChecks size={16} />View all my requests</a>
          : <button className="button primary" disabled={busy || listed === undefined} onClick={() => void run(async () => {
          const key = deviceKey() || newKey();
          await api('guest/follow',{ method:'POST',guestKey:key,data:{ trackingKey:link } });
          rememberDevice(key);linkJustSaved.current = true;setListed(true);
        })}><ListChecks size={16} />Save to My requests</button>}
      </section>}
      {(request || listed) && open && <GuestAlerts deviceKey={deviceKey()} brief />}
      <RequestSteps status={status} />
      {!request && <details className="track-share"><summary>Share tracking link</summary>
        <p>Anyone with this link can see and reply to this request.</p>
        <CopyLink label="Tracking link" value={location.href} />
      </details>}
    </div>
    <div className="track-body">
      <div className="track-main">
        {record.photos && <GuestPhotos photos={record.photos} name={label(record)} guestKey={link} request={request} />}
        {record.pricing && <QuotePanel pricing={record.pricing} viewer="friend" busy={busy} accept={status === 'Quoted'
          ? () => void run(async () => {
            try { await act('accept',{ version:record.pricing?.version }); }
            catch (failure) { await load().catch(() => undefined);throw failure; }
            return 'Quote accepted.';
          }) : undefined} />}
        {record.payments && <PaymentPanel payments={record.payments} />}
        {status === 'Draft' ? <>{files}<div className="inline-actions"><button className="button primary" disabled={busy || !record.files.length} onClick={() => void run(async () => { await act('submit');return 'Request sent.'; })}>Send request</button></div></>
          : <section><h2>Messages</h2><RequestMessages messages={record.messages} viewer="friend" />
            {open && <Form key={record.messages.length} fields={[{ ...notes('message','Message'),required:true }]} submit="Send message" save={async values => { await act('message',values);setFeedback({ message:'Message sent.' }); }} />}</section>}
      </div>
      <div className="track-side"><section><h2>Your request</h2><RequestFacts record={record} /></section>{status !== 'Draft' && files}
        {['Draft','Submitted','Under review','Awaiting clarification','Quoted'].includes(status) && <div className="inline-actions">
          {confirming ? <><p>The workshop will see this request as cancelled. You cannot reopen it.</p>
            <button className="button" disabled={busy} onClick={() => setConfirming(false)}>Keep request</button>
            <button className="button primary" disabled={busy} onClick={() => void run(async () => { await act('cancel');setConfirming(false);return 'Request cancelled.'; })}>Confirm cancellation</button></>
            : <button className="button" disabled={busy} onClick={() => setConfirming(true)}>Cancel request</button>}
        </div>}
      </div>
    </div>
  </section>;
}
