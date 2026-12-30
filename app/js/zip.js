// Small ZIP writer and reader (files are stored, not compressed: photos already are).
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const bytes = d => typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d);

export class Zip {
  constructor() { this.parts = []; this.dir = []; this.at = 0; }

  add(name, data, date = new Date()) {
    const u8 = bytes(data), nm = new TextEncoder().encode(name), crc = crc32(u8);
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, day, true); h.setUint32(14, crc, true);
    h.setUint32(18, u8.length, true); h.setUint32(22, u8.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    // A Blob lets the browser move big files out of memory.
    this.parts.push(new Blob([h.buffer, nm, u8]));
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, day, true); c.setUint32(16, crc, true);
    c.setUint32(20, u8.length, true); c.setUint32(24, u8.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, this.at, true);
    this.dir.push(c.buffer, nm);
    this.at += 30 + nm.length + u8.length;
    this.count = (this.count || 0) + 1;
  }

  blob() {
    const size = this.dir.reduce((s, d) => s + (d.byteLength ?? d.length), 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.count || 0, true); e.setUint16(10, this.count || 0, true);
    e.setUint32(12, size, true); e.setUint32(16, this.at, true);
    return new Blob([...this.parts, ...this.dir, e.buffer], { type: 'application/zip' });
  }
}

// Reads the central directory, then slices each stored file out of the Blob on demand.
export async function openZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip');
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  const d = new DataView(await blob.slice(start, start + size).arrayBuffer());
  const files = new Map();
  let o = 0;
  for (let i = 0; i < count; i++) {
    if (d.getUint32(o, true) !== 0x02014b50) throw new Error('zip');
    const method = d.getUint16(o + 10, true), len = d.getUint32(o + 20, true);
    const n = d.getUint16(o + 28, true), x = d.getUint16(o + 30, true), k = d.getUint16(o + 32, true), at = d.getUint32(o + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(d.buffer, o + 46, n));
    files.set(name, { method, len, at });
    o += 46 + n + x + k;
  }
  return {
    names: [...files.keys()],
    async read(name) {
      const f = files.get(name);
      if (!f) return null;
      if (f.method !== 0) throw new Error('zip');
      const h = new DataView(await blob.slice(f.at, f.at + 30).arrayBuffer());
      const from = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      return blob.slice(from, from + f.len).arrayBuffer();
    }
  };
}
