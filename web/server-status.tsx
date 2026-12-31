import { useEffect, useState } from 'react';
import { api, counted } from './api';

type ServerReadings = {
  storage: { capacity: number; available: number } | null;
  backup: { state: 'unconfigured' | 'unavailable' | 'none' } | { state: 'ready'; completedAt: string; ageSeconds: number };
};

const quantity = new Intl.NumberFormat('en-GB',{ maximumFractionDigits:1 });
const localTime = new Intl.DateTimeFormat('en-GB',{ dateStyle:'medium',timeStyle:'short' });
const storageUnits = ['B','kB','MB','GB','TB','PB'];

function size(bytes: number) {
  const unit = Math.min(storageUnits.length - 1,Math.floor(Math.log10(Math.max(1,bytes))/3));
  return quantity.format(bytes/(1000**unit)) + ' ' + storageUnits[unit];
}

function age(seconds: number) {
  if (seconds < 60) return 'Less than a minute ago';
  if (seconds < 3600) return counted(Math.floor(seconds/60),'minute') + ' ago';
  if (seconds < 86400) return counted(Math.floor(seconds/3600),'hour') + ' ago';
  return counted(Math.floor(seconds/86400),'day') + ' ago';
}

export function ServerStatus() {
  const [readings,setReadings] = useState<ServerReadings>();
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    api<ServerReadings>('server-status',{ signal:request.signal }).then(setReadings)
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  },[]);
  const backup = readings?.backup;
  return <section className="panel" aria-labelledby="server-status-heading">
    <div className="panel-title"><h2 id="server-status-heading">Storage and backups</h2></div>
    {readings ? <dl className="server-readings">
      <div><dt>Available storage</dt><dd>{readings.storage
        ? <><strong>{size(readings.storage.available)} free</strong><small>of {size(readings.storage.capacity)}</small></>
        : 'Storage reading unavailable'}</dd></div>
      <div><dt>Latest backup</dt><dd>{backup?.state === 'ready'
        ? <><strong>{age(backup.ageSeconds)}</strong><time dateTime={backup.completedAt}>{localTime.format(new Date(backup.completedAt))}</time></>
        : { unconfigured:'Backup folder is not configured',unavailable:'Backup reading unavailable',none:'No completed backup found' }[backup?.state ?? 'unavailable']}</dd></div>
    </dl> : <p className="server-reading-message" role="status">{failed ? 'Server readings unavailable.' : 'Reading server status…'}</p>}
  </section>;
}
