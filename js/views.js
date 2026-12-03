// ---------------------------------------------------------------- other views of the plan: Roadmap, Status, Team
// The same plan drawn three more ways. Each is a scene like the Gantt's (rect / line / text / diamond items), so the screen, PNG,
// PDF and PowerPoint exports all agree, and buildScene (core.js) hands over to buildViewScene when settings.view isn't 'gantt'.
//   Roadmap: the plan's top-level items (areas) as cards in columns that are windows of time: calendar quarters, or named ranges
//            of the plan's own (settings.rmRanges). A card sits in the column its start falls in; dragging it to another column moves
//            its dates (and everything inside it) into that window. The dates are the only truth: the roadmap groups them.
//   Status:  one line per area: health (its status), progress, schedule against the baseline or the date, what happens in the next
//            two weeks (row.nextSteps, or read off the plan) and risks (row.risks).
//   Team:    people down the side, weeks across, each person's tasks as bars; clashes (two tasks at once) and free weeks marked.
// Interactions live in app.js (the “views” section). Loaded after link.js and before app.js.

const VIEWS = ['gantt', 'roadmap', 'status', 'team'];
const VIEW_NAMES = { gantt: 'Gantt', roadmap: 'Roadmap', status: 'Status', team: 'Team' };
const viewOf = S => (S && VIEWS.includes(S.view) ? S.view : 'gantt');
/** the day the plan is read at: the date marker's date if one was set, else today */
const viewRefDay = S => (S && S.todayDate != null ? S.todayDate : todayDay());
const NEXT_DAYS = 14; // "next 2 weeks"
/** the roadmap's named date ranges, valid ones only */
const rmRangesOf = S => (S && S.rmColumns === 'custom' && Array.isArray(S.rmRanges) ? S.rmRanges : []).filter(r => r && Number.isFinite(r.from) && Number.isFinite(r.to) && r.to >= r.from);
/**
 * The roadmap's columns, each a window of days [a, b]: the plan's named ranges (plus “Outside the ranges” when a card starts in
 * none), or calendar quarters from the first card's start to the last one's end (half-years past eight quarters).
 */
function roadmapColumns(S, cards) {
  const ranges = rmRangesOf(S);
  if (ranges.length) {
    const cols = ranges.map((r, i) => ({ id: 'r' + i, name: r.name || `Range ${i + 1}`, a: r.from, b: r.to, sub: fmtDate(r.from) + ' – ' + fmtDate(r.to) }));
    if (cards.some(n => !cols.some(c => n.start >= c.a && n.start <= c.b))) cols.push({ id: 'out', name: 'Outside the ranges', a: null, b: null, sub: 'starts in none of them' });
    return cols;
  }
  const ref = viewRefDay(S), lo = cards.length ? Math.min(...cards.map(n => n.start)) : ref, hi = cards.length ? Math.max(...cards.map(n => n.end)) : ref;
  const qOf = d => { const [y, m] = ymd(d); return y * 4 + Math.floor(m / 3); };
  let q0 = qOf(lo), step = 1;
  const q1 = qOf(hi);
  if (q1 - q0 + 1 > 8) { step = 2; q0 -= q0 % 2; }
  const cols = [];
  for (let q = q0; q <= q1 && cols.length < 10; q += step) {
    const y = Math.floor(q / 4), m = (q % 4) * 3;
    cols.push({ id: 'q' + q, name: step === 1 ? `Q${q % 4 + 1} ${y}` : `H${m < 6 ? 1 : 2} ${y}`, a: toDay(y, m, 1), b: toDay(y, m + 3 * step, 1) - 1, sub: `${MONTHS[m]} – ${MONTHS[(m + 3 * step - 1) % 12]}` });
  }
  return cols;
}
/** the column a card sits in: the one its start falls in */
const columnOf = (n, cols) => cols.find(c => c.a != null && n.start >= c.a && n.start <= c.b) || cols.find(c => c.id === 'out') || cols[0];
/** days to move a card from one column into another: as far into the new window as it was into the old one, within the window */
function shiftInto(n, from, to) {
  if (!to || to.a == null || (from && from.id === to.id)) return 0;
  const off = from && from.a != null ? Math.max(0, n.start - from.a) : 0;
  return Math.min(to.a + off, to.b) - n.start;
}
/** the items under a top-level item, all levels */
const descendants = (info, n) => info.slice(n.i + 1, n.i + 1 + countBelow(info, n));
function countBelow(info, n) { let k = 0; for (let j = n.i + 1; j < info.length && info[j].level > n.level; j++) k++; return k; }
/** an item's owners: its own, else everyone working inside it, in order of appearance */
function ownersOf(info, n) {
  const own = splitNames(n.row.assignee);
  if (own.length) return own;
  const seen = new Set(), out = [];
  descendants(info, n).forEach(c => splitNames(c.row.assignee).forEach(x => { const k = x.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(x); } }));
  return out;
}
const ownerLine = names => (names.length <= 2 ? names.join(', ') : `${names[0]}, ${names[1]} +${names.length - 2}`);
/** risks or next steps typed as "a; b" (or on separate lines) read as separate points */
const pointsOf = s => String(s || '').split(/\s*(?:;|\n)\s*/).map(x => x.trim()).filter(Boolean);

/** text broken into at most maxLines lines of maxW, the last one cut with … if there is more */
function wrapText(text, maxW, size, weight, font, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
  let i = 0;
  while (i < words.length && lines.length < maxLines) {
    if (lines.length === maxLines - 1) { lines.push(fitText(words.slice(i).join(' '), maxW, size, weight, font)); break; }
    let cur = words[i++];
    while (i < words.length && measureText(cur + ' ' + words[i], size, weight, font) <= maxW) cur += ' ' + words[i++];
    lines.push(measureText(cur, size, weight, font) > maxW ? fitText(cur, maxW, size, weight, font) : cur);
  }
  return lines;
}

/** each view's text size, one setting: settings.rmText / stText / tmText. 'chart' is Auto: the Gantt's size (12 pt unless the Gantt's
 *  is set by hand), shrunk with the spacing until the view fits when the canvas height is fixed. A number is that size in pt, exactly,
 *  never shrunk. (rmFit / stFit / tmFit were a separate switch for the shrinking; sanitize folds them into Auto.) */
