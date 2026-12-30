import * as db from './store.js';
import { readPhoto, readVideo, stamp, MIN_BYTES } from './photo.js';
import { KINDS, tally, markSvg } from './marks.js';
import { write } from './journal.js';
import * as x from './exports.js';
import { t, setLang, getLang, guess, LANGS, day, dayTime, bytesText, num } from './i18n.js';

const KIT = 'https://batiskills.gumroad.com/l/makerproof';
const root = document.getElementById('app'), live = document.getElementById('live');
const state = { pieces: [], steps: [], who: {}, prefs: {}, q: '', filter: 'all', install: null, kept: true, hit: null };
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------- small helpers ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'svg') e.innerHTML = v;                       // static drawings only, never user text
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && !['list', 'form'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(3).filter(c => c != null && c !== false));
  return e;
}
const ICON = {
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', tag: 'M4 4h8l8 8-8 8-8-8ZM8.2 8.2h.01', dots: 'M5 7h14M5 12h14M5 17h9',
  camera: 'M4 8h3l1.6-2.5h6.8L17 8h3v11H4ZM12 10a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 1 0 0-6.8Z', image: 'M4 5h16v14H4ZM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  out: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6', close: 'M6 6l12 12M18 6 6 18', check: 'M5 12.5l4.5 4.5L19 7.5', play: 'M8 5.5v13l11-6.5Z', next: 'M9 5l7 7-7 7'
};
const icon = (n, s = 22) => h('span', { class: 'ico', 'aria-hidden': 'true', svg: `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[n]}"/></svg>` });
const mark = (k, on, s) => h('span', { class: 'mk', svg: markSvg(k, on, s) });
const urls = new Map();
const thumb = s => { if (!urls.has(s.id)) urls.set(s.id, URL.createObjectURL(new Blob([s.thumb], { type: 'image/jpeg' }))); return urls.get(s.id); };
const when = s => (s.shot || s.at).slice(0, 19);
const stepsFor = id => state.steps.filter(s => s.pieceId === id).sort((a, b) => when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : a.n - b.n);
const go = hash => { if (location.hash === hash) render(); else location.hash = hash; };

let toastTimer;
function toast(text, action, run) {
  clearTimeout(toastTimer);
  live.replaceChildren(h('div', { class: 'toast' }, h('span', null, text), action && h('button', { class: 'link', onclick: () => { live.replaceChildren(); run(); } }, action)));
  toastTimer = setTimeout(() => live.replaceChildren(), action ? 9000 : 3600);
}
const problem = e => toast(e?.name === 'QuotaExceededError' ? t('e_space') : e?.message === 'video-size' ? t('e_video') : ['image', 'type', 'encode'].includes(e?.message) ? t('e_type') : t('e_generic'));

function sheet(title, build, cls = '') {
  const d = h('dialog', { class: 'sheet ' + cls, 'aria-label': title, tabIndex: -1, autofocus: true });
  const close = () => d.close();
  d.append(h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'round', 'aria-label': t('close'), onclick: close }, icon('close'))), h('div', { class: 'sheet-body' }, build(close, d)));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d) close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
const ask = (text, yes) => new Promise(ok => {
  let answer = false;
  sheet(yes, close => [h('p', { class: 'lead' }, text), h('div', { class: 'row' },
    h('button', { class: 'btn quiet', onclick: close }, t('cancel')),
    h('button', { class: 'btn danger', onclick: () => { answer = true; close(); } }, yes))]).addEventListener('close', () => ok(answer));
});
async function busy(text, work) {
  const label = h('p', null, text), d = h('dialog', { class: 'busy' }, h('span', { class: 'mk beat', svg: markSvg('progress', true, 56) }), label);
  d.addEventListener('cancel', e => e.preventDefault());
  document.body.append(d); d.showModal();
  await new Promise(r => setTimeout(r, 40));
  try { return await work(s => { label.textContent = `${text} ${s}`; }); } finally { d.close(); d.remove(); }
}

/* ---------- data ---------- */
async function load() { [state.pieces, state.steps] = await Promise.all([db.all('pieces'), db.all('steps')]); }

