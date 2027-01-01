import { useRef, useState, type ReactNode } from 'react';
import { Download, FileCheck2, FileSpreadsheet } from 'lucide-react';
import { apiUrl, errorText, patch, post, type Collection, type Settings, type Workspace } from './api';
import { fields, labels } from './fields';
import { Feedback, FileInput, Modal } from './ui';
import { WorkbookPicker } from './workbook-picker';

const csvKinds: Collection[] = ['projects','inventory','purchases','bom','prints'];
type Preview = { headers: string[]; rows: { index: number; data: Record<string,unknown>; error: string | null }[] };
const previewFields: Record<string,string[]> = {
  projects:['name','category','status','description','priority','startDate','targetDate','budget','referenceUrl','goals','requirements','milestones','research','testing','progress','relatedId','subassemblyOf','subassemblyQuantity','constraints','technicalSpecifications','designDecisions','rejectedAlternatives','questions','datasheetUrl','wiringUrl'],
  inventory:['name','model','initial','minimum','unit','location','category','condition','supplier','supplierUrl','unitCost','datasheet','specifications','notes','material','colour','barcode','manufacturer','spoolNominalGrams','spoolTareGrams','spoolPurchaseSgd'],
  bom:['projectId','itemId','required','usage','alternativeId','notes'],
};

