import { strToU8, zipSync } from 'fflate';
import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import { demoPassword } from '../scripts/demo-data.mjs';
import { demoOrigin, expect, test } from './fixtures/browser';
import { googleCode } from './fixtures/google/provider.mjs';

async function signInWithForm(page: Page, username: string) {
  await page.goto('/');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in' }).click();
}

/** Signs in through the API. The overview, validation and account-change journeys cover the form itself. */
async function signIn(page: Page, username: string) {
  const origin = demoOrigin();
  const response = await page.request.post(origin + '/api/session',{ data:{ username,password:demoPassword },headers:{ Origin:origin } });
  expect(response.ok()).toBe(true);
  await page.goto('/');
}

async function sendFixedQuote(dialog: Locator, open: string, price: string) {
  await dialog.getByRole('button',{ name:open }).click();
  await dialog.getByLabel('Starting price').selectOption('Fixed price');
  await dialog.getByRole('spinbutton',{ name:'Price (SGD)',exact:true }).fill(price);
  await dialog.getByRole('button',{ name:'Check price' }).click();
  await dialog.getByRole('button',{ name:'Send quote' }).click();
  await expect(dialog.getByRole('button',{ name:'Change quote' })).toBeVisible();
  await expect(dialog.getByRole('button',{ name:'Send quote' })).toHaveCount(0);
}