const ST_COLS = [['health', 'Health', 'Health'], ['progress', 'Progress', 'Progress'], ['schedule', 'Schedule', 'Schedule'], ['next', 'Next 2 weeks', 'Next 2 wks'], ['risks', 'Risks & issues', 'Risks']]; // Status columns that can be hidden
const VIEW_KEY = { roadmap: 'rm', status: 'st', team: 'tm' };
const viewTextPt = (S, v) => { const t = S[(VIEW_KEY[v] || 'rm') + 'Text']; return t != null && t !== 'chart' && +t > 0 ? clamp(+t, 5, 48) : null; };
const viewFits = (S, v) => !viewTextPt(S, v); // Auto text shrinks to fit a fixed canvas; a size set by hand doesn't
/** the text size a view starts from, in px (before any shrinking to fit) */
function viewBaseFs(S, v) {
  const own = viewTextPt(S, v);
  if (own) return Math.round(own * 96 / 72 * 2) / 2;
  return !S.textAuto && +S.textPt > 0 ? Math.round(clamp(+S.textPt, 5, 48) * 96 / 72 * 2) / 2 : 16;
}
/** what every view shares: colours, sizes, the title, and the finished scene */
function viewFrame(state, opts, sub) {
  const S = state.settings, font = S.font, live = opts.k != null; // the screen passes k; exports don't
  DATE_FORMAT = { f: S.dateFormat || 'text', o: S.dateOrder || 'dmy' };
  useStatuses(S.statuses);
  const info = derive(state.rows);
  markChanges(info);
  const cv = canvasOf(S), W = Math.round(cv.w * PX_PER_IN), pad = 40;
  const lightText = S.textMode === 'light' || (S.textMode === 'auto' && !S.bgTransparent && luminance(S.bg) < 0.22);
  const surface = S.bgTransparent ? (lightText ? '#111827' : '#ffffff') : S.bg;
  const text = lightText ? '#f8fafc' : '#0f172a';
  const f = {
    S, font, live, info, cv, W, pad, lightText, surface, text,
    muted: mix(text, surface, 0.42), faint: mix(text, surface, 0.62), grid: mix(text, surface, 0.9), gridStrong: mix(text, surface, 0.8), tint: mix(text, surface, 0.955),
    palette: paletteOf(S).colors,
    fs: Math.max(7, Math.round(viewBaseFs(S, viewOf(S)) * (opts.fsK || 1) * 2) / 2),
    items: [], outlines: [], sel: new Set(opts.selSet || (opts.sel ? [opts.sel] : [])),
    ref: viewRefDay(S), shownTitle: '',
  };
  f.M = (t, size, weight) => measureText(t, size, weight, font);
  f.nameOf = n => applyCase(n.row.name || 'Untitled', S.textCase);
  f.colorOf = n => rowBaseColor(info, n, f.palette);
  f.radius = h => (S.corners === 'square' ? Math.min(3, h / 2) : S.corners === 'pill' ? h / 2 : Math.min(6, h / 2));
  const items = f.items;
  let y = pad;
  if (S.showTitle && (S.title || S.titleAuto)) {
    const tsz = Math.round(28 * f.fs / 16 * (+S.titleScale || 1));
    const head = S.titleAuto ? autoHeadline(state).main : S.title;
    const chip = STATUS[S.projectStatus] ? { dot: STATUS[S.projectStatus][1], label: 'Status: ' + STATUS[S.projectStatus][0] } : null;
    const cs = Math.round(clamp(tsz * 0.42, 11, 16) * 2) / 2, chipW = chip ? Math.round(cs * 1.6) + Math.round(cs * 0.6) + 7 + f.M(chip.label, cs, 600) : 0;
    const tt = fitText(head, W - 2 * pad - (chip ? chipW + 24 : 0), tsz, 700, font);
    f.shownTitle = tt;
    items.push({ t: 'text', x: pad, y: y + tsz * 0.53, text: tt, size: tsz, weight: 700, fill: text, anchor: 'start' });
    items.push({ t: 'rect', x: pad - 6, y: y - 6, w: f.M(tt, tsz, 700) + 12, h: tsz * 1.45, hit: true, role: 'title' });
    if (chip) {
      const chH = Math.round(cs * 2), px = Math.round(cs * 0.8), dd = Math.round(cs * 0.6), cy = y + tsz * 0.53, cx = W - pad - chipW;
      items.push({ t: 'rect', x: cx, y: cy - chH / 2, w: chipW, h: chH, r: S.corners === 'square' ? 4 : chH / 2, fill: mix(chip.dot, surface, 0.9) });
      items.push({ t: 'rect', x: cx + px, y: cy - dd / 2, w: dd, h: dd, r: dd / 2, fill: chip.dot });
      items.push({ t: 'text', x: cx + px + dd + 7, y: cy, text: chip.label, size: cs, weight: 600, fill: text, anchor: 'start' });
    }
    y += tsz * 1.3;
    if (sub) { const ss = Math.round(f.fs * 0.95 * 2) / 2; items.push({ t: 'text', x: pad, y: y + ss * 0.6, text: fitText(sub, W - 2 * pad, ss, 500, font), size: ss, weight: 500, fill: f.muted, anchor: 'start' }); y += ss * 1.4; }
    y += Math.round(f.fs * 1.2);
  }
  f.y = y;
  f.finish = (bottom, extra) => {
    // the canvas holds the view when its height is fixed; otherwise the height follows the view
    const fixedPx = S.fit === 'fixed' ? Math.round(cv.h * PX_PER_IN) : null;
    const needH = Math.max(Math.ceil(bottom + pad), 200), H = Math.max(needH, fixedPx || 0);
    if (!S.bgTransparent) items.unshift({ t: 'rect', x: 0, y: 0, w: W, h: H, r: 0, fill: S.bg, role: 'bg' });
    return Object.assign({
      view: viewOf(S), k: opts.k || 1, touch: !!opts.touch, w: W, h: H, items, outlines: f.outlines, exec: false, title: f.shownTitle, info, font,
      transparent: S.bgTransparent, lightText, pad, fs: f.fs, hs2: Math.round(f.fs * 0.84 * 2) / 2, canvas: cv, fixedPx, needH, fits: !fixedPx || needH <= fixedPx + 1, fsK: opts.fsK || 1,
      ppd: 1, range: [0, 0], cidx: {}, markerX: null, marker: null, rowH: 0, x0: pad,
    }, extra || {});
  };
  /** a selection ring (screen only) around a box */
  f.ring = (x, y2, w, h, r) => { items.push(...ringItems({ x: x - 3, y: y2 - 3, w: w + 6, h: h + 6, r: r + 3 }, SEL_RING, 2)); };
  /** a status disc, ringed in the background so it reads on anything; an empty ring when there is none */
  f.dot = (cx, cy, r, code) => {
    if (code && STATUS[code]) { items.push({ t: 'rect', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, r, fill: STATUS[code][1] }); return; }
    items.push({ t: 'rect', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, r, fill: f.gridStrong });
    items.push({ t: 'rect', x: cx - r + 2, y: cy - r + 2, w: 2 * r - 4, h: 2 * r - 4, r: r - 2, fill: surface });
  };
  f.empty = (msg, y0) => { items.push({ t: 'text', x: W / 2, y: y0 + 40, text: msg, size: f.fs, weight: 500, fill: f.muted, anchor: 'middle' }); return y0 + 80; };
  return f;
}

function buildViewScene(state, opts) {
  opts = opts || {};
  const S = state.settings, v = viewOf(S), one = o => buildViewSceneAt(state, o);
  const s = one(opts);
  if (s.fits || !viewFits(S, v)) return s;
  // Auto text on a fixed canvas: everything scaled down together (text, rows, cards) until it fits, down to text of about 6 pt
  const at = k => one(Object.assign({}, opts, { fsK: k })), lo0 = Math.max(0.2, 8 / s.fs);
  let best = at(lo0);
  if (!best.fits) return best;
  let lo = lo0, hi = 1;
  for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2, t = at(m); if (t.fits) { best = t; lo = m; } else hi = m; }
  return best;
}
function buildViewSceneAt(state, opts) {
  const v = viewOf(state.settings);
  if (v === 'roadmap') return roadmapScene(state, opts);
  if (v === 'status') return statusScene(state, opts);
  return teamScene(state, opts);
}

