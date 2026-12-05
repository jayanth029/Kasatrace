/* KasaTrace AI on the self-hosted server: calls the Claude API with your own API key.
   Without ANTHROPIC_API_KEY the server reports AI as unavailable and the app uses its offline answers. */
'use strict';
const PR = require('../shared/prompts.js');
const {KTError} = require('../shared/service.js');

function createAI(cfg){
  const key = cfg.apiKey || '';
  const model = cfg.model || 'claude-sonnet-5-5';
  const base = (cfg.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  const enabled = !!key;

  async function call(system, messages, maxTokens){
    if (!enabled) throw new KTError('na', 'AI is not set up on this server.', 503);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs || 45000);
    let r;
    try {
      r = await fetch(base + '/v1/messages', {
        method: 'POST', signal: ctl.signal,
        headers: {'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
        body: JSON.stringify(Object.assign({model, max_tokens: maxTokens || 700, messages}, system ? {system} : {}))
      });
    } catch (e) { throw new KTError('err', 'Could not reach the AI service.', 502); }
    finally { clearTimeout(timer); }
    if (r.status === 429 || r.status === 529) throw new KTError('busy', 'The AI is busy. Try again in a minute.', 503);
    if (!r.ok) throw new KTError('err', 'The AI request failed (' + r.status + ').', 502);
    const j = await r.json();
    return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  }
  function image(dataUrl){
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new KTError('image', 'Send the photo as a JPEG, PNG or WebP image.');
    if (m[2].length > 6 * 1024 * 1024) throw new KTError('image', 'The photo is too large.');
    return {type: 'image', source: {type: 'base64', media_type: m[1], data: m[2]}};
  }
  const lang = l => ['en', 'hi', 'kn'].includes(l) ? l : 'en';
  async function askJSON(content, maxTokens){
    const text = await call(null, [{role: 'user', content}], maxTokens);
    try { return PR.parseJSON(text); } catch (e) { throw new KTError('err', 'The AI reply could not be read.', 502); }
  }

  return {
    enabled, model,
    photo: (b) => askJSON([image(b.image), {type: 'text', text: PR.photo(lang(b.lang))}]),
    weigh: (b) => askJSON([image(b.image), {type: 'text', text: PR.weigh(String(b.type || ''), lang(b.lang))}]),
    spot: (ctx, b) => askJSON([{type: 'text', text: PR.spot(ctx.spot, ctx.rep, lang(b.lang))}]),
    callback: (b) => askJSON([{type: 'text', text: PR.callback(String(b.text || '').slice(0, 1500), String(b.street || '').slice(0, 60), lang(b.lang))}]),
    async chat(b){
      const hist = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .map(m => ({role: m.role, content: m.content.slice(0, 2000)}))
        .reduce((a, m) => { const l = a[a.length - 1]; if (l && l.role === m.role) l.content += '\n' + m.content; else a.push(m); return a; }, []);
      while (hist.length && hist[0].role !== 'user') hist.shift();
      while (hist.length && hist[hist.length - 1].role !== 'user') hist.pop();
      if (!hist.length) throw new KTError('empty', 'Say something first.');
      const appData = b.appData && typeof b.appData === 'object' ? b.appData : {};
      if (JSON.stringify(appData).length > 20000) throw new KTError('big', 'Too much app data.');
      return {text: await call(PR.chatSystem(lang(b.lang), appData), hist, 600)};
    }
  };
}

module.exports = {createAI};
