import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowDown, Download, FileSpreadsheet, LayoutGrid, List, Columns3, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { apiUrl, api, cash, dateLabel, errorText, exactCash, label, num, patch, post, str, type Collection, type StockLine, type Values, type WorkRecord, type Workspace } from './api';
import { fields, labels, projectStates, singular } from './fields';
import { PanelTitle, ProjectCard } from './overview';
import { DeleteProject, ProjectActions } from './project-actions';
import { OptionsButton, type MenuTarget } from './record-menu';
import { BuildPicture, Meter, PartPicture, PrintPicture, ProjectMark, Spool, StageBar, StockMeter, spoolOf } from './pictures';
import { ActionMenu, Empty, ExternalLink, Feedback, Pill } from './ui';

type Column = { label: string; key?: string; render: (row: WorkRecord) => ReactNode };
export type AddRecord = (kind: Collection, defaults?: Values) => void;
export type OpenRecord = (kind: Collection, row: WorkRecord) => void;

export function CollectionPage({ kind, data, create, open, edit, refresh, importCsv }: {
  kind: Collection; data: Workspace; create: AddRecord; open: OpenRecord; edit: OpenRecord; refresh: () => Promise<void>; importCsv: () => void;
}) {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const initialView = params.get('view') || (kind === 'projects' ? 'Cards' : 'List');
  const [view, setView] = useState(['Cards','Board','List'].includes(initialView) ? initialView : 'List');
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [filter, setFilter] = useState(params.get('status') ?? '');
  const usualSort = kind === 'tasks' ? 'Due date' : 'Recent';
  const [sort, setSort] = useState(params.get('sort') ?? usualSort);
  const [history, setHistory] = useState(false);
  const [menu,setMenu] = useState<MenuTarget>();
  const [deleting,setDeleting] = useState<WorkRecord>();
  const [deleted,setDeleted] = useState('');
  const [archiveResult,setArchiveResult] = useState<{ error?: string; projectId?: string; message?: string }>();
  const filterRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const settings = new URLSearchParams();
    if (query) settings.set('q',query);
    if (filter) settings.set('status',filter);
    if (sort !== usualSort) settings.set('sort',sort);
    if (view !== (kind === 'projects' ? 'Cards' : 'List')) settings.set('view',view);
    const hash = '#' + kind + (settings.size ? '?' + settings : '');
    if (location.hash.split('?')[0] === '#' + kind) window.history.replaceState(null,'',hash);
  }, [kind, query, filter, sort, usualSort, view]);

  const columns = getColumns(kind,data);
  const projects = kind === 'projects';
  const matchesStatus = (status: string) => filter ? status === filter : !projects || status !== 'Archived';
  const rows = data[kind].filter(row => matchesStatus(filterValue(kind,row))
    && (!query || Object.values(row).some(value => typeof value === 'string' && value.toLowerCase().includes(query.trim().toLowerCase()))));
  if (sort === 'Name') rows.sort((a,b) => recordName(a,kind,data).localeCompare(recordName(b,kind,data)));
  if (sort === 'Oldest') rows.sort((a,b) => str(a,'updatedAt').localeCompare(str(b,'updatedAt')));
  if (sort === 'Due date') rows.sort((a,b) => (str(a,'deadline') || str(a,'targetDate') || '9999').localeCompare(str(b,'deadline') || str(b,'targetDate') || '9999'));
  if (kind === 'tasks' && sort === 'Due date') rows.sort((a,b) => Number(a.status === 'Done') - Number(b.status === 'Done'));
  const statuses = [...new Set(data[kind].map(row => filterValue(kind,row)).filter(Boolean))].sort();
  const hasArchived = projects && statuses.includes('Archived');
  const hasFilters = Boolean(query || filter);
  const subtitle: Record<Collection, string> = {
    projects:'Plan builds and follow their progress.', tasks:'Schedule the work that moves each project forward.',
    inventory:'Find parts, track available stock and manage reservations.', bom:'Connect project requirements to stock and purchases.',
    purchases:'Track wishlist items, orders and received stock.', prints:'Plan P2S jobs, log slicer inputs and calculate print costs.',
  };

  const spools = kind === 'inventory' ? rows.filter(row => str(row,'material')) : [];
  const listed = rows.filter(row => !spools.includes(row));
  const owner = (row: WorkRecord) => kind === 'projects' ? row : data.projects.find(item => item.id === row.projectId);
  const partOf = (row: WorkRecord) => kind === 'inventory' ? row : data.inventory.find(item => item.id === row.itemId);
  // A column of identical boxes says nothing, so parts get one only once a picture is there to tell them apart.
  const pictured = ['inventory','bom','purchases'].includes(kind) && listed.some(row => str(row,'coverFileId') || str(partOf(row) ?? {},'coverFileId'));
  const mark = pictured ? (row: WorkRecord) => <PartPicture part={partOf(row)} line={kind === 'bom' ? row : undefined} />
    : kind === 'prints' ? (row: WorkRecord) => <PrintPicture row={row} data={data} />
    : kind === 'tasks' || kind === 'projects' ? (row: WorkRecord) => { const project = owner(row);return project && <ProjectMark row={project} />; } : undefined;

  function projectContext(row: WorkRecord,event: MouseEvent<HTMLElement>) {
    const anchor = event.currentTarget.querySelector<HTMLButtonElement>('.project-options-trigger');
    if (!anchor) return;
    event.preventDefault();
    const point = event.clientX || event.clientY ? { x:event.clientX,y:event.clientY } : undefined;
    setMenu({ row,anchor,point });
  }
  const projectButton = (row: WorkRecord) => <OptionsButton row={row} expanded={menu?.row.id === row.id} open={setMenu} />;
  const projectTile = (row: WorkRecord) => <div key={row.id} className="project-tile" onContextMenu={event => projectContext(row,event)}>
    <ProjectCard row={row} data={data} onClick={() => open(kind,row)} />{projectButton(row)}
  </div>;
  async function archiveProject(row: WorkRecord) {
    setArchiveResult(undefined);
    try {
      await patch('projects/' + row.id,{ status:'Archived',updatedAt:row.updatedAt });
      await refresh();
      filterRef.current?.focus();
      setArchiveResult({ projectId:row.id,message:label(row) + ' moved to Archived.' });
    } catch (error) { setArchiveResult({ error:errorText(error) }); }
  }

  return <>
    <div className="page-heading">
      <div><h1>{labels[kind]}</h1><p>{subtitle[kind]}</p></div>
      <div className="heading-actions">
        <ActionMenu label={kind === 'tasks' ? 'Export' : 'Import or export'}>
          {kind === 'tasks' ? <a href={apiUrl('tasks/export')}><Download size={16} /> Export tasks</a> : <>
            <button onClick={importCsv}><FileSpreadsheet size={16} /> Import CSV or Excel</button>
            <a href={apiUrl('csv/' + kind)}><Download size={16} /> Export {labels[kind]} CSV</a>
          </>}
        </ActionMenu>
        <button className="button primary" onClick={() => create(kind)}><Plus size={17} /> New {singular[kind]}</button>
      </div>
    </div>
    <div className="toolbar">
      <label className="filter-search"><Search size={16} /><input aria-label={'Search ' + labels[kind].toLowerCase()} placeholder={'Search ' + labels[kind].toLowerCase()} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="filter-select"><SlidersHorizontal size={15} /><select ref={filterRef} aria-label="Filter records" value={filter} onChange={event => setFilter(event.target.value)}><option value="">{projects ? 'Current projects' : kind === 'inventory' || kind === 'bom' ? 'All stock' : 'All statuses'}</option>{statuses.map(status => <option key={status}>{status}</option>)}</select></label>
      <label className="filter-select"><ArrowDown size={15} /><select aria-label="Sort records" value={sort} onChange={event => setSort(event.target.value)}><option value="Recent">Newest first</option><option value="Oldest">Oldest first</option><option>Name</option>{['tasks','projects'].includes(kind) && <option>Due date</option>}</select></label>
      {kind === 'projects' && <div className="segmented" aria-label="Project view">{[{name:'Cards',icon:LayoutGrid},{name:'List',icon:List},{name:'Board',icon:Columns3}].map(({name,icon:Icon}) =>
        <button type="button" key={name} aria-pressed={name === view} onClick={() => setView(name)}><Icon size={15} />{name}</button>)}</div>}
      {kind === 'inventory' && <button className="button" aria-pressed={history} onClick={() => setHistory(value => !value)}>Stock history</button>}
    </div>
    {archiveResult && (archiveResult.error || data.projects.some(row => row.id === archiveResult.projectId && row.status === 'Archived')) &&
      <Feedback error={archiveResult.error}>{archiveResult.message}</Feedback>}
    {menu && <ProjectActions target={menu} close={() => setMenu(undefined)} open={() => open(kind,menu.row)}
      edit={() => edit(kind,menu.row)} archive={() => void archiveProject(menu.row)} remove={() => { setArchiveResult(undefined);setDeleted('');setDeleting(menu.row); }} />}
    {deleting && <DeleteProject row={deleting} data={data} close={() => setDeleting(undefined)} deleted={async () => {
      await refresh();setDeleting(undefined);setDeleted(label(deleting) + ' was deleted.');filterRef.current?.focus();
    }} />}
    <Feedback>{deleted}</Feedback>
    {history && kind === 'inventory' && <StockHistory data={data} />}
    {!rows.length ? <section className="panel"><Empty picture={hasFilters ? undefined : emptyPicture(kind)} action={hasFilters ? <button className="button" onClick={() => { setQuery('');setFilter(''); }}>Clear filters</button>
      : hasArchived ? <button className="button" onClick={() => setFilter('Archived')}>View archived projects</button>
      : <button className="button" onClick={() => create(kind)}>Add {singular[kind]}</button>}>{hasFilters ? 'Nothing matches these filters.' : hasArchived ? 'No current projects.' : 'No ' + labels[kind].toLowerCase() + ' yet.'}</Empty></section>
      : kind === 'projects' && view === 'Cards' ? <div className="cards">{rows.map(projectTile)}</div>
        : kind === 'projects' && view === 'Board' ? <div className="board">
          {projectStates.filter(matchesStatus).map(status => <section key={status} className="board-column"><h2>{status}<span>{rows.filter(row => row.status === status).length}</span></h2>
            {rows.filter(row => row.status === status).map(projectTile)}
            {status !== 'Archived' && <button className="text-action" onClick={() => create(kind,{ status })}><Plus size={14} /> Add project</button>}
          </section>)}
        </div>
          : <>
            {spools.length > 0 && <SpoolShelf rows={spools} open={row => open(kind,row)} />}
            {listed.length > 0 && <>{spools.length > 0 && <h2 className="list-heading">Other parts</h2>}
              <RecordTable rows={listed} columns={columns} open={row => open(kind,row)} name={row => recordName(row,kind,data)} mark={mark}
                options={projects ? { button:projectButton, contextual:projectContext } : undefined} /></>}
          </>}
  </>;
}

