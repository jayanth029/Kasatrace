/* Checks the server's AI calls against a stand-in Claude API (no real key or network needed).
   Run: node --disable-warning=ExperimentalWarning tests/ai-mock.test.js */
'use strict';
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const TMP = path.join(__dirname, 'tmp-ai');
fs.rmSync(TMP, {recursive: true, force: true});
const MOCK_PORT = 19500 + Math.floor(Math.random() * 400);
const seen = [];
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    const j = JSON.parse(b); seen.push({headers: req.headers, body: j, url: req.url});
    const text = j.system ? 'Namaskara! The auto comes at 7:30 AM.\n[[open:kasa]]'
      : JSON.stringify({waste_seen: true, items: ['3 kitchen bags'], seen_type: 'wet', est_kg: 9, min_kg: 7, max_kg: 12, vehicle: 'auto', note: 'Three full bags',
          waste_types: ['food'], suggested_category: 'dumping', severity: 'high', summary: 'Bags on the road', likely_source: 'nearby houses',
          pattern: 'Night dumping', cause: 'No night pickup', fix: 'Add a 10 PM pickup', confidence: 'high'});
    res.writeHead(200, {'content-type': 'application/json'});
    res.end(JSON.stringify({content: [{type: 'text', text: 'Here you go: ' + text}]}));
  });
});

process.env.KT_DB_FILE = path.join(TMP, 'ai.db');
process.env.KT_UPLOADS = path.join(TMP, 'up');
process.env.PORT = String(19000 + Math.floor(Math.random() * 400));
process.env.HOST = '127.0.0.1';
process.env.ANTHROPIC_API_KEY = 'test-key';
process.env.KT_AI_BASE_URL = 'http://127.0.0.1:' + MOCK_PORT;
process.env.KT_AI_PER_HOUR = '5';
const server = require('../server/index.js');
const BASE = 'http://127.0.0.1:' + process.env.PORT;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

(async () => {
  await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));
  const srv = await server.start();
  await new Promise(r => setTimeout(r, 300));
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(BASE + url, {method, headers: Object.assign({'content-type': 'application/json'}, cookie ? {cookie} : {}), body: body ? JSON.stringify(body) : undefined});
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : []; if (sc.length) cookie = sc[0].split(';')[0];
    return {status: r.status, data: await r.json()};
  };
  try {
    assert.equal((await call('GET', '/api/health')).data.ai, true);
    await call('POST', '/api/auth/otp', {phone: '9876543210'});
    await call('POST', '/api/auth/verify', {phone: '9876543210', otp: '1234'});

    const w = await call('POST', '/api/ai/weigh', {image: PNG, type: 'wet', lang: 'kn'});
    assert.equal(w.status, 200); assert.equal(w.data.est_kg, 9);
    const req = seen[seen.length - 1];
    assert.equal(req.url, '/v1/messages'); assert.equal(req.headers['x-api-key'], 'test-key'); assert.equal(req.headers['anthropic-version'], '2023-06-01');
    assert.equal(req.body.model, 'claude-sonnet-5-5');
    assert.equal(req.body.messages[0].content[0].type, 'image'); assert.equal(req.body.messages[0].content[0].source.media_type, 'image/png');
    assert.match(req.body.messages[0].content[1].text, /Kannada/); assert.match(req.body.messages[0].content[1].text, /wet waste/);
    console.log('  ok  weight estimate: image + prompt sent in the right shape, reply parsed');

    const p = await call('POST', '/api/ai/photo', {image: PNG, lang: 'hi'});
    assert.equal(p.data.summary, 'Bags on the road'); assert.match(seen[seen.length - 1].body.messages[0].content[1].text, /Hindi/);
    console.log('  ok  photo check');

    const s = await call('POST', '/api/ai/spot', {id: 'y1', lang: 'en'});
    assert.equal(s.data.cause, 'No night pickup'); assert.match(seen[seen.length - 1].body.messages[0].content[0].text, /Eateries near the metro/);
    console.log('  ok  cause analysis uses the spot\'s reports and local facts from the database');

    const c = await call('POST', '/api/ai/chat', {lang: 'en', appData: {today: 'Sunday'}, messages: [{role: 'assistant', content: 'Hello'}, {role: 'user', content: 'When does the auto come?'}, {role: 'user', content: 'Today?'}]});
    assert.match(c.data.text, /7:30/);
    const cb = seen[seen.length - 1].body;
    assert.match(cb.system, /KasaMitra/); assert.equal(cb.messages.length, 1); assert.equal(cb.messages[0].role, 'user'); assert.match(cb.messages[0].content, /Today\?/);
    console.log('  ok  chat: system prompt + cleaned history (starts and ends with the user)');

    const lim = await call('POST', '/api/ai/callback', {text: 'auto did not come', street: '3rd Cross', lang: 'en'});
    assert.equal(lim.status, 200);
    const over = await call('POST', '/api/ai/callback', {text: 'again', lang: 'en'});
    assert.equal(over.status, 429); assert.equal(over.data.error.code, 'busy');
    console.log('  ok  per-person AI limit (5 an hour in this test) is enforced');
    console.log('\nAI checks passed.');
    srv.close(); mock.close(); process.exit(0);
  } catch (e) { console.error('FAILED', e); srv.close(); mock.close(); process.exit(1); }
})();
