import { useCallback, useEffect, useRef, useState } from 'react';
import { File, RefreshCw } from 'lucide-react';
import { api, errorText, label, str, type Message, type Payments, type Pricing, type WorkRecord } from './api';
import { input, notes, requestFields } from './fields';
import { modelFormats } from './files';
import { PaymentPanel } from './payments';
import { GuestPhotos } from './photos';
import { BuildPicture } from './pictures';
import { QuotePanel } from './quotes';
import { RequestFacts, RequestMessages, RequestSteps } from './requests';
import { CopyLink, Feedback, FileInput, Form, Pill } from './ui';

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
  ...requestFields,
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
  const [file,setFile] = useState<File | null>(null);
  const attempt = useRef<{ payload:string; clientRequestId:string; trackingKey:string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<{ workshop:string }>('guest/form',{ guestKey:link,signal:controller.signal }).then(result => setWorkshop(result.workshop))
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[link]);
  if (!workshop) return <section className="panel inset"><h1>Request a print</h1>{error ? <Feedback error={error} /> : <p role="status">Loading the form…</p>}</section>;
  return <section className="panel guest-form">
    <header><BuildPicture category="3D printing" done={11} total={16} /><h1>Request a print</h1><p>Send a model to {workshop}. You do not need an account, and nothing is printed until the workshop approves it.</p></header>
    <Form fields={guestFields} submit="Send request" save={async values => {
      if (!file && !str(values,'modelUrl')) throw new Error('Add a model URL or choose a model file.');
      if (file && file.size > 20 * 1024 * 1024) throw new Error('Choose a model file smaller than 20 MiB.');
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
    }}>
      {pending => <div className="request-attachment">
        <FileInput label="Attach a model (optional with a URL)" onChange={setFile} accept={modelFormats} disabled={pending} />
        <small>STL, 3MF, OBJ or STEP. Up to 20 MiB.</small>
      </div>}
    </Form>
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
  return <section className="panel detail-body">
    <div className="guest-heading"><div><h1>{label(record)}</h1><p className="muted-text">Print request to {record.workshop}</p></div>
      <button className="button" disabled={busy} onClick={() => void run(async () => { await load();return 'Status updated.'; })}><RefreshCw size={15} />Refresh</button></div>
    <Feedback error={feedback.error}>{feedback.message}</Feedback>
    <div className="guest-status"><Pill status={status} />{nextStep[status] && <p>{nextStep[status]}</p>}</div>
    <RequestSteps status={status} />
    {record.photos && <GuestPhotos photos={record.photos} name={label(record)} guestKey={link} />}
    {record.pricing && <QuotePanel pricing={record.pricing} viewer="friend" busy={busy} accept={status === 'Quoted'
      ? () => void run(async () => {
        try { await act('accept',{ version:record.pricing?.version }); }
        catch (failure) { await load().catch(() => undefined);throw failure; }
        return 'Quote accepted.';
      }) : undefined} />}
    {record.payments && <PaymentPanel payments={record.payments} />}
    <section className="panel inset"><h2>Keep this link</h2><p>It is the only way back to this request. Anyone with the link can see and reply to it.</p><CopyLink label="Tracking link" value={location.href} /></section>
    <RequestFacts record={record} />
    <section><h2>Model files</h2>
      {record.files.length ? <ul className="attachment-list">{record.files.map(row => <li key={row.id}><File size={17} /><span className="row-copy"><strong>{row.name}</strong><small>{(row.size / 1024).toFixed(1)} KiB</small></span></li>)}</ul>
        : <p className="muted-text">No files attached.</p>}
      {canAttach && <form className="upload-controls" onSubmit={event => {
        event.preventDefault();
        if (file) void run(async () => { await sendFile(link,file);setFile(null);setVersion(value => value + 1);await load();return file.name + ' added.'; });
      }}><FileInput key={version} label="Add a model file" onChange={setFile} accept={modelFormats} disabled={busy} /><button className="button" disabled={busy || !file}>Upload</button></form>}
    </section>
    {status === 'Draft' ? <div className="inline-actions"><button className="button primary" disabled={busy || !record.files.length} onClick={() => void run(async () => { await act('submit');return 'Request sent.'; })}>Send request</button></div>
      : <section><h2>Messages</h2><RequestMessages messages={record.messages} requester="You" />
        {open && <Form key={record.messages.length} fields={[{ ...notes('message','Message'),required:true }]} submit="Send message" save={async values => { await act('message',values);setFeedback({ message:'Message sent.' }); }} />}</section>}
    {['Draft','Submitted','Under review','Awaiting clarification','Quoted'].includes(status) && <div className="inline-actions">
      {confirming ? <><p>The workshop will see this request as cancelled. You cannot reopen it.</p>
        <button className="button" disabled={busy} onClick={() => setConfirming(false)}>Keep request</button>
        <button className="button primary" disabled={busy} onClick={() => void run(async () => { await act('cancel');setConfirming(false);return 'Request cancelled.'; })}>Confirm cancellation</button></>
        : <button className="button" disabled={busy} onClick={() => setConfirming(true)}>Cancel request</button>}
    </div>}
  </section>;
}
