import { useState } from 'react';
import { Package, Plus } from 'lucide-react';
import { cash, counted, dateLabel, label, num, str, type Section, type WorkRecord, type Workspace } from './api';
import { Meter, PrintPicture, ProjectCover, ProjectMark, Spool, StockMeter, projectTasks, spoolOf } from './pictures';
import { Empty, Pill } from './ui';

type OverviewKind = 'projects' | 'prints' | 'tasks' | 'requests' | 'inventory';

export function Overview({ data, go, open, create }: {
  data: Workspace; go: (section: Section) => void; open: (kind: OverviewKind, row: WorkRecord) => void; create: () => void;
}) {
  const today = new Date();
  const iso = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0,10);
  const active = data.projects.filter(row => !['Completed','Archived','On hold'].includes(str(row,'status')));
  const openTasks = data.tasks.filter(row => row.status !== 'Done');
  const late = openTasks.filter(row => str(row,'deadline') && str(row,'deadline') < iso);
  const order = ['Printing','Failed','Queued','Backlog'];
  const queue = data.prints.filter(row => order.includes(str(row,'status'))).sort((a,b) => order.indexOf(str(a,'status')) - order.indexOf(str(b,'status')));
  const purchases = data.purchases.filter(row => !['Received','Cancelled'].includes(str(row,'status')));
  const requests = data.requests.filter(row => ['Submitted','Under review','Awaiting clarification','Quoted','Approved'].includes(str(row,'status')));
  const low = data.inventory.filter(row => num(row,'available') < num(row,'minimum'));
  const sections = new Set(data.settings.dashboard);
  const budget = data.projects.reduce((total,row) => total + num(row,'budget'),0);
  const paid = data.purchases.filter(row => row.status === 'Received' && typeof row.actualSgd === 'number');
  const spend = paid.reduce((total,row) => total + num(row,'actualSgd'),0);
  // Only money recorded against a project can be measured against project budgets.
  const projectSpend = data.projects.reduce((total,row) => total + spentOn(row,data),0);
  const date = new Intl.DateTimeFormat('en-GB',{ weekday:'long',day:'numeric',month:'long' }).format(today);
  const upcoming = openTasks.filter(row => !late.includes(row)).sort((a,b) => (str(a,'deadline') || '9999').localeCompare(str(b,'deadline') || '9999'));
  const stats: { title: string; count: number; detail: string; section: Section }[] = [
    { title:'Open requests', count:requests.length, detail:requests.length ? 'From friends' : 'Nothing waiting',section:'requests' },
    { title:'Open tasks', count:openTasks.length, detail:late.length ? late.length + ' overdue' : 'None overdue',section:'tasks' },
    { title:'Prints to do', count:queue.length, detail:queue.filter(row => row.status === 'Printing').length + ' printing now',section:'prints' },
    { title:'Parts to restock', count:low.length, detail:low.length ? 'Below their minimum' : 'Stock is fine',section:'inventory' },
  ];
  const project = (row: WorkRecord) => data.projects.find(item => item.id === row.projectId);
  const attention: { kind: OverviewKind; row: WorkRecord; note: string }[] = [
    ...data.requests.filter(row => row.status === 'Submitted').map(row => ({ kind:'requests' as const,row,note:'New request from ' + (str(row,'requester') || 'a friend') })),
    ...data.requests.filter(row => row.status === 'Approved').map(row => ({ kind:'requests' as const,row,note:'Approved and ready for the print queue' })),
    ...data.prints.filter(row => row.status === 'Failed' && !data.prints.some(print => print.reprintOf === row.id)).map(row => ({ kind:'prints' as const,row,note:'Print failed' })),
    ...late.map(row => ({ kind:'tasks' as const,row,note:'Overdue since ' + dateLabel(str(row,'deadline')) })),
    ...low.map(row => ({ kind:'inventory' as const,row,note:num(row,'available') + ' ' + str(row,'unit') + ' available, minimum ' + num(row,'minimum') })),
  ].filter(item => sections.has(item.kind));
  const picture = (kind: OverviewKind,row: WorkRecord) => {
    const owner = kind === 'projects' ? row : project(row);
    if (kind === 'prints' || kind === 'requests') return <PrintPicture row={row} data={data} />;
    if (kind === 'inventory' && str(row,'material')) return <span className="print-picture"><Spool {...spoolOf(row)} /></span>;
    return owner ? <ProjectMark row={owner} /> : <span className="project-mark muted"><Package size={19} /></span>;
  };
  const spools = data.inventory.filter(row => str(row,'material') && num(row,'available') > 0);
  const activity = [
    ...data.projects.map(row => ({ row, kind:'projects' as const, text:'Project updated' })),
    ...data.tasks.map(row => ({ row, kind:'tasks' as const, text:'Task updated' })),
    ...data.prints.map(row => ({ row, kind:'prints' as const, text:'Print job updated' })),
    ...data.requests.map(row => ({ row, kind:'requests' as const, text:'Request ' + str(row,'status').toLowerCase() })),
  ].sort((a,b) => str(b.row,'updatedAt').localeCompare(str(a.row,'updatedAt'))).slice(0,3);

  return <>
    <div className="page-heading overview-heading">
      <div><h1>Workshop overview</h1><p>{date}</p></div>
      <button className="button primary" onClick={create}><Plus size={17} /> New project</button>
    </div>
    <div className="stats-grid">
      {stats.filter(stat => sections.has(stat.section)).map(({ title,count,detail,section }) =>
        <button key={title} className="stat" onClick={() => go(section)}>
          <span className="stat-number">{count}</span><strong>{title}</strong><span className="stat-detail">{detail}</span>
        </button>)}
    </div>
    {sections.has('projects') && <section className="project-row" aria-labelledby="active-projects-heading">
      <PanelTitle headingId="active-projects-heading" title="Active projects" action="All projects" onClick={() => go('projects')} />
      {active.length ? <div className="project-shelf">{active.slice(0,4).map(row => <ProjectCard key={row.id} row={row} data={data} onClick={() => open('projects',row)} />)}</div>
        : <div className="panel"><Empty action={<button className="button" onClick={create}>Create a project</button>}>No active projects yet.</Empty></div>}
    </section>}
    <div className="overview-grid"><div className="overview-column">
      {attention.length > 0 && <section className="panel" aria-labelledby="attention-heading">
        <PanelTitle headingId="attention-heading" title="Needs your attention" />
        {attention.slice(0,5).map(({ kind,row,note }) => <button className="simple-row" key={kind + row.id} onClick={() => open(kind,row)}>
          {picture(kind,row)}<span className="row-copy"><strong>{label(row)}</strong><small>{note}</small></span>
          {kind === 'inventory' && <span className="row-meter" aria-hidden="true"><StockMeter row={row} /></span>}
        </button>)}
        {attention.length > 5 && <p className="panel-note">And {attention.length - 5} more. The totals above open each list.</p>}
      </section>}
      {sections.has('tasks') && <ComingUp tasks={upcoming} data={data} iso={iso} today={today} all={() => go('tasks')} open={row => open('tasks',row)} />}
      {sections.has('activity') && <section className="panel">
        <PanelTitle title="Recent activity" />
        {activity.length ? activity.map(({ row,kind,text }) => <button className="simple-row" key={row.id} onClick={() => open(kind,row)}>
          {picture(kind,row)}<span className="row-copy"><strong>{label(row)}</strong><small>{text}</small></span><small>{dateLabel(str(row,'updatedAt'))}</small>
        </button>) : <Empty>Updates will appear as you work.</Empty>}
      </section>}
    </div><div className="overview-column">
      {sections.has('prints') && <section className="panel queue-panel">
        <PanelTitle title="Print queue" action="View queue" onClick={() => go('prints')} />
        {queue.length ? <div>
          {queue.slice(0,4).map(row => <button className={'simple-row' + (row.status === 'Printing' ? ' is-printing' : '')} key={row.id} onClick={() => open('prints',row)}>
            <PrintPicture row={row} data={data} /><span className="row-copy"><strong>{label(row)}</strong><small>{printFacts(row)}</small></span>
            <Pill status={str(row,'status')} />
          </button>)}
        </div> : <Empty>The queue is clear.</Empty>}
      </section>}
      {sections.has('inventory') && spools.length > 0 && <section className="panel">
        <PanelTitle title="Filament" action="All stock" onClick={() => go('inventory')} />
        <div className="mini-shelf">{spools.slice(0,6).map(row => <button key={row.id} onClick={() => open('inventory',row)}>
          <Spool {...spoolOf(row)} /><strong>{label(row)}</strong><small>{num(row,'available').toLocaleString('en-GB')} {str(row,'unit')}</small>
        </button>)}</div>
      </section>}
      {(sections.has('purchases') || sections.has('spend')) && <section className="panel">
        <PanelTitle title="Purchases" action="All purchases" onClick={() => go('purchases')} />
        {sections.has('spend') && <div className="spend">
          <strong className="spend-total">{cash(spend)}</strong><small>{budget > 0 && projectSpend === spend ? 'spent of ' + cash(budget) + ' in project budgets' : 'recorded spend'}</small>
          {budget > 0 && <><Meter name="Project budgets used" value={projectSpend} max={budget} problem={projectSpend > budget} text={cash(projectSpend) + ' of ' + cash(budget)} />
            {projectSpend !== spend && <small>{cash(projectSpend)} of {cash(budget)} in project budgets</small>}</>}
        </div>}
        {sections.has('purchases') && <button className="simple-row" onClick={() => go('purchases')}><span className="row-copy"><strong>Still to buy or receive</strong></span><strong>{purchases.length}</strong></button>}
      </section>}
    </div></div>
  </>;
}

