// Loads the real page in jsdom with mocked network. Requires devDependency: jsdom
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

const hourly = () => { // previous day + 7 forecast days, like past_days=1
  const time = [], us_aqi = [], pm2_5 = [], pm10 = [];
  for (let d = 0; d < 8; d++) { const day = new Date(Date.UTC(2026, 10, 30 + d)).toISOString().slice(0, 10);
    for (let h = 0; h < 24; h++) { time.push(`${day}T${String(h).padStart(2, '0')}:00`); const bad = h < 9 || h > 18;
      us_aqi.push(bad ? 230 : 130); pm2_5.push(bad ? 140 : 70); pm10.push(bad ? 200 : 100); } }
  return { time, us_aqi, pm2_5, pm10 }; };
let chatMode = 'ok', chatCalls = 0, lastChat = null, geoFail = false, boost = 0;
const J = o => Promise.resolve({ ok: true, json: () => Promise.resolve(o) });
function mockFetch(url, opts) {
  url = String(url);
  if (url.includes('air-quality-api')) { const n = url.match(/latitude=([^&]+)/)[1].split(',').length; return n > 1 ? J(Array.from({ length: n }, (_, i) => ({ current: { us_aqi: 90 + i * 15, pm2_5: 30 + i * 10, pm10: 60 + i * 10 } }))) : J({ current: { time: '2026-12-01T14:00', us_aqi: 178 + boost, pm2_5: 96, pm10: 150, nitrogen_dioxide: 40, ozone: 30 }, hourly: hourly() }); }
  if (url.includes('nominatim')) return J([{ display_name: 'Bhagalpur, Bihar, India', lat: '25.24', lon: '86.97' }]);
  if (url.includes('geocoding') && geoFail) return Promise.resolve({ ok: false, status: 429 });
  if (url.includes('geocoding')) return J({ results: [{ name: 'Patna <b>x</b>', admin1: 'Bihar', country: 'India', feature_code: 'PPLA', latitude: 25.6, longitude: 85.1 }] });
  if (url.includes('/api/chat')) { chatCalls++; try { lastChat = JSON.parse(opts.body); } catch {} if (chatMode === 'stream') { const enc = new TextEncoder(), parts = ['data: {"t":"- **Stay"}\n\n', 'data: {"t":" in** now"}\n\n', 'data: {"done":true}\n\n']; let k = 0; return Promise.resolve({ ok: true, headers: { get: () => 'text/event-stream' }, body: { getReader: () => ({ read: async () => k < parts.length ? { done: false, value: enc.encode(parts[k++]) } : { done: true } }) } }); }
  return chatMode === 'fail' ? Promise.resolve({ ok: false }) : J({ reply: '- **Stay in**\n- <img src=x onerror=alert(1)>' }); }
  return Promise.reject(new Error('unmocked ' + url));
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let w, d; const $ = s => d.querySelector(s);

test.before(async () => {
  w = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.com/', pretendToBeVisual: true, beforeParse(win) { win.TextDecoder = TextDecoder; win.fetch = mockFetch; win.AbortSignal = AbortSignal; win.HTMLElement.prototype.scrollIntoView = () => {}; } }).window;
  d = w.document; await wait(300);
});
test.after(() => w.close());

test('loads a default city immediately so the page is never empty', () => assert.equal($('#aqi').textContent, '269'));
test('shows live city ranking on load', () => assert.ok($('#lb').children.length >= 10));
test('loads AQI, 24h chart and 7-day outlook for a city', async () => {
  $('#quick button').click(); await wait(400);
  assert.equal($('#aqi').textContent, '269');
  assert.equal($('#strip').children.length, 24);
  assert.equal($('#fc').children.length, 7);
  assert.equal(d.querySelectorAll('.group').length, 3);
});
test('plan adapts to the household profile', () => {
  assert.match($('#plan').textContent, /N95/);
  $('#kids').checked = true; $('#kids').onchange();
  assert.match($('#plan').textContent, /play/);
});
test('switch calculator is correct and tolerates junk', () => {
  assert.equal($('#co2w').textContent, '11.2 kg');
  $('#km').value = 'abc'; $('#km').dispatchEvent(new w.Event('input'));
  assert.equal($('#co2w').textContent, '0.0 kg');
});
test('city names from search are escaped (no XSS)', async () => {
  $('#q').value = 'patna'; $('#go').click(); await wait(200);
  assert.equal($('#results button b'), null);
});
test('AI replies are escaped and sent only once on double click', async () => {
  $('#msg').value = 'hi'; $('#send').click(); $('#msg').value = 'again'; $('#send').click(); await wait(200);
  assert.equal(chatCalls, 1);
  assert.equal([...d.querySelectorAll('.msg.bot')].pop().querySelector('img'), null);
});
test('falls back to built-in guidance when AI is down', async () => {
  chatMode = 'fail'; $('#msg').value = 'which mask?'; $('#send').click(); await wait(200);
  assert.match([...d.querySelectorAll('.msg.bot')].pop().textContent, /N95/);
});

test('assistant fetches live data for another city and offers to switch', async () => {
  chatMode = 'ok'; w.eval("setLoc('Delhi', 28.614, 77.209)"); await wait(300);
  $('#msg').value = 'How is the air in Patna?'; $('#send').click(); await wait(400);
  assert.match(lastChat.context, /OTHER PLACE ASKED ABOUT: Patna/);
  const last = [...d.querySelectorAll('.msg.bot')].pop();
  assert.match(last.querySelector('button').textContent, /Patna/);
});
test('plain greetings are not treated as city names', async () => {
  $('#msg').value = 'hello'; $('#send').click(); await wait(300);
  assert.doesNotMatch(lastChat.context, /OTHER PLACE/);
});

test('chat renders **bold**, *italic* and numbered lists without stray asterisks', async () => {
  const el = d.createElement('div'); w.eval("window.__md = md");
  const out = w.__md('1. First\n* *Impact:* lower exposure by **40%**');
  assert.doesNotMatch(out, /\*/); assert.match(out, /<i>Impact:<\/i>/); assert.match(out, /<b>40%<\/b>/);
});

test('context never invents household members', async () => {
  $('#kids').checked = false; $('#kids').onchange();
  $('#msg').value = 'Any other tips'; $('#send').click(); await wait(400);
  assert.match(lastChat.context, /Higher-risk household members: NONE/);
  assert.match(lastChat.context, /Exercises outdoors: no/);
});

test('CPCB sub-index maths is exact at breakpoints (PM2.5)', () => {
  const f = v => w.cpcb(v, null).i;
  assert.deepEqual([0, 30, 31, 60, 61, 90, 91, 120, 121, 250, 251].map(f), [0, 50, 51, 100, 101, 200, 201, 300, 301, 400, 401]);
  assert.equal(f(82), 173);            // worked example: 99/29*21+101
  assert.equal(f(30.5), 51);           // gap between breakpoints rounds up to next band start
  assert.equal(f(900), 500);           // capped at 500
});
test('CPCB uses the worst of PM2.5 and PM10 and handles missing data', () => {
  assert.equal(w.cpcb(10, 400).dom, 'PM10');
  assert.equal(w.cpcb(96, 150).dom, 'PM2.5');
  assert.equal(w.cpcb(null, 150).i, 134);
  assert.equal(w.cpcb(null, null), null);
  assert.equal(w.cpcb(-5, undefined), null);
});
test('India scale is the default and shows CPCB value with US value alongside', () => {
  assert.equal($('#sIN').getAttribute('aria-pressed'), 'true');
  assert.equal($('#aqi').textContent, '269'); assert.equal($('#cat').textContent, 'Poor');
  assert.match($('#alt').textContent, /US AQI 178/); assert.match($('#alt').textContent, /PM2\.5/);
  assert.match($('#where').textContent, /India AQI/);
});
test('toggle switches hero, chart, outlook, ranking and plan banner to US scale', () => {
  const rowsIN = $('#lb').textContent;
  $('#sUS').click();
  assert.equal($('#aqi').textContent, '178'); assert.match($('#cat').textContent, /Unhealthy/);
  assert.match($('#alt').textContent, /India AQI 269 \(Poor, 24-hour average\)/); assert.match($('#where').textContent, /US AQI/);
  assert.match($('#pbanner').textContent, /US AQI 178/);
  assert.match($('#strip').firstChild.getAttribute('title'), /US AQI/);
  assert.notEqual($('#lb').textContent, rowsIN);
  assert.equal(w.localStorage.getItem('scale'), '"US"');
  $('#sIN').click(); assert.equal($('#aqi').textContent, '269'); assert.match($('#pbanner').textContent, /India AQI 269/);
});
test('assistant context carries both scales and which one the user is viewing', async () => {
  $('#msg').value = 'Any more tips'; $('#send').click(); await wait(400);
  assert.match(lastChat.context, /US AQI now: 178/); assert.match(lastChat.context, /India CPCB AQI \(24-hour average method\): 269 \(Poor\), right now \(hourly\): 218/);
  assert.match(lastChat.context, /viewing the India \(CPCB\) scale/);
});

test('outlook title shows real day count and drops incomplete days', () => {
  w.eval("state.days = [{d:'2026-12-01',n:24,avg:100,max:120,cavg:90,cmax:100},{d:'2026-12-02',n:24,avg:110,max:130,cavg:95,cmax:105},{d:'2026-12-03',n:6,avg:300,max:300,cavg:300,cmax:300}]; drawForecast()");
  assert.equal($('#fc').children.length, 2);
  assert.match($('#fcTitle').textContent, /^2-day smog outlook/);
});

test('24-hour trailing mean needs enough data and matches CPCB averaging', () => {
  assert.equal(w.trailMean([1, 2, 3], 2), null);               // too little data -> fall back to hourly
  assert.equal(w.trailMean(Array(30).fill(10), 29), 10);
  assert.equal(w.trailMean([...Array(10).fill(null), ...Array(14).fill(20)], 23), null); // only 14 valid values
  const pm = Array.from({ length: 24 }, (_, k) => (k < 12 ? 20 : 140));                  // mean 80 -> 99/29*19+101 = 166
  assert.equal(w.eval('cpcb24')(pm, [], 23).i, 166);
});
test('bars scale up to 500 so severe days look different from moderate ones', () => {
  w.eval("state.days = [{d:'2026-12-01',n:24,avg:100,max:100,cavg:100,cmax:100},{d:'2026-12-02',n:24,avg:300,max:300,cavg:400,cmax:400}]; drawForecast()");
  const [a, b] = [...d.querySelectorAll('#fc i')].map(x => parseFloat(x.style.height));
  assert.ok(b > a * 2, `heights ${a} vs ${b}`);
});

test('cleanest window follows particles (PM2.5), not ozone-driven US AQI', () => {
  // evening: US AQI 150 but heavy PM2.5; afternoon: ozone pushes US AQI to 200 but PM2.5 is low
  const hrs = Array.from({ length: 24 }, (_, k) => { const h = (18 + k) % 24, aft = h >= 11 && h <= 16; return { h, a: aft ? 200 : 150, p: aft ? 40 : 150, c: aft ? 120 : 330, next: k >= 6 }; });
  w.eval(`state.hours = ${JSON.stringify(hrs)}; findWindow()`);
  const win = w.eval('state.win'), worst = w.eval('state.worst');
  assert.ok(win.from >= 11 && win.to <= 17, `window ${win.from}-${win.to}`);
  assert.equal(win.next, true);
  assert.ok(worst.m > win.m);
});
test('window falls back to US AQI when PM2.5 is missing', () => {
  const hrs = Array.from({ length: 24 }, (_, k) => { const h = (18 + k) % 24; return { h, a: h === 13 || h === 14 ? 80 : 200, p: null, c: null, next: k >= 6 }; });
  w.eval(`state.hours = ${JSON.stringify(hrs)}; findWindow()`);
  assert.equal(w.eval('state.win').from, 13);
});

test('"What to do today" gives plain-language actions that follow the household', () => {
  assert.equal($('#vd').hidden, false);
  assert.match($('#vdHead').textContent, /Unhealthy air today/);        // US AQI 178 in the mock
  assert.match($('#vdGrid').textContent, /Wear a fitted N95/);
  w.eval("state.p.kids = true"); w.eval("renderVerdict()");
  w.eval("state.air.aqi = 260"); w.eval("renderVerdict()");
  assert.match($('#vdHead').textContent, /Very unhealthy/); assert.match($('#vdGrid').textContent, /Stay indoors/);
  w.eval("state.air.aqi = 30"); w.eval("renderVerdict()");
  assert.match($('#vdGrid').textContent, /Go out freely/);
});
test('page has privacy note, tagline and link-preview tags', () => {
  assert.match(d.querySelector('footer').textContent, /sent to Google Gemini/);
  assert.match(d.querySelector('.tag').textContent, /Breathe smarter/);
  assert.ok(d.querySelector('meta[property="og:title"]'));
});

test('Search button loads the best match straight away and lists alternatives', async () => {
  $('#q').value = 'patna'; $('#go').click(); await wait(400);
  assert.match($('#where').textContent, /Patna/);
  assert.equal($('#results').classList.contains('hidden'), false);
  assert.equal($('#sstat').classList.contains('bad'), false);
});
test('typing only suggests: no error banner for partial names', async () => {
  const before = $('#error').classList.contains('hidden');
  $('#q').value = 'zzzz'; await w.eval("search(false)"); await wait(50);
  assert.equal($('#error').classList.contains('hidden'), before);
});
test('explicit search with no match explains what to do', async () => {
  w.eval("window.__f = window.fetch; window.fetch = u => String(u).includes('geocoding') ? Promise.resolve({ ok: true, json: async () => ({}) }) : window.__f(u)");
  $('#q').value = 'qqqqq'; $('#go').click(); await wait(200);
  assert.match($('#sstat').textContent, /No place found/); assert.ok($('#sstat').classList.contains('bad'));
  w.eval("window.fetch = window.__f");
});
test('falls back to OpenStreetMap when the first geocoder is down', async () => {
  geoFail = true; $('#q').value = 'bhagalpur'; $('#go').click(); await wait(400); geoFail = false;
  assert.match($('#where').textContent, /Bhagalpur/); assert.match($('#results').textContent, /Bhagalpur/);
});
test('Use my location works and reports permission problems in plain words', async () => {
  const geo = fn => Object.defineProperty(w.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: fn } });
  geo(ok => ok({ coords: { latitude: 25.2419, longitude: 86.9719 } })); $('#geo').click(); await wait(300);
  assert.equal(w.eval('state.loc.name'), 'Your location'); assert.equal($('#geo').disabled, false);
  geo((ok, err) => err({ code: 1 })); $('#geo').click(); await wait(50);
  assert.match($('#sstat').textContent, /blocked/); assert.ok($('#sstat').classList.contains('bad')); assert.equal($('#geo').disabled, false);
  geo((ok, err) => err({ code: 3 })); $('#geo').click(); await wait(50);
  assert.match($('#sstat').textContent, /Could not get your location/);
  Object.defineProperty(w.navigator, 'geolocation', { configurable: true, value: undefined }); $('#geo').click();
  assert.match($('#sstat').textContent, /cannot share your location/);
  w.eval("setLoc('Delhi', 28.614, 77.209)"); await wait(300);
});
test('assistant answers stream in live and end without the typing cursor', async () => {
  chatMode = 'stream'; $('#msg').value = 'Any tips for tonight'; $('#send').click(); await wait(400);
  const last = [...d.querySelectorAll('.msg.bot')].pop();
  assert.match(last.textContent, /Stay in now/); assert.equal(last.querySelector('.cur'), null); assert.ok(last.querySelector('b'));
  chatMode = 'ok';
});
test('live alert appears when the air category changes during an auto-refresh', async () => {
  $('#sUS').click(); await wait(50); const before = w.eval('state.air.aqi'); assert.equal(before, 178);
  boost = 80; await w.eval('loadAir(true)'); boost = 0;
  assert.ok($('#toast').classList.contains('show')); assert.match($('#toast').textContent, /Very unhealthy/);
  await w.eval('loadAir(true)'); $('#sIN').click();
});
test('voice button stays hidden where speech recognition is unsupported', () => assert.equal($('#mic').hidden, true));
test('unexpected script errors are shown on the page, not hidden', () => {
  w.dispatchEvent(new w.ErrorEvent('error', { message: 'boom', filename: '' }));
  assert.match($('#error').textContent, /Something went wrong \(boom\)/);
});