async function navigate(page: Page, title: string) {
  await expect(page.getByRole('button',{ name:'Sign out' })).toBeVisible();
  const toggle = page.getByRole('button',{ name:'Open navigation' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('navigation',{ name:'Workshop' }).getByRole('link',{ name:title,exact:true }).click();
}

/** Creates an accepted S$10.00 guest request through the API and returns its tracking key. Reload an open page to see it. */
async function acceptedGuestRequest(page: Page, name: string, ready = false) {
  const origin = demoOrigin(), id = crypto.randomUUID(), key = (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-','');
  const send = async (path: string, data: object, guestKey?: string) => {
    const response = await page.request.post(origin + '/api/' + path,{ data,headers:{ Origin:origin,...(guestKey && { 'X-Guest-Key':guestKey }) } });
    expect(response.ok(),await response.text()).toBe(true);
    return response.json();
  };
  const { link } = await send('workspaces/personal/guest-link',{ enabled:true });
  await send('guest/requests',{ guestName:'Alex',name,modelUrl:'https://example.test/hook',copies:1,clientRequestId:id,trackingKey:key },new URLSearchParams(link.split('?')[1]).get('key')!);
  await send('requests/' + id + '/quote',{ previousVersion:0,base:'fixed',price:10 });
  await send('guest/accept',{ version:1 },key);
  if (ready) {
    const print = await send('requests/' + id + '/convert',{});
    const done = await page.request.patch(origin + '/api/prints/' + print.id,{ data:{ status:'Completed' },headers:{ Origin:origin } });
    expect(done.ok()).toBe(true);
  }
  await page.reload();
  return { id,key };
}

/** Real subscriptions come from Google, so this stands in for that one step. The service worker is real. */
async function standInPush(context: BrowserContext) {
  await context.addInitScript(() => {
    const slot = 'test-subscription',keySlot = 'test-subscription-key';
    const make = (endpoint: string) => ({ endpoint,unsubscribe:async () => { localStorage.removeItem(slot);return true; },
      options:{ applicationServerKey:Uint8Array.from((localStorage.getItem(keySlot) ?? '').split(',').map(Number)).buffer },
      toJSON:() => ({ endpoint,keys:{ p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg' } }) });
    Object.assign(PushManager.prototype,{
      getSubscription:async () => { const endpoint = localStorage.getItem(slot);return endpoint ? make(endpoint) : null; },
      subscribe:async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        if (applicationServerKey.length !== 65) throw new Error('Wrong key');
        const endpoint = 'https://fcm.googleapis.com/fcm/send/' + crypto.randomUUID();
        localStorage.setItem(slot,endpoint);localStorage.setItem(keySlot,applicationServerKey.join());
        return make(endpoint);
      },
    });
  });
}

/** Delivers a message to the page's service worker and chooses the notification it would show, without putting one on someone's screen. */
async function openNotification(page: Page,origin: string,message: object) {
  const context = page.context(),tools = await context.newCDPSession(page);
  const registered = new Promise<string>(done => tools.on('ServiceWorker.workerRegistrationUpdated',({ registrations }) => { if (registrations[0]) done(registrations[0].registrationId); }));
  await tools.send('ServiceWorker.enable');
  const registrationId = await registered;
  const worker = context.serviceWorkers()[0];
  await worker.evaluate(() => {
    const { registration } = self as unknown as { registration: ServiceWorkerRegistration };
    registration.showNotification = async (title,options) => { Object.assign(self,{ shown:{ title,...options } }); };
  });
  await tools.send('ServiceWorker.deliverPushMessage',{ origin,registrationId,data:JSON.stringify(message) });
  const shown = () => worker.evaluate(() => (self as unknown as { shown?: Record<string,unknown> }).shown ?? null);
  await expect.poll(shown).not.toBe(null);
  const result = await shown();
  await worker.evaluate(() => {
    const { shown } = self as unknown as { shown: { data: object } };
    self.dispatchEvent(Object.assign(new Event('notificationclick'),{ notification:{ data:shown.data,close() {} },waitUntil:(task: Promise<unknown>) => void task.catch(() => undefined) }));
  });
  return result;
}

/** A plain picture made in the page, because the browser needs a real one to redraw. */
async function drawnPicture(page: Page, colour: string, width = 2400, height = 1200) {
  const data = await page.evaluate(([colour,width,height]) => {
    const canvas = document.createElement('canvas');
    canvas.width = Number(width);canvas.height = Number(height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = String(colour);context.fillRect(0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  },[colour,width,height]);
  return { name:'IMG_2041.jpg',mimeType:'image/jpeg',buffer:Buffer.from(data,'base64') };
}

const loadedWidth = (image: Locator) => image.evaluate((element: HTMLImageElement) => element.complete ? element.naturalWidth : 0);

// The longest journeys come first so that other tests can run beside them.
test('owner previews sliced 3MF estimates for print jobs and carries quoted figures into the queue',async ({ page },info) => {
  if (process.env.MAKERHUB_SLICER_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  const capture = async (name: string) => {
    if (process.env.MAKERHUB_SLICER_QA) await page.screenshot({ path:info.outputPath(name + '.png') });
  };
  const file = (body: string) => ({ name:'benchy.gcode.3mf',mimeType:'model/3mf',
    buffer:Buffer.from(zipSync({ 'Metadata/slice_info.config':strToU8('<config>' + body + '</config>') })) });
  const sliced = file(`<plate><metadata key="index" value="2"/><metadata key="prediction" value="3600"/>
    <metadata key="weight" value="36.8"/><filament used_g="20"/></plate>
    <plate><metadata key="index" value="5"/><metadata key="prediction" value="1800"/>
    <filament used_g="10.4"/><filament used_g="5.2"/></plate>`);
  const importer = (dialog: Locator) => ({
    open:() => dialog.getByText('Import sliced 3MF',{ exact:true }).click(),
    file:dialog.locator('.slicer-import input[type=file]'),
    plates:dialog.getByLabel('Sliced plates'),
    copies:dialog.getByLabel('Copies represented by this selection'),
    apply:dialog.getByRole('button',{ name:'Use slicer estimates' }),
  });

  await signIn(page,'owner');
  await navigate(page,'Print queue');
  await page.getByRole('button',{ name:'New print job',exact:true }).click();
  const job = page.getByRole('dialog',{ name:'New print job' });
  await job.getByLabel('Print job name').fill('Sliced sample job');
  await job.getByLabel('Copies',{ exact:true }).fill('2');
  await job.getByLabel('Filament per copy (g)').fill('9');
  const jobImport = importer(job);
  await jobImport.open();
  await jobImport.file.setInputFiles(file('<header/>'));
  await expect(job.getByRole('alert')).toContainText('No slicer estimates found');
  await capture('slicer-empty-file');
  await jobImport.file.setInputFiles(file('<plate><metadata key="prediction" value="600"/></plate>'));
  await jobImport.copies.fill('1');
  await expect(job.getByText('Per copy Unknown filament · 10 min printing')).toBeVisible();
  await jobImport.apply.click();
  await expect(job.getByLabel('Filament per copy (g)')).toHaveValue('9');
  await expect(job.getByLabel('Printing time per copy (minutes)')).toHaveValue('10');
  await jobImport.file.setInputFiles(sliced);
  await jobImport.plates.selectOption({ label:'All 2 sliced plates' });
  await expect(jobImport.apply).toBeDisabled();
  await jobImport.copies.fill('2');
  await expect(job.getByText('Selection total 52.4 g filament · 90 min printing')).toBeVisible();
  await expect(job.getByLabel('Filament per copy (g)')).toHaveValue('9');
  await capture('slicer-job-preview');
  await jobImport.apply.click();
  await expect(job.getByLabel('Filament per copy (g)')).toHaveValue('26.2');
  await expect(job.getByLabel('Printing time per copy (minutes)')).toHaveValue('45');
  await job.getByRole('button',{ name:'Create print job' }).click();
  await expect(page.getByRole('dialog',{ name:'Sliced sample job' })).toBeVisible();
  await page.getByRole('dialog',{ name:'Sliced sample job' }).getByRole('button',{ name:'Close' }).click();

  await navigate(page,'Print requests');
  await page.getByRole('button',{ name:'Headphone stand bracket',exact:true }).click();
  const request = page.getByRole('dialog',{ name:'Headphone stand bracket' });
  await request.getByRole('button',{ name:'Prepare quote' }).click();
  const quoteImport = importer(request);
  await quoteImport.open();
  await quoteImport.file.setInputFiles(sliced);
  await quoteImport.plates.selectOption({ label:'Plate 5' });
  await quoteImport.copies.fill('2');
  await expect(request.getByText('Per copy 7.8 g filament · 15 min printing')).toBeVisible();
  await capture('slicer-quote-preview');
  await quoteImport.apply.click();
  await request.getByLabel('Filament price (SGD/kg)').fill('25');
  await request.getByRole('button',{ name:'Check price' }).click();
  await expect(request.getByText('Your estimated production cost: S$0.39.')).toBeVisible();
  await request.getByRole('button',{ name:'Send quote' }).click();
  await request.getByRole('button',{ name:'Record acceptance',exact:true }).click();
  await request.getByLabel('How they accepted').fill('Confirmed directly');
  await request.getByRole('button',{ name:'Record acceptance',exact:true }).last().click();
  await request.getByRole('button',{ name:'Add to print queue' }).click();
  await request.getByRole('button',{ name:'Create queued job' }).click();
  await expect(request.getByRole('button',{ name:'Edit print job' })).toBeVisible();

  const response = await page.request.get(demoOrigin()+'/api/prints');
  const prints = await response.json();
  for (const [name,grams,minutes] of [['Sliced sample job',26.2,45],['Headphone stand bracket',7.8,15]]) {
    expect(prints.find((row: { name:string }) => row.name === name)).toMatchObject({ grams,minutes,source:'Slicer',copies:2 });
  }
});

test('project options archive a project out of the default view and let the owner find it again',async ({ page },info) => {
  await signIn(page,'owner');
  await navigate(page,'Projects');
  const name = 'Sensor enclosure';
  const card = page.getByRole('button',{ name:/^Sensor enclosure/ });
  const trigger = page.getByRole('button',{ name:'Options for ' + name,exact:true });
  const menu = page.getByRole('menu',{ name:'Options for ' + name,exact:true });
  const capture = async (name: string) => {
    if (process.env.MAKERHUB_PROJECT_QA) await page.screenshot({ path:info.outputPath(name + '.png') });
  };
  await expect(card).toBeVisible();
  await expect(trigger).toBeVisible();
  if (!info.project.use.isMobile) await card.click({ button:'right' });
  else await trigger.tap();
  await expect(menu.getByRole('menuitem',{ name:'Open project' })).toBeFocused();
  await capture('project-options');
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem',{ name:'Edit project' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(menu).toHaveCount(0);

  await trigger.click();
  await menu.getByRole('menuitem',{ name:'Archive project' }).click();
  await expect(page.getByRole('status')).toContainText('Sensor enclosure moved to Archived.');
  await expect(card).toHaveCount(0);
  const filter = page.getByRole('combobox',{ name:'Filter records' });
  await filter.selectOption('Archived');
  await expect(card).toBeVisible();
  await capture('project-archived');
  await page.getByRole('button',{ name:'List',exact:true }).click();
  await expect(page.getByRole('row').filter({ hasText:name }).getByRole('button',{ name:'Options for ' + name })).toBeVisible();
  await trigger.click();
  await expect(menu.getByRole('menuitem',{ name:'Archive project' })).toHaveCount(0);
  await capture('project-list-options');
  await menu.getByRole('menuitem',{ name:'Edit project' }).click();
  const editor = page.getByRole('dialog',{ name:'Edit project' });
  await editor.getByLabel('Status',{ exact:true }).selectOption('Planning');
  await editor.getByRole('button',{ name:'Save changes' }).click();
  const project = page.getByRole('dialog',{ name });
  await expect(project).toBeVisible();
  await project.getByRole('button',{ name:'Close' }).click();
  await expect(page.getByText('Sensor enclosure moved to Archived.',{ exact:true })).toHaveCount(0);
  await filter.selectOption('');
  await page.getByRole('button',{ name:'Board',exact:true }).click();
  await expect(page.getByRole('button',{ name:'Options for ' + name })).toBeVisible();
  await expect(page.getByRole('heading',{ name:/^Archived/ })).toHaveCount(0);
  await capture('project-board');

  const origin = demoOrigin();
  const projects = await (await page.request.get(origin + '/api/projects')).json();
  for (const { id,updatedAt } of projects) {
    const result = await page.request.patch(origin + '/api/projects/' + id,{ data:{ status:'Archived',updatedAt },headers:{ Origin:origin } });
    expect(result.ok()).toBe(true);
  }
  await page.reload();
  await expect(page.getByText('No current projects.',{ exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'View archived projects' }).click();
  await expect(page.getByRole('button',{ name:'Options for ' + name })).toBeVisible();
});

test('the owner sees measured server storage and whether backups are configured',async ({ page }) => {
  await signIn(page,'owner');
  const status = page.getByRole('region',{ name:'Storage and backups' });
  await expect(status.getByText(/\d.* free/)).toBeVisible();
  await expect(status.getByText(process.env.MAKERHUB_DEMO_BACKUP === '1' ? 'Less than a minute ago' : 'Backup folder is not configured')).toBeVisible();
  if (process.env.MAKERHUB_PROJECT_QA) await status.screenshot({ path:test.info().outputPath('server-readings.png') });
});

test('the owner connects Google, signs in across sites and disconnects it',async ({ page,googleDemo }) => {
  if (process.env.MAKERHUB_GOOGLE_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  const googleButton = page.getByRole('button',{ name:'Continue with Google' });
  const panel = page.getByRole('region',{ name:'Google' });
  let account: 'cancel' | 'owner' | 'stranger' = 'cancel';
  await page.route('https://accounts.google.com/o/oauth2/v2/auth?**',async route => {
    const request = new URL(route.request().url());
    const target = new URL(request.searchParams.get('redirect_uri')!);
    target.searchParams.set('state',request.searchParams.get('state')!);
    if (account === 'cancel') target.searchParams.set('error','access_denied');
    else target.searchParams.set('code',googleCode(request.href,account === 'stranger' ? { sub:'other-account' } : {}));
    await route.fulfill({ contentType:'text/html',body:'<a href="' + target.href.replaceAll('&','&amp;') + '">Return to MakerHub</a>' });
  });
  const returnFromGoogle = async () => {
    await expect(page).toHaveURL(/https:\/\/accounts\.google\.com\//);
    await page.getByRole('link',{ name:'Return to MakerHub' }).click();
  };
  const capture = async (name: string) => {
    if (process.env.MAKERHUB_GOOGLE_QA) await page.screenshot({ path:test.info().outputPath(name + '.png') });
  };
  await page.goto(googleDemo);
  await expect(googleButton).toHaveCount(0);
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in',exact:true }).click();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Sign-in',exact:true }).click();
  await expect(panel.getByRole('button',{ name:'Connect Google' })).toBeVisible();
  await capture('google-unconnected');

  await panel.getByRole('button',{ name:'Connect Google' }).click();
  await returnFromGoogle();
  await expect(panel.getByRole('alert')).toContainText('cancelled or declined at Google');
  await capture('google-cancelled');
  account = 'owner';
  await panel.getByRole('button',{ name:'Connect Google' }).click();
  await returnFromGoogle();
  await expect(panel).toContainText('owner@example.test');
  await expect(panel.getByRole('status')).toContainText('Google is connected');
  await capture('google-connected');

  await page.getByRole('button',{ name:'Sign out' }).click();
  await expect(googleButton).toBeVisible();
  await expect.poll(() => loadedWidth(googleButton.locator('img'))).toBe(80);
  await capture('google-login');
  account = 'stranger';
  await googleButton.click();
  await returnFromGoogle();
  await expect(page.getByRole('alert')).toContainText('This Google account is not connected');
  await capture('google-refused');
  account = 'owner';
  await page.getByLabel('Keep me signed in on this device').uncheck();
  await googleButton.click();
  await returnFromGoogle();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Sign-in',exact:true }).click();
  await panel.getByRole('button',{ name:'Disconnect Google' }).click();
  await expect(panel.getByRole('button',{ name:'Keep connection' })).toBeVisible();
  await capture('google-disconnect');
  await panel.getByRole('button',{ name:'Disconnect',exact:true }).click();
  await expect(panel.getByRole('status')).toContainText('Google disconnected');
  await page.getByRole('button',{ name:'Sign out' }).click();
  await expect(page.getByRole('button',{ name:'Sign in',exact:true })).toBeVisible();
  await expect(googleButton).toHaveCount(0);
});

test('a verified recovery email returns the username and resets the password',async ({ page,mailDemo },info) => {
  const capture = (name: string) => process.env.MAKERHUB_EMAIL_QA ? page.screenshot({ path:info.outputPath('email-' + name + '.png') }) : Promise.resolve();
  await page.goto(mailDemo.origin);
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in',exact:true }).click();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Sign-in',exact:true }).click();
  const recovery = page.getByRole('region',{ name:'Recovery email' });
  await recovery.getByRole('button',{ name:'Add recovery email' }).click();
  await recovery.getByLabel('Email address').fill('owner@example.test');
  await recovery.getByRole('button',{ name:'Send verification code' }).click();
  await expect(recovery.getByLabel('Verification code')).toBeVisible();
  const [verification] = await mailDemo.mail();
  await capture('verify');
  await recovery.getByLabel('Verification code').fill(verification.text.match(/^\d{8}$/m)![0]);
  await recovery.getByRole('button',{ name:'Verify email' }).click();
  await expect(recovery).toContainText('Recovery email verified.');
  await page.getByRole('button',{ name:'Sign out' }).click();
  await page.getByRole('button',{ name:'Forgot your username or password?' }).click();
  await capture('request');
  await page.getByLabel('Recovery email').fill('owner@example.test');
  await page.getByRole('button',{ name:'Send recovery email' }).click();
  await expect(page.getByRole('status')).toContainText('If this address is linked');
  await expect.poll(async () => (await mailDemo.mail()).length).toBe(2);
  const recoveryLink = (await mailDemo.mail())[1].text.match(/^https?:\/\/\S+$/m)![0];
  await page.goto(recoveryLink);
  await expect(page.getByRole('heading',{ name:'Reset your password' })).toBeVisible();
  await capture('reset');
  const password = 'synthetic-email-recovery-password';
  await page.getByLabel('New password').fill(password);
  await page.getByRole('button',{ name:'Set new password' }).click();
  await expect(page.getByRole('status')).toContainText('Sign in as owner');
  await expect(page).toHaveURL(mailDemo.origin + '/');
  await page.getByRole('button',{ name:'Back to sign in' }).click();
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button',{ name:'Sign in',exact:true }).click();
  await expect(page.getByRole('button',{ name:'Sign out' })).toBeVisible();
});

test('signs in with a passkey, changes the password and gets back in with a recovery code',async ({ page,namedDemo }) => {
  const device = await page.context().newCDPSession(page);
  await device.send('WebAuthn.enable');
  await device.send('WebAuthn.addVirtualAuthenticator',{ options:{ protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true } });
  const passkeyButton = page.getByRole('button',{ name:'Sign in with a passkey' });
  const signOut = page.getByRole('button',{ name:'Sign out' });
  await page.goto(namedDemo);
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await expect(passkeyButton).toHaveCount(0);
  await page.getByRole('button',{ name:'Sign in' }).click();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Sign-in',exact:true }).click();

  const passkeys = page.getByRole('region',{ name:'Passkeys' });
  await passkeys.getByRole('button',{ name:'Add a passkey' }).click();
  await expect(passkeys.getByRole('listitem')).toHaveCount(1);
  await expect(passkeys.getByRole('listitem')).toContainText('never used');
  await passkeys.getByRole('button',{ name:'Add a passkey' }).click();
  await expect(passkeys.getByRole('alert')).toContainText('already has a passkey');

  const recovery = page.getByRole('region',{ name:'Recovery codes' });
  await expect(recovery).toContainText('You have no recovery codes');
  await recovery.getByRole('button',{ name:'Make recovery codes' }).click();
  await expect(recovery.getByRole('listitem')).toHaveCount(8);
  const codes = await recovery.getByRole('listitem').allTextContents();
  const saving = page.waitForEvent('download');
  await recovery.getByRole('button',{ name:'Save as a file' }).click();
  expect((await saving).suggestedFilename()).toBe('makerhub-recovery-codes.txt');
  await recovery.getByRole('button',{ name:'I have saved them' }).click();
  await expect(recovery).toContainText('8 codes left');

  const change = page.getByRole('region',{ name:'Password' });
  await change.getByLabel('New password').fill('short');
  await change.getByRole('button',{ name:'Change password' }).click();
  await expect(change.getByRole('alert')).toContainText('at least 14 characters');
  await change.getByLabel('New password').fill('changed-in-settings-2027');
  await change.getByRole('button',{ name:'Change password' }).click();
  await expect(change.getByRole('status')).toContainText('Password changed');

  await signOut.click();
  await passkeyButton.click();
  await expect(signOut).toBeVisible();
  await signOut.click();
  await page.getByLabel('Username').fill('owner');
  await page.getByRole('button',{ name:'Forgot your password?' }).click();
  await expect(page.getByLabel('Username')).toHaveValue('owner');
  await page.getByLabel('Recovery code').fill('0000-0000-0000-0000');
  await page.getByLabel('New password').fill('recovered-with-a-code-2027');
  await page.getByRole('button',{ name:'Set new password' }).click();
  await expect(page.getByRole('alert')).toContainText('Check your username and recovery code');
  await page.getByLabel('Recovery code').fill(codes[0].toLowerCase());
  await page.getByRole('button',{ name:'Set new password' }).click();
  await expect(signOut).toBeVisible();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Sign-in',exact:true }).click();
  await expect(recovery).toContainText('7 codes left');
  await passkeys.getByRole('button',{ name:'Remove' }).click();
  await passkeys.getByRole('button',{ name:'Remove passkey' }).click();
  await expect(passkeys.getByRole('listitem')).toHaveCount(0);
});

test('asks who is there before changing sign-in on a device left open',async ({ page }) => {
  await signIn(page,'owner');
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Sign-in',exact:true }).click();
  await expect(page.getByRole('region',{ name:'Passkeys' })).toContainText('need a named address');
  // Stands in for ten minutes passing.
  await page.route('**/api/security/recovery-codes',route => route.fulfill({ status:403,json:{ error:'Confirm it is you first.',confirm:true } }),{ times:1 });
  const recovery = page.getByRole('region',{ name:'Recovery codes' });
  await recovery.getByRole('button',{ name:'Make recovery codes' }).click();
  const dialog = page.getByRole('dialog',{ name:'Confirm it is you' });
  await dialog.getByLabel('Password').fill('not-the-right-password');
  await dialog.getByRole('button',{ name:'Continue' }).click();
  await expect(dialog.getByRole('alert')).toContainText('not right');
  await dialog.getByLabel('Password').fill(demoPassword);
  await dialog.getByRole('button',{ name:'Continue' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(recovery.getByRole('listitem')).toHaveCount(8);
});

test('keeps a trusted device signed in unless the owner unticks the box',async ({ page }) => {
  const daysLeft = async () => ((await page.context().cookies()).find(cookie => cookie.name.startsWith('makerhub_session'))!.expires * 1000 - Date.now()) / 86_400_000;
  await signInWithForm(page,'owner');
  await expect(page.getByRole('button',{ name:'Sign out' })).toBeVisible();
  expect(await daysLeft()).toBeGreaterThan(29);
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByLabel('Keep me signed in on this device').uncheck();
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in' }).click();
  await expect(page.getByRole('button',{ name:'Sign out' })).toBeVisible();
  expect(await daysLeft()).toBeLessThan(1);
});

test('a guest requests a print from a shared link and follows it without an account', async ({ page,browser },testInfo) => {
  const errors: string[] = [];
  page.on('pageerror',error => errors.push(error.message));
  await signIn(page,'owner');
  await navigate(page,'Settings');
  await expect(page.getByLabel('App name')).toHaveValue('MakerHub');
  await page.getByRole('button',{ name:'Quick add' }).click();
  await page.getByRole('button',{ name:'Print request link for friends' }).click();
  await page.getByRole('button',{ name:'Create request link' }).click();
  const link = await page.getByLabel('Request link').inputValue();
  await expect(page.getByText('For now this link only opens on this computer.')).toBeVisible();
  await page.getByLabel('Request link').scrollIntoViewIfNeeded();
  await page.screenshot({ path:testInfo.outputPath('guest-link.png') });
  const context = await browser.newContext({ ...testInfo.project.use });
  const name = 'Desk hook ' + testInfo.project.name;
  try {
    const guest = await context.newPage();
    guest.on('pageerror',error => errors.push(error.message));
    await guest.goto(link);
    await expect(guest.getByRole('heading',{ name:'Request a print' })).toBeVisible();
    await guest.getByLabel('Your name').fill('Sam');
    await guest.getByLabel('Request name').fill(name);
    await guest.getByText('Add a deadline, budget or notes').click();
    await guest.getByLabel('Budget (SGD)').fill('15');
    await guest.getByRole('button',{ name:'Send request' }).click();
    await expect(guest.getByRole('alert')).toContainText('Add a model URL or choose a model file.');
    await expect(guest.getByRole('alert')).toBeInViewport();
    await guest.screenshot({ path:testInfo.outputPath('guest-form.png'),fullPage:true });
    await guest.getByLabel('Attach a model').setInputFiles({ name:'hook.stl',mimeType:'model/stl',buffer:Buffer.from('not a model') });
    await guest.getByRole('button',{ name:'Send request' }).click();
    await expect(guest.getByRole('alert')).toContainText('Your request is saved but not sent.');
    await expect(guest.getByRole('button',{ name:'Send request' })).toBeDisabled();
    await guest.getByLabel('Add a model file').setInputFiles({ name:'hook.stl',mimeType:'model/stl',buffer:Buffer.from('solid hook\nendsolid hook\n') });
    await guest.getByRole('button',{ name:'Upload' }).click();
    await expect(guest.getByText('hook.stl added.')).toBeVisible();
    await guest.getByRole('button',{ name:'Send request' }).click();
    await expect(guest.getByText('Request sent.')).toBeVisible();
    const tracking = await guest.getByLabel('Tracking link').inputValue();

    await page.reload();
    await navigate(page,'Print requests');
    await expect(page.getByRole('row',{ name:new RegExp(name) })).toContainText('Guest');
    await page.getByRole('button',{ name,exact:true }).click();
    const dialog = page.getByRole('dialog',{ name });
    await expect(dialog.getByText('S$15.00')).toBeVisible();
    await dialog.getByRole('button',{ name:'Prepare quote' }).click();
    await dialog.getByLabel('Filament per copy (g)').fill('120');
    await dialog.getByLabel('Filament price (SGD/kg)').fill('20');
    await dialog.getByLabel('Consumables per job (SGD)').fill('0.6');
    await dialog.getByLabel('Labour or design').selectOption('Hourly');
    await dialog.getByLabel('Hours').fill('1');
    await dialog.getByLabel('Hourly rate (SGD)').fill('10');
    await dialog.getByRole('combobox',{ name:'Discount' }).selectOption('Amount');
    await dialog.getByLabel('Discount (SGD)').fill('1');
    await dialog.getByLabel('Note to requester').fill('Ready next week.');
    await page.screenshot({ path:testInfo.outputPath('quote-editor.png') });
    await dialog.getByRole('button',{ name:'Check price' }).click();
    await expect(dialog.getByText('S$12.00')).toBeVisible();
    await expect(dialog.getByText('Your estimated production cost: S$3.00.')).toBeVisible();
    await dialog.getByRole('button',{ name:'Edit',exact:true }).click();
    await expect(dialog.getByLabel('Hours')).toHaveValue('1');
    await dialog.getByRole('button',{ name:'Check price' }).click();
    await page.screenshot({ path:testInfo.outputPath('quote-check.png') });
    await dialog.getByRole('button',{ name:'Send quote' }).click();
    await expect(dialog.getByRole('region',{ name:'Quote' })).toContainText('Not accepted yet');
    await page.screenshot({ path:testInfo.outputPath('guest-owner.png') });

    await guest.goto('about:blank');
    await guest.goto(tracking);
    await expect(guest.getByText('The workshop has sent a price.',{ exact:false })).toBeVisible();
    await expect(guest.getByRole('region',{ name:'Quote' })).toContainText('S$12.00');
    await expect(guest.getByRole('button',{ name:'Accept quote' })).toBeVisible();
    await guest.getByRole('textbox',{ name:'Message' }).fill('Go ahead, thanks.');
    await guest.getByRole('button',{ name:'Send message' }).click();
    await expect(guest.getByText('Go ahead, thanks.')).toBeVisible();
    await expect(guest.getByRole('textbox',{ name:'Message' })).toHaveValue('');
    await guest.screenshot({ path:testInfo.outputPath('guest-tracking.png'),fullPage:true });
    for (const width of [320,390,768,1440]) {
      await guest.setViewportSize({ width,height:850 });
      expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }

    await dialog.getByRole('button',{ name:'New tracking link' }).click();
    await dialog.getByRole('button',{ name:'Create link' }).click();
    const fresh = await dialog.getByLabel('Tracking link').inputValue();
    await guest.getByRole('button',{ name:'Refresh' }).click();
    await expect(guest.getByRole('alert')).toContainText('This tracking link is not valid.');
    await guest.goto(fresh);
    await expect(guest.getByRole('heading',{ name })).toBeVisible();
    await expect(guest.getByText('Go ahead, thanks.')).toBeVisible();
    await guest.getByRole('button',{ name:'Cancel request' }).click();
    await guest.getByRole('button',{ name:'Confirm cancellation' }).click();
    await expect(guest.getByText('Request cancelled.')).toBeVisible();
    await expect(guest.getByRole('textbox',{ name:'Message' })).toHaveCount(0);
  } finally { await context.close(); }
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Print requests');
  await page.getByRole('button',{ name:'Turn off' }).click();
  await page.getByRole('button',{ name:'Turn off link' }).click();
  await expect(page.getByRole('button',{ name:'Create request link' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the request page draws the print a friend describes and follows it',async ({ page,browser },testInfo) => {
  await signIn(page,'owner');
  const origin = demoOrigin();
  const { link } = await (await page.request.post(origin + '/api/workspaces/personal/guest-link',{ data:{ enabled:true },headers:{ Origin:origin } })).json();
  const context = await browser.newContext({ ...testInfo.project.use });
  try {
    const guest = await context.newPage();
    const problems: string[] = [];
    guest.on('console',message => { if (message.type() === 'error') problems.push(message.text()); });
    guest.on('pageerror',error => problems.push(error.message));
    await guest.goto(link);
    const preview = guest.getByRole('complementary',{ name:'Your request so far' });
    const layers = preview.locator('.build-done rect');
    await expect(preview).toContainText('PLA, any colour');
    await expect(layers).toHaveCount(4);
    await expect(guest.getByLabel('Budget (SGD)')).toBeHidden();
    await guest.getByLabel('Model URL').fill('https://makerworld.com/en/models/40146-robot-arm');
    await expect(preview.locator('[data-drawing=robot]')).toBeVisible();
    await expect(preview).toContainText('Robot arm');
    await expect(preview).toContainText('MakerWorld');
    await expect(layers).toHaveCount(12);
    const first = guest.getByRole('group',{ name:'Filament 1' });
    await first.getByRole('button',{ name:'Blue',exact:true }).click();
    await expect(first.getByLabel('Colour')).toHaveValue('Blue');
    await expect(first.getByRole('button',{ name:'Blue',exact:true })).toHaveAttribute('aria-pressed','true');
    await expect(preview).toContainText('PLA, Blue');
    const plain = await layers.last().evaluate(layer => layer.style.fill);
    await guest.getByRole('button',{ name:'Add another filament' }).click();
    await guest.getByRole('group',{ name:'Filament 2' }).getByLabel('Colour').fill('Red');
    await expect.poll(() => layers.last().evaluate(layer => layer.style.fill)).not.toBe(plain);
    expect(await layers.first().evaluate(layer => layer.style.fill)).toBe(plain);
    await guest.getByLabel('Copies').fill('3');
    await expect(preview).toContainText('3 copies');
    await guest.getByLabel('Your name').fill('Sam');
    await expect(layers).toHaveCount(16);
    await guest.getByText('Add a deadline, budget or notes').click();
    await guest.getByLabel('Special requirements').fill('No visible seam, please.');
    for (const width of [320,390,768,1440]) {
      await guest.setViewportSize({ width,height:850 });
      expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await guest.setViewportSize(testInfo.project.use.viewport!);
    await guest.getByRole('button',{ name:'Send request' }).click();

    await expect(guest.getByRole('heading',{ name:'Robot arm' })).toBeVisible();
    await expect(guest.locator('.track-hero [data-drawing=robot] .build-done rect').first()).toBeVisible();
    await expect(guest.getByText('No visible seam, please.')).toBeVisible();
    await guest.getByRole('textbox',{ name:'Message' }).fill('Is blue all right?');
    await guest.getByRole('button',{ name:'Send message' }).click();
    const said = guest.getByRole('listitem').filter({ hasText:'Is blue all right?' });
    await expect(said).toHaveClass(/is-mine/);
    await expect(said).toContainText('You');
    for (const width of [320,390,768,1440]) {
      await guest.setViewportSize({ width,height:850 });
      expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    expect(problems).toEqual([]);
  } finally { await context.close(); }
});

test('the owner turns on notifications and a friend\'s request opens from one',async ({ page,context,pushDemo },testInfo) => {
  const capture = async (name: string) => { if (process.env.MAKERHUB_PUSH_QA) await page.screenshot({ path:testInfo.outputPath('push-' + name + '.png') }); };
  if (process.env.MAKERHUB_PUSH_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  await context.grantPermissions(['notifications'],{ origin:pushDemo });
  await standInPush(page.context());
  const headers = { Origin:pushDemo };
  const call = async (path: string,data: object,key?: string) => { const reply = await context.request.post(pushDemo + '/api/' + path,{ data,headers:{ ...headers,...(key && { 'X-Guest-Key':key }) } });expect(reply.ok(),await reply.text()).toBe(true);return reply.json(); };
  const signInHere = async () => { await call('session',{ username:'owner',password:demoPassword });await page.goto(pushDemo + '/#settings');await page.reload(); };
  const devices = async () => (await (await context.request.get(pushDemo + '/api/notifications')).json()).devices;
  await signInHere();
  await page.getByRole('button',{ name:'Notifications',exact:true }).click();
  await expect(page.getByRole('button',{ name:'Turn on notifications' })).toBeVisible();
  await capture('off');
  await page.getByRole('button',{ name:'Turn on notifications' }).click();
  await expect(page.getByText('Notifications are on for this device.')).toBeVisible();
  await page.getByRole('button',{ name:'Send a test' }).click();
  await expect(page.getByText('Sent.')).toBeVisible();
  await capture('on');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  // A message arrives while the workshop is open on another page.
  const { link } = await call('workspaces/personal/guest-link',{ enabled:true });
  await call('guest/requests',{ guestName:'Sam',name:'Toy boat',modelUrl:'https://example.test/boat',clientRequestId:crypto.randomUUID(),trackingKey:'a'.repeat(64) },new URLSearchParams(new URL(link).hash.split('?')[1]).get('key')!);
  expect(await openNotification(page,pushDemo,{ title:'New print request',body:'Sam: Toy boat',url:'/#requests',tag:'one' }))
    .toMatchObject({ title:'New print request',body:'Sam: Toy boat',icon:'/icon-192.png',tag:'one',requireInteraction:true,renotify:true });
  await expect(page.getByRole('heading',{ name:'Print requests',level:1 })).toBeVisible();
  await expect(page.getByRole('row',{ name:/Toy boat/ })).toBeVisible();

  // Signing out stops this device. Signing in again brings it back without asking.
  expect(await devices()).toBe(1);
  await page.getByRole('button',{ name:'Sign out' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  await call('session',{ username:'owner',password:demoPassword });
  expect(await devices()).toBe(0);
  await signInHere();
  await expect.poll(devices).toBe(1);
  await page.getByRole('button',{ name:'Notifications',exact:true }).click();
  await page.getByRole('button',{ name:'Turn off' }).click();
  await expect(page.getByText('Notifications are off on this device.')).toBeVisible();
  expect(await devices()).toBe(0);
});

test('a friend is told about a question, and turning it off leaves the owner\'s own notifications alone',async ({ page,context,browser,pushDemo },testInfo) => {
  const capture = async (view: Page,name: string) => { if (process.env.MAKERHUB_ALERT_QA) await view.screenshot({ path:testInfo.outputPath('alert-' + name + '.png'),fullPage:true }); };
  const dark = process.env.MAKERHUB_ALERT_QA === 'dark';
  if (dark) await page.emulateMedia({ colorScheme:'dark' });
  const headers = { Origin:pushDemo };
  const call = async (path: string,data: object) => { const reply = await context.request.post(pushDemo + '/api/' + path,{ data,headers });expect(reply.ok(),await reply.text()).toBe(true);return reply.json(); };
  const fits = async (view: Page) => expect(await view.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(view.viewportSize()!.width);
  await context.grantPermissions(['notifications'],{ origin:pushDemo });
  await standInPush(context);

  // The owner already has theirs in this browser, then tries their own request link in it.
  await call('session',{ username:'owner',password:demoPassword });
  await page.goto(pushDemo + '/#settings');
  await page.getByRole('button',{ name:'Notifications',exact:true }).click();
  await page.getByRole('button',{ name:'Turn on notifications' }).click();
  await expect(page.getByText('Notifications are on for this device.')).toBeVisible();
  const subscription = () => page.evaluate(() => localStorage.getItem('test-subscription'));
  const ownerSubscription = await subscription();
  const { link } = await call('workspaces/personal/guest-link',{ enabled:true });
  await page.goto(link);
  await page.reload();
  await page.getByLabel('Request name').fill('Toy boat');
  await page.getByLabel('Model URL').fill('https://example.test/boat');
  await page.getByLabel('Your name').fill('Sam');
  await page.getByRole('button',{ name:'Send request' }).click();
  await expect(page.getByText('Request sent.')).toBeVisible();
  const alerts = page.getByRole('region',{ name:'Notifications' });
  await expect(alerts).toContainText('Hear when there is news');
  await capture(page,'sent');await fits(page);
  await alerts.getByRole('button',{ name:'Turn on notifications' }).click();
  await expect(alerts).toContainText('Notifications are on for this device.');
  expect(await subscription()).toBe(ownerSubscription);

  // Choosing the notification opens that request with the new message in it.
  const [{ id }] = (await (await context.request.get(pushDemo + '/api/requests')).json()).filter((row: { name: string }) => row.name === 'Toy boat');
  await page.getByRole('link',{ name:'View all my requests' }).click();
  await expect(alerts).toContainText('You will hear when there is news');
  await capture(page,'on');await fits(page);
  await call('requests/' + id + '/review',{ status:'Awaiting clarification',message:'Which size should it be?' });
  await openNotification(page,pushDemo,{ title:'The workshop has a question',body:'Toy boat',url:'/request#mine?request=' + id,tag:'two' });
  await expect(page.getByRole('heading',{ name:'Toy boat',level:1 })).toBeVisible();
  await expect(page.getByText('Which size should it be?')).toBeVisible();
  await expect(alerts).toHaveCount(0);

  await page.getByRole('link',{ name:'Back to My requests' }).click();
  await alerts.getByRole('button',{ name:'Turn off' }).click();
  await expect(alerts).toContainText('Notifications are off on this device.');
  expect(await subscription()).toBe(ownerSubscription);
  await alerts.getByRole('button',{ name:'Turn on notifications' }).click();
  await expect(alerts).toContainText('You will hear when there is news');
  await page.getByRole('button',{ name:'Forget on this device' }).click();
  await page.getByRole('button',{ name:'Forget on this device' }).click();
  await expect(page.getByRole('heading',{ name:'I have a PIN' })).toBeVisible();
  await page.goto(pushDemo + '/#settings');
  await page.reload();
  await page.getByRole('button',{ name:'Notifications',exact:true }).click();
  await expect(page.getByRole('button',{ name:'Turn off' })).toBeVisible();

  // An iPhone needs the home screen first, and a friend with an account gets the same switch.
  const phone = await browser.newContext({ ...testInfo.project.use,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',...(dark && { colorScheme:'dark' as const }) });
  try {
    await phone.addInitScript(() => { Reflect.deleteProperty(window,'PushManager'); });
    const view = await phone.newPage();
    await view.goto(link);
    await view.getByLabel('Request name').fill('Shelf');
    await view.getByLabel('Model URL').fill('https://example.test/shelf');
    await view.getByLabel('Your name').fill('Alex');
    await view.getByRole('button',{ name:'Send request' }).click();
    await view.getByRole('link',{ name:'View all my requests' }).click();
    await expect(view.getByRole('region',{ name:'Notifications' })).toContainText('Choose a PIN above.');
    await capture(view,'iphone');await fits(view);
  } finally { await phone.close(); }
  await call('session',{ username:'friend',password:demoPassword });
  await page.goto(pushDemo + '/');
  await page.reload();
  await alerts.getByRole('button',{ name:'Turn on notifications' }).click();
  await expect(alerts).toContainText('Notifications are on for this device.');
  await capture(page,'account');await fits(page);
});

test('MakerHub can be added to a home screen, and friends get their own page',async ({ page,browser,pushDemo },testInfo) => {
  const capture = async (view: Page,name: string) => { if (process.env.MAKERHUB_PUSH_QA) await view.screenshot({ path:testInfo.outputPath('push-' + name + '.png') }); };
  const manifest = async (view: Page) => view.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]');
    if (!link) return null;
    const { name,start_url,icons } = await (await fetch(link.href)).json();
    const sizes = await Promise.all(icons.map(async ({ src,sizes }: { src: string; sizes: string }) => { const image = new Image();image.src = src;await image.decode();return sizes === image.naturalWidth + 'x' + image.naturalHeight; }));
    return [name,start_url,sizes.every(Boolean)];
  });
  // This browser was never given permission, so the page says how to allow it.
  await page.request.post(pushDemo + '/api/session',{ data:{ username:'owner',password:demoPassword },headers:{ Origin:pushDemo } });
  await page.addInitScript(() => Object.defineProperty(Notification,'permission',{ get:() => 'denied' }));
  await page.goto(pushDemo + '/#settings');
  await page.getByRole('button',{ name:'Notifications',exact:true }).click();
  await expect(page.getByText('are blocked on this device')).toBeVisible();
  await capture(page,'blocked');
  await page.goto('/');
  await expect.poll(() => manifest(page)).toEqual(['MakerHub','/',true]);
  await page.goto('/request');
  await expect.poll(() => manifest(page)).toEqual(['My print requests','/request',true]);
  await page.goto('/request?workspace=another');
  await expect.poll(() => manifest(page)).toBe(null);

  // Safari on an iPhone offers no notifications until the site is opened from its icon.
  const phone = await browser.newContext({ ...testInfo.project.use,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    ...(process.env.MAKERHUB_PUSH_QA === 'dark' && { colorScheme:'dark' as const }) });
  try {
    const view = await phone.newPage();
    await view.addInitScript(() => { Reflect.deleteProperty(window,'PushManager'); });
    await phone.request.post(pushDemo + '/api/session',{ data:{ username:'owner',password:demoPassword },headers:{ Origin:pushDemo } });
    await view.goto(pushDemo + '/#settings');
    await view.getByRole('button',{ name:'Notifications',exact:true }).click();
    await expect(view.getByText('Add MakerHub to your home screen first.')).toBeVisible();
    await expect(view.getByRole('button',{ name:'Turn on notifications' })).toHaveCount(0);
    await capture(view,'iphone');
  } finally { await phone.close(); }
});

test('every menu item fits on a laptop screen',async ({ page },testInfo) => {
  test.skip(testInfo.project.name !== 'desktop','Phones open the menu over the page and scroll it.');
  await page.setViewportSize({ width:1440,height:720 });
  await signIn(page,'owner');
  const menu = page.getByRole('navigation',{ name:'Workshop' });
  await expect(menu.getByRole('link',{ name:'Settings',exact:true })).toBeInViewport({ ratio:1 });
  expect(await menu.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button',{ name:'Take the tour' })).toBeInViewport({ ratio:1 });
  if (process.env.MAKERHUB_MENU_QA) await page.screenshot({ path:testInfo.outputPath('menu-open.png') });
  await page.getByRole('button',{ name:'Collapse sidebar' }).click();
  await expect(page.getByRole('button',{ name:'Take the tour' })).toBeInViewport({ ratio:1 });
  if (process.env.MAKERHUB_MENU_QA) await page.screenshot({ path:testInfo.outputPath('menu-collapsed.png') });
});

test('a new account is shown around once and can take the tour again',async ({ page },testInfo) => {
  const capture = async (name: string) => { if (process.env.MAKERHUB_TOUR_QA) await page.screenshot({ path:testInfo.outputPath('tour-' + name + '.png') }); };
  if (process.env.MAKERHUB_TOUR_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  const tour = page.getByRole('region',{ name:'Welcome tour' });
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  // The demo's visitor has never signed in before. Its owner and friend have already had the tour.
  await signIn(page,'visitor');
  await expect(tour.getByRole('heading')).toBeFocused();
  await expect(tour).toContainText('Step 1 of 3');
  await capture('friend');await fits();
  await tour.getByRole('button',{ name:'Next' }).click();
  await expect(tour).toContainText('Step 2 of 3');
  await page.reload();
  await expect(tour).toContainText('Step 1 of 3');
  await tour.getByRole('button',{ name:'Skip tour' }).click();
  await expect(tour).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading',{ name:'My print requests' })).toBeVisible();
  await expect(tour).toHaveCount(0);
  await page.getByRole('button',{ name:'Take the tour' }).click();
  await expect(tour).toContainText('Step 1 of 3');

  await signIn(page,'owner');
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  await expect(tour).toHaveCount(0);
  const menu = page.getByRole('button',{ name:'Open navigation' });
  if (await menu.isVisible()) await menu.click();
  await capture('menu');
  await page.getByRole('button',{ name:'Take the tour' }).click();
  await expect(tour.getByRole('heading')).toBeFocused();
  for (const title of ['Overview','Projects','Inventory','Print requests','Print queue','Settings']) {
    await expect(page).toHaveTitle(new RegExp(' · ' + title + '$'));
    await expect(tour.getByRole('heading')).toBeFocused();
    await capture(title.toLowerCase().replace(' ','-'));await fits();
    if (title === 'Inventory') {
      await tour.getByRole('button',{ name:'Back' }).click();
      await expect(page).toHaveTitle(/ · Projects$/);
      await tour.getByRole('button',{ name:'Next' }).click();
    }
    await tour.getByRole('button',{ name:title === 'Settings' ? 'Finish' : 'Next' }).click();
  }
  await expect(tour).toHaveCount(0);
  await expect(page).toHaveTitle(/ · Overview$/);
});

test('a friend sees all their prints together and opens them on another phone with a PIN',async ({ page,browser },testInfo) => {
  const capture = async (view: Page,name: string) => { if (process.env.MAKERHUB_LIST_QA) await view.screenshot({ path:testInfo.outputPath('list-' + name + '.png'),fullPage:true }); };
  const errors: string[] = [];
  await signIn(page,'owner');
  const origin = demoOrigin(),headers = { Origin:origin };
  const { link } = await (await page.request.post(origin + '/api/workspaces/personal/guest-link',{ data:{ enabled:true },headers })).json();
  const use = { ...testInfo.project.use,...(process.env.MAKERHUB_LIST_QA === 'dark' && { colorScheme:'dark' as const }) };
  const laptop = await browser.newContext(use),phone = await browser.newContext(use);
  try {
    const friend = await laptop.newPage();
    friend.on('pageerror',error => errors.push(error.message));
    await friend.goto(link);
    const requestsNav = friend.locator('.login-header').getByRole('link',{ name:'My requests',exact:true });
    await expect(requestsNav).toHaveAttribute('href','/request');
    await expect(requestsNav).toBeInViewport();
    await requestsNav.click({ trial:true });
    await capture(friend,'request-header');
    const send = async (name: string,colour: string) => {
      await friend.goto(link);
      await friend.reload();
      await friend.getByLabel('Request name').fill(name);
      await friend.getByLabel('Model URL').fill('https://example.test/' + encodeURIComponent(name));
      await friend.getByRole('button',{ name:colour,exact:true }).click();
      await friend.getByLabel('Your name').fill('Sam');
      await friend.getByRole('button',{ name:'Send request' }).click();
      await expect(friend.getByText('Request sent.')).toBeVisible();
      await expect(friend.getByRole('link',{ name:'View all my requests' })).toBeInViewport();
      return friend.getByLabel('Tracking link').inputValue();
    };
    const boat = await send('Toy boat','Blue');
    await expect(friend.getByRole('heading',{ name:'Saved in My requests' })).toBeVisible();
    await capture(friend,'sent');
    await send('Robot arm','Red');
    const rows = (await (await page.request.get(origin + '/api/requests')).json()) as { id: string; name: string }[];
    const review = async (name: string,data: object) => expect((await page.request.post(origin + '/api/requests/' + rows.find(row => row.name === name)!.id + '/review',{ data,headers })).ok()).toBe(true);
    await review('Toy boat',{ status:'Awaiting clarification',message:'Which size?' });

    await friend.getByRole('link',{ name:'View all my requests' }).click();
    await expect(friend).toHaveURL(origin + '/request');
    const needs = friend.getByRole('region',{ name:'Needs you' });
    await expect(needs).toContainText('Toy boat');
    await expect(needs).toContainText('The workshop has a question for you.');
    await expect(friend.getByRole('region',{ name:'On the way' })).toContainText('Robot arm');
    await expect(friend.getByRole('button',{ name:'Choose a PIN' })).toBeInViewport();
    await capture(friend,'mine');
    expect(await friend.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(friend.viewportSize()!.width);
    await needs.getByRole('link').click();
    await friend.getByRole('textbox',{ name:/^Message/ }).fill('The small one');
    await friend.getByRole('button',{ name:'Send message' }).click();
    await expect(friend.getByText('Message sent.')).toBeVisible();
    await expect(friend.getByLabel('Tracking link')).toHaveCount(0);
    await friend.getByRole('link',{ name:'Back to My requests' }).click();
    await friend.getByRole('button',{ name:'Choose a PIN' }).click();
    await friend.getByLabel('Username').fill('Sam');
    await friend.getByLabel('6-digit PIN').fill('123456');
    await friend.getByRole('button',{ name:'Save PIN' }).click();
    await expect(friend.getByRole('alert')).toHaveText('Choose a PIN that is harder to guess.');
    await friend.getByLabel('6-digit PIN').fill('493817');
    await capture(friend,'pin');
    await friend.getByRole('button',{ name:'Save PIN' }).click();
    await expect(friend.getByText('PIN saved.')).toBeVisible();
    await expect(friend.getByText('Open /request on another device and enter Sam and your PIN.')).toBeVisible();
    await capture(friend,'pin-saved');

    const oldTrackingKey = crypto.randomUUID().replaceAll('-','').repeat(2);
    const requestKey = new URLSearchParams(new URL(link).hash.split('?')[1]).get('key')!;
    const earlier = await page.request.post(origin + '/api/guest/requests',{
      headers:{ ...headers,'X-Guest-Key':requestKey },
      data:{ guestName:'Sam',name:'Desk clip',modelUrl:'https://example.test/clip',clientRequestId:crypto.randomUUID(),trackingKey:oldTrackingKey },
    });
    expect(earlier.status()).toBe(201);
    await friend.getByRole('button',{ name:'Add an older request' }).click();
    await friend.getByLabel('Tracking link').fill(origin + '/#track?key=' + oldTrackingKey);
    await friend.getByRole('button',{ name:'Add request',exact:true }).click();
    await expect(friend.getByRole('listitem').filter({ hasText:'Desk clip' })).toBeVisible();

    const other = await phone.newPage();
    other.on('pageerror',error => errors.push(error.message));
    await other.goto(origin + '/request');
    await expect(other.getByRole('heading',{ name:'I have a PIN' })).toBeVisible();
    await expect(other.getByText('Robot arm')).toHaveCount(0);
    await capture(other,'sign-in');
    await other.getByLabel('Username').fill('sam');
    await other.getByLabel('6-digit PIN').fill('493818');
    await other.getByRole('button',{ name:'Show my requests' }).click();
    await expect(other.getByRole('alert')).toContainText('do not match');
    await other.getByLabel('6-digit PIN').fill('493817');
    await other.getByRole('button',{ name:'Show my requests' }).click();
    await expect(other).toHaveURL(origin + '/request');
    await other.reload();
    await expect(other.getByRole('listitem').filter({ hasText:'Robot arm' })).toBeVisible();
    await expect(other.getByRole('listitem').filter({ hasText:'Toy boat' })).toBeVisible();
    await expect(other.getByRole('listitem').filter({ hasText:'Desk clip' })).toBeVisible();
    await other.goto(link);
    await other.getByRole('link',{ name:'My requests',exact:true }).click();
    await other.getByRole('link',{ name:'Robot arm' }).click();
    await expect(other.getByRole('heading',{ name:'Robot arm' })).toBeVisible();
    const saved = other.url();
    await other.getByRole('link',{ name:'Back to My requests' }).click();
    await other.getByRole('button',{ name:'Forget on this device' }).click();
    await other.getByRole('button',{ name:'Forget on this device' }).click();
    await expect(other.getByRole('heading',{ name:'I have a PIN' })).toBeVisible();
    // A page saved from the list asks for the PIN again once this device has forgotten it.
    await other.goto(saved);
    await other.reload();
    await expect(other.getByRole('heading',{ name:'I have a PIN' })).toBeVisible();

    // An older link still works by itself, and can be added to the list.
    await other.goto(boat);
    await expect(other.getByRole('heading',{ name:'Toy boat' })).toBeVisible();
    await other.getByRole('button',{ name:'Save to My requests' }).click();
    await expect(other.getByRole('heading',{ name:'Saved in My requests' })).toBeVisible();
    await expect(other.getByRole('link',{ name:'View all my requests' })).toBeFocused();
    await other.getByRole('link',{ name:'View all my requests' }).click();
    await expect(other.getByRole('listitem').filter({ hasText:'Toy boat' })).toBeVisible();
    await expect(other.getByText('Robot arm')).toHaveCount(0);
    await other.getByRole('button',{ name:'Link to an existing PIN' }).click();
    await other.getByLabel('Username').fill('Sam');
    await other.getByLabel('6-digit PIN').fill('493817');
    await other.getByRole('button',{ name:'Link these requests' }).click();
    await expect(other.getByRole('listitem').filter({ hasText:'Robot arm' })).toBeVisible();
    await expect(other.getByRole('listitem').filter({ hasText:'Desk clip' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await laptop.close();await phone.close(); }
});

test('the owner clears finished requests into History and deletes one',async ({ page },testInfo) => {
  const capture = async (name: string) => { if (process.env.MAKERHUB_LIST_QA) await page.screenshot({ path:testInfo.outputPath('owner-' + name + '.png') }); };
  if (process.env.MAKERHUB_LIST_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  await signIn(page,'owner');
  const origin = demoOrigin(),headers = { Origin:origin };
  const post = async (path: string,data: object,key?: string) => { const reply = await page.request.post(origin + '/api/' + path,{ data,headers:{ ...headers,...(key && { 'X-Guest-Key':key }) } });expect(reply.ok()).toBe(true);return reply.json(); };
  const { link } = await post('workspaces/personal/guest-link',{ enabled:true });
  const key = new URLSearchParams(new URL(link).hash.split('?')[1]).get('key')!;
  for (const [index,name] of ['Woven basket','Broken clip'].entries()) {
    const clientRequestId = crypto.randomUUID();
    await post('guest/requests',{ guestName:'Test',name,modelUrl:'https://example.test/' + index,clientRequestId,trackingKey:String(index).repeat(64) },key);
    await post('requests/' + clientRequestId + '/review',{ status:'Rejected' });
  }
  await page.reload();
  await navigate(page,'Print requests');
  const row = (name: string) => page.getByRole('row',{ name:new RegExp(name) });
  const options = (name: string) => page.getByRole('button',{ name:'Options for ' + name });
  await options('Headphone stand bracket').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Open request']);
  await expect(page.getByText('To clear or delete it, reject it or finish it first.')).toBeVisible();
  await page.keyboard.press('Escape');
  if (testInfo.project.name === 'desktop') await row('Woven basket').click({ button:'right' });
  else await options('Woven basket').click();
  await capture('menu');
  await page.getByRole('menuitem',{ name:'Clear into History' }).click();
  await expect(page.getByText('Woven basket moved to History.')).toBeVisible();
  await expect(row('Woven basket')).toHaveCount(0);
  await page.getByLabel('Filter requests').selectOption('Rejected');
  await page.getByRole('button',{ name:'Clear finished (1)' }).click();
  await expect(page.getByText('Broken clip moved to History.')).toBeVisible();
  await expect(page.getByLabel('Filter requests')).toHaveValue('');
  await expect(row('Headphone stand bracket'),'the other requests come back when a status has none left').toBeVisible();
  await page.getByLabel('Filter requests').selectOption('History');
  await expect(row('Broken clip')).toBeVisible();
  await capture('history');
  await options('Broken clip').click();
  await page.getByRole('menuitem',{ name:'Move back to the list' }).click();
  await expect(row('Broken clip')).toHaveCount(0);
  await page.getByRole('button',{ name:'Woven basket',exact:true }).click();
  await page.getByRole('dialog',{ name:'Woven basket',exact:true }).getByRole('button',{ name:'Delete request' }).click();
  const confirm = page.getByRole('dialog',{ name:'Delete Woven basket?' });
  await expect(confirm.getByRole('button',{ name:'Keep request' })).toBeFocused();
  await capture('delete');
  await confirm.getByRole('button',{ name:'Delete request' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Nothing in History yet.')).toBeVisible();
  await page.getByLabel('Filter requests').selectOption('');
  await expect(row('Broken clip')).toBeVisible();
});

test('the owner deletes an archived project after seeing what goes with it',async ({ page }) => {
  await signIn(page,'owner');
  const origin = demoOrigin(),headers = { Origin:origin };
  const send = async (path: string,data: object) => (await page.request.post(origin + '/api/' + path,{ data,headers })).json();
  const project = await send('projects',{ name:'Old test',status:'Archived' });
  await send('tasks',{ title:'Try it',projectId:project.id });
  await send('prints',{ name:'Old print',projectId:project.id });
  await page.reload();
  await navigate(page,'Projects');
  await page.getByLabel('Filter records').selectOption('Archived');
  const card = page.getByRole('button',{ name:/^Old test/ });
  const dialog = page.getByRole('dialog',{ name:'Delete Old test?' });
  const choose = async () => {
    await page.getByRole('button',{ name:'Options for Old test' }).click();
    await page.getByRole('menuitem',{ name:'Delete project' }).click();
  };
  await choose();
  await expect(dialog).toContainText('with its 1 task and attached files. You cannot undo it.');
  await expect(dialog).toContainText('1 print job will stay, without a project.');
  await expect(dialog.getByRole('button',{ name:'Keep project' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeVisible();
  await choose();
  await dialog.getByRole('button',{ name:'Delete project' }).click();
  await expect(page.getByText('Old test was deleted.')).toBeVisible();
  await expect(card).toHaveCount(0);
  await navigate(page,'Print queue');
  await expect(page.getByRole('button',{ name:'Old print',exact:true })).toBeVisible();
});

test('the owner opens FreeCAD inside MakerHub and only they can stop it',async ({ page,desktopDemo }) => {
  const capture = async (name: string) => { if (process.env.MAKERHUB_APPS_QA) await page.screenshot({ path:test.info().outputPath(name + '.png') }); };
  if (process.env.MAKERHUB_APPS_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  const problems: string[] = [];
  page.on('pageerror',error => problems.push(error.message));
  page.on('console',message => { if (message.type() === 'error') problems.push(message.text()); });
  await page.goto(desktopDemo);
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in',exact:true }).click();
  await navigate(page,'Applications');
  const card = page.getByRole('region',{ name:'FreeCAD',exact:true });
  await expect(card).toContainText('Not running');
  const menu = page.getByRole('button',{ name:'Open navigation' });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button',{ name:'Take the tour' }).click();
  const tour = page.getByRole('region',{ name:'Welcome tour' });
  await expect(tour).toContainText('Step 1 of 7');
  for (let step = 1; step < 6; step += 1) await tour.getByRole('button',{ name:'Next' }).click();
  await expect(tour).toContainText('Design and slice here too');
  await page.keyboard.press('Escape');
  await expect(tour).toHaveCount(0);
  await expect(card).toContainText('Not running');
  await capture('apps-stopped');
  problems.length = 0;
  await card.getByRole('button',{ name:'Open FreeCAD' }).click();
  await expect(page.getByText('Starting FreeCAD.',{ exact:false })).toBeVisible();
  await capture('apps-starting');
  const stream = page.frameLocator('iframe[title=FreeCAD]');
  await expect(stream.getByText('Streaming')).toBeVisible();
  await capture('apps-open');
  await expect(page.getByRole('button',{ name:'Close web page' })).toHaveCount(0);
  const box = await page.locator('iframe').boundingBox(),size = page.viewportSize()!;
  expect(box!.width).toBe(size.width);
  expect(box!.y + box!.height).toBe(size.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);

  // Reloading and leaving both keep it running.
  await page.reload();
  await expect(stream.getByText('Streaming')).toBeVisible();
  await page.getByRole('button',{ name:'MakerHub',exact:true }).click();
  await expect(card).toContainText('Running');
  await expect(page.locator('iframe')).toHaveCount(0);
  await card.getByRole('button',{ name:'Open FreeCAD' }).click();
  await expect(stream.getByText('Streaming')).toBeVisible();
  await page.goBack();
  await expect(page.locator('iframe')).toHaveCount(0);

  await card.getByRole('button',{ name:'Stop' }).click();
  const dialog = page.getByRole('dialog',{ name:'Stop FreeCAD?' });
  await expect(dialog.getByRole('button',{ name:'Keep it running' })).toBeFocused();
  await capture('apps-stop');
  await dialog.getByRole('button',{ name:'Stop FreeCAD' }).click();
  await expect(card).toContainText('Not running');
  expect(problems).toEqual([]);
});

test('a web page opened by Bambu Studio has a way back',async ({ page,desktopDemo }) => {
  if (process.env.MAKERHUB_APPS_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  await page.goto(desktopDemo);
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in',exact:true }).click();
  await navigate(page,'Applications');
  await page.getByRole('region',{ name:'Bambu Studio' }).getByRole('button',{ name:'Open Bambu Studio' }).click();
  const stream = page.frameLocator('iframe[title="Bambu Studio"]');
  await expect(stream.getByText('Streaming')).toBeVisible();
  const back = page.getByRole('button',{ name:'Close web page' });
  await expect(back).toHaveAttribute('title','Close Firefox and go back to Bambu Studio');
  if (process.env.MAKERHUB_APPS_QA) await page.screenshot({ path:test.info().outputPath('bambu-open.png') });
  await back.click();
  await expect(stream.getByText('Back in the app')).toBeVisible();
  await expect(back).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const { x,width } = (await page.getByRole('button',{ name:'Stop',exact:true }).boundingBox())!;
  expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('files go to the applications and come back without a download',async ({ page,desktopDemo },testInfo) => {
  if (process.env.MAKERHUB_APPS_QA === 'dark') await page.emulateMedia({ colorScheme:'dark' });
  const capture = async (name: string) => { if (process.env.MAKERHUB_APPS_QA) await page.screenshot({ path:testInfo.outputPath(name + '.png') }); };
  const problems: string[] = [];
  page.on('pageerror',error => problems.push(error.message));
  await page.goto(desktopDemo);
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password').fill(demoPassword);
  await page.getByRole('button',{ name:'Sign in',exact:true }).click();
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:/^Sensor enclosure/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button',{ name:'Files',exact:true }).click();
  await dialog.getByLabel('Choose an attachment').setInputFiles({ name:'lid.stl',mimeType:'model/stl',buffer:Buffer.from('solid lid\nendsolid lid\n') });
  await dialog.getByRole('button',{ name:'Upload',exact:true }).click();
  await dialog.getByRole('button',{ name:'Send lid.stl to FreeCAD and Bambu Studio' }).click();
  await expect(dialog.getByText('lid.stl is ready for your applications.')).toBeVisible();
  await expect(dialog.getByRole('link',{ name:'Open Bambu Studio' })).toHaveAttribute('href',/#applications\?open=bambustudio$/);
  await capture('share-sent');

  // The stand-in for Bambu Studio leaves a sliced file next to it.
  await dialog.getByRole('button',{ name:'Get from FreeCAD or Bambu Studio' }).click();
  const saved = dialog.getByRole('region',{ name:'Files from FreeCAD or Bambu Studio' });
  await expect(saved.getByRole('listitem')).toHaveCount(2);
  await capture('share-list');
  await saved.getByRole('button',{ name:'Add sliced.3mf' }).click();
  await expect(dialog.getByText('sliced.3mf · version 1 is available.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.getByRole('button',{ name:'Close',exact:true }).click();

  await navigate(page,'Print queue');
  await page.getByRole('button',{ name:'New print job' }).click();
  await dialog.getByText('Import sliced 3MF',{ exact:true }).click();
  await dialog.getByRole('button',{ name:'Get from Bambu Studio' }).click();
  await expect(dialog.getByRole('region',{ name:'Files from Bambu Studio' }).getByRole('listitem')).toHaveCount(1);
  await dialog.getByRole('button',{ name:'Use sliced.3mf' }).click();
  await dialog.getByLabel('Copies represented by this selection').fill('2');
  await expect(dialog.locator('.slicer-totals').last()).toContainText('Per copy 6 g filament');
  await capture('share-slicer');
  await dialog.getByRole('button',{ name:'Use slicer estimates' }).click();
  await expect(dialog.getByText('Slicer estimates copied into the form.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the owner links Onshape documents to a project',async ({ page }) => {
  await signIn(page,'owner');
  await navigate(page,'Applications');
  const card = (name: string) => page.getByRole('region',{ name,exact:true });
  await expect(card('Onshape').getByRole('link',{ name:'Open Onshape' })).toHaveAttribute('href','https://cad.onshape.com/documents');
  await expect(card('Blender')).toContainText('on your Mac');
  await expect(card('FreeCAD')).toContainText('Update MakerHub there to set it up.');
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:/^Sensor enclosure/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button',{ name:'Plan',exact:true }).click();
  const documents = dialog.getByRole('region',{ name:'Onshape documents' });
  await documents.getByRole('button',{ name:'Link a document' }).click();
  await documents.getByLabel('Document name').fill('Enclosure lid');
  await documents.getByLabel('Onshape link').fill('https://example.test/documents/1');
  await documents.getByRole('button',{ name:'Save link' }).click();
  await expect(documents.getByRole('alert')).toContainText('Onshape');
  const address = 'https://cad.onshape.com/documents/0123456789abcdef01234567';
  await documents.getByLabel('Onshape link').fill(address);
  await documents.getByRole('button',{ name:'Save link' }).click();
  await expect(documents.getByRole('link',{ name:'Enclosure lid' })).toHaveAttribute('href',address);
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Applications');
  await expect(card('Onshape').getByRole('link',{ name:/Enclosure lid/ })).toHaveAttribute('href',address);
  await card('Onshape').getByRole('button',{ name:'Sensor enclosure' }).click();
  await dialog.getByRole('button',{ name:'Plan',exact:true }).click();
  await documents.getByRole('button',{ name:'Unlink Enclosure lid' }).click();
  await expect(documents.getByRole('link')).toHaveCount(0);
});

test('a guest accepts a quote and the owner queues it',async ({ page,browser },testInfo) => {
  await signIn(page,'owner');
  const name = 'Quoted stand ' + testInfo.project.name;
  await navigate(page,'Settings');
  await page.getByLabel('Labour (SGD/hour)').fill('12.5');
  await page.getByRole('button',{ name:'Save settings' }).click();
  await expect(page.getByText('Workspace settings saved.')).toBeVisible();
  await navigate(page,'Print requests');
  await page.getByRole('button',{ name:'Create request link' }).click();
  const link = await page.getByLabel('Request link').inputValue();
  const context = await browser.newContext({ ...testInfo.project.use });
  try {
    const guest = await context.newPage();
    await guest.goto(link);
    await guest.getByLabel('Your name').fill('Alex');
    await guest.getByLabel('Request name').fill(name);
    await guest.getByLabel('Model URL').fill('https://example.test/stand');
    await guest.getByRole('button',{ name:'Send request' }).click();
    await expect(guest.getByText('Request sent.')).toBeVisible();
    await page.reload();
    await navigate(page,'Print requests');
    await page.getByRole('button',{ name,exact:true }).click();
    const dialog = page.getByRole('dialog',{ name });
    await dialog.getByRole('button',{ name:'Prepare quote' }).click();
    await dialog.getByLabel('Starting price').selectOption('Fixed price');
    await dialog.getByRole('spinbutton',{ name:'Price (SGD)',exact:true }).fill('8');
    await dialog.getByLabel('Labour or design').selectOption('Hourly');
    await expect(dialog.getByLabel('Hourly rate (SGD)')).toHaveValue('12.5');
    await dialog.getByLabel('Hours').fill('2');
    await dialog.getByRole('button',{ name:'Check price' }).click();
    await expect(dialog.getByText('Your estimated production cost: unknown.')).toBeVisible();
    await dialog.getByRole('button',{ name:'Send quote' }).click();
    await expect(dialog.getByRole('button',{ name:'Record acceptance' })).toBeVisible();
    await expect(dialog.getByRole('button',{ name:'Add to print queue' })).toHaveCount(0);
    await guest.getByRole('button',{ name:'Refresh' }).click();
    await expect(guest.getByRole('region',{ name:'Quote' })).toContainText('S$33.00');
    await guest.screenshot({ path:testInfo.outputPath('quote-guest.png'),fullPage:true });
    await sendFixedQuote(dialog,'Change quote','9');
    await guest.getByRole('button',{ name:'Accept quote' }).click();
    await expect(guest.getByRole('alert')).toContainText('The price has changed.');
    await expect(guest.getByRole('region',{ name:'Quote' })).toContainText('S$34.00');
    await guest.getByRole('button',{ name:'Accept quote' }).click();
    await expect(guest.getByText('Quote accepted.')).toBeVisible();
    await expect(guest.getByRole('button',{ name:'Accept quote' })).toHaveCount(0);
    await page.reload();
    await page.getByRole('button',{ name,exact:true }).click();
    await expect(dialog.getByText('Accepted by requester',{ exact:false })).toBeVisible();
    await dialog.getByRole('button',{ name:'Add to print queue' }).click();
    await dialog.getByRole('button',{ name:'Create queued job' }).click();
    await expect(page.getByRole('dialog').getByText('Cost breakdown')).toBeVisible();
    await page.getByRole('button',{ name:'Close',exact:true }).click();
    await navigate(page,'Print requests');
    await page.getByRole('button',{ name,exact:true }).click();
    await expect(dialog.getByText('Price charged')).toBeVisible();
    await expect(dialog.getByText('Not recorded')).toBeVisible();
    await expect(dialog.getByRole('button',{ name:'Change quote' })).toHaveCount(0);
    await page.screenshot({ path:testInfo.outputPath('quote-outcome.png') });
    await page.getByRole('button',{ name:'Close',exact:true }).click();
  } finally { await context.close(); }
  await navigate(page,'Settings');
  await page.screenshot({ path:testInfo.outputPath('quote-settings.png'),fullPage:true });
  await navigate(page,'Print requests');
  await page.getByRole('button',{ name:'Turn off' }).click();
  await page.getByRole('button',{ name:'Turn off link' }).click();
  await expect(page.getByRole('button',{ name:'Create request link' })).toBeVisible();
});

test('a friend’s payments and refund are visible on both sides',async ({ page,browser },testInfo) => {
  await signIn(page,'owner');
  const name = 'Paid hook ' + testInfo.project.name;
  const { key } = await acceptedGuestRequest(page,name);
  await navigate(page,'Print requests');
  await page.getByLabel('Filter requests').selectOption('Money owed');
  const row = page.getByRole('row').filter({ hasText:name });
  await expect(row).toContainText('S$10.00 to pay');
  await row.getByRole('button',{ name,exact:true }).click();
  const dialog = page.getByRole('dialog',{ name });
  const panel = dialog.getByRole('region',{ name:'Payments' });
  const record = async (action: string,amount: string,method: string,note = '') => {
    await panel.getByRole('button',{ name:'Record ' + action,exact:true }).click();
    await panel.getByLabel('Amount (SGD)').fill(amount);
    await panel.getByLabel('Method').selectOption(method);
    if (note) await panel.getByLabel('Private note').fill(note);
    await panel.locator('form').getByRole('button',{ name:'Record ' + action,exact:true }).click();
    await expect(panel.locator('form')).toHaveCount(0);
  };
  await panel.getByRole('button',{ name:'Record payment',exact:true }).click();
  await expect(panel.getByLabel('Amount (SGD)')).toHaveValue('10');
  await panel.getByRole('button',{ name:'Cancel' }).click();
  await record('payment','6','PayNow','Told me in person');
  await expect(panel).toContainText('S$4.00 to pay');
  await expect(panel).toContainText('Told me in person');

  const context = await browser.newContext({ ...testInfo.project.use });
  try {
    const guest = await context.newPage();
    await guest.goto('/#track?key=' + key);
    const seen = guest.getByRole('region',{ name:'Payments' });
    await expect(seen).toContainText('S$4.00 to pay');
    await expect(seen.getByRole('button')).toHaveCount(0);
    await record('payment','5','Cash');
    await expect(panel).toContainText('Overpaid by S$1.00');
    await record('refund','1','Cash');
    await expect(panel).toContainText('Paid in full');
    await page.screenshot({ path:testInfo.outputPath('payments-owner.png') });
    await guest.getByRole('button',{ name:'Refresh' }).click();
    await expect(seen).toContainText('Paid in full');
    await expect(seen.getByRole('listitem')).toHaveCount(3);
    await expect(seen.getByRole('listitem').filter({ hasText:'Refund' })).toContainText('S$1.00');
    await expect(guest.getByText('Told me in person')).toHaveCount(0);
    await guest.screenshot({ path:testInfo.outputPath('payments-guest.png'),fullPage:true });
  } finally { await context.close(); }

  await panel.getByRole('button',{ name:'Remove S$1.00 refund' }).click();
  await expect(panel).toContainText('Remove the S$1.00 cash refund from');
  await expect(panel.getByRole('button',{ name:'Keep' })).toBeFocused();
  await panel.getByRole('button',{ name:'Remove refund' }).click();
  await expect(panel).toContainText('Overpaid by S$1.00');
  await expect(panel.getByRole('listitem').filter({ hasText:'Removed' })).toHaveCount(1);
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await expect(row).toHaveCount(0);
});

test('the owner shares a finished print photo and takes it back',async ({ page,browser },testInfo) => {
  await signIn(page,'owner');
  const name = 'Photo hook ' + testInfo.project.name;
  const { key } = await acceptedGuestRequest(page,name,true);
  await navigate(page,'Print requests');
  await page.getByRole('button',{ name,exact:true }).click();
  const panel = page.getByRole('dialog',{ name }).getByRole('region',{ name:'Photos' });
  await panel.getByRole('button',{ name:'Add a photo' }).click();
  await expect(panel.getByRole('button',{ name:'Share photo' })).toBeDisabled();
  await panel.getByLabel('Choose a photo').setInputFiles({ name:'notes.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not a picture') });
  await expect(panel.getByRole('alert')).toContainText('This browser cannot open that picture.');
  await panel.getByLabel('Choose a photo').setInputFiles(await drawnPicture(page,'#2a6a4a'));
  await expect(panel.getByRole('img',{ name:'Preview' })).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('photo-preview.png') });
  await panel.getByRole('button',{ name:'Share photo' }).click();
  const photo = panel.getByRole('img',{ name:'Photo 1 of ' + name });
  await expect.poll(() => loadedWidth(photo)).toBe(2000);
  await page.screenshot({ path:testInfo.outputPath('photo-owner.png') });

  const context = await browser.newContext({ ...testInfo.project.use });
  try {
    const guest = await context.newPage();
    const addresses: string[] = [], problems: string[] = [];
    guest.on('request',request => addresses.push(request.url()));
    guest.on('console',message => { if (message.type() === 'error') problems.push(message.text()); });
    await guest.goto('/#track?key=' + key);
    const seen = guest.getByRole('img',{ name:'Photo 1 of ' + name });
    await expect.poll(() => loadedWidth(seen)).toBe(2000);
    await guest.getByRole('button',{ name:'Enlarge photo 1' }).click();
    await expect(guest.getByRole('button',{ name:'Shrink photo 1' })).toBeVisible();
    await guest.screenshot({ path:testInfo.outputPath('photo-guest.png'),fullPage:true });
    expect(addresses.filter(address => address.includes(key))).toEqual([]);
    expect(problems).toEqual([]);
    await panel.getByRole('button',{ name:'Stop sharing photo 1' }).click();
    await expect(panel.getByRole('button',{ name:'Keep sharing' })).toBeFocused();
    await panel.getByRole('button',{ name:'Stop sharing',exact:true }).click();
    await expect(photo).toHaveCount(0);
    await guest.reload();
    await expect(guest.getByRole('heading',{ name })).toBeVisible();
    await expect(guest.getByRole('img',{ name:'Photo 1 of ' + name })).toHaveCount(0);
  } finally { await context.close(); }
});

test('a friend lists several filaments, helped by the link and a sliced file',async ({ page,browser },testInfo) => {
  await signIn(page,'owner');
  await page.goto('/#requests');
  await expect(page.getByText('One link works for all your friends')).toBeVisible();
  const create = page.getByRole('button',{ name:'Create request link' });
  const shared = page.getByLabel('Request link');
  await expect(create.or(shared)).toBeVisible();
  if (await create.isVisible()) await create.click();
  const link = await shared.inputValue();
  const context = await browser.newContext({ ...testInfo.project.use });
  try {
    const guest = await context.newPage();
    await guest.goto(link);
    const requestName = guest.getByLabel('Request name');
    await guest.getByLabel('Model URL').fill('https://makerworld.com/en/models/40146-articulated-dragon');
    await expect(requestName).toHaveValue('Articulated dragon');
    await expect(guest.getByText('MakerWorld link')).toBeVisible();
    const name = 'Two colour sign ' + testInfo.project.name;
    await requestName.fill(name);
    await guest.getByLabel('Model URL').fill('https://www.printables.com/model/3161-3d-benchy');
    await expect(requestName).toHaveValue(name);
    const file = zipSync({ 'Metadata/slice_info.config':strToU8('<config><plate><filament id="1" type="PLA" color="#FF6A13FF" used_g="12.34"/><filament id="2" type="PETG" color="#1C1D1FFF" used_g="3.1"/></plate></config>') });
    await guest.getByLabel('Attach a model').setInputFiles({ name:'sign.gcode.3mf',mimeType:'model/3mf',buffer:Buffer.from(file) });
    const first = guest.getByRole('group',{ name:'Filament 1' }),second = guest.getByRole('group',{ name:'Filament 2' });
    await expect(first.getByLabel('Weight per copy (g)')).toHaveValue('12.34');
    await expect(second.getByLabel('Material')).toHaveValue('PETG');
    await expect(guest.getByText('Filled in from the sliced file')).toBeVisible();
    await first.getByLabel('Colour').fill('Orange');
    await guest.getByRole('button',{ name:'Add another filament' }).click();
    const third = guest.getByRole('group',{ name:'Filament 3' });
    await expect(third).toBeVisible();
    await guest.getByRole('button',{ name:'Remove filament 3' }).click();
    await expect(third).toHaveCount(0);
    await guest.getByLabel('Your name').fill('Sam');
    await guest.screenshot({ path:testInfo.outputPath('request-filaments.png'),fullPage:true });
    await guest.getByRole('button',{ name:'Send request' }).click();
    await expect(guest.getByText('Request sent.')).toBeVisible();
    await expect(guest.getByText('PLA, Orange, 12.34 g')).toBeVisible();

    await page.reload();
    await page.getByRole('button',{ name,exact:true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('15.44 g per copy in total')).toBeVisible();
    await dialog.getByRole('button',{ name:'Prepare quote' }).click();
    await expect(dialog.getByLabel('Filament per copy (g)')).toHaveValue('15.44');
    await dialog.getByLabel('Starting price').selectOption('Free');
    await dialog.getByRole('button',{ name:'Check price' }).click();
    await dialog.getByRole('button',{ name:'Approve for free' }).click();
    await dialog.getByRole('button',{ name:'Add to print queue' }).click();
    await expect(dialog.getByLabel('Job notes')).toHaveValue(/PLA, Orange, 12.34 g per copy\nPETG, #1c1d1f, 3.1 g per copy/);
  } finally { await context.close(); }
});

test('a project gets a drawing, an emoji or a photo found online',async ({ page },testInfo) => {
  await signIn(page,'owner');
  const name = 'Robot arm ' + testInfo.project.name;
  await expect.poll(() => page.evaluate(async title => (await fetch('/api/projects',{ method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify({ name:title }) })).status,name)).toBe(201);
  const photo = (await drawnPicture(page,'#2563b8')).buffer;
  const searches: string[] = [];
  await page.route('**/api/photo-search**',route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/photo-search')) {
      searches.push(url.searchParams.get('q') ?? '');
      return route.fulfill({ json:[{ id:'4c9447af-dc33-4d64-b4ad-127c5b62597c',title:'Blue robot',creator:'someone',licence:'CC BY 2.0',page:'https://photos.example.test/1' },
        { id:'0bd4125f-8112-4cc5-8020-d6f1c5d63794',title:'Missing robot',creator:'',licence:'CC0 1.0',page:'' }] });
    }
    if (url.pathname.includes('0bd4125f')) return route.fulfill({ status:502,json:{ error:'Gone.' } });
    return route.fulfill({ body:photo,contentType:'image/jpeg' });
  });
  await page.goto('/#projects');
  await page.reload();
  const card = page.getByRole('button',{ name:new RegExp(name) }).first();
  await expect(card.locator('[data-drawing=robot]').first()).toBeVisible();
  await card.click();
  const dialog = page.getByRole('dialog');
  const editor = dialog.getByRole('region',{ name:'Picture' });
  const cover = dialog.locator('.project-cover');
  await dialog.getByRole('button',{ name:'Add picture' }).first().click();
  await editor.getByRole('button',{ name:'Icons' }).click();
  await page.screenshot({ path:testInfo.outputPath('project-icons.png') });
  await editor.getByRole('button',{ name:'Rocket',exact:true }).click();
  await expect(cover.locator('[data-drawing=rocket]')).toBeVisible();
  await dialog.getByRole('button',{ name:'Change picture' }).click();
  await editor.getByRole('button',{ name:'Icons' }).click();
  await editor.getByLabel('Any emoji').fill('🦾');
  await editor.getByRole('button',{ name:'Use emoji' }).click();
  await expect(cover.getByText('🦾')).toBeVisible();
  await dialog.getByRole('button',{ name:'Change picture' }).click();
  await editor.getByRole('button',{ name:'Find a photo' }).click();
  const words = editor.getByLabel('What should it show?');
  await expect(words).toHaveValue(name);
  expect(searches).toEqual([]);
  await words.fill('robot');
  await editor.getByRole('button',{ name:'Search',exact:true }).click();
  await expect(editor.getByRole('button',{ name:/Missing robot/ })).toHaveCount(0);
  await editor.getByRole('button',{ name:/Blue robot/ }).click();
  await expect(editor.getByRole('img',{ name:'Preview' })).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('project-photo-search.png') });
  await editor.getByRole('button',{ name:'Save picture' }).click();
  await expect(editor).toHaveCount(0);
  await expect(cover.locator('img')).toBeVisible();
  expect(searches).toEqual(['robot']);
  await dialog.getByRole('button',{ name:'Files',exact:true }).click();
  await expect(dialog.getByText('Blue robot by someone (CC BY 2.0).jpg')).toBeVisible();
  await dialog.getByRole('button',{ name:'Change picture' }).click();
  await editor.getByRole('button',{ name:'Icons' }).click();
  await editor.getByRole('button',{ name:'Automatic' }).click();
  await expect(cover.locator('[data-drawing=robot]')).toBeVisible();
});

test('the owner adds pictures to a project, a part and a needed part',async ({ page },testInfo) => {
  await signIn(page,'owner');
  const dialog = page.getByRole('dialog');
  const editor = dialog.getByRole('region',{ name:'Picture' });
  const sees = (scope: Locator) => expect.poll(() => scope.locator('img').first().evaluate((image: HTMLImageElement) => image.naturalWidth).catch(() => 0)).toBeGreaterThan(0);
  const choose = async (colour: string) => {
    await dialog.getByRole('button',{ name:'Add picture' }).first().click();
    await editor.getByLabel('Choose a picture').setInputFiles(await drawnPicture(page,colour));
    await expect(editor.getByRole('img',{ name:'Preview' })).toBeVisible();
    await editor.getByRole('button',{ name:'Save picture' }).click();
    await expect(editor).toHaveCount(0);
  };
  await navigate(page,'Projects');
  const card = page.getByRole('button',{ name:/^Lab server shelf/ });
  await expect(card.locator('svg.build')).toBeVisible();
  await card.click();
  await choose('#7443a8');
  await sees(dialog.locator('.project-cover'));
  await page.screenshot({ path:testInfo.outputPath('picture-project.png') });
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await sees(card);

  await navigate(page,'Bill of materials');
  const needed = page.getByRole('row').filter({ hasText:'Digital temperature sensor' });
  await expect(needed.locator('img')).toHaveCount(0);
  await navigate(page,'Inventory');
  await page.getByRole('button',{ name:'Digital temperature sensor',exact:true }).click();
  await dialog.getByRole('button',{ name:'Add picture' }).click();
  await editor.evaluate(async element => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;canvas.height = 400;
    canvas.getContext('2d')!.fillRect(0,0,300,400);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!)));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob],'image.png',{ type:'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste',{ clipboardData,bubbles:true,cancelable:true }));
  });
  await expect(editor.getByRole('img',{ name:'Preview' })).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('picture-paste.png') });
  await editor.getByRole('button',{ name:'Save picture' }).click();
  const enlarge = dialog.getByRole('button',{ name:'Enlarge picture' });
  await sees(enlarge);
  await enlarge.click();
  await expect(dialog.getByRole('button',{ name:'Shrink picture' })).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('picture-part.png') });
  await dialog.getByRole('button',{ name:'Files',exact:true }).click();
  const attached = dialog.getByRole('listitem').filter({ has:page.getByRole('button',{ name:'Remove picture' }) });
  await expect(attached.locator('strong')).toHaveText('Digital temperature sensor picture.jpg');
  expect((await attached.locator('strong').boundingBox())!.width).toBeGreaterThan(120);
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await sees(page.getByRole('row').filter({ hasText:'Digital temperature sensor' }));
  await page.screenshot({ path:testInfo.outputPath('picture-inventory.png'),fullPage:true });

  // A needed part shows the stock part's picture until it has its own.
  await navigate(page,'Bill of materials');
  await sees(needed);
  const inherited = await needed.locator('img').getAttribute('src');
  await page.getByRole('button',{ name:'Digital temperature sensor',exact:true }).click();
  await choose('#c4412d');
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await expect(needed.locator('img')).not.toHaveAttribute('src',inherited!);
  await page.getByRole('button',{ name:'Digital temperature sensor',exact:true }).click();
  await dialog.getByRole('button',{ name:'Change picture' }).click();
  await editor.getByRole('button',{ name:'Remove picture' }).click();
  await expect(editor).toHaveCount(0);
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await expect(needed.locator('img')).toHaveAttribute('src',inherited!);

  await navigate(page,'Projects');
  await card.click();
  await dialog.getByRole('button',{ name:'Change picture' }).click();
  await editor.getByRole('button',{ name:'Remove picture' }).click();
  await expect(dialog.locator('.project-cover svg.build')).toBeVisible();
  await dialog.getByRole('button',{ name:'Plan',exact:true }).click();
  await dialog.getByRole('button',{ name:'New specification' }).click();
  await dialog.getByLabel('Component name').fill('Shelf bracket');
  await dialog.getByRole('button',{ name:'Save specification' }).click();
  const requirement = dialog.getByRole('article').filter({ hasText:'Shelf bracket' });
  await requirement.getByRole('button',{ name:'Add picture' }).click();
  await editor.getByLabel('Choose a picture').setInputFiles(await drawnPicture(page,'#2563b8'));
  await editor.getByRole('button',{ name:'Save picture' }).click();
  await sees(requirement);
  await page.screenshot({ path:testInfo.outputPath('picture-requirement.png') });

  // With two choosers open, a pasted screenshot goes to the newer one. Text pasted into a field stays text.
  await dialog.getByRole('button',{ name:'Add picture' }).first().click();
  await requirement.getByRole('button',{ name:'Change picture' }).click();
  await expect(editor).toHaveCount(2);
  const paste = (target: Locator, text = '') => target.evaluate(async (element,text) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 40;
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!)));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob],'image.png',{ type:'image/png' }));
    if (text) clipboardData.setData('text/plain',text);
    return element.dispatchEvent(new ClipboardEvent('paste',{ clipboardData,bubbles:true,cancelable:true }));
  },text);
  expect(await paste(editor.first())).toBe(false);
  await expect(requirement.getByRole('img',{ name:'Preview' })).toBeVisible();
  await expect(dialog.getByRole('img',{ name:'Preview' })).toHaveCount(1);
  await requirement.getByRole('button',{ name:'Edit project allocation' }).click();
  expect(await paste(dialog.getByRole('spinbutton').first(),'3')).toBe(true);
});

test('the overview, stock list and request tracker show what needs doing at a glance', async ({ page }) => {
  await signIn(page,'owner');
  const attention = page.getByRole('region',{ name:'Needs your attention' });
  await expect(attention.getByRole('button',{ name:/Headphone stand bracket/ })).toContainText('New request from friend');
  await expect(attention.getByRole('button',{ name:/Measure mounting hole spacing/ })).toContainText('Overdue');
  await expect(attention.getByRole('button',{ name:/M3 × 12 socket screw/ })).toContainText('3 pcs available, minimum 12');
  await attention.getByRole('button',{ name:/Headphone stand bracket/ }).click();
  const steps = page.getByRole('dialog').getByRole('list',{ name:'Request progress' });
  await expect(steps.getByRole('listitem')).toHaveText([/Sent/,/Review/,/Approved/,/Printing/,/Ready/]);
  await expect(steps.locator('[aria-current=step]')).toContainText('Sent');
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Inventory');
  const shelf = page.getByRole('region',{ name:'Filament' });
  const spool = shelf.getByRole('listitem').filter({ hasText:'PETG · graphite' });
  await expect(spool.locator('.spool-wound')).toHaveCSS('fill','rgb(74, 77, 80)');
  await expect(spool).toContainText('460 g of 1,000 g');
  // An unrecorded full weight is drawn as unknown instead of a level.
  await expect(shelf.getByRole('listitem').filter({ hasText:'PETG · dark blue' }).locator('.spool.is-unknown')).toHaveCount(1);
  await expect(page.getByRole('row',{ name:/M3 × 12 socket screw/ }).getByRole('meter')).toHaveAttribute('aria-valuetext','3 pcs available, minimum 12');
  await expect(page.getByRole('row',{ name:/PETG · graphite/ })).toHaveCount(0);
});

test('projects are drawn by progress and the coming days pick out their tasks', async ({ page }) => {
  await signIn(page,'owner');
  const projects = page.getByRole('region',{ name:'Active projects' });
  const sensor = projects.getByRole('button',{ name:/Sensor enclosure/ });
  await expect(sensor).toContainText('2 of 3 tasks done');
  await expect(sensor.locator('.build-done')).toHaveAttribute('data-layers','11');
  const coming = page.getByRole('region',{ name:'Coming up' });
  await expect(coming.getByRole('button',{ name:/Draft assembly notes/ })).toBeVisible();
  const tomorrow = coming.getByRole('button',{ name:/Tomorrow, 1 task/ });
  await tomorrow.click();
  await expect(tomorrow).toHaveAttribute('aria-pressed','true');
  await expect(coming.getByRole('button',{ name:/Test dimming at low power/ })).toBeVisible();
  await expect(coming.getByRole('button',{ name:/Draft assembly notes/ })).toHaveCount(0);
  await tomorrow.click();
  await expect(coming.getByRole('button',{ name:/Draft assembly notes/ })).toBeVisible();
  await expect(page.getByRole('meter',{ name:'Project budgets used' })).toHaveAttribute('aria-valuetext','S$36.00 of S$445.00');
  await sensor.click();
  await expect(page.getByRole('dialog').getByText('2 of 3 tasks done')).toBeVisible();
  await expect(page.getByRole('dialog').locator('.build-done')).toHaveAttribute('data-layers','11');
});

test('a nearly empty reel keeps its colour and an empty one does not',async ({ page }) => {
  await signIn(page,'owner');
  const origin = demoOrigin();
  for (const [name,initial] of [['Red offcut',15],['Red finished',0]] as const) {
    const response = await page.request.post(origin + '/api/inventory',{ headers:{ Origin:origin },data:{ name,initial,minimum:0,unit:'g',material:'PLA',colour:'Red',spoolNominalGrams:1000 } });
    expect(response.ok()).toBe(true);
  }
  await page.reload();
  await navigate(page,'Inventory');
  const reel = (name: string) => page.getByRole('region',{ name:'Filament' }).getByRole('listitem').filter({ hasText:name });
  // The hub covers a radius of 8, so anything wound has to reach past it.
  await expect(reel('Red offcut')).toContainText('15 g of 1,000 g');
  expect(Number(await reel('Red offcut').locator('.spool-wound').getAttribute('r'))).toBeGreaterThanOrEqual(10);
  await expect(reel('Red finished')).toContainText('0 g of 1,000 g');
  await expect(reel('Red finished').locator('.spool-wound')).toHaveCount(0);
});

test('workshop overview, stored filters, search and both themes render without overflow', async ({ page },testInfo) => {
  const errors: string[] = [];
  page.on('pageerror',error => errors.push(error.message));
  await signInWithForm(page,'owner');
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  await expect(page.getByTitle('Made-up records. Nothing here touches your workshop.')).toBeVisible();
  await expect(page.getByRole('region',{ name:'Active projects' }).getByRole('button',{ name:/Modular bench lighting/ })).toBeVisible();
  // Journeys that ran earlier in the same demo can leave requests open, so count what the server holds.
  const requests: { status: string }[] = await (await page.request.get(demoOrigin() + '/api/requests')).json();
  const waiting = requests.filter(({ status }) => ['Submitted','Under review','Awaiting clarification','Quoted','Approved'].includes(status)).length;
  expect(waiting).toBeGreaterThan(0);
  await expect(page.getByRole('button',{ name:/Open requests/ })).toHaveText(new RegExp('^' + waiting + 'Open requests'));
  await page.screenshot({ path:testInfo.outputPath('overview-light.png'),fullPage:true });
  const switchTheme = page.getByRole('button',{ name:'Switch to dark theme' });
  if (await switchTheme.isVisible()) await switchTheme.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  expect(await page.locator('.stat').first().evaluate(node => getComputedStyle(node).backgroundColor)).toBe('rgb(28, 32, 30)');
  await page.screenshot({ path:testInfo.outputPath('overview-dark.png'),fullPage:true });
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:'List',exact:true }).click();
  await page.getByRole('textbox',{ name:'Search projects' }).fill('sensor');
  await expect(page.getByRole('button',{ name:'Sensor enclosure',exact:true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox',{ name:'Search projects' })).toHaveValue('sensor');
  await page.getByRole('button',{ name:'Search workspace' }).click();
  await page.getByRole('textbox',{ name:'Search all records' }).fill('soldering');
  await expect(page.getByRole('dialog').getByRole('button',{ name:/Modular bench lighting/ })).toBeVisible();
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({ width,height:850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(errors).toEqual([]);
});

test('owner creates a project, opens its task tab and saves a task', async ({ page },testInfo) => {
  await signIn(page,'owner');
  await page.getByRole('button',{ name:'New project',exact:true }).click();
  const name = 'Tool jig ' + testInfo.project.name;
  await page.getByRole('textbox',{ name:'Project name' }).fill(name);
  await page.getByRole('button',{ name:'Create project' }).click();
  await expect(page.getByRole('dialog').getByRole('heading',{ name })).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{ name:'Files',exact:true }).click();
  await expect(page.getByText('No attachments yet.')).toBeVisible();
  await expect(page.getByLabel('Search attachments')).toHaveCount(0);
  await page.getByLabel('Choose an attachment').setInputFiles({ name:'guide.txt',mimeType:'text/plain',buffer:Buffer.from('Fence guide') });
  await page.getByRole('button',{ name:'Upload' }).click();
  await page.getByLabel('Search attachments').fill('jig');
  await expect(page.getByText('No matching attachments.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{ name:'Tasks',exact:true }).click();
  await page.getByRole('button',{ name:'Add task' }).click();
  const taskName = 'Fit the guide ' + testInfo.project.name;
  await page.getByRole('textbox',{ name:'Task title' }).fill(taskName);
  await page.getByLabel('Duration (minutes)').fill('30');
  await page.getByRole('button',{ name:'Create task' }).click();
  await expect(page.getByRole('dialog').getByRole('heading',{ name:taskName,exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await expect(page.getByRole('button',{ name:taskName,exact:true })).toBeVisible();
});

test('requester upload and owner approval stay in separate sessions', async ({ page,browser },testInfo) => {
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const name = 'Clip fixture ' + testInfo.project.name;
  try {
    await signIn(page,'friend');
    await expect(page.getByRole('heading',{ name:'My print requests' })).toBeVisible();
    await page.getByRole('button',{ name:'New request' }).click();
    await page.getByRole('textbox',{ name:'Request name' }).fill(name);
    await page.getByLabel('Copies').fill('3');
    await page.getByLabel('Material',{ exact:true }).selectOption('PETG');
    await page.locator('input[type=file]').setInputFiles({ name:'clip.stl',mimeType:'application/octet-stream',buffer:Buffer.from('solid clip\nendsolid clip\n') });
    await page.getByRole('button',{ name:'Submit request' }).click();
    await expect(page.getByRole('dialog').getByText('Submitted',{ exact:true })).toBeVisible();
    await expect(page.getByRole('link',{ name:'Download clip.stl' })).toBeVisible();
    expect((await page.request.get('/api/inventory')).status()).toBe(403);
    await signIn(owner,'owner');
    await navigate(owner,'Print requests');
    await owner.getByRole('button',{ name,exact:true }).click();
    await owner.getByRole('button',{ name:'Update review' }).click();
    await owner.getByLabel('New status').selectOption('Approved');
    await owner.getByRole('button',{ name:'Save review' }).click();
    await expect(owner.getByRole('button',{ name:'Add to print queue' })).toBeVisible();
    await sendFixedQuote(owner.getByRole('dialog'),'Prepare quote','5');
    await expect(owner.getByRole('button',{ name:'Add to print queue' })).toHaveCount(0);
    await page.reload();
    await page.getByRole('button',{ name,exact:true }).click();
    const quote = page.getByRole('region',{ name:'Quote',exact:true });
    await expect(quote).toContainText('S$5.00');
    await page.getByRole('button',{ name:'Add message' }).click();
    await sendFixedQuote(owner.getByRole('dialog'),'Change quote','6');
    await page.getByRole('button',{ name:'Accept quote' }).click();
    await expect(page.getByRole('alert')).toContainText('The price has changed.');
    await expect(quote).toContainText('S$6.00');
    await page.getByRole('button',{ name:'Accept quote' }).click();
    await expect(quote).toContainText('You accepted this');
    await owner.reload();
    await owner.getByRole('button',{ name,exact:true }).click();
    await owner.getByRole('button',{ name:'Add to print queue' }).click();
    await expect(owner.getByLabel('Copies')).toHaveValue('3');
    await owner.getByRole('button',{ name:'Create queued job' }).click();
    await expect(owner.getByRole('heading',{ name,exact:true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText:name })).toContainText('Queued');
  } finally { await ownerContext.close(); }
});

test('validation failure keeps the form and recovers on retry', async ({ page }) => {
  await signInWithForm(page,'friend');
  await page.getByRole('button',{ name:'New request' }).click();
  await page.getByRole('textbox',{ name:'Request name' }).fill('Draft to retry');
  await page.getByRole('button',{ name:'Submit request' }).click();
  await expect(page.getByRole('alert')).toHaveText('Add a model URL or choose a model file.');
  await expect(page.getByRole('textbox',{ name:'Request name' })).toHaveValue('Draft to retry');
  await page.getByRole('textbox',{ name:'Model URL' }).fill('https://example.test/test-model');
  await page.getByRole('button',{ name:'Submit request' }).click();
  await expect(page.getByRole('dialog').getByText('Submitted',{ exact:true })).toBeVisible();
});

test('CSV mapping imports a selected part without importing invalid records', async ({ page },testInfo) => {
  await signIn(page,'owner');
  await navigate(page,'Inventory');
  await page.getByText('Import or export').click();
  await page.getByRole('button',{ name:'Import CSV' }).click();
  const good = 'Test clamp ' + testInfo.project.name;
  await page.getByLabel('CSV contents').fill('Part,Opening\n' + good + ',4\nBroken row,nan\n');
  await page.getByRole('button',{ name:'Preview rows' }).click();
  await page.getByRole('combobox',{ name:'Part name',exact:true }).selectOption('Part');
  await page.getByRole('combobox',{ name:'Opening quantity',exact:true }).selectOption('Opening');
  await page.getByRole('button',{ name:'Preview rows' }).click();
  await expect(page.getByText('2 rows · 1 selected · 1 flagged')).toBeVisible();
  await page.getByRole('button',{ name:'Import selected' }).click();
  await expect(page.getByText('1 records imported.')).toBeVisible();
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await expect(page.getByRole('row').filter({ hasText:good })).toContainText('4 pcs');
  await expect(page.getByRole('button',{ name:'Broken row' })).toHaveCount(0);
});

test('BOM reservation and purchase receipt update the owner stock view', async ({ page },testInfo) => {
  await signIn(page,'owner');
  const part = 'Insert ' + testInfo.project.name;
  const project = 'Bench fixture ' + testInfo.project.name;
  await navigate(page,'Inventory');
  await page.getByRole('button',{ name:'New part' }).click();
  await page.getByLabel('Part name').fill(part);
  await page.getByLabel('Opening quantity').fill('5');
  await page.getByRole('button',{ name:'Create part' }).click();
  await expect(page.getByRole('dialog').getByRole('heading',{ name:part,exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:'New project' }).click();
  await page.getByLabel('Project name').fill(project);
  await page.getByRole('button',{ name:'Create project' }).click();
  await page.getByRole('button',{ name:'Parts',exact:true }).click();
  await page.getByRole('button',{ name:'Add BOM line' }).click();
  await page.getByLabel('Inventory part').selectOption({ label:part });
  await page.getByLabel('Required quantity').fill('7');
  await page.getByRole('button',{ name:'Create BOM line' }).click();
  await page.getByRole('button',{ name:'Manage reservation' }).click();
  await page.getByRole('spinbutton',{ name:'Quantity',exact:true }).fill('4');
  await page.getByRole('button',{ name:'Record movement' }).click();
  const bom = page.getByRole('dialog');
  await expect(bom.getByText('This reservation')).toBeVisible();
  await page.getByRole('button',{ name:'Plan shortage purchase' }).click();
  await expect(page.getByLabel('Quantity',{ exact:true })).toHaveValue('2');
  await page.getByLabel('Order status').selectOption('Ordered');
  await page.getByRole('button',{ name:'Create purchase' }).click();
  await page.getByRole('button',{ name:'Mark received' }).click();
  await expect(page.getByRole('dialog').getByText('Received',{ exact:true }).first()).toBeVisible();
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Inventory');
  const stock = page.getByRole('row').filter({ hasText:part });
  await expect(stock).toContainText('3 pcs');
  await expect(stock.locator('[data-label=Reserved]')).toHaveText('4');
});

test('changing accounts in another tab removes the owner workspace from the first tab', async ({ page,context }) => {
  await signInWithForm(page,'owner');
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('button',{ name:'Sign out' }).click();
  await expect(page.getByRole('heading',{ name:'Sign in' })).toBeVisible();
  await signInWithForm(other,'visitor');
  await expect(page.getByRole('heading',{ name:'My print requests' })).toBeVisible();
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toHaveCount(0);
  await expect(page.getByRole('navigation',{ name:'Workshop' })).toHaveCount(0);
});

test('owners switch, rename and archive isolated workspaces while preserving Personal workshop', async ({ page }) => {
  await signIn(page,'owner');
  await navigate(page,'Projects');
  const toggle = page.getByRole('button',{ name:'Open navigation' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('button',{ name:'Switch workspace, current Personal workshop' }).click();
  const menu = page.getByRole('navigation',{ name:'Available workspaces' });
  await expect(menu.getByRole('link',{ name:/Personal workshop/ })).toHaveAttribute('aria-current','page');
  await page.getByRole('button',{ name:'New workspace',exact:true }).click();
  await page.getByLabel('Workspace name',{ exact:true }).fill('Electronics bench');
  await page.getByRole('button',{ name:'Create workspace',exact:true }).click();
  await expect(page).toHaveURL(/workspace=/);
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  await expect(page.getByText('No active projects yet.')).toBeVisible();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Workspace and people' }).click();
  const access = page.getByRole('region',{ name:'Workspace access' });
  await access.getByLabel('Workspace name',{ exact:true }).fill('Prototype bench');
  await access.getByRole('button',{ name:'Save workspace name' }).click();
  if (await toggle.isVisible()) {
    await toggle.click();
    const current = page.getByRole('button',{ name:'Switch workspace, current Prototype bench' });
    await expect(current).toBeVisible();
    await current.click();
    await page.getByRole('button',{ name:'Workspace settings',exact:true }).click();
  } else await expect(page.getByRole('button',{ name:'Switch workspace, current Prototype bench' })).toBeVisible();
  await access.getByRole('button',{ name:'Archive workspace',exact:true }).click();
  await access.getByRole('button',{ name:'Confirm archive',exact:true }).click();
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  await expect(page).toHaveURL(url => !url.searchParams.has('workspace'));
  await navigate(page,'Projects');
  await page.getByRole('textbox',{ name:'Search projects' }).fill('Modular bench lighting');
  await expect(page.getByRole('button',{ name:/^Modular bench lighting/ })).toBeVisible();
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Workspace and people' }).click();
  await page.getByRole('button',{ name:'Restore Prototype bench',exact:true }).click();
  await expect(page.getByRole('button',{ name:'Restore Prototype bench',exact:true })).toHaveCount(0);
});

test('project context captures decisions and a component specification without a catalogue product', async ({ page },info) => {
  await signIn(page,'owner');
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:'New project',exact:true }).click();
  await page.getByLabel('Project name').fill('Sensor rig ' + info.project.name);
  await page.getByRole('button',{ name:'Create project',exact:true }).click();
  await page.getByRole('button',{ name:'Plan',exact:true }).click();
  await page.getByRole('button',{ name:'Edit context' }).click();
  await page.getByLabel('Design decisions').fill('Removable upper face');
  await page.getByRole('button',{ name:'Save context' }).click();
  await expect(page.getByText('Removable upper face')).toBeVisible();
  await page.getByRole('button',{ name:'New specification' }).click();
  await page.getByLabel('Component name').fill('Momentary switch');
  await page.getByLabel('Dimensions').fill('12 mm');
  await page.getByRole('button',{ name:'Save specification' }).click();
  await expect(page.getByText('Momentary switch · 1 required')).toBeVisible();
  await expect(page.getByText('No BOM part selected')).toBeVisible();
});

test('assembly material plan combines the same part across projects and respects subassembly copies', async ({ page },info) => {
  await signIn(page,'owner');
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  const origin = new URL(page.url()).origin;
  async function create(path: string,data: Record<string,unknown>) {
    const response = await page.request.post(origin + '/api/' + path,{ data,headers:{ Origin:origin } });
    expect(response.ok()).toBe(true);
    return await response.json();
  }
  const parent = await create('projects',{ name:'Assembly planning fixture' });
  const child = await create('projects',{ name:'Assembly planning child' });
  const part = await create('inventory',{ name:'Assembly fixture fastener',initial:5 });
  const first = await create('bom',{ projectId:parent.id,itemId:part.id,required:1 });
  await create('bom',{ projectId:child.id,itemId:part.id,required:3 });
  await create('stock',{ bomId:first.id,itemId:part.id,kind:'reserve',quantity:1 });
  await create('projects/'+child.id+'/requirements',{ quantity:1,specification:{ name:'Unselected clip' } });
  await page.reload();
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:/^Assembly planning child/ }).click();
  let dialog = page.getByRole('dialog',{ name:child.name });
  await dialog.getByRole('button',{ name:'Plan',exact:true }).click();
  await dialog.getByRole('button',{ name:'Edit context' }).click();
  await dialog.getByLabel('Subassembly of',{ exact:true }).selectOption(parent.id);
  await dialog.getByRole('spinbutton',{ name:'Copies per parent assembly' }).fill('2');
  await dialog.getByRole('button',{ name:'Save context' }).click();
  await expect(dialog.getByText(parent.name+' · 2 per assembly')).toBeVisible();
  await dialog.getByRole('button',{ name:'Close',exact:true }).click();
  await page.getByRole('button',{ name:/^Assembly planning fixture/ }).click();
  dialog = page.getByRole('dialog',{ name:parent.name });
  await dialog.getByRole('button',{ name:'Plan',exact:true }).click();
  const plan = dialog.getByRole('region',{ name:'Assembly material plan' });
  const material = plan.getByRole('article',{ name:part.name });
  await expect(material.getByText('7 pcs',{ exact:true })).toBeVisible();
  await expect(material.getByText('2 pcs short',{ exact:true })).toBeVisible();
  await expect(plan.getByText('Unselected clip · 2 required')).toBeVisible();
  await plan.getByText('Included projects (2)',{ exact:true }).click();
  await expect(plan.getByText(child.name+' · 2 copies')).toBeVisible();
  await plan.getByRole('button',{ name:'Refresh plan' }).click();
  await expect(material.getByText('2 pcs short',{ exact:true })).toBeVisible();
  expect(await plan.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await plan.screenshot({ path:info.outputPath('assembly-material-plan.png') });
});

test('an unfilled requirement gains a stock part, compares suppliers and plans one linked purchase', async ({ page },info) => {
  await signIn(page,'owner');
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  const origin = new URL(page.url()).origin;
  async function create(path: string,data: Record<string,unknown>) {
    const response = await page.request.post(origin + '/api/' + path,{ data,headers:{ Origin:origin } });
    expect(response.ok()).toBe(true);
    return await response.json();
  }
  const project = await create('projects',{ name:'Requirement fixture' });
  const part = await create('inventory',{ name:'Requirement button',initial:1,specifications:'12 mm panel hole' });
  await create('projects/' + project.id + '/requirements',{ quantity:4,specification:{ name:'Panel button',dimensions:'12 mm' } });
  const offer = { variant:'12 mm',minimumPacks:1 };
  await create('inventory/' + part.id + '/offers',{ ...offer,supplier:'Local shop',currency:'SGD',packSize:1,packPrice:'2' });
  await create('inventory/' + part.id + '/offers',{ ...offer,supplier:'Import shop',currency:'CNY',packSize:5,packPrice:'10' });
  await page.reload();
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:/^Requirement fixture/ }).click();
  const dialog = page.getByRole('dialog',{ name:project.name });
  await dialog.getByRole('button',{ name:'Plan',exact:true }).click();
  await dialog.getByRole('button',{ name:'Choose stock part' }).click();
  const picker = dialog.getByRole('region',{ name:'Choose stock part' });
  await picker.getByLabel('Stock part').selectOption(part.id);
  await expect(picker.getByText('12 mm panel hole')).toBeVisible();
  await expect(picker.getByText('3 pcs',{ exact:true })).toBeVisible();
  await picker.screenshot({ path:info.outputPath('choose-part.png') });
  await picker.getByRole('button',{ name:'Use this part' }).click();
  await expect(dialog.getByText('Requirement button is linked to Panel button · 3 short')).toBeVisible();
  await expect(dialog.getByText('No BOM part selected')).toHaveCount(0);
  await expect(dialog.getByRole('button',{ name:'Choose stock part' })).toHaveCount(0);

  await dialog.getByRole('button',{ name:'Compare offers',exact:true }).click();
  const comparison = dialog.getByRole('region',{ name:'Offer comparison' });
  await expect(comparison.getByLabel('Units needed')).toHaveValue('3');
  await comparison.getByLabel('SGD per CNY').fill('0.185');
  await comparison.getByRole('button',{ name:'Compare costs' }).click();
  const rows = comparison.getByRole('article');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Import shop · 12 mm · Lowest estimate');
  await expect(rows.first()).toContainText('S$1.85');
  await expect(rows.first()).toContainText('S$0.37');
  await expect(rows.first()).toContainText('1 pack · 5 units');
  await expect(rows.nth(1)).not.toContainText('Lowest estimate');
  expect(await comparison.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await comparison.screenshot({ path:info.outputPath('offer-comparison.png') });
  await expect(dialog.getByText('CNY 10.00 per pack of 5 · minimum order 1 pack')).toBeVisible();
  await comparison.getByRole('button',{ name:'Change quantity or rates' }).click();
  await comparison.getByLabel('Units needed').fill('1');
  await comparison.getByRole('button',{ name:'Compare costs' }).click();
  await expect(comparison.getByText('Estimated totals for 1 unit, lowest first.',{ exact:false })).toBeVisible();
  await expect(rows.filter({ hasText:'Local shop' })).toContainText('1 pack · 1 unit');
  await comparison.getByRole('button',{ name:'Change quantity or rates' }).click();
  await comparison.getByLabel('Units needed').fill('3');
  await comparison.getByLabel('SGD per CNY').fill('0.185');
  await comparison.getByRole('button',{ name:'Compare costs' }).click();
  await rows.first().getByRole('button',{ name:'Use this offer' }).click();
  await expect(dialog.getByLabel('SGD per CNY')).toHaveValue('0.185');
  await dialog.getByRole('button',{ name:'Calculate pack cost' }).click();
  await dialog.getByRole('button',{ name:'Add to shopping list' }).click();
  await expect(page.getByText('1 pack of 5 · S$0.37 per stock unit before shipping')).toBeVisible();
  const [line] = (await (await page.request.get(origin + '/api/bom')).json()).filter((row: { projectId:string }) => row.projectId === project.id);
  expect(line).toMatchObject({ itemId:part.id,required:4,selected:5 });
});

test('owner splits one purchase between two projects and receives it once', async ({ page },info) => {
  await signIn(page,'owner');
  await expect(page.getByRole('heading',{ name:'Workshop overview' })).toBeVisible();
  const origin = new URL(page.url()).origin;
  async function create(path: string,data: Record<string,unknown>) {
    const response = await page.request.post(origin + '/api/' + path,{ data,headers:{ Origin:origin } });
    expect(response.ok()).toBe(true);
    return await response.json();
  }
  const first = await create('projects',{ name:'Split lamp fixture' });
  const second = await create('projects',{ name:'Split clock fixture' });
  const part = await create('inventory',{ name:'Split fixture magnet',initial:2 });
  const line = await create('bom',{ projectId:first.id,itemId:part.id,required:4 });
  await create('bom',{ projectId:second.id,itemId:part.id,required:3 });
  await create('purchases',{ name:'Split magnet order',itemId:part.id,projectId:first.id,bomId:line.id,quantity:10,status:'Ordered',estimatedSgd:5 });
  await page.reload();
  await navigate(page,'Purchases');
  await page.getByRole('button',{ name:/Split magnet order/ }).click();
  const dialog = page.getByRole('dialog',{ name:'Split magnet order' });
  const split = dialog.getByRole('region',{ name:'Project split' });
  await split.getByRole('button',{ name:'Split between projects' }).click();
  await expect(dialog.getByText('S$5.00',{ exact:true })).toBeVisible();
  await expect(split.getByText('4 pcs still needed')).toBeVisible();
  await expect(split.getByText('3 pcs still needed')).toBeVisible();
  await expect(split.getByText('2 pcs of unreserved stock can cover part of this.',{ exact:false })).toBeVisible();
  await split.getByLabel(second.name).fill('3');
  await expect(split.getByText('3 pcs more than this order contains. Reduce a share.')).toBeVisible();
  await split.getByRole('button',{ name:'Save split' }).click();
  await expect(split.getByRole('alert')).toContainText('exceed the ordered quantity');
  await split.getByLabel(first.name).fill('4');
  await expect(split.getByText('7 of 10 pcs shared · 3 to general stock')).toBeVisible();
  await split.screenshot({ path:info.outputPath('split-editor.png') });
  await split.getByRole('button',{ name:'Save split' }).click();
  await expect(split.getByRole('article',{ name:first.name })).toContainText('S$2.00');
  await expect(split.getByRole('article',{ name:second.name })).toContainText('S$1.50');
  await expect(split.getByRole('article',{ name:'General stock' })).toContainText('3 pcs');
  expect(await split.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await split.screenshot({ path:info.outputPath('split-saved.png') });
  await dialog.getByRole('button',{ name:'Mark received' }).click();
  await expect(split.getByRole('button',{ name:'Edit split' })).toHaveCount(0);
  await dialog.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Projects');
  await page.getByRole('button',{ name:/^Split clock fixture/ }).click();
  await page.getByRole('dialog').getByRole('button',{ name:'Purchases',exact:true }).click();
  await expect(page.getByRole('dialog').getByText('3 of 10 for this project')).toBeVisible();
});

test('a pack quote becomes a purchase only after confirmation and preserves stock-unit quantities', async ({ page },info) => {
  await signIn(page,'owner');
  await navigate(page,'Inventory');
  await page.getByRole('button',{ name:'New part',exact:true }).click();
  await page.getByLabel('Part name').fill('Speaker ' + info.project.name);
  await page.getByRole('button',{ name:'Create part',exact:true }).click();
  await page.getByRole('button',{ name:'Suppliers',exact:true }).click();
  await page.getByRole('button',{ name:'Add supplier offer',exact:true }).click();
  await page.getByRole('textbox',{ name:'Supplier',exact:true }).fill('Speaker shop');
  await page.getByLabel('Selected variant').fill('4Ω 2W pair');
  await page.getByLabel('Base price per pack').fill('2.15');
  await page.getByLabel('Units per pack').fill('2');
  await page.getByRole('button',{ name:'Save supplier offer',exact:true }).click();
  await page.getByRole('button',{ name:'Calculate purchase',exact:true }).click();
  await page.getByRole('button',{ name:'Calculate pack cost',exact:true }).click();
  await expect(page.getByText('S$1.075',{ exact:true })).toBeVisible();
  await page.getByRole('button',{ name:'Add to shopping list',exact:true }).click();
  await expect(page.getByText('1 pack of 2 · S$1.075 per stock unit before shipping')).toBeVisible();
});

test('owner reviews private purchasing evidence and approves a shopping item',async ({ page },testInfo) => {
  await signIn(page,'owner');
  await navigate(page,'Shopping assistant');
  await page.getByRole('button',{ name:'New review' }).click();
  await expect(page.getByRole('heading',{ name:'Product review' })).toBeVisible();
  await page.getByLabel('Upload screenshots').setInputFiles('tests/fixtures/purchasing/speakers.png');
  await expect(page.getByRole('img',{ name:'speakers.png' })).toBeVisible();
  await page.getByText('Screenshot text',{ exact:true }).click();
  await page.getByLabel('Original text or transcript').fill('Product: Mini speaker\nAvailable variants: 8Ω 5W\nSelected: 4Ω 2W\nPack size: 2\nQuantity: 1\nCheckout: S$2.15');
  await page.getByRole('button',{ name:'Extract from text' }).click();
  await expect(page.getByText('S$1.075 per item')).toBeVisible();
  await expect(page.getByLabel('Selected variant',{ exact:true })).toHaveValue('4Ω 2W');
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path:testInfo.outputPath('purchasing-review.png'),fullPage:true });
  await page.getByRole('button',{ name:'Prepare context' }).click();
  await expect(page.getByLabel('Context package')).toHaveValue(/Original images|originalImages/);
  await page.getByRole('button',{ name:'Approve and add to purchases' }).click();
  await expect(page.getByText('Added to purchases.')).toBeVisible();
  await page.getByRole('button',{ name:'Open purchase' }).click();
  await expect(page.getByRole('heading',{ name:'Mini speaker' })).toBeVisible();
  await page.getByRole('link',{ name:'Open screenshot review' }).click();
  await expect(page.getByRole('img',{ name:'speakers.png' })).toBeVisible();
});

test('owner samples distinct recording frames and retains the original separately',async ({ page },testInfo) => {
  await signIn(page,'owner');
  await navigate(page,'Shopping assistant');
  await page.getByRole('button',{ name:'New review' }).click();
  await page.getByText('Screen recording',{ exact:true }).click();
  const clip = 'tests/fixtures/purchasing/screen-recording.mp4';
  const input = page.getByLabel('Upload screen recording');
  await input.setInputFiles({ name:'unreadable.mp4',mimeType:'video/mp4',buffer:Buffer.from('Unreadable clip') });
  await expect(page.getByText('This browser could not read the recording.')).toBeVisible();
  const download = page.getByRole('link',{ name:'Download original recording' });
  await expect(download).toHaveCount(0);
  const frames = page.getByRole('button',{ name:/^Frame at/ });
  let frameUploads = 0;
  await page.route(url => url.pathname.endsWith('/evidence') && url.searchParams.has('recording'),route => {
    if (++frameUploads === 2) return route.fulfill({ status:503,json:{ error:'Synthetic interruption.' } });
    return route.continue();
  });
  await input.setInputFiles(clip);
  await expect(page.getByRole('alert')).toContainText('Select the same recording to resume sampling.');
  await expect(download).toBeVisible();
  await expect(frames).toHaveCount(1);
  await page.getByLabel('Reselect the same recording').setInputFiles(clip);
  await expect(page.getByText('2 distinct frames saved.')).toBeVisible();
  await expect(frames).toHaveCount(2);
  await frames.last().click();
  await expect(frames.last()).toHaveAttribute('aria-pressed','true');
  const file = page.waitForEvent('download');
  await download.click();
  expect((await file).suggestedFilename()).toBe('screen-recording.mp4');
  await page.getByLabel('Reselect the same recording').setInputFiles(clip);
  await expect(page.getByText('2 distinct frames saved.')).toBeVisible();
  await expect(frames).toHaveCount(2);
  await page.evaluate(() => window.scrollTo(0,0));
  await page.screenshot({ path:testInfo.outputPath('recording-review.png'),fullPage:true });
  await page.getByRole('button',{ name:'Remove original recording' }).click();
  await expect(download).toHaveCount(0);
  await expect(frames).toHaveCount(2);
  await expect(page.getByRole('button',{ name:'Approve and add to purchases' })).toBeDisabled();
});

test('owner confirms one screenshot for local vision and receives a proposal for review',async ({ page }) => {
  await signIn(page,'owner');
  await navigate(page,'Shopping assistant');
  await page.getByRole('button',{ name:'New review' }).click();
  await page.getByLabel('Upload screenshots').setInputFiles([
    'tests/fixtures/purchasing/speakers.png','tests/fixtures/purchasing/push-button.png',
  ]);
  await expect(page.getByRole('img',{ name:'push-button.png' })).toBeVisible();
  await page.getByRole('button',{ name:/^1\. speakers\.png$/ }).click();
  const read = page.getByRole('button',{ name:'Read selected screenshot with local vision' });
  await read.click();
  const dialog = page.getByRole('dialog',{ name:'Read screenshot with local vision' });
  await expect(dialog).toContainText('speakers.png');
  await dialog.getByRole('button',{ name:'Cancel',exact:true }).click();
  await expect(page.getByText('Draft',{ exact:true })).toBeVisible();
  await read.click();
  await dialog.getByRole('button',{ name:'Send selected screenshot' }).click();
  await expect(page.getByText('S$1.075 per item')).toBeVisible();
  await expect(page.getByLabel('English translation')).toHaveValue('Mini speaker');
  await expect(page.getByLabel('Selected variant',{ exact:true })).toHaveValue('4Ω 2W');
  await expect(page.getByRole('button',{ name:'Open purchase' })).toHaveCount(0);
});

test('owner reconciles a spool weight and records measured use for a completed print',async ({ page },testInfo) => {
  await signIn(page,'owner');
  await navigate(page,'Inventory');
  await page.getByRole('button',{ name:'New part' }).click();
  await page.getByLabel('Part name').fill('Workshop PETG spool');
  await page.getByRole('textbox',{ name:'Unit',exact:true }).fill('g');
  await page.getByLabel('Opening quantity').fill('500');
  await page.getByText('More details',{ exact:true }).click();
  await page.getByLabel('Filament material',{ exact:true }).selectOption('PETG');
  await page.getByLabel('Manufacturer',{ exact:true }).fill('Sample filament');
  await page.getByLabel('New filament weight (g)').fill('1000');
  await page.getByLabel('Empty spool weight (g)').fill('220');
  await page.getByLabel('Spool purchase price (SGD)').fill('28.50');
  await page.getByRole('button',{ name:'Create part' }).click();
  await expect(page.getByText(/0\.0285 per gram/)).toBeVisible();
  await page.getByRole('button',{ name:'Record scale reading' }).click();
  await page.getByLabel('Spool and filament weight (g)').fill('650');
  await page.getByRole('button',{ name:'Save scale reading' }).click();
  await expect(page.getByText('Scale reading saved. 430 g remaining.')).toBeVisible();
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Print queue');
  await page.getByRole('button',{ name:'New print job' }).click();
  await page.getByLabel('Print job name').fill('Workshop PETG bracket');
  await page.getByLabel('Job status').selectOption('Completed');
  await page.getByLabel('Material',{ exact:true }).selectOption('PETG');
  await page.getByLabel('Filament spool').selectOption({ label:'Workshop PETG spool' });
  await page.getByLabel('Filament per copy (g)').fill('75');
  await page.getByRole('button',{ name:/Use spool rate of .*28\.50\/kg/ }).click();
  await expect(page.getByLabel('Filament price (SGD/kg)')).toHaveValue('28.5');
  await page.getByRole('button',{ name:'Create print job' }).click();
  await expect(page.getByText('75 g planned for this job')).toBeVisible();
  await page.getByRole('button',{ name:'Record filament use' }).click();
  await page.getByLabel('Measured filament used (g)').fill('80');
  await page.getByRole('button',{ name:'Deduct from spool' }).click();
  await expect(page.getByText('80 g deducted from this spool.')).toBeVisible();
  await expect(page.getByText('Workshop PETG spool · 350 g available')).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('recorded-filament.png'),fullPage:true });
  await page.getByRole('button',{ name:'Close',exact:true }).click();
  await navigate(page,'Inventory');
  await page.getByRole('button',{ name:'Workshop PETG spool',exact:true }).click();
  await page.getByRole('button',{ name:'History',exact:true }).click();
  await expect(page.getByText(/Print filament used · Workshop PETG bracket/)).toBeVisible();
});

test('owner catalogues a model, rotates its STL preview and links it to a print job', async ({ page },testInfo) => {
  const errors: string[] = [];
  page.on('pageerror',error => errors.push(error.message));
  await signIn(page,'owner');
  await navigate(page,'Model library');
  await expect(page).toHaveTitle(/MakerHub · Model library/);
  const name = 'Bench guide '+testInfo.project.name;
  await page.getByRole('button',{ name:'New model',exact:true }).click();
  await page.getByRole('textbox',{ name:'Model name' }).fill(name);
  await page.getByLabel('Tags',{ exact:true }).fill('PETG, enclosure');
  await page.getByLabel('Collections',{ exact:true }).fill('Bench tooling, Prototypes');
  await page.getByLabel('Source URL',{ exact:true }).fill('https://example.test/bench-guide');
  await page.getByLabel('Licence',{ exact:true }).fill('CC BY 4.0');
  await page.getByRole('button',{ name:'Create model' }).click();
  const model = page.getByRole('dialog',{ name });
  await expect(model.getByRole('heading',{ name })).toBeVisible();
  const vertices = ['0 0 0','4 0 0','0 3 0','0 0 2'];
  const faces = [[0,2,1],[0,1,3],[0,3,2],[1,2,3]];
  const triangles = faces.map(face => 'facet normal 0 0 0\nouter loop\n'+face.map(index => 'vertex '+vertices[index]).join('\n')+'\nendloop\nendfacet').join('\n');
  const geometry = Buffer.from('solid guide\n'+triangles+'\nendsolid guide\n');
  await model.getByLabel('Choose a model or thumbnail').setInputFiles({
    name:'bench-guide.stl',mimeType:'application/octet-stream',buffer:geometry,
  });
  await model.getByRole('button',{ name:'Upload',exact:true }).click();
  await expect(model.getByText(/^Version 1 ·/)).toBeVisible();
  await model.getByRole('button',{ name:'Preview bench-guide.stl' }).click();
  const preview = page.getByRole('dialog',{ name:'bench-guide.stl' });
  const canvas = preview.getByRole('img',{ name:'3D preview of bench-guide.stl' });
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate(node => {
    const context = (node as HTMLCanvasElement).getContext('2d')!;
    const corner = context.getImageData(0,0,1,1).data;
    const centre = context.getImageData(360,240,1,1).data;
    return centre.some((value,index) => value !== corner[index]);
  })).toBe(true);
  const initial = await canvas.evaluate(node => (node as HTMLCanvasElement).toDataURL());
  await preview.getByRole('button',{ name:'Rotate right' }).click();
  await expect.poll(() => canvas.evaluate(node => (node as HTMLCanvasElement).toDataURL())).not.toBe(initial);
  await page.screenshot({ path:testInfo.outputPath('model-preview.png') });
  await preview.getByRole('button',{ name:'Use as thumbnail' }).click();
  await expect(model.getByRole('img',{ name:'Thumbnail for '+name })).toBeVisible();
  await model.getByRole('button',{ name:'Close',exact:true }).click();
  await page.getByLabel('Filter by collection').selectOption('Bench tooling');
  await page.getByLabel('Filter by tag').selectOption('PETG');
  await expect(page.getByRole('button',{ name:'Open '+name })).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('model-library.png') });
  await page.getByRole('button',{ name:'Open '+name }).click();
  await model.getByRole('button',{ name:'Use in print job' }).click();
  await expect(page.getByRole('dialog').getByLabel('Library model')).toHaveValue(/^[a-f0-9-]{36}$/);
  await page.getByRole('button',{ name:'Create print job' }).click();
  const job = page.getByRole('dialog',{ name });
  await expect(job.getByText('Library model',{ exact:true })).toBeVisible();
  await expect(job.getByText(name,{ exact:true }).last()).toBeVisible();
  expect(errors).toEqual([]);
});

test('owner shares an invitation and the verified requester manages their profile', async ({ page,browser },testInfo) => {
  const email = 'requester-'+testInfo.project.name+'@example.test';
  const password = 'synthetic requester password';
  await signIn(page,'owner');
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Workspace and people' }).click();
  await page.getByLabel('Invite email').fill(email);
  await page.getByRole('button',{ name:'Create invitation' }).click();
  const link = await page.getByLabel('Invitation link').inputValue();
  expect(link).toContain('/#requester?invite=');

  const context = await browser.newContext({ ...testInfo.project.use });
  const requester = await context.newPage();
  try {
    await requester.goto(link);
    const account = requester.getByRole('region',{ name:'Requester account' });
    await expect(account.getByRole('button',{ name:'Continue with Google' })).toBeVisible();
    await expect(account.getByRole('button',{ name:'Continue with Apple' })).toHaveCount(0);
    await account.getByRole('button',{ name:'Create account',exact:true }).click();
    await account.getByLabel('Email',{ exact:true }).fill(email);
    await account.getByLabel('Password',{ exact:true }).fill(password);
    await account.getByRole('button',{ name:'Send verification code' }).click();
    await account.getByLabel('Verification code').fill('000000');
    await account.getByRole('button',{ name:'Verify email',exact:true }).click();
    await expect(account.getByRole('alert')).toContainText('Check your verification code');
    await requester.screenshot({ path:testInfo.outputPath('requester-verification.png') });
    await account.getByLabel('Verification code').fill('123456');
    await account.getByRole('button',{ name:'Verify email',exact:true }).click();
    await expect(requester.getByRole('heading',{ name:'My print requests' })).toBeVisible();
    await expect(requester.getByRole('navigation',{ name:'Workshop' })).toHaveCount(0);
    await requester.getByRole('button',{ name:'Requester profile' }).click();
    const profile = requester.getByRole('dialog',{ name:'Requester profile' });
    await expect(profile.getByText(email,{ exact:true })).toBeVisible();
    await profile.getByLabel('Display name').fill('Bench requester');
    await profile.getByRole('button',{ name:'Save profile' }).click();
    await expect(profile.getByText('Profile saved.')).toBeVisible();
    await requester.screenshot({ path:testInfo.outputPath('requester-profile.png') });
    await profile.getByRole('button',{ name:'Close',exact:true }).click();
    await requester.getByRole('button',{ name:'New request' }).click();
    await expect(requester.getByLabel('Model URL')).toBeVisible();
  } finally { await context.close(); }
});

test('requester completes a simulated Google redirect with the initiating browser', async ({ page,browser },testInfo) => {
  await signIn(page,'owner');
  await navigate(page,'Settings');
  await page.getByRole('button',{ name:'Workspace and people' }).click();
  await page.getByLabel('Invite email').fill('google-fixture@example.test');
  await page.getByRole('button',{ name:'Create invitation' }).click();
  const link = await page.getByLabel('Invitation link').inputValue();
  const guest = await browser.newContext({ ...testInfo.project.use });
  try {
    const requester = await guest.newPage();
    await requester.goto(link);
    const googleButton = requester.getByRole('button',{ name:'Continue with Google' });
    await expect.poll(() => loadedWidth(googleButton.locator('img'))).toBe(80);
    await googleButton.click();
    await expect(requester.getByRole('heading',{ name:'Complete requester sign-in' })).toBeVisible();
    await requester.getByRole('button',{ name:'Finish signing in' }).click();
    await expect(requester.getByRole('heading',{ name:'My print requests' })).toBeVisible();
    await expect(requester.getByRole('navigation',{ name:'Workshop' })).toHaveCount(0);
    await expect(page.getByRole('heading',{ name:'Workspace access' })).toBeVisible();
  } finally { await guest.close(); }
});

test('owner imports a synthetic XLSX worksheet through the existing preview and undo', async ({ page },testInfo) => {
  await signIn(page,'owner');
  await navigate(page,'Print queue');
  await page.getByText('Import or export').click();
  await page.getByRole('button',{ name:'Import CSV or Excel' }).click();
  const dialog = page.getByRole('dialog',{ name:'Import print queue' });
  await dialog.getByLabel('Choose XLSX').setInputFiles('tests/fixtures/workbooks/synthetic-print-planner.xlsx');
  await expect(dialog.getByLabel('Worksheet')).toHaveValue('Print jobs');
  await expect(dialog.getByLabel('Header row')).toHaveValue('5');
  await dialog.getByRole('button',{ name:'Use worksheet' }).click();
  await dialog.getByRole('button',{ name:'Preview rows' }).click();
  await expect(dialog.getByText('1 flagged',{ exact:false })).toBeVisible();
  await expect(dialog.getByText('Duplicate record.',{ exact:true })).toBeVisible();
  await page.screenshot({ path:testInfo.outputPath('workbook-preview.png') });
  await dialog.getByRole('button',{ name:'Import selected' }).click();
  await expect(dialog.getByText('1 records imported.',{ exact:true })).toBeVisible();
  await dialog.getByRole('button',{ name:'Undo import' }).click();
  await expect(dialog.getByText('1 records removed.',{ exact:true })).toBeVisible();
  await dialog.getByRole('button',{ name:'Close',exact:true }).click();
  await expect(page.getByRole('button',{ name:'Blue bracket',exact:true })).toHaveCount(0);
});

// Uses the owner's existing session: the suite is close to the sign-in limit.
