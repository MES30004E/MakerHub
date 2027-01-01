import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AppWindow, ArrowDown, ArrowRight, ArrowUpRight, Box, Boxes, ChevronDown, CircleHelp, ClipboardList, FolderKanban,
  HardDrive, House, Inbox, KeyRound, Layers3, Link2, ListChecks, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Printer, Search, Settings2,
  ShoppingBag, ScanText, Sun, Wrench, X,
  ImagePlus,
} from 'lucide-react';
import { Applications } from './applications';
import { api, ApiError, cash, collections, dateLabel, errorText, exactCash, label, num, patch, post, str, type Actor, type Collection, type Model, type Section, type Session, type Settings, type Values, type WorkRecord, type WorkshopSummary, type Workspace } from './api';
import { CollectionPage, FieldSummary, ReceiveButton, StockHistory, type AddRecord, type OpenRecord } from './collections';
import { count, fields, labels, notes, select, singular, startingValues } from './fields';
import { FileManager } from './files';
import { FilamentStock, PrintFilament } from './filament';
import { suggestDrawing } from './drawings';
import { GuestPage, guestRoute } from './guest';
import { GoogleButton, GoogleReturn, googleReturn, openGoogle, type GoogleResult } from './google-sign-in';
import { ModelLibrary } from './model-library';
import { Overview, spentOn } from './overview';
import { ForgotPassword, ResetEmailPassword, SignInSettings, canUsePasskeys, usePasskey } from './account-security';
import { BuildPicture, Meter, PartPicture, PrintPicture, ProjectCover, RecordPicture, Spool, projectTasks, spoolOf } from './pictures';
import { PictureEditor } from './picture-editor';
import { RequestLink } from './request-link';
import { ProjectContext } from './project-context';
import { PurchaseAssistant } from './purchase-assistant';
import { SupplierOffers } from './supplier-offers';
import { PurchaseSplit } from './purchase-split';
import { AccountAlerts, NotificationSettings, useNotificationSync } from './notifications';
import { Tour } from './tour';
import { NewRequest, RequestsPage, RequestView } from './requests';
import { RequesterLogin, RequesterProfile } from './requester-account';
import { CsvImport, SettingsPage } from './settings';
import { HasApplications } from './shared-files';
import { SlicerImport } from './slicer-import';
import { CostBreakdown, Empty, Feedback, Form, Modal, Pill } from './ui';
import { NewWorkspace, WorkspaceAdministration, WorkspaceLinks, WorkspaceMenu } from './workshops';
import './style.css';

const nav = [
  { id:'overview', title:'Overview', icon:House, group:'Plan' },
  { id:'projects', title:'Projects', icon:FolderKanban, group:'Plan' },
  { id:'tasks', title:'Tasks', icon:ClipboardList, group:'Plan' },
  { id:'requests', title:'Print requests', icon:Inbox, group:'Printing' },
  { id:'prints', title:'Print queue', icon:Printer, group:'Printing' },
  { id:'models', title:'Model library', icon:Box, group:'Printing' },
  { id:'applications', title:'Applications', icon:AppWindow, group:'Printing' },
  { id:'inventory', title:'Inventory', icon:Boxes, group:'Parts' },
  { id:'bom', title:'Bill of materials', icon:Layers3, group:'Parts' },
  { id:'purchases', title:'Purchases', icon:ShoppingBag, group:'Parts' },
  { id:'purchase-assistant', title:'Shopping assistant', icon:ScanText, group:'Parts' },
  { id:'files', title:'Files', icon:HardDrive, group:'Manage' },
  { id:'settings', title:'Settings', icon:Settings2, group:'Manage' },
] as const;

type DialogState =
  | { type:'edit'; kind:Collection; id?:string; defaults?:Values }
  | { type:'record'; kind:Collection; id:string }
  | { type:'stock'; itemId:string; bomId?:string; back?:{ kind:Collection; id:string } }
  | { type:'csv'; kind:Collection }
  | { type:'request'; row:WorkRecord }
  | { type:'new-request' | 'search' | 'quick-add' | 'new-workspace' | 'requester-profile' };

function loadPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function savePreference(key: string,value: string) {
  try { localStorage.setItem(key,value); } catch { /* Use the in-memory view when storage is unavailable. */ }
}

function Brand({ name = 'MakerHub' }: { name?: string }) {
  return <span className="brand"><span className="brand-icon"><Layers3 size={21} strokeWidth={2.25} /></span><strong>{name}</strong></span>;
}

function PublicHeader({ theme, toggleTheme, requestsHref }: { theme: string; toggleTheme: () => void; requestsHref?: string }) {
  return <div className="login-header"><Brand /><div className="login-header-actions">
    {requestsHref && <a className="button" href={requestsHref}><ListChecks size={16} />My requests</a>}
    <button className="icon-button" onClick={toggleTheme} aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'}>{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
  </div></div>;
}

