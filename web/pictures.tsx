import { useId, useState } from 'react';
import { Package } from 'lucide-react';
import { apiUrl, counted, num, str, type WorkRecord, type Workspace } from './api';
import { colourOf } from './ui';

const circle = (x: number,y: number,r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const box = (x: number,y: number,width: number,height: number) => `M${x} ${y}h${width}v${height}h${-width}Z`;
const gear = 'M' + Array.from({ length:40 },(_,index) => {
  const angle = (index + .5) * Math.PI / 20, radius = index % 4 < 2 ? 32 : 25;
  return (80 + radius * Math.sin(angle)).toFixed(1) + ' ' + (52 - radius * Math.cos(angle)).toFixed(1);
}).join('L') + 'Z';

// Every object stands on a plate at y 84 and is 64 units tall, so 16 layers of 4 always fill it.
const layers = 16;
const boat = { tint:'terra',nozzle:80,path:'M30 58H130Q126 84 108 84H50Q36 76 30 58Z' + box(60,36,40,22) + box(67,42,12,10) + box(84,42,10,10) + box(55,30,50,6) + box(74,20,12,10) };
const builds: Record<string,{ tint: string; nozzle: number; path: string }> = {
  Electronics:{ tint:'violet',nozzle:61,path:box(54,20,52,64) + box(68,42,24,24) + [28,41,54,67].map(y => box(44,y,10,7) + box(106,y,10,7)).join('') },
  '3D printing':boat,
  'Mechanical engineering':{ tint:'blue',nozzle:62,path:gear + circle(80,52,9) },
  'CAD and Blender':{ tint:'amber',nozzle:80,path:'M80 20L113 36L80 52L47 36ZM46 39.5L78.5 55.5V84L46 68ZM114 39.5L81.5 55.5V84L114 68Z' },
  'Software development':{ tint:'violet',nozzle:100,path:box(32,20,96,64) + box(38,30,84,2.5) + 'M46 44L59 55L46 66L42 62L50 55L42 48Z' + box(64,61,22,5) },
  'Home laboratory':{ tint:'green',nozzle:80,path:box(50,20,60,64) + [27,42,57,72].map(y => box(57,y,30,6) + circle(99,y + 3,3)).join('') },
  'Room improvements':{ tint:'amber',nozzle:80,path:box(36,20,88,64) + box(42,26,35,24) + box(47,32,5,18) + box(54,35,5,15) + box(61,30,5,20) + box(83,26,35,24) + box(42,56,35,22) + box(94,63,13,4) },
  'Audio projects':{ tint:'terra',nozzle:57,path:box(52,20,56,64) + circle(80,60,16) + circle(80,60,7) + circle(80,33,7) },
  'Wearable technology':{ tint:'blue',nozzle:80,path:'M68 20H92V34.8A21 21 0 0 0 68 34.8ZM68 84H92V69.2A21 21 0 0 1 68 69.2Z' + circle(80,52,21) + circle(80,52,15) + 'M78 42H82V53H89V57H78Z' },
};
const other = { tint:'green',nozzle:66,path:box(34,44,92,40) + box(74,54,12,10) + 'M58 44V20H102V44H94V28H66V44Z' };
const buildFor = (category: string) => builds[category] ?? other;

/** An object being printed. Its solid layers show how much is done; the rest stays faint. */
export function BuildPicture({ category,done = 0,total = 0 }: { category: string; done?: number; total?: number }) {
  const id = useId().replace(/\W/g,'');
  const { path,nozzle } = buildFor(category);
  // Rounding must not show started work as nothing or unfinished work as complete.
  const solid = !done || !total ? 0 : done >= total ? layers : Math.min(layers - 1,Math.max(1,Math.round(done / total * layers)));
  const top = 84 - solid * 4;
  return <svg className="build" viewBox="0 0 160 96" aria-hidden="true">
    <clipPath id={id}><path d={path} clipRule="evenodd" /></clipPath>
    <rect className="build-plate" x="22" y="84.6" width="116" height="3" rx="1.5" />
    <g clipPath={`url(#${id})`}>
      <rect className="build-rest" x="0" y="20" width="160" height="64" />
      <g className="build-done" data-layers={solid}>{Array.from({ length:solid },(_,index) => <rect key={index} x="0" y={80.5 - index * 4} width="160" height="3.5" style={{ animationDelay:index * 28 + 'ms' }} />)}</g>
    </g>
    {solid > 0 && solid < layers && <g className="build-nozzle" transform={`translate(${nozzle} ${top - 1})`}><path d="M-5 -14H5V-6L1.5 -1H-1.5L-5 -6Z" /></g>}
  </svg>;
}

export function projectTasks(row: WorkRecord,data: Workspace) {
  const tasks = data.tasks.filter(task => task.projectId === row.id);
  const done = tasks.filter(task => task.status === 'Done').length;
  return { done,total:tasks.length,text:tasks.length ? done + ' of ' + counted(tasks.length,'task') + ' done' : 'No tasks yet' };
}

function useCover(row: WorkRecord) {
  const cover = str(row,'coverFileId');
  const [failed,setFailed] = useState('');
  return cover && failed !== cover ? <img alt="" loading="lazy" src={apiUrl('files/' + cover + '?preview=1')} onError={() => setFailed(cover)} /> : null;
}

/** The project's own cover photo, or a drawing for its category. Hidden from screen readers, so show the progress in words beside it. */
export function ProjectCover({ row,data }: { row: WorkRecord; data: Workspace }) {
  const photo = useCover(row);
  const { done,total,text } = projectTasks(row,data);
  return <span className={'project-cover ' + buildFor(str(row,'category')).tint} aria-hidden="true">
    {photo ? <>{photo}{total > 0 && <Meter name={text} value={done} max={total} text={text} />}</> : <BuildPicture category={str(row,'category')} done={done} total={total} />}
  </span>;
}

export function ProjectMark({ row }: { row: WorkRecord }) {
  const { tint,path } = buildFor(str(row,'category'));
  return <span className={'project-mark ' + tint} aria-hidden="true">{useCover(row) ?? <svg viewBox="28 16 104 72"><path d={path} fillRule="evenodd" fill="currentColor" /></svg>}</span>;
}

/** A reel seen from the side. The wound area matches the share left; an unknown amount is drawn in broken lines. */
export function Spool({ colour,left,full }: { colour: string; left?: number; full?: number }) {
  const fill = colourOf(colour) ?? 'var(--line-strong)';
  const share = full ? Math.min(1,Math.max(0,(left ?? 0) / full)) : undefined;
  // The last few grams would hide behind the hub, so anything left shows at least a thin ring.
  const radius = !share ? 0 : Math.max(10,Math.sqrt(64 + share * (400 - 64)));
  return <svg className={'spool' + (share === undefined ? ' is-unknown' : '')} viewBox="0 0 48 48" aria-hidden="true">
    <circle className="spool-flange" cx="24" cy="24" r="22.5" />
    {share === undefined ? <circle cx="24" cy="24" r="14" fill="none" stroke={fill} strokeWidth="12" strokeDasharray="2.75 1.65" />
      : share > 0 && <circle className="spool-wound" cx="24" cy="24" r={radius} style={{ fill }} />}
    {share !== undefined && [10.5,13,15.5,18].filter(ring => ring < radius - 1).map(ring => <circle key={ring} className="spool-winding" cx="24" cy="24" r={ring} />)}
    <circle className="spool-hub" cx="24" cy="24" r="8" /><circle className="spool-hole" cx="24" cy="24" r="3.5" />
  </svg>;
}

export const spoolOf = (row: WorkRecord) => ({ colour:str(row,'colour'),left:num(row,'available'),full:num(row,'spoolNominalGrams') || undefined });

/** What a print looks like: its library thumbnail, or a reel of its filament. */
export function PrintPicture({ row,data }: { row: WorkRecord; data?: Workspace }) {
  const thumbnail = data?.models.find(model => model.id === row.modelId)?.thumbnailId;
  const [failed,setFailed] = useState('');
  return <span className="print-picture" aria-hidden="true">{thumbnail && failed !== thumbnail
    ? <img alt="" loading="lazy" src={apiUrl('files/' + thumbnail + '?preview=1')} onError={() => setFailed(thumbnail)} /> : <Spool colour={str(row,'colour')} left={1} full={1} />}</span>;
}

/** The picture for a part: the needed part's own, then the stock part's, then a reel or a plain box. */
export function PartPicture({ part,line }: { part?: WorkRecord; line?: WorkRecord }) {
  const picture = str(line ?? {},'coverFileId') || str(part ?? {},'coverFileId');
  const photo = useCover({ id:part?.id ?? '',coverFileId:picture });
  return photo ? <span className="print-picture" aria-hidden="true">{photo}</span>
    : part && str(part,'material') ? <span className="print-picture" aria-hidden="true"><Spool {...spoolOf(part)} /></span>
      : <span className="project-mark muted" aria-hidden="true"><Package size={19} /></span>;
}

/** A record's picture at a readable size. Choosing it shows the whole picture. */
export function RecordPicture({ id }: { id: string }) {
  const [large,setLarge] = useState(false);
  const photo = useCover({ id,coverFileId:id });
  return photo && <button className={'photo record-picture' + (large ? ' is-large' : '')} aria-label={(large ? 'Shrink' : 'Enlarge') + ' picture'} onClick={() => setLarge(value => !value)}>{photo}</button>;
}

/** A bar against a real limit. `mark` draws a line on it, such as a minimum. */
export function Meter({ name,value,max,text,mark,problem }: { name: string; value: number; max: number; text: string; mark?: number; problem?: boolean }) {
  const share = (amount: number) => max > 0 ? Math.min(100,Math.max(0,amount / max * 100)) + '%' : '0%';
  return <span className={'meter' + (problem ? ' is-problem' : '')} role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(max,Math.max(0,value))} aria-valuetext={text}>
    <i style={{ width:share(value) }} />{mark !== undefined && <b style={{ left:share(mark) }} />}
  </span>;
}

/** Stock against its minimum. Parts without a minimum have nothing to measure against, so they get no bar. */
export function StockMeter({ row }: { row: WorkRecord }) {
  const available = num(row,'available'), minimum = num(row,'minimum');
  if (minimum <= 0) return null;
  return <Meter name="Stock" value={available} max={Math.max(minimum * 2,available)} mark={minimum} problem={available < minimum}
    text={available.toLocaleString('en-GB') + ' ' + str(row,'unit') + ' available, minimum ' + minimum.toLocaleString('en-GB')} />;
}

export function StageBar({ at,of }: { at: number; of: number }) {
  return <span className="stage-bar" aria-hidden="true">{Array.from({ length:of },(_,index) => <i key={index} className={index <= at ? 'is-done' : undefined} />)}</span>;
}
