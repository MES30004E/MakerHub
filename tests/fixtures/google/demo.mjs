import { startDemo } from '../../../scripts/demo.mjs';
import { fixtureGoogle } from './provider.mjs';

await startDemo({ google:fixtureGoogle() });
