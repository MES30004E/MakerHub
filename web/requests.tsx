import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Archive, ArrowUpRight, Inbox, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api, cash, dateLabel, errorText, label, num, post, str, uploadPath, type Actor, type Message, type Payments, type Pricing, type WorkRecord, type Workspace } from './api';
import { linkDetails } from '../shared/model-link.mjs';
import { count, input, materials, notes, select } from './fields';
import { FileManager } from './files';
import { acceptanceFields, QuoteEditor, QuoteOutcome, QuotePanel } from './quotes';
import { RecordTable } from './collections';
import { PaymentPanel } from './payments';
import { PhotoPanel } from './photos';
import { OptionsButton, RecordMenu, type MenuTarget } from './record-menu';
import { DeleteRequest, isClosed } from './request-history';
import { BuildPicture, PrintPicture, StageBar } from './pictures';
import { FilamentList, filamentsOf, filamentText, RequestForm, weightPerCopy } from './request-form';
import { CopyLink, Empty, ExternalLink, Feedback, Form, Modal, Pill } from './ui';

export function RequestFacts({ record }: { record: WorkRecord }) {
  return <dl className="record-facts">
    <div className="full"><dt>Filament</dt><dd><FilamentList filaments={filamentsOf(record)} /></dd></div>
    <div><dt>Copies</dt><dd>{num(record,'copies')}</dd></div><div><dt>Preferred deadline</dt><dd>{dateLabel(str(record,'deadline'))}</dd></div>
    <div><dt>Quote</dt><dd>{typeof record.quote === 'number' ? cash(record.quote) : 'Awaiting quote'}</dd></div>
    <div><dt>Budget</dt><dd>{typeof record.budget === 'number' ? cash(record.budget) : 'Not given'}</dd></div>
    {str(record,'contact') && <div><dt>Contact</dt><dd>{str(record,'contact')}</dd></div>}
    {str(record,'modelUrl') && <div><dt>Model</dt><dd><ExternalLink url={str(record,'modelUrl')}>{linkDetails(str(record,'modelUrl')).site ? 'Open on ' + linkDetails(str(record,'modelUrl')).site : 'Open model URL'}</ExternalLink></dd></div>}
    {['intendedUse','notes'].map((key,index) => str(record,key) && <div className="full" key={key}><dt>{index ? 'Special requirements' : 'Intended use'}</dt><dd>{str(record,key)}</dd></div>)}
  </dl>;
}

const steps = ['Sent','Review','Approved','Printing','Ready'];
const stepOf: Record<string,number> = {
  Submitted:0,'Under review':1,'Awaiting clarification':1,Quoted:1,Approved:2,Queued:2,Printing:3,Completed:4,Collected:5,
};

/** The part of the way a request has come, for its picture. */
export const requestProgress = (status: string) => ({ done:stepOf[status] === undefined ? 0 : stepOf[status] + 1,total:steps.length });

/** How far a request has come. Drafts and stopped requests have no place on the line, so they show none. */
export function RequestSteps({ status }: { status: string }) {
  const at = stepOf[status];
  if (at === undefined) return null;
  return <ol className="request-steps" aria-label="Request progress">{steps.map((step,index) =>
    <li key={step} className={index < at ? 'is-done' : undefined} aria-current={index === at ? 'step' : undefined}><span>{step}{index < at && <span className="sr-only"> (done)</span>}</span></li>)}</ol>;
}

export function RequestMessages({ messages,viewer }: { messages: Message[]; viewer: 'owner' | 'friend' }) {
  if (!messages.length) return <p className="muted-text">No messages yet.</p>;
  return <ul className="message-list">{messages.map(message => {
    const mine = (message.role === 'owner') === (viewer === 'owner');
    return <li key={message.id} className={mine ? 'is-mine' : undefined}><small>{mine ? 'You' : viewer === 'owner' ? 'Requester' : 'Workshop'}, <time>{dateLabel(message.createdAt)}</time></small><p>{message.message}</p></li>;
  })}</ul>;
}