function Login({ demo, requesterAuth, passkeys, google, emailRecovery, googleError, signed, theme, toggleTheme }: { demo: boolean; requesterAuth?:boolean; passkeys?:boolean; google?:boolean; emailRecovery?:boolean; googleError?:string; signed: (session: Session) => void; theme: string; toggleTheme: () => void }) {
  const [error,setError] = useState(googleError ?? '');
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const invite = params.get('invite') ?? undefined;
  const [requester,setRequester] = useState(() => location.hash.startsWith('#requester'));
  const [busy,setBusy] = useState(false);
  const [forgot,setForgot] = useState(false);
  const [username,setUsername] = useState('');
  const [remember,setRemember] = useState(true);
  async function signIn(attempt: () => Promise<Session | void>) {
    setBusy(true);setError('');
    try {
      const session = await attempt();
      if (session) signed(session);
    }
    catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }
  return <main className="login-page">
    <PublicHeader theme={theme} toggleTheme={toggleTheme} />
    <div className="login-layout">
      <section className="login-feature"><div className="feature-content"><Wrench size={32} /><h1>Your workshop, <br />in order.</h1><p>Plan projects, track stock and manage print requests in one private workspace.</p></div><div className="feature-scene" aria-hidden="true"><BuildPicture category="3D printing" done={11} total={16} /></div></section>
      {requester ? <RequesterLogin invite={invite} failed={params.has('error')} resume={params.get('resume') === '1'} signed={signed} close={() => {
        history.replaceState(null,'',location.pathname+location.search);
        setRequester(false);
      }} /> : forgot ? <ForgotPassword username={username} remember={remember} emailRecovery={emailRecovery} signed={signed} close={() => setForgot(false)} />
        : <section className="login-form panel"><h2>Sign in</h2><p>Use your workshop account.</p>{demo && <div className="demo-banner">Local demo · synthetic records and isolated test accounts.</div>}
        <form onSubmit={event => {
          event.preventDefault();
          const password = new FormData(event.currentTarget).get('password');
          void signIn(() => post<Session>('session',{ username,password,remember }));
        }}><Feedback error={error} /><label className="field">Username<input required name="username" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} /></label>
          <label className="field">Password<input required name="password" type="password" autoComplete="current-password" /></label>
          <label className="check-field"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />Keep me signed in on this device</label>
          <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {passkeys && canUsePasskeys() && <button type="button" className="button" disabled={busy} onClick={() => void signIn(() => usePasskey<Session>('session/passkey',{ remember }))}><KeyRound size={16} />Sign in with a passkey</button>}
          {google && <GoogleButton disabled={busy} onClick={() => void signIn(() => openGoogle('session/google',{ remember }))} />}
        </form>
        <button className="text-action" onClick={() => setForgot(true)}>{emailRecovery ? 'Forgot your username or password?' : 'Forgot your password?'}</button>
        {requesterAuth && <button className="text-action requester-switch" onClick={() => setRequester(true)}>Requester account</button>}
        <p className="login-help">Want something printed? Open the request link the workshop sent you. You do not need an account.</p>
      </section>}
    </div>
  </main>;
}

function sectionFromHash(): Section {
  const value = location.hash.slice(1).split('?')[0];
  return nav.find(item => item.id === value)?.id ?? 'overview';
}

async function loadWorkspace(signal?: AbortSignal): Promise<Workspace> {
  const [lists,requests,settings,models] = await Promise.all([
    Promise.all(collections.map(async kind => [kind,await api<WorkRecord[]>(kind,{ signal })] as const)),
    api<WorkRecord[]>('requests',{ signal }),api<Settings>('settings',{ signal }),api<Model[]>('models',{ signal }),
  ]);
  return { ...Object.fromEntries(lists) as Record<Collection,WorkRecord[]>, requests,settings,models };
}

function Root() {
  const [theme,setTheme] = useState(() => loadPreference('makerhub-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [guest,setGuest] = useState(guestRoute);
  const [emailReset,setEmailReset] = useState(emailResetToken);
  const [google,setGoogle] = useState(googleReturn);
  const [googleResult,setGoogleResult] = useState<GoogleResult>();
  const finishGoogle = useCallback((result: GoogleResult) => {
    setGoogleResult(result);
    setGoogle(null);
    if (!result.link && !result.error) savePreference('makerhub-session-changed',crypto.randomUUID());
  },[]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    savePreference('makerhub-theme',theme);
  }, [theme]);
  useEffect(() => {
    const change = () => { setGuest(guestRoute());setEmailReset(emailResetToken()); };
    window.addEventListener('hashchange',change);
    return () => window.removeEventListener('hashchange',change);
  },[]);
  useEffect(() => {
    // A friend who adds this to a home screen gets their requests, not the workshop's sign-in. Other workspaces keep the page's own address.
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]') ?? document.head.appendChild(Object.assign(document.createElement('link'),{ rel:'manifest' }));
    if (new URLSearchParams(location.search).has('workspace')) link.remove();
    else link.href = guest ? '/requests.webmanifest' : '/manifest.webmanifest';
  },[guest]);
  const toggleTheme = () => setTheme(value => value === 'dark' ? 'light' : 'dark');
  if (emailReset !== null) return <main className="login-page"><PublicHeader theme={theme} toggleTheme={toggleTheme} />
    <div className="email-reset"><ResetEmailPassword token={emailReset} close={() => { history.replaceState(null,'','/');setEmailReset(null); }} /></div>
  </main>;
  if (google) return <main className="shell-loading"><Brand /><GoogleReturn result={google} done={finishGoogle} /></main>;
  if (guest) return <main className="login-page">
    <GuestPage route={guest} moved={() => setGuest(guestRoute())} header={requestsHref => <PublicHeader theme={theme} toggleTheme={toggleTheme} requestsHref={requestsHref} />} />
  </main>;
  return <App theme={theme} toggleTheme={toggleTheme} googleResult={googleResult} />;
}

