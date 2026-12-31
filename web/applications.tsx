import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, Link2, Maximize, Undo2, X } from 'lucide-react';
import { api, errorText, label, patch, post, type DesktopApp, type OnshapeLink, type WorkRecord, type Workspace } from './api';
import { drawings, type DrawingName } from './drawings';
import { input } from './fields';
import { BuildPicture } from './pictures';
import { Empty, ExternalLink, Feedback, Form, Modal, Pill } from './ui';

const served: Record<string,{ drawing: DrawingName; use: string; browser?: boolean }> = {
  freecad:{ drawing:'gear',use:'Design parts with exact sizes.' },
  bambustudio:{ drawing:'boat',use:'Slice models, send prints and watch the printer.',browser:true },
};
const opened = () => new URLSearchParams(location.hash.split('?')[1]).get('open') ?? '';

function Application({ name,drawing,use,children }: { name: string; drawing: DrawingName; use: string; children: ReactNode }) {
  return <section className="panel application" aria-label={name}>
    <span className={'application-picture ' + drawings[drawing].tint}><BuildPicture drawing={drawing} done={1} total={1} /></span>
    <div className="application-copy"><h2>{name}</h2><p>{use}</p>{children}</div>
  </section>;
}

/** The applications on the server, checked often while one is starting or stopping. */
function useDesktops() {
  const [apps,setApps] = useState<DesktopApp[]>();
  const [error,setError] = useState('');
  const load = useCallback(() => api<DesktopApp[]>('applications').then(value => { setApps(value);setError(''); }).catch(failure => setError(errorText(failure))),[]);
  const moving = Boolean(error) || apps?.some(app => ['starting','stopping'].includes(app.state));
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(),moving ? 1500 : 20_000);
    return () => clearInterval(timer);
  },[load,moving]);
  const act = useCallback(async (id: string,step: 'start' | 'stop') => {
    const app = await post<DesktopApp>('applications/' + id + '/' + step);
    setApps(rows => rows?.map(row => row.id === id ? app : row));
  },[]);
  return { apps,error,act };
}

function StopDesktop({ name,close,stop }: { name: string; close: () => void; stop: () => Promise<void> }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(),[]);
  return <Modal title={'Stop ' + name + '?'} onClose={close}><div className="detail-body">
    <Feedback error={error} />
    <p>Save your work first. Anything you have not saved will be lost.</p>
    <div className="form-actions"><button ref={keep} className="button" disabled={busy} onClick={close}>Keep it running</button>
      <button className="button danger" disabled={busy} onClick={() => { setBusy(true);stop().then(close).catch(failure => { setError(errorText(failure));setBusy(false); }); }}>Stop {name}</button></div>
  </div></Modal>;
}

