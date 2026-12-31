import { useEffect, useRef } from 'react';
import { errorText, post } from './api';
// A file of its own, because the page's image policy refuses images built into the code.
import googleG from './google-g.png?no-inline';

/** Google sets this button's logo, colours and wording: https://developers.google.com/identity/branding-guidelines */
export function GoogleButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <button type="button" className="button google-button" disabled={disabled} onClick={onClick}><img src={googleG} alt="" width={20} height={20} />Continue with Google</button>;
}

export async function openGoogle(path: 'security/google' | 'session/google', data = {}) {
  const { url } = await post<{ url: string }>(path,data);
  location.assign(url);
}

export type GoogleResult = { link: boolean; error?: string };

export function googleReturn() {
  const [route,query] = location.hash.split('?');
  if (route !== '#google-link' && route !== '#google-sign-in') return null;
  const error = new URLSearchParams(query).get('error');
  return { link:route === '#google-link',error:error === 'unlinked' ? 'This Google account is not connected to MakerHub.'
    : error === 'declined' ? 'The request was cancelled or declined at Google.'
      : error ? 'Google could not complete the request. Try again.' : undefined };
}

export function GoogleReturn({ result, done }: { result: GoogleResult; done: (result: GoogleResult) => void }) {
  const request = useRef<Promise<GoogleResult> | null>(null);
  useEffect(() => {
    let active = true;
    // React may mount the effect again. The server accepts this handover only once.
    request.current ??= result.error ? Promise.resolve(result) : post<{ linked: boolean }>('google/finish')
      .then(({ linked }) => ({ link:linked }))
      .catch(error => ({ ...result,error:errorText(error) }));
    void request.current.then(outcome => {
      if (!active) return;
      history.replaceState(null,'',outcome.link ? location.pathname + location.search + '#settings?tab=sign-in' : '/');
      done(outcome);
    });
    return () => { active = false; };
  },[result,done]);
  return <p role="status">Returning from Google…</p>;
}
