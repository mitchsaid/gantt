// Roadmap, Status and Team views: the toggle, dragging cards between quarters (moving their dates) and up and down, named ranges, health / next steps / risks on the
// Status view, handing a task to someone else on the Team view, links that open a view with the new fields, and exports of each view
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => { localStorage.clear(); state = sampleState(); commit(); refresh(); hideGuide(true); });
  const box = async (role, id) => p.evaluate(([role, id]) => { const el = document.querySelector(`#chart [data-role="${role}"][data-id="${id}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height }; }, [role, id]);
  const idOf = name => p.evaluate(n => state.rows.find(r => r.name === n).id, name);
  const fail = msg => { throw new Error(msg); };

  // the toggle
  await p.click('#viewbar [data-view="roadmap"]'); await p.waitForTimeout(300);
  const vis = await p.evaluate(() => ({ view: state.settings.view, body: document.body.dataset.view, lookbar: getComputedStyle(document.querySelector('#lookbar')).display, sections: [...document.querySelectorAll('#design .group')].filter(g => !g.hidden).map(g => g.dataset.sec).join(',') }));
  console.log('roadmap on:', JSON.stringify(vis));
  if (vis.view !== 'roadmap' || vis.lookbar === 'none' || !vis.sections.includes('roadmap') || vis.sections.includes('timeline')) fail('roadmap toggle');

  const launch = await idOf('Launch'), design = await idOf('Design'), build = await idOf('Build');
  const k = await p.evaluate(() => document.querySelector('#chart').getBoundingClientRect().width / scene.w);
  const drag = async (from, x, y) => { await p.mouse.move(from.x, from.y); await p.mouse.down(); await p.mouse.move(from.x + 10, from.y + 5, { steps: 3 }); await p.mouse.move(x, y, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(250); };
  { // roadmap
  // the columns are quarters; dragging a card to another quarter moves its dates there, keeping its length
  const svgL = await p.evaluate(() => document.querySelector('#chart').getBoundingClientRect().left);
  const colsNow = () => p.evaluate(() => scene.rm.cols.map(c => ({ id: c.id, name: c.name, x: c.x + c.w / 2, a: c.a, cards: c.cards.map(cd => state.rows.find(r => r.id === cd.id).name) })));
  const show = cs => cs.map(c => c.name + ': ' + c.cards.join('/')).join(' | ');
  const dates = id => p.evaluate(id => { const n = derive(state.rows).find(x => x.row.id === id); return { s: n.start, e: n.end, kids: state.rows.slice(n.i + 1, blockEnd(state.rows, n.i)).map(r => r.start) }; }, id);
  let cols = await colsNow();
  console.log('quarters:', show(cols));
  const lcol = cols.find(c => c.cards.includes('Launch')), other = cols.find(c => c !== lcol);
  if (!other) fail('only one quarter');
  const lBefore = await dates(launch), lb = await box('rm-card', launch);
  await drag(lb, svgL + other.x * k, lb.y);
  const after = await dates(launch);
  cols = await colsNow();
  console.log('after dragging Launch to', other.name + ':', show(cols), '| moved', after.s - lBefore.s, 'days, length kept:', after.e - after.s === lBefore.e - lBefore.s, '| tasks moved with it:', after.kids.every((s, i) => s - lBefore.kids[i] === after.s - lBefore.s));
  console.log('toast:', await p.evaluate(() => document.querySelector('#toast').textContent));
  if (!cols.find(c => c.name === other.name).cards.includes('Launch') || after.e - after.s !== lBefore.e - lBefore.s) fail('Launch did not move into the other quarter');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('undo puts it back:', (await dates(launch)).s === lBefore.s);
  // reorder inside a column: Build above Design
  const db = await box('rm-card', design), bb = await box('rm-card', build);
  await drag({ x: bb.x, y: bb.t + 10 }, bb.x, db.t + 4);
  console.log('plan order after reordering:', await p.evaluate(() => state.rows.filter(r => r.level === 0).map(r => r.name).join(', ')));
  // ← → move the selected card a column, dates and all
  const d0 = await dates(design);
  await p.mouse.click((await box('rm-card', design)).x, (await box('rm-card', design)).t + 8); await p.waitForTimeout(100);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
  console.log('Design after →: moved', (await dates(design)).s - d0.s, 'days');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  // click a selected card's name to rename it
  await p.click('#chart', { position: { x: 5, y: 5 } }).catch(() => {});
  const nb = await box('rm-name', build);
  await p.mouse.click(nb.x, nb.y); await p.waitForTimeout(150); await p.mouse.click(nb.x, nb.y); await p.waitForTimeout(150);
  await p.keyboard.press('Control+a'); await p.keyboard.type('Build & test'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  console.log('renamed on the card:', await p.evaluate(id => state.rows.find(r => r.id === id).name, build));
  // a task line: click selects it, a second click renames it
  const cms = await idOf('CMS & integrations'), tl = await box('rm-task', cms);
  await p.mouse.click(tl.x, tl.y); await p.waitForTimeout(150); await p.mouse.click(tl.x, tl.y); await p.waitForTimeout(150);
  await p.keyboard.press('Control+a'); await p.keyboard.type('CMS setup'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  console.log('task renamed on the card:', await p.evaluate(id => state.rows.find(r => r.id === id).name, cms));
  if (await p.evaluate(id => state.rows.find(r => r.id === id).name, cms) !== 'CMS setup') fail('task rename');
  // + Add task on the selected card: the new task's name is ready to type
  const bc = await box('rm-card', build); await p.mouse.click(bc.x, bc.t + 8); await p.waitForTimeout(150);
  const add = await box('rm-addtask', build); if (!add) fail('no + Add task on the selected card');
  await p.mouse.click(add.x, add.y); await p.waitForTimeout(200);
  await p.keyboard.type('Load testing'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  const added = await p.evaluate(id => { const i = state.rows.findIndex(r => r.id === id), e = blockEnd(state.rows, i); return state.rows.slice(i + 1, e).map(r => r.name).pop(); }, build);
  console.log('added to Build:', added);
  if (added !== 'Load testing') fail('add task');
  // named ranges instead of quarters: they start as the quarters on screen and can be renamed, moved and added to
  await p.evaluate(() => { revealDesign && revealDesign('roadmap'); });
  await p.click('#design .seg[data-k="rmColumns"] button[data-v="custom"]'); await p.waitForTimeout(200);
  console.log('ranges from the quarters:', await p.evaluate(() => state.settings.rmRanges.map(r => r.name + ' ' + dayToIso(r.from) + '…' + dayToIso(r.to)).join(' | ')));
  await p.fill('#rng-list .rng-name >> nth=0', 'Discovery & design'); await p.waitForTimeout(150);
  await p.click('[data-act="rng-add"]'); await p.waitForTimeout(200);
  await p.keyboard.press('Control+a'); await p.keyboard.type('Rollout'); await p.waitForTimeout(150);
  cols = await colsNow();
  console.log('named columns:', show(cols));
  if (cols[0].name !== 'Discovery & design' || !cols.some(c => c.name === 'Rollout')) fail('named ranges');
  // + Add at the foot of a column: a new card dated in its window, named straight away
  const al = await box('rm-add', 'col:' + cols.find(c => c.name === 'Rollout').id); await p.mouse.click(al.x, al.y); await p.waitForTimeout(200);
  await p.keyboard.type('Mobile app'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  cols = await colsNow();
  console.log('Rollout now holds:', cols.find(c => c.name === 'Rollout').cards.join(', '));
  if (!cols.find(c => c.name === 'Rollout').cards.includes('Mobile app')) fail('add card');
  // old links with a hand-set column still open, by their dates
  console.log('old bucket link:', await p.evaluate(() => { const s = linkToState("#plan={'items':[{'name':'A','bucket':'later','items':[{'name':'t','start':'2027-01-04','end':'2027-01-08'}]}]}&style=view:roadmap"); return s.settings.view + ' bucket=' + String(s.rows[0].bucket); }));
  await p.screenshot({ path: 'views-roadmap.png' });
  }

  // status: health dot, next steps, risks
  await p.click('#viewbar [data-view="status"]'); await p.waitForTimeout(300);
  const hb = await box('st-health', design);
  await p.mouse.click(hb.l + 20, hb.t + 20); await p.waitForTimeout(150); // a menu of the statuses, under the dot: one pick sets any of them
  const hm = await p.evaluate(() => { const m = document.querySelector('.pop-menu:not([hidden])'); if (!m) return null; const r = m.getBoundingClientRect(); return { items: [...m.querySelectorAll('[data-bstatus]')].map(b => b.textContent.replace('✓', '').trim()), l: Math.round(r.left), t: Math.round(r.top) }; });
  console.log('health menu:', JSON.stringify(hm), 'cell at', Math.round(hb.l), Math.round(hb.t));
  if (!hm || hm.items.length < 3 || Math.abs(hm.l - hb.l) > 30 || hm.t < hb.t || hm.t > hb.t + hb.h + 10) fail('health menu');
  await p.screenshot({ path: (process.env.SHOTS || '.') + '/status-health-menu.png', clip: { x: Math.max(0, hb.l - 300), y: Math.max(0, hb.t - 60), width: 800, height: 300 } });
  const off = await p.evaluate(() => [...document.querySelectorAll('.pop-menu [data-bstatus]')].map(b => b.dataset.bstatus).pop());
  await p.click(`.pop-menu [data-bstatus="${off}"]`); await p.waitForTimeout(150); // straight to the last (worst) one, no cycling
  console.log('Design health after one pick:', await p.evaluate(id => state.rows.find(r => r.id === id).status, design), '(picked', off + ')');
  if (await p.evaluate(id => state.rows.find(r => r.id === id).status, design) !== off) fail('health pick');
  await p.mouse.click(hb.l + 20, hb.t + 20); await p.waitForTimeout(150);
  await p.click('.pop-menu [data-bstatus=""]'); await p.waitForTimeout(150);
  console.log('Not set clears it:', await p.evaluate(id => state.rows.find(r => r.id === id).status == null, design));
  await p.mouse.click(hb.l + 20, hb.t + 20); await p.waitForTimeout(150);
  await p.click('.pop-menu [data-bstatus]:nth-of-type(3)'); await p.waitForTimeout(150);
  console.log('Design health after picking the second status:', await p.evaluate(id => state.rows.find(r => r.id === id).status, design));
  const rb = await box('st-risks', design);
  await p.mouse.click(rb.x, rb.t + 14); await p.waitForTimeout(150);
  await p.keyboard.type('Brand guidelines late; Client on holiday'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  const nx = await box('st-next', build);
  await p.mouse.click(nx.x, nx.t + 14); await p.waitForTimeout(150);
  await p.keyboard.type('Pick the CMS'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  const st = await p.evaluate(([d, b2]) => ({ risks: state.rows.find(r => r.id === d).risks, next: state.rows.find(r => r.id === b2).nextSteps, texts: scene.items.filter(i => i.t === 'text').map(i => i.text).filter(t => /Brand|Client on|Pick the CMS|late|early|Overdue|schedule|Done|Not started/.test(t)) }), [design, build]);
  console.log('status edits:', JSON.stringify(st));
  if (!st.risks || !st.next) fail('status text edits');
  await p.screenshot({ path: 'views-status.png' });

  // team: drag Visual design from Marco to Jo
  await p.click('#viewbar [data-view="team"]'); await p.waitForTimeout(300);
  const vd = await idOf('Visual design');
  const lanes = await p.evaluate(() => scene.team.lanes.map(l => ({ key: l.key, y: l.y + l.h / 2 })));
  console.log('people:', lanes.map(l => l.key || '(unassigned)').join(', '));
  const vb = await box('tm-bar', vd), jo = lanes.find(l => l.key === 'jo lin');
  const svgT = await p.evaluate(() => document.querySelector('#chart').getBoundingClientRect().top);
  await drag(vb, vb.x, svgT + jo.y * k);
  console.log('Visual design now with:', await p.evaluate(id => state.rows.find(r => r.id === id).assignee, vd));
  if (!/Jo Lin/.test(await p.evaluate(id => state.rows.find(r => r.id === id).assignee, vd))) fail('reassign');
  const clashes = await p.evaluate(() => scene.items.filter(i => i.t === 'text' && /clash/.test(i.text)).map(i => i.text));
  console.log('clash notes:', clashes.join(' | '));
  await p.screenshot({ path: 'views-team.png' });

  // a selected bar: click to rename, drag its end to change its length
  const vb2 = await box('tm-bar', vd);
  await p.mouse.click(vb2.x, vb2.y); await p.waitForTimeout(150); await p.mouse.click(vb2.x, vb2.y); await p.waitForTimeout(150);
  await p.keyboard.press('Control+a'); await p.keyboard.type('Visual design v2'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  const before = await p.evaluate(id => state.rows.find(r => r.id === id), vd);
  const re = await box('tm-r', vd), ppdPx = await p.evaluate(() => scene.team.ppd) * k;
  await p.mouse.move(re.x, re.y); await p.mouse.down(); await p.mouse.move(re.x + 10, re.y, { steps: 3 }); await p.mouse.move(re.x + ppdPx * 7, re.y, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(200);
  const after = await p.evaluate(id => state.rows.find(r => r.id === id), vd);
  console.log('team bar:', before.name, '→', after.name, '| end moved by', after.end - before.end, 'days, start by', after.start - before.start);
  if (after.name !== 'Visual design v2' || after.end - before.end !== 7 || after.start !== before.start) fail('team rename / resize');
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await p.waitForTimeout(150);

  // undo goes back through the view's edits
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('after undo, Visual design with:', await p.evaluate(id => state.rows.find(r => r.id === id).assignee, vd));

  // links: the view and the new fields survive a round trip; an AI-written link opens the view it names
  const trip = await p.evaluate(() => {
    const h = planToLink(state), back = linkToState('#' + h), f = st => st.rows.map(r => [r.name, r.nextSteps || '', r.risks || '', r.status || '', r.assignee].join('~')).join('|');
    const ai = linkToState('#plan=' + encodeURIComponent(JSON.stringify({ title: 'AI', view: 'status', items: [{ name: 'Area', risks: 'Budget', nextSteps: 'Hire', items: [{ name: 'T', start: '2027-01-04', end: '2027-01-08', owner: 'Ana' }] }] })));
    const ai2 = linkToState("#plan={'items':[{'name':'X','start':'2027-01-04','days':5,'owner':'Bo'}]}&style=view:team");
    return { view: back.settings.view, same: f(back) === f(state), styleHasView: /(^|,)view:team/.test(h.split('&style=')[1] || ''), ai: [ai.settings.view, ai.rows[0].risks, ai.rows[0].nextSteps, ai.settings.assignees].join(' '), ai2: [ai2.settings.view, ai2.settings.assignees].join(' ') };
  });
  console.log('link round trip:', JSON.stringify(trip));
  if (!trip.same || trip.view !== 'team' || trip.ai !== 'status Budget Hire true' || trip.ai2 !== 'team true') fail('link');

  // exports of each view
  for (const v of ['roadmap', 'status', 'team']) {
    await p.evaluate(v => setView(v), v); await p.waitForTimeout(200);
    for (const fmt of ['png', 'pptx']) {
      const dl = p.waitForEvent('download', { timeout: 20000 }).catch(() => null);
      await p.click('#btn-export'); await p.click(`[data-export="${fmt}"]`); await p.click('#exp-go');
      const d = await dl;
      console.log(v.padEnd(8), fmt, d ? 'downloaded ' + d.suggestedFilename() : 'NO DOWNLOAD');
      await p.waitForTimeout(300);
    }
  }
  console.log(errs.join('\n') || 'no errors');
  if (errs.length) process.exitCode = 1;
  await b.close();
})().catch(e => { console.error('Error:', e.message); process.exit(1); });
