// Views and the canvas: each view has one Text size — Auto (shrinks to fit a fixed canvas) or a size set by hand, which never shrinks —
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
    state.settings.fit = 'fixed'; state.settings.stText = '12'; // a size set by hand never shrinks, so the table runs past the slide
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
  // the tag on the line: just “Canvas ends here”, with the two quick fixes beside it
  const tag = await p.evaluate(() => { const t = document.querySelector('.over-tag'); const r = t.getBoundingClientRect(), l = document.querySelector('#chart .over-line').getBoundingClientRect(); return { shown: !t.hidden, text: t.innerText.replace(/\s+/g, ' '), onLine: Math.abs((r.top + r.height / 2) - l.top) < 4 }; });
  console.log('tag:', JSON.stringify(tag));
  if (!tag.shown || !tag.onLine || !tag.text.startsWith('Canvas ends here')) fail('tag');
  await p.click('.over-tag [data-over="fit"]'); await p.waitForTimeout(300);
  st = await look();
  console.log('after the tag’s Fit to canvas:', JSON.stringify({ fits: st.fits, fsK: st.fsK, stText: await p.evaluate(() => state.settings.stText), btn: await p.evaluate(() => document.querySelector('#lookbar [data-lb="vts"][data-v="chart"]').textContent), tag: await p.evaluate(() => !document.querySelector('.over-tag').hidden) }));
  if (!st.fits || await p.evaluate(() => state.settings.stText) !== 'chart') fail('tag fit sets Auto');
  // + from Auto: a size of your own, one step up from the shrunk size on screen, and it no longer shrinks
  const shrunk = st.fs;
  await p.click('#lookbar [data-lb="vts"][data-v="1"]'); await p.waitForTimeout(250);
  const hand = await p.evaluate(() => ({ stText: state.settings.stText, fs: scene.fs, fsK: scene.fsK, fits: scene.fits }));
  console.log('A+ from Auto:', JSON.stringify(hand), 'was', shrunk, 'px');
  if (hand.stText === 'chart' || !(hand.fs > shrunk) || hand.fsK !== 1) fail('hand size from Auto');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('Undo goes back to Auto:', await p.evaluate(() => state.settings.stText));
  await p.evaluate(() => setSetting('stText', '12')); await p.waitForTimeout(200);
  // Make canvas taller: the same width, tall enough
  await p.click('.over-tag [data-over="taller"]'); await p.waitForTimeout(300);
  const tall = await p.evaluate(() => ({ canvas: state.settings.canvas, w: state.settings.canvasW, h: state.settings.canvasH, fits: scene.fits, tag: !document.querySelector('.over-tag').hidden }));
  console.log('after Make canvas taller:', JSON.stringify(tall));
  if (tall.canvas !== 'custom' || !tall.fits || tall.tag) fail('taller');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(200);
  console.log('Undo puts the slide back:', await p.evaluate(() => state.settings.canvas + ' fits ' + scene.fits));

  // Auto, from the look bar's middle button: shrinks onto the fixed canvas; there is no separate Fit switch
  if (await p.evaluate(() => !!document.querySelector('#lookbar [data-k="stFit"], #design [data-k="stFit"]'))) fail('a Fit switch is still shown');
  await p.click('#lookbar [data-lb="vts"][data-v="chart"]'); await p.waitForTimeout(300);
  st = await look();
  console.log('status, Auto text:', JSON.stringify(st), 'setting:', await p.evaluate(() => state.settings.stText));
  if (!st.fits || st.line || !(st.fsK < 1)) fail('auto fits the canvas');
  await p.evaluate(() => document.querySelector('#chart').scrollIntoView({ block: 'start' })); await p.waitForTimeout(100);
  await p.screenshot({ path: OUT + '/status-fit.png', clip: { x: 320, y: 60, width: 840, height: 700 } });

  // Fit content: the height follows the view again, nothing to mark
  await p.evaluate(() => setSetting('fit', 'content')); await p.waitForTimeout(200);
  st = await look();
  console.log('status, Fit content, Auto:', JSON.stringify({ fits: st.fits, fsK: st.fsK, line: st.line, canvas: st.canvas }));
  if (!st.fits || st.line || st.fsK !== 1 || st.canvas) fail('fit content: the height follows the view at full size');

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
  console.log('middle button goes back to Auto:', await p.evaluate(() => state.settings.rmText + ' ' + scene.fs));

  // Team: Fit on a fixed canvas
  await p.evaluate(() => { setSetting('fit', 'fixed'); setSetting('canvas', CANVASES.find(c => /4:3|16:9/.test(c.name)).id); }); await p.waitForTimeout(100);
  await p.click('#viewbar [data-view="team"]'); await p.waitForTimeout(300);
  const tm0 = await look();
  await p.evaluate(() => setSetting('tmText', '14')); await p.waitForTimeout(200);
  const tm1 = await look();
  console.log('team, fixed canvas, Auto:', JSON.stringify({ fits: tm0.fits, fsK: tm0.fsK, line: tm0.line }), '→ 14 pt:', JSON.stringify({ fits: tm1.fits, fsK: tm1.fsK, fs: tm1.fs }));
  if (!tm0.fits || tm1.fsK !== 1 || tm1.fs !== 18.5) fail('team sizes');
  await p.evaluate(() => setSetting('tmText', 'chart'));

  // the Gantt marks its overflow the same way (Roomy rows aren't squeezed)
  await p.click('#viewbar [data-view="gantt"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { setSetting('density', 'roomy'); }); await p.waitForTimeout(250);
  const g = await look();
  console.log('gantt, roomy on a fixed canvas:', JSON.stringify({ fits: g.fits, line: g.line, warn: await p.evaluate(() => !document.querySelector('#chart-warn').hidden) }));
  if (!g.fits && !g.line) fail('gantt overflow not marked');
  if (!g.fits) { await p.evaluate(() => document.querySelector('#chart .over-line').scrollIntoView({ block: 'center' })); await p.waitForTimeout(150); const gy = await p.evaluate(() => document.querySelector('#chart .over-line').getBoundingClientRect().top); await p.screenshot({ path: OUT + '/gantt-overflow.png', clip: { x: 320, y: Math.max(0, gy - 200), width: 840, height: 320 } }); }

  // the settings travel in links
  const trip = await p.evaluate(() => { setSetting('rmText', '11'); const s = linkToState('#' + planToLink(state)).settings; return [s.rmText, s.stText, s.tmText].join(' '); });
  console.log('link round trip (rmText stText tmText):', trip);
  if (trip !== '11 chart chart') fail('link');
  // an old link or save with the Fit switch on and a hand-set size opens on Auto, with the canvas height fixed as the switch held it
  const old = await p.evaluate(() => { const s = sanitize({ rows: [], settings: { fit: 'content', stFit: true, stText: '10', rmText: '9' } }).settings; return [s.stText, s.stFit, s.rmText, s.fit].join(' '); });
  console.log('old Fit switch (stText stFit rmText fit):', old);
  if (old !== 'chart false 9 fixed') fail('old fit switch');

  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
