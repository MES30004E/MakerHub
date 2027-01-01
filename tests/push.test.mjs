import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, randomUUID, verify } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { seal } from '../server/push.mjs';
import { password, secret, setup } from './fixtures/workshop.mjs';

const bytes = value => Buffer.from(value,'base64url');

function browser(host = 'fcm.googleapis.com') {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const subscription = { endpoint:'https://' + host + '/fcm/send/' + randomUUID(),keys:{ p256dh:ecdh.getPublicKey('base64url'),auth:auth.toString('base64url') } };
  function open(body) {
    const salt = body.subarray(0,16),sender = body.subarray(21,86),sealed = body.subarray(86);
    const ikm = hkdfSync('sha256',ecdh.computeSecret(sender),auth,Buffer.concat([Buffer.from('WebPush: info\0'),ecdh.getPublicKey(),sender]),32);
    const part = (info,size) => Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: ' + info + '\0'),size));
    const decipher = createDecipheriv('aes-128-gcm',part('aes128gcm',16),part('nonce',12));
    decipher.setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([decipher.update(sealed.subarray(0,-16)),decipher.final()]);
    return JSON.parse(text.subarray(0,text.lastIndexOf(2)).toString());
  }
  return { subscription,open };
}

async function workshop(t,answer = () => 201) {
  const sent = [];
  const app = await setup(t,{ push:async (url,options) => { sent.push({ url,...options });return { status:answer(url) }; } });
  const key = await app.link();
  const device = browser();
  const subscribe = (cookie = app.owner,subscription = device.subscription) => app.api('notifications',{ cookie,data:subscription });
  // Deliveries leave after the reply, so give them a moment.
  const news = async () => { await pause(30);return sent.splice(0).map(({ body }) => device.open(body)); };
  const send = async (name,more = {}) => {
    const data = { guestName:'Sam',name,modelUrl:'https://example.test/model',clientRequestId:randomUUID(),trackingKey:secret(),...more };
    return { data,...await app.api('guest/requests',{ key,data }) };
  };
  return { app,key,device,sent,subscribe,news,send };
}

