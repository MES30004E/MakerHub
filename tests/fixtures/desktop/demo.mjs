import { startDemo } from '../../../scripts/demo.mjs';
import { fakeHost } from './desktop.mjs';

// The stand-in for the server's job goes when the demo does.
const host = await fakeHost({ watch:true });
process.once('exit',() => host.remove());
await startDemo({ apps:{ directory:host.directory,ports:host.ports },stopped:() => host.close() });