async function newCode() {
  let next = await db.meta('next', 1), code;
  do { code = `${state.prefs.prefix}-${String(next++).padStart(4, '0')}`; } while (state.pieces.some(p => p.code === code));
  await db.setMeta('next', next);
  return code;
}

async function addFiles(piece, files, kind, source, note = '') {
  if (!files.length) return;
  const before = tally(stepsFor(piece.id)).struck;
  let done = 0, failed = null;
  await busy(t('working'), async say => {
    for (const f of files) {
      if (files.length > 1) say(`${done + 1}/${files.length}`);
      try {
        const video = f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
        const r = video ? await readVideo(f) : await readPhoto(f, state.prefs.originals);
        const at = stamp(), draft = structuredClone(piece), fileId = db.uid();
        await write(draft, { at, op: 'add', sha: r.sha, kind });
        const step = {
          id: db.uid(), pieceId: piece.id, fileId, n: Math.max(0, ...state.steps.filter(s => s.pieceId === piece.id).map(s => s.n)) + 1,
          kind, note, at, shot: r.shot, source, media: r.media, type: r.type, size: r.size, sha: r.sha, originalSha: r.originalSha, w: r.w, h: r.h, seconds: r.seconds || null, thumb: r.thumb
        };
        draft.touched = at;
        await db.addStep(draft, step, { id: fileId, type: r.type, data: r.data, poster: r.poster || null, original: r.original || null });
        Object.assign(piece, draft); state.steps.push(step); done++;
      } catch (e) { failed = e; console.warn(e); if (e?.name === 'QuotaExceededError') break; }
    }
  });
  const after = tally(stepsFor(piece.id)).struck;
  state.hit = KINDS.find(k => after[k] && !before[k]) || null;
  if (done && !state.kept) state.kept = await db.askToKeep();
  render();
  if (failed) problem(failed); else toast(`${t('k_' + kind)} +${done}`);
}

const savePiece = async p => { p.touched = stamp(); await db.put('pieces', p); };

/* ---------- list ---------- */
function brand() {
  return h('span', { class: 'brand' }, h('span', { class: 'mk', svg: '<svg width="30" height="30" viewBox="0 0 48 48" aria-hidden="true"><path d="M15.5 3h17L45 15.5v17L32.5 45h-17L3 32.5v-17Z" fill="#C9983F"/><path d="M17 7h14l10 10v14L31 41H17L7 31V17Z" fill="none" stroke="#8F6620" stroke-width="1.4"/><path d="M12.6 30.5V18l4.7 6.6L22 18v12.5M27.4 30.5V18h4a4 4 0 0 1 0 8h-4" fill="none" stroke="#0E2F28" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>' }), 'MakerProof');
}

function dock(active) {
  const tab = (id, name, ic, hash) => h('a', { class: 'tab', href: hash, 'aria-current': active === id ? 'page' : null }, icon(ic), h('span', null, name));
  return h('nav', { class: 'dock' }, tab('list', t('pieces'), 'tag', '#/'), h('button', { class: 'add', onclick: newPiece }, icon('plus', 24), h('span', null, t('new_piece'))), tab('more', t('more'), 'dots', '#/more'));
}

function tagCard(p) {
  const steps = stepsFor(p.id), { struck, total } = tally(steps), cover = steps.length && x.coverStep(steps);
  return h('li', null, h('a', { class: 'tag', href: `#/piece/${p.id}` },
    h('span', { class: 'tag-text' }, h('span', { class: 'code' }, p.code), h('strong', null, p.title), h('span', { class: 'strip', role: 'img', 'aria-label': t('marks_n', { n: total }) }, KINDS.map(k => mark(k, struck[k], 24)))),
    cover ? h('img', { src: thumb(cover), alt: '', width: 92, height: 92, loading: 'lazy' }) : h('span', { class: 'noimg' }, icon('camera', 26))));
}