test('messages are encrypted exactly as the example in RFC 8291',() => {
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
  const keys = { p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg' };
  const sealed = seal('When I grow up, I want to be a watermelon',keys,{ ecdh,salt:bytes('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(sealed.toString('base64url'),'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the owner hears about new requests, replies and accepted prices only',async t => {
  const { app,subscribe,news,send } = await workshop(t);
  const { key:publicKey,devices } = (await app.api('notifications',{ cookie:app.owner })).value;
  assert.equal(bytes(publicKey).length,65);
  assert.equal(devices,0);
  assert.equal((await subscribe()).status,200);
  assert.equal((await subscribe()).value.devices,1,'the same browser counts once');

  const first = await send('Toy boat');
  assert.equal(first.status,201);
  assert.deepEqual(await news(),[{ title:'New print request',body:'Sam: Toy boat',url:'/#requests',tag:first.data.clientRequestId + ':new' }]);
  await app.api('guest/requests',{ key:await currentLink(app),data:first.data });
  assert.deepEqual(await news(),[],'sending the same request again is not news');

  const guest = (step,data) => app.api('guest/' + step,{ key:first.data.trackingKey,data });
  const owner = (step,data) => app.api('requests/' + first.data.clientRequestId + '/' + step,{ cookie:app.owner,data });
  await owner('review',{ status:'Awaiting clarification',message:'Which size?' });
  await owner('message',{ message:'Any news?' });
  assert.deepEqual(await news(),[],'the owner is not told about their own work');
  await guest('message',{ message:'A secret size' });
  const [reply] = await news();
  assert.deepEqual([reply.title,reply.body],['Reply from Sam','Toy boat']);
  await owner('quote',{ previousVersion:0,base:'fixed',price:10 });
  await guest('accept',{ version:1 });
  const [accepted,...rest] = await news();
  assert.deepEqual([accepted.title,accepted.body,rest.length],['Price accepted','Sam: Toy boat',0]);

  const draft = await send('Shelf',{ modelUrl:'',uploadExpected:true });
  assert.equal(draft.value.status,'Draft');
  assert.deepEqual(await news(),[],'an unfinished request is not news');
  const upload = await app.api('guest/files?name=shelf.stl',{ key:draft.data.trackingKey,raw:Buffer.from('solid shelf\nendsolid shelf\n') });
  assert.equal(upload.status,201);
  await app.api('guest/submit',{ key:draft.data.trackingKey,data:{} });
  assert.deepEqual((await news()).map(({ body }) => body),['Sam: Shelf']);

  const friend = await app.signIn('friend');
  await app.api('requests',{ cookie:friend,data:{ name:'Hook',modelUrl:'https://example.test/hook' } });
  assert.deepEqual((await news()).map(({ body }) => body),['friend: Hook']);
});

async function currentLink(app) {
  return new URLSearchParams(new URL((await app.api('workspaces/personal/guest-link',{ cookie:app.owner })).value.link).hash.split('?')[1]).get('key');
}

test('each delivery is signed for its own service and nothing else is contacted',async t => {
  const { app,subscribe,sent,send } = await workshop(t);
  assert.equal((await subscribe(null)).status,401);
  for (const endpoint of ['http://fcm.googleapis.com/a','https://127.0.0.1/a','https://fcm.googleapis.com.example.test/a','https://fcm.googleapis.com:8443/a','https://me:you@fcm.googleapis.com/a','https://example.test/a']) {
    assert.equal((await subscribe(app.owner,{ ...browser().subscription,endpoint })).status,400,endpoint);
  }
  const broken = browser().subscription;
  assert.equal((await subscribe(app.owner,{ ...broken,keys:{ ...broken.keys,p256dh:Buffer.alloc(65,4).toString('base64url') } })).status,400);
  for (const host of ['web.push.apple.com','updates.push.services.mozilla.com','wns2-sg2p.notify.windows.com']) {
    assert.equal((await subscribe(app.owner,browser(host).subscription)).status,200,host);
  }
  await send('Toy boat');
  await pause(30);
  assert.equal(sent.length,3);
  const { url,method,redirect,headers } = sent.find(item => item.url.includes('apple'));
  assert.deepEqual([method,redirect,headers['Content-Encoding']],['POST','error','aes128gcm']);
  const [,token,key] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.Authorization);
  const [head,claims,signature] = token.split('.');
  const { aud,exp,sub } = JSON.parse(bytes(claims));
  assert.deepEqual([aud,sub],[new URL(url).origin,app.origin]);
  assert.ok(exp > Date.now() / 1000 && exp < Date.now() / 1000 + 86_400);
  const point = bytes(key);
  const publicKey = createPublicKey({ format:'jwk',key:{ kty:'EC',crv:'P-256',x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256',Buffer.from(head + '.' + claims),{ key:publicKey,dsaEncoding:'ieee-p1363' },bytes(signature)));
});

test('signing out stops a device, and a session running out does not',async t => {
  const { app,subscribe,news,send,device } = await workshop(t);
  const devices = async cookie => (await app.api('notifications',{ cookie })).value.devices;
  await subscribe();
  const other = await app.signIn('owner');
  await app.api('session',{ cookie:app.owner,method:'DELETE' });
  assert.equal(await devices(other),0);
  await send('One');
  assert.deepEqual(await news(),[]);

  await subscribe(other);
  app.db.prepare('UPDATE sessions SET expires=?').run(Date.now() - 1000);
  const fresh = await app.signIn('owner');
  assert.equal(await devices(fresh),1);
  await send('Two');
  assert.equal((await news()).length,1);

  await app.api('notifications',{ cookie:fresh,method:'DELETE',data:{ endpoint:device.subscription.endpoint } });
  assert.equal(await devices(fresh),0);
  await subscribe(fresh);
  const changed = await app.api('security/confirm',{ cookie:fresh,data:{ password } });
  assert.equal(changed.status,200);
  app.db.prepare('DELETE FROM sessions').run();
  await send('Three');
  assert.deepEqual(await news(),[],'ending every session stops every device');
});

test('a device that has gone is forgotten, and a test says whether it worked',async t => {
  let status = 201;
  const { app,subscribe,news,send,device } = await workshop(t,() => status);
  await subscribe();
  const check = () => app.api('notifications/test',{ cookie:app.owner,data:{ endpoint:device.subscription.endpoint } });
  assert.equal((await check()).status,200);
  assert.deepEqual((await news()).map(({ title }) => title),['Notifications are on']);
  status = 500;
  assert.equal((await check()).status,502);
  await send('One');
  assert.equal((await app.api('notifications',{ cookie:app.owner })).value.devices,1,'a passing fault keeps the device');
  status = 410;
  await send('Two');
  await pause(30);
  assert.equal((await app.api('notifications',{ cookie:app.owner })).value.devices,0);
  assert.equal((await check()).status,404);
});

test('a friend without an account hears about questions, prices and finished prints on the devices they chose',async t => {
  const { app,device:ownerDevice,news:ownerNews,sent,send } = await workshop(t);
  const phone = secret(),laptop = secret(),phoneBrowser = browser(),laptopBrowser = browser();
  const alerts = (key,step = '',data = {}) => app.api('guest/notifications' + step,{ key,data });
  const state = async key => (await app.api('guest/notifications',{ key })).value.on;
  // Everything sent, by the device that can read it.
  const heard = async () => {
    await pause(30);
    return sent.splice(0).map(({ url,body }) => {
      const [name,reader] = [['phone',phoneBrowser],['laptop',laptopBrowser],['owner',ownerDevice]].find(([,item]) => item.subscription.endpoint === url);
      return [name,reader.open(body)];
    });
  };
  assert.equal((await alerts(phone,'',phoneBrowser.subscription)).status,404,'a device needs a list first');
  const { data } = await send('Toy boat',{ deviceKey:phone });
  const id = data.clientRequestId;
  const owner = (step,input) => app.api('requests/' + id + '/' + step,{ cookie:app.owner,data:input });
  assert.equal(await state(phone),false);
  await owner('review',{ status:'Awaiting clarification',message:'Which size?' });
  assert.deepEqual(await heard(),[],'nothing is sent until they turn it on');
  assert.equal((await alerts(phone,'',{ ...phoneBrowser.subscription,endpoint:'https://accounts.google.com/a' })).status,400);
  assert.equal((await alerts(phone,'',phoneBrowser.subscription)).status,200);
  assert.equal(await state(phone),true);

  await owner('message',{ message:'A private detail' });
  assert.deepEqual(await heard(),[['phone',{ title:'The workshop has a question',body:'Toy boat',url:'/request#mine?request=' + id,tag:id + ':message' }]]);
  await app.api('guest/message',{ key:data.trackingKey,data:{ message:'The small one' } });
  assert.deepEqual(await heard(),[],'their own reply is not news to them');
  await app.api('guest/pin',{ key:phone,data:{ name:'Sam',pin:'493817' } });
  await app.api('guest/sign-in',{ data:{ name:'Sam',pin:'493817',deviceKey:laptop } });
  await alerts(laptop,'',laptopBrowser.subscription);
  await owner('quote',{ previousVersion:0,base:'fixed',price:10 });
  assert.deepEqual((await heard()).map(([name,{ title,body }]) => [name,title,body]).sort(),[['laptop','Price ready','Toy boat'],['phone','Price ready','Toy boat']]);

  await app.api('guest/accept',{ key:data.trackingKey,data:{ version:1 } });
  await alerts(laptop,'-off');
  assert.equal(await state(laptop),false);
  const print = (await owner('convert',{})).value;
  const update = status => app.api('prints/' + print.id,{ cookie:app.owner,method:'PATCH',data:{ status } });
  await update('Printing');
  assert.deepEqual(await heard(),[],'steps in between stay quiet');
  await update('Completed');
  assert.deepEqual((await heard()).map(([name,{ title }]) => [name,title]),[['phone','Ready to collect']]);
  assert.equal((await alerts(phone,'-test')).status,200);
  assert.deepEqual((await heard()).map(([name,{ title }]) => [name,title]),[['phone','Notifications are on']]);

  await app.api('guest/forget',{ key:phone,data:{} });
  await owner('review',{ status:'Collected',message:'Thank you' });
  assert.deepEqual(await heard(),[],'a device that was told to forget hears nothing');
  assert.deepEqual(await ownerNews(),[]);
});

test('a friend only hears about their own requests, and one browser can serve both sides',async t => {
  const { app,device,sent,subscribe,news,send } = await workshop(t);
  const sam = secret(),alex = secret(),other = browser();
  const first = await send('Toy boat',{ deviceKey:sam });
  await send('Shelf',{ deviceKey:alex,guestName:'Alex' });
  await app.api('guest/notifications',{ key:alex,data:other.subscription });
  const ask = id => app.api('requests/' + id + '/message',{ cookie:app.owner,data:{ message:'Hello' } });
  await ask(first.data.clientRequestId);
  assert.deepEqual(await news(),[],'Alex does not hear about Sam');

  // The owner tries their own link in the browser that already has their notifications.
  await subscribe();
  await app.api('guest/notifications',{ key:sam,data:device.subscription });
  await ask(first.data.clientRequestId);
  assert.deepEqual((await news()).map(({ title }) => title),['New message from the workshop']);
  await app.api('guest/notifications-off',{ key:sam,data:{} });
  await ask(first.data.clientRequestId);
  assert.deepEqual(await news(),[]);
  await app.api('guest/message',{ key:first.data.trackingKey,data:{ message:'Hi' } });
  assert.deepEqual((await news()).map(({ title }) => title),['Reply from Sam'],'the owner still hears');

  const friend = await app.signIn('friend');
  const account = browser();
  const request = (await app.api('requests',{ cookie:friend,data:{ name:'Hook',modelUrl:'https://example.test/hook' } })).value;
  await news();
  assert.equal((await app.api('session',{ cookie:friend })).value.notifications,true);
  assert.equal((await subscribe(friend,account.subscription)).status,200);
  await send('Not theirs');
  assert.equal((await news()).length,1,'only the owner hears about a new request');
  await ask(request.id);
  await pause(30);
  assert.deepEqual(sent.splice(0).map(({ body }) => account.open(body)),[{ title:'New message from the workshop',body:'Hook',url:'/#requests',tag:request.id + ':message' }]);
});

test('without a delivery service the switch is not offered',async t => {
  const app = await setup(t,{ push:null });
  assert.equal((await app.api('session',{ cookie:app.owner })).value.notifications,undefined);
  assert.equal((await app.api('notifications',{ cookie:app.owner })).status,404);
  const guest = await app.api('guest/notifications',{ key:secret() });
  assert.deepEqual([guest.status,guest.value],[200,{ key:null,on:false }],'the page can ask without an error');
  assert.equal((await app.api('guest/notifications',{ key:secret(),data:browser().subscription })).status,404);
});
