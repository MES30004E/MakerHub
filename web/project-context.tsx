import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { OnshapeDocuments } from './applications';
import { api, cash, errorText, label, num, patch, post, str, type WorkRecord, type Workspace } from './api';
import { count, decimal, input, link, notes, options, startingValues, type Field } from './fields';
import { SupplierOffers } from './supplier-offers';
import { PartPicture, RecordPicture } from './pictures';
import { PictureEditor } from './picture-editor';
import { Empty, Feedback, Form } from './ui';

type ComponentSpec = WorkRecord & { name: string };
type Requirement = Omit<ComponentSpec,'id'> & { specId: string; name: string; quantity: number; bomId: string | null };
type Editor = { kind:'brief' | 'new' | 'reuse' } | { kind:'requirement' | 'specification' | 'unlink' | 'part' | 'suppliers' | 'picture'; row:Requirement };
type MaterialPlan = {
  projects: { id:string; name:string; copies:number }[];
  parts: { id:string; name:string; unit:string; required:number; issued:number; reserved:number; available:number; shortage:number }[];
  unselected: { id:string; name:string; required:number }[];
};
const quantityFormat = new Intl.NumberFormat('en-SG');
const assemblyQuantity = count('subassemblyQuantity','Copies per parent assembly',1,{ min:1,max:1_000_000,required:true,help:'Applies when this project is linked to a parent assembly.' });
const balanceFields = [['Required','required'],['Issued','issued'],['Reserved here','reserved'],['Unreserved','available']] as const;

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

export function ProjectContext({ project, workspace, refresh, showBom, showFiles, openPurchase }: {
  project:WorkRecord; workspace:Workspace; refresh:() => Promise<void>; showBom:() => void; showFiles:() => void; openPurchase:(row:WorkRecord) => void;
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
  const projectFields = [...textFields,...urlFields,decimal('budget','Budget (SGD)'),link('relatedId','Related project',peers),link('subassemblyOf','Subassembly of',peers),assemblyQuantity];
  const availableLibrary = snapshot?.library.filter(spec => !snapshot.requirements.some(requirement => requirement.specId === spec.id)) ?? [];
  const requirementFields: Field[] = [
    count('quantity','Required quantity',1,{ min:1,required:true }),
    link('bomId','Selected BOM line',lines.map(line => ({ value:line.id,label:label(workspace.inventory.find(item => item.id === line.itemId) ?? {}) + ' · ' + num(line,'required') + ' required' }))),
  ];
  const partFields = [link('itemId','Stock part',workspace.inventory.map(item => ({ value:item.id,label:label(item) + ' · ' + num(item,'available') + ' ' + str(item,'unit') + ' available' })),true,{ wide:true })];
  const chosenLine = editor?.kind === 'suppliers' ? lines.find(line => line.id === editor.row.bomId) : undefined;
  const chosenPart = workspace.inventory.find(item => item.id === chosenLine?.itemId);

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
        <span><small>BOM</small><button className="text-action" onClick={showBom}>{lines.length} {lines.length === 1 ? 'line' : 'lines'}, {lines.filter(row => num(row,'shortage') > 0).length} short</button></span>
        <span><small>Design files</small><button className="text-action" onClick={showFiles}>Project files</button></span>
      </div>
      {editor?.kind === 'brief' ? <Form fields={projectFields} initial={startingValues(projectFields,project)} submit="Save context" close={close}
        save={async values => { await patch('projects/' + project.id,{ ...values,updatedAt:project.updatedAt });await refresh();close(); }} />
        : <dl className="context-facts">
          {brief.map(field => <div key={field.key}><dt>{field.label}</dt><dd>{str(project,field.key)}</dd></div>)}
          {refs.map(field => <div key={field.key}><dt>{field.label}</dt><dd><a href={str(project,field.key)} target="_blank" rel="noreferrer">Open reference</a></dd></div>)}
          {['relatedId','subassemblyOf'].map((key,index) => {
            const target = workspace.projects.find(row => row.id === project[key]);
            return target ? <div key={key}><dt>{index ? 'Subassembly of' : 'Related project'}</dt><dd>{label(target)}{index ? ' · ' + quantityFormat.format(num(project,'subassemblyQuantity') || 1) + ' per assembly' : ''}</dd></div> : null;
          })}
        </dl>}
    </div>
    <OnshapeDocuments project={project} refresh={refresh} />
    {workspace.projects.some(row => row.subassemblyOf === project.id) && <AssemblyPlan projectId={project.id} workspace={workspace} />}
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
        const own = str(row as unknown as WorkRecord,'coverFileId');
        return <article className="context-requirement" key={row.specId}>
          {own ? <RecordPicture key={own} id={own} /> : part && str(part,'coverFileId') ? <PartPicture part={part} /> : null}
          <h4>{row.name} · {row.quantity} required</h4>
          <p>{part ? label(part) + ' · ' + num(part,'available') + ' available · ' + num(line ?? {},'reserved') + ' reserved here · ' + num(line ?? {},'shortage') + ' short' : 'No BOM part selected'}</p>
          {alternative && <p>Inventory alternative · {label(alternative)}</p>}
          {specFields.some(field => field.key !== 'name' && row[field.key]) && <dl className="context-facts">
            {specFields.filter(field => field.key !== 'name' && typeof row[field.key] === 'string' && row[field.key])
              .map(field => <div key={field.key}><dt>{field.label}</dt><dd>{String(row[field.key])}</dd></div>)}
          </dl>}
          <div className="inline-actions">
            {!row.bomId && workspace.inventory.length > 0 && <button className="text-action" onClick={() => setEditor({ kind:'part',row })}>Choose stock part</button>}
            {part && <button className="text-action" onClick={() => setEditor({ kind:'suppliers',row })}>Compare suppliers</button>}
            <button className="text-action" onClick={() => setEditor({ kind:'picture',row })}>{own ? 'Change picture' : 'Add picture'}</button>
            <button className="text-action" onClick={() => setEditor({ kind:'requirement',row })}>Edit project allocation</button>
            <button className="text-action" onClick={() => setEditor({ kind:'specification',row })}>Edit reusable specification</button>
            <button className="text-action" onClick={() => setEditor({ kind:'unlink',row })}>Unlink</button>
          </div>
          {editor?.kind === 'picture' && editor.row.specId === row.specId && <PictureEditor target="component_specs" id={row.specId} name={row.name} picture={own}
            save={async fileId => { await post('component-specs/' + row.specId + '/picture',{ fileId });setReload(value => value + 1); }} close={close} />}
        </article>;
      })}
      {editor?.kind === 'new' && <Form key="new" fields={[...specFields,...requirementFields]} close={close} submit="Save specification"
        save={async values => { const { quantity,bomId,...specification } = values;await post(path,{ quantity,bomId,specification });saved(); }} />}
      {editor?.kind === 'reuse' && <Form key="reuse" fields={[link('specId','Reusable specification',options(availableLibrary),true),...requirementFields]} close={close}
        submit="Link specification" save={async values => { await post(path,values);saved(); }} />}
      {editor?.kind === 'requirement' && <Form key={'allocation:' + editor.row.specId} fields={requirementFields}
        initial={startingValues(requirementFields,contextRecord)} close={close} submit="Save allocation"
        save={async values => { await post(path,{ ...values,specId:editor.row.specId });saved(); }} />}
      {editor?.kind === 'part' && <section aria-label="Choose stock part">
        <h4>Choose a part for {editor.row.name}</h4>
        <Form key={'part:' + editor.row.specId} fields={partFields} close={close} submit="Use this part"
          save={async values => {
            const chosen = await post<Requirement>(path,{ specId:editor.row.specId,itemId:values.itemId,quantity:editor.row.quantity });
            await refresh();
            setReload(value => value + 1);
            setEditor({ kind:'suppliers',row:chosen });
          }}
          footer={values => <PartCheck part={workspace.inventory.find(item => item.id === values.itemId)} required={editor.row.quantity} />} />
      </section>}
      {editor?.kind === 'suppliers' && chosenPart && <>
        <p role="status">{label(chosenPart)} is linked to {editor.row.name} · {num(chosenLine ?? {},'shortage')} short</p>
        <SupplierOffers key={chosenPart.id} item={chosenPart} workspace={workspace} bom={chosenLine} refresh={refresh} openPurchase={openPurchase} />
      </>}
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