function listView() {
  const have = state.pieces.length;
  if (!have) return [h('header', { class: 'bar' }, brand()), h('main', { class: 'empty' },
    h('div', { class: 'panel wide', 'aria-hidden': 'true' }, KINDS.map((k, i) => mark(k, i < 4, 62))),
    h('h1', null, t('empty_t')), h('p', null, t('empty_b')),
    h('button', { class: 'btn', onclick: newPiece }, t('empty_c')), h('p', { class: 'fine' }, t('empty_p')), installCard()), dock('list')];
  const list = h('ul', { class: 'tags' });
  const fill = () => {
    const q = state.q.trim().toLowerCase();
    const shown = state.pieces.filter(p => {
      const full = tally(stepsFor(p.id)).total === 6;
      return (state.filter === 'all' || (state.filter === 'full') === full) && (!q || [p.code, p.title, p.materials, p.type].join(' ').toLowerCase().includes(q));
    }).sort((a, b) => (b.touched || '').localeCompare(a.touched || ''));
    list.replaceChildren(...(shown.length ? shown.map(tagCard) : [h('li', { class: 'fine' }, t('none_found'))]));
  };
  fill();
  const chip = (id, name) => h('button', { class: 'chip', 'aria-pressed': String(state.filter === id), onclick: e => { state.filter = id; e.currentTarget.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === e.currentTarget))); fill(); } }, name);
  return [h('header', { class: 'bar' }, brand()), h('main', null,
    !state.kept && state.steps.length > 0 && h('p', { class: 'notice' }, t('lost_storage')),
    have > 3 && h('input', { class: 'search', type: 'search', placeholder: t('search'), 'aria-label': t('search'), value: state.q, oninput: e => { state.q = e.target.value; fill(); } }),
    have > 2 && h('div', { class: 'chips' }, chip('all', t('all')), chip('open', t('open')), chip('full', t('full'))),
    list, installCard()), dock('list')];
}

function installCard() {
  if (standalone() || (!state.install && !ios && !/android/i.test(navigator.userAgent))) return null;
  return h('button', { class: 'card act', onclick: installHelp }, h('span', null, h('strong', null, t('install')), h('small', null, t('install_h'))), icon('next', 18));
}
async function installHelp() {
  if (state.install) { state.install.prompt(); const r = await state.install.userChoice; state.install = null; if (r.outcome === 'accepted') toast(t('installed')); render(); return; }
  const steps = ios ? ['ios_1', 'ios_2', 'ios_3'] : ['other_1', 'other_2'];
  sheet(t('install'), () => h('ol', { class: 'numbered' }, steps.map(s => h('li', null, t(s)))));
}

function typeList(id) { return h('datalist', { id }, t('types').map(v => h('option', { value: v }))); }

function newPiece() {
  sheet(t('new_piece'), close => {
    const title = h('input', { id: 'nt', required: true, maxLength: 90, placeholder: t('f_title_ph'), autocomplete: 'off', enterKeyHint: 'next' });
    const type = h('input', { id: 'ny', maxLength: 40, placeholder: t('f_type_ph'), list: 'types-new', autocomplete: 'off' });
    const started = h('input', { id: 'ns', type: 'date', value: stamp().slice(0, 10) });
    return h('form', { onsubmit: async e => {
      e.preventDefault();
      if (!title.value.trim()) { title.focus(); return; }
      const at = stamp(), p = { id: db.uid(), code: await newCode(), title: title.value.trim(), type: type.value.trim(), started: started.value, finished: '', materials: '', technique: '', hours: '', edition: '', partner: '', ai: 'none', aiNote: '', listing: '', notes: '', created: at, touched: at, journal: [] };
      await db.put('pieces', p); state.pieces.push(p); close(); go(`#/piece/${p.id}`);
    } }, field('nt', t('f_title'), title), field('ny', t('f_type'), type), typeList('types-new'), field('ns', t('f_started'), started), h('button', { class: 'btn' }, t('save')));
  });
}
const field = (id, label, input, hint) => h('div', { class: 'field' }, h('label', { htmlFor: id }, label), input, hint && h('small', null, hint));

/* ---------- piece ---------- */
function fileButton(label, ic, props, onfiles, cls = 'btn') {
  const input = h('input', { type: 'file', class: 'sr', ...props, onchange: e => { const f = [...e.target.files]; e.target.value = ''; onfiles(f); } });
  if (props.capture) input.setAttribute('capture', props.capture);
  return h('label', { class: cls }, input, icon(ic), h('span', null, label));
}

