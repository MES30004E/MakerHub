import { useId, useState } from 'react';
import { Package } from 'lucide-react';
import { apiUrl, counted, num, str, type WorkRecord, type Workspace } from './api';
import { drawings, projectIcon, suggestDrawing, type DrawingName } from './drawings';
import { colourOf } from './ui';

const layers = 16;

/** An object being printed. Its solid layers show how much is done; the rest stays faint. */
/** `colours` prints the object in those filaments, from the plate up. One without a known colour keeps the page's colour. */
export function BuildPicture({ category = '',drawing = suggestDrawing('',category),done = 0,total = 0,colours }: { category?: string; drawing?: DrawingName; done?: number; total?: number; colours?: (string | undefined)[] }) {
  const id = useId().replace(/\W/g,'');
  const { path,nozzle } = drawings[drawing];
  // Rounding must not show started work as nothing or unfinished work as complete.
  const solid = !done || !total ? 0 : done >= total ? layers : Math.min(layers - 1,Math.max(1,Math.round(done / total * layers)));
  const top = 84 - solid * 4;
  return <svg className="build" data-drawing={drawing} viewBox="0 0 160 96" aria-hidden="true">
    <clipPath id={id}><path d={path} clipRule="evenodd" /></clipPath>
    <rect className="build-plate" x="22" y="84.6" width="116" height="3" rx="1.5" />
    <g clipPath={`url(#${id})`}>
      <rect className="build-rest" x="0" y="20" width="160" height="64" />
      <g className="build-done" data-layers={solid}>{Array.from({ length:solid },(_,index) => <rect key={index} x="0" y={80.5 - index * 4} width="160" height="3.5" style={{ animationDelay:index * 28 + 'ms',fill:colours?.[Math.floor(index / layers * colours.length)] }} />)}</g>
    </g>
    {colours && <path className="build-outline" d={path} />}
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

const iconOf = (row: WorkRecord) => projectIcon(str(row,'icon'),str(row,'name'),str(row,'category'));

/** The outline of a drawing, for small sizes. */
export const DrawingMark = ({ drawing }: { drawing: DrawingName }) => <svg viewBox="28 16 104 72" data-drawing={drawing} aria-hidden="true"><path d={drawings[drawing].path} fillRule="evenodd" fill="currentColor" /></svg>;

/** The project's own photo, its emoji, or a drawing. Hidden from screen readers, so show the progress in words beside it. */
export function ProjectCover({ row,data }: { row: WorkRecord; data: Workspace }) {
  const photo = useCover(row);
  const { done,total,text } = projectTasks(row,data);
  const { emoji,drawing } = iconOf(row);
  return <span className={'project-cover ' + drawings[drawing].tint} aria-hidden="true">
    {photo || emoji ? <>{photo ?? <span className="cover-emoji">{emoji}</span>}{total > 0 && <Meter name={text} value={done} max={total} text={text} />}</> : <BuildPicture drawing={drawing} done={done} total={total} />}
  </span>;
}

export function ProjectMark({ row }: { row: WorkRecord }) {
  const { emoji,drawing } = iconOf(row);
  return <span className={'project-mark ' + drawings[drawing].tint} aria-hidden="true">{useCover(row) ?? (emoji ? <span className="mark-emoji">{emoji}</span> : <DrawingMark drawing={drawing} />)}</span>;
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
