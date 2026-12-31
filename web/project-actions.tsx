import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Archive, ArrowUpRight, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { api, errorText, label, num, str, type WorkRecord, type Workspace } from './api';
import { Feedback, Modal } from './ui';

export type ProjectMenuTarget = { row: WorkRecord; anchor: HTMLButtonElement; point?: { x: number; y: number } };

export function ProjectOptionsButton({ row, expanded, open }: {
  row: WorkRecord; expanded: boolean; open: (target: ProjectMenuTarget) => void;
}) {
  return <button type="button" className="button project-options-trigger" aria-label={'Options for ' + label(row)}
    aria-haspopup="menu" aria-expanded={expanded} onClick={event => open({ row,anchor:event.currentTarget })}>
    <Ellipsis size={19} />
  </button>;
}

export function ProjectActions({ target, close, open, edit, archive, remove }: {
  target: ProjectMenuTarget; close: () => void; open: () => void; edit: () => void; archive: () => void; remove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    menu.showPopover();
    const { width,height } = menu.getBoundingClientRect();
    const anchor = target.anchor.getBoundingClientRect();
    const x = target.point?.x ?? anchor.right - width;
    const y = target.point?.y ?? anchor.bottom + 4;
    menu.style.left = Math.max(8,Math.min(x,window.innerWidth - width - 8)) + 'px';
    menu.style.top = Math.max(8,Math.min(y,window.innerHeight - height - 8)) + 'px';
    menu.querySelector('button')?.focus();
  },[target]);

  function choose(action: () => void) {
    target.anchor.focus();
    close();
    action();
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      choose(() => {});
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step && !['Home','End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return <div ref={ref} popover="auto" className="action-list project-actions" role="menu"
    aria-label={'Options for ' + label(target.row)} onKeyDown={onKeyDown}
    onToggle={event => { if (event.newState === 'closed') close(); }}>
    <button role="menuitem" type="button" tabIndex={-1} onClick={() => choose(open)}><ArrowUpRight size={16} />Open project</button>
    <button role="menuitem" type="button" tabIndex={-1} onClick={() => choose(edit)}><Pencil size={16} />Edit project</button>
    {target.row.status !== 'Archived' && <button role="menuitem" type="button" tabIndex={-1} onClick={() => choose(archive)}><Archive size={16} />Archive project</button>}
    <button role="menuitem" type="button" tabIndex={-1} className="is-danger" onClick={() => choose(remove)}><Trash2 size={16} />Delete project</button>
  </div>;
}

const amount = (count: number,one: string,many = one + 's') => count ? count + ' ' + (count === 1 ? one : many) : '';
const list = (parts: string[]) => new Intl.ListFormat('en-GB').format(parts.filter(Boolean));

/** Says what goes and what stays before a project is deleted for good. */
export function DeleteProject({ row, data, close, deleted }: { row: WorkRecord; data: Workspace; close: () => void; deleted: () => Promise<void> }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const keep = useRef<HTMLButtonElement>(null);
  // The window opens on its close button, so move to the safe choice.
  useEffect(() => keep.current?.focus(),[]);
  const mine = (kind: 'tasks' | 'bom' | 'purchases' | 'prints') => data[kind].filter(item => item.projectId === row.id || (kind === 'purchases' && item.shares?.some(share => share.projectId === row.id)));
  const lines = mine('bom');
  const goes = list([amount(mine('tasks').length,'task'),amount(lines.length,'parts list line'),'attached files']);
  const stays = list([amount(mine('purchases').length,'purchase'),amount(mine('prints').length,'print job')]);
  return <Modal title={'Delete ' + label(row) + '?'} onClose={close}><div className="detail-body">
    <Feedback error={error} />
    <p>This deletes the project with its {goes}. You cannot undo it.</p>
    {lines.some(line => num(line,'reserved') > 0) && <p>Stock reserved for it goes back to being available.</p>}
    {stays && <p>{stays.charAt(0).toUpperCase() + stays.slice(1)} will stay, without a project.</p>}
    {str(row,'status') !== 'Archived' && <p className="muted-text">To put it away and keep everything, archive it instead.</p>}
    <div className="form-actions"><button ref={keep} className="button" disabled={busy} onClick={close}>Keep project</button>
      <button className="button danger" disabled={busy} onClick={() => {
        setBusy(true);setError('');
        api('projects/' + row.id + '?' + new URLSearchParams({ updatedAt:str(row,'updatedAt') }),{ method:'DELETE' }).then(deleted)
          .catch(failure => { setError(errorText(failure));setBusy(false); });
      }}>{busy ? 'Deleting…' : 'Delete project'}</button></div>
  </div></Modal>;
}
