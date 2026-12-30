import { useState } from 'react';
import { api, errorText, uploadPath, type Attachment } from './api';
import { pictureName } from './images';
import { PictureChooser } from './picture-chooser';
import { Feedback } from './ui';

/** Gives a record its main picture. `save` stores the uploaded file's ID, or null to go back to the drawing. */
export function PictureEditor({ target,id,name,picture,save,close }: {
  target: string; id: string; name: string; picture: string; save: (fileId: string | null) => Promise<void>; close: () => void;
}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  return <section className="panel inset" aria-label="Picture">
    <div className="quote-head"><h3>{picture ? 'Change picture' : 'Add a picture'}</h3>
      {picture && <button className="text-action" disabled={busy} onClick={async () => {
        setBusy(true);setError('');
        try { await save(null);close(); }
        catch (failure) { setError(errorText(failure));setBusy(false); }
      }}>Remove picture</button>}</div>
    <Feedback error={error} />
    <PictureChooser label="Choose a picture" longest={1600} name={pictureName(name,'picture')} note={'Friends cannot see it.' + (picture ? ' The old picture stays in Files.' : '')} submit="Save picture" close={close}
      save={async file => {
        const { id:fileId } = await api<Attachment>(uploadPath(target,id,file),{ method:'POST',file });
        await save(fileId);
        close();
      }} />
  </section>;
}
