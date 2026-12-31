/**
 * Whether a link opens an Onshape document. Company accounts have their own name in front of onshape.com.
 * @param {string} link
 */
export function isOnshapeDocument(link) {
  const url = URL.canParse(link) ? new URL(link) : undefined;
  return Boolean(url && url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    url.hostname.endsWith('.onshape.com') && /^\/documents\/[^/]+/.test(url.pathname));
}
