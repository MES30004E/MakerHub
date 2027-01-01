import { randomUUID } from 'node:crypto';
import { atomic } from '../server/db.mjs';
import { createAccount } from '../server/auth.mjs';
import { addRequest, changeStock, receive, requestAction, saveRecord } from '../server/workspace.mjs';

export const demoPassword = 'makerhub-local-demo-2026';

export function seedDemo(db) {
  return atomic(db, () => {
    for (const [username,role] of [['owner','owner'],['friend','friend'],['visitor','friend']]) createAccount(db,username,role,demoPassword);
    // The visitor is left as a new account, so the demo can show the welcome tour.
    db.exec("INSERT INTO tours_seen SELECT id FROM accounts WHERE username IN ('owner','friend')");
    const owner = db.prepare("SELECT id,role,username FROM accounts WHERE username='owner'").get();
    const friend = db.prepare("SELECT id,role,username FROM accounts WHERE username='friend'").get();
    const days = (offset) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      // The app compares deadlines with the local date, which is not always the UTC one.
      return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0,10);
    };
    const light = saveRecord(db,'projects',{ name:'Modular bench lighting',category:'Electronics',status:'In progress',description:'Build adjustable lighting for the soldering bench.',budget:120,targetDate:days(10) });
    const wall = saveRecord(db,'projects',{ name:'Workshop storage wall',category:'Room improvements',status:'Planning',description:'Prototype a modular organiser for tools and fasteners.',budget:190,targetDate:days(21) });
    const caseProject = saveRecord(db,'projects',{ name:'Sensor enclosure',category:'3D printing',status:'Testing',description:'Check tolerances and print a repeatable enclosure for a desk sensor.',budget:55,targetDate:days(5) });
    const server = saveRecord(db,'projects',{ name:'Lab server shelf',category:'Home laboratory',status:'Researching',budget:80,targetDate:days(30) });
    const screw = saveRecord(db,'inventory',{ name:'M3 × 12 socket screw',model:'M3-12-SH',initial:8,minimum:12,location:'Fastener drawer B2',unitCost:0.18,category:'Fasteners' });
    const sensor = saveRecord(db,'inventory',{ name:'Digital temperature sensor',initial:2,minimum:3,location:'Parts bin E1',unitCost:3.4 });
    const spool = saveRecord(db,'inventory',{ name:'PETG · graphite',initial:460,minimum:200,unit:'g',material:'PETG',colour:'Graphite',spoolNominalGrams:1000,category:'Filament',location:'Dry box 1',unitCost:0.028 });
    for (const [name,material,colour,initial,spoolNominalGrams] of [['PLA · orange','PLA','Orange',820,1000],['PLA · white','PLA','White',270,1000],['PETG · dark blue','PETG','Dark blue',350]])
      saveRecord(db,'inventory',{ name,initial,unit:'g',material,colour,...(spoolNominalGrams ? { spoolNominalGrams } : {}),category:'Filament',location:'Dry box 2' });
    const line = saveRecord(db,'bom',{ projectId:wall.id,itemId:screw.id,required:18,notes:'Reserve fasteners before assembling samples.' });
    changeStock(db,{ itemId:screw.id,bomId:line.id,kind:'reserve',quantity:5 });
    saveRecord(db,'bom',{ projectId:caseProject.id,itemId:sensor.id,required:1 });
    for (const [project,title,status,offset] of [
      [light,'Measure the mounting rail','Done',-5],[light,'Test dimming at low power','In progress',1],[light,'Draft assembly notes','To do',6],
      [wall,'Measure wall clearances','Done',-8],[wall,'Measure mounting hole spacing','To do',-1],[wall,'Print two peg prototypes','To do',4],
      [caseProject,'Model the lid retention tabs','Done',-2],[caseProject,'Check sensor clearance','Done',-1],[caseProject,'Fit the connector and retest','To do',3],
      [server,'Measure equipment footprint','To do',8],
    ]) saveRecord(db,'tasks',{ projectId:project.id,title,status,deadline:days(offset) });
    saveRecord(db,'prints',{ name:'Sensor enclosure · fit check',projectId:caseProject.id,material:'PETG',colour:'Graphite',spoolId:spool.id,status:'Printing',source:'Slicer',grams:35,minutes:78,ratePerKg:28,watts:110,electricityRate:0.31 });
    saveRecord(db,'prints',{ name:'Wall hooks · prototype set',projectId:wall.id,material:'PLA',colour:'Orange',copies:3,status:'Queued',grams:28,minutes:54,ratePerKg:24,source:'Slicer' });
    saveRecord(db,'prints',{ name:'Desk cable brackets',projectId:light.id,material:'PETG',colour:'Dark blue',copies:4,status:'Backlog',grams:17,minutes:40,ratePerKg:28 });
    saveRecord(db,'purchases',{ name:'M3 fastener refill',projectId:wall.id,itemId:screw.id,bomId:line.id,supplier:'Sample hardware shop',quantity:20,status:'Ordered',originalCost:18,estimatedSgd:4.1,currency:'CNY' });
    const prior = saveRecord(db,'purchases',{ name:'Bench lighting materials',projectId:light.id,status:'Ordered',originalCost:36,actualSgd:36 });
    receive(db,prior.id);
    const request = addRequest(db,friend,{ name:'Headphone stand bracket',modelUrl:'https://example.test/models/stand',copies:2,material:'PETG',colour:'Graphite',intendedUse:'Indoor desk setup.' });
    requestAction(db,owner,request.id,'message',{ message:'Is the bracket intended for a thick or thin desktop?' });
    const clips = addRequest(db,friend,{ name:'Cable clips',modelUrl:'https://example.test/models/clips',copies:6,material:'PLA',colour:'Orange' });
    requestAction(db,owner,clips.id,'quote',{ previousVersion:0,base:'fixed',price:12 });
    requestAction(db,friend,clips.id,'accept',{ version:1 });
    const print = requestAction(db,owner,clips.id,'convert',{}).value;
    saveRecord(db,'prints',{ status:'Completed' },print.id,true);
    requestAction(db,owner,clips.id,'payment',{ kind:'payment',amount:5,method:'PayNow',paidOn:days(0),id:randomUUID() });
  });
}