const owed = 'Money owed';
const past = 'History';

export function RequestsPage({ rows, actor, open, create, share, refresh }: { rows: WorkRecord[]; actor: Actor; open: (row: WorkRecord) => void; create?: () => void; share?: ReactNode; refresh?: () => Promise<void> }) {
  const owner = actor.role === 'owner';
  const [chosen, setFilter] = useState('');
  const [menu,setMenu] = useState<MenuTarget>();
  const [deleting,setDeleting] = useState<WorkRecord>();
  const [result,setResult] = useState<{ error?: string; message?: string }>({});
  const [busy,setBusy] = useState(false);
  const filterRef = useRef<HTMLSelectElement>(null);
  const current = rows.filter(row => !row.clearedAt);
  const cleared = rows.length - current.length;
  const statuses = [...new Set(current.map(row => str(row,'status')))].sort();
  // A status leaves the menu with its last request, so the whole list comes back.
  const filter = chosen === owed || chosen === past || statuses.includes(chosen) ? chosen : '';
  const finished = owner ? current.filter(isClosed) : [];
  // Money owed is shown wherever the request is, so clearing one never hides a debt.
  const filtered = filter === owed ? rows.filter(row => num(row,'due') > 0) : filter === past ? rows.filter(row => row.clearedAt) : current.filter(row => !filter || row.status === filter);
  async function move(list: WorkRecord[],step: 'clear' | 'restore') {
    setBusy(true);setResult({});
    try {
      for (const row of list) await post('requests/' + row.id + '/' + step);
      setResult({ message:(list.length === 1 ? label(list[0]) : list.length + ' requests') + (step === 'clear' ? ' moved to History.' : ' moved back to your list.') });
    } catch (error) { setResult({ error:errorText(error) }); }
    finally { await refresh?.();setBusy(false);filterRef.current?.focus(); }
  }
  function contextual(row: WorkRecord,event: MouseEvent<HTMLElement>) {
    const anchor = event.currentTarget.querySelector<HTMLButtonElement>('.project-options-trigger');
    if (!anchor) return;
    event.preventDefault();
    setMenu({ row,anchor,point:event.clientX || event.clientY ? { x:event.clientX,y:event.clientY } : undefined });
  }
  return <>
    <div className="page-heading"><div><h1>{owner ? 'Print requests' : 'My print requests'}</h1><p>{owner ? 'Review submissions and move approved work into the print queue.' : 'Send a model to the workshop and follow your request.'}</p></div>
      {!owner && <button className="button primary" onClick={create}><Plus size={17} /> New request</button>}</div>
    {share}
    {rows.length > 0 && <div className="toolbar"><label className="filter-select"><Inbox size={16} /><select ref={filterRef} aria-label="Filter requests" value={filter} onChange={event => setFilter(event.target.value)}><option value="">{owner ? 'Current requests' : 'All statuses'}</option>{owner && <option>{owed}</option>}{statuses.map(status => <option key={status}>{status}</option>)}{owner && <option value={past}>{past} ({cleared})</option>}</select></label>
      {finished.length > 0 && filter !== past && <button className="button" disabled={busy} onClick={() => void move(finished,'clear')}><Archive size={16} />Clear finished ({finished.length})</button>}</div>}
    <Feedback error={result.error}>{result.message}</Feedback>
    {menu && <RecordMenu target={menu} close={() => setMenu(undefined)} note={isClosed(menu.row) ? undefined : 'To clear or delete it, reject it or finish it first.'} items={[
      { name:'Open request',icon:<ArrowUpRight size={16} />,run:() => open(menu.row) },
      ...(isClosed(menu.row) ? [
        menu.row.clearedAt ? { name:'Move back to the list',icon:<RotateCcw size={16} />,run:() => void move([menu.row],'restore') }
          : { name:'Clear into History',icon:<Archive size={16} />,run:() => void move([menu.row],'clear') },
        { name:'Delete request',icon:<Trash2 size={16} />,run:() => { setResult({});setDeleting(menu.row); },danger:true }] : []),
    ]} />}
    {deleting && <DeleteRequest row={deleting} close={() => setDeleting(undefined)} deleted={async () => {
      await refresh?.();setDeleting(undefined);setResult({ message:label(deleting) + ' was deleted.' });filterRef.current?.focus();
    }} />}
    {filtered.length ? <RecordTable rows={filtered} open={open} mark={row => <PrintPicture row={row} />}
      options={owner ? { button:row => <OptionsButton row={row} expanded={menu?.row.id === row.id} open={setMenu} />,contextual } : undefined} columns={[
      {label:'Status',render:row => { const at = stepOf[str(row,'status')];return <span className="stage"><Pill status={str(row,'status')} />{at !== undefined && <StageBar at={Math.min(at,steps.length - 1)} of={steps.length} />}</span>; }},
      {label:owner ? 'Requester' : 'Material',render:row => owner ? <>{str(row,'requester') || '—'}{row.guest && <small className="guest-tag">Guest</small>}</> : [...new Set(filamentsOf(row).map(({ material }) => material))].join(', ') || '—'},
      {label:'Copies',render:row => num(row,'copies')},
      {label:'Quote',render:row => typeof row.quote === 'number' ? <>{cash(row.quote)}{num(row,'due') > 0 && <small className="owed">{cash(num(row,'due'))} to pay</small>}</> : '—'},
      {label:'Deadline',render:row => dateLabel(str(row,'deadline'))},
    ]} /> : <section className="panel"><Empty picture={!filter && <BuildPicture category="3D printing" />} action={!owner && !filter ? <button className="button" onClick={create}>Start a request</button>
      : !filter && cleared > 0 ? <button className="button" onClick={() => setFilter(past)}>View History</button> : undefined}>{filter === owed ? 'Nobody owes you anything.' : filter === past ? 'Nothing in History yet. Clear a finished request to move it here.' : filter ? 'No requests match this status.' : cleared ? 'No current requests.' : owner ? 'No requests yet. They appear here as soon as a friend sends one.' : 'No requests yet.'}</Empty></section>}
  </>;
}

