import { useState } from 'react';
import { Box, Download, Plus, Search } from 'lucide-react';
import { apiUrl, patch, post, type Model, type Values } from './api';
import { input, link, notes } from './fields';
import { FileManager } from './files';
import { BuildPicture } from './pictures';
import { Empty, ExternalLink, Form, Modal } from './ui';

export function ModelLibrary({ models,refresh,planPrint }: { models:Model[]; refresh:() => Promise<void>; planPrint:(model:Model) => void }) {
  const [query,setQuery] = useState('');
  const [collection,setCollection] = useState('');
  const [tag,setTag] = useState('');
  const [selected,setSelected] = useState<string>();
  const [editing,setEditing] = useState(false);
  const model = models.find(row => row.id === selected);
  const names = (key:'tags'|'collections') => {
    const seen = new Map<string,string>();
    for (const row of models) for (const name of row[key]) seen.set(name.toLowerCase(),name);
    return [...seen.values()].sort((a,b) => a.localeCompare(b,'en-GB'));
  };
  const visible = models.filter(row =>
    (!tag || row.tags.some(label => label.toLowerCase() === tag.toLowerCase())) &&
    (!collection || row.collections.some(label => label.toLowerCase() === collection.toLowerCase())) &&
    [row.name,row.description,row.sourceUrl,row.licence,...row.tags,...row.collections].some(value => value.toLowerCase().includes(query.trim().toLowerCase())));
  const selectModel = (id:string) => { setSelected(id);setEditing(false); };
  const close = () => { setSelected(undefined);setEditing(false); };

  return <>
    <div className="page-heading">
      <div><h1>Model library</h1><p>Keep model files, sources and licences together.</p></div>
      <div className="heading-actions">
        <a className="button" href={apiUrl('csv/models')}><Download size={16} /> Export CSV</a>
        <button className="button primary" onClick={() => { setSelected(undefined);setEditing(true); }}><Plus size={17} />New model</button>
      </div>
    </div>
    <div className="toolbar">
      <label className="filter-search"><Search size={16} /><input aria-label="Search models" placeholder="Search models" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="filter-select"><select aria-label="Filter by collection" value={collection} onChange={event => setCollection(event.target.value)}>
        <option value="">All collections</option>{names('collections').map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label className="filter-select"><select aria-label="Filter by tag" value={tag} onChange={event => setTag(event.target.value)}>
        <option value="">All tags</option>{names('tags').map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div>
    {visible.length ? <div className="cards">{visible.map(row => <button type="button" className="panel model-card" key={row.id}
      aria-label={'Open '+row.name} onClick={() => selectModel(row.id)}>
      <div className="model-thumbnail">{row.thumbnailId ? <img src={apiUrl('files/'+row.thumbnailId+'?preview=1')} alt="" loading="lazy" /> : <Box size={33} aria-hidden="true" />}</div>
      <div className="model-card-body"><strong>{row.name}</strong>{row.collections.length > 0 && <small>{row.collections.join(' · ')}</small>}</div>
    </button>)}</div> : <section className="panel"><Empty picture={!models.length && <BuildPicture category="CAD and Blender" />}>{models.length ? 'No models match these filters.' : 'Add a model to organise its files, source and licence.'}</Empty></section>}
    {editing ? <ModelEditor key={model?.id ?? 'new'} model={model} models={models} close={() => setEditing(false)} saved={async record => {
      await refresh();
      selectModel(record.id);
    }} /> : model && <Modal title={model.name} onClose={close} wide>
      <div className="detail-body">
        <div className="detail-top"><div className="inline-actions">
          <button className="button" onClick={() => setEditing(true)}>Edit model</button>
          <button className="button primary" onClick={() => { close();planPrint(model); }}>Use in print job</button>
        </div></div>
        <div className="model-overview">
          {model.thumbnailId && <div className="model-thumbnail"><img src={apiUrl('files/'+model.thumbnailId+'?preview=1')} alt={'Thumbnail for '+model.name} /></div>}
          <div className="model-info">
            {model.description && <p>{model.description}</p>}
            <dl className="record-facts">
              {model.sourceUrl && <div><dt>Source</dt><dd><ExternalLink url={model.sourceUrl}>Open model source</ExternalLink></dd></div>}
              {model.licence && <div><dt>Licence</dt><dd>{model.licence}</dd></div>}
              {model.parentId && <div><dt>Remixed from</dt><dd><button className="text-action" onClick={() => selectModel(model.parentId!)}>{models.find(row => row.id === model.parentId)?.name}</button></dd></div>}
              {model.collections.length > 0 && <div><dt>Collections</dt><dd>{model.collections.join(' · ')}</dd></div>}
              {model.tags.length > 0 && <div><dt>Tags</dt><dd>{model.tags.join(' · ')}</dd></div>}
            </dl>
          </div>
        </div>
        <FileManager key={model.id} target="models" id={model.id} model={model} refreshModel={refresh} />
      </div>
    </Modal>}
  </>;
}

function ModelEditor({ model,models,close,saved }: {
  model?:Model; models:Model[]; close:() => void; saved:(model:Model) => Promise<void>;
}) {
  const fields = [
    input('name','Model name',{ required:true,wide:true }),
    input('sourceUrl','Source URL',{ kind:'url' }),input('licence','Licence'),
    { ...notes('tags','Tags'),help:'Separate tags with commas.' },
    { ...notes('collections','Collections'),help:'Separate collection names with commas.' },
    link('parentId','Remixed from',models.filter(row => row.id !== model?.id).map(row => ({ value:row.id,label:row.name }))),
    notes('description','Description'),
  ];
  const initial = model && { ...model,tags:model.tags.join(', '),collections:model.collections.join(', ') };
  const split = (value:Values[string]) => String(value ?? '').split(',').map(label => label.trim()).filter(Boolean);
  return <Modal title={model ? 'Edit model' : 'New model'} onClose={close} wide>
    <Form fields={fields} initial={initial} close={close} submit={model ? 'Save changes' : 'Create model'} save={async values => {
      const input = { ...values,tags:split(values.tags),collections:split(values.collections) };
      const record = model ? await patch<Model>('models/'+model.id,{ ...input,updatedAt:model.updatedAt }) : await post<Model>('models',input);
      await saved(record);
    }} />
  </Modal>;
}
