// Documents and files built on the phone: record, certificate, shop picture, CSV, backup.
import * as db from './store.js';
import { Pdf } from './pdf.js';
import { Zip, openZip } from './zip.js';
import { bitmap, toBlob, stamp, sha256, MIN_BYTES } from './photo.js';
import { KINDS, tally, drawMark } from './marks.js';
import { lastSeal, removedCount, broken } from './journal.js';
import { t, day, dayTime, bytesText, num, getLang } from './i18n.js';

export const SITE = 'https://ayoubsadir.github.io/makerproof/';
const INK = '#16241F', MUTED = '#566862', LINE = '#C9D3CF', SPRUCE = '#17463B', BRASS = '#8F6620';
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

export const slug = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'piece';
const today = () => stamp().slice(0, 10);

export function aiText(p) {
  if (p.ai === 'text') return t('ai_text');
  if (p.ai === 'design') return p.aiNote ? `${t('ai_design')}: ${p.aiNote}` : t('ai_design');
  return t('d_none');
}

export function listingText(p, who) {
  const out = [], name = who.shop || who.name || '…';
  if (p.partner) out.push(t('s_designed', { m: name, p: p.partner }));
  else out.push(who.place ? t('s_by_in', { m: name, p: who.place }) : t('s_by', { m: name }));
  if (p.materials) out.push(t('s_mat', { x: p.materials }));
  if (p.technique) out.push(t('s_tech', { x: p.technique }));
  if (p.hours) out.push(t('s_hours', { h: num(p.hours) }));
  out.push(p.ai === 'text' ? t('s_ai_text') : p.ai === 'design' ? (p.aiNote ? t('s_ai_design', { x: p.aiNote }) : t('s_ai_design0')) : t('s_ai_none'));
  return out.map(s => s.trim().replace(/[.\s]+$/, '') + '.').join(' ');
}

// The picture of a step: the photo itself, or the first image of a video.
async function picture(step) {
  const f = await db.get('files', step.fileId);
  return f ? bitmap(f.poster || f.data) : null;
}

