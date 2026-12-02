// Views and the canvas: each view has its own text size (or the Gantt's), a Fit to canvas switch that shrinks it onto the canvas,
// and every view (the Gantt too) marks where a fixed canvas ends when the plan runs past it, on screen only
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '.';
if (process.env.SHOTS) { const fs = require('fs'), log0 = console.log; fs.writeFileSync(OUT + '/log.txt', ''); console.log = (...a) => { fs.appendFileSync(OUT + '/log.txt', a.join(' ') + '\n'); log0(...a); }; }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => {
    localStorage.clear(); state = sampleState();
    const b0 = state.rows[1].start; // more areas than a 16:9 slide holds as a status table
    for (let i = 1; i <= 9; i++) state.rows.push(newRow({ level: 0, name: 'Workstream ' + i, start: b0 + i * 3, end: b0 + i * 3 + 10 }), newRow({ level: 1, name: 'Task ' + i, start: b0 + i * 3, end: b0 + i * 3 + 10, assignee: 'Person ' + (i % 4) }));
    state.settings.fit = 'fixed';
    commit(); refresh(); hideGuide(true);
  });
  const fail = msg => { throw new Error(msg); };
  const look = () => p.evaluate(() => ({ fs: scene.fs, fits: scene.fits, fsK: Math.round((scene.fsK || 1) * 100) / 100, line: !!document.querySelector('#chart .over-line'), need: Math.round(scene.needH), canvas: scene.fixedPx, info: document.querySelector('#canvas-info') ? document.querySelector('#canvas-info').textContent : '' }));

  // Status on a fixed slide, too long: the canvas edge is marked, and exports don't carry the mark
  await p.click('#viewbar [data-view="status"]'); await p.waitForTimeout(300);
  let st = await look();
  console.log('status, fixed canvas:', JSON.stringify(st));
  if (st.fits || !st.line) fail('overflow not marked on Status');
  const exp = await p.evaluate(() => sceneToSvg(buildScene(state, {}), false).includes('Canvas ends'));
  console.log('mark in the export:', exp);
  if (exp) fail('the mark went into an export');
  await p.evaluate(() => { const el = document.querySelector('#chart .over-line'); el.scrollIntoView({ block: 'center' }); });
  await p.waitForTimeout(150);
  const ln = await p.evaluate(() => { const r = document.querySelector('#chart .over-line').getBoundingClientRect(); return { y: r.top }; });
  await p.screenshot({ path: OUT + '/status-overflow.png', clip: { x: 320, y: Math.max(0, ln.y - 260), width: 840, height: 400 } });

  // Fit to canvas, from the look bar
  await p.click('#lookbar [data-lb="vtoggle"][data-k="stFit"]'); await p.waitForTimeout(300);
  st = await look();
  console.log('status, Fit to canvas:', JSON.stringify(st), 'setting:', await p.evaluate(() => state.settings.stFit));
  if (!st.fits || st.line || !(st.fsK < 1)) fail('fit to canvas');
  await p.evaluate(() => document.querySelector('#chart').scrollIntoView({ block: 'start' })); await p.waitForTimeout(100);
  await p.screenshot({ path: OUT + '/status-fit.png', clip: { x: 320, y: 60, width: 840, height: 700 } });

  // Fit content: the height follows the view again, nothing to mark
  await p.evaluate(() => setSetting('fit', 'content')); await p.waitForTimeout(200);
  st = await look();
  console.log('status, Fit content (fit switch still on):', JSON.stringify({ fits: st.fits, fsK: st.fsK, line: st.line }));
  await p.evaluate(() => { setSetting('stFit', false); setSetting('fit', 'content'); }); await p.waitForTimeout(200);
  st = await look();
  console.log('status, Fit content, switch off:', JSON.stringify({ fits: st.fits, line: st.line, canvas: st.canvas }));
  if (!st.fits || st.line) fail('fit content');

  // each view its own text size: the Roadmap at 9 pt leaves Status at the Gantt's size
  await p.click('#viewbar [data-view="roadmap"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { revealDesign('roadmap'); }); await p.waitForTimeout(300);
  await p.selectOption('#design select[data-k="rmText"]', '9'); await p.waitForTimeout(200);
  const rm = await look();
  await p.click('#lookbar [data-lb="vts"][data-v="1"]'); await p.waitForTimeout(150);
  const rm2 = await p.evaluate(() => ({ set: state.settings.rmText, fs: scene.fs, btn: document.querySelector('#lookbar [data-lb="vts"][data-v="chart"]').textContent }));
  await p.click('#viewbar [data-view="status"]'); await p.waitForTimeout(300);
  const stfs = await p.evaluate(() => scene.fs);
  console.log('roadmap at 9 pt:', rm.fs, 'px | after + in the look bar:', JSON.stringify(rm2), '| status still', stfs, 'px');
  if (rm.fs !== 12 || rm2.set !== '10' || stfs !== 16) fail('own text sizes');
  await p.click('#viewbar [data-view="roadmap"]'); await p.waitForTimeout(300);
  await p.screenshot({ path: OUT + '/roadmap-text.png', clip: { x: 0, y: 60, width: 1500, height: 700 } });
  await p.click('#lookbar [data-lb="vts"][data-v="chart"]'); await p.waitForTimeout(150);
  console.log('middle button goes back to the Gantt’s size:', await p.evaluate(() => state.settings.rmText + ' ' + scene.fs));

  // Team: Fit on a fixed canvas
  await p.evaluate(() => { setSetting('fit', 'fixed'); setSetting('canvas', CANVASES.find(c => /4:3|16:9/.test(c.name)).id); }); await p.waitForTimeout(100);
  await p.click('#viewbar [data-view="team"]'); await p.waitForTimeout(300);
  const tm0 = await look();
  await p.evaluate(() => setSetting('tmFit', true)); await p.waitForTimeout(200);
  const tm1 = await look();
  console.log('team, fixed canvas:', JSON.stringify({ fits: tm0.fits, line: tm0.line }), '→ Fit:', JSON.stringify({ fits: tm1.fits, fsK: tm1.fsK, line: tm1.line }));

  // the Gantt marks its overflow the same way (Roomy rows aren't squeezed)
  await p.click('#viewbar [data-view="gantt"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { setSetting('density', 'roomy'); }); await p.waitForTimeout(250);
  const g = await look();
  console.log('gantt, roomy on a fixed canvas:', JSON.stringify({ fits: g.fits, line: g.line, warn: await p.evaluate(() => !document.querySelector('#chart-warn').hidden) }));
  if (!g.fits && !g.line) fail('gantt overflow not marked');
  if (!g.fits) { await p.evaluate(() => document.querySelector('#chart .over-line').scrollIntoView({ block: 'center' })); await p.waitForTimeout(150); const gy = await p.evaluate(() => document.querySelector('#chart .over-line').getBoundingClientRect().top); await p.screenshot({ path: OUT + '/gantt-overflow.png', clip: { x: 320, y: Math.max(0, gy - 200), width: 840, height: 320 } }); }

  // the settings travel in links
  const trip = await p.evaluate(() => { setSetting('rmText', '11'); const s = linkToState('#' + planToLink(state)).settings; return [s.rmText, s.stFit, s.tmFit].join(' '); });
  console.log('link round trip (rmText stFit tmFit):', trip);
  if (trip !== '11 false true') fail('link');

  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
