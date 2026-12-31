import { createContext, useContext, useEffect, useState } from 'react';
import { ArrowUpRight, FolderInput, RotateCcw } from 'lucide-react';
import { api, apiUrl, ApiError, errorText } from './api';
import { Feedback } from './ui';

type SharedFile = { name: string; size: number; modifiedAt: string };
/** Whether FreeCAD and Bambu Studio are set up on the server for the person signed in. */
export const HasApplications = createContext(false);
export const canShare = (name: string) => /\.(stl|3mf|obj|step|stp|fcstd)$/i.test(name);
const saved = new Intl.DateTimeFormat('en-GB',{ day:'numeric',month:'short',hour:'2-digit',minute:'2-digit' });
const size = (bytes: number) => bytes < 1024 * 1024 ? Math.max(.1,bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1024 / 1024).toFixed(1) + ' MiB';

export async function fetchShared(name: string) {
  const response = await fetch(apiUrl('applications/download?' + new URLSearchParams({ name })),{ cache:'no-store' });
  if (!response.ok) throw new ApiError(response.status,(await response.json().catch(() => null))?.error ?? 'The file could not be read.');
  return new File([await response.blob()],name);
}

/** Says where a sent file went. New tabs keep the person's place here. */
export function Sent({ name }: { name: string }) {
  return <div className="sent-file"><p><strong>{name}</strong> is ready for your applications. Open it from <code>/config/shared</code>.</p>
    {[['freecad','FreeCAD'],['bambustudio','Bambu Studio']].map(([id,title]) => <a key={id} className="text-action" target="_blank" rel="noopener" href={location.pathname + location.search + '#applications?open=' + id}>Open {title} <ArrowUpRight size={14} /></a>)}</div>;
}

/** Lists what was saved in the applications, newest first. It opens in place because it can sit inside another form. */
export function SharedPicker({ from = 'FreeCAD or Bambu Studio',only,action,disabled,pick }: { from?: string; only?: RegExp; action: string; disabled?: boolean; pick: (name: string) => Promise<void> }) {
  const available = useContext(HasApplications);
  const [open,setOpen] = useState(false);
  const [files,setFiles] = useState<SharedFile[]>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState('');
  const [fresh,setFresh] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api<SharedFile[]>('applications/shared',{ signal:controller.signal }).then(rows => { setFiles(rows);setError(''); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[open,fresh]);
  if (!available) return null;
  const rows = files?.filter(row => !only || only.test(row.name));
  return <div className="shared-picker">
    <button type="button" className="button" aria-expanded={open} disabled={disabled} onClick={() => setOpen(value => !value)}><FolderInput size={16} /> Get from {from}</button>
    {open && <section className="panel" aria-label={'Files from ' + from}>
      <header><p>Files saved in <code>/config/shared</code></p><button type="button" className="text-action" onClick={() => setFresh(value => value + 1)}><RotateCcw size={14} /> Refresh</button></header>
      <Feedback error={error} />
      {rows?.length ? <ul className="attachment-list">{rows.map(row => <li key={row.name}><span className="row-copy"><strong>{row.name}</strong><small>{size(row.size)}, saved {saved.format(new Date(row.modifiedAt))}</small></span>
        <button type="button" className="button" aria-label={action + ' ' + row.name} disabled={Boolean(busy) || disabled} onClick={() => {
          setBusy(row.name);setError('');
          pick(row.name).then(() => setOpen(false)).catch(failure => setError(errorText(failure))).finally(() => setBusy(''));
        }}>{busy === row.name ? 'Getting…' : action}</button></li>)}</ul>
        : rows && !error ? <p className="muted-text">Nothing there yet. Save or export to that folder in {from}, then refresh.</p> : !error && <p role="status">Looking…</p>}
    </section>}
  </div>;
}
