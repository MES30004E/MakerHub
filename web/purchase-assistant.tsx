import { useEffect, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { ArrowLeft, Camera, Check, FileText, Plus, Upload } from 'lucide-react';
import { api, apiUrl, errorText, label, num, patch, post, str, type WorkRecord, type Workspace } from './api';
import { Empty, Feedback, Modal, Pill } from './ui';
import { sampleRecording } from './recording-frames';

type Proposal = {
  name: string; variant: string; specifications: string; translation: string;
  voltage: string; current: string; dimensions: string; material: string; connector: string;
  capacity: string; energy: string; power: string; impedance: string; behaviour: string; indicator: string; orderReference: string;
  price: string; currency: string; priceBasis: 'checkout' | 'pack' | '';
  shipping: string; discount: string; sgdRate: string; size: number | null; packs: number | null;
};
type Status = 'draft' | 'queued' | 'working' | 'review' | 'failed' | 'cancelled' | 'approved' | 'rejected';
type Entry = { id:string; title:string; status:Status; purchaseId:string|null };
type Review = Entry & {
  projectId:string|null; bomId:string|null; specId:string|null; revision:number; attempts:number; error:string; transcript:string; provider:'ocr'|'vision';
  evidence:{ id:string; name:string; size:number; type:string; at:number|null; recordingId:string|null }[]; proposal:Proposal;
  recording:{ id:string; name:string; size:number; type:string }|null;
  quote:{ units:number|null; original:string|null; estimatedSgd:string|null; unitSgd:string|null };
  findings:{ level:string; field:string; reason:string; evidence:string }[];
};
type Draft = Pick<Review,'title'|'projectId'|'bomId'|'specId'|'proposal'>;
type Options = { ocr:boolean; vision:boolean; days:number };
type Requirement = { specId:string; name:string; bomId:string|null; quantity:number };
const prefix = 'purchase-reviews';
const stages:Record<Status,string> = {
  draft:'Draft',queued:'Queued',working:'Reading screenshots',review:'Under review',
  failed:'Analysis failed',cancelled:'Cancelled',approved:'Approved',rejected:'Rejected',
};
const formFields = {
  name:'Product name',variant:'Selected variant',specifications:'Original specifications',translation:'English translation',
  dimensions:'Dimensions',connector:'Connector',material:'Material',behaviour:'Switch behaviour',indicator:'Indicator',
  voltage:'Voltage rating',current:'Current rating',capacity:'Capacity (mAh)',energy:'Energy (mWh)',power:'Power',impedance:'Impedance',
  orderReference:'Listing or order reference',price:'Visible price',currency:'Currency',shipping:'Shipping',discount:'Discount or voucher',
  sgdRate:'SGD per unit of source currency',
};
type TextField = keyof typeof formFields;
const primary:TextField[] = ['name','variant','specifications','translation'];
const technical:TextField[] = ['dimensions','connector','material','behaviour','indicator','voltage','current','capacity','energy','power','impedance','orderReference'];
const pricing:TextField[] = ['price','currency','shipping','discount','sgdRate'];
const running = (status:Status) => status === 'queued' || status === 'working';
const terminal = (status:Status) => status === 'approved' || status === 'rejected';
const toDraft = ({ title,projectId,bomId,specId,proposal }:Review):Draft => ({ title,projectId,bomId,specId,proposal });

function Field({ label,children }: { label:string;children:ReactNode }) {
  return <label className="field">{label}{children}</label>;
}

export function PurchaseAssistant({ workspace, refresh, openPurchase }: {
  workspace:Workspace; refresh:() => Promise<void>; openPurchase:(id:string) => void;
}) {
  const [entries,setEntries] = useState<Entry[]>();
  const [options,setOptions] = useState<Options>();
  const [retention,setRetention] = useState('0');
  const [review,setReview] = useState<Review>();
  const [linkOpened,setLinkOpened] = useState(false);
  const [draft,setDraft] = useState<Draft>();
  const [transcript,setTranscript] = useState<string>();
  const [specs,setSpecs] = useState<Requirement[]>([]);
  const [selectedImage,setSelectedImage] = useState<string>();
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [exported,setExported] = useState('');
  const [imported,setImported] = useState('');
  const [verified,setVerified] = useState(false);
  const [dialog,setDialog] = useState<'reject'|'delete'>();
  const [visionConfirm,setVisionConfirm] = useState(false);
  const [reload,setReload] = useState(0);
  const recordingTransfer = useRef<AbortController | null>(null);
  useEffect(() => () => recordingTransfer.current?.abort(),[]);
  const path = review ? prefix + '/' + review.id : '';

  function apply(next:Review) {
    setReview(next);
    setDraft(toDraft(next));
    setEntries(old => [next,...(old ?? []).filter(entry => entry.id !== next.id)]);
  }

  useEffect(() => {
    if (review) return;
    const controller = new AbortController();
    void api<Entry[]>(prefix,{ signal:controller.signal })
      .then(setEntries)
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  },[review,reload]);

  useEffect(() => {
    const controller = new AbortController();
    void api<Options>(prefix+'/options',{ signal:controller.signal })
      .then(configuration => { setOptions(configuration);setRetention(String(configuration.days)); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  },[reload]);

  useEffect(() => {
    if (linkOpened) return;
    const id = new URLSearchParams(location.hash.split('?')[1]).get('review');
    setLinkOpened(true);
    if (id && /^[0-9a-f-]{36}$/i.test(id)) {
      void api<Review>(prefix+'/'+id).then(apply).catch(err => setError(errorText(err)));
    }
  },[linkOpened]);

  useEffect(() => {
    if (!review || !running(review.status)) return;
    const controller = new AbortController();
    let timer:ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const next = await api<Review>(path,{ signal:controller.signal });
        if (controller.signal.aborted) return;
        apply(next);
        if (running(next.status)) timer = setTimeout(() => void poll(),900);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(errorText(err));
          timer = setTimeout(() => void poll(),2500);
        }
      }
    }
    timer = setTimeout(() => void poll(),900);
    return () => { controller.abort();clearTimeout(timer); };
  },[path,review?.status,review]);

  useEffect(() => {
    setSpecs([]);
    if (!draft?.projectId) return;
    const controller = new AbortController();
    void api<Requirement[]>('projects/' + draft.projectId + '/requirements',{ signal:controller.signal })
      .then(result => { if (!controller.signal.aborted) setSpecs(result); })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  },[draft?.projectId]);

  async function run(action:() => Promise<void>) {
    if (busy) return;
    setBusy(true);setError('');setMessage('');
    try { await action(); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  async function selectReview(id:string) {
    const next = await api<Review>(prefix+'/'+id);
    apply(next);setTranscript(undefined);setSelectedImage(next.evidence[0]?.id);
    setExported('');setImported('');setVerified(false);
  }

  if (!review || !draft) return <>
    <div className="page-heading">
      <div><h1>Shopping assistant</h1><p>Review Pinduoduo screenshots and recordings before adding items to purchases.</p></div>
      <button className="button primary" disabled={busy} onClick={() => void run(async () => {
        apply(await post<Review>(prefix,{ title:'New purchase review' }));
        setTranscript(undefined);setSelectedImage(undefined);setExported('');setImported('');setVerified(false);
      })}><Plus size={17} /> New review</button>
    </div>
    <Feedback error={error}>{message}</Feedback>
    {!entries && !error && <p role="status">Loading purchase reviews…</p>}
    {!entries && error && <button className="button" onClick={() => { setError('');setReload(value => value + 1); }}>Retry loading</button>}
    {entries?.length === 0 && <section className="panel"><Empty>Start a review to upload screenshots or enter details manually.</Empty></section>}
    {!!entries?.length && <div className="panel review-list">{entries.map(entry =>
      <button key={entry.id} type="button" className="button purchase-list-entry" disabled={busy} onClick={() => void run(() => selectReview(entry.id))}>
        <span>{entry.title}</span><Pill status={stages[entry.status]} />
      </button>)}</div>}
    {options && <details className="panel inset purchase-retention"><summary>How long to keep screenshots and recordings</summary>
      <form className="purchase-fields" onSubmit={event => {
        event.preventDefault();
        void run(async () => {
          await patch(prefix+'/options',{ days:Number(retention) });
          setMessage('Saved how long to keep screenshots and recordings.');
        });
      }}>
        <Field label="Days to keep them"><input type="number" min={0} max={3650} required value={retention} onChange={event => setRetention(event.target.value)} /></Field>
        <button className="button" disabled={busy}>Save</button>
      </form>
      <p className="muted-text">Set 0 to keep screenshots and recordings until you remove them. Saved backups follow their own retention.</p>
    </details>}
  </>;

  const active = running(review.status);
  const locked = active || terminal(review.status) || busy;
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(review));
  const currentImage = review.evidence.find(evidence => evidence.id === selectedImage) ?? review.evidence[0];
  const selectedBom = workspace.bom.find(line => line.id === draft.bomId);
  const selectedStock = workspace.inventory.find(item => item.id === selectedBom?.itemId);
  const alternative = workspace.inventory.find(item => item.id === selectedBom?.alternativeId);
  const critical = review.findings.some(finding => finding.field === 'electrical safety');
  const blocked = review.findings.some(finding => ['Incompatible','Missing critical information'].includes(finding.level));
  const approveDisabled = locked || review.status !== 'review' || dirty || blocked || (critical && !verified) || review.quote.estimatedSgd === null;

  const change = (key:keyof Proposal,value:Proposal[keyof Proposal]) => {
    setDraft(old => old && { ...old,proposal:{ ...old.proposal,[key]:value } });
    setVerified(false);
  };
  const changeContext = (next:Partial<Draft>) => {
    setDraft(old => old && { ...old,...next });
    setVerified(false);
  };
  const field = (key:TextField) => <Field key={key} label={formFields[key]}>
    {key === 'specifications' || key === 'translation'
      ? <textarea rows={2} maxLength={240} value={draft.proposal[key]} onChange={event => change(key,event.target.value)} />
      : <input maxLength={key === 'name' ? 160 : 240} value={draft.proposal[key]} onChange={event => change(key,event.target.value)} />}
  </Field>;
  async function upload(files:File[]) {
    if (!files.length || !review) return;
    const initial = review;
    await run(async () => {
      let latest = initial;
      for (const file of files) {
        const uploaded = await api<Review>(path + '/evidence?' + new URLSearchParams({ name:file.name }),{ method:'POST',file });
        latest = uploaded;
        setReview(uploaded);
        setEntries(old => [uploaded,...(old ?? []).filter(entry => entry.id !== uploaded.id)]);
      }
      setSelectedImage(latest.evidence.at(-1)?.id);
      setMessage(latest.evidence.length === initial.evidence.length ? 'These screenshots are already attached.' : 'Screenshots saved.');
    });
  }
  async function uploadRecording(file:File) {
    if (!review || locked) return;
    const currentRecording = review.recording;
    const otherImages = review.evidence.filter(image => !currentRecording || image.recordingId !== currentRecording.id);
    await run(async () => {
      const controller = new AbortController();
      recordingTransfer.current = controller;
      const { signal } = controller;
      let saved = false;
      try {
        setMessage('Sampling recording…');
        const frames = await sampleRecording(file,8 - otherImages.length,signal);
        const params = new URLSearchParams({ name:file.name });
        let latest = await api<Review>(path+'/recording?'+params,{ method:'POST',file,signal });
        const recording = latest.recording;
        if (!recording) throw new Error('The original recording could not be confirmed.');
        saved = true;
        setReview(latest);
        for (const frame of frames) {
          const query = new URLSearchParams({ name:frame.file.name,at:String(frame.at),recording:recording.id });
          latest = await api<Review>(path+'/evidence?'+query,{ method:'POST',file:frame.file,signal });
          setReview(latest);
        }
        const attached = latest.evidence.filter(image => image.recordingId === recording.id);
        setSelectedImage((attached[0] ?? latest.evidence[0])?.id);
        setMessage(attached.length === 1 ? 'One distinct frame saved.' :
          attached.length ? attached.length+' distinct frames saved.' : 'The corresponding screenshots are already attached.');
      } catch (err) {
        if (signal.aborted) return;
        setMessage('');
        if (saved) throw new Error('Original recording saved. Select the same recording to resume sampling. '+errorText(err));
        throw err;
      } finally {
        recordingTransfer.current = null;
      }
    });
  }
  function paste(event:ClipboardEvent<HTMLDivElement>) {
    if (locked) return;
    const files = Array.from(event.clipboardData.files);
    if (files.length) { event.preventDefault();void upload(files); }
  }
  async function action(name:string, data:object = {}) {
    await run(async () => {
      const next = await post<Review>(path+'/'+name,data);
      apply(next);
      if (['analyse','vision','transcript'].includes(name)) setTranscript(undefined);
      if (name === 'approve') {
        setMessage('Added to purchases.');
        await refresh();
      }
    });
  }

  return <div onPaste={paste}>
    <div className="page-heading"><div>
      <button className="text-action" onClick={() => { setReview(undefined);setError('');setMessage(''); }} disabled={busy}><ArrowLeft size={15} /> All reviews</button>
      <h1>{review.title}</h1>
    </div><Pill status={review.status === 'working' && review.provider === 'vision' ? 'Reading with local vision' : stages[review.status]} /></div>
    <Feedback error={error || review.error}>{message}</Feedback>
    <div className="purchase-review-grid">
      <section className="panel inset">
        <h2>Screenshots</h2>
        {currentImage ? <>
          <a href={apiUrl(path+'/evidence?image='+currentImage.id)} target="_blank" rel="noreferrer">
            <img className="purchase-evidence" src={apiUrl(path+'/evidence?image='+currentImage.id)} alt={currentImage.name} />
          </a>
          <div className="purchase-image-actions">
            {review.evidence.map((image,index) => <button key={image.id} className="button" aria-pressed={currentImage.id === image.id} onClick={() => setSelectedImage(image.id)}>{image.at === null ? (index+1)+'. '+image.name : image.name.replace(/\.png$/,'')}</button>)}
          </div>
          {!active && <button className="button" disabled={busy} onClick={() => void run(async () => {
            const next = await api<Review>(path+'/evidence?image='+currentImage.id,{ method:'DELETE' });
            setReview(next);
            setSelectedImage(next.evidence[0]?.id);
          })}>Remove screenshot</button>}
        </> : <Empty><Camera size={17} /> Upload PNG or JPEG screenshots to compare with the review.</Empty>}
        {!terminal(review.status) && <>
          <Field label="Upload screenshots"><input type="file" accept="image/png,image/jpeg" multiple disabled={locked} onChange={event => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            void upload(files);
          }} /></Field>
          <p className="muted-text">You can also paste an image from the clipboard.</p>
          {active ? <button className="button" disabled={busy} onClick={() => void action('cancel')}>Cancel analysis</button>
            : options?.ocr ? <button className="button" disabled={busy || dirty || !currentImage || review.attempts >= 3}
              onClick={() => void action('analyse')}><Upload size={15} /> {review.attempts ? 'Retry local OCR' : 'Read screenshots locally'}</button>
              : <p className="muted-text">Local OCR is unavailable. Paste text or enter the details on the right.</p>}
          {!active && options?.vision && <button type="button" className="button" disabled={locked || dirty || !currentImage || review.attempts >= 3}
            onClick={() => setVisionConfirm(true)}><Camera size={15} /> Read selected screenshot with local vision</button>}
        </>}
        <details className="purchase-details" open={review.recording ? true : undefined}>
          <summary>Screen recording</summary>
          {review.recording && <div className="purchase-image-actions">
            <a className="button" href={apiUrl(path+'/recording')} download>Download original recording</a>
            {!active && <button type="button" className="button" disabled={busy} onClick={() => void run(async () => {
              setReview(await api<Review>(path+'/recording',{ method:'DELETE' }));
              setMessage('Original recording removed. Sampled screenshots are still attached.');
            })}>Remove original recording</button>}
          </div>}
          {!terminal(review.status) && <>
            <Field label={review.recording ? 'Reselect the same recording' : 'Upload screen recording'}>
              <input type="file" accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm" disabled={locked} onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void uploadRecording(file);
              }} />
            </Field>
            <p className="muted-text">MP4, MOV or WebM up to 60 seconds and 16 MiB. MakerHub samples up to six distinct frames on this device and keeps the original in this workshop.</p>
          </>}
        </details>
        <details className="purchase-details">
          <summary>Screenshot text</summary>
          <Field label="Original text or transcript"><textarea rows={7} maxLength={16000} disabled={locked} value={transcript ?? review.transcript}
            placeholder="Paste visible product and checkout text"
            onChange={event => setTranscript(event.target.value)} /></Field>
          {!terminal(review.status) && <button className="button" disabled={locked || dirty || !(transcript ?? review.transcript).trim()} onClick={() => void action('transcript',{ text:transcript ?? review.transcript,revision:review.revision })}>Extract from text</button>}
        </details>
      </section>
      <section className="panel inset">
        <h2>Product review</h2>
        {review.proposal.variant && <p className="purchase-selected"><Check size={16} /> Selected variant <strong>{review.proposal.variant}</strong></p>}
        <form onSubmit={event => {
          event.preventDefault();
          void run(async () => { apply(await patch<Review>(path,{ ...draft,revision:review.revision }));setMessage('Review saved.'); });
        }}>
          <fieldset disabled={locked} className="purchase-edit">
            <legend className="sr-only">Product and project details</legend>
            <div className="purchase-fields">
              <Field label="Review name"><input required maxLength={160} value={draft.title} onChange={event => changeContext({ title:event.target.value })} /></Field>
              <Field label="Project"><select value={draft.projectId ?? ''} onChange={event => changeContext({ projectId:event.target.value || null,bomId:null,specId:null })}>
                <option value="">No project</option>{workspace.projects.map(project => <option key={project.id} value={project.id}>{label(project)}</option>)}
              </select></Field>
              {draft.projectId && <>
                <Field label="Component requirement"><select value={draft.specId ?? ''} onChange={event => {
                  const spec = specs.find(spec => spec.specId === event.target.value);
                  changeContext({ specId:spec?.specId ?? null,bomId:spec?.bomId ?? null });
                }}><option value="">No requirement</option>{specs.map(spec => <option key={spec.specId} value={spec.specId}>{spec.name} · {spec.quantity} required</option>)}</select></Field>
                <Field label="BOM line"><select value={draft.bomId ?? ''} onChange={event => changeContext({ bomId:event.target.value || null })}>
                  <option value="">No BOM link</option>{workspace.bom.filter(line => line.projectId === draft.projectId).map(line =>
                    <option key={line.id} value={line.id}>{label(workspace.inventory.find(item => item.id === line.itemId) ?? {})} · {num(line,'shortage')} short</option>)}
                </select></Field>
              </>}
              {primary.map(field)}
            </div>
            <details className="purchase-details"><summary>Technical details</summary><div className="purchase-fields">{technical.map(field)}</div></details>
            <details className="purchase-details" open><summary>Price and quantities</summary><div className="purchase-fields">
              <Field label="Items per pack"><input type="number" min={1} max={1000000} value={draft.proposal.size ?? ''} onChange={event => change('size',event.target.value ? event.target.valueAsNumber : null)} /></Field>
              <Field label="Number of packs"><input type="number" min={1} max={1000000} value={draft.proposal.packs ?? ''} onChange={event => change('packs',event.target.value ? event.target.valueAsNumber : null)} /></Field>
              <Field label="Price basis"><select value={draft.proposal.priceBasis} onChange={event => change('priceBasis',event.target.value)}>
                <option value="">Choose a basis</option><option value="checkout">Checkout total including adjustments</option><option value="pack">Price per pack before adjustments</option>
              </select></Field>
              {pricing.map(field)}
            </div></details>
            {!terminal(review.status) && <button className="button primary">Save review</button>}
          </fieldset>
        </form>
        {selectedStock && <p className="muted-text">{label(selectedStock)} · {num(selectedStock,'available')} available · {num(selectedBom ?? {},'shortage')} short
          {alternative && ' · Alternative ' + label(alternative)}</p>}
        {draft.projectId && <ProjectNotes project={workspace.projects.find(project => project.id === draft.projectId)} />}
        <h3>Compatibility</h3>
        <ul className="purchase-findings">{review.findings.map((finding,index) => <li key={finding.field+index}>
          <strong>{finding.level}</strong> <span>{finding.reason}</span>{finding.evidence && <small>{finding.evidence}</small>}
        </li>)}</ul>
        {review.quote.units && <div className="purchase-total">
          <span>{review.quote.units} items</span>
          {review.quote.original && <span>{review.proposal.currency} {review.quote.original} total</span>}
          {review.quote.unitSgd && <strong>S${review.quote.unitSgd} per item</strong>}
        </div>}
        {dirty && <p className="muted-text" role="status">Save edits to refresh the compatibility and cost calculation.</p>}
        {critical && !terminal(review.status) && <label className="purchase-verify"><input type="checkbox" checked={verified} disabled={locked || blocked || dirty} onChange={event => setVerified(event.target.checked)} />
          I verified the selected component’s electrical ratings against a datasheet.</label>}
        {!terminal(review.status) ? <div className="purchase-actions">
          <button className="button primary" disabled={approveDisabled} onClick={() => void action('approve',{ revision:review.revision,confirmed:true,verifiedCritical:verified })}>Approve and add to purchases</button>
          <button className="button" disabled={busy || active} onClick={() => setDialog('reject')}>Reject review</button>
        </div> : review.purchaseId && <button className="button" onClick={() => openPurchase(review.purchaseId!)}>Open purchase</button>}
      </section>
    </div>
    <section className="panel inset purchase-retention">
      <h2>Export context for ChatGPT</h2>
      <button className="button" disabled={busy || dirty} onClick={() => void run(async () => {
        setExported(JSON.stringify(await api(path+'/context'),null,2));
      })}><FileText size={16} /> Prepare context</button>
      {exported && <>
        <p>Check the exported context for private details before sharing. Original screenshots stay attached here and can be opened separately.</p>
        <Field label="Context package"><textarea readOnly rows={10} value={exported} /></Field>
        <div className="purchase-actions">
          <button className="button" onClick={() => void run(async () => { await navigator.clipboard.writeText(exported);setMessage('Context copied.'); })}>Copy context</button>
          <a className="button" download="makerhub-context.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(exported)}>Download JSON</a>
          {currentImage && <a className="button" download={currentImage.name} href={apiUrl(path+'/evidence?image='+currentImage.id)}>Download selected screenshot</a>}
        </div>
      </>}
      {!terminal(review.status) && <details className="purchase-details"><summary>Import analysis</summary>
        <Field label="Proposal JSON"><textarea rows={5} maxLength={16000} value={imported} disabled={locked} onChange={event => setImported(event.target.value)} /></Field>
        <button className="button" disabled={locked || dirty || !imported.trim()} onClick={() => void run(async () => {
          const parsed = JSON.parse(imported);
          const candidate = await post<Proposal>(path+'/preview',{ proposal:parsed.proposal ?? parsed });
          changeContext({ proposal:candidate });
          setMessage('Imported into the form. Review the fields before saving.');
        })}>Preview imported proposal</button>
      </details>}
      <button className="button" disabled={busy || active} onClick={() => setDialog('delete')}>Delete review</button>
    </section>
    {visionConfirm && currentImage && <Modal title="Read screenshot with local vision" onClose={() => setVisionConfirm(false)}>
      <div className="inset">
        <p>Send <strong>{currentImage.name}</strong> to the configured Ollama worker for text and product suggestions. Review the screenshot for personal details before continuing.</p>
        <div className="purchase-actions">
          <button type="button" className="button" onClick={() => setVisionConfirm(false)}>Cancel</button>
          <button type="button" className="button primary" disabled={locked || dirty} onClick={() => {
            setVisionConfirm(false);
            void action('vision',{ image:currentImage.id,revision:review.revision,confirmed:true });
          }}>Send selected screenshot</button>
        </div>
      </div>
    </Modal>}
    {dialog && <Modal title={dialog === 'reject' ? 'Reject this review?' : 'Delete this review?'} onClose={() => setDialog(undefined)}>
      <div className="inset">
        <p>{dialog === 'reject' ? 'You can still inspect the evidence after rejection.' : 'This removes the review, its screenshots and any original recording. An approved purchase remains in the shopping list.'}</p>
        <div className="purchase-actions">
          <button className="button" onClick={() => setDialog(undefined)}>Cancel</button>
          <button className="button primary" disabled={busy} onClick={() => void run(async () => {
            if (dialog === 'reject') apply(await post<Review>(path+'/reject',{ revision:review.revision }));
            else {
              await api(path,{ method:'DELETE' });
              setReview(undefined);
              setEntries(old => old?.filter(entry => entry.id !== review.id));
            }
            setDialog(undefined);
          })}>{dialog === 'reject' ? 'Reject' : 'Delete review'}</button>
        </div>
      </div>
    </Modal>}
  </div>;
}

function ProjectNotes({ project }: { project?:WorkRecord }) {
  if (!project) return null;
  return <details className="purchase-details">
    <summary>Project decisions and open questions</summary>
    <p>{str(project,'designDecisions') || 'No decisions recorded.'}</p>
    {str(project,'rejectedAlternatives') && <p>Rejected alternatives · {str(project,'rejectedAlternatives')}</p>}
    {str(project,'questions') && <p>Open questions · {str(project,'questions')}</p>}
  </details>;
}