function emailResetToken() {
  const [page,query] = location.hash.slice(1).split('?');
  return page === 'reset-email' ? new URLSearchParams(query).get('token') ?? '' : null;
}

function App({ theme, toggleTheme, googleResult }: { theme: string; toggleTheme: () => void; googleResult?:GoogleResult }) {
  const [session,setSession] = useState<Session>();
  const [failure,setFailure] = useState('');
  const sessionRequest = useRef<AbortController | null>(null);
  const sessionChangeKey = 'makerhub-session-changed';
  const recheck = useCallback((clear = false) => {
    sessionRequest.current?.abort();
    const controller = new AbortController();
    sessionRequest.current = controller;
    if (clear) { setSession(undefined);setFailure(''); }
    api<Session>('session',{ signal:controller.signal }).then(value => {
      if (!controller.signal.aborted) { setFailure('');setSession(value); }
    }).catch(error => {
      if (!controller.signal.aborted) { setSession(undefined);setFailure(errorText(error)); }
    });
  },[]);
  const publish = useCallback((value: Session) => {
    sessionRequest.current?.abort();
    setSession(value);
    savePreference(sessionChangeKey,crypto.randomUUID());
  },[]);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === sessionChangeKey) recheck(true); };
    const onFocus = () => { if (document.visibilityState === 'visible') recheck(); };
    const onExpired = () => recheck(true);
    recheck();
    window.addEventListener('storage',onStorage);
    window.addEventListener('focus',onFocus);
    window.addEventListener('makerhub-auth-expired',onExpired);
    document.addEventListener('visibilitychange',onFocus);
    return () => {
      window.removeEventListener('storage',onStorage);
      window.removeEventListener('focus',onFocus);
      window.removeEventListener('makerhub-auth-expired',onExpired);
      document.removeEventListener('visibilitychange',onFocus);
      sessionRequest.current?.abort();
    };
  },[recheck]);
  if (!session) return <main className="shell-loading"><Brand /><Feedback error={failure} />{failure ? <button className="button" onClick={() => recheck(true)}>Try again</button> : <p role="status">Connecting to the workshop…</p>}</main>;
  if (!session.actor) return <Login demo={session.demo} requesterAuth={session.requesterAuth} passkeys={session.passkeys} google={session.google} emailRecovery={session.emailRecovery} googleError={googleResult?.error} signed={publish} theme={theme} toggleTheme={toggleTheme} />;
  const workspaces = session.workspaces ?? [];
  const active = new URLSearchParams(location.search).get('workspace') ?? 'personal';
  const workshop = workspaces.find(item => item.id === active && !item.archivedAt);
  if (!workshop) return <main className="shell-loading"><Brand /><h1>Workspace unavailable</h1>
    <p>Choose an available workspace below or ask its owner for access.</p>
    <WorkspaceLinks workspaces={workspaces} />
    <Feedback error={failure} />
    <button className="button" onClick={() => void api<Session>('session',{ method:'DELETE' })
      .then(publish).catch(err => setFailure(errorText(err)))}>Sign out</button>
  </main>;
  const actor = { ...session.actor, role:workshop.role };
  return <HasApplications value={Boolean(session.applications)}><Workshop key={workshop.id + ':' + actor.role + ':' + actor.username} actor={actor} workspaces={workspaces} workshop={workshop}
    canCreate={session.actor.role === 'owner'} requesterAuth={session.requesterAuth} theme={theme} demo={session.demo} newcomer={Boolean(session.tour)} notifications={Boolean(session.notifications)} toggleTheme={toggleTheme} authChanged={recheck} signedOut={publish} googleResult={googleResult} /></HasApplications>;
}

