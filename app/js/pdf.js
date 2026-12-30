// Minimal PDF writer: standard fonts, JPEG images, links. Coordinates start at the top left, in points.
import { toBlob } from './photo.js';

const REG = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
const BOLD = '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'.split(' ').map(Number);
// Characters of WinAnsi that are not in Latin-1, with their byte, then widths of non-letter signs.
const WIN = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F };
const EXTRA = { '€': [556, 556], '‚': [222, 278], '„': [333, 500], '…': [1000, 1000], '‘': [222, 278], '’': [222, 278], '“': [333, 500], '”': [333, 500], '•': [350, 350], '–': [556, 556], '—': [1000, 1000], '™': [1000, 1000], '‹': [333, 333], '›': [333, 333], 'œ': [944, 944], 'Œ': [1000, 1000], '«': [556, 556], '»': [556, 556], '·': [278, 278], '°': [400, 400], '©': [737, 737], '®': [737, 737], 'ß': [611, 611], 'æ': [889, 889], 'Æ': [1000, 1000], 'ø': [611, 611], 'Ø': [778, 778], '¿': [611, 611], '¡': [333, 333], '×': [584, 584], '\u00a0': [278, 278] };

function code(ch) {
  const c = ch.codePointAt(0);
  if (c >= 32 && c <= 126) return c;
  if (c >= 160 && c <= 255) return c;
  return WIN[ch] ?? -1;
}
const encodable = s => [...s].every(ch => code(ch) >= 0);

export function widthOf(s, size, bold) {
  const t = bold ? BOLD : REG;
  let w = 0;
  for (const ch of s) {
    if (EXTRA[ch]) { w += EXTRA[ch][bold ? 1 : 0]; continue; }
    const base = ch.normalize('NFD').codePointAt(0);
    w += base >= 32 && base <= 126 ? t[base - 32] : 556;
  }
  return w * size / 1000;
}