// ---------------------------------------------------------------- Roadmap
function roadmapScene(state, opts) {
  const S0 = state.settings, f = viewFrame(state, opts, rmRangesOf(S0).length ? 'Roadmap' : 'Roadmap by quarter');
  const { S, info, items, W, pad, fs, M, font, text, muted, faint, surface } = f;
  const cards = info.filter(n => n.level === 0 && !n.milestone);
  if (!cards.length) return f.finish(f.empty('Add areas to the plan to see them on the roadmap', f.y));
  const colDefs = roadmapColumns(S, cards), nc = colDefs.length;
  const gap = nc > 5 ? 10 : 16, colW = (W - 2 * pad - (nc - 1) * gap) / nc, inset = nc > 5 ? 8 : 12, cardW = colW - 2 * inset;
  const drag = opts.rm || null; // { id, col, index, dx, dy } while a card is dragged
  const headS = Math.round(fs * 1.05 * 2) / 2, subS = Math.round(fs * 0.8 * 2) / 2, headH = Math.round(fs * 3.6);
  const nameS = Math.round(fs * 1.02 * 2) / 2, lineS = Math.round(fs * 0.88 * 2) / 2, cp = Math.round(fs * 0.85);
  const showTasks = S.rmTasks !== false, showOwners = S.rmOwners !== false, showStatus = S.rmStatus !== false, showProg = !!S.rmProgress;
  /** a card's contents, measured: draw(x, y, ghost) puts it on the chart */
  const layout = n => {
    const stripe = 5, tx = cp + stripe, tw = cardW - tx - cp - (showStatus && n.stat ? 18 : 0);
    const name = wrapText(f.nameOf(n), tw, nameS, 700, font, 3);
    const owners = showOwners ? ownersOf(info, n) : [];
    const dates = S.rmDates !== false ? `${fmtDate(n.start)} – ${fmtDate(n.end)}` : '';
    const kids = showTasks ? n.kids.map(k => info[k]) : [], maxK = 5, shownK = kids.length > maxK ? kids.slice(0, maxK - 1) : kids;
    const prog = showProg && n.progress != null ? Math.round(n.progress) : null;
    const nameLH = Math.round(nameS * 1.3), lineLH = Math.round(lineS * 1.55);
    const adds = f.live && f.sel.has(n.row.id) && !(drag && drag.id === n.row.id); // the selected card takes a new task
    let h = cp + name.length * nameLH;
    if (owners.length) h += lineLH;
    if (dates) h += lineLH;
    if (kids.length) h += 6 + (shownK.length + (kids.length > shownK.length ? 1 : 0)) * lineLH;
    if (prog != null) h += Math.round(fs * 0.875);
    if (adds) h += (kids.length ? 0 : 6) + lineLH;
    h += cp;
    const draw = (x, y, ghost) => {
      const out = [], hits = [], col = f.colorOf(n), r = Math.min(10, f.radius(40) + 2);
      if (ghost) out.push({ t: 'rect', x: x + 2, y: y + 5, w: cardW, h, r, fill: '#0f172a', opacity: 0.12 });
      out.push({ t: 'rect', x, y, w: cardW, h, r, fill: f.lightText ? mix(surface, '#ffffff', 0.06) : '#ffffff', stroke: mix(text, surface, 0.86), sw: 1 });
      out.push({ t: 'rect', x: x + 1, y: y + 1, w: stripe + 4, h: h - 2, r: Math.max(2, r - 1), fill: col });
      out.push({ t: 'rect', x: x + stripe + 1, y: y + 1, w: 6, h: h - 2, r: 0, fill: f.lightText ? mix(surface, '#ffffff', 0.06) : '#ffffff' });
      let cy = y + cp;
      name.forEach(l => { out.push({ t: 'text', x: x + tx, y: cy + nameLH / 2, text: l, size: nameS, weight: 700, fill: text, anchor: 'start' }); cy += nameLH; });
      if (showStatus && n.stat) { const rr = Math.round(fs * 0.36); out.push({ t: 'rect', x: x + cardW - cp - 2 * rr, y: y + cp + nameLH / 2 - rr, w: 2 * rr, h: 2 * rr, r: rr, fill: STATUS[n.stat][1] }); }
      if (dates) { out.push({ t: 'text', x: x + tx, y: cy + lineLH / 2, text: fitText(dates, cardW - tx - cp, lineS, 600, font), size: lineS, weight: 600, fill: muted, anchor: 'start' }); cy += lineLH; }
      if (owners.length) { out.push({ t: 'text', x: x + tx, y: cy + lineLH / 2, text: fitText(ownerLine(owners), cardW - tx - cp, lineS, 500, font), size: lineS, weight: 500, fill: muted, anchor: 'start' }); cy += lineLH; }
      if (kids.length) {
        cy += 6;
        shownK.forEach(c => {
          const my = cy + lineLH / 2;
          if (c.milestone) out.push({ t: 'diamond', cx: x + tx + 3.5, cy: my, r: 4.5, fill: mix(text, surface, 0.35) });
          else out.push({ t: 'rect', x: x + tx + 1, y: my - 2.5, w: 5, h: 5, r: 2.5, fill: mix(col, surface, 0.15) });
          out.push({ t: 'text', x: x + tx + 14, y: my, text: fitText(f.nameOf(c), cardW - tx - cp - 14, lineS, 500, font), size: lineS, weight: 500, fill: mix(text, surface, 0.2), anchor: 'start' });
          if (!ghost && f.sel.has(c.row.id)) out.push(...ringItems({ x: x + tx + 8, y: cy + 1, w: cardW - tx - cp - 4, h: lineLH - 2, r: 5 }, SEL_RING, 1.5));
          hits.push({ t: 'rect', x: x + tx + 8, y: cy, w: cardW - tx - cp - 8, h: lineLH, hit: true, role: 'rm-task', id: c.row.id });
          cy += lineLH;
        });
        if (kids.length > shownK.length) { out.push({ t: 'text', x: x + tx + 14, y: cy + lineLH / 2, text: `+${kids.length - shownK.length} more`, size: lineS, weight: 500, fill: faint, anchor: 'start' }); cy += lineLH; }
      }
      if (prog != null) {
        const bw = cardW - tx - cp - 40, by = cy + 5;
        out.push({ t: 'rect', x: x + tx, y: by, w: bw, h: 5, r: 2.5, fill: mix(text, surface, 0.9) });
        if (prog > 0) out.push({ t: 'rect', x: x + tx, y: by, w: Math.max(5, bw * prog / 100), h: 5, r: 2.5, fill: col });
        out.push({ t: 'text', x: x + cardW - cp, y: by + 2.5, text: prog + '%', size: lineS - 1, weight: 600, fill: muted, anchor: 'end' });
        cy += Math.round(fs * 0.875);
      }
      if (adds) {
        if (!kids.length) cy += 6;
        out.push({ t: 'text', x: x + tx + 14, y: cy + lineLH / 2, text: '+ Add task', size: lineS, weight: 600, fill: SEL_RING, anchor: 'start', ui: true });
        hits.push({ t: 'rect', x: x + tx + 8, y: cy, w: f.M('+ Add task', lineS, 600) + 14, h: lineLH, hit: true, role: 'rm-addtask', id: n.row.id });
        cy += lineLH;
      }
      if (ghost) out.forEach(it => { it.ui = true; });
      items.push(...out);
      return { x, y, w: cardW, h, r, hits: ghost ? [] : hits };
    };
    return { n, h, draw };
  };
  const cols = colDefs.map((c, k) => Object.assign({}, c, { x: pad + k * (colW + gap), list: [] }));
  cards.forEach(n => columnOf(n, cols).list.push(layout(n)));
  // while dragging, the card leaves its column and a gap opens where it would land
  let dragged = null;
  if (drag) cols.forEach(c => { const i = c.list.findIndex(L => L.n.row.id === drag.id); if (i >= 0) dragged = c.list.splice(i, 1)[0]; });
  const top = f.y, cardGap = Math.max(4, Math.round(fs * 0.625));
  let bottom = top + headH + 40;
  const geo = [];
  cols.forEach(c => {
    let y = top + headH;
    const g = { id: c.id, name: c.name, a: c.a, b: c.b, x: c.x, w: colW, y0: top, cards: [] };
    const hole = dragged && drag.col === c.id ? clamp(drag.index, 0, c.list.length) : -1;
    c.list.forEach((L, i) => {
      if (i === hole) { g.hole = y; y += dragged.h + cardGap; }
      g.cards.push({ id: L.n.row.id, y, h: L.h, L });
      y += L.h + cardGap;
    });
    if (hole === c.list.length) { g.hole = y; y += dragged.h + cardGap; }
    g.y1 = y;
    bottom = Math.max(bottom, y + inset - cardGap + (f.live ? Math.round(fs * 2.2) : 0));
    geo.push(g);
  });
  const colBottom = Math.max(bottom, top + headH + 90);
  geo.forEach((g, k) => {
    const c = cols[k];
    items.push({ t: 'rect', x: g.x, y: top, w: colW, h: colBottom - top, r: 12, fill: f.tint });
    const now = c.a != null && f.ref >= c.a && f.ref <= c.b, hy = top + headH * 0.36, label = fitText(c.name, colW - 2 * inset - 30, headS, 700, font);
    items.push({ t: 'text', x: g.x + inset + 2, y: hy, text: label, size: headS, weight: 700, fill: now ? mix(SEL_RING, text, 0.2) : text, anchor: 'start' });
    items.push({ t: 'text', x: g.x + inset + 2 + M(label, headS, 700) + 8, y: hy, text: String(c.list.length + (dragged && drag.col === c.id ? 1 : 0)), size: Math.round(headS * 0.85), weight: 600, fill: faint, anchor: 'start' });
    items.push({ t: 'text', x: g.x + inset + 2, y: top + headH * 0.7, text: fitText(c.sub + (now ? ' · now' : ''), colW - 2 * inset - 4, subS, 500, font), size: subS, weight: 500, fill: muted, anchor: 'start' });
    if (g.hole != null) items.push({ t: 'rect', x: g.x + inset, y: g.hole, w: cardW, h: dragged.h, r: 10, fill: SEL_RING, opacity: 0.08, stroke: SEL_RING, sw: 1.5, ui: true });
    if (!g.cards.length && g.hole == null && f.live) items.push({ t: 'text', x: g.x + colW / 2, y: top + headH + 34, text: 'Drag cards here', size: Math.round(fs * 0.9), weight: 500, fill: faint, anchor: 'middle', ui: true });
    g.cards.forEach(cd => {
      const b = cd.L.draw(g.x + inset, cd.y);
      if (f.sel.has(cd.id)) f.ring(b.x, b.y, b.w, b.h, b.r);
      f.outlines.push({ id: cd.id, kind: 'area', x: b.x - 3, y: b.y - 3, w: b.w + 6, h: b.h + 6, r: b.r + 3 });
      items.push({ t: 'rect', x: b.x, y: b.y, w: b.w, h: b.h, hit: true, role: 'rm-card', id: cd.id });
      items.push({ t: 'rect', x: b.x + 14, y: b.y + cp - 4, w: b.w - 28, h: Math.round(nameS * 1.3) + 8, hit: true, role: 'rm-name', id: cd.id });
      items.push(...b.hits);
      delete cd.L;
    });
    if (f.live && !drag) { // a new card at the foot of the column
      const ay = g.y1 - cardGap + 8, as = Math.round(fs * 0.9);
      items.push({ t: 'text', x: g.x + inset + 4, y: ay + as, text: '+ Add', size: as, weight: 600, fill: faint, anchor: 'start', ui: true });
      items.push({ t: 'rect', x: g.x + inset, y: ay, w: f.M('+ Add', as, 600) + 12, h: as * 2, hit: true, role: 'rm-add', id: 'col:' + g.id });
    }
    items.push({ t: 'rect', x: g.x, y: top, w: colW, h: headH, hit: true, role: 'rm-col', id: 'col:' + g.id });
  });
  if (dragged) dragged.draw(drag.x0 + drag.dx, drag.y0 + drag.dy, true);
  return f.finish(colBottom, { rm: { cols: geo, top, headH, cardW, inset } });
}