function SpoolShelf({ rows,open }: { rows: WorkRecord[]; open: (row: WorkRecord) => void }) {
  return <section aria-labelledby="filament-heading" className="shelf"><h2 id="filament-heading" className="list-heading">Filament</h2><ul>{rows.map(row => {
    const { full } = spoolOf(row);
    return <li key={row.id}>{str(row,'coverFileId') ? <PartPicture part={row} /> : <Spool {...spoolOf(row)} />}
      <button className="record-link" onClick={() => open(row)}>{label(row)}</button>
      <span>{num(row,'available').toLocaleString('en-GB')} {str(row,'unit')}{full && ' of ' + full.toLocaleString('en-GB') + ' g'}</span>
      <small>{[str(row,'location'),num(row,'reserved') > 0 && num(row,'reserved').toLocaleString('en-GB') + ' reserved'].filter(Boolean).join(', ')}</small>
      {filterValue('inventory',row) === 'Low stock' && <Pill status="Low stock" />}
    </li>;
  })}</ul></section>;
}

const emptyPicture = (kind: Collection) => kind === 'prints' || kind === 'inventory' ? <Spool colour="" left={1} full={1} /> : <BuildPicture category={kind === 'projects' ? '3D printing' : ''} />;

function recordName(row: WorkRecord, kind: Collection, data: Workspace) {
  return kind === 'bom' ? label(data.inventory.find(item => item.id === row.itemId) ?? {}) : label(row);
}