function PartCheck({ part,required }: { part?:WorkRecord; required:number }) {
  if (!part) return null;
  const unit = str(part,'unit');
  const facts = [['Required',required + ' ' + unit],['Unreserved stock',num(part,'available') + ' ' + unit],
    ['Still to buy',Math.max(0,required - num(part,'available')) + ' ' + unit],['Model / SKU',str(part,'model')],
    ['Specifications',str(part,'specifications')],['Notes and compatibility',str(part,'notes')]];
  return <>
    <dl className="context-facts">{facts.filter(([,value]) => value).map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <p className="muted-text">Check the part against the specification above. MakerHub adds it to this project’s BOM and does not reserve stock or place an order.</p>
  </>;
}

function AssemblyPlan({ projectId,workspace }: { projectId:string; workspace:Workspace }) {
  const [attempt,setAttempt] = useState(0);
  const [result,setResult] = useState<{ workspace:Workspace; attempt:number; plan?:MaterialPlan; error?:string }>();
  const current = result?.workspace === workspace && result.attempt === attempt ? result : undefined;
  const plan = current?.plan;
  useEffect(() => {
    const controller = new AbortController();
    api<MaterialPlan>('projects/' + projectId + '/material-plan',{ signal:controller.signal })
      .then(plan => { if (!controller.signal.aborted) setResult({ workspace,attempt,plan }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ workspace,attempt,error:errorText(error) }); });
    return () => controller.abort();
  },[projectId,workspace,attempt]);
  return <section className="panel inset assembly-plan" aria-label="Assembly material plan">
    <div className="inline-actions"><h3>Assembly material plan</h3><button className="button" disabled={!current} onClick={() => setAttempt(value => value + 1)}>Refresh plan</button></div>
    {!current && <p className="muted-text" role="status">Calculating material demand…</p>}
    <Feedback error={current?.error} />
    {plan && <>
      <details className="assembly-projects"><summary>Included projects ({plan.projects.length})</summary>
        <ul>{plan.projects.map(project => <li key={project.id}>{project.name} · {quantityFormat.format(project.copies)} {project.copies === 1 ? 'copy' : 'copies'}</li>)}</ul>
      </details>
      {plan.parts.length === 0 && <Empty>No inventory parts are linked to this assembly.</Empty>}
      {plan.parts.map(part => <article className="assembly-material" key={part.id} aria-label={part.name}>
        <div className="inline-actions"><h4>{part.name}</h4><strong>{quantityFormat.format(part.shortage)} {part.unit} short</strong></div>
        <dl className="assembly-balances">{balanceFields.map(([name,key]) => <div key={key}><dt>{name}</dt><dd>{quantityFormat.format(part[key])} {part.unit}</dd></div>)}</dl>
      </article>)}
      {plan.unselected.length > 0 && <div><h4>Requirements awaiting a part</h4>
        <ul className="assembly-missing">{plan.unselected.map(spec => <li key={spec.id}>{spec.name} · {quantityFormat.format(spec.required)} required</li>)}</ul>
      </div>}
    </>}
  </section>;
}
