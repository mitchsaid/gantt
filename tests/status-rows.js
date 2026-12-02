// Status: choosing which areas get a row (Design → Status update → Rows, or the Rows button in the look bar): untick to hide,
// Show all, Only those needing attention; hidden areas are said under the table on screen, and travel in links (hideInStatus)
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '.';
if (process.env.SHOTS) { const fs = require('fs'), log0 = console.log; fs.writeFileSync(OUT + '/log.txt', ''); console.log = (...a) => { fs.appendFileSync(OUT + '/log.txt', a.join(' ') + '\n'); log0(...a); }; }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => { localStorage.clear(); state = sampleState(); state.rows.find(r => r.name === 'Design').status = 'amber'; state.settings.view = 'status'; commit(); refresh(); hideGuide(true); });
  const fail = msg => { throw new Error(msg); };
  const shown = () => p.evaluate(() => scene.st.rows.map(r => state.rows.find(x => x.id === r.id).name).join(', '));
  console.log('rows:', await shown());
  await p.click('#lookbar [data-sec="statusview"]'); await p.waitForTimeout(400);
  console.log('Rows button opened the list:', await p.evaluate(() => document.querySelectorAll('#strow-list input[data-strow]').length), 'ticks');
  const discovery = await p.evaluate(() => state.rows.find(r => r.name === 'Discovery').id);
  await p.click(`#strow-list input[data-strow="${discovery}"]`); await p.waitForTimeout(200);
  const after = await shown();
  console.log('after unticking Discovery:', after, '| look bar:', await p.evaluate(() => document.querySelector('#lookbar [data-sec="statusview"].lb-tg').textContent));
  if (after.includes('Discovery')) fail('untick');
  console.log('note under the table:', await p.evaluate(() => scene.items.filter(i => i.t === 'text' && /hidden/.test(i.text)).map(i => i.text).join(' ')));
  console.log('export leaves out the note:', !(await p.evaluate(() => sceneToSvg(buildScene(state, {}), false).includes('hidden'))));
  await p.evaluate(() => document.querySelector('#strow-list').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
  await p.screenshot({ path: OUT + '/status-rows.png', clip: { x: 300, y: 0, width: 1200, height: 760 } });
  const link = await p.evaluate(() => { const h = planToLink(state); return { has: h.includes('hideInStatus'), back: linkToState('#' + h).rows.filter(r => r.stHide).map(r => r.name).join() }; });
  console.log('link:', JSON.stringify(link));
  if (!link.has || link.back !== 'Discovery') fail('link');
  await p.click('#design [data-act="strow-risk"]'); await p.waitForTimeout(200);
  console.log('only those needing attention:', await shown());
  await p.click('#design [data-act="strow-all"]'); await p.waitForTimeout(200);
  console.log('show all:', await shown());
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('undo:', await shown());
  await p.evaluate(() => { state.rows.forEach(r => { if (r.level === 0) r.stHide = true; }); commit(); refresh(); });
  console.log('all hidden says:', await p.evaluate(() => scene.items.filter(i => i.t === 'text').map(i => i.text).find(t => /hidden/.test(t))));
  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
