import { useContext, useEffect, useState, type FormEvent } from 'react';
import { Download, Eye, File, RotateCcw, Search, Send, Trash2, Upload } from 'lucide-react';
import { apiUrl, api, dateLabel, errorText, label, patch, post, uploadPath, type Attachment, type Model, type WorkRecord, type Workspace } from './api';
import { Empty, Feedback, FileInput, Modal } from './ui';
import { ModelPreview } from './model-preview';
import { canShare, HasApplications, Sent, SharedPicker } from './shared-files';

const supported = '.stl,.3mf,.obj,.step,.stp,.blend,.pdf,.jpg,.jpeg,.png,.webp,.txt,.csv,.zip,.kicad_pcb,.kicad_sch,.ino,.scad,.fcstd';
export const modelFormats = '.stl,.3mf,.obj,.step,.stp';
const libraryFormats = modelFormats+',.blend,.scad,.fcstd,.png,.jpg,.jpeg,.webp';
const origins: Record<string,string> = { photos:'Shared photo',bom:'Needed part',component_specs:'Component specification' };
const raster = /\.(png|jpe?g|webp)$/i;

export function FileManager({ target, id, data, owner = true, canUpload = true, record, refreshRecord, model, refreshModel }: {
  target?: string; id?: string; data?: Workspace; owner?: boolean; canUpload?: boolean; record?: WorkRecord; refreshRecord?: () => Promise<void>;
  model?: Model; refreshModel?: () => Promise<void>;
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
  const [sent, setSent] = useState('');
  const hasApplications = useContext(HasApplications);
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

  async function bring(name: string) {
    setError('');setNotice('');setSent('');
    const saved = await post<Attachment>('files/import',{ target:target ?? category,id:id ?? link,name });
    setFresh(value => value + 1);
    setNotice(saved.name + ' · version ' + saved.version + ' is available.');
  }

  async function send(row: Attachment) {
    setBusy(true);setError('');setNotice('');setSent('');
    try { setSent((await post<{ name: string }>('files/' + row.id + '/share')).name); }
    catch (error) { setError(errorText(error)); }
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
      if (refreshModel) await refreshModel();
      setNotice(row.name + (restore ? ' restored.' : ' moved to trash.'));
    } catch (error) { setError(errorText(error)); setTrash(undefined); }
    finally { setBusy(false); }
  }

  async function setPicture(row: Attachment) {
    if (!record || !refreshRecord) return;
    setBusy(true);setError('');setNotice('');
    try {
      const coverFileId = record.coverFileId === row.id ? null : row.id;
      await patch(target + '/' + record.id,{ coverFileId,updatedAt:record.updatedAt });
      await refreshRecord();
      setNotice(coverFileId ? 'Picture saved.' : 'Picture removed.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  async function setModelThumbnail(row: Attachment) {
    if (!model || !refreshModel) return;
    setBusy(true);setError('');setNotice('');
    try {
      const thumbnailId = model.thumbnailId === row.id ? null : row.id;
      await patch('models/'+model.id,{ thumbnailId,updatedAt:model.updatedAt });
      await refreshModel();
      setNotice(thumbnailId ? 'Model thumbnail saved.' : 'Model thumbnail removed.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  async function saveModelPreview(image: File) {
    if (!model || !refreshModel) return;
    const saved = await api<Attachment>(uploadPath('models',model.id,image),{ method:'POST',file:image });
    setFresh(value => value + 1);
    await patch('models/'+model.id,{ thumbnailId:saved.id,updatedAt:model.updatedAt });
    await refreshModel();
    setPreview(undefined);
    setNotice('Model thumbnail saved.');
  }

  return <div className="file-manager">
    {!target && <div className="page-heading"><div><h1>Files</h1><p>Versioned attachments for your projects, parts and prints.</p></div></div>}
    <Feedback error={error}>{notice}</Feedback>
    {sent && <Sent name={sent} />}
    {canUpload && <form className="file-upload panel" onSubmit={upload}>
      {!target && <div className="form-grid">
        <label className="field">Link to<select value={category} onChange={event => { setCategory(event.target.value);setLink(''); }}><option value="projects">Project</option><option value="inventory">Inventory part</option><option value="prints">Print job</option></select></label>
        <label className="field">Record<select required value={link} onChange={event => setLink(event.target.value)}><option value="">Choose…</option>{choices.map(row => <option key={row.id} value={row.id}>{label(row)}</option>)}</select></label>
      </div>}
      <div className="upload-controls">
        <FileInput key={key} label={target === 'requests' ? 'Choose a model file' : target === 'models' ? 'Choose a model or thumbnail' : 'Choose an attachment'} onChange={setFile} accept={target === 'requests' ? modelFormats : target === 'models' ? libraryFormats : supported} disabled={busy} />
        <button className="button primary" disabled={busy || !file || (!id && !link)}><Upload size={16} />{busy ? 'Uploading…' : 'Upload'}</button>
      </div>
      {owner && <SharedPicker action="Add" disabled={busy || (!id && !link)} pick={bring} />}
      <small className="muted-text">Up to 20 MiB per file.</small>
    </form>}
    {Boolean(files?.length) && <div className="toolbar">
      <label className="filter-search"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search attachments" placeholder="Search files" /></label>
      {owner && <button className="button" aria-pressed={showTrash} onClick={() => setShowTrash(value => !value)}><Trash2 size={15} />{showTrash ? 'Show active files' : 'Trash'}</button>}
    </div>}
    <section className="panel">
      {!files && !error ? <p className="loading" role="status">Loading attachments…</p>
        : rows?.length ? <ul className="attachment-list">{rows.map(row => <li key={row.id}>
          {raster.test(row.name) && !row.deletedAt ? <img className="file-thumb" alt="" loading="lazy" src={apiUrl('files/' + row.id + '?preview=1')} /> : <File size={18} />}<span className="row-copy"><strong>{row.name}</strong><small>{!target && origins[row.target] && origins[row.target] + ' · '}Version {row.version} · {(row.size / 1024).toFixed(1)} KiB · {dateLabel(row.createdAt)}</small><small className="hash" title={row.hash}>SHA-256 {row.hash.slice(0,12)}…</small>{!!row.identicalModels?.length && <small>Identical file in {row.identicalModels.map(record => record.name).join(', ')}</small>}</span>
          <div className="inline-actions">
            {!row.deletedAt && (raster.test(row.name) || (row.target === 'models' && /\.stl$/i.test(row.name))) && <button className="icon-button" aria-label={'Preview ' + row.name} onClick={() => setPreview(row)}><Eye size={17} /></button>}
            {owner && hasApplications && !row.deletedAt && canShare(row.name) && <button className="icon-button" aria-label={'Send ' + row.name + ' to FreeCAD and Bambu Studio'} title="Send to FreeCAD and Bambu Studio" disabled={busy} onClick={() => void send(row)}><Send size={17} /></button>}
            {!row.deletedAt && <a className="icon-button" aria-label={'Download ' + row.name} href={apiUrl('files/' + row.id)}><Download size={17} /></a>}
            {record && !row.deletedAt && raster.test(row.name) && <button className="button" disabled={busy} onClick={() => void setPicture(row)}>{record.coverFileId === row.id ? 'Remove picture' : 'Use as picture'}</button>}
            {model && !row.deletedAt && raster.test(row.name) && <button className="button" disabled={busy} onClick={() => void setModelThumbnail(row)}>{model.thumbnailId === row.id ? 'Remove thumbnail' : 'Use as thumbnail'}</button>}
            {owner && (row.deletedAt
              ? <button className="icon-button" aria-label={'Restore ' + row.name} disabled={busy} onClick={() => void change(row,true)}><RotateCcw size={17} /></button>
              : <button className="icon-button" aria-label={'Trash ' + row.name} disabled={busy} onClick={() => setTrash(row)}><Trash2 size={17} /></button>)}
          </div>
        </li>)}</ul> : <Empty>{showTrash ? 'Trash is empty.' : query ? 'No matching attachments.' : 'No attachments yet.'}</Empty>}
    </section>
    {preview && (raster.test(preview.name) ?
      <Modal title={preview.name} onClose={() => setPreview(undefined)}><div className="image-preview"><img src={apiUrl('files/' + preview.id + '?preview=1')} alt={preview.name} /></div></Modal> :
      <ModelPreview key={preview.id} file={preview} close={() => setPreview(undefined)} saveThumbnail={model && refreshModel ? saveModelPreview : undefined} />)}
    {trash && <Modal title="Move attachment to trash?" onClose={() => setTrash(undefined)}><div className="editor"><p>{trash.name} can be restored from Trash by an owner.</p><div className="form-actions"><button className="button" onClick={() => setTrash(undefined)}>Cancel</button><button className="button primary" disabled={busy} onClick={() => void change(trash,false)}>Move to trash</button></div></div></Modal>}
  </div>;
}
