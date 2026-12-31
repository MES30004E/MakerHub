import { useCallback, useEffect, useRef, useState } from 'react';
import { File, RefreshCw } from 'lucide-react';
import { api, errorText, label, str, type Message, type Payments, type Pricing, type WorkRecord } from './api';
import { input, notes } from './fields';
import { modelFormats } from './files';
import { PaymentPanel } from './payments';
import { GuestPhotos } from './photos';
import { suggestDrawing } from './drawings';
import { BuildPicture } from './pictures';
import { QuotePanel } from './quotes';
import { filamentsOf, RequestForm } from './request-form';
import { RequestFacts, RequestMessages, requestProgress, RequestSteps } from './requests';
import { colourOf, CopyLink, Feedback, FileInput, Form, Pill } from './ui';

type GuestRequest = WorkRecord & { messages:Message[]; pricing:Pricing | null; payments?:Payments; workshop:string; workspace?:string; files:{ id:string;name:string;size:number }[]; photos?:{ id:string;name:string;size:number }[] };
type Route = { page:'request' | 'track'; key:string };

export function guestRoute(): Route | null {
  const [page,query] = location.hash.slice(1).split('?');
  return page === 'request' || page === 'track' ? { page,key:new URLSearchParams(query).get('key') ?? '' } : null;
}

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),byte => byte.toString(16).padStart(2,'0')).join('');
const guestFields = [
  input('guestName','Your name',{ required:true }),
  input('contact','Contact details',{ help:'Optional. An email address or a Telegram or WhatsApp name.' }),
];
const nextStep: Record<string,string> = {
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

const nextSteps = [
  ['You get a private link','Keep it. It shows your request and any messages.'],
  ['The workshop checks it','You see a price or a question on that page.'],
  ['It gets printed','Nothing is printed until the workshop approves it.'],
];

async function sendFile(key:string,file:File) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a model file smaller than 20 MiB.');
  await api('guest/files?' + new URLSearchParams({ name:file.name }),{ method:'POST',file,guestKey:key });
}

export function GuestPage({ route,moved }: { route:Route; moved:() => void }) {
  const [notice,setNotice] = useState<{ error?:string; message?:string }>({});
  return <div className="guest-page">{route.page === 'request'
    ? <GuestForm link={route.key} sent={(key,workspace,error) => {
      const search = workspace === 'personal' ? '' : '?' + new URLSearchParams({ workspace });
      setNotice(error ? { error } : { message:'Request sent.' });
      history.replaceState(null,'','/' + search + '#track?key=' + key);
      moved();
    }} />
    : <GuestTracking key={route.key} link={route.key} notice={notice} />}</div>;
}

function GuestForm({ link,sent }: { link:string; sent:(key:string,workspace:string,error?:string) => void }) {
  const [workshop,setWorkshop] = useState<string>();
  const [error,setError] = useState('');
  const attempt = useRef<{ payload:string; clientRequestId:string; trackingKey:string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<{ workshop:string }>('guest/form',{ guestKey:link,signal:controller.signal }).then(result => setWorkshop(result.workshop))
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[link]);
  if (!workshop) return <section className="panel inset"><h1>Request a print</h1>{error ? <Feedback error={error} /> : <p role="status">Loading the form…</p>}</section>;
  return <section className="panel guest-form">
    <header><h1>Request a print</h1><p>Send a model to {workshop}. You do not need an account.</p></header>
    <RequestForm preview people={guestFields} submit="Send request" save={async (values,file) => {
      const data = { ...values,uploadExpected:Boolean(file) };
      const payload = JSON.stringify(data);
      // Keeping the same ID and key makes a retry after a lost response return the first request.
      if (attempt.current?.payload !== payload) attempt.current = { payload,clientRequestId:crypto.randomUUID(),trackingKey:newKey() };
      const { clientRequestId,trackingKey } = attempt.current;
      const saved = await api<GuestRequest>('guest/requests',{ method:'POST',guestKey:link,data:{ ...data,clientRequestId,trackingKey } });
      const workspace = saved.workspace ?? 'personal';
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
}

function GuestTracking({ link,notice }: { link:string; notice:{ error?:string; message?:string } }) {
  const [record,setRecord] = useState<GuestRequest>();
  const [feedback,setFeedback] = useState(notice);
  const [busy,setBusy] = useState(false);
  const [confirming,setConfirming] = useState(false);
  const [file,setFile] = useState<File | null>(null);
  const [version,setVersion] = useState(0);
  const load = useCallback((signal?:AbortSignal) => api<GuestRequest>('guest/request',{ guestKey:link,signal }).then(setRecord),[link]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(failure => { if (!controller.signal.aborted) setFeedback({ error:errorText(failure) }); });
    return () => controller.abort();
  },[load]);
  async function run(action:() => Promise<string>) {
    setBusy(true);setFeedback({});
    try { const message = await action();setFeedback({ message }); }
    catch (failure) { setFeedback({ error:errorText(failure) }); }
    finally { setBusy(false); }
  }
  const act = async (step:string,data:unknown = {}) => setRecord(await api<GuestRequest>('guest/' + step,{ method:'POST',data,guestKey:link }));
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
      if (file) void run(async () => { await sendFile(link,file);setFile(null);setVersion(value => value + 1);await load();return file.name + ' added.'; });
    }}><FileInput key={version} label="Add a model file" onChange={setFile} accept={modelFormats} disabled={busy} /><button className="button" disabled={busy || !file}>Upload</button></form>}
  </section>;
  return <section className="panel guest-track">
    <header className="track-hero">
      <div className="track-copy"><p>Print request to {record.workshop}</p><h1>{label(record)}</h1>
        <div className="guest-status"><Pill status={status} />{nextStep[status] && <p>{nextStep[status]}</p>}</div>
        <button className="button" disabled={busy} onClick={() => void run(async () => { await load();return 'Status updated.'; })}><RefreshCw size={15} />Refresh</button></div>
      <BuildPicture drawing={suggestDrawing(label(record),'3D printing')} {...requestProgress(status)} colours={filaments.map(({ colour }) => colourOf(colour))} />
    </header>
    <div className="track-top"><RequestSteps status={status} />
      <Feedback error={feedback.error}>{feedback.message}</Feedback>
      <section className="track-link"><div><h2>Keep this link</h2><p>It is the only way back to this request. Anyone with the link can see and reply to it.</p></div><CopyLink label="Tracking link" value={location.href} /></section></div>
    <div className="track-body">
      <div className="track-main">
        {record.photos && <GuestPhotos photos={record.photos} name={label(record)} guestKey={link} />}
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
