// Every PNG, PDF and PowerPoint export carries its plan link and a "made with slideline.co" credit; picking the file in Import or
// dropping it on the page reopens the same plan (compared by its share link)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => { localStorage.clear(); state = sampleState(); state.settings.title = 'Café relaunch — Q3 (draft)'; state.rows[1].assignee = 'Zoë'; commit(); refresh(); });
  const want = await p.evaluate(() => planToLink(state));
  const files = {};
  for (const fmt of ['png', 'pdf', 'pptx']) {
    const dl = p.waitForEvent('download', { timeout: 20000 });
    await p.click('#btn-export'); await p.click(`[data-export="${fmt}"]`); await p.click('#exp-go');
    const d = await dl; files[fmt] = fmt + '-' + d.suggestedFilename(); await d.saveAs(files[fmt]);
    console.log(fmt.padEnd(5), 'downloaded', d.suggestedFilename(), fs.statSync(files[fmt]).size, 'bytes'); await p.waitForTimeout(400);
  }
  const credit = await p.evaluate(() => { const c = exportBuild({}).items.find(it => it.role === 'credit'); return c && c.text; });
  console.log('credit in export scene:', credit);
  const reset = () => p.evaluate(() => { state = sampleState(); state.rows = state.rows.slice(0, 2); state.settings.title = 'Something else'; commit(); refresh(); });
  for (const fmt of Object.keys(files)) {
    // 1) Import → Upload
    await reset();
    await p.click('#btn-import'); await p.setInputFiles('#imp-file', files[fmt]); await p.waitForTimeout(800);
    if (await p.$('.modal-back .dialog-btns')) await p.click('text=Open the file’s plan');
    await p.waitForTimeout(300);
    const got1 = await p.evaluate(() => planToLink(state));
    // 2) drop on the page
    await reset();
    const data = fs.readFileSync(files[fmt]).toString('base64');
    await p.evaluate(async ([data, name]) => {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0)), dt = new DataTransfer();
      dt.items.add(new File([bytes], name));
      document.querySelector('#chart-wrap, main, body').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [data, files[fmt]]);
    await p.waitForTimeout(800);
    if (await p.$('.modal-back .dialog-btns')) await p.click('text=Open the file’s plan');
    await p.waitForTimeout(300);
    const got2 = await p.evaluate(() => planToLink(state));
    console.log(fmt.padEnd(5), 'upload reopens plan:', got1 === want ? 'same' : 'DIFFERENT', '| drop reopens plan:', got2 === want ? 'same' : 'DIFFERENT');
    if (got1 !== want || got2 !== want) errs.push('Error: ' + fmt + ' round trip failed');
  }
  // a PNG that wasn't made here says so
  await reset();
  const plain = await p.evaluate(() => new Promise(r => { const c = document.createElement('canvas'); c.width = c.height = 4; c.toBlob(async bl => { const res = await linkFromFile(new File([bl], 'x.png')); r(res.error || res.link); }); }));
  console.log('plain PNG:', plain);
  await p.screenshot({ path: 'reopen.png' });
  console.log(errs.join('\n') || 'no errors');
  await b.close();
})();
