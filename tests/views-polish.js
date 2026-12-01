// Polish for the views and the popover: a long note ends in … inside the popover, the Status progress field opens on the clicked
// cell even while another field was being typed in, clicking a person on the Team view selects their tasks (and the selection bar
// changes who is on them), and the look bar in Roadmap, Status and Team (font, size, palette, colour of the selection, what shows)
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
    const b = state.rows.find(r => r.name === 'Launch').start; // a top-level task with nothing inside: its progress is typed on the Status view
    state.rows.push(newRow({ level: 0, name: 'Launch comms', start: b, end: b + 6, progress: 20, assignee: 'Priya Shah' }));
    state.rows.find(r => r.name === 'Wireframes').note = 'Identify customer and group needs across all regions, then prioritise the top five for the next sprint';
    commit(); refresh(); hideGuide(true);
  });
  const box = (role, id) => p.evaluate(([role, id]) => { const el = document.querySelector(`#chart [data-role="${role}"][data-id="${CSS.escape(id)}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height }; }, [role, id]);
  const idOf = name => p.evaluate(n => state.rows.find(r => r.name === n).id, name);
  const fail = msg => { throw new Error(msg); };

  // 1. the note row in the popover stays inside it, ending in …
  const wf = await idOf('Wireframes');
  await p.evaluate(id => { sel = id; refresh(); }, wf);
  const mb = await p.evaluate(id => { const el = document.querySelector(`#chart [data-role="move"][data-id="${id}"]`); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, wf);
  await p.mouse.click(mb.x, mb.y); await p.waitForTimeout(300);
  const note = await p.evaluate(() => {
    const pop = document.querySelector('.pop:not([hidden]), #pop:not([hidden])') || document.querySelector('[class*="pop"]:not([hidden]) .props')?.closest('[class*="pop"]');
    const row = document.querySelector('.prow[data-prow="note"]'), t = row && row.querySelector('.pv-t');
    if (!row || !t) return null;
    const pr = row.closest('.props').parentElement.getBoundingClientRect(), tr = t.getBoundingClientRect(), rr = row.getBoundingClientRect();
    return { rowRight: Math.round(rr.right), boxRight: Math.round(pr.right), textRight: Math.round(tr.right), clipped: t.scrollWidth > t.clientWidth, ellipsis: getComputedStyle(t).textOverflow };
  });
  console.log('note row:', JSON.stringify(note));
  if (!note || note.textRight > note.rowRight || note.rowRight > note.boxRight || !note.clipped || note.ellipsis !== 'ellipsis') fail('note runs out of the popover');
  const popBox = await p.evaluate(() => { const r = document.querySelector('.prow[data-prow="note"]').closest('.props').parentElement.getBoundingClientRect(); return { x: r.left - 10, y: r.top - 10, width: r.width + 20, height: r.height + 20 }; });
  await p.screenshot({ path: OUT + '/note-truncated.png', clip: popBox });
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);

  // 2. Status: the progress field opens on the cell, also when clicked while another field is open
  await p.click('#viewbar [data-view="status"]'); await p.waitForTimeout(300);
  const lc = await idOf('Launch comms');
  const risks = await box('st-risks', lc);
  await p.mouse.click(risks.x, risks.y); await p.waitForTimeout(200);
  await p.keyboard.type('Press date not fixed');
  const prog = await box('st-progress', lc);
  await p.mouse.click(prog.x, prog.y); await p.waitForTimeout(250);
  const ed = await p.evaluate(() => { const i = document.querySelector('.inline-edit'); if (!i) return null; const r = i.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), v: i.value }; });
  console.log('progress field after typing a risk:', JSON.stringify(ed), 'cell at', Math.round(prog.l), Math.round(prog.t));
  if (!ed || Math.abs(ed.l - prog.l) > 20 || Math.abs(ed.t - prog.t) > 20) fail('progress field is not on its cell');
  await p.keyboard.press('Control+a'); await p.keyboard.type('60'); await p.waitForTimeout(100);
  await p.screenshot({ path: OUT + '/status-progress.png', clip: { x: Math.max(0, prog.l - 520), y: Math.max(0, prog.t - 80), width: 1000, height: 220 } });
  await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  console.log('typed progress and risk kept:', await p.evaluate(id => { const r = state.rows.find(x => x.id === id); return r.progress + '% / ' + r.risks; }, lc));
  for (let i = 0; i < 3; i++) { // the same click several times, with and without a field open first
    const nx = await box('st-next', lc); await p.mouse.click(nx.x, nx.y); await p.waitForTimeout(120);
    const pg = await box('st-progress', lc); await p.mouse.click(pg.x, pg.y); await p.waitForTimeout(150);
    const e2 = await p.evaluate(() => { const i = document.querySelector('.inline-edit'); const r = i && i.getBoundingClientRect(); return r ? [Math.round(r.left), Math.round(r.top)] : null; });
    if (!e2 || Math.abs(e2[0] - pg.l) > 20 || Math.abs(e2[1] - pg.t) > 20) fail('progress field jumped: ' + JSON.stringify(e2));
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  }
  console.log('progress field stayed on its cell three more times');

  // 4a. the look bar in Status: whole chart, then the selected row's colour
  const lbStatus = await p.evaluate(() => ({ shown: getComputedStyle(document.querySelector('#lookbar')).display !== 'none', timeline: getComputedStyle(document.querySelector('#qs-span')).display, text: document.querySelector('#lookbar-ctx').innerText.replace(/\s+/g, ' ') }));
  console.log('look bar on Status:', JSON.stringify(lbStatus));
  if (!lbStatus.shown || lbStatus.timeline !== 'none') fail('look bar on Status');

  // 3. Team: click a person to select their tasks, then add someone to all of them from the selection bar
  await p.click('#viewbar [data-view="team"]'); await p.waitForTimeout(300);
  await p.evaluate(() => { sel = null; multi = new Set(); refresh(); });
  const alex = await box('tm-person', 'tm:alex kim');
  if (!alex) fail('no person to click');
  await p.mouse.move(alex.x, alex.y); await p.waitForTimeout(150);
  await p.mouse.click(alex.x, alex.y); await p.waitForTimeout(250);
  const picked = await p.evaluate(() => ({ ids: selIds().map(id => state.rows.find(r => r.id === id).name), bar: !document.querySelector('#selbar').hidden, count: document.querySelector('#selbar .selbar-count')?.textContent, look: document.querySelector('#lookbar-ctx').innerText.replace(/\s+/g, ' ') }));
  console.log('clicked Alex Kim:', JSON.stringify(picked));
  if (picked.ids.join() !== 'Component library,Page templates' || !picked.bar) fail('picking a person');
  await p.screenshot({ path: OUT + '/team-person.png', clip: { x: 0, y: 0, width: 1500, height: 760 } });
  const jo = await box('tm-person', 'tm:jo lin');
  await p.keyboard.down('Shift'); await p.mouse.click(jo.x, jo.y); await p.keyboard.up('Shift'); await p.waitForTimeout(200);
  console.log('Shift-click Jo Lin adds:', await p.evaluate(() => selIds().map(id => state.rows.find(r => r.id === id).name).join(', ')));
  await p.keyboard.down('Shift'); await p.mouse.click(jo.x, jo.y); await p.keyboard.up('Shift'); await p.waitForTimeout(200);
  console.log('…and again takes them off:', await p.evaluate(() => selIds().map(id => state.rows.find(r => r.id === id).name).join(', ')));
  await p.click('#selbar [data-sel="who"]'); await p.waitForTimeout(200);
  const menu = await p.evaluate(() => { const m = document.querySelector('.pop-menu:not([hidden])'); return m ? m.innerText.replace(/\s+/g, ' ').slice(0, 200) : null; });
  console.log('assignee menu from the selection bar:', menu);
  if (!menu) fail('no assignee menu');
  await p.screenshot({ path: OUT + '/team-assign.png', clip: { x: 0, y: 0, width: 1500, height: 760 } });
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  // a single bar selected on the Team view also gets the bar (there's no popover there)
  const cms = await idOf('CMS & integrations'), cb = await box('tm-bar', cms);
  await p.mouse.click(cb.x, cb.y); await p.waitForTimeout(200);
  console.log('one bar selected, selection bar shown:', await p.evaluate(() => !document.querySelector('#selbar').hidden));

  // 4b. the look bar's switches change the view; its colour button recolours the selection
  await p.evaluate(() => { sel = null; multi = new Set(); refresh(); });
  await p.click('#lookbar [data-lb="vtoggle"][data-k="teamFree"]'); await p.waitForTimeout(150);
  console.log('Free weeks switched from the look bar:', await p.evaluate(() => state.settings.teamFree));
  await p.click('#lookbar [data-lb="vtoggle"][data-k="teamFree"]'); await p.waitForTimeout(150);
  await p.click('#lookbar [data-lb="set"][data-k="corners"][data-v="pill"]'); await p.waitForTimeout(150);
  console.log('corners from the look bar:', await p.evaluate(() => state.settings.corners));
  await p.screenshot({ path: OUT + '/team-lookbar.png', clip: { x: 300, y: 60, width: 860, height: 500 } });
  await p.click('#viewbar [data-view="roadmap"]'); await p.waitForTimeout(300);
  const lbRm = await p.evaluate(() => { const lb = document.querySelector('#lookbar'); return { text: document.querySelector('#lookbar-ctx').innerText.replace(/\s+/g, ' '), fits: lb.scrollWidth <= lb.clientWidth + 1 }; });
  console.log('look bar on Roadmap:', JSON.stringify(lbRm));
  await p.screenshot({ path: OUT + '/roadmap-lookbar.png', clip: { x: 0, y: 60, width: 1500, height: 520 } });
  await p.click('#viewbar [data-view="gantt"]'); await p.waitForTimeout(300);
  console.log('Gantt keeps its Timeline button:', await p.evaluate(() => getComputedStyle(document.querySelector('#qs-span')).display !== 'none'));

  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
