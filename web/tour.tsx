import { useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { type Section } from './api';
import { type DrawingName } from './drawings';
import { BuildPicture } from './pictures';
import { HasApplications } from './shared-files';

type Stop = { title: string; text: ReactNode; section?: Section; applications?: boolean };

const ownerStops: Stop[] = [
  { section:'overview',title:'Welcome to your workshop',text:'This tour opens each main page as it goes. The overview shows what needs you now and what is due soon.' },
  { section:'projects',title:'Start with a project',text:'A project holds its tasks, parts list and files. Its picture fills in as you finish tasks.' },
  { section:'inventory',title:'Keep track of parts',text:'Add what you own and where it is. Projects can reserve stock, so you can see what is left to buy.' },
  { section:'requests',title:'Print for friends',text:'Send friends the request link on this page. They need no account, and what they ask for arrives here.' },
  { section:'prints',title:'Run the print queue',text:'Approved requests and your own prints wait here. Choose a spool and add the weight to see what each print costs.' },
  { section:'applications',applications:true,title:'Design and slice here too',text:'FreeCAD and Bambu Studio open inside MakerHub and share files with it, so there is nothing to install.' },
  { section:'settings',title:'Keep your way back in',text:'Save recovery codes or add a passkey under Sign-in, so a forgotten password does not lock you out.' },
];
const friendStops: Stop[] = [
  { title:'Ask for a print',text:<>Choose <strong>New request</strong>, then add a model file or a link and pick a colour.</> },
  { title:'Follow it here',text:'Each request shows how far along it is. Open one to read messages from the workshop and reply.' },
  { title:'Check the price',text:'If the workshop sends a price, open the request to accept it or ask a question.' },
];
const drawing: DrawingName = 'robot';

/** A card that walks through the real pages. Everything behind it stays usable. */
export function Tour({ owner,go,end }: { owner: boolean; go: (section: Section) => void; end: () => void }) {
  const applications = useContext(HasApplications);
  const stops = owner ? ownerStops.filter(stop => !stop.applications || applications) : friendStops;
  const [at,setAt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const { title,text,section } = stops[at];
  const last = at === stops.length - 1;
  useEffect(() => {
    if (section) go(section);
    // Opening a page moves the focus to it, so the card takes it back afterwards.
    const frame = requestAnimationFrame(() => heading.current?.focus());
    return () => cancelAnimationFrame(frame);
  },[section,at,go]);
  function finish() { end();if (owner) go('overview'); }
  return <section className="tour" aria-label="Welcome tour" onKeyDown={(event: KeyboardEvent) => { if (event.key === 'Escape') end(); }}>
    <button className="icon-button" aria-label="Skip tour" title="Skip tour" onClick={end}><X size={18} /></button>
    <div className="tour-picture"><BuildPicture drawing={drawing} done={at + 1} total={stops.length} /></div>
    <div className="tour-copy"><h2 ref={heading} tabIndex={-1}>{title}</h2><p>{text}</p></div>
    <div className="tour-actions"><small>Step {at + 1} of {stops.length}</small>
      {at > 0 && <button className="button" onClick={() => setAt(at - 1)}>Back</button>}
      <button className="button primary" onClick={() => last ? finish() : setAt(at + 1)}>{last ? 'Finish' : 'Next'}</button></div>
  </section>;
}
