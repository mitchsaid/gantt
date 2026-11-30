// Feedback button and form (kinds, optional email, opt-in plan link, sent to Web3Forms), and unmet= on AI links:
// counted once in GoatCounter, shown to the visitor, and never breaking the plan
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const must = (ok, msg) => { if (!ok) throw new Error(msg); };
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { window.__gc = []; window.goatcounter = { count: o => window.__gc.push(o) }; });
  const sent = [];
  let fail = false;
  await ctx.route('https://api.web3forms.com/**', async r => {
    sent.push(JSON.parse(r.request().postData()));
    await r.fulfill({ status: fail ? 500 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ success: !fail }) });
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push('ERR ' + e.message));
  const events = () => p.evaluate(() => window.__gc.map(c => c.path));
  await p.goto('http://localhost:8765/'); await p.waitForTimeout(900);
  await p.evaluate(() => { const c = document.querySelector('.guide-card .fb-x, [data-guide="close"]'); if (c) c.click(); });
  must(await p.isVisible('#btn-feedback'), 'feedback button shows off the live site');
  await p.screenshot({ path: 'fb-topbar.png', clip: { x: 0, y: 0, width: 500, height: 52 } });
  await p.click('#btn-feedback'); await p.waitForTimeout(150);
  must(await p.isVisible('.fb-sheet'), 'form opens');
  must(await p.isDisabled('[data-fb="send"]'), 'Send waits for a message');
  must(!(await p.isChecked('.fb-plan input')), 'plan link is off by default');
  await p.click('.fb-kind:has(input[value="bug"])');
  await p.keyboard.type('Export cuts off the last row');
  await p.fill('.fb-email', 'not-an-email');
  await p.screenshot({ path: 'fb-form-desk.png' });
  await p.click('[data-fb="send"]'); await p.waitForTimeout(150);
  must(await p.isVisible('.fb-err') && sent.length === 0, 'bad email is caught before sending');
  await p.fill('.fb-email', 'a@b.co');
  fail = true; await p.click('[data-fb="send"]'); await p.waitForTimeout(400);
  must(await p.isVisible('.fb-err') && await p.isVisible('.fb-text'), 'a failed send keeps the message: ' + await p.textContent('.fb-err'));
  fail = false; await p.click('[data-fb="send"]'); await p.waitForTimeout(400);
  must(await p.isVisible('.fb-thanks'), 'thanks shown');
  await p.screenshot({ path: 'fb-thanks.png' });
  const m = sent[sent.length - 1];
  must(m.kind === 'bug' && m.message === 'Export cuts off the last row' && m.email === 'a@b.co' && !m.plan_link, 'payload without plan link: ' + JSON.stringify(m));
  await p.click('.fb-thanks .btn'); must(!(await p.isVisible('.fb-sheet')), 'Close closes');
  // with the plan link
  await p.click('#btn-feedback'); await p.click('.fb-kind:has(input[value="idea"])'); await p.keyboard.type('Swimlanes please');
  await p.check('.fb-plan input'); await p.click('[data-fb="send"]'); await p.waitForTimeout(400);
  const m2 = sent[sent.length - 1];
  must(/#via=share&plan=/.test(m2.plan_link || '') && !m2.email, 'opt-in plan link sent: ' + JSON.stringify(m2).slice(0, 200));
  const ev = await events();
  must(ev.includes('feedback-sent-bug') && ev.includes('feedback-sent-idea') && !ev.some(e => /Export cuts|Swimlanes/.test(e)), 'only counts reach GoatCounter: ' + ev);
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  must(!(await p.isVisible('.fb-sheet')), 'Esc closes');

  // unmet= at the end of an AI link, after the style part
  const plan = "{'title':'Launch','items':[{'name':'Build','start':'2027-01-04','end':'2027-01-15'},{'name':'Ship','milestone':true,'date':'2027-01-20'}]}";
  const q = await ctx.newPage(); q.on('pageerror', e => errs.push('ERR ' + e.message));
  await q.goto('http://localhost:8765/#plan=' + plan + '&style=view:gantt&unmet=gantt_dependency_arrows%3B_cost_per_task'); await q.waitForTimeout(1200);
  let st = await q.evaluate(() => ({ title: state.settings.title, n: state.rows.length, hash: location.hash, ev: window.__gc.map(c => c.path) }));
  console.log('unmet at end:', JSON.stringify(st));
  must(st.title === 'Launch' && st.n === 2, 'plan opens with unmet after it');
  must(st.ev.includes('unmet') && st.ev.includes('unmet: gantt dependency arrows; cost per task'), 'unmet counted');
  must(await q.isVisible('.unmet-note') && /gantt dependency arrows/.test(await q.textContent('.unmet-note q')), 'note shown');
  await q.screenshot({ path: 'unmet-desk.png' });
  await q.click('[data-unmet="more"]'); await q.waitForTimeout(150);
  must(/gantt dependency arrows/.test(await q.inputValue('.fb-text')) && await q.isChecked('input[value="idea"]'), 'Tell us more prefills the form');
  await q.keyboard.press('Escape');
  // same link again: not counted twice; unmet before plan, and alone
  await q.evaluate(p => { location.hash = '#unmet=gantt_dependency_arrows%3B_cost_per_task&plan=' + p; }, plan); await q.waitForTimeout(800);
  st = await q.evaluate(() => ({ n: state.rows.length, ev: window.__gc.map(c => c.path) }));
  must(st.ev.filter(e => e === 'unmet').length === 1, 'counted once per browser');
  await q.evaluate(() => { location.hash = '#unmet=embedded_images'; }); await q.waitForTimeout(500);
  st = await q.evaluate(() => ({ n: state.rows.length, hash: location.hash, ev: window.__gc.map(c => c.path) }));
  must(st.ev.includes('unmet: embedded images') && st.n === 2 && st.hash === '', 'unmet alone is counted and cleared: ' + JSON.stringify(st));

  const ph = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ph.addInitScript(() => { window.goatcounter = { count: () => {} }; });
  const r = await ph.newPage(); r.on('pageerror', e => errs.push('ERR ' + e.message));
  await r.goto('http://localhost:8765/#plan=' + plan + '&unmet=swimlanes_by_department'); await r.waitForTimeout(1200);
  must(await r.isVisible('.unmet-note'), 'note on phone');
  await r.screenshot({ path: 'unmet-mob.png' });
  await r.click('.unmet-note .fb-x'); await r.click('#btn-feedback'); await r.waitForTimeout(150);
  await r.screenshot({ path: 'fb-form-mob.png' });
  const box = await r.$eval('.fb-sheet', el => { const b = el.getBoundingClientRect(); return [b.left, b.right, b.bottom]; });
  must(box[0] >= 0 && box[1] <= 390 && box[2] <= 844, 'form fits the phone: ' + box);
  must(!errs.length, errs.join('\n'));
  console.log('ok');
  await b.close();
})().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