function addSheet(p, kind) {
  sheet(t('k_' + kind), close => [h('p', { class: 'lead' }, t('h_' + kind)), h('div', { class: 'row' },
    fileButton(t('take'), 'camera', { accept: 'image/*', capture: 'environment' }, f => { close(); addFiles(p, f, kind, 'camera'); }),
    fileButton(t('pick'), 'image', { accept: 'image/*,video/*', multiple: true }, f => { close(); addFiles(p, f, kind, 'gallery'); }, 'btn quiet'))]);
}

function kindSheet(p, files, source) {
  if (!files.length) return;
  let kind = tally(stepsFor(p.id)).next;
  sheet(t('shows'), close => {
    const note = h('input', { id: 'kn', placeholder: t('note_ph'), maxLength: 160 });
    const pick = h('div', { class: 'kinds', role: 'radiogroup', 'aria-label': t('shows') }, KINDS.map(k => h('button', { type: 'button', class: 'kind', role: 'radio', 'aria-checked': String(k === kind), onclick: e => { kind = k; pick.querySelectorAll('.kind').forEach(b => b.setAttribute('aria-checked', String(b === e.currentTarget))); } }, mark(k, true, 40), h('span', null, t('k_' + k)))));
    return h('form', { onsubmit: e => { e.preventDefault(); close(); addFiles(p, files, kind, source, note.value.trim()); } }, pick, field('kn', t('note'), note), h('button', { class: 'btn' }, t('save')));
  });
}

function pieceView(id) {
  const p = state.pieces.find(q => q.id === id);
  if (!p) { go('#/'); return []; }
  const steps = stepsFor(id), { count, struck, total } = tally(steps), hit = state.hit;
  state.hit = null;
  const missing = KINDS.filter(k => !struck[k]).map(k => t('k_' + k)).join(', ');
  const board = h('section', { class: 'panel', 'aria-label': t('marks_n', { n: total }) }, KINDS.map(k => h('button', { class: 'punch' + (k === hit ? ' hit' : ''), onclick: () => addSheet(p, k), 'aria-label': `${t('k_' + k)}: ${count[k]}` }, mark(k, struck[k], 64), h('span', null, t('k_' + k)), h('small', null, k === 'progress' && count[k] < 2 ? `${count[k]}/2` : String(count[k])))));
  return [
    h('header', { class: 'bar' }, h('a', { class: 'round', href: '#/', 'aria-label': t('back') }, icon('back')), h('span', { class: 'code grow' }, p.code), h('button', { class: 'btn small', onclick: () => exportSheet(p) }, icon('out', 18), t('export'))),
    h('main', { class: 'piece' },
      h('h1', null, p.title), h('p', { class: 'fine' }, [p.type, day(p.started)].filter(Boolean).join('  ·  ')),
      board, h('p', { class: 'missing' }, total === 6 ? t('all_marks') : t('missing', { list: missing })),
      h('section', null, h('h2', null, t('timeline')), steps.length ? h('ol', { class: 'steps' }, steps.map(s => h('li', null, h('button', { class: 'step', onclick: () => viewer(p, s) },
        h('span', { class: 'pic' }, h('img', { src: thumb(s), alt: '', width: 76, height: 76, loading: 'lazy' }), s.media === 'video' && h('span', { class: 'play' }, icon('play', 18))),
        h('span', { class: 'step-text' }, h('strong', null, t('k_' + s.kind)), h('span', null, dayTime(s.shot || s.at)), s.note && h('em', null, s.note)), icon('next', 16))))) : h('p', { class: 'fine' }, t('add_first'))),
      details(p),
      h('section', { class: 'end' }, h('button', { class: 'link', onclick: () => duplicate(p) }, t('duplicate')), h('button', { class: 'link red', onclick: () => removePiece(p, steps) }, t('delete_piece')))),
    h('div', { class: 'dock two' },
      fileButton(t('take'), 'camera', { accept: 'image/*', capture: 'environment' }, f => kindSheet(p, f, 'camera')),
      fileButton(t('pick'), 'image', { accept: 'image/*,video/*', multiple: true }, f => kindSheet(p, f, 'gallery'), 'btn quiet'))
  ];
}

