import { useEffect, useRef, useState } from 'react';
import { errorText } from './api';
import { redraw } from './images';
import { Feedback, FileInput } from './ui';

/** Choosers on screen, oldest first. A pasted screenshot goes to the newest one only. */
const openChoosers: symbol[] = [];

/** Choose or paste one picture, look at it, then confirm. Nothing is sent before the last button. */
export function PictureChooser({ label,longest,name,note,submit,close,save }: {
  label: string; longest: number; name: string; note: string; submit: string; close: () => void; save: (file: File) => Promise<void>;
}) {
  const [picture,setPicture] = useState<{ file: File; url: string }>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const latest = useRef(0);
  const choose = useRef<(file: File | null) => void>(undefined);
  useEffect(() => {
    choose.current = async file => {
      const turn = ++latest.current;
      setError('');setPicture(undefined);
      if (!file) return;
      try {
        const ready = await redraw(file,longest,name);
        if (turn === latest.current) setPicture({ file:ready,url:URL.createObjectURL(ready) });
      } catch (failure) { if (turn === latest.current) setError(errorText(failure)); }
    };
  },[longest,name]);
  useEffect(() => {
    const chooser = Symbol('picture chooser');
    openChoosers.push(chooser);
    const paste = (event: ClipboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.matches('input,textarea') && event.clipboardData?.types.includes('text/plain');
      if (typing || openChoosers.at(-1) !== chooser) return;
      const file = [...event.clipboardData?.files ?? []].find(item => item.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      choose.current?.(file);
    };
    document.addEventListener('paste',paste);
    return () => {
      document.removeEventListener('paste',paste);
      openChoosers.splice(openChoosers.indexOf(chooser),1);
      latest.current += 1;
    };
  },[]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); },[picture]);
  return <div className="picture-chooser">
    <FileInput label={label} accept="image/*" disabled={busy} onChange={file => choose.current?.(file)} />
    <p className="muted-text"><span className="paste-hint">Or copy a screenshot and paste it here with ⌘V or Ctrl+V. </span>{note}</p>
    <Feedback error={error} />
    {picture && <img src={picture.url} alt="Preview" />}
    <div className="form-actions"><button type="button" className="button" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className="button primary" disabled={busy || !picture} onClick={async () => {
        if (!picture) return;
        setBusy(true);setError('');
        try { await save(picture.file); }
        catch (failure) { setError(errorText(failure));setBusy(false); }
      }}>{busy ? 'Saving…' : submit}</button></div>
  </div>;
}
