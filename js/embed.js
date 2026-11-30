// ---------------------------------------------------------------- plan links inside exported files
// Every PNG, PDF and PowerPoint export carries the plan's link, so the file itself can reopen the plan: drop it onto the page (or
// pick it in Import → Upload) and the link is read back. Where it is kept:
//   PNG         an iTXt text chunk, keyword "Slideline" (kept by downloads and by images placed in decks; lost when a site
//               re-encodes the image, as chat and social apps do, and in screenshots)
//   PDF         the document's Keywords and Subject, and the URI of the "made with slideline.co" link
//   PowerPoint  a custom document property "Slideline", and the hyperlink on the "made with slideline.co" text (that one
//               travels with the slide when it is copied into another deck)
// The link is the share-link format of link.js with via=file in front, so opening it is counted apart from share links.
// Loaded before app.js; it uses app.js's planToLink / state only when called.

const EMBED_KEY = 'Slideline';
const CREDIT_TEXT = 'made with slideline.co';

/** the plan's link as it goes into an export */
function exportLink(st) {
  const base = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : 'https://slideline.co/';
  return base + '#via=file&' + planToLink(st);
}

// ---- PNG
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
/** iTXt: keyword \0 compression-flag(0) method(0) language \0 translated-keyword \0 UTF-8 text */
function itxt(key, text) {
  const enc = new TextEncoder(), k = enc.encode(key), t = enc.encode(text);
  const data = new Uint8Array(k.length + 5 + t.length);
  data.set(k, 0); data.set(t, k.length + 5); // the five bytes in between are all zero
  return pngChunk('iTXt', data);
}
/** a PNG blob with the link written into it, just after the header */
async function pngWithLink(blob, url) {
  const b = new Uint8Array(await blob.arrayBuffer());
  const at = 8 + 12 + new DataView(b.buffer).getUint32(8); // signature, then IHDR
  return new Blob([b.subarray(0, at), itxt(EMBED_KEY, url), itxt('Software', 'Slideline (slideline.co)'), b.subarray(at)], { type: 'image/png' });
}
function linkFromPng(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), dec = new TextDecoder();
  for (let p = 8; p + 12 <= b.length;) {
    const len = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]), d = b.subarray(p + 8, p + 8 + len);
    if (type === 'iTXt' || type === 'tEXt') {
      const z = d.indexOf(0);
      if (z > 0 && dec.decode(d.subarray(0, z)) === EMBED_KEY) {
        if (type === 'tEXt') return dec.decode(d.subarray(z + 1));
        let q = z + 3; // past the flag and method; then language and translated keyword, each ending in \0
        q = d.indexOf(0, q) + 1; q = d.indexOf(0, q) + 1;
        if (d[z + 1] === 0 && q > 0) return dec.decode(d.subarray(q));
      }
    }
    if (type === 'IEND') break;
    p += 12 + len;
  }
  return null;
}

// ---- PDF (jsPDF leaves the document info and link annotations uncompressed)
function pdfStrings(text, key) { // the literal strings after /Key, with \ escapes undone
  const out = [], re = new RegExp('/' + key + '\\s*\\(', 'g');
  let m;
  while ((m = re.exec(text))) {
    let s = '', depth = 1, i = re.lastIndex;
    for (; i < text.length && depth; i++) {
      const c = text[i];
      if (c === '\\') { const n = text[++i]; s += ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' })[n] || n; continue; }
      if (c === '(') depth++;
      else if (c === ')' && !--depth) break;
      s += c;
    }
    out.push(s);
  }
  return out;
}
function linkFromPdf(b) {
  const text = new TextDecoder('latin1').decode(b);
  return [...pdfStrings(text, 'Keywords'), ...pdfStrings(text, 'URI'), ...pdfStrings(text, 'Subject')].find(isPlanLink) || null;
}

// ---- PowerPoint
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const CUSTOM_PROPS_TYPE = 'application/vnd.openxmlformats-officedocument.custom-properties+xml';
const CUSTOM_PROPS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties';
/** the .pptx PptxGenJS wrote, with the link added as a custom document property */
async function pptxWithLink(buf, url) {
  const zip = await JSZip.loadAsync(buf);
  zip.file('docProps/custom.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
    + `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="${EMBED_KEY}"><vt:lpwstr>${xmlEsc(url)}</vt:lpwstr></property></Properties>`);
  let ct = await zip.file('[Content_Types].xml').async('string');
  if (!ct.includes('/docProps/custom.xml')) ct = ct.replace('</Types>', `<Override PartName="/docProps/custom.xml" ContentType="${CUSTOM_PROPS_TYPE}"/></Types>`);
  zip.file('[Content_Types].xml', ct);
  let rels = await zip.file('_rels/.rels').async('string');
  if (!rels.includes(CUSTOM_PROPS_REL)) rels = rels.replace('</Relationships>', `<Relationship Id="rIdSlideline" Type="${CUSTOM_PROPS_REL}" Target="docProps/custom.xml"/></Relationships>`);
  zip.file('_rels/.rels', rels);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
}
const xmlUnesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
async function linkFromPptx(b) {
  const zip = await JSZip.loadAsync(b);
  const custom = zip.file('docProps/custom.xml');
  if (custom) {
    const m = new RegExp(`name="${EMBED_KEY}"[^>]*>\\s*<vt:lpwstr>([^<]*)<`).exec(await custom.async('string'));
    if (m && isPlanLink(xmlUnesc(m[1]))) return xmlUnesc(m[1]);
  }
  // the custom property is dropped when slides are copied into another deck; the credit's hyperlink goes with them
  const rels = zip.file(/^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/).sort((a, z) => a.name.localeCompare(z.name, undefined, { numeric: true }));
  for (const f of rels) {
    const re = /Target="([^"]*)"/g, x = await f.async('string');
    let m;
    while ((m = re.exec(x))) if (isPlanLink(xmlUnesc(m[1]))) return xmlUnesc(m[1]);
  }
  return null;
}

// ---- reading any of them
function isPlanLink(s) { return typeof s === 'string' && /#(?:.*&)?(?:plan|p)=./.test(s); }
const EMBED_EXT = /\.(png|pdf|pptx)$/i;
/** the plan link a dropped or picked file carries: { link } or { error } with a sentence for the person */
async function linkFromFile(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  const sig = (...xs) => xs.every((x, i) => b[i] === x);
  let link = null, kind = '';
  try {
    if (sig(0x89, 0x50, 0x4e, 0x47)) { kind = 'image'; link = linkFromPng(b); }
    else if (sig(0x25, 0x50, 0x44, 0x46)) { kind = 'PDF'; link = linkFromPdf(b); }
    else if (sig(0x50, 0x4b, 0x03, 0x04) && /\.pptx$/i.test(file.name)) { kind = 'PowerPoint file'; await loadScript('vendor/pptxgen.bundle.js'); link = await linkFromPptx(b); }
    else return { error: 'Drop a PNG, PDF or PowerPoint exported from Slideline to reopen its plan' };
  } catch (e) { console.warn('reading ' + file.name, e); }
  if (!link) return { error: `This ${kind} has no Slideline plan in it — it wasn’t exported from Slideline, or an app removed the plan when it saved or shared it` };
  return { link };
}
