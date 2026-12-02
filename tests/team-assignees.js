// Team view: changing who is on what from the people column. A person's menu hands all their tasks to someone (new or not), gives
// every unassigned task to someone, gives them the selected tasks, renames them, or takes them off everything; + Add person adds
// someone with nothing yet (kept in settings.teamPeople, and in links) to drag tasks onto; dragging one of several selected bars moves them all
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
    state.rows.find(r => r.name === 'Content migration').assignee = '';
    state.rows.find(r => r.name === 'Training & handover').assignee = '';
    state.settings.view = 'team';
    commit(); refresh(); hideGuide(true);
  });
  const box = (role, id) => p.evaluate(([role, id]) => { const el = document.querySelector(`#chart [data-role="${role}"][data-id="${CSS.escape(id)}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height }; }, [role, id]);
  const idOf = name => p.evaluate(n => state.rows.find(r => r.name === n).id, name);
  const who = name => p.evaluate(n => state.rows.find(r => r.name === n).assignee, name);
  const lanes = () => p.evaluate(() => scene.team.lanes.map(l => l.name || 'Unassigned').join(', '));
  const menu = () => p.evaluate(() => { const m = document.querySelector('.pop-menu:not([hidden])'); return m ? m.innerText.replace(/\s+/g, ' ') : null; });
  const clear = () => p.evaluate(() => { closeMenu(); sel = null; multi = new Set(); refresh(); });
  const openPerson = async key => { await clear(); const bx = await box('tm-person', 'tm:' + key); if (!bx) throw new Error('no row for ' + key); await p.mouse.click(bx.x, bx.y); await p.waitForTimeout(200); };
  const fail = msg => { throw new Error(msg); };
  console.log('people:', await lanes());

  // every unassigned task to someone new, from the Unassigned row's menu
  await openPerson('');
  console.log('Unassigned menu:', await menu());
  await p.screenshot({ path: OUT + '/team-unassigned-menu.png', clip: { x: 300, y: 120, width: 860, height: 640 } });
  await p.fill('.pop-menu [data-tp-in="hand"]', 'Rui Costa'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  console.log('after “Assign all to Rui Costa”:', await who('Content migration'), '/', await who('Training & handover'), '| people:', await lanes());
  if (await who('Content migration') !== 'Rui Costa' || await who('Training & handover') !== 'Rui Costa') fail('assign unassigned');

  // a new person with nothing yet, then a task dragged onto their row
  await clear();
  const add = await box('tm-addperson', 'tm-add');
  await p.mouse.click(add.x, add.y); await p.waitForTimeout(200);
  await p.fill('.pop-menu [data-tp-in="add"]', 'Nina Patel'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  console.log('after + Add person:', await lanes(), '| teamPeople:', await p.evaluate(() => JSON.stringify(state.settings.teamPeople)));
  if (!(await lanes()).includes('Nina Patel')) fail('add person');
  await p.screenshot({ path: OUT + '/team-new-person.png', clip: { x: 300, y: 120, width: 860, height: 640 } });
  const vd = await idOf('Visual design'), vb = await box('tm-bar', vd), nina = await box('tm-person', 'tm:nina patel');
  await p.mouse.move(vb.x, vb.y); await p.mouse.down(); await p.mouse.move(vb.x + 4, vb.y + 8, { steps: 3 }); await p.mouse.move(vb.x, nina.y, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(250);
  console.log('Visual design dragged to Nina:', await who('Visual design'), '| Marco keeps an empty row:', (await lanes()).includes('Marco Diaz'));
  if (await who('Visual design') !== 'Nina Patel') fail('drag to new person');

  // select two tasks, then give them to Nina from her menu
  await clear();
  const cl = await idOf('Component library'), qa = await idOf('QA & accessibility');
  await p.mouse.click((await box('tm-bar', cl)).x, (await box('tm-bar', cl)).y); await p.waitForTimeout(100);
  await p.keyboard.down('Control'); await p.mouse.click((await box('tm-bar', qa)).x, (await box('tm-bar', qa)).y); await p.keyboard.up('Control'); await p.waitForTimeout(150);
  const nb = await box('tm-person', 'tm:nina patel');
  await p.mouse.click(nb.x, nb.y); await p.waitForTimeout(200);
  console.log('Nina’s menu with 2 selected:', await menu());
  await p.screenshot({ path: OUT + '/team-give-selected.png', clip: { x: 300, y: 120, width: 860, height: 700 } });
  await p.click('.pop-menu [data-tp="give-sel"]'); await p.waitForTimeout(200);
  console.log('given to Nina:', await who('Component library'), '/', await who('QA & accessibility'));
  if (await who('Component library') !== 'Nina Patel' || await who('QA & accessibility') !== 'Nina Patel') fail('give selected');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  console.log('Undo puts them back:', await who('Component library'), '/', await who('QA & accessibility'));

  // hand everything Alex has to Jo Lin
  await openPerson('alex kim');
  await p.click('.pop-menu [data-tp="hand"][data-to="Jo Lin"]'); await p.waitForTimeout(200);
  console.log('Alex’s tasks handed to Jo:', await who('Component library'), '/', await who('Page templates'), '| people:', await lanes());
  if (await who('Page templates') !== 'Jo Lin') fail('hand over');

  // rename, then take someone off everything (they stay, with nothing), then remove them
  await openPerson('jo lin');
  await p.fill('.pop-menu [data-tp-in="rename"]', 'Joanna Lin'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  console.log('renamed:', await who('CMS & integrations'), '| people:', await lanes());
  if (await who('CMS & integrations') !== 'Joanna Lin') fail('rename');
  await openPerson('sam ortiz');
  await p.click('.pop-menu [data-tp="off"]'); await p.waitForTimeout(200);
  console.log('Sam taken off:', JSON.stringify(await who('Audit & research')), '| people:', await lanes());
  await openPerson('sam ortiz');
  console.log('Sam’s menu with nothing:', await menu());
  await p.click('.pop-menu [data-tp="remove"]'); await p.waitForTimeout(200);
  console.log('after removing Sam:', await lanes());
  if ((await lanes()).includes('Sam Ortiz')) fail('remove person');

  // several selected bars dragged to someone move together
  await clear();
  const cms = await idOf('CMS & integrations'), pt = await idOf('Page templates');
  await p.mouse.click((await box('tm-bar', cms)).x, (await box('tm-bar', cms)).y); await p.waitForTimeout(100);
  await p.keyboard.down('Control'); await p.mouse.click((await box('tm-bar', pt)).x, (await box('tm-bar', pt)).y); await p.keyboard.up('Control'); await p.waitForTimeout(150);
  const cb = await box('tm-bar', cms), lena = await box('tm-person', 'tm:lena berg');
  await p.mouse.move(cb.x, cb.y); await p.mouse.down(); await p.mouse.move(cb.x + 4, cb.y + 8, { steps: 3 }); await p.mouse.move(cb.x, lena.y, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(250);
  console.log('two selected dragged to Lena:', await who('CMS & integrations'), '/', await who('Page templates'));
  if (await who('CMS & integrations') !== 'Lena Berg' || await who('Page templates') !== 'Lena Berg') fail('multi drag');

  // the people added here travel in links
  const trip = await p.evaluate(() => { const back = linkToState('#' + planToLink(state)); return JSON.stringify(back.settings.teamPeople); });
  console.log('teamPeople after a link round trip:', trip);
  const llm = await p.evaluate(() => { const st = linkToState('#plan=' + "{'title':'T','items':[{'name':'A','items':[{'name':'X','start':'2027-01-04','end':'2027-01-08','owner':'Ana'}]}]}" + "&style=view:team,teamPeople:['Nina_Patel','Rui_Costa']"); return JSON.stringify(st.settings.teamPeople) + ' ' + st.settings.view; });
  console.log('the llms.txt example:', llm);
  if (!llm.includes('Rui Costa') || !llm.endsWith('team')) fail('llms example');
  if (!trip.includes('Nina Patel')) fail('link');
  await clear();
  await p.screenshot({ path: OUT + '/team-after.png', clip: { x: 300, y: 120, width: 860, height: 640 } });

  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