function reduced(img, max) {
  const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function cropped(img, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k = Math.max(w / iw, h / ih);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  return c;
}

// Buyers see the marks that were earned; the record shows the missing ones too.
const earned = steps => { const { struck } = tally(steps); return KINDS.filter(k => struck[k]); };
function marksStrip(kinds, size, gap) {
  const k = 4, c = document.createElement('canvas');
  c.width = (size * kinds.length + gap * (kinds.length - 1)) * k; c.height = size * k;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  kinds.forEach((kind, i) => drawMark(g, kind, i * (size + gap) * k, 0, size * k, true));
  return c;
}

export const coverStep = steps => {
  const shown = steps.filter(s => s.kind !== 'receipt');
  return [...shown].reverse().find(s => s.kind === 'finished') || shown[shown.length - 1] || steps[0];
};

function footer(pdf, p, m) {
  pdf.pages.forEach((page, i) => {
    pdf.cur = page;
    const y = pdf.h - 26;
    pdf.line(m, y - 12, pdf.w - m, y - 12, { color: LINE, w: 0.5 });
    pdf.text(`${p.code}  ·  ${t('d_made_with')}`, m, y, { size: 7.5, color: MUTED });
    pdf.link(m, y - 8, 220, 12, SITE);
    pdf.text(t('d_page', { a: i + 1, b: pdf.pages.length }), pdf.w - m, y, { size: 7.5, color: MUTED, align: 'right' });
  });
}

export async function recordPdf(p, steps, who, paper) {
  const [w, h] = SIZES[paper] || SIZES.a4, m = 42, cw = w - 2 * m;
  const pdf = new Pdf({ w, h, title: `${t('d_record')} ${p.code} ${p.title}`, author: who.name || who.shop, lang: getLang() });
  const { count, struck } = tally(steps);

  // Page 1: identity of the piece
  pdf.page();
  pdf.rect(0, 0, w, 8, { fill: SPRUCE });
  pdf.text(who.shop || who.name, m, 46, { size: 10, bold: true, color: SPRUCE });
  pdf.text(dayTime(stamp()), w - m, 46, { size: 9, color: MUTED, align: 'right' });
  pdf.text(t('d_record'), m, 82, { size: 13, color: BRASS, bold: true });
  let y = pdf.block(p.title || p.code, m, 108, cw, { size: 25, bold: true, color: INK, lead: 1.12, limit: 2 }) + 6;

  const cover = coverStep(steps), pic = cover && await picture(cover);
  const side = 232, top = y;
  if (pic) pdf.canvas(cropped(pic, 1160, 1160), m, top, side, side, 0.86);
  const rows = [
    [t('d_code'), p.code], [t('d_maker'), who.name], [t('d_shop'), who.shop !== who.name ? who.shop : ''], [t('d_place'), who.place], [t('f_type'), p.type],
    [t('f_materials'), p.materials], [t('f_technique'), p.technique], [t('f_started'), day(p.started)], [t('f_finished'), day(p.finished)],
    [t('f_hours'), p.hours ? num(p.hours) : ''], [t('f_edition'), p.edition], [t('f_partner'), p.partner || t('d_partner_none')], [t('f_ai'), aiText(p)]
  ].filter(r => r[1]);
  const tx = m + side + 22, tw = w - m - tx;
  let ry = top + 9;
  for (const [a, b] of rows) {
    const lines = pdf.wrap(String(b), tw - 92, 9.5, false).slice(0, 3);
    pdf.text(a, tx, ry, { size: 8, color: MUTED });
    lines.forEach((l, i) => pdf.text(l, tx + 92, ry + i * 12.2, { size: 9.5 }));
    ry += lines.length * 12.2 + 5.4;
    pdf.line(tx, ry - 10.2, w - m, ry - 10.2, { color: '#E3E9E6', w: 0.5 });
  }
  y = Math.max(top + side, ry - 6) + 26;

  const cell = cw / 6;
  KINDS.forEach((kind, i) => {
    const c = document.createElement('canvas'); c.width = c.height = 176;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 176, 176);
    drawMark(g, kind, 0, 0, 176, struck[kind]);
    const cx = m + cell * i + cell / 2;
    pdf.canvas(c, cx - 22, y, 44, 44, 0.95);
    pdf.text(t('k_' + kind), cx, y + 58, { size: 8.2, bold: struck[kind], color: struck[kind] ? INK : MUTED, align: 'center' });
    pdf.text(String(count[kind]), cx, y + 69, { size: 8, color: MUTED, align: 'center' });
  });
  y += 94;

  pdf.rect(m, y, cw, 104, { stroke: LINE });
  pdf.text(t('d_statement'), m + 14, y + 20, { size: 10, bold: true, color: SPRUCE });
  pdf.block(t('d_statement_b'), m + 14, y + 36, cw - 28, { size: 9.5 });
  pdf.line(m + 14, y + 86, m + cw * 0.58, y + 86, { color: MUTED, w: 0.5 });
  pdf.text(`${t('d_sign')}${who.name ? ` (${who.name})` : ''}`, m + 14, y + 97, { size: 7.5, color: MUTED });
  pdf.line(m + cw * 0.64, y + 86, w - m - 14, y + 86, { color: MUTED, w: 0.5 });
  pdf.text(t('d_date'), m + cw * 0.64, y + 97, { size: 7.5, color: MUTED });
  y += 126;
  pdf.text(t('d_read'), m, y, { size: 8.5, bold: true, color: MUTED });
  pdf.block(`${t('d_read_b')} ${t('indep')}`, m, y + 12, cw, { size: 8, color: MUTED });

  // Steps: six per page, in the order of the journal
  const gap = 18, colW = (cw - gap) / 2, head = 58, rowH = (h - head - 50) / 3, imgH = rowH - 58;
  for (let i = 0; i < steps.length; i++) {
    if (i % 6 === 0) { pdf.page(); pdf.text(`${t('d_steps')}  ·  ${p.title || p.code}`, m, 40, { size: 10, bold: true, color: SPRUCE }); }
    const s = steps[i], x = m + (i % 2) * (colW + gap), yy = head + Math.floor((i % 6) / 2) * rowH;
    const img = await picture(s);
    pdf.rect(x, yy, colW, imgH, { fill: '#EEF2F0' });
    if (img) {
      const c = reduced(img, 1200), k = Math.min(colW / c.width, imgH / c.height), iw = c.width * k, ih = c.height * k;
      pdf.canvas(c, x + (colW - iw) / 2, yy + (imgH - ih) / 2, iw, ih, 0.82);
    }
    let cy = yy + imgH + 12;
    pdf.text(`${i + 1}. ${t('k_' + s.kind)}`, x, cy, { size: 9, bold: true });
    pdf.text(s.sha.slice(0, 16), x + colW, cy, { size: 7, mono: true, color: MUTED, align: 'right' });
    cy += 11;
    const dates = [s.shot ? `${t('d_photo')} ${dayTime(s.shot)}` : '', `${t('d_added')} ${dayTime(s.at)}`].filter(Boolean).join('  ·  ');
    pdf.text(dates, x, cy, { size: 7.6, color: MUTED });
    cy += 10.5;
    const note = [s.media === 'video' ? t('d_video', { s: s.seconds || '?' }) : '', s.note].filter(Boolean).join('. ');
    if (note) pdf.block(note, x, cy, colW, { size: 8, limit: 2, lead: 1.25 });
  }

  // Fingerprints in full, then the seal
  const start = () => {
    pdf.page();
    pdf.text(t('d_files'), m, 46, { size: 13, bold: true, color: SPRUCE });
    let q = pdf.block(t('d_files_b'), m, 62, cw, { size: 8.5, color: MUTED }) + 10;
    [[t('d_no'), 0], [t('d_file'), 24], [t('added'), 104], [t('size'), 196], ['SHA-256', 240]].forEach(([a, dx]) => pdf.text(a, m + dx, q, { size: 7.5, bold: true }));
    pdf.line(m, q + 5, w - m, q + 5, { color: MUTED, w: 0.6 });
    return q + 17;
  };
  let q = start();
  for (let i = 0; i < steps.length; i++) {
    if (q > h - 96) q = start();
    const s = steps[i];
    pdf.text(String(i + 1), m, q, { size: 7.5 });
    pdf.text(t('k_' + s.kind), m + 24, q, { size: 7.5 });
    pdf.text(dayTime(s.at), m + 104, q, { size: 7.5 });
    pdf.text(bytesText(s.size), m + 196, q, { size: 7.5 });
    pdf.text(s.sha, m + 240, q, { size: Math.min(7.1, (cw - 240) / 64 / 0.6), mono: true });
    q += 13;
  }
  pdf.line(m, q - 4, w - m, q - 4, { color: LINE, w: 0.5 });
  const gone = removedCount(p);
  if (gone) { pdf.text(t('d_removed', { n: gone }), m, q + 8, { size: 8, color: MUTED }); q += 13; }
  pdf.text(t('d_seal'), m, q + 12, { size: 8.5, bold: true });
  pdf.text(lastSeal(p), m, q + 25, { size: 8, mono: true });

  footer(pdf, p, m);
  return new File([await pdf.blob()], `${p.code}_${slug(p.title)}_${slug(t('d_record'))}.pdf`, { type: 'application/pdf' });
}

