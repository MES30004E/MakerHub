import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Plus, Settings2 } from 'lucide-react';
import { api, errorText, patch, post, workshopUrl, type WorkshopSummary } from './api';
import { CopyLink, Feedback, Modal } from './ui';
import { RequesterInvitations } from './requester-account';

type Member = { username: string; role: WorkshopSummary['role'] };

export function WorkspaceLinks({ active, workspaces }: { active?: string; workspaces: WorkshopSummary[] }) {
  return <>{workspaces.filter(workshop => !workshop.archivedAt).map(workshop =>
    <a className="workspace-link" key={workshop.id} href={workshopUrl(workshop.id)} aria-current={workshop.id === active ? 'page' : undefined}>
      <span>{workshop.name}</span>{workshop.id === active ? <Check size={16} aria-label="Current workspace" /> : <ArrowRight size={15} />}
    </a>)}</>;
}

export function WorkspaceMenu({ workshop, workspaces, canCreate, settings, create }: {
  workshop: WorkshopSummary; workspaces: WorkshopSummary[]; canCreate: boolean; settings: () => void; create: () => void;
}) {
  return <div className="workspace-menu">
    <nav aria-label="Available workspaces"><WorkspaceLinks workspaces={workspaces} active={workshop.id} /></nav>
    {workshop.role === 'owner' && <button onClick={settings}><Settings2 size={15} /> Workspace settings</button>}
    {canCreate && <button onClick={create}><Plus size={15} /> New workspace</button>}
  </div>;
}

export function NewWorkspace({ close }: { close: () => void }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const created = await post<WorkshopSummary>('workspaces',{ name:form.get('name') });
      location.assign(workshopUrl(created.id));
    } catch (failure) { setError(errorText(failure)); setBusy(false); }
  }
  return <Modal title="New workspace" onClose={close}>
    <form className="form editor" onSubmit={submit}>
      <p>Use a separate workspace for a workshop with its own stock and members.</p>
      <label className="field">Workspace name<input name="name" autoFocus required maxLength={72} disabled={busy} /></label>
      <Feedback error={error} />
      <button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create workspace'}</button>
    </form>
  </Modal>;
}

export function WorkspaceAdministration({ username, workshop, workspaces, changed, requesterAuth }: {
  username: string; workshop: WorkshopSummary; workspaces: WorkshopSummary[]; changed: () => void; requesterAuth?:boolean;
}) {
  const [title,setTitle] = useState(workshop.name);
  const [member,setMember] = useState('');
  const [role,setRole] = useState<WorkshopSummary['role']>('friend');
  const [members,setMembers] = useState<Member[]>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [confirmed,setConfirmed] = useState(false);
  const path = 'workspaces/' + workshop.id;
  const archived = workspaces.filter(row => Boolean(row.archivedAt));

  useEffect(() => {
    const controller = new AbortController();
    api<Member[]>(path + '/members',{ signal:controller.signal })
      .then(setMembers)
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[path]);

  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try { await action(); } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <section className="panel inset workshop-administration" aria-labelledby="manage-workspace">
    <h2 id="manage-workspace">Workspace access</h2>
    <Feedback error={error} />
    <form className="form editor" onSubmit={event => {
      event.preventDefault();
      void run(async () => { await patch(path,{ name:title }); changed(); });
    }}>
      <label className="field">Workspace name<input required maxLength={72} disabled={busy} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <button className="button" disabled={busy || title.trim() === workshop.name}>Save workspace name</button>
    </form>
    <div>
      <h3>Members</h3>
      {members ? <ul className="workshop-members">{members.map(account =>
        <li key={account.username}>
          <span><strong>{account.username}</strong> · {account.role === 'owner' ? 'Owner' : 'Requester'}</span>
          {account.username !== username && <button className="button" disabled={busy} aria-label={'Remove ' + account.username}
            onClick={() => void run(async () => { setMembers(await post<Member[]>(path + '/members',{ username:account.username,role:null })); })}>Remove</button>}
        </li>)}</ul> : <p className="muted-text">{error ? 'Member list unavailable.' : 'Loading members…'}</p>}
      <form className="form editor" onSubmit={event => {
        event.preventDefault();
        void run(async () => { setMembers(await post<Member[]>(path + '/members',{ username:member,role })); setMember(''); });
      }}>
        <label className="field">Existing username<input required maxLength={48} value={member} disabled={busy} onChange={event => setMember(event.target.value)} /></label>
        <label className="field">Workspace role<select value={role} disabled={busy} onChange={event => setRole(event.target.value === 'owner' ? 'owner' : 'friend')}>
          <option value="friend">Requester</option><option value="owner">Owner</option>
        </select></label>
        <button className="button" disabled={busy}>Save member access</button>
      </form>
    </div>
    <GuestLink key={'guest-' + workshop.id} path={path + '/guest-link'} />
    {requesterAuth && <RequesterInvitations key={workshop.id} workshopId={workshop.id} />}
    {workshop.id !== 'personal' && <div>
      {!confirmed ? <button className="button" disabled={busy} onClick={() => setConfirmed(true)}>Archive workspace</button>
        : <div className="form editor"><p>Archiving hides this workspace until an owner restores it. Its records are retained.</p>
          <div className="inline-actions">
            <button className="button" disabled={busy} onClick={() => setConfirmed(false)}>Cancel</button>
            <button className="button primary" disabled={busy} onClick={() => void run(async () => {
              await patch(path,{ archived:true });
              location.assign(workshopUrl(workspaces.find(row => row.id !== workshop.id && !row.archivedAt)?.id ?? 'personal'));
            })}>Confirm archive</button>
          </div>
        </div>}
    </div>}
    {archived.length > 0 && <div><h3>Archived workspaces</h3><ul className="workshop-members">{archived.map(row =>
      <li key={row.id}><span>{row.name}</span><button className="button" disabled={busy} aria-label={'Restore ' + row.name}
        onClick={() => void run(async () => { await patch('workspaces/' + row.id,{ archived:false }); changed(); })}>Restore</button></li>)}</ul></div>}
  </section>;
}

function GuestLink({ path }: { path:string }) {
  const [link,setLink] = useState<string | null>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [replacing,setReplacing] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<{ link:string | null }>(path,{ signal:controller.signal }).then(result => setLink(result.link))
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[path]);
  async function change(enabled:boolean) {
    setBusy(true);setError('');
    try { setLink((await post<{ link:string | null }>(path,{ enabled })).link);setReplacing(false); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <div className="requester-invites">
    <h3>Guest print requests</h3>
    <p>Anyone with this link can send a print request without an account. They can only see their own request.</p>
    <Feedback error={error} />
    {link && <CopyLink key={link} label="Request link" value={link} />}
    {link !== undefined && <div className="inline-actions">
      {!link ? <button className="button" disabled={busy} onClick={() => void change(true)}>Create request link</button>
        : replacing ? <><p>The current link will stop working. Friends can still follow requests they have sent.</p>
          <button className="button" disabled={busy} onClick={() => setReplacing(false)}>Keep link</button>
          <button className="button primary" disabled={busy} onClick={() => void change(true)}>Confirm new link</button></>
          : <><button className="button" disabled={busy} onClick={() => setReplacing(true)}>Replace link</button>
            <button className="button" disabled={busy} onClick={() => void change(false)}>Turn off</button></>}
    </div>}
  </div>;
}