// ---------------------------------------------------------------- Status
/** how an area stands against time: against its baseline when there is one, else against the date it is read at */
function scheduleOf(n, ref) {
  const done = n.progress != null && n.progress >= 99.5;
  if (n.bs != null && !n.milestone) {
    const slip = n.end - n.be;
    if (slip > 0) return { tone: slip > 7 ? 'red' : 'amber', main: `${spanWords(slip)} late`, sub: `Ends ${fmtDate(n.end)}, was ${fmtDate(n.be)}` };
    if (slip < 0) return { tone: 'green', main: `${spanWords(slip)} early`, sub: `Ends ${fmtDate(n.end)}` };
  }
  if (done) return { tone: 'green', main: 'Done', sub: `Ended ${fmtDate(n.end)}` };
  if (n.end < ref) return { tone: 'red', main: `Overdue ${spanWords(ref - n.end)}`, sub: `Was due ${fmtDate(n.end)}` };
  if (n.start > ref) return { tone: null, main: 'Not started', sub: `Starts ${fmtDate(n.start)}` };
  if (n.progress != null && !n.milestone) { // behind if well short of the share of its time already gone
    const expect = clamp((ref + 0.5 - n.start) / (n.end + 1 - n.start), 0, 1) * 100;
    if (expect - n.progress >= 20) return { tone: 'amber', main: 'Behind plan', sub: `${Math.round(n.progress)}% done, ${Math.round(expect)}% of time gone` };
  }
  return { tone: 'green', main: n.bs != null ? 'On baseline' : 'On schedule', sub: `Ends ${fmtDate(n.end)}` };
}
const TONE = { green: '#1f9d55', amber: '#b45309', red: '#d92d20' };
/** what happens in an area over the next two weeks, read off the plan: work under way or starting, and milestones */
function autoNextSteps(info, n, ref) {
  const end = ref + NEXT_DAYS - 1;
  const list = descendants(info, n).filter(c => !c.hasKids && c.start <= end && c.end >= ref && !(c.progress != null && c.progress >= 100 && !c.milestone));
  if (!n.hasKids && n.start <= end && n.end >= ref) list.push(n);
  return list.map(c => (c.milestone ? `${c.row.name || 'Untitled'} (${fmtDate(c.start)})` : c.row.name || 'Untitled'));
}
function statusScene(state, opts) {
  const S0 = state.settings;
  const f = viewFrame(state, opts, `Status update · ${fmtDate(viewRefDay(S0), { f: 'textY', o: S0.dateOrder || 'dmy' })}`);
  const { S, info, items, W, pad, fs, M, font, text, muted, faint, surface, live } = f;
  const rows = info.filter(n => n.level === 0 && !n.milestone);
  if (!rows.length) return f.finish(f.empty('Add areas to the plan to see their status', f.y));
  const tableW = W - 2 * pad;
  const off = new Set(Array.isArray(S.stHideCols) ? S.stHideCols : []); // columns left out (Design → Status update → Columns); Area always shows
  const COLS = [['name', 'Area', 0.2], ['health', 'Health', 0.115], ['progress', 'Progress', 0.135], ['schedule', 'Schedule', 0.14], ['next', 'Next 2 weeks', 0.205], ['risks', 'Risks & issues', 0.205]].filter(c => !off.has(c[0]));
  const share = COLS.reduce((t, c) => t + c[2], 0);
  let cx = pad;
  const C = {};
  COLS.forEach(([k, label, w]) => { const cw = COLS.length === 1 ? tableW : tableW * w / share; C[k] = { x: cx, w: cw, label }; cx += cw; });
  const cellPad = Math.max(4, Math.round(fs * 0.75)), lineS = Math.round(fs * 0.9 * 2) / 2, lineLH = Math.round(lineS * 1.45), nameS = Math.round(fs * 1.02 * 2) / 2, nameLH = Math.round(nameS * 1.3);
  let y = f.y;
  // the overall line: counts by status, and where the finish stands
  {
    const leaves = info.filter(n => !n.hasKids);
    const fin = leaves.length ? Math.max(...leaves.map(n => n.end)) : null, based = leaves.filter(n => n.bs != null);
    const counts = STATUS_ORDER.slice(1).map(id => [id, rows.filter(n => n.stat === id).length]).filter(x => x[1]);
    const ss = lineS, cy = y + ss * 0.7;
    let x = pad;
    counts.forEach(([id, k]) => {
      const r = Math.round(ss * 0.36);
      items.push({ t: 'rect', x, y: cy - r, w: 2 * r, h: 2 * r, r, fill: STATUS[id][1] });
      const t = `${k} ${STATUS[id][0].toLowerCase()}`;
      items.push({ t: 'text', x: x + 2 * r + 6, y: cy, text: t, size: ss, weight: 600, fill: text, anchor: 'start' });
      x += 2 * r + 6 + M(t, ss, 600) + 18;
    });
    if (fin != null) {
      const slip = based.length ? fin - Math.max(...based.map(n => n.be)) : 0;
      const t = `Finish ${fmtDate(fin)}${based.length ? (slip ? ` · ${spanWords(slip)} ${slip > 0 ? 'later' : 'earlier'} than baseline` : ' · on baseline') : ''}`;
      items.push({ t: 'text', x, y: cy, text: fitText(t, W - pad - x, ss, 500, font), size: ss, weight: 500, fill: muted, anchor: 'start' });
    }
    y += ss * 1.4 + 12;
  }
  // header
  const hs = Math.round(fs * 0.78 * 2) / 2, headH = Math.round(hs * 2.4);
  COLS.forEach(([k]) => items.push({ t: 'text', x: C[k].x + (k === 'name' ? cellPad + 6 : cellPad), y: y + headH / 2, text: C[k].label.toUpperCase(), size: hs, weight: 700, fill: muted, anchor: 'start' }));
  COLS.forEach(([k]) => items.push({ t: 'rect', x: C[k].x, y, w: C[k].w, h: headH, hit: true, role: 'st-head', id: 'col:' + k })); // click a heading: hide it, or show the others
  if (live && off.size) { // screen only: what is hidden, and a click brings it back
    const t = `+ ${off.size} hidden`, tw = M(t, hs, 700);
    items.push({ t: 'rect', x: W - pad - tw - 16, y: y + headH / 2 - hs, w: tw + 16, h: hs * 2, r: hs, fill: f.tint, ui: true });
    items.push({ t: 'text', x: W - pad - 8, y: y + headH / 2, text: t, size: hs, weight: 700, fill: muted, anchor: 'end', ui: true });
    items.push({ t: 'rect', x: W - pad - tw - 16, y, w: tw + 16, h: headH, hit: true, role: 'st-head', id: 'col:more' });
  }
  y += headH;
  items.push({ t: 'line', x1: pad, y1: y, x2: W - pad, y2: y, stroke: f.gridStrong, sw: 1.2 });
  const bullets = (list, x, w, top, max, color) => { // points, each wrapped, at most `max` lines in all
    let cy = top, used = 0;
    const many = list.length > 1;
    list.forEach((p, i) => {
      if (used >= max) return;
      const left = max - used, lines = wrapText(p, w - (many ? 12 : 0), lineS, 500, font, Math.min(left, 3));
      if (i === list.length - 1 || used + lines.length < max) {
        lines.forEach((l, j) => {
          if (many && j === 0) items.push({ t: 'rect', x, y: cy + lineLH / 2 - 2, w: 4, h: 4, r: 2, fill: color });
          items.push({ t: 'text', x: x + (many ? 12 : 0), y: cy + lineLH / 2, text: l, size: lineS, weight: 500, fill: color, anchor: 'start' });
          cy += lineLH;
        });
        used += lines.length;
      } else { items.push({ t: 'text', x: x + (many ? 12 : 0), y: cy + lineLH / 2, text: `+${list.length - i} more`, size: lineS, weight: 500, fill: faint, anchor: 'start' }); cy += lineLH; used = max; }
    });
    return cy - top;
  };
  const geo = [];
  rows.forEach((n, ri) => {
    const top = y + cellPad, id = n.row.id, col = f.colorOf(n);
    const out0 = items.length;
    // name and owners
    const name = wrapText(f.nameOf(n), C.name.w - cellPad - 18, nameS, 700, font, 2);
    let h = name.length * nameLH;
    name.forEach((l, i) => items.push({ t: 'text', x: C.name.x + cellPad + 6, y: top + i * nameLH + nameLH / 2, text: l, size: nameS, weight: 700, fill: text, anchor: 'start' }));
    if (S.stOwners !== false) { const own = ownersOf(info, n); if (own.length) { items.push({ t: 'text', x: C.name.x + cellPad + 6, y: top + h + lineLH / 2, text: fitText(ownerLine(own), C.name.w - cellPad - 18, lineS, 500, font), size: lineS, weight: 500, fill: muted, anchor: 'start' }); h += lineLH; } }
    // health
    const dr = Math.round(fs * 0.45), hy = top + nameLH / 2;
    if (C.health) {
    f.dot(C.health.x + cellPad + dr, hy, dr, n.stat);
    const hw = C.health.w - cellPad * 2 - 2 * dr - 8;
    if (n.stat) {
      items.push({ t: 'text', x: C.health.x + cellPad + 2 * dr + 8, y: hy, text: fitText(STATUS[n.stat][0], hw, lineS, 600, font), size: lineS, weight: 600, fill: text, anchor: 'start' });
      if (n.statRolled) { items.push({ t: 'text', x: C.health.x + cellPad + 2 * dr + 8, y: hy + lineLH, text: fitText('from its tasks', hw, lineS - 1.5, 500, font), size: lineS - 1.5, weight: 500, fill: faint, anchor: 'start' }); h = Math.max(h, nameLH / 2 + lineLH * 1.5); }
    } else items.push({ t: 'text', x: C.health.x + cellPad + 2 * dr + 8, y: hy, text: live ? 'Set…' : 'Not set', size: lineS, weight: 500, fill: faint, anchor: 'start' });
    }
    // progress
    if (!C.progress) { /* column hidden */ } else if (n.progress != null) {
      const p = Math.round(n.progress), pt = p + '%', tw = M('100%', lineS, 600), bw = C.progress.w - 2 * cellPad - tw - 8, by = hy - 3.5;
      items.push({ t: 'rect', x: C.progress.x + cellPad, y: by, w: bw, h: 7, r: 3.5, fill: mix(text, surface, 0.9) });
      if (p > 0) items.push({ t: 'rect', x: C.progress.x + cellPad, y: by, w: Math.max(7, bw * p / 100), h: 7, r: 3.5, fill: col });
      items.push({ t: 'text', x: C.progress.x + C.progress.w - cellPad, y: hy, text: pt, size: lineS, weight: 600, fill: text, anchor: 'end' });
    } else items.push({ t: 'text', x: C.progress.x + cellPad, y: hy, text: '—', size: lineS, weight: 500, fill: faint, anchor: 'start' });
    // schedule
    if (C.schedule) {
      const sc = scheduleOf(n, f.ref), sw = C.schedule.w - 2 * cellPad;
      items.push({ t: 'text', x: C.schedule.x + cellPad, y: hy, text: fitText(sc.main, sw, lineS, 600, font), size: lineS, weight: 600, fill: sc.tone ? mix(TONE[sc.tone], text, f.lightText ? 0 : 0.1) : muted, anchor: 'start' });
      items.push({ t: 'text', x: C.schedule.x + cellPad, y: hy + lineLH, text: fitText(sc.sub, sw, lineS - 1.5, 500, font), size: lineS - 1.5, weight: 500, fill: muted, anchor: 'start' });
      h = Math.max(h, nameLH / 2 + lineLH * 1.5);
    }
    // next two weeks: what was typed, else (unless switched off) what the plan says
    const typed = pointsOf(n.row.nextSteps), auto = !typed.length && S.stAuto !== false ? autoNextSteps(info, n, f.ref) : [];
    const ny = hy - lineLH / 2;
    if (!C.next) { /* column hidden */ } else if (typed.length) h = Math.max(h, bullets(typed, C.next.x + cellPad, C.next.w - 2 * cellPad, ny, 5, text) - (ny - top));
    else if (auto.length) h = Math.max(h, bullets(auto, C.next.x + cellPad, C.next.w - 2 * cellPad, ny, 4, muted) - (ny - top));
    else items.push({ t: 'text', x: C.next.x + cellPad, y: hy, text: live ? 'Add next steps…' : '—', size: lineS, weight: 500, fill: faint, anchor: 'start' });
    // risks
    const risks = pointsOf(n.row.risks);
    if (!C.risks) { /* column hidden */ } else if (risks.length) h = Math.max(h, bullets(risks, C.risks.x + cellPad, C.risks.w - 2 * cellPad, ny, 5, text) - (ny - top));
    else items.push({ t: 'text', x: C.risks.x + cellPad, y: hy, text: live ? 'Add risks…' : 'None noted', size: lineS, weight: 500, fill: faint, anchor: 'start' });
    const rowH = Math.ceil(h + 2 * cellPad);
    // the area's colour down the left edge, a stripe on every other row, hit areas for each editable cell
    items.splice(out0, 0, { t: 'rect', x: pad, y: y + 6, w: 4, h: rowH - 12, r: 2, fill: col });
    if (ri % 2 === 1) items.splice(out0, 0, { t: 'rect', x: pad, y, w: tableW, h: rowH, r: 0, fill: f.tint });
    if (f.sel.has(id)) f.ring(pad, y, tableW, rowH, 4);
    f.outlines.push({ id, kind: 'area', x: pad - 3, y: y - 3, w: tableW + 6, h: rowH + 6, r: 6 });
    [['name', 'st-name'], ['health', 'st-health'], ['progress', 'st-progress'], ['schedule', 'st-schedule'], ['next', 'st-next'], ['risks', 'st-risks']].filter(([k]) => C[k]).forEach(([k, role]) => items.push({ t: 'rect', x: C[k].x, y, w: C[k].w, h: rowH, hit: true, role, id }));
    geo.push({ id, y, h: rowH });
    y += rowH;
    items.push({ t: 'line', x1: pad, y1: y, x2: W - pad, y2: y, stroke: f.grid, sw: 1 });
  });
  const notes = [];
  if (live && C.next && S.stAuto !== false && rows.some(n => !pointsOf(n.row.nextSteps).length)) notes.push('Grey next steps are read from the plan’s dates; click one to write your own.'); // where the grey next steps come from
  if (notes.length) { // screen only
    y += 10;
    items.push({ t: 'text', x: pad, y: y + lineLH / 2, text: notes.join(' '), size: lineS - 1.5, weight: 500, fill: faint, anchor: 'start', ui: true });
    y += lineLH;
  }
  return f.finish(y, { st: { cols: C, rows: geo } });
}