export async function certificatePdf(p, steps, who, paper) {
  // Half of the chosen sheet: prints on its own, or enlarged on a full page.
  const [w, h] = paper === 'letter' ? [396, 612] : [419.53, 595.28], m = 40, cw = w - 2 * m;
  const name = who.shop || who.name;
  const pdf = new Pdf({ w, h, title: `${t('d_cert')} ${p.code}`, author: who.name || who.shop, lang: getLang() });
  pdf.page();
  pdf.rect(14, 14, w - 28, h - 28, { stroke: '#C9983F', line: 1.4 });
  pdf.rect(19, 19, w - 38, h - 38, { stroke: '#C9983F', line: 0.5 });
  pdf.text(name, w / 2, 50, { size: 11, bold: true, color: SPRUCE, align: 'center' });
  let y = pdf.block(t('d_cert'), m, 74, cw, { size: 17, bold: true, align: 'center', lead: 1.15 }) + 2;

  const cover = coverStep(steps), pic = cover && await picture(cover);
  const ih = h * 0.31, iw = Math.min(cw, ih * 1.32);
  if (pic) pdf.canvas(cropped(pic, Math.round(iw * 4.6), Math.round(ih * 4.6)), (w - iw) / 2, y, iw, ih, 0.88);
  y += ih + 22;
  y = pdf.block(p.title, m, y, cw, { size: 13.5, bold: true, align: 'center', lead: 1.18, limit: 2 }) + 3;
  const shown = earned(steps), said = p.partner ? t('d_cert_b_partner', { m: name, p: p.partner }) : t('d_cert_b', { m: name });
  y = pdf.block(`${said} ${t(shown.length > 2 ? 'd_cert_steps' : 'd_cert_code', { c: p.code })}`, m + 6, y, cw - 12, { size: 8.8, align: 'center', lead: 1.36 }) + 9;

  const rows = [[t('f_materials'), p.materials], [t('f_technique'), p.technique], [t('f_hours'), p.hours && num(p.hours)], [t('f_edition'), p.edition], [t('f_finished'), day(p.finished)], [t('f_ai'), aiText(p)]].filter(r => r[1]);
  for (const [a, b] of rows) {
    const line = pdf.wrap(String(b), cw - 104, 8.6, false).slice(0, 2);
    pdf.text(a, m, y, { size: 7.6, color: MUTED });
    line.forEach((l, i) => pdf.text(l, m + 104, y + i * 10.6, { size: 8.6 }));
    y += line.length * 10.6 + 3;
  }
  if (shown.length) { const sw = 22 * shown.length + 9 * (shown.length - 1); pdf.canvas(marksStrip(shown, 22, 9), (w - sw) / 2, h - 112, sw, 22, 0.95); }
  const sy = h - 56;
  pdf.line(m, sy, m + cw * 0.56, sy, { color: MUTED, w: 0.5 });
  pdf.text(`${t('d_sign')}${who.name ? ` (${who.name})` : ''}`, m, sy + 10, { size: 7, color: MUTED });
  pdf.line(m + cw * 0.64, sy, w - m, sy, { color: MUTED, w: 0.5 });
  pdf.text(t('d_date'), m + cw * 0.64, sy + 10, { size: 7, color: MUTED });
  pdf.text(who.link || '', w / 2, h - 28, { size: 7, color: MUTED, align: 'center' });
  return new File([await pdf.blob()], `${p.code}_${slug(t('d_cert')).slice(0, 24)}.pdf`, { type: 'application/pdf' });
}