const n = x => (Math.round(x * 100) / 100).toString();
const rgb = hex => [1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const hexText = s => '<' + [...s].map(ch => code(ch).toString(16).padStart(2, '0')).join('') + '>';
const u16 = s => '<FEFF' + [...Array(s.length).keys()].map(i => s.charCodeAt(i).toString(16).padStart(4, '0')).join('') + '>';

export class Pdf {
  constructor({ w, h, title, author, lang }) {
    Object.assign(this, { w, h, title, author, lang });
    this.pages = [];
    this.images = [];
    this.pending = [];
  }

  page() { this.cur = { ops: [], links: [], used: new Set() }; this.pages.push(this.cur); return this; }
  op(s) { this.cur.ops.push(s); return this; }

  rect(x, y, w, h, { fill, stroke, line = 0.75 } = {}) {
    this.op('q');
    if (fill) this.op(`${rgb(fill)} rg`);
    if (stroke) this.op(`${rgb(stroke)} RG ${n(line)} w`);
    return this.op(`${n(x)} ${n(this.h - y - h)} ${n(w)} ${n(h)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'} Q`);
  }

  line(x1, y1, x2, y2, { color = '#000000', w = 0.75, dash } = {}) {
    return this.op(`q ${rgb(color)} RG ${n(w)} w ${dash ? `[${dash}] 0 d` : ''} ${n(x1)} ${n(this.h - y1)} m ${n(x2)} ${n(this.h - y2)} l S Q`);
  }

  // y is the baseline. Text outside the standard fonts is drawn as a picture, so any script prints.
  text(s, x, y, { size = 10, bold = false, mono = false, color = '#16241F', align = 'left' } = {}) {
    s = String(s ?? '').replace(/[\r\n\t]+/g, ' ');
    if (!s) return this;
    if (!encodable(s)) return this.textPicture(s, x, y, { size, bold, color, align });
    const w = mono ? s.length * size * 0.6 : widthOf(s, size, bold);
    const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    return this.op(`BT /${mono ? 'F3' : bold ? 'F2' : 'F1'} ${n(size)} Tf ${rgb(color)} rg ${n(left)} ${n(this.h - y)} Td ${hexText(s)} Tj ET`);
  }

  textPicture(s, x, y, { size, bold, color, align, family = 'system-ui, sans-serif', weight }) {
    const k = 4, c = document.createElement('canvas'), g = c.getContext('2d');
    const font = `${weight || (bold ? 700 : 400)} ${size * k}px ${family}`;
    g.font = font;
    const w = Math.ceil(g.measureText(s).width) + 4 * k, h = Math.ceil(size * 1.5 * k);
    c.width = w; c.height = h;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.font = font; g.fillStyle = color; g.textBaseline = 'alphabetic';
    g.fillText(s, 2 * k, size * 1.1 * k);
    const pw = w / k, left = align === 'right' ? x - pw : align === 'center' ? x - pw / 2 : x - 2;
    this.canvas(c, left, y - size * 1.1, pw, h / k, 0.95);
    return this;
  }

  wrap(s, max, size, bold) {
    const out = [];
    for (const para of String(s ?? '').split(/\n/)) {
      let row = '';
      for (let word of para.split(/ +/)) {
        while (widthOf(word, size, bold) > max) {           // very long words and links
          let cut = word.length;
          while (cut > 1 && widthOf(word.slice(0, cut), size, bold) > max) cut--;
          if (row) { out.push(row); row = ''; }
          out.push(word.slice(0, cut)); word = word.slice(cut);
        }
        const next = row ? row + ' ' + word : word;
        if (widthOf(next, size, bold) > max) { out.push(row); row = word; } else row = next;
      }
      out.push(row);
    }
    return out;
  }

  block(s, x, y, max, { size = 10, bold = false, color, lead = 1.38, limit = 99, align } = {}) {
    let rows = this.wrap(s, max, size, bold);
    if (rows.length > limit) { rows = rows.slice(0, limit); rows[limit - 1] = rows[limit - 1].replace(/.{0,2}$/, '…'); }
    rows.forEach((r, i) => this.text(r, align === 'center' ? x + max / 2 : x, y + i * size * lead, { size, bold, color, align }));
    return y + rows.length * size * lead;
  }

  // One JPEG used several times is stored once: pass a key.
  jpeg(data, pw, ph, x, y, w, h, key) {
    let id = key ? this.images.findIndex(i => i.key === key) : -1;
    if (id < 0) { id = this.images.length; this.images.push({ data: new Uint8Array(data), pw, ph, key }); }
    this.cur.used.add(id);
    return this.op(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.h - y - h)} cm /I${id} Do Q`);
  }

  // The canvas is encoded later: this reserves its place in the page.
  canvas(c, x, y, w, h, q = 0.9, key) {
    let id = key ? this.images.findIndex(i => i.key === key) : -1;
    if (id < 0) {
      id = this.images.length;
      const img = { data: null, pw: c.width, ph: c.height, key };
      this.images.push(img);
      this.pending.push(toBlob(c, 'image/jpeg', q).then(b => b.arrayBuffer()).then(b => { img.data = new Uint8Array(b); }));
    }
    this.cur.used.add(id);
    return this.op(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.h - y - h)} cm /I${id} Do Q`);
  }

  link(x, y, w, h, url) { this.cur.links.push({ x, y, w, h, url }); return this; }

  async blob() {
    await Promise.all(this.pending);
    const enc = new TextEncoder(), parts = [], at = [];
    let pos = 0;
    const push = d => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); pos += u.length; };
    const objects = [];
    const add = body => { objects.push(body); return objects.length; };
    const catalog = add(null), tree = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
    const imgs = this.images.map(i => add({ head: `<< /Type /XObject /Subtype /Image /Width ${i.pw} /Height ${i.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${i.data.length} >>`, data: i.data }));
    const kids = this.pages.map(p => {
      const data = enc.encode(p.ops.join('\n'));
      const body = add({ head: `<< /Length ${data.length} >>`, data });
      const annots = p.links.map(l => add(`<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${n(l.x)} ${n(this.h - l.y - l.h)} ${n(l.x + l.w)} ${n(this.h - l.y)}] /A << /S /URI /URI (${l.url.replace(/[()\\]/g, '\\$&')}) >> >>`));
      const xo = [...p.used].map(i => `/I${i} ${imgs[i]} 0 R`).join(' ');
      return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${n(this.w)} ${n(this.h)}] /Contents ${body} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> /XObject << ${xo} >> >>${annots.length ? ` /Annots [${annots.map(a => a + ' 0 R').join(' ')}]` : ''} >>`);
    });
    const d = new Date(), p = x => String(x).padStart(2, '0');
    const when = `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
    const info = add(`<< /Title ${u16(this.title || '')} /Author ${u16(this.author || '')} /Creator (MakerProof) /Producer (MakerProof) /CreationDate (${when}) >>`);
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R /Lang (${this.lang || 'en'}) /ViewerPreferences << /DisplayDocTitle true >> >>`;
    objects[tree - 1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(k => k + ' 0 R').join(' ')}] >>`;
    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    objects.forEach((o, i) => {
      at.push(pos);
      push(`${i + 1} 0 obj\n`);
      if (typeof o === 'string') push(o);
      else { push(o.head + '\nstream\n'); push(o.data); push('\nendstream'); }
      push('\nendobj\n');
    });
    const start = pos;
    push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}`);
    push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }
}
