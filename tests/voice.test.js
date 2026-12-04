// Voice input: simulated speech engine in a separate page instance.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

test('Speak button transcribes speech and sends it to the assistant', async () => {
  let sent = null, engine = null;
  class FakeSR { constructor() { engine = this; } start() { this.started = true; } stop() { this.onend && this.onend(); } }
  const fetchMock = (url, opts) => {
    url = String(url);
    if (url.includes('/api/chat')) { sent = JSON.parse(opts.body); return Promise.resolve({ ok: true, json: async () => ({ reply: 'ok' }) }); }
    return Promise.resolve({ ok: false, status: 500 });           // data calls fail; the page must keep working
  };
  const w = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.com/', pretendToBeVisual: true,
    beforeParse(win) { win.fetch = fetchMock; win.webkitSpeechRecognition = FakeSR; win.TextDecoder = TextDecoder; win.AbortSignal = AbortSignal; win.HTMLElement.prototype.scrollIntoView = () => {}; } }).window;
  await wait(200);
  const mic = w.document.querySelector('#mic');
  assert.equal(mic.hidden, false);
  mic.click(); assert.equal(engine.started, true); assert.equal(engine.lang, 'en-IN'); assert.ok(mic.classList.contains('listening'));
  engine.onresult({ results: [[{ transcript: 'can my child' }], [{ transcript: 'play outside today' }]] });
  assert.equal(w.document.querySelector('#msg').value, 'can my child play outside today');
  mic.click(); await wait(300);                                    // second tap stops listening -> question is sent
  assert.equal(sent.messages.at(-1).text, 'can my child play outside today');
  assert.equal(mic.classList.contains('listening'), false);
  // a blocked microphone gives a plain-language hint
  mic.click(); engine.onerror({ error: 'not-allowed' }); assert.match(w.document.querySelector('#toast').textContent, /microphone is blocked/);
  w.close();
});