export async function storyImage(p, steps, who) {
  await Promise.all([document.fonts.load('700 60px Bricolage'), document.fonts.load('500 30px Bricolage')]).catch(() => {});
  const W = 1080, H = 1350, M = 48, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = W; c.height = H;
  g.fillStyle = '#0E2F28'; g.fillRect(0, 0, W, H);
  const face = 'Bricolage, system-ui, sans-serif';
  const fit = (s, max, size, weight) => { while (size > 18) { g.font = `${weight} ${size}px ${face}`; if (g.measureText(s).width <= max) break; size -= 2; } return size; };
  g.fillStyle = '#E2C27A'; g.font = `600 34px ${face}`; g.fillText(t('d_story'), M, 88);
  g.fillStyle = '#F4F8F6'; const ts = fit(p.title, W - 2 * M, 72, 700); g.fillText(p.title, M, 100 + ts);

  const shown = steps.filter(s => s.kind !== 'receipt');
  const main = coverStep(steps);
  const rest = [];
  for (const k of ['materials', 'design', 'progress', 'hands']) { const s = shown.find(x => x.kind === k && x !== main); if (s) rest.push(s); }
  for (const s of shown) if (rest.length < 4 && s !== main && !rest.includes(s)) rest.push(s);
  const top = 128 + ts, bottom = H - 190, gap = 14;
  const cell = async (s, x, y, w, h) => {
    const img = await picture(s);
    if (img) g.drawImage(cropped(img, Math.round(w), Math.round(h)), x, y);
    const label = t('k_' + s.kind);
    g.font = `600 24px ${face}`;
    const lw = g.measureText(label).width + 28;
    g.fillStyle = '#0E2F28'; g.fillRect(x, y + h - 44, lw, 44);
    g.fillStyle = '#F4F8F6'; g.fillText(label, x + 14, y + h - 14);
  };
  if (rest.length) {
    const lw = 640, rw = W - 2 * M - lw - gap, rh = (bottom - top - gap * (rest.length - 1)) / rest.length;
    await cell(main, M, top, lw, bottom - top);
    for (let i = 0; i < rest.length; i++) await cell(rest[i], M + lw + gap, top + i * (rh + gap), rw, rh);
  } else if (main) await cell(main, M, top, W - 2 * M, bottom - top);

  const marks = earned(steps);
  marks.forEach((k, i) => drawMark(g, k, W - M - marks.length * 58 + i * 58 + 8, H - 160, 50, true));
  const max = W - 2 * M - 380;
  g.fillStyle = '#F4F8F6'; const ns = fit(who.shop || who.name || '', max, 40, 700); g.fillText(who.shop || who.name || '', M, H - 124);
  const facts = [p.hours ? t('d_hours', { h: num(p.hours) }) : '', p.materials].filter(Boolean).join('  ·  ');
  g.fillStyle = '#B9CBC4';
  g.font = `500 28px ${face}`;
  let line = facts; while (g.measureText(line).width > W - 2 * M && line.length > 4) line = line.slice(0, -2).replace(/…?$/, '') + '…';
  g.fillText(line, M, H - 66);
  return new File([await toBlob(c, 'image/jpeg', 0.92)], `${p.code}_${slug(t('d_story'))}.jpg`, { type: 'image/jpeg' });
}