// ---------------------------------------------------------------- Team
function teamScene(state, opts) {
  const f0 = { S: state.settings };
  const info0 = derive(state.rows), work0 = info0.filter(n => !n.hasKids && !n.milestone);
  let span = work0.length ? [mondayOf(Math.min(...work0.map(n => n.start))), Math.max(...work0.map(n => n.end))] : null;
  if (span && opts.teamSpan) span = [Math.min(span[0], opts.teamSpan[0]), Math.max(span[1], opts.teamSpan[1])]; // resizing: the weeks hold still
  const fmtOpt = { f: 'text', o: f0.S.dateOrder || 'dmy' };
  const f = viewFrame(state, opts, span ? `Team · who is on what, ${fmtDate(span[0], fmtOpt)} – ${fmtDate(span[1], fmtOpt)}` : 'Team');
  const { S, info, items, W, pad, fs, M, font, text, muted, faint, surface } = f;
  const work = info.filter(n => !n.hasKids && !n.milestone);
  if (!work.length) return f.finish(f.empty('Add tasks with owners to see who is on what', f.y));
  // people, in the order they first appear; then whoever has nothing assigned
  const lanes = [], byKey = new Map();
  work.forEach(n => {
    const names = splitNames(n.row.assignee);
    if (!names.length) names.push(null);
    names.forEach(nm => {
      const key = nm == null ? '' : nm.toLowerCase();
      if (!byKey.has(key)) { const l = { key, name: nm, tasks: [] }; byKey.set(key, l); if (nm != null) lanes.push(l); }
      byKey.get(key).tasks.push(n);
    });
  });
  // people added on the Team view who have nothing yet (settings.teamPeople): a row each, free all along, ready to be given tasks
  (Array.isArray(S.teamPeople) ? S.teamPeople : []).forEach(nm => { const key = String(nm).toLowerCase(); if (nm && !byKey.has(key)) { const l = { key, name: nm, tasks: [] }; byKey.set(key, l); lanes.push(l); } });
  if (byKey.has('')) lanes.push(byKey.get(''));
  const drag = opts.team || null; // { id, from, to, dy, y0 } while a bar is dragged to someone else
  const s0 = mondayOf(span[0]), e0 = span[1], weeks = Math.max(1, Math.ceil((e0 - s0 + 1) / 7));
  const nameS = Math.round(fs * 0.98 * 2) / 2, subS = Math.round(fs * 0.8 * 2) / 2, av = Math.round(fs * 1.9);
  const labelW = clamp(Math.max(...lanes.map(l => Math.max(M(l.name || 'Unassigned', nameS, 700), M('12 tasks · 10 free weeks', subS, 600)))) + av + 30, 170, W * 0.26);
  const gx = pad + labelW, gw = W - pad - gx, colW = gw / weeks, ppd = gw / (weeks * 7);
  const X = d => gx + (d - s0) * ppd;
  const barH = Math.round(fs * 1.75), vgap = Math.max(2, Math.round(fs * 0.375)), lanePad = Math.max(3, Math.round(fs * 0.625));
  let y = f.y;
  // the header: each week's Monday, thinned out when the weeks are narrow; months above
  const hs = Math.round(fs * 0.8 * 2) / 2, step = Math.max(1, Math.ceil((M('30 Sep', hs, 500) + 12) / colW));
  let lastM = -1;
  for (let w = 0; w < weeks; w++) {
    const d = s0 + w * 7, [yy, mm] = ymd(d);
    if (mm !== lastM) { items.push({ t: 'text', x: X(d) + 4, y: y + hs * 0.7, text: MONTHS[mm] + (w === 0 || mm === 0 ? ' ' + yy : ''), size: hs, weight: 700, fill: text, anchor: 'start' }); lastM = mm; }
    if (w % step === 0) items.push({ t: 'text', x: X(d) + 4, y: y + hs * 2.1, text: String(ymd(d)[2]), size: hs, weight: 500, fill: muted, anchor: 'start' });
  }
  y += hs * 2.9;
  const gridTop = y;
  items.push({ t: 'line', x1: pad, y1: y, x2: W - pad, y2: y, stroke: f.gridStrong, sw: 1.2 });
  const RED = '#d92d20', GREEN = '#1f9d55';
  const clashOn = S.teamClash !== false, freeOn = S.teamFree !== false;
  const geo = [], fg = []; // fg: the bars, drawn after the week lines so the lines run behind them
  const weekday = d => dow(d) < 5;
  let clashTotal = 0;
  lanes.forEach((l, li) => {
    // bars in sub-lanes: each takes the first one free by its start
    const subs = [], placed = [];
    l.tasks.slice().sort((a, b) => a.start - b.start || a.end - b.end).forEach(n => {
      if (drag && drag.id === n.row.id && drag.from === l.key && drag.to != null && drag.to !== l.key) return; // on its way to someone else
      let s = subs.findIndex(e => e < n.start);
      if (s < 0) { s = subs.length; subs.push(0); }
      subs[s] = n.end; placed.push({ n, s });
    });
    if (drag && drag.to === l.key && drag.from !== l.key) { const n = info.find(x => x.row.id === drag.id); if (n) placed.push({ n, s: subs.length, incoming: true }), subs.push(n.end); }
    const laneH = Math.max(1, subs.length) * (barH + vgap) - vgap + 2 * lanePad, top = y;
    if (li % 2 === 1) items.push({ t: 'rect', x: pad, y: top, w: W - 2 * pad, h: laneH, r: 0, fill: f.tint });
    // days with two or more tasks at once (weekdays), and weeks with nothing
    const count = new Map();
    l.tasks.forEach(n => { for (let d = n.start; d <= n.end; d++) if (weekday(d)) count.set(d, (count.get(d) || 0) + 1); });
    const clashes = [];
    if (l.key !== '' && clashOn) {
      let run = null;
      for (let d = s0; d <= e0 + 1; d++) {
        const c = (count.get(d) || 0) >= 2;
        if (c) { if (run && run.e >= d - 3) run.e = d; else { run = { s: d, e: d }; clashes.push(run); } } // a weekend doesn't split a clash
      }
      clashes.forEach(r => items.push({ t: 'rect', x: X(r.s), y: top + 2, w: (r.e - r.s + 1) * ppd, h: laneH - 4, r: 3, fill: mix(RED, surface, 0.86) }));
      clashTotal += clashes.length;
    }
    let free = 0;
    if (l.key !== '' && freeOn) for (let w = 0; w < weeks; w++) {
      const a = s0 + w * 7;
      let busy = false;
      for (let d = a; d < a + 5 && !busy; d++) if (count.get(d)) busy = true;
      if (busy) continue;
      free++;
      items.push({ t: 'rect', x: X(a) + 2, y: top + 3, w: colW - 4, h: laneH - 6, r: 4, fill: mix(GREEN, surface, 0.91) });
    }
    // the person can be picked: clicking the name selects every task they're on (a ring shows when that's the selection)
    const pid = 'tm:' + l.key, picked = l.tasks.length && f.sel.size === new Set(l.tasks.map(n => n.row.id)).size && l.tasks.every(n => f.sel.has(n.row.id));
    if (picked) items.push({ t: 'rect', x: pad - 6, y: top + 3, w: labelW - 4, h: laneH - 6, r: 8, fill: SEL_RING, opacity: 0.08, ui: true });
    // the person
    const cy = top + lanePad + barH / 2;
    if (l.key !== '') {
      const avc = f.palette[li % Math.max(1, f.palette.length - 1)];
      items.push({ t: 'rect', x: pad, y: cy - av / 2, w: av, h: av, r: av / 2, fill: avc });
      items.push({ t: 'text', x: pad + av / 2, y: cy, text: initials(l.name).slice(0, 2), size: Math.round(av * 0.42), weight: 700, fill: onColor(avc), anchor: 'middle' });
    } else f.dot(pad + av / 2, cy, av / 2, null);
    const lx = pad + av + 10, lw = labelW - av - 20;
    if (f.live) {
      items.push({ t: 'rect', x: pad - 6, y: top + 3, w: labelW - 4, h: laneH - 6, hit: true, role: 'tm-person', id: pid });
      f.outlines.push({ id: pid, kind: 'person', x: pad - 3, y: top + 6, w: labelW - 10, h: laneH - 12, r: 6 });
    }
    items.push({ t: 'text', x: lx, y: cy - (subS * 0.55), text: fitText(l.name || 'Unassigned', lw, nameS, 700, font), size: nameS, weight: 700, fill: l.key === '' ? muted : text, anchor: 'start' });
    const bits = [`${l.tasks.length} ${l.tasks.length === 1 ? 'task' : 'tasks'}`];
    if (clashes.length) bits.push(`${clashes.length} ${clashes.length === 1 ? 'clash' : 'clashes'}`);
    else if (free) bits.push(`${free} free ${free === 1 ? 'week' : 'weeks'}`);
    items.push({ t: 'text', x: lx, y: cy + nameS * 0.75, text: fitText(bits.join(' · '), lw, subS, clashes.length ? 600 : 500, font), size: subS, weight: clashes.length ? 600 : 500, fill: clashes.length ? RED : muted, anchor: 'start' });
    // the bars
    const barsAt = items.length;
    placed.forEach(({ n, s, incoming }) => {
      const bx = X(n.start), bw = Math.max(6, (n.end - n.start + 1) * ppd - 2), by = top + lanePad + s * (barH + vgap), col = f.colorOf(n), r = f.radius(barH);
      const clash = clashes.some(c => c.s <= n.end && c.e >= n.start);
      const moving = drag && drag.id === n.row.id && drag.from === l.key && drag.to == null;
      if (clash) items.push({ t: 'rect', x: bx - 2, y: by - 2, w: bw + 4, h: barH + 4, r: r + 2, fill: RED });
      items.push(Object.assign({ t: 'rect', x: bx, y: by, w: bw, h: barH, r, fill: col }, incoming || moving ? { opacity: 0.35 } : {}));
      const pad2 = 8, room = bw - 2 * pad2;
      if (room > 18) items.push({ t: 'text', x: bx + pad2, y: by + barH / 2, text: fitText(f.nameOf(n), room, subS, 600, font), size: subS, weight: 600, fill: onColor(col), anchor: 'start' });
      if (f.sel.has(n.row.id)) f.ring(bx, by, bw, barH, r);
      f.outlines.push({ id: n.row.id, kind: 'task', x: bx - 3, y: by - 3, w: bw + 6, h: barH + 6, r: r + 3 });
      if (!incoming) {
        items.push({ t: 'rect', x: bx, y: by, w: bw, h: barH, hit: true, role: 'tm-bar', id: n.row.id });
        if (f.live && bw >= 20) { const g = Math.min(9, bw / 4); items.push({ t: 'rect', x: bx - 3, y: by, w: g + 3, h: barH, hit: true, role: 'tm-l', id: n.row.id }, { t: 'rect', x: bx + bw - g, y: by, w: g + 3, h: barH, hit: true, role: 'tm-r', id: n.row.id }); }
      }
    });
    fg.push(...items.splice(barsAt));
    geo.push({ key: l.key, name: l.name, y: top, h: laneH });
    if (drag && drag.to === l.key && drag.from !== l.key) items.push({ t: 'rect', x: pad, y: top, w: W - 2 * pad, h: laneH, r: 6, fill: SEL_RING, opacity: 0.07, stroke: SEL_RING, sw: 1.5, ui: true });
    y += laneH;
    items.push({ t: 'line', x1: pad, y1: y, x2: W - pad, y2: y, stroke: f.grid, sw: 1 });
  });
  // week lines, stronger where a month starts; the date marker's day
  for (let w = 1; w < weeks; w++) { const d = s0 + w * 7, first = ymd(d)[2] <= 7; items.push({ t: 'line', x1: X(d), y1: gridTop - (first ? hs * 2.9 : 0), x2: X(d), y2: y, stroke: first ? f.gridStrong : f.grid, sw: 1 }); }
  if (f.ref >= s0 && f.ref <= e0) {
    const mx = X(f.ref + 0.5), mc = S.markerColor || mix(f.palette[Math.min(1, f.palette.length - 1)], text, 0.12);
    items.push({ t: 'line', x1: mx, y1: gridTop - 4, x2: mx, y2: y, stroke: mc, sw: 1.5, dash: [4, 3] });
  }
  items.push(...fg);
  // the bar being dragged, under the pointer
  if (drag && drag.to == null && drag.dy) {
    const n = info.find(x => x.row.id === drag.id);
    if (n) { const bx = X(n.start), bw = Math.max(6, (n.end - n.start + 1) * ppd - 2), col = f.colorOf(n); items.push({ t: 'rect', x: bx, y: drag.y0 + drag.dy, w: bw, h: barH, r: f.radius(barH), fill: col, opacity: 0.85, ui: true }); }
  } else if (drag && drag.dy) {
    const n = info.find(x => x.row.id === drag.id);
    if (n) { const bx = X(n.start), bw = Math.max(6, (n.end - n.start + 1) * ppd - 2), col = f.colorOf(n); items.push({ t: 'rect', x: bx + 2, y: drag.y0 + drag.dy + 4, w: bw, h: barH, r: f.radius(barH), fill: '#0f172a', opacity: 0.12, ui: true }, { t: 'rect', x: bx, y: drag.y0 + drag.dy, w: bw, h: barH, r: f.radius(barH), fill: col, ui: true }); }
  }
  // on screen: a row for adding someone, who can then be given tasks
  if (f.live) {
    const ah = Math.round(fs * 2.2);
    items.push({ t: 'text', x: pad + 4, y: y + ah / 2 + 2, text: '+ Add person', size: subS, weight: 600, fill: SEL_RING, anchor: 'start', ui: true });
    items.push({ t: 'rect', x: pad - 6, y: y + 2, w: labelW - 4, h: ah, hit: true, role: 'tm-addperson', id: 'tm-add' });
    y += ah + 2;
  }
  // a key for the marks
  y += 14;
  let kx = pad;
  const key = (fill, label) => { items.push({ t: 'rect', x: kx, y: y + 2, w: 14, h: 12, r: 3, fill }); items.push({ t: 'text', x: kx + 20, y: y + 8, text: label, size: subS, weight: 500, fill: muted, anchor: 'start' }); kx += 20 + M(label, subS, 500) + 22; };
  if (clashOn && clashTotal) key(mix(RED, surface, 0.86), 'Double-booked: two tasks at once');
  if (freeOn) key(mix(GREEN, surface, 0.91), 'Free week');
  y += 18;
  return f.finish(y, { team: { lanes: geo, barH, lanePad, vgap, ppd, span: [s0, e0] } });
}
