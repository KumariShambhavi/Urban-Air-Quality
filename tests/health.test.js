const test = require('node:test');
const assert = require('node:assert');
const health = require('../api/health.js');
const run = (url) => new Promise(r => health({ url }, { setHeader() {}, status() { return this; }, json: r }));

test('health is safe by default: no key -> says so, no outside calls', async () => {
  delete process.env.GEMINI_API_KEY; let called = false; global.fetch = async () => { called = true; };
  const out = await run('/api/health'); assert.equal(out.keyPresent, false); assert.equal(called, false);
});
test('without the right token it never calls Gemini (cannot burn quota)', async () => {
  process.env.GEMINI_API_KEY = 'K'; process.env.HEALTH_TOKEN = 'secret-token-123'; let called = false; global.fetch = async () => { called = true; };
  for (const u of ['/api/health', '/api/health?token=', '/api/health?token=wrong', '/api/health?token=secret-token-12']) {
    const out = await run(u); assert.equal(out.keyPresent, true); assert.equal(out.working, undefined);
  }
  assert.equal(called, false);
});
test('with the right token it runs one live test and never leaks the key', async () => {
  process.env.GEMINI_API_KEY = 'KEY-VALUE-XYZ'; process.env.HEALTH_TOKEN = 'secret-token-123';
  global.fetch = async u => u.includes('/models?') ? { ok: true, json: async () => ({ models: [] }) } : { ok: true, status: 200 };
  const out = await run('/api/health?token=secret-token-123');
  assert.equal(out.working, true); assert.doesNotMatch(JSON.stringify(out), /KEY-VALUE-XYZ/);
});
