import { useState } from 'react';
import { Box, ClipboardList, FolderKanban, Inbox, Layers3, Package, Plus, Printer, type LucideIcon } from 'lucide-react';
import { apiUrl, cash, dateLabel, label, num, str, type Section, type WorkRecord, type Workspace } from './api';
import { Empty, Pill, Swatch } from './ui';

type OverviewKind = 'projects' | 'prints' | 'tasks' | 'requests' | 'inventory';

export const projectIcon = (category: string) => ({
  Electronics: 'violet', '3D printing': 'terra', 'Mechanical engineering': 'blue', 'Home laboratory': 'green', 'Room improvements': 'amber',
})[category] || 'green';

export function ProjectMark({ row, size = 19 }: { row: WorkRecord; size?: number }) {
  const category = str(row,'category');
  const cover = str(row,'coverFileId');
  const [failed,setFailed] = useState('');
  const Glyph = category === '3D printing' ? Layers3 : category === 'Electronics' ? Box : FolderKanban;
  return <span className={'project-mark ' + projectIcon(category)}>{cover && failed !== cover ? <img alt="" loading="lazy" src={apiUrl('files/' + cover + '?preview=1')} onError={() => setFailed(cover)} /> : <Glyph size={size} />}</span>;
}

export function Overview({ data, go, open, create }: {
  data: Workspace; go: (section: Section) => void; open: (kind: OverviewKind, row: WorkRecord) => void; create: () => void;
}) {
  const today = new Date();
  const iso = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0,10);
  const active = data.projects.filter(row => !['Completed','Archived','On hold'].includes(str(row,'status')));
  const openTasks = data.tasks.filter(row => row.status !== 'Done');
  const late = openTasks.filter(row => str(row,'deadline') && str(row,'deadline') < iso);
  const queue = data.prints.filter(row => ['Backlog','Queued','Printing','Failed'].includes(str(row,'status')));
  const purchases = data.purchases.filter(row => !['Received','Cancelled'].includes(str(row,'status')));
  const requests = data.requests.filter(row => ['Submitted','Under review','Awaiting clarification','Quoted','Approved'].includes(str(row,'status')));
  const low = data.inventory.filter(row => num(row,'available') < num(row,'minimum'));
  const sections = new Set(data.settings.dashboard);
  const budget = data.projects.reduce((total,row) => total + num(row,'budget'),0);
  const spend = data.purchases.filter(row => row.status === 'Received' && typeof row.actualSgd === 'number').reduce((total,row) => total + num(row,'actualSgd'),0);
  const date = new Intl.DateTimeFormat('en-GB',{ weekday:'long',day:'numeric',month:'long' }).format(today);
  const upcoming = openTasks.filter(row => !late.includes(row)).sort((a,b) => (str(a,'deadline') || '9999').localeCompare(str(b,'deadline') || '9999'));
  const stats: { title: string; count: number; detail: string; section: Section }[] = [
    { title:'Open requests', count:requests.length, detail:requests.length ? 'From friends' : 'Nothing waiting',section:'requests' },
    { title:'Open tasks', count:openTasks.length, detail:late.length ? late.length + ' overdue' : 'None overdue',section:'tasks' },
    { title:'Prints to do', count:queue.length, detail:queue.filter(row => row.status === 'Printing').length + ' printing now',section:'prints' },
    { title:'Parts to restock', count:low.length, detail:low.length ? 'Below their minimum' : 'Stock is fine',section:'inventory' },
  ];
  const attention: { kind: OverviewKind; row: WorkRecord; note: string; icon: LucideIcon }[] = [
    ...data.requests.filter(row => row.status === 'Submitted').map(row => ({ kind:'requests' as const,row,icon:Inbox,note:'New request from ' + (str(row,'requester') || 'a friend') })),
    ...data.requests.filter(row => row.status === 'Approved').map(row => ({ kind:'requests' as const,row,icon:Inbox,note:'Approved and ready for the print queue' })),
    ...data.prints.filter(row => row.status === 'Failed' && !data.prints.some(print => print.reprintOf === row.id)).map(row => ({ kind:'prints' as const,row,icon:Printer,note:'Print failed' })),
    ...late.map(row => ({ kind:'tasks' as const,row,icon:ClipboardList,note:'Overdue since ' + dateLabel(str(row,'deadline')) })),
    ...low.map(row => ({ kind:'inventory' as const,row,icon:Package,note:num(row,'available') + ' ' + str(row,'unit') + ' available, minimum ' + num(row,'minimum') })),
  ].filter(item => sections.has(item.kind));
  const activity = [
    ...data.projects.map(row => ({ row, kind:'projects' as const, icon:FolderKanban, text:'Project updated' })),
    ...data.tasks.map(row => ({ row, kind:'tasks' as const, icon:ClipboardList, text:'Task updated' })),
    ...data.prints.map(row => ({ row, kind:'prints' as const, icon:Printer, text:'Print job updated' })),
    ...data.requests.map(row => ({ row, kind:'requests' as const, icon:Inbox, text:'Request ' + str(row,'status').toLowerCase() })),
  ].sort((a,b) => str(b.row,'updatedAt').localeCompare(str(a.row,'updatedAt'))).slice(0,5);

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
    <div className="overview-grid"><div className="overview-column">
      {attention.length > 0 && <section className="panel" aria-labelledby="attention-heading">
        <PanelTitle headingId="attention-heading" title="Needs your attention" />
        {attention.slice(0,5).map(({ kind,row,note,icon:Icon }) => <button className="simple-row" key={kind + row.id} onClick={() => open(kind,row)}>
          <span className="task-dot"><Icon size={16} /></span><span className="row-copy"><strong>{label(row)}</strong><small>{note}</small></span>
        </button>)}
        {attention.length > 5 && <p className="panel-note">And {attention.length - 5} more. The totals above open each list.</p>}
      </section>}
      {sections.has('projects') && <section className="panel" aria-labelledby="active-projects-heading">
        <PanelTitle headingId="active-projects-heading" title="Active projects" action="All projects" onClick={() => go('projects')} />
        {active.length ? <div>
          {active.slice(0,4).map(row => {
            const tasks = data.tasks.filter(task => task.projectId === row.id);
            const done = tasks.filter(task => task.status === 'Done').length;
            const progress = tasks.length ? Math.round(done / tasks.length * 100) : 0;
            return <button className="project-line" key={row.id} onClick={() => open('projects',row)}>
              <ProjectMark row={row} />
              <span className="row-copy"><strong>{label(row)}</strong><small>{str(row,'category')}</small></span>
              <span className="row-progress"><progress value={progress} max="100" aria-label={'Task progress for ' + label(row)} /><small>{tasks.length ? done + '/' + tasks.length + ' tasks' : 'No tasks'}</small></span>
              <Pill status={str(row,'status')} />
            </button>;
          })}
        </div> : <Empty action={<button className="button" onClick={create}>Create a project</button>}>No active projects yet.</Empty>}
      </section>}
      {sections.has('tasks') && <section className="panel">
        <PanelTitle title="Upcoming tasks" action="All tasks" onClick={() => go('tasks')} />
        {upcoming.length ? upcoming.slice(0,5).map(row => <button className="simple-row" key={row.id} onClick={() => open('tasks',row)}>
          <span className="row-copy"><strong>{label(row)}</strong><small>{label(data.projects.find(project => project.id === row.projectId) ?? {})}</small></span>
          <small>{dateLabel(str(row,'deadline'))}</small>
        </button>) : <Empty>Nothing else is due.</Empty>}
      </section>}
    </div><div className="overview-column">
      {sections.has('prints') && <section className="panel queue-panel">
        <PanelTitle title="Print queue" action="View queue" onClick={() => go('prints')} />
        {queue.length ? <div>
          {queue.slice(0,3).map(row => <button className="simple-row" key={row.id} onClick={() => open('prints',row)}>
            <Swatch colour={str(row,'colour')} /><span className="row-copy"><strong>{label(row)}</strong><small>{str(row,'material')}, {num(row,'copies')} {num(row,'copies') === 1 ? 'copy' : 'copies'}</small></span>
            <Pill status={str(row,'status')} />
          </button>)}
        </div> : <Empty>The queue is clear.</Empty>}
      </section>}
      {(sections.has('purchases') || sections.has('spend')) && <section className="panel">
        <PanelTitle title="Purchases" action="All purchases" onClick={() => go('purchases')} />
        {sections.has('purchases') && <button className="simple-row" onClick={() => go('purchases')}><span className="row-copy"><strong>Still to buy or receive</strong></span><strong>{purchases.length}</strong></button>}
        {sections.has('spend') && <div className="spend"><span><small>Project budgets</small><strong>{cash(budget)}</strong></span><span><small>Recorded spend</small><strong>{cash(spend)}</strong></span></div>}
      </section>}
      {sections.has('activity') && <section className="panel">
        <PanelTitle title="Recent activity" />
        {activity.length ? activity.map(({ row,kind,icon:Icon,text }) => <button className="simple-row" key={row.id} onClick={() => open(kind,row)}>
          <span className="task-dot"><Icon size={16} /></span><span className="row-copy"><strong>{label(row)}</strong><small>{text}</small></span><small>{dateLabel(str(row,'updatedAt'))}</small>
        </button>) : <Empty>Updates will appear as you work.</Empty>}
      </section>}
    </div></div>
  </>;
}

export function PanelTitle({ title, headingId, action, onClick }: { title: string; headingId?: string; action?: string; onClick?: () => void }) {
  return <div className="panel-title"><h2 id={headingId}>{title}</h2>{action && <button className="text-action" onClick={onClick}>{action}</button>}</div>;
}
