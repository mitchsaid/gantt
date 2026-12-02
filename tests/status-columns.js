// Status: choosing which columns show (Design → Status update → Columns, or the column switches in the look bar). Area always shows,
// the rest share the width; a hidden column's cells aren't drawn or clickable, the choice travels in links (stHideCols), and every
// area keeps its row (a short-lived row picker's flag is dropped)
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '.';
if (process.env.SHOTS) { const fs = require('fs'), log0 = console.log; fs.writeFileSync(OUT + '/log.txt', ''); console.log = (...a) => { fs.appendFileSync(OUT + '/log.txt', a.join(' ') + '\n'); log0(...a); }; }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => { localStorage.clear(); state = sampleState(); state.rows.find(r => r.name === 'Design').risks = 'Brand guidelines late'; state.rows.find(r => r.name === 'Discovery').stHide = true; sanitize(state); state.settings.view = 'status'; commit(); refresh(); hideGuide(true); });
  const fail = msg => { throw new Error(msg); };
  const cols = () => p.evaluate(() => Object.keys(scene.st.cols).join(','));
  const rows = () => p.evaluate(() => scene.st.rows.length);
  console.log('columns:', await cols(), '| rows:', await rows(), '(an old row-picker flag is dropped)');
  if (await rows() !== 4) fail('rows restored');
  await p.click('#lookbar [data-lb="stcol"][data-k="progress"]'); await p.waitForTimeout(150);
  await p.click('#lookbar [data-lb="stcol"][data-k="risks"]'); await p.waitForTimeout(150);
  const c1 = await p.evaluate(() => ({ cols: Object.keys(scene.st.cols).join(','), widths: Object.values(scene.st.cols).map(c => Math.round(c.w)).join('/'), tableW: Math.round(Object.values(scene.st.cols).reduce((t, c) => t + c.w, 0)), riskDrawn: scene.items.some(i => i.t === 'text' && /Brand guidelines/.test(i.text)), riskHit: !!document.querySelector('#chart [data-role="st-risks"]'), set: JSON.stringify(state.settings.stHideCols) }));
  console.log('without Progress and Risks:', JSON.stringify(c1));
  if (c1.cols !== 'name,health,schedule,next' || c1.riskDrawn || c1.riskHit) fail('hide columns');
  await p.click('#lookbar [data-sec="statusview"]'); await p.waitForTimeout(400);
  const ticks = await p.evaluate(() => [...document.querySelectorAll('#stcol-list input')].map(i => i.dataset.stcol + (i.checked ? '✓' : '·')).join(' '));
  console.log('Design ticks:', ticks);
  await p.evaluate(() => document.querySelector('#stcol-list').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
  await p.screenshot({ path: OUT + '/status-columns.png', clip: { x: 0, y: 0, width: 1500, height: 760 } });
  await p.click('#stcol-list input[data-stcol="progress"]'); await p.waitForTimeout(200);
  console.log('Progress back from Design:', await cols());
  const link = await p.evaluate(() => { const h = planToLink(state); return { style: h.split('&style=')[1], back: JSON.stringify(linkToState('#' + h).settings.stHideCols), hide: h.includes('hideInStatus') }; });
  console.log('link:', JSON.stringify(link));
  if (link.back !== '["risks"]' || link.hide) fail('link');
  const llm = await p.evaluate(() => JSON.stringify(linkToState("#plan={'title':'T','items':[{'name':'A','items':[{'name':'X','start':'2027-01-04','end':'2027-01-08'}]}]}&style=view:status,stHideCols:['progress','risks']").settings.stHideCols));
  console.log('the llms.txt example:', llm);
  if (llm !== '["progress","risks"]') fail('llms example');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('undo:', await cols());
  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
