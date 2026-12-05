/* Browser test: a citizen on a phone and a ward officer on the staff panel, against a fresh server.
   Needs Playwright (npm i -D playwright && npx playwright install chromium).
   Run: node --disable-warning=ExperimentalWarning tests/browser.test.js */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }

const TMP = path.join(__dirname, 'tmp-browser');
fs.rmSync(TMP, {recursive: true, force: true}); fs.mkdirSync(TMP, {recursive: true});
process.env.KT_DB_FILE = path.join(TMP, 'b.db');
process.env.KT_UPLOADS = path.join(TMP, 'up');
process.env.PORT = String(18500 + Math.floor(Math.random() * 400));
process.env.HOST = '127.0.0.1';
process.env.ANTHROPIC_API_KEY = '';
const server = require('../server/index.js');
const BASE = 'http://127.0.0.1:' + process.env.PORT;
const SHOTS = path.join(TMP, 'shots');
fs.mkdirSync(SHOTS, {recursive: true});
const wait = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => console.log('  ok  ' + (++n) + '. ' + m);

(async () => {
  const srv = await server.start();
  await wait(300);
  const browser = await pw.chromium.launch();
  const errors = [];
  const phoneCtx = await browser.newContext({viewport: {width: 1280, height: 860}});
  const staffCtx = await browser.newContext({viewport: {width: 1280, height: 900}});
  const A = await phoneCtx.newPage(), S = await staffCtx.newPage();
  for (const [nm, p] of [['citizen', A], ['staff', S]]){
    p.on('pageerror', e => errors.push(nm + ' pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text()) && !/ERR_(NAME|CONNECTION|TUNNEL|INTERNET)/.test(m.text()) && !/status of 40[01]/.test(m.text())) errors.push(nm + ' console: ' + m.text()); });
  }
  const shot = async (p, name) => p.screenshot({path: path.join(SHOTS, name + '.png')});
  const click = async (p, sel) => { await p.locator(sel).first().click(); await wait(250); };
  try {
    console.log('Browser test on ' + BASE);
    await A.goto(BASE + '/');
    await A.waitForSelector('.lang');
    await A.waitForFunction(() => document.getElementById('side-data').textContent.includes('server'));
    ok('app opens; the side note says data is on the KasaTrace server');

    await click(A, '[data-act="lang"][data-v="en"]');
    await A.fill('#ph', '9845012345');
    await click(A, '[data-act="login-send"]');
    await A.waitForSelector('#otp');
    await A.fill('#otp', '0000'); await click(A, '[data-act="login-verify"]');
    await A.waitForSelector('.err');
    await click(A, '[data-act="login-demo-code"]'); await click(A, '[data-act="login-verify"]');
    await A.waitForSelector('[data-act="login-save"]');
    await A.fill('#pn', 'Shantha');
    await click(A, '[data-act="login-save"]');
    await A.waitForSelector('.hello');
    await A.waitForFunction(() => document.querySelectorAll('.crow').length >= 2);
    await shot(A, '01-home');
    ok('login with OTP (wrong code refused, 1234 accepted); home shows the 2 sample complaints from the database');

    // file a report at a map spot
    await click(A, '[data-act="tab"][data-v="map"]');
    await A.waitForSelector('.pin');
    await click(A, '.place[data-id="y1"]');
    await A.waitForSelector('[data-act="spot-report"]');
    await click(A, '[data-act="spot-report"]');
    await A.waitForSelector('[data-act="rf-submit"]');
    await A.fill('#rf-details', 'Six bags of mixed waste left at night');
    await A.locator('[data-change="rf-confirm"]').check();
    await click(A, '[data-act="rf-submit"]');
    await A.waitForSelector('.done-card');
    const cid = await A.locator('[data-act="open-c"]').first().getAttribute('data-id');
    ok('report filed from the map spot "Corner near RR Nagar Metro": ' + cid);

    // staff panel
    await S.goto(BASE + '/#staff');
    await S.waitForSelector('[data-login="pin"]');
    await S.fill('[data-login="pin"]', '1111'); await S.click('button[type="submit"]');
    await S.waitForSelector('.sx-err');
    await S.fill('[data-login="pin"]', '4321'); await S.click('button[type="submit"]');
    await S.waitForSelector('.sx-kpis');
    await shot(S, '02-staff-overview');
    ok('staff panel: wrong PIN refused, admin/4321 opens the overview');

    await click(S, '[data-sx="tab"][data-v="complaints"]');
    const card = S.locator('.sx-card', {hasText: cid});
    await card.waitFor();
    await card.locator('[data-in^="note:"]').fill('Sent to Prakash M.');
    await card.locator('[data-sx="step"]').click();
    await S.waitForFunction(id => [...document.querySelectorAll('.sx-card')].some(c => c.textContent.includes(id) && c.textContent.includes('Start work')), cid);
    ok('staff assigns the complaint to the ward officer');

    // the citizen sees it live
    await A.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => /Assigned/.test(t.textContent)), null, {timeout: 8000});
    const toast = await A.locator('.toast', {hasText: 'Assigned'}).last().innerText();
    await click(A, '[data-act="open-c"]');
    await A.waitForFunction(() => /Assigned to ward officer/.test(document.querySelector('.tl').textContent));
    await shot(A, '03-citizen-sees-update');
    ok('citizen gets "' + toast.replace(/\s+/g, ' ') + '" live, and the tracker shows it');

    await card.locator('[data-sx="step"]').click();
    await S.waitForFunction(id => [...document.querySelectorAll('.sx-card')].some(c => c.textContent.includes(id) && c.textContent.includes('Mark resolved')), cid);
    await S.locator('.sx-card', {hasText: cid}).locator('[data-sx="step"]').click();
    await click(S, '[data-sx="cf"][data-v="done"]');
    await S.waitForFunction(id => [...document.querySelectorAll('.sx-card')].some(c => c.textContent.includes(id) && c.textContent.includes('7-day clean check')), cid);
    await A.waitForFunction(() => /7-day clean check/.test(document.querySelector('.tl').textContent), null, {timeout: 8000});
    ok('staff resolves it; the citizen\'s tracker moves to the 7-day clean check');

    // book a pickup without a photo (size picker), then the driver comes
    await click(A, '[data-act="tab"][data-v="home"]');
    await click(A, '[data-act="open"][data-v="book"]');
    await click(A, '[data-act="bk-type"][data-v="wet"]');
    await click(A, '[data-act="bk-manual"]');
    await click(A, '[data-act="bk-size"][data-v="s"]');
    const price = await A.locator('.price-top b').innerText();
    await click(A, '[data-act="bk-confirm"]');
    await A.waitForFunction(() => /on the way/i.test(document.querySelector('.screen').textContent), null, {timeout: 9000});
    await shot(A, '04-pickup-on-way');
    ok('pickup booked (small wet bag, ' + price + '); a driver is assigned automatically');

    await click(S, '[data-sx="tab"][data-v="pickups"]');
    await S.locator('[data-sx="pickup"][data-v="arrive"]').first().click();
    await A.waitForSelector('.otpbox', {timeout: 8000});
    const otp = await A.locator('.otpbox b').innerText();
    await click(A, '[data-act="bk-handover"]');
    await A.waitForFunction(() => /Picked up/i.test(document.querySelector('.screen').textContent));
    ok('staff marks it arrived; citizen sees handover code ' + otp + ' and hands over');

    await S.waitForTimeout(800);
    await click(S, '[data-sx="pf"][data-v="all"]');
    const wcard = S.locator('.sx-card', {has: S.locator('[data-sx="weigh"]')}).first();
    await wcard.locator('[data-in^="kg:"]').fill('7.2');
    await wcard.locator('[data-sx="weigh"]').click();
    await A.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => /Weight confirmed/.test(t.textContent)), null, {timeout: 8000});
    ok('driver weighs 7.2 kg; the citizen is told the final price (free from 7 kg)');

    // the auto didn't come: three homes on 3rd Cross
    await click(A, '[data-act="bk-new"]');
    await click(A, '[data-act="tab"][data-v="home"]');
    await click(A, '[data-act="missed"]');
    await click(A, '[data-act="missed-add"]');
    await click(A, '[data-act="missed-add"]');
    await A.waitForSelector('.card.amberc');
    await shot(A, '05-missed-alerted');
    await click(S, '[data-sx="tab"][data-v="route"]');
    await S.waitForFunction(() => /3rd Cross/.test(document.querySelector('.sx-main').textContent));
    ok('3 reports from 3rd Cross alert the contractor; staff see the alert');

    // map shows the citizen report pin, without a name
    await click(A, '[data-act="tab"][data-v="map"]');
    await A.waitForSelector('.pin.rep');
    await A.locator('.pin.rep').first().dispatchEvent('click');
    await A.waitForSelector('.sheet');
    const sheet = await A.locator('.sheet').innerText();
    if (/Shantha|98450/.test(sheet)) throw new Error('name or phone leaked on the public map');
    await shot(A, '06-map-report');
    ok('citizen report shows on the map with its status, and no name or phone');

    // staff starts the route; the citizen's Daily Kasa goes live
    await A.keyboard.press('Escape');
    await click(S, '[data-sx="route"]');
    await click(A, '[data-act="tab"][data-v="kasa"]');
    await A.waitForFunction(() => document.querySelector('.kstat.live'), null, {timeout: 8000});
    await shot(A, '07-route-live');
    ok('staff starts today\'s route; the citizen sees the auto moving live');

    // sell recyclables and call-back
    await click(A, '[data-act="tab"][data-v="home"]');
    await click(A, '[data-act="open"][data-v="sell"]');
    await click(A, '[data-act="sell-q"][data-k="news"][data-v="1"]');
    await click(A, '[data-act="sell-q"][data-k="news"][data-v="1"]');
    await click(A, '[data-act="sell-confirm"]');
    await A.waitForSelector('.done-card');
    await click(S, '[data-sx="tab"][data-v="sales"]');
    await S.locator('[data-sx="sale"][data-v="collect"]').first().click(); await wait(700);
    await S.locator('[data-sx="sale"][data-v="pay"]').first().click();
    await A.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => /Payment sent/.test(t.textContent)), null, {timeout: 8000});
    ok('recyclables booked, collected and paid; the citizen is told');

    await click(A, '[data-act="sell-new"]');
    await click(A, '[data-act="tab"][data-v="report"]');
    await click(A, '[data-act="rep-tab"][data-v="track"]');
    await click(A, '[data-act="open"][data-v="callback"]');
    await A.fill('#cb-text', 'The sweeper has not come to our lane for a week.');
    await click(A, '[data-act="cb-send"]');
    await A.waitForSelector('.done-card');
    await click(S, '[data-sx="tab"][data-v="callbacks"]');
    await S.waitForFunction(() => /sweeper has not come/.test(document.querySelector('.sx-main').textContent));
    await shot(S, '08-staff-callbacks');
    ok('call-back request reaches the staff panel');

    // offline AI fallback in the chat
    await click(A, '[data-act="tab"][data-v="help"]');
    await A.fill('#chat-in', 'How much does a pickup cost?');
    await A.keyboard.press('Enter');
    await A.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 2 && !document.querySelector('#m-live'), null, {timeout: 8000});
    ok('KasaMitra answers with its offline reply when the server has no AI key');

    // Hindi and dark mode still work
    await click(A, '[data-act="tab"][data-v="home"]');
    await click(A, '[data-act="open"][data-v="settings"]');
    await click(A, '[data-act="lang"][data-v="kn"]');
    await click(A, '[data-act="mode"][data-v="dark"]');
    await click(A, '[data-act="back"]');
    await shot(A, '09-kannada-dark');
    ok('Kannada and dark mode work with live data');

    // reload: data comes back from the server, not the phone
    await A.evaluate(() => localStorage.clear());
    await A.reload();
    await A.waitForSelector('.lang');
    await click(A, '[data-act="lang"][data-v="en"]');
    await A.fill('#ph', '9845012345'); await click(A, '[data-act="login-send"]');
    await A.waitForSelector('#otp'); await click(A, '[data-act="login-demo-code"]'); await click(A, '[data-act="login-verify"]');
    await A.waitForSelector('[data-act="login-save"]');
    const nm = await A.inputValue('#pn');
    await click(A, '[data-act="login-save"]');
    await A.waitForFunction(id => [...document.querySelectorAll('.crow')].some(r => r.dataset.id === id), cid);
    ok('after clearing the phone and logging in again, profile "' + nm + '" and complaint ' + cid + ' come back from the database');

    if (errors.length) throw new Error('Errors in the page:\n' + errors.join('\n'));
    console.log('\nAll ' + n + ' browser checks passed. Screenshots: ' + path.relative(process.cwd(), SHOTS));
    await browser.close(); srv.close(); process.exit(0);
  } catch (e) {
    console.error('\nFAILED after ' + n + ' checks:', e.message);
    if (errors.length) console.error(errors.join('\n'));
    try { await shot(A, 'zz-fail-citizen'); await shot(S, 'zz-fail-staff'); } catch (x) {}
    await browser.close(); srv.close(); process.exit(1);
  }
})();
