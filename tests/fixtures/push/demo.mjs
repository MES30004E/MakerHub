import { startDemo } from '../../../scripts/demo.mjs';

// Stands in for the browser makers' delivery services. Nothing leaves this computer.
await startDemo({ push:async () => ({ status:201 }) });
