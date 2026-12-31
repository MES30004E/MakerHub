import { useEffect, useState, type ReactNode } from 'react';
import { EyeOff, Plus } from 'lucide-react';
import { api, apiUrl, errorText, post, uploadPath, type Attachment } from './api';
import { pictureName } from './images';
import { PictureChooser } from './picture-chooser';
import { Feedback } from './ui';

type Shared = { id: string; name: string; size: number };

function PhotoGrid({ photos,name,source,actions }: {
  photos: Shared[]; name: string; source: (photo: Shared,alt: string) => ReactNode; actions?: (photo: Shared,number: number) => ReactNode;
}) {
  const [large,setLarge] = useState('');
  return <ul className="photo-grid">{photos.map((photo,index) => <li key={photo.id} className={large === photo.id ? 'is-large' : undefined}>
    <button className="photo" aria-label={(large === photo.id ? 'Shrink' : 'Enlarge') + ' photo ' + (index + 1)} onClick={() => setLarge(large === photo.id ? '' : photo.id)}>
      {source(photo,'Photo ' + (index + 1) + ' of ' + name)}</button>
    {actions?.(photo,index + 1)}
  </li>)}</ul>;
}

/** Photos of the finished print. The owner chooses each one; the requester only looks. */
export function PhotoPanel({ requestId,name,owner,canShare = false }: { requestId: string; name: string; owner: boolean; canShare?: boolean }) {
  const [photos,setPhotos] = useState<Attachment[]>();
  const [adding,setAdding] = useState(false);
  const [stopping,setStopping] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [fresh,setFresh] = useState(0);
  const path = 'files?' + new URLSearchParams({ target:'photos',id:requestId });
  useEffect(() => {
    const controller = new AbortController();
    api<Attachment[]>(path,{ signal:controller.signal }).then(rows => setPhotos(rows.filter(row => !row.deletedAt).reverse()))
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[path,fresh]);
  if (!error && !photos?.length && !canShare) return null;
  async function stop(id: string) {
    setBusy(true);setError('');
    try { await post('files/' + id + '/trash');setStopping('');setFresh(value => value + 1); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <section className="panel inset" aria-label="Photos">
    <div className="quote-head"><h3>Photos</h3>{owner && photos && <small>{photos.length ? photos.length + ' shared with the requester' : 'None shared yet'}</small>}</div>
    <Feedback error={error} />
    {photos && photos.length > 0 && <PhotoGrid photos={photos} name={name} source={(photo,alt) => <img alt={alt} loading="lazy" src={apiUrl('files/' + photo.id + '?preview=1')} />}
      actions={owner ? (photo,number) => stopping === photo.id
        ? <div className="confirm-line"><p>They will no longer see this photo.</p><button className="button" autoFocus disabled={busy} onClick={() => setStopping('')}>Keep sharing</button>
          <button className="button primary" disabled={busy} onClick={() => void stop(photo.id)}>Stop sharing</button></div>
        : <button className="text-action" aria-label={'Stop sharing photo ' + number} disabled={busy} onClick={() => setStopping(photo.id)}><EyeOff size={14} /> Stop sharing</button> : undefined} />}
    {canShare && (adding ? <PictureChooser label="Choose a photo" longest={2000} name={pictureName(name,'photo')} note="The requester sees it once you share it. Location details are removed." submit="Share photo"
      close={() => setAdding(false)} save={async file => {
        await api<Attachment>(uploadPath('photos',requestId,file),{ method:'POST',file });
        setAdding(false);setFresh(value => value + 1);
      }} /> : <div className="inline-actions"><button className="button" onClick={() => setAdding(true)}><Plus size={15} /> Add a photo</button></div>)}
  </section>;
}

function GuestPhoto({ id,alt,guestKey,request }: { id: string; alt: string; guestKey: string; request: string }) {
  const [url,setUrl] = useState('');
  const [error,setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let address = '';
    // The key goes in a header, which an image address cannot carry, so the photo is fetched first.
    fetch(apiUrl('guest/photo?' + new URLSearchParams({ id,...(request && { request }) })),{ headers:{ 'X-Guest-Key':guestKey },signal:controller.signal,cache:'no-store' })
      .then(response => { if (!response.ok) throw new Error('Unavailable');return response.blob(); })
      .then(blob => { if (controller.signal.aborted) return;address = URL.createObjectURL(blob);setUrl(address); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => { controller.abort();if (address) URL.revokeObjectURL(address); };
  },[id,guestKey,request]);
  return url ? <img alt={alt} src={url} /> : <span className="photo-wait">{error ? 'This photo could not be loaded.' : 'Loading photo…'}</span>;
}

export function GuestPhotos({ photos,name,guestKey,request }: { photos: Shared[]; name: string; guestKey: string; request: string }) {
  if (!photos.length) return null;
  return <section className="panel inset" aria-label="Photos"><h2>Photos of your print</h2>
    <PhotoGrid photos={photos} name={name} source={(photo,alt) => <GuestPhoto id={photo.id} alt={alt} guestKey={guestKey} request={request} />} /></section>;
}
