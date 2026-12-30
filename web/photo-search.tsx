import { useEffect, useState, type FormEvent } from 'react';
import { api, apiUrl, errorText, type FoundPhoto } from './api';
import { creditName, redraw } from './images';
import { ExternalLink, Feedback } from './ui';

const credit = ({ title,creator,licence }: FoundPhoto) => title + (creator && ' by ' + creator) + ' (' + licence + ')';

/** Finds an openly licensed photo. Nothing leaves MakerHub until Search is pressed. */
export function PhotoSearch({ name,longest,close,save }: { name: string; longest: number; close: () => void; save: (file: File) => Promise<void> }) {
  const [words,setWords] = useState(name.slice(0,100));
  const [photos,setPhotos] = useState<FoundPhoto[]>();
  const [chosen,setChosen] = useState<{ photo: FoundPhoto; file: File; url: string }>();
  const [busy,setBusy] = useState<'search' | 'photo' | 'save'>();
  const [error,setError] = useState('');
  useEffect(() => () => { if (chosen) URL.revokeObjectURL(chosen.url); },[chosen]);
  async function run(kind: 'search' | 'photo' | 'save',work: () => Promise<void>) {
    setBusy(kind);setError('');
    try { await work(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(undefined); }
  }
  const search = (event: FormEvent) => {
    event.preventDefault();
    void run('search',async () => { setChosen(undefined);setPhotos(await api<FoundPhoto[]>('photo-search?' + new URLSearchParams({ q:words }))); });
  };
  const choose = (photo: FoundPhoto) => run('photo',async () => {
    const response = await fetch(apiUrl('photo-search/' + photo.id));
    if (!response.ok) throw new Error('That photo could not be opened. Choose another one.');
    const file = await redraw(new File([await response.blob()],'photo'),longest,creditName(credit(photo)));
    setChosen({ photo,file,url:URL.createObjectURL(file) });
  });
  return <div className="picture-chooser">
    <form className="photo-search" onSubmit={search}>
      <label className="field">What should it show?<input required maxLength={100} value={words} onChange={event => setWords(event.target.value)} /></label>
      <button className="button" disabled={Boolean(busy)}>{busy === 'search' ? 'Searching…' : 'Search'}</button>
    </form>
    <p className="muted-text">Search sends these words to Openverse, a free photo library, which allows about ten searches a day. You can also <ExternalLink url={'https://www.google.com/search?' + new URLSearchParams({ udm:'2',q:words })}>search Google Images</ExternalLink>, copy a picture and paste it under Your photo.</p>
    <Feedback error={error} />
    {chosen ? <><img src={chosen.url} alt="Preview" /><p className="muted-text">{credit(chosen.photo)}{chosen.photo.page && <> <ExternalLink url={chosen.photo.page}>Source</ExternalLink></>}</p></>
      : photos && (photos.length ? <div className="photo-results">{photos.map(photo => <button type="button" key={photo.id} disabled={Boolean(busy)} aria-label={credit(photo)} title={credit(photo)} onClick={() => void choose(photo)}>
        <img alt="" loading="lazy" src={apiUrl('photo-search/' + photo.id)} onError={() => setPhotos(shown => shown?.filter(other => other !== photo))} /></button>)}</div> : <p>No photos found. Try fewer or simpler words.</p>)}
    <div className="form-actions">{chosen && <button type="button" className="button" disabled={Boolean(busy)} onClick={() => setChosen(undefined)}>Back to results</button>}
      <button type="button" className="button" disabled={Boolean(busy)} onClick={close}>Cancel</button>
      {chosen && <button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => void run('save',() => save(chosen.file))}>{busy === 'save' ? 'Saving…' : 'Save picture'}</button>}</div>
  </div>;
}