function details(p) {
  const put = (k, v) => { p[k] = v; savePiece(p).catch(problem); if (k === 'title') { const h1 = root.querySelector('h1'); if (h1) h1.textContent = v || p.code; } };
  const input = (k, props = {}, tag = 'input') => h(tag, { id: 'd-' + k, value: p[k] ?? '', onchange: e => put(k, e.target.value.trim()), ...props });
  const aiNote = h('div', { hidden: p.ai !== 'design' }, field('d-aiNote', t('f_ai_note'), input('aiNote', { maxLength: 160 })));
  const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('f_ai') }, [['none', 'ai_none'], ['text', 'ai_text'], ['design', 'ai_design']].map(([v, k]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(p.ai === v), onclick: e => { seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b === e.currentTarget))); aiNote.hidden = v !== 'design'; put('ai', v); } }, t(k))));
  return h('section', { class: 'details' }, h('h2', null, t('details')),
    field('d-title', t('f_title'), input('title', { maxLength: 90 })),
    field('d-type', t('f_type'), input('type', { maxLength: 40, list: 'types-edit' })), typeList('types-edit'),
    field('d-materials', t('f_materials'), input('materials', { rows: 2, maxLength: 240 }, 'textarea')),
    field('d-technique', t('f_technique'), input('technique', { maxLength: 160 })),
    h('div', { class: 'pair' }, field('d-started', t('f_started'), input('started', { type: 'date' })), field('d-finished', t('f_finished'), input('finished', { type: 'date' }))),
    h('div', { class: 'pair' }, field('d-hours', t('f_hours'), input('hours', { inputMode: 'decimal', maxLength: 7, onchange: e => { const v = e.target.value.trim().replace(',', '.'); const ok = v === '' || (Number.isFinite(+v) && +v >= 0); if (ok) put('hours', v); else e.target.value = p.hours; } })), field('d-edition', t('f_edition'), input('edition', { maxLength: 40, placeholder: t('f_edition_ph') }))),
    field('d-partner', t('f_partner'), input('partner', { maxLength: 120, placeholder: t('f_partner_ph') })),
    h('div', { class: 'field' }, h('span', { class: 'label' }, t('f_ai')), seg), aiNote,
    field('d-listing', t('f_listing'), input('listing', { type: 'url', maxLength: 400, placeholder: 'https://' })),
    field('d-notes', t('f_private'), input('notes', { rows: 3, maxLength: 2000 }, 'textarea')));
}

async function duplicate(p) {
  const at = stamp();
  const c = { ...structuredClone(p), id: db.uid(), code: await newCode(), started: at.slice(0, 10), finished: '', listing: '', notes: '', hours: '', created: at, touched: at, journal: [] };
  await db.put('pieces', c); state.pieces.push(c); go(`#/piece/${c.id}`); scrollTo(0, 0); toast(c.code);
}
async function removePiece(p, steps) {
  if (!await ask(t('delete_piece_q', { t: p.title, n: steps.length }), t('remove'))) return;
  await db.dropPiece(p, steps);
  state.pieces = state.pieces.filter(q => q !== p); state.steps = state.steps.filter(s => s.pieceId !== p.id);
  go('#/');
}

