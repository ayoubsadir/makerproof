// Photos: read the camera date, shrink, strip location data, fingerprint.
export const MAX_SIDE = 2400;
export const MIN_BYTES = 120 * 1024;           // some marketplaces refuse files of 120 KB or less
export const MAX_VIDEO_BYTES = 120 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 180;

export async function sha256(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Local time with its offset, e.g. 2026-12-30T14:05:09+01:00
export function stamp(date = new Date()) {
  const p = n => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const o = -date.getTimezoneOffset();
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}${o < 0 ? '-' : '+'}${p(o / 60)}:${p(o % 60)}`;
}

// DateTimeOriginal from a JPEG, or null. Location tags are never read.
export function cameraDate(buf) {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o < v.byteLength - 12) {
      const marker = v.getUint16(o), len = v.getUint16(o + 2);
      if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiffDate(v, o + 10);
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) return null;
      o += 2 + len;
    }
  } catch { /* damaged or unusual metadata: treat as absent */ }
  return null;
}

function tiffDate(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
  const dir = o => {
    const r = {}, n = u16(o);
    for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; r[u16(e)] = { n: u32(e + 4), at: e + 8 }; }
    return r;
  };
  const text = x => {
    if (!x || x.n <= 4) return null;
    const o = t + u32(x.at); let s = '';
    for (let i = 0; i < x.n - 1; i++) s += String.fromCharCode(v.getUint8(o + i));
    return s;
  };
  const d0 = dir(t + u32(t + 4));
  let d = null, z = null;
  if (d0[0x8769]) {
    const ex = dir(t + u32(d0[0x8769].at));
    d = text(ex[0x9003]) || text(ex[0x9004]);
    z = text(ex[0x9011]) || text(ex[0x9010]);
  }
  d = d || text(d0[0x0132]);
  if (!d || !/^[12]\d{3}:\d\d:\d\d \d\d:\d\d:\d\d/.test(d)) return null;
  return d.slice(0, 10).replace(/:/g, '-') + 'T' + d.slice(11, 19) + (/^[+-]\d\d:\d\d$/.test(z || '') ? z : '');
}

function loadImage(url) {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('image'));
    i.src = url;
  });
}

export const toBlob = (canvas, type = 'image/jpeg', q = 0.9) =>
  new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('encode')), type, q));

function draw(source, sw, sh, max) {
  const k = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

function square(source, sw, sh, side) {
  const s = Math.min(sw, sh), c = document.createElement('canvas');
  c.width = c.height = side;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, (sw - s) / 2, (sh - s) / 2, s, s, 0, 0, side, side);
  return c;
}

export async function readPhoto(file, keepOriginal) {
  const raw = await file.arrayBuffer();
  const shot = cameraDate(raw);
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error('image');
    const c = draw(img, w, h, MAX_SIDE);
    let blob = await toBlob(c, 'image/jpeg', 0.9);
    for (const q of [0.96, 1]) { if (blob.size > MIN_BYTES) break; blob = await toBlob(c, 'image/jpeg', q); }
    const thumb = await toBlob(square(img, w, h, 360), 'image/jpeg', 0.82);
    const data = await blob.arrayBuffer();
    return {
      media: 'photo', type: 'image/jpeg', data, thumb: await thumb.arrayBuffer(),
      original: keepOriginal ? raw : null, originalType: keepOriginal ? (file.type || 'image/jpeg') : null,
      originalSha: await sha256(raw), sha: await sha256(data), size: data.byteLength,
      w: c.width, h: c.height, shot
    };
  } finally { URL.revokeObjectURL(url); }
}

export async function readVideo(file) {
  if (file.size > MAX_VIDEO_BYTES) throw new Error('video-size');
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  try {
    await new Promise((ok, no) => {
      const stop = setTimeout(() => no(new Error('type')), 15000);
      v.onloadedmetadata = () => { clearTimeout(stop); ok(); };
      v.onerror = () => { clearTimeout(stop); no(new Error('type')); };
      v.src = url;
      v.load();
    });
    if (Number.isFinite(v.duration) && v.duration > MAX_VIDEO_SECONDS) throw new Error('video-size');
    // Safari on iPhone loads no picture until playback is asked for.
    if (v.readyState < 2) await Promise.race([v.play().then(() => v.pause(), () => {}), new Promise(ok => setTimeout(ok, 2000))]);
    await new Promise(ok => {
      const go = setTimeout(ok, 3000);
      v.onseeked = () => { clearTimeout(go); ok(); };
      v.currentTime = Math.min(1, (v.duration || 2) / 2);
    });
    const w = v.videoWidth || 640, h = v.videoHeight || 480;
    const thumb = await toBlob(square(v, w, h, 360), 'image/jpeg', 0.82);
    const poster = await toBlob(draw(v, w, h, 1280), 'image/jpeg', 0.86);
    const data = await file.arrayBuffer();
    const sha = await sha256(data);
    return {
      media: 'video', type: file.type || 'video/mp4', data, thumb: await thumb.arrayBuffer(),
      poster: await poster.arrayBuffer(), original: null, originalSha: sha, sha, size: data.byteLength,
      w, h, seconds: Math.round(v.duration || 0), shot: file.lastModified ? stamp(new Date(file.lastModified)) : null
    };
  } finally { v.removeAttribute('src'); v.load?.(); URL.revokeObjectURL(url); }
}

export async function bitmap(buf, type = 'image/jpeg') {
  const url = URL.createObjectURL(new Blob([buf], { type }));
  try { return await loadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