export const fileName = (p, s, i) => `${p.code}_${String(i + 1).padStart(2, '0')}_${s.kind}_${(s.shot || s.at).slice(0, 10)}.${s.media === 'video' ? (/(mp4|quicktime|webm)/.exec(s.type)?.[1] || 'mp4').replace('quicktime', 'mov') : 'jpg'}`;

// First one file per kind, then the rest spread over the whole making.
export function pickForAppeal(steps, max) {
  const order = ['progress', 'hands', 'materials', 'finished', 'design', 'receipt'], chosen = new Set();
  for (const k of order) { const s = steps.find(x => x.kind === k && x.size > MIN_BYTES) || steps.find(x => x.kind === k); if (s && chosen.size < max) chosen.add(s.id); }
  const left = steps.filter(s => !chosen.has(s.id) && s.size > MIN_BYTES);
  while (chosen.size < max && left.length) chosen.add(left.splice(Math.floor(left.length / 2), 1)[0].id);
  return chosen;
}

export async function evidenceFiles(p, steps, ids) {
  const out = [];
  for (let i = 0; i < steps.length; i++) {
    if (!ids.has(steps[i].id)) continue;
    const f = await db.get('files', steps[i].fileId);
    if (f) out.push(new File([f.data], fileName(p, steps[i], i), { type: f.type }));
  }
  return out;
}

export async function zipOf(files, name) {
  const z = new Zip();
  for (const f of files) z.add(f.name, await f.arrayBuffer());
  return new File([z.blob()], name, { type: 'application/zip' });
}

// Columns follow the input columns of the "Pieces" sheet in the MakerProof Kit.
const CSV = {
  en: { head: ['Code', 'Title', 'Type', 'Started', 'Finished', 'Materials', 'Technique', 'Hours', 'Edition', 'AI use', 'AI note', 'Production partner', 'Listing link', 'Materials photos', 'Design photos', 'In-progress photos', 'Hands & tools photos', 'Finished photos', 'Receipts', 'Journal seal'], of: 'of', ai: { none: 'None', text: 'Listing text only', design: 'Part of the design' } },
  fr: { head: ['Code', 'Nom', 'Type', 'Début', 'Fin', 'Matières', 'Technique', 'Heures', 'Édition', 'Usage de l’IA', 'Précision IA', 'Partenaire de production', 'Lien de l’annonce', 'Photos matières', 'Photos croquis', 'Photos en cours', 'Photos mains et outils', 'Photos terminée', 'Achats', 'Sceau du journal'], of: 'sur', ai: { none: 'Aucun', text: 'Texte de l’annonce', design: 'Partie du dessin' } }
};