function filterValue(kind: Collection, row: WorkRecord) {
  if (kind === 'inventory') return num(row,'available') < num(row,'minimum') ? 'Low stock' : 'In stock';
  if (kind === 'bom') return num(row,'shortage') ? 'Shortage' : 'Available';
  return str(row,'status');
}

function getColumns(kind: Collection, data: Workspace): Column[] {
  const text = (name: string,key: string): Column => ({ label: name, key, render: row => str(row,key) || '—' });
  const quantity = (name: string,key: string): Column => ({ label: name, key, render: row => num(row,key).toLocaleString('en-GB') });
  const status: Column = { label:'Status',render:row => <Pill status={filterValue(kind,row)} /> };
  const project: Column = { label:'Project',render:row => label(data.projects.find(item => item.id === row.projectId) ?? {}) || '—' };
  if (kind === 'projects') return [text('Category','category'),status,text('Priority','priority'),{label:'Target',render:row => dateLabel(str(row,'targetDate'))}];
  if (kind === 'tasks') return [project,status,text('Priority','priority'),{ label:'Deadline',render:row => dateLabel(str(row,'deadline')) }];
  if (kind === 'inventory') return [text('Location','location'),{label:'Available',render:row => <StockLevel row={row} />},quantity('Reserved','reserved'),status];
  if (kind === 'bom') return [project,{ label:'Covered',render:row => { const covered = Math.max(0,num(row,'required') - num(row,'shortage')), text = covered.toLocaleString('en-GB') + ' of ' + num(row,'required').toLocaleString('en-GB');
    return <span className="stock-level"><span>{text}</span><Meter name="Requirement covered" value={covered} max={num(row,'required')} text={text} problem={num(row,'shortage') > 0} /></span>; } },quantity('Reserved','reserved'),quantity('Shortage','shortage')];
  if (kind === 'purchases') return [text('Supplier','supplier'),{ ...status,render:row => { const at = purchaseSteps.indexOf(str(row,'status'));return <span className="stage"><Pill status={str(row,'status')} />{at >= 0 && <StageBar at={at} of={purchaseSteps.length} />}</span>; } },{ ...project,render:row => row.shares?.length ? row.shares.map(share => label(data.projects.find(item => item.id === share.projectId) ?? {})).join(', ') : project.render(row) },{label:'Order value',render:row => cash(num(row,'originalCost'),str(row,'currency') || 'SGD')}];
  return [{ label:'Material',render:row => [str(row,'material'),str(row,'colour')].filter(Boolean).join(', ') || '—' },quantity('Copies','copies'),status,{label:'Cost (SGD)',render:row => cash(typeof row.costs === 'object' && row.costs ? row.costs.total : 0)}];
}