function Workshop({ actor, demo, newcomer, notifications, theme, toggleTheme, signedOut, authChanged, workshop, workspaces, canCreate, requesterAuth, googleResult }: {
  actor: Actor; workshop: WorkshopSummary; workspaces: WorkshopSummary[]; canCreate: boolean; requesterAuth?:boolean; demo: boolean; newcomer: boolean; notifications: boolean; theme: string; toggleTheme: () => void; signedOut: (session: Session) => void; authChanged: (clear: boolean) => void; googleResult?:GoogleResult;
}) {
  const owner = actor.role === 'owner';
  const [section,setSection] = useState<Section>(owner ? sectionFromHash() : 'requests');
  const [data,setData] = useState<Workspace>();
  const [friendRows,setFriendRows] = useState<WorkRecord[]>();
  const [error,setError] = useState('');
  const [signoutError,setSignoutError] = useState('');
  const [dialog,setDialog] = useState<DialogState>();
  const [collapsed,setCollapsed] = useState(() => loadPreference('makerhub-sidebar') === 'closed');
  const [mobile,setMobile] = useState(false);
  const [workspaceMenu,setWorkspaceMenu] = useState(false);
  const [busyOut,setBusyOut] = useState(false);
  const [touring,setTouring] = useState(newcomer);
  const requestVersion = useRef(0);
  const focusRef = useRef<HTMLElement>(null);
  const go = useCallback((path: Section) => {
    setSection(path);setMobile(false);setWorkspaceMenu(false);
    if (location.hash !== '#' + path) location.hash = path;
    requestAnimationFrame(() => focusRef.current?.focus());
  },[]);
  useEffect(() => {
    if (!owner) return;
    const change = () => { setSection(sectionFromHash());setMobile(false); };
    window.addEventListener('hashchange',change);
    return () => window.removeEventListener('hashchange',change);
  }, [owner]);
  useEffect(() => {
    if (!owner) return;
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault();setDialog({ type:'search' }); }
    };
    window.addEventListener('keydown',shortcut);
    return () => window.removeEventListener('keydown',shortcut);
  },[owner]);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = ++requestVersion.current;
    setError('');
    try {
      if (owner) {
        const result = await loadWorkspace(signal);
        if (version === requestVersion.current && !signal?.aborted) setData(result);
      } else {
        const result = await api<WorkRecord[]>('requests',{ signal });
        if (version === requestVersion.current && !signal?.aborted) setFriendRows(result);
      }
    } catch (error) {
      if (signal?.aborted || version !== requestVersion.current) return;
      if (error instanceof ApiError && [401,403].includes(error.status)) { authChanged(true);return; }
      setError(errorText(error));
    }
  },[owner,authChanged]);
  useNotificationSync(actor.username,notifications,refresh);
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => { controller.abort();requestVersion.current += 1; };
  },[refresh]);
  useEffect(() => { document.title = (data?.settings.brand ?? 'MakerHub') + ' · ' + (owner ? nav.find(item => item.id === section)?.title : 'My print requests'); },[data,owner,section]);

  const create: AddRecord = (kind,defaults) => setDialog({ type:'edit',kind,defaults });
  const open: OpenRecord = (kind,row) => setDialog({ type:'record',kind,id:row.id });
  const edit: OpenRecord = (kind,row) => setDialog({ type:'edit',kind,id:row.id });
  const openRequest = (row: WorkRecord) => setDialog({ type:'request',row });
  const close = () => setDialog(undefined);
  const pendingRequests = (data?.requests ?? []).filter(row => row.status === 'Submitted').length;
  const record = dialog && (dialog.type === 'record' || dialog.type === 'edit') && dialog.id && data ? data[dialog.kind].find(row => row.id === dialog.id) : undefined;
  const startTour = () => { setMobile(false);setTouring(true); };
  const endTour = () => {
    setTouring(false);
    focusRef.current?.focus();
    // If this fails, the tour is simply offered again next time.
    post('session/tour',{}).catch(() => undefined);
  };
  const signOut = async () => {
    setBusyOut(true);setSignoutError('');
    try { signedOut(await api<Session>('session',{ method:'DELETE' })); }
    catch (error) { setSignoutError(errorText(error)); }
    finally { setBusyOut(false); }
  };

  return <div className={'app-shell' + (collapsed && owner ? ' collapsed' : '') + (!owner ? ' friend-shell' : '') + (touring ? ' is-touring' : '')}>
    <a href="#content" className="skip-link" onClick={event => { event.preventDefault();focusRef.current?.focus(); }}>Skip to content</a>
    {owner && <>
      {mobile && <button className="mobile-screen" aria-label="Close navigation" onClick={() => setMobile(false)} />}
      <aside className={'sidebar' + (mobile ? ' mobile-open' : '')}>
        <button className="sidebar-brand" onClick={() => go('overview')} aria-label="Workshop overview"><Brand name={data?.settings.brand} /></button>
        <div className="workspace-box">
          <button className="workspace-picker" aria-expanded={workspaceMenu} aria-label={'Switch workspace, current ' + workshop.name} onClick={() => setWorkspaceMenu(value => !value)}><span className="workspace-avatar"><Wrench size={17} /></span><span><strong>{workshop.name}</strong><small>{demo ? 'Demo workspace' : 'Local workspace'}</small></span><ChevronDown size={16} /></button>
          {workspaceMenu && <WorkspaceMenu workshop={workshop} workspaces={workspaces} canCreate={canCreate}
            settings={() => go('settings')} create={() => { setWorkspaceMenu(false);setDialog({ type:'new-workspace' }); }} />}
        </div>
        <nav aria-label="Workshop">
          {['Plan','Printing','Parts','Manage'].map(group => <div className="nav-group" key={group}><p>{group}</p>
            {nav.filter(item => item.group === group).map(({id,title,icon:Icon}) => <a href={'#' + id} key={id}
              onClick={event => { event.preventDefault();go(id); }} aria-current={section === id ? 'page' : undefined} aria-label={title} title={title}>
              <Icon size={17} /><span>{title}</span>{id === 'requests' && pendingRequests > 0 && <span className="nav-count">{pendingRequests}</span>}
            </a>)}
          </div>)}
        </nav>
        <div className="sidebar-foot"><div><i />{error ? 'Connection issue' : data ? 'Connected' : 'Connecting…'}</div><button
          title="Take the tour" aria-label="Take the tour" className="icon-button tour-start" onClick={startTour}><CircleHelp size={17} /></button><button
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="icon-button desktop-collapse" onClick={() => setCollapsed(value => { savePreference('makerhub-sidebar',value ? 'open' : 'closed');return !value; })}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button></div>
      </aside>
    </>}
    <div className="work-area">
      <header className="topbar">
        <div className="breadcrumb">
          {owner ? <><button className="icon-button mobile-toggle" onClick={() => setMobile(value => !value)} aria-expanded={mobile} aria-label={mobile ? 'Close navigation' : 'Open navigation'}>{mobile ? <X size={20} /> : <Menu size={21} />}</button>
            <span className="crumb-workspace">{workshop.name}</span>
            <button className="search-trigger" aria-label="Search workspace" onClick={() => setDialog({ type:'search' })}><Search size={16} /><span>Search workspace</span><kbd>⌘ K</kbd></button></> : <><Brand />{workspaces.filter(row => !row.archivedAt).length > 1 && <details className="requester-workshops">
              <summary>{workshop.name}</summary><div className="workspace-menu"><WorkspaceLinks workspaces={workspaces} active={workshop.id} /></div>
            </details>}</>}
          {demo && <span className="demo-chip" title="Made-up records. Nothing here touches your workshop."><CircleHelp size={14} /><b>Demo<span> with sample records</span></b></span>}
        </div>
        <div className="top-actions">
          {owner && <button className="button quick-button" aria-label="Quick add" onClick={() => setDialog({ type:'quick-add' })}><Plus size={17} /><span>Quick add</span></button>}
          <button className="icon-button theme-button" onClick={toggleTheme} aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'} title="Change theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          {!owner && <button className="icon-button" title="Take the tour" aria-label="Take the tour" onClick={startTour}><CircleHelp size={18} /></button>}
          {actor.requester && <button className="button" onClick={() => setDialog({ type:'requester-profile' })}>Requester profile</button>}
          <button className="account-button" onClick={() => void signOut()} disabled={busyOut} title={'Sign out ' + actor.username} aria-label="Sign out"><span>{actor.username.slice(0,2).toUpperCase()}</span><LogOut size={15} /></button>
        </div>
      </header>
      <main id="content" className="content" ref={focusRef} tabIndex={-1}>
        <Feedback error={signoutError || error} />
        {error && <button className="button retry-load" onClick={() => void refresh()}>Reload workspace</button>}
        {!owner && friendRows && <RequestsPage actor={actor} rows={friendRows} open={openRequest} create={() => setDialog({ type:'new-request' })} share={notifications ? <AccountAlerts username={actor.username} /> : undefined} />}
        {((owner && !data) || (!owner && !friendRows)) && !error && <p className="loading" role="status">Loading workspace…</p>}
        {owner && data && <>
          {section === 'overview' && <Overview data={data} go={go} create={() => create('projects')} open={(kind,row) => kind === 'requests' ? openRequest(row) : open(kind,row)} />}
          {collections.includes(section as Collection) && <CollectionPage key={section} kind={section as Collection} data={data} create={create} open={open}
            edit={edit} refresh={refresh} importCsv={() => setDialog({ type:'csv',kind:section as Collection })} />}
          {section === 'purchase-assistant' && <PurchaseAssistant workspace={data} refresh={refresh} openPurchase={id => {
            const purchase = data.purchases.find(item => item.id === id);
            if (purchase) { go('purchases');open('purchases',purchase); }
          }} />}
          {section === 'models' && <ModelLibrary models={data.models} refresh={refresh} planPrint={model =>
            create('prints',{ name:model.name,modelId:model.id,modelUrl:model.sourceUrl,licence:model.licence })} />}
          {section === 'files' && <FileManager data={data} />}
          {section === 'applications' && <Applications data={data} openProject={row => open('projects',row)} openModels={() => go('models')} />}
          {section === 'requests' && <RequestsPage actor={actor} rows={data.requests} open={openRequest} refresh={refresh} share={<RequestLink workshopId={workshop.id} />} />}
          {section === 'settings' && <SettingsPage settings={data.settings} saved={refresh} demo={demo} notifications={notifications ? <NotificationSettings username={actor.username} /> : undefined} signIn={actor.requester ? undefined : <SignInSettings username={actor.username} googleResult={googleResult?.link ? googleResult : undefined} />}
            access={<WorkspaceAdministration username={actor.username} workshop={workshop} workspaces={workspaces} requesterAuth={requesterAuth} changed={() => authChanged(false)} />} />}
        </>}
      </main>
    </div>

    {touring && !mobile && (owner ? data : friendRows) && <Tour owner={owner} go={go} end={endTour} />}
    {dialog?.type === 'search' && data && <SearchDialog data={data} close={close} open={open} request={openRequest} />}
    {dialog?.type === 'quick-add' && data && <Modal title="Quick add" onClose={close}><div className="quick-list">
      {collections.map(kind => <button className="simple-row" key={kind} onClick={() => create(kind)}><Plus size={17} /><span className="row-copy">New {singular[kind]}</span></button>)}
      <button className="simple-row" onClick={() => { close();go('requests'); }}><Link2 size={17} /><span className="row-copy">Print request link for friends</span></button>
    </div></Modal>}
    {dialog?.type === 'requester-profile' && <RequesterProfile close={close} />}
    {dialog?.type === 'new-workspace' && <NewWorkspace close={close} />}
    {dialog?.type === 'new-request' && <NewRequest close={() => { close();void refresh(); }} saved={async row => { await refresh();openRequest(row); }} />}
    {dialog?.type === 'request' && <RequestView key={dialog.row.id} row={dialog.row} actor={actor} data={data} close={close} refresh={refresh} printOpened={id => { go('prints');setDialog({ type:'record',kind:'prints',id }); }} />}
    {dialog?.type === 'csv' && data && <CsvImport kind={dialog.kind} data={data} close={close} refresh={refresh} />}
    {dialog?.type === 'edit' && data && <RecordEditor key={dialog.kind + (dialog.id ?? 'new')} kind={dialog.kind} data={data} record={record} defaults={dialog.defaults}
      close={() => record ? open(dialog.kind,record) : close()} saved={async saved => { await refresh();go(dialog.kind);open(dialog.kind,saved); }} />}
    {dialog?.type === 'record' && record && data && <RecordDetail key={dialog.kind + record.id} kind={dialog.kind} row={record} data={data} close={close} refresh={refresh}
      edit={() => setDialog({ type:'edit',kind:dialog.kind,id:record.id })} create={create} open={open}
      stock={(itemId,bomId) => setDialog({ type:'stock',itemId,bomId,back:{ kind:dialog.kind,id:record.id } })} />}
    {dialog?.type === 'stock' && data && <StockEditor data={data} itemId={dialog.itemId} bomId={dialog.bomId}
      close={() => setDialog(dialog.back ? { type:'record',...dialog.back } : undefined)} refresh={refresh} />}
  </div>;
}