function viewer(p, s) {
  let changed = false;
  sheet(t('k_' + s.kind), (close) => {
    const stage = h('div', { class: 'stage' }, h('img', { src: thumb(s), alt: '' }));
    db.get('files', s.fileId).then(f => {
      if (!f) return;
      const url = URL.createObjectURL(new Blob([f.data], { type: f.type }));
      stage.replaceChildren(s.media === 'video' ? h('video', { src: url, controls: true, playsInline: true }) : h('img', { src: url, alt: s.note || t('k_' + s.kind) }));
      stage.closest('dialog')?.addEventListener('close', () => URL.revokeObjectURL(url));
    });
    const kind = h('select', { id: 'v-kind', onchange: async e => {
      const draft = structuredClone(p); await write(draft, { at: stamp(), op: 'kind', sha: s.sha, kind: e.target.value });
      s.kind = e.target.value; await db.saveStep(draft, s); Object.assign(p, draft); changed = true;
    } }, KINDS.map(k => h('option', { value: k, selected: k === s.kind }, t('k_' + k))));
    const note = h('textarea', { id: 'v-note', rows: 2, maxLength: 160, placeholder: t('note_ph'), value: s.note || '', onchange: async e => { s.note = e.target.value.trim(); await db.saveStep(p, s); changed = true; } });
    const line = (a, b) => b && [h('dt', null, a), h('dd', null, b)];
    return [stage, field('v-kind', t('shows'), kind), field('v-note', t('note'), note),
      h('dl', null, line(t('taken'), s.shot && dayTime(s.shot)), line(t('added'), `${dayTime(s.at)}, ${t(s.source === 'camera' ? 'from_camera' : 'from_gallery')}`), line(t('size'), `${bytesText(s.size)}, ${s.w} × ${s.h}`), line(t('fingerprint'), h('code', null, s.sha))),
      h('button', { class: 'link red', onclick: async () => {
        if (!await ask(t('delete_step_q'), t('remove'))) return;
        const draft = structuredClone(p); await write(draft, { at: stamp(), op: 'remove', sha: s.sha, kind: s.kind });
        await db.dropStep(draft, s); Object.assign(p, draft); state.steps = state.steps.filter(q => q !== s); changed = true; close();
      } }, t('remove'))];
  }, 'tall').addEventListener('close', () => { if (changed) render(); });
}

/* ---------- export ---------- */
function deliver(files, text) {
  const list = Array.isArray(files) ? files : [files];
  sheet(t('ready'), close => {
    const image = list.length === 1 && list[0].type.startsWith('image/');
    const canShare = navigator.canShare?.({ files: list });
    const save = () => list.forEach((f, i) => setTimeout(() => {
      const a = h('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }, i * 350));
    return [image && h('img', { class: 'preview', src: URL.createObjectURL(list[0]), alt: '' }),
      h('ul', { class: 'files' }, list.slice(0, 13).map(f => h('li', null, h('span', null, f.name), h('small', null, bytesText(f.size))))),
      text && h('p', { class: 'fine' }, text),
      h('div', { class: 'row' }, canShare && h('button', { class: 'btn', onclick: async () => { try { await navigator.share({ files: list }); close(); } catch (e) { if (e.name !== 'AbortError') save(); } } }, icon('out', 20), t('share')),
        h('button', { class: canShare ? 'btn quiet' : 'btn', onclick: () => { save(); } }, t('download')))];
  });
}
const make = async work => { try { deliver(await busy(t('working'), work)); } catch (e) { console.error(e); problem(e); } };

function needName(then) {
  if (state.who.name || state.who.shop) return then();
  sheet(t('maker'), close => {
    const n = h('input', { id: 'w-n', maxLength: 80, autocomplete: 'name', required: true }), s = h('input', { id: 'w-s', maxLength: 80, autocomplete: 'organization' });
    return h('form', { onsubmit: async e => { e.preventDefault(); if (!n.value.trim()) return n.focus(); state.who = { ...state.who, name: n.value.trim(), shop: s.value.trim() }; await db.setMeta('who', state.who); close(); then(); } },
      h('p', { class: 'lead' }, t('need_name')), field('w-n', t('f_maker'), n), field('w-s', t('f_shop'), s), h('button', { class: 'btn' }, t('save')));
  });
}

function exportSheet(p) {
  const steps = stepsFor(p.id), paper = state.prefs.paper;
  const item = (title, hint, run, photos = true) => h('button', { class: 'card act', onclick: e => { if (photos && !steps.length) return toast(t('need_photo')); e.currentTarget.closest('dialog').close(); run(); } }, h('span', null, h('strong', null, title), h('small', null, hint)), icon('next', 18));
  sheet(t('export'), () => [
    item(t('x_record'), t('x_record_h'), () => needName(() => make(() => x.recordPdf(p, steps, state.who, paper)))),
    item(t('x_cert'), t('x_cert_h'), () => needName(() => make(() => x.certificatePdf(p, steps, state.who, paper)))),
    item(t('x_story'), t('x_story_h'), () => needName(() => make(() => x.storyImage(p, steps, state.who)))),
    item(t('x_appeal'), t('x_appeal_h'), () => appealSheet(p, steps)),
    item(t('x_text'), t('x_text_h'), () => textSheet(p), false)]);
}

function textSheet(p) {
  const text = x.listingText(p, state.who);
  sheet(t('x_text'), () => {
    const area = h('textarea', { rows: 7, value: text, 'aria-label': t('x_text') });
    return [area, h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(area.value); } catch { area.select(); document.execCommand('copy'); } toast(t('copied')); } }, t('copy'))];
  });
}

