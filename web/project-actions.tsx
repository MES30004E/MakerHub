import { useEffect, useRef, useState } from 'react';
import { Archive, ArrowUpRight, Pencil, Trash2 } from 'lucide-react';
import { api, errorText, label, num, str, type WorkRecord, type Workspace } from './api';
import { RecordMenu, type MenuTarget } from './record-menu';
import { Feedback, Modal } from './ui';

export function ProjectActions({ target, close, open, edit, archive, remove }: {
  target: MenuTarget; close: () => void; open: () => void; edit: () => void; archive: () => void; remove: () => void;
}) {
  return <RecordMenu target={target} close={close} items={[
    { name:'Open project',icon:<ArrowUpRight size={16} />,run:open },{ name:'Edit project',icon:<Pencil size={16} />,run:edit },
    ...(target.row.status !== 'Archived' ? [{ name:'Archive project',icon:<Archive size={16} />,run:archive }] : []),
    { name:'Delete project',icon:<Trash2 size={16} />,run:remove,danger:true },
  ]} />;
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