function RecordEditor({ kind,data,record,defaults,close,saved }: {
  kind: Collection; data:Workspace; record?:WorkRecord; defaults?:Values; close:() => void; saved:(row:WorkRecord) => Promise<void>;
}) {
  const [template,setTemplate] = useState('');
  const templates: Record<string,Values> = {
    Electronics:{ category:'Electronics',status:'Planning',milestones:'Prototype\nBench test\nDocument the build' },
    '3D printing':{ category:'3D printing',status:'Planning',milestones:'Model review\nTest print\nFinal print' },
    Software:{ category:'Software development',status:'Planning',milestones:'Define scope\nBuild\nVerify' },
  };
  const config = fields(kind,data,record,defaults).filter(field =>
    (record?.status !== 'Received' || ['actualSgd','tracking','warranty','notes'].includes(field.key)) &&
    (!record?.shares?.length || !['projectId','itemId','bomId'].includes(field.key)) &&
    (!record?.filamentUsedGrams || !['spoolId','actualGrams'].includes(field.key)));
  if (record?.supplierOfferId && record.status !== 'Received') {
    const editable = new Set(['name','status','shippingSgd','actualSgd','tracking','warranty','notes']);
    config.splice(0,config.length,...config.filter(field => editable.has(field.key)));
  }
  if (record?.status === 'Received') config.forEach(field => { field.advanced = false; });
  const spool = (row: Values) => data.inventory.find(part => part.id === row.spoolId);
  return <Modal title={record ? 'Edit ' + singular[kind] : 'New ' + singular[kind]} onClose={close} wide>
    {kind === 'projects' && !record && <label className="field template-picker">Project template<select value={template} onChange={event => setTemplate(event.target.value)}><option value="">Blank project</option>{Object.keys(templates).map(name => <option key={name}>{name}</option>)}</select></label>}
    <Form key={template} fields={config} initial={startingValues(config,record,template ? { ...defaults,...templates[template] } : defaults)} close={close}
      submit={record ? 'Save changes' : 'Create ' + singular[kind]}
      before={kind === 'prints' ? (_values,change,pending) => <SlicerImport disabled={pending} change={change} /> : undefined}
      save={async values => {
        const row = record ? await patch<WorkRecord>(kind + '/' + record.id,{ ...values,updatedAt:record.updatedAt })
          : await post<WorkRecord>(kind,values);
        await saved(row);
      }}
      footer={kind === 'prints' ? (values,change,pending) => {
        const selected = spool(values);
        const rate = typeof selected?.spoolCostPerGram === 'number' ? selected.spoolCostPerGram * 1000 : null;
        return <>
          {selected && <p className="muted-text">Selected spool has {num(selected,'available')} g available.</p>}
          {rate !== null && rate <= 10_000_000 && <button type="button" className="button" disabled={pending}
            onClick={() => change('ratePerKg',rate)}>Use spool rate of {cash(rate)}/kg</button>}
          <CostBreakdown values={values} />
        </>;
      } : undefined}
    />
  </Modal>;
}