/** Fills the window with one application. Leaving does not stop it, so work carries on where it was. */
function Desktop({ app,start,leave,stop,problem }: { app: DesktopApp; start: () => void; leave: () => void; stop: () => void; problem: string }) {
  const [address,setAddress] = useState('');
  const [error,setError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [returning,setReturning] = useState(false);
  const { id,state } = app;
  function goBack() {
    setReturning(true);setError('');
    post('applications/' + id + '/return').catch(failure => setError(errorText(failure))).finally(() => setTimeout(() => { setReturning(false);frame.current?.focus(); },1500));
  }
  useEffect(() => {
    if (state !== 'ready') { setAddress('');return; }
    let current = true;
    setError('');
    post<{ url: string }>('applications/' + id + '/open').then(({ url }) => { if (current) setAddress(url); }).catch(failure => { if (current) setError(errorText(failure)); });
    return () => { current = false; };
  },[id,state]);
  return <div className="desktop" ref={area}>
    <header><button className="button" onClick={leave}><ArrowLeft size={16} /> MakerHub</button><h1>{app.name}</h1>
      <div>{address && served[id].browser && <button className="button" aria-label="Close web page" title={'Close Firefox and go back to ' + app.name} disabled={returning} onClick={goBack}><Undo2 size={16} /><span>Close web page</span></button>}
        {address && <button className="button" aria-label="Full screen" title="Full screen" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : area.current?.requestFullscreen())}><Maximize size={16} /></button>}
        {['ready','starting'].includes(state) && <button className="button" onClick={stop}>Stop</button>}</div></header>
    {address && error && <Feedback error={error} />}
    {address ? <iframe ref={frame} title={app.name} src={address} allow="autoplay; clipboard-read; clipboard-write; fullscreen" onLoad={() => frame.current?.focus()} />
      : <div className="desktop-wait"><BuildPicture drawing={served[id].drawing} done={state === 'ready' ? 3 : 1} total={4} />
        <Feedback error={error || problem || (state === 'failed' ? app.problem : '')} />
        {state === 'starting' && <p role="status">Starting {app.name}. The first time takes a few minutes, because it has to be downloaded.</p>}
        {state === 'ready' && !error && <p role="status">Opening {app.name}…</p>}
        {state === 'stopping' && <p role="status">Stopping {app.name}…</p>}
        {state === 'stopped' && <p>{app.name} is not running.</p>}
        {['stopped','failed'].includes(state) && <button className="button primary" onClick={start}>{state === 'failed' ? 'Try again' : 'Start ' + app.name}</button>}</div>}
  </div>;
}

export function Applications({ data,openProject,openModels }: { data: Workspace; openProject: (row: WorkRecord) => void; openModels: () => void }) {
  const linked = data.projects.filter(row => row.status !== 'Archived' && row.onshape?.length);
  const { apps,error,act } = useDesktops();
  const [shown,setShown] = useState(opened);
  const [stopping,setStopping] = useState<DesktopApp>();
  const [problem,setProblem] = useState('');
  useEffect(() => {
    const change = () => setShown(opened());
    window.addEventListener('hashchange',change);
    return () => window.removeEventListener('hashchange',change);
  },[]);
  const start = (id: string) => { setProblem('');act(id,'start').catch(failure => setProblem(errorText(failure))); };
  const show = (id: string) => { location.hash = 'applications' + (id && '?open=' + id); };
  const current = apps?.find(app => app.id === shown);
  const confirm = stopping && <StopDesktop name={stopping.name} close={() => setStopping(undefined)} stop={async () => { await act(stopping.id,'stop');show(''); }} />;
  if (current) return <><Desktop app={current} start={() => start(current.id)} leave={() => show('')} stop={() => setStopping(current)} problem={problem || error} />{confirm}</>;
  return <>
    <div className="page-heading"><div><h1>Applications</h1><p>The tools you design and slice with.</p></div></div>
    <Feedback error={problem || error} />
    {confirm}
    <div className="application-grid">
      {apps?.map(app => <Application key={app.id} name={app.name} {...served[app.id]}>
        {app.state === 'unavailable' ? <p className="muted-text">This runs on your home server. Update MakerHub there to set it up.</p>
          : <><div className="application-state"><Pill status={{ ready:'Running',starting:'Starting',stopping:'Stopping',failed:'Problem',stopped:'Not running' }[app.state]} /></div>
            {app.problem && <p>{app.problem}</p>}
            <div className="inline-actions"><button className="button primary" disabled={app.state === 'stopping'} onClick={() => { if (['stopped','failed'].includes(app.state)) start(app.id);show(app.id); }}>Open {app.name}</button>
              {['ready','starting'].includes(app.state) && <button className="button" onClick={() => setStopping(app)}>Stop</button>}</div></>}
      </Application>)}
      <Application name="Onshape" drawing="cube" use="Design in the browser with nothing to install.">
        <div className="inline-actions"><a className="button primary" href="https://cad.onshape.com/documents" target="_blank" rel="noopener noreferrer">Open Onshape <ArrowUpRight size={15} /></a></div>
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
