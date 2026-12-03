// Status: click a column heading for a menu that hides it; every column is listed there to switch back on, and a screen-only
// “+ N hidden” at the end of the headings opens the same menu. The Area heading can't be hidden.
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '.';
if (process.env.SHOTS) { const fs = require('fs'), log0 = console.log; fs.writeFileSync(OUT + '/log.txt', ''); console.log = (...a) => { fs.appendFileSync(OUT + '/log.txt', a.join(' ') + '\n'); log0(...a); }; }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => { localStorage.clear(); state = sampleState(); state.settings.view = 'status'; commit(); refresh(); hideGuide(true); });
  await p.waitForTimeout(300);
  const fail = msg => { throw new Error(msg); };
  const cols = () => p.evaluate(() => Object.keys(scene.st.cols).join(','));
  const head = k => `#chart [data-role="st-head"][data-id="col:${k}"]`;
  const menu = () => p.evaluate(() => { const el = [...document.querySelectorAll('[data-kind="stcols"]')][0]; return el && !el.hidden ? el.innerText.replace(/\s+/g, ' ').trim() : null; });

  await p.click(head('health')); await p.waitForTimeout(200);
  console.log('Health heading menu:', await menu());
  if (!(await menu() || '').includes('Hide “Health”')) fail('heading menu');
  const mb = await p.evaluate(() => { const r = document.querySelector('[data-kind="stcols"]').getBoundingClientRect(), h = document.querySelector('#chart [data-role="st-head"][data-id="col:health"]').getBoundingClientRect(); return { x: Math.min(r.x, h.x) - 40, y: h.y - 60, w: 620, h: r.bottom - h.y + 80 }; });
  await p.screenshot({ path: OUT + '/status-head-menu.png', clip: { x: mb.x, y: mb.y, width: mb.w, height: mb.h } });
  await p.click('[data-stc-hide="health"]'); await p.waitForTimeout(250);
  const after = { cols: await cols(), toast: await p.evaluate(() => document.querySelector('#toast').textContent), more: await p.evaluate(() => scene.items.some(i => i.t === 'text' && i.text === '+ 1 hidden')) };
  console.log('after Hide:', JSON.stringify(after));
  if (after.cols.includes('health') || !after.more) fail('hide from heading');
  const exp = await p.evaluate(() => sceneToSvg(buildScene(state, {}), false).includes('hidden'));
  console.log('“+ 1 hidden” in the export:', exp);
  if (exp) fail('marker exported');
  await p.evaluate(() => document.querySelector('#chart').scrollIntoView({ block: 'start' })); await p.waitForTimeout(100);
  const hb = await p.evaluate(() => { const r = document.querySelector('#chart [data-role="st-head"][data-id="col:more"]').getBoundingClientRect(); return { x: r.right - 700, y: r.y - 80 }; });
  await p.screenshot({ path: OUT + '/status-hidden-marker.png', clip: { x: hb.x, y: hb.y, width: 720, height: 200 } });

  // the marker opens the list; Area offers no Hide
  await p.click(head('more')); await p.waitForTimeout(200);
  console.log('“+ 1 hidden” menu:', await menu());
  if ((await menu() || '').includes('Hide')) fail('marker menu offers hide');
  await p.click('[data-stc="health"]'); await p.waitForTimeout(250);
  console.log('Health back, menu still open:', await cols(), '|', await menu());
  if (!(await cols()).includes('health') || !(await menu())) fail('show from menu');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.click(head('name')); await p.waitForTimeout(200);
  const area = await menu();
  console.log('Area heading menu:', area);
  if (!area || area.includes('Hide')) fail('area menu');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('Undo hides Health again:', await cols());

  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
