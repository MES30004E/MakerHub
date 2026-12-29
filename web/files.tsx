import { useEffect, useState, type FormEvent } from 'react';
import { Download, Eye, File, RotateCcw, Search, Trash2, Upload } from 'lucide-react';
import { apiUrl, api, dateLabel, errorText, label, patch, post, uploadPath, type Attachment, type WorkRecord, type Workspace } from './api';
import { Empty, Feedback, FileInput, Modal } from './ui';

const supported = '.stl,.3mf,.obj,.step,.stp,.blend,.pdf,.jpg,.jpeg,.png,.webp,.txt,.csv,.zip,.kicad_pcb,.kicad_sch,.ino,.scad';
export const modelFormats = '.stl,.3mf,.obj,.step,.stp';

export function FileManager({ target, id, data, owner = true, canUpload = true, project, refreshProject }: {
  target?: string; id?: string; data?: Workspace; owner?: boolean; canUpload?: boolean; project?: WorkRecord; refreshProject?: () => Promise<void>;
}) {
  const [files, setFiles] = useState<Attachment[]>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [showTrash, setShowTrash] = useState(false);
  const [fresh, setFresh] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState(0);
  const [preview, setPreview] = useState<Attachment>();
  const [trash, setTrash] = useState<Attachment>();
  const [link, setLink] = useState('');
  const [category, setCategory] = useState('projects');
  const path = target && id ? 'files?' + new URLSearchParams({ target,id }) : 'files';
  useEffect(() => {
    const controller = new AbortController();
    api<Attachment[]>(path, { signal: controller.signal }).then(setFiles).catch(error => { if (!controller.signal.aborted) setError(errorText(error)); });
    return () => controller.abort();
  }, [path,fresh]);

  const rows = files?.filter(row => Boolean(row.deletedAt) === showTrash && (!query || row.name.toLowerCase().includes(query.trim().toLowerCase())));
  const choices = data && (category === 'projects' || category === 'inventory' || category === 'prints') ? data[category] : [];
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > 20 * 1024 * 1024) { setError('Choose a file smaller than 20 MiB.'); return; }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await api<Attachment>(uploadPath(target ?? category,id ?? link,file), { method:'POST',file });
      setFile(null);
      setKey(value => value + 1);
      setFresh(value => value + 1);
      setNotice(saved.name + ' · version ' + saved.version + ' is available.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  async function change(row: Attachment, restore: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await post('files/' + row.id + (restore ? '/restore' : '/trash'));
      setFresh(value => value + 1);
      setTrash(undefined);
      setNotice(row.name + (restore ? ' restored.' : ' moved to trash.'));
    } catch (error) { setError(errorText(error)); setTrash(undefined); }
    finally { setBusy(false); }
  }

  async function setCover(row: Attachment) {
    if (!project || !refreshProject) return;
    setBusy(true);setError('');setNotice('');
    try {
      const coverFileId = project.coverFileId === row.id ? null : row.id;
      await patch('projects/' + project.id,{ coverFileId,updatedAt:project.updatedAt });
      await refreshProject();
      setNotice(coverFileId ? 'Project cover saved.' : 'Project cover removed.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  return <div className="file-manager">
    {!target && <div className="page-heading"><div><h1>Files</h1><p>Versioned attachments for your projects, parts and prints.</p></div></div>}
    <Feedback error={error}>{notice}</Feedback>
    {canUpload && <form className="file-upload panel" onSubmit={upload}>
      {!target && <div className="form-grid">
        <label className="field">Link to<select value={category} onChange={event => { setCategory(event.target.value);setLink(''); }}><option value="projects">Project</option><option value="inventory">Inventory part</option><option value="prints">Print job</option></select></label>
        <label className="field">Record<select required value={link} onChange={event => setLink(event.target.value)}><option value="">Choose…</option>{choices.map(row => <option key={row.id} value={row.id}>{label(row)}</option>)}</select></label>
      </div>}
      <div className="upload-controls">
        <FileInput key={key} label={target === 'requests' ? 'Choose a model file' : 'Choose an attachment'} onChange={setFile} accept={target === 'requests' ? modelFormats : supported} disabled={busy} />
        <button className="button primary" disabled={busy || !file || (!id && !link)}><Upload size={16} />{busy ? 'Uploading…' : 'Upload'}</button>
      </div><small className="muted-text">Up to 20 MiB per file.</small>
    </form>}
    <div className="toolbar">
      <label className="filter-search"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search attachments" placeholder="Search files" /></label>
      {owner && <button className="button" aria-pressed={showTrash} onClick={() => setShowTrash(value => !value)}><Trash2 size={15} />{showTrash ? 'Show active files' : 'Trash'}</button>}
    </div>
    <section className="panel">
      {!files && !error ? <p className="loading" role="status">Loading attachments…</p>
        : rows?.length ? <ul className="attachment-list">{rows.map(row => <li key={row.id}>
          <File size={18} /><span className="row-copy"><strong>{row.name}</strong><small>Version {row.version} · {(row.size / 1024).toFixed(1)} KiB · {dateLabel(row.createdAt)}</small><small className="hash" title={row.hash}>SHA-256 {row.hash.slice(0,12)}…</small></span>
          <div className="inline-actions">
            {!row.deletedAt && /\.(png|jpe?g|webp)$/i.test(row.name) && <button className="icon-button" aria-label={'Preview ' + row.name} onClick={() => setPreview(row)}><Eye size={17} /></button>}
            {!row.deletedAt && <a className="icon-button" aria-label={'Download ' + row.name} href={apiUrl('files/' + row.id)}><Download size={17} /></a>}
            {project && !row.deletedAt && /\.(png|jpe?g|webp)$/i.test(row.name) && <button className="button" disabled={busy} onClick={() => void setCover(row)}>{project.coverFileId === row.id ? 'Remove cover' : 'Set as cover'}</button>}
            {owner && (row.deletedAt
              ? <button className="icon-button" aria-label={'Restore ' + row.name} disabled={busy} onClick={() => void change(row,true)}><RotateCcw size={17} /></button>
              : <button className="icon-button" aria-label={'Trash ' + row.name} disabled={busy} onClick={() => setTrash(row)}><Trash2 size={17} /></button>)}
          </div>
        </li>)}</ul> : <Empty>{showTrash ? 'Trash is empty.' : 'No matching attachments.'}</Empty>}
    </section>
    {preview && <Modal title={preview.name} onClose={() => setPreview(undefined)}><div className="image-preview"><img src={apiUrl('files/' + preview.id + '?preview=1')} alt={preview.name} /></div></Modal>}
    {trash && <Modal title="Move attachment to trash?" onClose={() => setTrash(undefined)}><div className="editor"><p>{trash.name} can be restored from Trash by an owner.</p><div className="form-actions"><button className="button" onClick={() => setTrash(undefined)}>Cancel</button><button className="button primary" disabled={busy} onClick={() => void change(trash,false)}>Move to trash</button></div></div></Modal>}
  </div>;
}