function RecordDetail({ kind,row,data,close,refresh,edit,create,open,stock }: {
  kind:Collection; row:WorkRecord; data:Workspace; close:() => void; refresh:() => Promise<void>; edit:() => void;
  create:AddRecord; open:OpenRecord; stock:(itemId:string,bomId?:string) => void;
}) {
  const [tab,setTab] = useState('Details');
  const title = kind === 'bom' ? label(data.inventory.find(part => part.id === row.itemId) ?? {}) : label(row);
  const files = ['projects','prints','inventory'].includes(kind);
  const supplierItem = kind === 'inventory' ? row : kind === 'bom' ? data.inventory.find(item => item.id === row.itemId) : undefined;
  const [picturing,setPicturing] = useState(false);
  const hasPicture = ['projects','inventory','bom'].includes(kind);
  const picture = str(row,'coverFileId');
  const shown = kind === 'projects' ? '' : picture || (kind === 'bom' ? str(supplierItem ?? {},'coverFileId') : '');
  const uncovered = num(row,'shortage') - num(row,'ordered') - num(row,'selected');
  return <Modal title={title} onClose={close} wide><div className="detail-body">
    {kind === 'projects' && <ProjectBanner row={row} data={data} />}
    <div className="detail-top">{kind === 'prints' && <PrintPicture row={row} data={data} />}{kind === 'inventory' && str(row,'material') && <span className="print-picture"><Spool {...spoolOf(row)} /></span>}{shown && <RecordPicture key={shown} id={shown} />}{str(row,'status') && <Pill status={str(row,'status')} />}
      {kind === 'inventory' && <><strong>{num(row,'available')} {str(row,'unit')} available</strong><span>{num(row,'reserved')} reserved</span></>}
      <div className="inline-actions">
        {hasPicture && <button className="button" onClick={() => setPicturing(true)}><ImagePlus size={16} /> {picture || str(row,'icon') ? 'Change picture' : 'Add picture'}</button>}
        {kind === 'inventory' && <button className="button" onClick={() => stock(row.id)}>Record stock movement</button>}
        {kind === 'bom' && <button className="button" onClick={() => stock(str(row,'itemId'),row.id)}>Manage reservation</button>}
        <button className="button" onClick={edit}>{row.status === 'Received' ? 'Edit payment and warranty' : 'Edit ' + singular[kind]}</button>
      </div>
    </div>
    {picturing && <PictureEditor target={kind} id={row.id} name={title} picture={picture} close={() => setPicturing(false)}
      icons={kind === 'projects' ? { icon:str(row,'icon'),suggested:suggestDrawing(str(row,'name'),str(row,'category')),
        choose:async icon => { await patch('projects/' + row.id,{ icon,coverFileId:null,updatedAt:row.updatedAt });await refresh(); } } : undefined}
      save={async coverFileId => { await patch(kind + '/' + row.id,{ coverFileId,updatedAt:row.updatedAt });await refresh(); }} />}
    {(files || kind === 'bom') && <div className="detail-tabs">{(kind === 'projects' ? ['Details','Plan','Tasks','Parts','Purchases','Files'] : kind === 'inventory' ? ['Details','Suppliers','History','Files'] : kind === 'bom' ? ['Details','Suppliers'] : ['Details','Files']).map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div>}
    {tab === 'Details' && <>
      {kind === 'bom' && <div className="bom-meter">{[['Owned',num(row,'owned')],['Issued to project',num(row,'issued')],['Reserved elsewhere',num(row,'elsewhere')],['This reservation',num(row,'reserved')],['Shortage',num(row,'shortage')],['For purchase',num(row,'selected')],['Ordered',num(row,'ordered')],['Received',num(row,'received')],['Estimated',cash(num(row,'estimated'))],['Actual',typeof row.actual === 'number' ? cash(row.actual) : '—']].map(([label,value]) => <span key={label}><small>{label}</small><strong>{value}</strong></span>)}</div>}
      {kind === 'bom' && uncovered > 0 && <button className="button primary" onClick={() => create('purchases',{ projectId:str(row,'projectId'),itemId:str(row,'itemId'),bomId:row.id,quantity:uncovered,name:title,status:'To order' })}><ShoppingBag size={16} /> Plan shortage purchase</button>}
      <FieldSummary kind={kind} row={row} data={data} />
      {kind === 'inventory' && <FilamentStock spool={row} refresh={refresh} />}
      {kind === 'prints' && <PrintFilament print={row} spool={data.inventory.find(item => item.id === row.spoolId)} refresh={refresh} />}
      {kind === 'prints' && typeof row.costs === 'object' && row.costs && <CostBreakdown values={{}} measured={row.costs} />}
      {kind === 'purchases' && row.supplierOfferId && <p>{num(row,'packs')} {num(row,'packs') === 1 ? 'pack' : 'packs'} of {num(row,'packSize')} · {exactCash(str(row,'quotedUnitSgd'))} per stock unit before shipping</p>}
      {kind === 'purchases' && <>
        <PurchaseSplit purchase={row} data={data} refresh={refresh} />
        {row.purchaseReviewId && <a className="button" href={'#purchase-assistant?review=' + str(row,'purchaseReviewId')} onClick={close}>Open screenshot review</a>}
        <ReceiveButton row={row} refresh={refresh} />
      </>}
    </>}
    {tab === 'Plan' && <ProjectContext project={row} workspace={data} refresh={refresh} showBom={() => setTab('Parts')} showFiles={() => setTab('Files')} openPurchase={purchase => open('purchases',purchase)} />}
    {tab === 'Files' && <>
      <FileManager target={kind} id={row.id} record={kind === 'prints' ? undefined : row} refreshRecord={refresh} />
      {kind === 'prints' && str(row,'requestId') && <section><h3>Source request attachments</h3><FileManager target="requests" id={str(row,'requestId')} canUpload={false} /></section>}
    </>}
    {tab === 'Suppliers' && supplierItem && <SupplierOffers item={supplierItem} workspace={data} bom={kind === 'bom' ? row : undefined} refresh={refresh} openPurchase={purchase => open('purchases',purchase)} />}
    {tab === 'History' && <StockHistory data={data} itemId={row.id} />}
    {kind === 'projects' && ['Tasks','Parts','Purchases'].includes(tab) && (() => {
      const linked = tab === 'Tasks' ? 'tasks' : tab === 'Parts' ? 'bom' : 'purchases';
      const rows = data[linked].filter(child => child.projectId === row.id || child.shares?.some(share => share.projectId === row.id));
      const pictured = rows.some(child => str(child,'coverFileId') || str(data.inventory.find(part => part.id === child.itemId) ?? {},'coverFileId'));
      return <section className="panel"><div className="panel-title"><h3>{tab}</h3><button className="text-action" onClick={() => create(linked,{ projectId:row.id })}><Plus size={16} /> Add {singular[linked]}</button></div>
        {rows.length ? rows.map(child => <button className="simple-row" key={child.id} onClick={() => open(linked,child)}>{linked === 'bom' && pictured && <PartPicture part={data.inventory.find(part => part.id === child.itemId)} line={child} />}<span className="row-copy"><strong>{linked === 'bom' ? label(data.inventory.find(part => part.id === child.itemId) ?? {}) : label(child)}</strong>{child.shares?.filter(share => share.projectId === row.id).map(share => <small key={share.bomId}>{share.quantity} of {num(child,'quantity')} for this project</small>)}</span>{linked === 'bom' ? <small>{num(child,'shortage')} short</small> : <Pill status={str(child,'status')} />}<ArrowRight size={16} /></button>) : <Empty>No linked {tab.toLowerCase()} yet.</Empty>}
      </section>;
    })()}
  </div></Modal>;
}

function ProjectBanner({ row,data }: { row:WorkRecord; data:Workspace }) {
  const budget = num(row,'budget'), spent = spentOn(row,data);
  const { done,total,text } = projectTasks(row,data);
  return <div className="project-banner"><ProjectCover row={row} data={data} /><dl>
    <div><dt>Tasks</dt><dd>{text}</dd>{total > 0 && <Meter name="Tasks done" value={done} max={total} text={text} />}</div>
    {(budget > 0 || spent > 0) && <div><dt>Recorded spend</dt><dd>{cash(spent)}{budget > 0 && ' of ' + cash(budget)}</dd>{budget > 0 && <Meter name="Budget used" value={spent} max={budget} problem={spent > budget} text={cash(spent) + ' of ' + cash(budget)} />}</div>}
    {str(row,'targetDate') && <div><dt>Target</dt><dd>{dateLabel(str(row,'targetDate'))}</dd></div>}
  </dl></div>;
}

function StockEditor({ data,itemId,bomId,close,refresh }: { data:Workspace; itemId:string; bomId?:string; close:() => void; refresh:() => Promise<void> }) {
  const item = data.inventory.find(row => row.id === itemId);
  const bom = data.bom.find(row => row.id === bomId);
  return <Modal title={bomId ? 'Manage reservation' : 'Record stock movement'} onClose={close}>
    <Form fields={[
      select('kind','Movement',(bomId ? ['reserve','release','consume','return'] : ['adjust','consume','return']).map(value => ({ value,label:value[0].toUpperCase() + value.slice(1) })),bomId ? 'reserve' : 'adjust'),
      count('quantity','Quantity',1,{ min:bomId ? 1 : -1_000_000,required:true,help:'Use a negative number for a downward adjustment.' }),notes('note','Reason'),
    ]} close={close} submit="Record movement" save={async values => { await post('stock',{ ...values,itemId,bomId:bomId ?? null });await refresh();close(); }}>
      {() => <p className="muted-text">{num(item ?? {},'available')} {str(item ?? {},'unit')} available{bom ? ' · ' + num(bom,'reserved') + ' reserved on this line' : ''}.</p>}
    </Form>
  </Modal>;
}

function SearchDialog({ data,close,open,request }: { data:Workspace; close:() => void; open:OpenRecord; request:(row:WorkRecord) => void }) {
  const [query,setQuery] = useState('');
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const kinds = [...collections.filter(kind => kind !== 'bom'),'requests'] as const;
    return kinds.flatMap(kind => data[kind].filter(row => [label(row),str(row,'model'),str(row,'location'),str(row,'description')].some(value => value.toLowerCase().includes(needle)))
      .map(row => ({ row,kind }))).slice(0,35);
  },[data,query]);
  return <Modal title="Search workspace" onClose={close}><div className="editor">
    <label className="filter-search"><Search size={17} /><input autoFocus placeholder="Project, part, task or print job" aria-label="Search all records" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {query && !results.length && <Empty>No records match your search.</Empty>}
    {results.map(({row,kind}) => <button className="simple-row" key={kind + row.id} onClick={() => kind === 'requests' ? request(row) : open(kind,row)}>
      <span className="row-copy"><strong>{label(row)}</strong><small>{kind === 'requests' ? 'Print request' : labels[kind]}</small></span><ArrowUpRight size={16} />
    </button>)}
    {!query && <small className="muted-text search-hint"><ArrowDown size={14} /> Search by name, SKU or storage location.</small>}
  </div></Modal>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