export function NewRequest({ close, saved }: { close: () => void; saved: (row: WorkRecord) => Promise<void> }) {
  const draft = useRef<WorkRecord | null>(null);
  const attempt = useRef<{ id:string; payload:string } | null>(null);
  const [draftSaved, setDraftSaved] = useState(false);
  return <Modal title="New print request" onClose={close}>
    <RequestForm close={close} draftSaved={draftSaved} submit={draftSaved ? 'Resume submission' : 'Submit request'} save={async (values,file) => {
      const input = { ...values, uploadExpected:Boolean(file) };
      const payload = JSON.stringify(input);
      if (attempt.current?.payload !== payload && !draft.current) attempt.current = { id:crypto.randomUUID(),payload };
      const row = draft.current ?? await post<WorkRecord>('requests',{ ...input,clientRequestId:attempt.current?.id });
      if (!file && !draft.current) { await saved(row); return; }
      draft.current = row;
      setDraftSaved(true);
      if (file) await api(uploadPath('requests',row.id,file),{ method:'POST',file });
      const submitted = await post<WorkRecord>('requests/' + row.id + '/submit');
      await saved(submitted);
    }} />
  </Modal>;
}

const transitions: Record<string,string[]> = {
  Submitted:['Under review','Awaiting clarification','Approved','Rejected'],
  'Under review':['Awaiting clarification','Approved','Rejected'],
  'Awaiting clarification':['Under review','Approved','Rejected'],
  Quoted:['Under review','Awaiting clarification','Rejected'],
  Approved:['Cancelled'],Completed:['Collected'],
};
const paying = ['Approved','Queued','Printing','Completed','Collected'];
const stopped = ['Cancelled','Rejected'];
const reviewing = ['Submitted','Under review','Awaiting clarification','Quoted'];

type RequestRecord = WorkRecord & { messages: Message[]; pricing: Pricing | null; payments?: Payments };

