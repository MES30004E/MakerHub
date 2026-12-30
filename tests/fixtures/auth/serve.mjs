import { authFixture } from './supabase.mjs';

const fixture = authFixture();
await fixture.start(4198);
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => void fixture.close());
