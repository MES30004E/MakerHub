import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './fixtures/workshop.mjs';

test('each account is offered the tour until it has finished or skipped it once',async t => {
  const app = await setup(t);
  const offered = async cookie => (await app.api('session',{ cookie })).value.tour;
  const friend = await app.signIn('friend');
  assert.deepEqual([await offered(app.owner),await offered(friend),await offered()],[true,true,undefined]);
  assert.equal((await app.api('session/tour',{ data:{} })).status,401);
  const seen = () => app.api('session/tour',{ cookie:friend,data:{} });
  assert.equal((await seen()).status,200);
  assert.equal((await seen()).status,200,'two open tabs can both finish it');
  assert.equal(await offered(friend),undefined);
  assert.equal(await offered(await app.signIn('friend')),undefined,'another device is not offered it again');
  assert.equal(await offered(app.owner),true,'the owner still has their own');
  await app.restart();
  assert.equal(await offered(friend),undefined);
});