function appealSheet(p, steps) {
  const chosen = x.pickForAppeal(steps, 11);
  sheet(t('x_appeal'), (close) => {
    const count = h('strong'), run = h('button', { class: 'btn', onclick: () => { close(); make(async () => { const f = await x.evidenceFiles(p, steps, chosen); return navigator.canShare?.({ files: f }) ? f : x.zipOf(f, `${p.code}_appeal_files.zip`); }); } });
    const show = () => { count.textContent = t('appeal_pick', { n: chosen.size }); run.textContent = t('prepare', { n: chosen.size }); run.disabled = !chosen.size; };
    show();
    return [h('p', { class: 'lead' }, t('appeal_tip')), count, h('div', { class: 'picker' }, steps.map(s => h('button', { class: 'pickme', 'aria-pressed': String(chosen.has(s.id)), 'aria-label': `${t('k_' + s.kind)} ${dayTime(s.shot || s.at)}`, onclick: e => {
      if (chosen.has(s.id)) chosen.delete(s.id); else if (chosen.size < 12) chosen.add(s.id); else return;
      e.currentTarget.setAttribute('aria-pressed', String(chosen.has(s.id))); show();
    } }, h('img', { src: thumb(s), alt: '' }), h('span', null, t('k_' + s.kind)), s.size <= MIN_BYTES && h('small', null, t('small')), h('i', null, icon('check', 16))))), run];
  }, 'tall');
}

