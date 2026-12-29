import { useEffect, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { api, cash, errorText, label, num, patch, post, str, type WorkRecord, type Workspace } from './api';
import { count, decimal, input, link, notes, options, startingValues, type Field } from './fields';
import { Empty, Feedback, Form } from './ui';

type ComponentSpec = WorkRecord & { name: string };
type Requirement = Omit<ComponentSpec,'id'> & { specId: string; name: string; quantity: number; bomId: string | null };
type Editor = { kind:'brief' | 'new' | 'reuse' } | { kind:'requirement' | 'specification' | 'unlink'; row:Requirement };

const specFields = [
  input('name','Component name',{ required:true }),input('voltage','Required voltage'),
  input('current','Required current'),input('dimensions','Dimensions'),input('connector','Connector'),
  input('material','Material'),notes('compatibility','Compatibility requirements'),notes('alternatives','Acceptable alternatives'),
];
const textFields = [
  notes('description','Description'),notes('goals','Intended functionality'),notes('requirements','Requirements'),
  notes('constraints','Constraints'),notes('technicalSpecifications','Technical specifications'),notes('designDecisions','Design decisions'),
  notes('research','Research notes'),notes('rejectedAlternatives','Rejected alternatives'),notes('questions','Open questions'),
];
const urlFields = [
  input('referenceUrl','Research URL',{ kind:'url' }),input('datasheetUrl','Datasheet URL',{ kind:'url' }),
  input('wiringUrl','Wiring diagram URL',{ kind:'url' }),
];

export function ProjectContext({ project, workspace, refresh, showBom, showFiles }: {
  project:WorkRecord; workspace:Workspace; refresh:() => Promise<void>; showBom:() => void; showFiles:() => void;
}) {
  const [editor,setEditor] = useState<Editor>();
  const [snapshot,setSnapshot] = useState<{ requirements:Requirement[]; library:ComponentSpec[] }>();
  const [loadError,setLoadError] = useState('');
  const [reload,setReload] = useState(0);
  const path = 'projects/' + project.id + '/requirements';
  const close = () => setEditor(undefined);
  const saved = () => { setReload(value => value + 1); close(); };
  const lines = workspace.bom.filter(row => row.projectId === project.id);
  const peers = options(workspace.projects.filter(row => row.id !== project.id));
  const projectFields = [...textFields,...urlFields,decimal('budget','Budget (SGD)'),link('relatedId','Related project',peers),link('subassemblyOf','Subassembly of',peers)];
  const availableLibrary = snapshot?.library.filter(spec => !snapshot.requirements.some(requirement => requirement.specId === spec.id)) ?? [];
  const requirementFields: Field[] = [
    count('quantity','Required quantity',1,{ min:1,required:true }),
    link('bomId','Selected BOM line',lines.map(line => ({ value:line.id,label:label(workspace.inventory.find(item => item.id === line.itemId) ?? {}) + ' · ' + num(line,'required') + ' required' }))),
  ];

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api<Requirement[]>(path,{ signal:controller.signal }),api<ComponentSpec[]>('component-specs',{ signal:controller.signal })])
      .then(([requirements,library]) => { if (!controller.signal.aborted) { setSnapshot({ requirements,library });setLoadError(''); } })
      .catch(error => { if (!controller.signal.aborted) setLoadError(errorText(error)); });
    return () => controller.abort();
  },[path,reload]);

  const brief = textFields.filter(field => str(project,field.key));
  const refs = urlFields.filter(field => str(project,field.key));
  const contextRecord = editor && 'row' in editor ? { ...editor.row,id:editor.row.specId } as WorkRecord : undefined;

  return <section className="project-context">
    <div className="panel inset">
      <div className="inline-actions"><h3>Project context</h3><button className="button" onClick={() => setEditor({ kind:'brief' })}>Edit context</button></div>
      <div className="context-links">
        <span><small>Budget</small><strong>{cash(num(project,'budget'))}</strong></span>
        <span><small>BOM</small><button className="text-action" onClick={showBom}>{lines.length} {lines.length === 1 ? 'line' : 'lines'} · {lines.filter(row => num(row,'shortage') > 0).length} short <ArrowRight size={13} /></button></span>
        <span><small>Design files</small><button className="text-action" onClick={showFiles}>Project files <ArrowRight size={13} /></button></span>
      </div>
      {editor?.kind === 'brief' ? <Form fields={projectFields} initial={startingValues(projectFields,project)} submit="Save context" close={close}
        save={async values => { await patch('projects/' + project.id,{ ...values,updatedAt:project.updatedAt });await refresh();close(); }} />
        : <dl className="context-facts">
          {brief.map(field => <div key={field.key}><dt>{field.label}</dt><dd>{str(project,field.key)}</dd></div>)}
          {refs.map(field => <div key={field.key}><dt>{field.label}</dt><dd><a href={str(project,field.key)} target="_blank" rel="noreferrer">Open reference</a></dd></div>)}
          {['relatedId','subassemblyOf'].map((key,index) => {
            const target = workspace.projects.find(row => row.id === project[key]);
            return target ? <div key={key}><dt>{index ? 'Subassembly of' : 'Related project'}</dt><dd>{label(target)}</dd></div> : null;
          })}
        </dl>}
    </div>
    <div className="panel inset">
      <div className="inline-actions"><h3>Component requirements</h3>
        <button className="button" onClick={() => setEditor({ kind:'new' })}><Plus size={15} /> New specification</button>
        {availableLibrary.length > 0 && <button className="button" onClick={() => setEditor({ kind:'reuse' })}>Reuse specification</button>}
      </div>
      <Feedback error={loadError} />
      {loadError && <button className="button" onClick={() => setReload(value => value + 1)}>Reload specifications</button>}
      {snapshot?.requirements.length === 0 && <Empty>Add a specification before choosing a part, or link one to the current BOM.</Empty>}
      {snapshot?.requirements.map(row => {
        const line = lines.find(line => line.id === row.bomId);
        const part = workspace.inventory.find(item => item.id === line?.itemId);
        const alternative = workspace.inventory.find(item => item.id === line?.alternativeId);
        return <article className="context-requirement" key={row.specId}>
          <h4>{row.name} · {row.quantity} required</h4>
          <p>{part ? label(part) + ' · ' + num(part,'available') + ' available · ' + num(line ?? {},'reserved') + ' reserved here · ' + num(line ?? {},'shortage') + ' short' : 'No BOM part selected'}</p>
          {alternative && <p>Inventory alternative · {label(alternative)}</p>}
          {specFields.some(field => field.key !== 'name' && row[field.key]) && <dl className="context-facts">
            {specFields.filter(field => field.key !== 'name' && typeof row[field.key] === 'string' && row[field.key])
              .map(field => <div key={field.key}><dt>{field.label}</dt><dd>{String(row[field.key])}</dd></div>)}
          </dl>}
          <div className="inline-actions">
            <button className="text-action" onClick={() => setEditor({ kind:'requirement',row })}>Edit project allocation</button>
            <button className="text-action" onClick={() => setEditor({ kind:'specification',row })}>Edit reusable specification</button>
            <button className="text-action" onClick={() => setEditor({ kind:'unlink',row })}>Unlink</button>
          </div>
        </article>;
      })}
      {editor?.kind === 'new' && <Form key="new" fields={[...specFields,...requirementFields]} close={close} submit="Save specification"
        save={async values => { const { quantity,bomId,...specification } = values;await post(path,{ quantity,bomId,specification });saved(); }} />}
      {editor?.kind === 'reuse' && <Form key="reuse" fields={[link('specId','Reusable specification',options(availableLibrary),true),...requirementFields]} close={close}
        submit="Link specification" save={async values => { await post(path,values);saved(); }} />}
      {editor?.kind === 'requirement' && <Form key={'allocation:' + editor.row.specId} fields={requirementFields}
        initial={startingValues(requirementFields,contextRecord)} close={close} submit="Save allocation"
        save={async values => { await post(path,{ ...values,specId:editor.row.specId });saved(); }} />}
      {editor?.kind === 'specification' && <>
        <p className="muted-text">Specification edits apply to every linked project in this workspace.</p>
        <Form key={'specification:' + editor.row.specId} fields={specFields} initial={startingValues(specFields,contextRecord)} close={close} submit="Save specification"
          save={async values => { await patch('component-specs/' + editor.row.specId,values);saved(); }} />
      </>}
      {editor?.kind === 'unlink' && <Form key={'unlink:' + editor.row.specId} fields={[]} close={close} submit="Confirm unlink"
        save={async () => { await api(path + '?spec=' + encodeURIComponent(editor.row.specId),{ method:'DELETE' });saved(); }}>
        {() => <p>Unlink {editor.row.name} from this project? The reusable specification and any existing BOM line stay available.</p>}
      </Form>}
    </div>
  </section>;
}