export function CsvImport({ kind, data, close, refresh }: { kind: Collection; data: Workspace; close: () => void; refresh: () => Promise<void> }) {
  const [csv, setCsv] = useState('');
  const [mapping, setMapping] = useState<Record<string,string>>({});
  const [preview, setPreview] = useState<Preview>();
  const [needsPreview, setNeedsPreview] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [result, setResult] = useState<{ id: string; count: number }>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const upload = useRef(0);
  const config = fields(kind,data);
  const keys = previewFields[kind] || config.map(field => field.key);

  async function read(file: File | null) {
    const version = ++upload.current;
    if (!file) return;
    if (file.size > 450_000) { setError('Choose a CSV smaller than 450 KB.'); return; }
    try {
      const raw = await file.text();
      if (version !== upload.current) return;
      setCsv(raw);setPreview(undefined);setNeedsPreview(true);setMapping({});setError('');
    } catch (err) {
      if (version === upload.current) setError(errorText(err));
    }
  }

  async function perform(action: 'preview' | 'import' | 'undo') {
    setBusy(true);setError('');setNotice('');
    try {
      if (action === 'preview') {
        const received = await post<Preview>('csv/preview',{ kind,csv,mapping });
        setPreview(received);setSelected(received.rows.filter(row => !row.error).map(row => row.index));setNeedsPreview(false);
      }
      if (action === 'import') {
        const imported = await post<{ id: string; count: number }>('csv/import',{ kind,csv,mapping,selected });
        setResult(imported);setNotice(imported.count + ' records imported.');await refresh();
      }
      if (action === 'undo' && result) {
        const undone = await post<{ count: number }>('csv/undo',{ id:result.id });
        setResult(undefined);setNotice(undone.count + ' records removed.');setNeedsPreview(true);await refresh();
      }
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  return <Modal title={'Import ' + labels[kind].toLowerCase()} onClose={close} wide><div className="editor csv-editor">
    <p className="muted-text">Choose a CSV or select a worksheet from an Excel workbook. Review up to 500 rows before importing.</p>
    <Feedback error={error}>{notice}</Feedback>
    <FileInput label="Choose CSV" onChange={file => void read(file)} accept=".csv,text/csv" disabled={busy || Boolean(result)} />
    <WorkbookPicker collection={kind} disabled={busy || Boolean(result)} prepared={data => {
      upload.current += 1;
      setCsv(data.csv);
      setMapping(data.mapping);
      setPreview(undefined);
      setNeedsPreview(true);
      setError('');
      setNotice(data.formulaCount ? 'Worksheet ready. Formula cells use the values saved with the workbook.' : 'Worksheet ready to preview.');
    }} />
    <label className="field">CSV contents<textarea rows={6} value={csv} maxLength={450000} onChange={event => { ++upload.current;setCsv(event.target.value);setNeedsPreview(true);setPreview(undefined); }} disabled={busy || Boolean(result)} /></label>
    {preview && <details className="form-more" open={needsPreview || !preview.rows.some(row => !row.error)}><summary>Map columns</summary><div className="form-grid">
      {keys.map(key => <label className="field" key={key}>{config.find(field => field.key === key)?.label ?? key}
        <select value={mapping[key] ?? (preview.headers.includes(key) ? key : '')} onChange={event => { setMapping(old => ({ ...old,[key]:event.target.value }));setNeedsPreview(true); }} disabled={busy || Boolean(result)}>
          <option value="">Unmapped</option>{preview.headers.map(header => <option key={header}>{header}</option>)}
        </select>
      </label>)}
    </div></details>}
    {preview && !needsPreview && <section className="csv-preview"><h3>Preview</h3>
      <p>{preview.rows.length} rows · {selected.length} selected · {preview.rows.filter(row => row.error).length} flagged</p>
      <ul>{preview.rows.map(row => <li key={row.index}><label><input type="checkbox" disabled={Boolean(row.error) || busy || Boolean(result)} checked={selected.includes(row.index)} onChange={event => setSelected(old => event.target.checked ? [...old,row.index] : old.filter(index => index !== row.index))} />
        <span><strong>Row {row.index + 1}</strong>{row.error ? <span className="row-error">{row.error}</span> : <small>{Object.values(row.data).filter(value => value !== '' && value !== null).slice(0,5).join(' · ')}</small>}</span>
      </label></li>)}</ul></section>}
    <div className="form-actions">
      {result ? <button className="button" disabled={busy} onClick={() => void perform('undo')}>Undo import</button> : <>
        <button className="button" disabled={busy || !csv.trim()} onClick={() => void perform('preview')}><FileSpreadsheet size={16} /> Preview rows</button>
        <button className="button primary" disabled={busy || needsPreview || !selected.length} onClick={() => void perform('import')}><FileCheck2 size={16} /> Import selected</button>
      </>}
    </div>
  </div></Modal>;
}

const options = [
  ['requests','Print requests'],['tasks','Tasks'],['prints','Print queue'],['inventory','Filament and low stock'],
  ['projects','Active projects'],['purchases','Purchases'],['spend','Budget and spend'],['activity','Recent activity'],
];

const rateFields = [['labourRate','Labour (SGD/hour)',10_000,'0.01'],['electricityRate','Electricity (SGD/kWh)',100_000,'any'],['printerWatts','Printer power (W)',5000,'any']] as const;

const settingsTabs = ['General','Notifications','Sign-in','Workspace and people','Exports and backup'];

export function SettingsPage({ settings, saved, demo, access, signIn, notifications }: { settings: Settings; saved: () => Promise<void>; demo: boolean; access: ReactNode; signIn?: ReactNode; notifications?: ReactNode }) {
  const [tab,setTab] = useState(() => signIn && location.hash === '#settings?tab=sign-in' ? 'Sign-in' : settingsTabs[0]);
  const [brand,setBrand] = useState(settings.brand);
  const [sections,setSections] = useState(settings.dashboard);
  const [rates,setRates] = useState({ labourRate:settings.labourRate ?? null,electricityRate:settings.electricityRate ?? null,printerWatts:settings.printerWatts ?? null });
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  return <div className="settings-page">
    <div className="page-heading"><h1>Settings</h1></div>
    <div className="detail-tabs">{settingsTabs.filter(name => (signIn || name !== 'Sign-in') && (notifications || name !== 'Notifications')).map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div>
    {tab === 'General' && <form className="panel inset" onSubmit={async event => {
      event.preventDefault();setBusy(true);setError('');setNotice('');
      try { await patch('settings',{ brand,dashboard:sections,...rates });await saved();setNotice('Workspace settings saved.'); }
      catch (err) { setError(errorText(err)); }
      finally { setBusy(false); }
    }}>
      <Feedback error={error}>{notice}</Feedback>
      <label className="field">App name<input value={brand} onChange={event => setBrand(event.target.value)} required maxLength={160} /></label>
      <fieldset><legend>Usual quote rates</legend><p className="muted-text">Filled in for you when you prepare a quote.</p>
        <div className="quote-rates">{rateFields.map(([key,name,max,step]) => <label key={key} className="field">{name}<input type="number" min={0} max={max} step={step} value={rates[key] ?? ''}
          onChange={event => setRates(old => ({ ...old,[key]:event.target.value === '' ? null : event.target.valueAsNumber }))} /></label>)}</div></fieldset>
      <fieldset><legend>Show on the overview</legend>
        <div className="dashboard-options">{options.map(([key,name]) => <label key={key} className="check-field"><input type="checkbox" checked={sections.includes(key)} onChange={event => setSections(old => event.target.checked ? [...old,key] : old.filter(section => section !== key))} />{name}</label>)}</div></fieldset>
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
    </form>}
    {tab === 'Notifications' && notifications}
    {tab === 'Sign-in' && signIn}
    {tab === 'Workspace and people' && access}
    {tab === 'Exports and backup' && <section className="panel inset"><h2>Exports</h2><p className="muted-text">Download your records as CSV files, or your tasks for Notionary.</p>
      <div className="export-links">{csvKinds.map(kind => <a key={kind} href={apiUrl('csv/' + kind)} className="text-action"><Download size={16} /> {labels[kind]} CSV</a>)}<a href={apiUrl('csv/models')} className="text-action"><Download size={16} /> Model library CSV</a><a href={apiUrl('tasks/export')} className="text-action"><Download size={16} /> Tasks JSON</a></div>
      <hr /><h2>Backup</h2><p>Run this command in the project folder to copy the database and attachments together.</p><code>npm run admin -- backup ./makerhub-backup</code>
      {demo && <p className="muted-text">This demo uses made-up records, so there is nothing to back up.</p>}
    </section>}
  </div>;
}
