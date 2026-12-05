/* Browser-only mode (GitHub Pages, or index.html from any static host): no server API.
   Citizen app in one tab, staff panel in another tab of the same browser.
   Run: node tests/local.test.js */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'tmp-local'); fs.rmSync(SHOTS, {recursive: true, force: true}); fs.mkdirSync(SHOTS, {recursive: true});
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const srv = http.createServer((req, res) => {   // a plain static host, like GitHub Pages
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, {'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream'}); res.end(fs.readFileSync(f));
});
const wait = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => console.log('  ok  ' + (++n) + '. ' + m);

srv.listen(0, '127.0.0.1', async () => {
  const BASE = 'http://127.0.0.1:' + srv.address().port;
  const browser = await pw.chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 1280, height: 860}});
  const A = await ctx.newPage(), S = await ctx.newPage();
  const errors = [];
  for (const [nm, p] of [['citizen', A], ['staff', S]]){
    p.on('pageerror', e => errors.push(nm + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/fonts\.|ERR_|status of 404/.test(m.text())) errors.push(nm + ' console: ' + m.text()); });
  }
  const click = async (p, sel) => { await p.locator(sel).first().click(); await wait(250); };
  try {
    console.log('Browser-only test on ' + BASE);
    await A.goto(BASE + '/');
    await A.waitForFunction(() => /browser/.test(document.getElementById('side-data').textContent));
    await click(A, '[data-act="lang"][data-v="hi"]');
    await A.fill('#ph', '9000012345'); await click(A, '[data-act="login-send"]');
    await A.waitForSelector('#otp'); await click(A, '[data-act="login-demo-code"]'); await click(A, '[data-act="login-verify"]');
    await A.waitForSelector('[data-act="login-save"]'); await click(A, '[data-act="login-save"]');
    await A.waitForFunction(() => document.querySelectorAll('.crow').length >= 2);
    ok('no server found, so data stays in this browser; Hindi login works and sample history appears');

    await click(A, '[data-act="tab"][data-v="report"]');
    await click(A, '[data-act="rf-cat"][data-v="missed"]');
    await A.locator('[data-change="rf-confirm"]').check();
    await click(A, '[data-act="rf-submit"]');
    await A.waitForSelector('.done-card');
    const cid = await A.locator('[data-act="open-c"]').first().getAttribute('data-id');
    ok('report filed: ' + cid);

    await S.goto(BASE + '/#staff');
    await S.waitForSelector('[data-login="pin"]');
    await S.fill('[data-login="pin"]', '4321'); await S.click('button[type="submit"]');
    await S.waitForSelector('.sx-kpis');
    await click(S, '[data-sx="tab"][data-v="complaints"]');
    await S.locator('.sx-card', {hasText: cid}).locator('[data-sx="step"]').click();
    await A.bringToFront();
    await A.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => /ठेकेदार|Contractor/.test(t.textContent)), null, {timeout: 8000});
    ok('staff tab updates the complaint; the citizen tab hears about it at once (Hindi notification)');

    await click(A, '[data-act="tab"][data-v="home"]');
    await click(A, '[data-act="open"][data-v="book"]');
    await click(A, '[data-act="bk-type"][data-v="dry"]');
    await click(A, '[data-act="bk-manual"]');
    await click(A, '[data-act="bk-size"][data-v="m"]');
    await click(A, '[data-act="bk-confirm"]');
    await A.waitForSelector('#bk-eta', {timeout: 9000});
    ok('pickup booked (medium dry, free); the page dispatches a driver on its own');

    await click(S, '[data-sx="tab"][data-v="pickups"]');
    await S.locator('[data-sx="pickup"][data-v="arrive"]').first().click();
    await A.waitForSelector('.otpbox', {timeout: 8000});
    await click(A, '[data-act="bk-handover"]');
    ok('staff marks it arrived; handover works across tabs');

    await click(A, '[data-act="tab"][data-v="map"]');
    await A.waitForSelector('.pin.rep');
    await A.locator('.pin.rep').first().dispatchEvent('click');
    await A.waitForSelector('.sheet .privacy');
    await wait(4800);
    await A.screenshot({path: path.join(SHOTS, 'map-report-sheet.png')});
    ok('the report shows on the map, with its status and a privacy note');

    await click(S, '[data-sx="tab"][data-v="spots"]');
    await S.locator('[data-sx="spot"][data-id="r2"][data-v="y"]').click();
    await wait(900);
    await A.keyboard.press('Escape');
    await A.waitForFunction(() => document.querySelector('.pin[data-id="r2"] .pc').getAttribute('fill').includes('amber'), null, {timeout: 8000});
    await S.screenshot({path: path.join(SHOTS, 'staff-spots.png'), fullPage: false});
    ok('staff turn a red spot yellow; the citizen map changes colour');

    if (errors.length) throw new Error(errors.join('\n'));
    console.log('\nAll ' + n + ' browser-only checks passed.');
    await browser.close(); srv.close(); process.exit(0);
  } catch (e) {
    console.error('\nFAILED after ' + n + ' checks:', e.message);
    try { await A.screenshot({path: path.join(SHOTS, 'fail-a.png')}); await S.screenshot({path: path.join(SHOTS, 'fail-s.png')}); } catch (x) {}
    await browser.close(); srv.close(); process.exit(1);
  }
});
