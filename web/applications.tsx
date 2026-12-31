import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Link2, X } from 'lucide-react';
import { errorText, label, patch, type OnshapeLink, type Settings, type WorkRecord, type Workspace } from './api';
import { drawings, type DrawingName } from './drawings';
import { input } from './fields';
import { BuildPicture } from './pictures';
import { Empty, ExternalLink, Feedback, Form } from './ui';

type Address = keyof NonNullable<Settings['applications']>;
const none = { bambuStudio:'',freecad:'' };
const served: { key: Address; name: string; drawing: DrawingName; use: string }[] = [
  { key:'bambuStudio',name:'Bambu Studio',drawing:'boat',use:'Slice models, send prints and watch the printer.' },
  { key:'freecad',name:'FreeCAD',drawing:'gear',use:'Design parts with exact sizes.' },
];

function Application({ name,drawing,use,children }: { name: string; drawing: DrawingName; use: string; children: ReactNode }) {
  return <section className="panel application" aria-label={name}>
    <span className={'application-picture ' + drawings[drawing].tint}><BuildPicture drawing={drawing} done={1} total={1} /></span>
    <div className="application-copy"><h2>{name}</h2><p>{use}</p>{children}</div>
  </section>;
}

function OpenLink({ name,url }: { name: string; url: string }) {
  return <a className="button primary" href={url} target="_blank" rel="noopener noreferrer">Open {name} <ArrowUpRight size={15} /></a>;
}

function Served({ app,settings,saved }: { app: typeof served[number]; settings: Settings; saved: () => Promise<void> }) {
  const [editing,setEditing] = useState(false);
  const addresses = { ...none,...settings.applications };
  const url = addresses[app.key];
  return <Application {...app}>
    {editing ? <Form fields={[input('address','Address',{ kind:'url',wide:true,help:'The private address you open it at. Leave it empty to remove it.' })]} initial={{ address:url }}
      submit="Save address" close={() => setEditing(false)} save={async values => {
        await patch('settings',{ applications:{ ...addresses,[app.key]:values.address } });
        await saved();setEditing(false);
      }} />
      : <>{!url && <p className="muted-text">No address saved. Add it once this runs on your server.</p>}
        <div className="inline-actions">{url && <OpenLink name={app.name} url={url} />}<button className="button" onClick={() => setEditing(true)}>{url ? 'Change address' : 'Add address'}</button></div></>}
  </Application>;
}

export function Applications({ data,saved,openProject,openModels }: { data: Workspace; saved: () => Promise<void>; openProject: (row: WorkRecord) => void; openModels: () => void }) {
  const linked = data.projects.filter(row => row.status !== 'Archived' && row.onshape?.length);
  return <>
    <div className="page-heading"><div><h1>Applications</h1><p>The tools you design and slice with.</p></div></div>
    <div className="application-grid">
      {served.map(app => <Served key={app.key} app={app} settings={data.settings} saved={saved} />)}
      <Application name="Onshape" drawing="cube" use="Design in the browser with nothing to install.">
        <div className="inline-actions"><OpenLink name="Onshape" url="https://cad.onshape.com/documents" /></div>
        {linked.length ? <ul className="onshape-list">{linked.flatMap(row => row.onshape!.map(({ name,url }) => <li key={row.id + url}><ExternalLink url={url}>{name}</ExternalLink><button className="text-action" onClick={() => openProject(row)}>{label(row)}</button></li>))}</ul>
          : <p className="muted-text">Link documents from a project’s Plan tab and they appear here.</p>}
      </Application>
      <Application name="Blender" drawing="plant" use="Sculpt and shape freeform models.">
        <p className="muted-text">Blender runs on your Mac, so open it there. This website cannot start it for you.</p>
        <div className="inline-actions"><button className="button" onClick={openModels}>Open model library</button></div>
      </Application>
    </div>
  </>;
}

const linkFields = [input('name','Document name',{ required:true }),input('url','Onshape link',{ kind:'url',required:true,help:'Copy the address from the document’s browser tab.' })];

export function OnshapeDocuments({ project,refresh }: { project: WorkRecord; refresh: () => Promise<void> }) {
  const [adding,setAdding] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const links = project.onshape ?? [];
  const save = async (onshape: OnshapeLink[]) => { await patch('projects/' + project.id,{ onshape,updatedAt:project.updatedAt });await refresh(); };
  return <section className="panel inset" aria-label="Onshape documents">
    <div className="inline-actions"><h3>Onshape documents</h3>{!adding && links.length < 20 && <button className="button" onClick={() => setAdding(true)}><Link2 size={15} /> Link a document</button>}</div>
    <Feedback error={error} />
    {links.length > 0 ? <ul className="onshape-list">{links.map(({ name,url }) => <li key={url}><ExternalLink url={url}>{name}</ExternalLink>
      <button className="icon-button" aria-label={'Unlink ' + name} title="Unlink" disabled={busy} onClick={() => {
        setBusy(true);setError('');
        save(links.filter(link => link.url !== url)).catch(failure => setError(errorText(failure))).finally(() => setBusy(false));
      }}><X size={16} /></button></li>)}</ul>
      : !adding && <Empty>Link a document to open it from here.</Empty>}
    {adding && <Form fields={linkFields} submit="Save link" close={() => setAdding(false)} save={async values => {
      await save([...links,{ name:String(values.name),url:String(values.url) }]);
      setAdding(false);
    }} />}
  </section>;
}
