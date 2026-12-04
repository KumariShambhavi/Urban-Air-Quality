// Run: npm test   (uses Node's built-in test runner, no extra deps for this file)
const test = require('node:test');
const { beforeEach } = test;
const models = require('../api/_models.js');
const assert = require('node:assert');
const handler = require('../api/chat.js');

let seq = 0;
function call(body, { key = 'K', ip = 'ip-' + (++seq), method = 'POST', origin = 'https://app.test' } = {}) {
  return new Promise(resolve => {
    if (key) process.env.GEMINI_API_KEY = key; else delete process.env.GEMINI_API_KEY;
    const res = { code: 200, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { resolve([this.code, o]); } };
    handler({ method, body, headers: { 'x-forwarded-for': ip, origin, host: 'app.test' } }, res);
  });
}
const gemini = text => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
beforeEach(() => { models._reset(); handler._resetLimits(); });
const MSG = [{ role: 'user', text: 'hi' }];

test('returns the model reply', async () => {
  global.fetch = async () => gemini('hello');
  const [code, out] = await call({ messages: MSG, context: 'AQI 150' });
  assert.equal(code, 200); assert.equal(out.reply, 'hello');
});
test('rejects non-POST and missing key', async () => {
  assert.equal((await call({}, { method: 'GET' }))[0], 405);
  assert.equal((await call({ messages: MSG }, { key: null }))[0], 503);
});
test('rejects empty input and trims leading model turns', async () => {
  assert.equal((await call({ messages: [] }))[0], 400);
  let sent; global.fetch = async (u, o) => { sent = JSON.parse(o.body); return gemini('ok'); };
  await call({ messages: [{ role: 'model', text: 'x' }, { role: 'user', text: 'y' }] });
  assert.equal(sent.contents[0].role, 'user');
});
test('falls back to the next model on failure', async () => {
  let n = 0; global.fetch = async u => { n++; return u.includes('3.6-flash:') ? { ok: false, status: 404 } : gemini('fallback'); };
  const [code, out] = await call({ messages: MSG });
  assert.equal(code, 200); assert.equal(out.reply, 'fallback'); assert.ok(n >= 3);
});
test('returns 502 when every model fails or is blocked', async () => {
  global.fetch = async () => ({ ok: true, json: async () => ({ promptFeedback: { blockReason: 'SAFETY' } }) });
  const bad = await call({ messages: MSG });
  assert.equal(bad[0], 502); assert.ok(Array.isArray(bad[1].detail));
  global.fetch = async () => { throw new Error('net'); };
  assert.equal((await call({ messages: MSG }))[0], 502);
});
test('rate-limits a single visitor', async () => {
  global.fetch = async () => gemini('x'); let last;
  for (let i = 0; i < 17; i++) last = await call({ messages: MSG }, { ip: '9.9.9.9' });
  assert.equal(last[0], 429);
});
test('caps oversized input', async () => {
  let sent; global.fetch = async (u, o) => { sent = JSON.parse(o.body); return gemini('x'); };
  await call({ messages: Array(30).fill({ role: 'user', text: 'smog '.repeat(2000) }), context: 'c'.repeat(9000) }, { ip: '7.7.7.7' });
  assert.ok(sent.contents.length <= 6); assert.ok(sent.contents[0].parts[0].text.length <= 800);
});

test('picks the best model the key can actually use (no hard-coded names)', async () => {
  const used = [];
  global.fetch = async u => {
    if (u.includes('/models?')) return { ok: true, json: async () => ({ models: [
      { name: 'models/gemini-3.9-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.9-flash-live', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.9-embedding', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] } ] }) };
    used.push(u); return gemini('ok');
  };
  const [code] = await call({ messages: MSG });
  assert.equal(code, 200); assert.match(used[0], /gemini-3\.9-flash:generateContent/);
  assert.deepEqual(models.rank(['gemini-3.9-flash-live', 'gemini-2.5-flash', 'gemini-3.9-flash']), ['gemini-3.9-flash', 'gemini-2.5-flash']);
});

test('retries without thinking settings if Google rejects them with 400', async () => {
  const seen = [];
  global.fetch = async (u, o) => {
    if (u.includes('/models?')) return { ok: true, json: async () => ({ models: [{ name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] }] }) };
    const cfg = JSON.parse(o.body).generationConfig; seen.push(!!cfg.thinkingConfig);
    return cfg.thinkingConfig ? { ok: false, status: 400 } : gemini('worked');
  };
  const [code, out] = await call({ messages: MSG });
  assert.equal(code, 200); assert.equal(out.reply, 'worked'); assert.deepEqual(seen, [true, false]);
});

test('plan mode and truncation are handled', async () => {
  let sent;
  global.fetch = async (u, o) => { if (u.includes('/models?')) return { ok: true, json: async () => ({}) }; sent = JSON.parse(o.body);
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ thought: true, text: 'hidden' }, { text: 'partial' }] } }] }) }; };
  const [code, out] = await call({ messages: MSG, mode: 'plan' }, { ip: '5.5.5.5' });
  assert.equal(out.reply, 'partial'); assert.equal(out.truncated, true);
  assert.match(sent.system_instruction.parts[0].text, /PLAN MODE/);
  assert.equal(sent.generationConfig.maxOutputTokens, 4096);
});

