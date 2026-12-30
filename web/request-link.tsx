import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { api, errorText, post } from './api';
import { CopyLink, Feedback } from './ui';

type Link = { link:string | null };
const onlyHere = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);

export function RequestLink({ workshopId }: { workshopId:string }) {
  const path = 'workspaces/' + workshopId + '/guest-link';
  const [link,setLink] = useState<string | null>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [confirming,setConfirming] = useState<'replace' | 'off'>();
  useEffect(() => {
    const controller = new AbortController();
    api<Link>(path,{ signal:controller.signal }).then(result => setLink(result.link))
      .catch(failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  },[path]);
  async function change(enabled:boolean) {
    setBusy(true);setError('');
    try { setLink((await post<Link>(path,{ enabled })).link);setConfirming(undefined); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <section className={'panel inset request-link' + (link ? ' is-on' : '')} aria-labelledby="request-link-heading">
    <div className="request-link-head"><div>
      <h2 id="request-link-heading">Let friends request prints</h2>
      <p className="muted-text">One link works for all your friends, as often as they like. They fill in their name and what they want printed. No account needed.</p></div>
      {link === null && <button className="button primary" disabled={busy} onClick={() => void change(true)}>Create request link</button>}
    </div>
    <Feedback error={error} />
    {link && <>
      <CopyLink key={link} label="Request link" value={link} />
      {onlyHere && <p className="muted-text">For now this link only opens on this computer. Friends can use it once MakerHub is online.</p>}
      {confirming ? <div className="confirm-row"><p>{confirming === 'replace' ? 'Replace the request link? The current one will stop working.' : 'Turn off the request link? It will stop working for everyone.'} Friends can still follow requests they have sent.</p>
        <button className="button" autoFocus disabled={busy} onClick={() => setConfirming(undefined)}>Keep link</button>
        <button className="button primary" disabled={busy} onClick={() => void change(confirming === 'replace')}>{confirming === 'replace' ? 'Replace link' : 'Turn off link'}</button></div>
        : <div className="inline-actions"><a className="text-action" href={link} target="_blank" rel="noopener">See what friends see <ArrowUpRight size={14} /></a>
          <button className="text-action" onClick={() => setConfirming('replace')}>Replace</button>
          <button className="text-action" onClick={() => setConfirming('off')}>Turn off</button></div>}
    </>}
  </section>;
}