function StockLevel({ row }: { row: WorkRecord }) {
  const low = num(row,'available') < num(row,'minimum');
  return <span className="stock-level"><span>{num(row,'available').toLocaleString('en-GB')} {str(row,'unit')}{low && <small> minimum {num(row,'minimum').toLocaleString('en-GB')}</small>}</span><StockMeter row={row} /></span>;
}

const purchaseSteps = ['To order','Ordered','Shipped','Received'];

export function RecordTable({ rows, columns, open, name = label, mark, options }: {
  rows: WorkRecord[]; columns: Column[]; open: (row: WorkRecord) => void; name?: (row: WorkRecord) => string; mark?: (row: WorkRecord) => ReactNode;
  options?: { button: (row: WorkRecord) => ReactNode; contextual: (row: WorkRecord,event: MouseEvent<HTMLTableRowElement>) => void };
}) {
  return <div className="table-wrap panel"><table role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Name</th>{columns.map(column => <th key={column.label} role="columnheader" scope="col">{column.label}</th>)}{options && <th scope="col" aria-label="Project options" />}</tr></thead>
    <tbody role="rowgroup">{rows.map(row => <tr key={row.id} role="row" onContextMenu={options && (event => options.contextual(row,event))}><th role="rowheader" scope="row">{mark?.(row)}<button className="record-link" onClick={() => open(row)}>{name(row)}</button></th>
      {columns.map(column => { const value = column.render(row);return <td key={column.label} role="cell" data-label={column.label} className={value === '—' ? 'blank' : undefined}>{value}</td>; })}
      {options && <td className="project-options-cell" role="cell">{options.button(row)}</td>}</tr>)}</tbody></table></div>;
}