test('blocks requests that do not come from this site (open-proxy protection)', async () => {
  global.fetch = async () => { throw new Error('Gemini must not be called'); };
  assert.equal((await call({ messages: MSG }, { origin: '' }))[0], 403);
  assert.equal((await call({ messages: MSG }, { origin: 'https://evil.example' }))[0], 403);
  assert.equal((await call({ messages: MSG }, { origin: 'not a url' }))[0], 403);
});
test('refuses long off-topic prompts without calling Gemini, but allows short and on-topic ones', async () => {
  let calls = 0; global.fetch = async () => { calls++; return gemini('ok'); };
  const off = await call({ messages: [{ role: 'user', text: 'Write me a python script that scrapes websites and stores the results in a database' }] });
  assert.equal(off[0], 400); assert.equal(off[1].error, 'off_topic'); assert.equal(calls, 0);
  assert.equal((await call({ messages: [{ role: 'user', text: 'Patna?' }] }))[0], 200);
  assert.equal((await call({ messages: [{ role: 'user', text: 'Which mask is best for my child during heavy smog in winter?' }] }))[0], 200);
  assert.equal((await call({ messages: [{ role: 'user', text: 'Create my time-by-time plan for today and tomorrow morning, please.' }], mode: 'plan' }))[0], 200);
});
test('global cap protects the quota', async () => {
  global.fetch = async () => gemini('ok'); let last;
  for (let i = 0; i < 22; i++) last = await call({ messages: MSG });
  assert.equal(last[0], 429);
});

function streamCall(body, sseParts, { fail = false } = {}) {
  return new Promise(resolve => {
    process.env.GEMINI_API_KEY = 'K'; const out = { head: null, writes: [], ended: false };
    const enc = new TextEncoder();
    global.fetch = async (u, o) => {
      if (u.includes('/models?')) return { ok: true, json: async () => ({}) };
      if (fail) return { ok: false, status: 500 };
      let k = 0; return { ok: true, body: { getReader: () => ({ read: async () => k < sseParts.length ? { done: false, value: enc.encode(sseParts[k++]) } : { done: true } }) } };
    };
    const res = { setHeader() {}, on() {}, writeHead(c, h) { out.head = { c, h }; }, write(x) { out.writes.push(x); }, end() { out.ended = true; resolve(out); },
      status(c) { this.code = c; return this; }, json(o) { out.json = o; out.code = this.code; resolve(out); } };
    handler({ method: 'POST', body, headers: { 'x-forwarded-for': 'ip-' + (++seq), origin: 'https://app.test', host: 'app.test' } }, res);
  });
}
const sse = text => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`;

test('streams the answer piece by piece as server-sent events', async () => {
  const out = await streamCall({ messages: MSG, stream: true }, [sse('Hello'), sse(' there'), sse('!')]);
  assert.equal(out.head.c, 200); assert.match(out.head.h['Content-Type'], /text\/event-stream/);
  const events = out.writes.map(w => JSON.parse(w.slice(6)));
  assert.deepEqual(events.filter(e => e.t).map(e => e.t), ['Hello', ' there', '!']);
  assert.equal(events.at(-1).done, true); assert.equal(out.ended, true);
});
test('handles SSE lines split across network chunks and skips thought parts', async () => {
  const full = sse('Part one'), cut = Math.floor(full.length / 2);
  const thought = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: 'secret thinking' }] } }] })}\n\n`;
  const out = await streamCall({ messages: MSG, stream: true }, [thought, full.slice(0, cut), full.slice(cut)]);
  const texts = out.writes.map(w => JSON.parse(w.slice(6))).filter(e => e.t).map(e => e.t);
  assert.deepEqual(texts, ['Part one']);
});
test('stream that yields no text falls through to a clean JSON error (nothing half-sent)', async () => {
  const out = await streamCall({ messages: MSG, stream: true }, ['data: {"candidates":[{"finishReason":"STOP"}]}\n\n']);
  assert.equal(out.head, null); assert.equal(out.code, 502); assert.equal(out.json.error, 'ai_unavailable');
});
test('stream request still applies origin, topic and size protections', async () => {
  const off = await streamCall({ messages: [{ role: 'user', text: 'Write a long poem about my favourite football team and its history' }], stream: true }, [sse('x')]);
  assert.equal(off.code, 400); assert.equal(off.json.error, 'off_topic');
});
