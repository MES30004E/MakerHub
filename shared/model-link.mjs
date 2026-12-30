const sites = [
  { site:'MakerWorld',host:'makerworld.com',name:/\/models\/\d+-([^/]+)/ },
  { site:'Printables',host:'printables.com',name:/\/model\/\d+-([^/]+)/ },
  { site:'Thingiverse',host:'thingiverse.com' },
  { site:'Cults',host:'cults3d.com',name:/\/3d-model\/[^/]+\/([^/]+)/ },
  { site:'Thangs',host:'thangs.com',name:/\/3d-model\/(.+?)(?:-\d+)?\/?$/ },
];

/**
 * The site and model name written in a link. The page itself is never opened: these sites turn automatic readers away.
 * @param {string} link
 */
export function linkDetails(link) {
  const url = URL.canParse(link) ? new URL(link) : undefined;
  const found = sites.find(({ host }) => url && (url.hostname === host || url.hostname.endsWith('.' + host)));
  if (!url || !found) return { site:'',name:'' };
  let name = '';
  try { name = decodeURIComponent(found.name?.exec(url.pathname)?.[1] ?? '').replace(/[-_\s]+/g,' ').trim().slice(0,160); }
  catch { /* A broken link still says which site it is from. */ }
  return { site:found.site,name:name.charAt(0).toUpperCase() + name.slice(1) };
}