export function registerCsv(pieces, steps) {
  const l = getLang(), set = CSV[l] || CSV.en, sep = l === 'en' ? ',' : ';';
  const dec = x => x === '' || x == null ? '' : l === 'en' ? String(x) : String(x).replace('.', ',');
  const cell = v => { let s = String(v ?? ''); if (/^[=@+-]/.test(s)) s = "'" + s; return /["\n\r;,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const of = { es: 'de', de: 'von' }[l] || set.of, plain = x => String(x || '').replace(/^\s*(\d+)\s*\/\s*(\d+)\s*$/, `$1 ${of} $2`); // "1/1" would open as a date
  const rows = [...pieces].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })).map(p => {
    const { count } = tally(steps.filter(s => s.pieceId === p.id));
    return [p.code, p.title, p.type, p.started, p.finished, p.materials, p.technique, dec(p.hours), plain(p.edition), set.ai[p.ai || 'none'], p.aiNote, p.partner, p.listing, ...KINDS.map(k => count[k]), lastSeal(p)];
  });
  const text = '\ufeff' + [set.head, ...rows].map(r => r.map(cell).join(sep)).join('\r\n') + '\r\n';
  return new File([text], `MakerProof_register_${today()}.csv`, { type: 'text/csv' });
}

export async function backupZip(progress) {
  const z = new Zip(), pieces = await db.all('pieces'), steps = await db.all('steps'), settings = await db.all('meta');
  z.add('makerproof.json', JSON.stringify({ app: 'makerproof', version: 1, at: stamp(), pieces, steps: steps.map(({ thumb, ...s }) => s), settings }));
  let i = 0;
  for (const s of steps) {
    const f = await db.get('files', s.fileId);
    if (f) for (const part of ['data', 'poster', 'original']) if (f[part]) z.add(`${part}/${s.fileId}`, f[part]);
    if (s.thumb) z.add(`thumb/${s.fileId}`, s.thumb);
    i++;
    progress?.(i, steps.length);
  }
  return new File([z.blob()], `MakerProof_backup_${today()}.zip`, { type: 'application/zip' });
}

export async function restoreZip(file) {
  const zip = await openZip(file);
  const raw = await zip.read('makerproof.json');
  if (!raw) throw new Error('backup');
  const b = JSON.parse(new TextDecoder().decode(raw));
  if (b.app !== 'makerproof' || !Array.isArray(b.pieces)) throw new Error('backup');
  const here = await db.all('pieces'), byId = new Map(here.map(p => [p.id, p])), codes = new Set(here.map(p => p.code));
  let done = 0;
  for (const p of b.pieces) {
    const old = byId.get(p.id);
    if (old && (old.journal?.length || 0) >= (p.journal?.length || 0)) continue;
    if (!old) { let c = p.code, k = 2; while (codes.has(c)) c = `${p.code}-${k++}`; p.code = c; codes.add(c); }
    await db.put('pieces', p);
    for (const s of b.steps.filter(x => x.pieceId === p.id)) {
      const data = await zip.read(`data/${s.fileId}`);
      if (!data) continue;
      s.thumb = await zip.read(`thumb/${s.fileId}`) || data;
      await db.addStep(p, s, { id: s.fileId, type: s.type, data, poster: await zip.read(`poster/${s.fileId}`), original: await zip.read(`original/${s.fileId}`) });
    }
    done++;
  }
  for (const m of b.settings || []) if (!['next'].includes(m.k) && !(await db.get('meta', m.k))) await db.put('meta', m);
  return done;
}

export async function checkAll(progress) {
  const pieces = await db.all('pieces'), bad = [];
  let n = 0;
  for (const p of pieces) {
    if (await broken(p)) bad.push(p.code);
    for (const s of await db.stepsOf(p.id)) {
      const f = await db.get('files', s.fileId);
      const known = (p.journal || []).some(e => e.op === 'add' && e.sha === s.sha);
      if (!f || !known || await sha256(f.data) !== s.sha) bad.push(`${p.code} #${s.n}`);
      n++;
      progress?.(n);
    }
  }
  return { n, bad };
}