/* ---------- more ---------- */
function moreView() {
  const who = (k, props) => h('input', { id: 'm-' + k, value: state.who[k] || '', maxLength: 120, onchange: e => { state.who[k] = e.target.value.trim(); db.setMeta('who', state.who); }, ...props });
  const pref = (k, v) => { state.prefs[k] = v; return db.setMeta('prefs', state.prefs); };
  const act = (title, hint, run) => h('button', { class: 'card act', onclick: run }, h('span', null, h('strong', null, title), h('small', null, hint)), icon('next', 18));
  const space = h('p', { class: 'fine' });
  db.room().then(r => { if (r) space.textContent = t('space', { a: bytesText(r.usage) }); });
  return [h('header', { class: 'bar' }, brand()), h('main', { class: 'more' },
    installCard(),
    h('section', null, h('h2', null, t('maker')), h('p', { class: 'fine' }, t('maker_h')),
      field('m-name', t('f_maker'), who('name', { autocomplete: 'name' })), field('m-shop', t('f_shop'), who('shop', { autocomplete: 'organization' })), field('m-place', t('f_place'), who('place')), field('m-link', t('f_link'), who('link', { type: 'url', placeholder: 'https://' }))),
    h('section', null, h('h2', null, t('data')),
      act(t('backup'), state.prefs.backup ? t('last_backup', { d: day(state.prefs.backup) }) : t('backup_h'), async () => { if (!state.pieces.length) return toast(t('empty_c')); await make(say => x.backupZip((a, b) => say(`${a}/${b}`))); await pref('backup', stamp()); render(); }),
      h('label', { class: 'card act' }, h('input', { type: 'file', class: 'sr', accept: '.zip,application/zip', onchange: async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try { const n = await busy(t('working'), () => x.restoreZip(f)); await load(); render(); toast(t('restored', { n })); } catch (err) { console.warn(err); toast(t('restore_bad')); }
      } }), h('span', null, h('strong', null, t('restore')), h('small', null, t('restore_h'))), icon('next', 18)),
      act(t('x_csv'), t('x_csv_h'), () => state.pieces.length ? deliver(x.registerCsv(state.pieces, state.steps)) : toast(t('empty_c'))),
      act(t('check'), t('check_h'), async () => { const r = await busy(t('working'), say => x.checkAll(n => say(String(n)))); sheet(t('check'), () => h('p', { class: 'lead' }, r.bad.length ? t('check_bad', { n: r.bad.length, list: r.bad.join(', ') }) : t('check_ok', { n: r.n }))); }),
      space),
    h('section', null, h('h2', null, t('settings')),
      field('m-lang', t('language'), h('select', { id: 'm-lang', onchange: async e => { setLang(e.target.value); await pref('lang', e.target.value); render(); } }, Object.entries(LANGS).map(([k, n]) => h('option', { value: k, selected: k === getLang() }, n)))),
      h('div', { class: 'pair' }, field('m-prefix', t('prefix'), h('input', { id: 'm-prefix', value: state.prefs.prefix, maxLength: 6, autocapitalize: 'characters', onchange: e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MP'; e.target.value = v; pref('prefix', v); } })),
        field('m-paper', t('paper'), h('select', { id: 'm-paper', onchange: e => pref('paper', e.target.value) }, [['a4', 'A4'], ['letter', 'US Letter']].map(([v, n]) => h('option', { value: v, selected: v === state.prefs.paper }, n))))),
      h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!state.prefs.originals, onchange: e => pref('originals', e.target.checked) }), h('span', null, h('strong', null, t('originals')), h('small', null, t('originals_h'))))),
    h('section', { class: 'kit' }, h('h2', null, t('kit_t')), h('p', null, t('kit_h')), h('a', { class: 'btn quiet', href: KIT, target: '_blank', rel: 'noopener' }, t('kit_c'))),
    h('section', null, h('h2', null, t('limits')), h('p', null, t('limits_b')), h('p', null, t('privacy')), h('p', { class: 'fine' }, t('indep'))),
    h('section', { class: 'end' }, h('button', { class: 'link', onclick: async () => { const d = { title: 'MakerProof', text: t('tell_text'), url: x.SITE }; if (navigator.share) navigator.share(d).catch(() => {}); else { await navigator.clipboard?.writeText(`${d.text} ${d.url}`); toast(t('copied')); } } }, t('tell')),
      h('a', { class: 'link', href: '../' }, t('site')),
      h('button', { class: 'link red', onclick: async () => { if (await ask(t('wipe_q'), t('wipe'))) { await db.wipe(); await start(); go('#/'); } } }, t('wipe')))), dock('more')];
}

/* ---------- start ---------- */
function render() {
  const [, page, id] = location.hash.split('/');
  root.replaceChildren(...(page === 'piece' ? pieceView(id) : page === 'more' ? moreView() : listView()));
  document.title = page === 'piece' ? `${state.pieces.find(p => p.id === id)?.code || ''} MakerProof`.trim() : 'MakerProof';
}

async function start() {
  state.prefs = { prefix: 'MP', paper: /^(en-US|en-CA|es-MX)$/i.test(navigator.language || '') ? 'letter' : 'a4', originals: false, ...(await db.meta('prefs', {})) };
  state.who = await db.meta('who', {});
  setLang(state.prefs.lang || guess());
  await load();
  state.kept = navigator.storage?.persisted ? await navigator.storage.persisted() : true;
}

addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); state.install = e; if (!location.hash.startsWith('#/piece')) render(); });
addEventListener('appinstalled', () => { state.install = null; render(); });

start().then(() => { render(); document.documentElement.classList.add('on'); }).catch(e => { console.error(e); root.replaceChildren(h('main', { class: 'empty' }, h('p', null, t('e_generic')))); });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('../sw.js', { scope: '../' }).then(reg => {
    const offer = w => toast(t('update'), t('reload'), () => { w.postMessage('now'); });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
  }).catch(e => console.warn(e));
  let once = false;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !once) { once = true; location.reload(); } });
}
