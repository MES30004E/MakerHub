import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { startDemo } from '../../../scripts/demo.mjs';
import { fakeHost } from './desktop.mjs';

// The stand-in for the server's job goes when the demo does.
const host = await fakeHost({ watch:true });
const slice = '<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="3600"/><metadata key="weight" value="12"/><filament id="1" type="PLA" color="#FFFFFFFF" used_g="12"/></plate></config>';
writeFileSync(join(host.directory,'shared','sliced.3mf'),zipSync({ 'Metadata/slice_info.config':strToU8(slice) }));
process.once('exit',() => host.remove());
await startDemo({ apps:{ directory:host.directory,ports:host.ports },stopped:() => host.close() });