export function StockHistory({ data, itemId }: { data: Workspace; itemId?: string }) {
  const [lines, setLines] = useState<StockLine[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<StockLine[]>('stock',{ signal:controller.signal }).then(setLines).catch(error => { if (!controller.signal.aborted) setError(errorText(error)); });
    return () => controller.abort();
  }, [data.inventory]);
  const visible = useMemo(() => lines?.filter(row => !itemId || row.itemId === itemId).slice(0,30),[lines,itemId]);
  return <section className="panel stock-history"><PanelTitle title="Stock history" />
    {error ? <Feedback error={error} /> : !lines ? <p className="loading" role="status">Loading stock history…</p>
      : visible?.length ? <ul className="history-list">{visible.map(row => <li key={row.id}><span><strong>{row.kind} · {row.quantity}</strong><small>{label(data.inventory.find(item => item.id === row.itemId) ?? {})}{row.note ? ' · ' + row.note : ''}</small></span><time>{dateLabel(row.createdAt)}</time></li>)}</ul>
        : <Empty>No stock transactions yet.</Empty>}
  </section>;
}

export function FieldSummary({ kind, row, data }: { kind: Collection; row: WorkRecord; data: Workspace }) {
  const summaries = fields(kind,data,row).filter(field => !['name','title','status',...(kind === 'projects' ? ['budget','targetDate'] : [])].includes(field.key) && row[field.key] !== '' && row[field.key] !== undefined && row[field.key] !== null);
  return <dl className="record-facts">{summaries.map(field => {
    const value = row[field.key];
    const option = field.options?.find(option => typeof option !== 'string' && option.value === value);
    const output = option && typeof option !== 'string' ? option.label : field.kind === 'toggle' ? (value ? 'Yes' : 'No')
      : typeof value === 'number' && field.label.endsWith('(SGD)') ? exactCash(value)
      : typeof value === 'number' && field.key === 'originalCost' ? exactCash(value,str(row,'currency') || 'SGD') : String(value);
    return <div key={field.key} className={field.wide ? 'full' : ''}><dt>{field.label.replace(/ \(SGD\)$/,'')}</dt><dd>{field.kind === 'url' ? <ExternalLink url={String(value)}>Open link</ExternalLink> : field.kind === 'date' ? dateLabel(output) : output}</dd></div>;
  })}</dl>;
}

export function ReceiveButton({ row, refresh }: { row: WorkRecord; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!['Ordered','Shipped'].includes(str(row,'status'))) return null;
  async function receive() {
    setBusy(true);
    setError('');
    try { await post('purchases/' + row.id + '/receive'); await refresh(); }
    catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }
  return <div className="receive">
    <button className="button primary" disabled={busy} onClick={() => void receive()}>{busy ? 'Receiving…' : 'Mark received'}</button>
    <p>{row.itemId ? 'Adds this quantity to the linked stock part once.' : 'Records receipt for this purchase.'}</p><Feedback error={error} />
  </div>;
}