/** Recorded spending on one project, counting only its share of a split purchase. */
export function spentOn(project: WorkRecord,data: Workspace) {
  return data.purchases.filter(row => row.status === 'Received').reduce((total,row) => total + (row.shares?.length
    ? row.shares.filter(share => share.projectId === project.id).reduce((sum,share) => sum + (share.actualSgd ?? 0),0)
    : row.projectId === project.id ? num(row,'actualSgd') : 0),0);
}

function printFacts(row: WorkRecord) {
  const copies = num(row,'copies'), minutes = num(row,'minutes') * copies;
  const time = minutes >= 60 ? Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + Math.round(minutes % 60) + ' min' : '') : Math.round(minutes) + ' min';
  return [str(row,'material'),copies + (copies === 1 ? ' copy' : ' copies'),minutes > 0 && time].filter(Boolean).join(', ');
}

export function ProjectCard({ row,data,onClick }: { row: WorkRecord; data: Workspace; onClick: () => void }) {
  return <button className="project-card panel" onClick={onClick}>
    <ProjectCover row={row} data={data} />
    <span className="project-card-copy"><strong>{label(row)}</strong><span><Pill status={str(row,'status')} /><small>{projectTasks(row,data).text}</small></span></span>
  </button>;
}

const dayKey = (start: Date,offset: number) => {
  const day = new Date(start.getFullYear(),start.getMonth(),start.getDate() + offset,12);
  return { day,key:[day.getFullYear(),String(day.getMonth() + 1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-') };
};

/** Two weeks at a glance. Choosing a day narrows the list below it. */
function ComingUp({ tasks,data,iso,today,all,open }: { tasks: WorkRecord[]; data: Workspace; iso: string; today: Date; all: () => void; open: (row: WorkRecord) => void }) {
  const [chosen,setChosen] = useState('');
  const shown = chosen ? tasks.filter(row => row.deadline === chosen) : tasks.slice(0,4);
  const project = (row: WorkRecord) => data.projects.find(item => item.id === row.projectId);
  return <section className="panel" aria-labelledby="coming-heading">
    <PanelTitle headingId="coming-heading" title="Coming up" action="All tasks" onClick={all} />
    <div className="day-strip">{Array.from({ length:14 },(_,offset) => {
      const { day,key } = dayKey(today,offset);
      const due = tasks.filter(row => row.deadline === key).length;
      const face = <><small>{offset ? day.toLocaleDateString('en-GB',{ weekday:'short' }) : 'Today'}</small><strong>{day.getDate()}</strong><span>{Array.from({ length:Math.min(due,3) },(_,index) => <i key={index} />)}</span></>;
      const name = offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : day.toLocaleDateString('en-GB',{ weekday:'long',day:'numeric',month:'long' });
      return due ? <button key={key} className={key === iso ? 'is-today' : undefined} aria-pressed={chosen === key} aria-label={name + ', ' + counted(due,'task')} onClick={() => setChosen(old => old === key ? '' : key)}>{face}</button>
        : <span key={key} className={key === iso ? 'is-today' : undefined} aria-hidden="true">{face}</span>;
    })}</div>
    {shown.length ? shown.map(row => { const owner = project(row);return <button className="simple-row" key={row.id} onClick={() => open(row)}>
      {owner && <ProjectMark row={owner} />}<span className="row-copy"><strong>{label(row)}</strong><small>{label(owner ?? {})}</small></span><small>{dateLabel(str(row,'deadline'))}</small>
    </button>; }) : <Empty>Nothing else is due.</Empty>}
  </section>;
}

export function PanelTitle({ title, headingId, action, onClick }: { title: string; headingId?: string; action?: string; onClick?: () => void }) {
  return <div className="panel-title"><h2 id={headingId}>{title}</h2>{action && <button className="text-action" onClick={onClick}>{action}</button>}</div>;
}