export function RequestView({ row, actor, data, close, refresh, printOpened }: {
  row: WorkRecord; actor: Actor; data?: Workspace; close: () => void; refresh: () => Promise<void>; printOpened: (id: string) => void;
}) {
  const [current,setCurrent] = useState<RequestRecord>();
  const [error,setError] = useState('');
  const [action,setAction] = useState<'review' | 'convert' | 'message' | 'cancel' | 'link' | 'quote' | 'accept'>();
  const [busy,setBusy] = useState(false);
  const [tracking,setTracking] = useState('');
  const [deleting,setDeleting] = useState(false);
  const owner = actor.role === 'owner';
  const base = 'requests/' + row.id;
  useEffect(() => {
    const controller = new AbortController();
    api<RequestRecord>(base,{ signal:controller.signal }).then(setCurrent).catch(error => { if (!controller.signal.aborted) setError(errorText(error)); });
    return () => controller.abort();
  }, [base]);
  const linkedPrint = data?.prints.find(print => print.requestId === row.id);
  async function change(step: string, values: unknown = {}) {
    setBusy(true);setError('');
    try {
      if (step === 'convert') {
        const print = await post<WorkRecord>(base + '/convert',values);
        await refresh();
        printOpened(print.id);
      } else {
        const result = await post<RequestRecord>(base + '/' + step,values);
        setCurrent(result);
        setAction(undefined);
        await refresh();
      }
    } finally { setBusy(false); }
  }

  // Buttons outside a form show their own errors, and reload so a changed price replaces the old one.
  async function press(step: string, values?: unknown) {
    try { await change(step,values); }
    catch (failure) {
      setError(errorText(failure));
      await api<RequestRecord>(base).then(setCurrent).catch(() => undefined);
    }
  }

  const record = current ?? row;
  const status = str(record,'status');
  const pricing = current?.pricing ?? null;
  const unaccepted = Boolean(pricing && !pricing.acceptedBy);
  const choices = (transitions[status] ?? []).filter(choice => choice !== 'Approved' || !unaccepted);
  return <Modal onClose={close} title={label(record)} wide><div className="detail-body">
    <Feedback error={error} />
    {!current && !error && <p className="loading" role="status">Loading request…</p>}
    {current?.clearedAt && <p className="muted-text">This request is in History.</p>}
    {deleting && <DeleteRequest row={record} close={() => setDeleting(false)} deleted={async () => { await refresh();close(); }} />}
    <div className="detail-top"><Pill status={status} />{owner && str(record,'requester') && <span>Requested by {str(record,'requester')}{record.guest && <small className="guest-tag">Guest</small>}</span>}</div>
    <RequestSteps status={status} />
    {current && <>
      <div className="inline-actions detail-actions">
        {owner && !linkedPrint && [...reviewing,'Approved'].includes(status) && <button className={!pricing && status !== 'Approved' ? 'button primary' : 'button'} onClick={() => setAction('quote')}>{pricing ? 'Change quote' : 'Prepare quote'}</button>}
        {owner && unaccepted && reviewing.includes(status) && <button className="button" onClick={() => setAction('accept')}>Record acceptance</button>}
        {owner && choices.length > 0 && <button className="button" onClick={() => setAction('review')}>Update review</button>}
        {owner && status === 'Approved' && <button className="button primary" onClick={() => setAction('convert')}>Add to print queue</button>}
        {owner && record.guest && <button className="button" onClick={() => { setTracking('');setAction('link'); }}>New tracking link</button>}
        {owner && linkedPrint && <button className="button" onClick={() => printOpened(linkedPrint.id)}>Open print job</button>}
        {!owner && status === 'Draft' && <button className="button primary" disabled={busy} onClick={() => void press('submit')}>Submit draft</button>}
        {!owner && ['Draft','Submitted','Under review','Awaiting clarification','Quoted'].includes(status) && <button className="button" onClick={() => setAction('cancel')}>Cancel request</button>}
        {!['Draft','Collected','Cancelled','Rejected'].includes(status) && <button className="button" onClick={() => setAction('message')}>Add message</button>}
        {owner && isClosed(record) && <><button className="button" disabled={busy} onClick={() => void press(current.clearedAt ? 'restore' : 'clear')}>{current.clearedAt ? 'Move back to the list' : 'Clear into History'}</button>
          <button className="button" disabled={busy} onClick={() => setDeleting(true)}>Delete request</button></>}
      </div>
      {action === 'review' && <section className="panel inset"><h3>Update review</h3><Form fields={[
        select('status','New status',choices,choices[0]), notes('message','Message'),
      ]} close={() => setAction(undefined)} save={values => change('review',values)} submit="Save review" footer={values => values.status === 'Collected' && current.payments?.due
        ? <p>{cash(current.payments.due)} is still to pay. You can record it after collection.</p> : null} /></section>}
      {action === 'quote' && <QuoteEditor path={base} pricing={pricing} settings={data?.settings} grams={weightPerCopy(filamentsOf(record))} close={() => setAction(undefined)} send={terms => change('quote',terms)} />}
      {action === 'accept' && pricing && <section className="panel inset"><h3>Record acceptance</h3><Form fields={acceptanceFields} close={() => setAction(undefined)}
        save={values => change('accept',{ ...values,version:pricing.version })} submit="Record acceptance" /></section>}
      {action === 'convert' && <section className="panel inset"><h3>Add a print job</h3><Form fields={[
        select('material','Print material',materials,str(record,'material')), count('copies','Copies',num(record,'copies'),{ min:1,max:1000 }),
        input('colour','Colour',{ initial:str(record,'colour') }), input('nozzle','Nozzle (mm)'), input('layer','Layer height (mm)'),
        { ...notes('notes','Job notes'),initial:filamentsOf(record).length > 1 ? filamentsOf(record).map(filamentText).join('\n') : '' },
      ]} close={() => setAction(undefined)} save={values => change('convert',values)} submit="Create queued job" /></section>}
      {action === 'message' && <section className="panel inset"><Form fields={[{ ...notes('message','Message'),required:true }]} close={() => setAction(undefined)} save={values => change('message',values)} submit="Send message" /></section>}
      {action === 'link' && <section className="panel inset"><h3>New tracking link</h3>{tracking
        ? <><p>Send this to {str(record,'requester')}. It is shown once.</p><CopyLink label="Tracking link" value={tracking} /></>
        : <Form fields={[]} close={() => setAction(undefined)} submit="Create link" save={async () => { setTracking((await post<{ link:string }>(base + '/guest-link')).link); }}>{() => <p>Use this if they lost their link. The old link stops working.</p>}</Form>}</section>}
      {action === 'cancel' && <section className="panel inset"><Form fields={[]} close={() => setAction(undefined)} save={() => change('cancel')} submit="Confirm cancellation">{() => <p>The workshop will see this request as cancelled.</p>}</Form></section>}
      {!owner && <PhotoPanel requestId={row.id} name={label(record)} owner={false} />}
      {pricing && <QuotePanel pricing={pricing} viewer={owner ? 'owner' : 'friend'} busy={busy}
        accept={!owner && status === 'Quoted' ? () => void press('accept',{ version:pricing.version }) : undefined} />}
      {current.payments && <PaymentPanel payments={current.payments} canRecord={!stopped.includes(status) && (paying.includes(status) || Boolean(linkedPrint))} act={owner ? change : undefined} />}
      {owner && <PhotoPanel requestId={row.id} name={label(record)} owner canShare={['Completed','Collected'].includes(status)} />}
      {owner && pricing && linkedPrint && <QuoteOutcome pricing={pricing} print={linkedPrint} />}
      <RequestFacts record={record} />
      <section><h3>Messages</h3><RequestMessages messages={current.messages} viewer={owner ? 'owner' : 'friend'} /></section>
      <section><h3>Attachments</h3><FileManager target="requests" id={row.id} owner={owner} canUpload={!owner && ['Draft','Submitted','Awaiting clarification'].includes(status)} /></section>
    </>}
  </div></Modal>;
}
