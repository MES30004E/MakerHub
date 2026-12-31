import { useEffect, useRef, useState } from 'react';
import { api, errorText, label, str, type WorkRecord } from './api';
import { Feedback, Modal } from './ui';

/** Only these can be cleared or deleted, so an open request never disappears by accident. */
export const isClosed = (row: WorkRecord) => ['Collected','Rejected','Cancelled'].includes(str(row,'status'));

export function DeleteRequest({ row, close, deleted }: { row: WorkRecord; close: () => void; deleted: () => Promise<void> }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(),[]);
  return <Modal title={'Delete ' + label(row) + '?'} onClose={close}><div className="detail-body">
    <Feedback error={error} />
    <p>This deletes the request with its messages, price and files. {str(row,'requester') || 'The requester'} can no longer open it. You cannot undo it.</p>
    {!row.clearedAt && <p className="muted-text">To take it off your list and keep the record, clear it into History instead.</p>}
    <div className="form-actions"><button ref={keep} className="button" disabled={busy} onClick={close}>Keep request</button>
      <button className="button danger" disabled={busy} onClick={() => {
        setBusy(true);setError('');
        api('requests/' + row.id + '?' + new URLSearchParams({ updatedAt:str(row,'updatedAt') }),{ method:'DELETE' }).then(deleted)
          .catch(failure => { setError(errorText(failure));setBusy(false); });
      }}>{busy ? 'Deleting…' : 'Delete request'}</button></div>
  </div></Modal>;
}
