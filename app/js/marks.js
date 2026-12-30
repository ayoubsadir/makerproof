// The six punch marks. Each has its own cartouche, like the marks struck into silver.
// Shapes use a 48 x 48 box, signs a 24 x 24 box placed at (12, 12).
export const MARKS = {
  materials: {
    shape: 'M8 7h32v18.5C40 34.5 32.5 41 24 44 15.5 41 8 34.5 8 25.5Z',
    sign: 'M6 4.5h12M6 19.5h12M8 4.5v15M16 4.5v15M8 10l8-2.4M8 14l8-2.4M8 18l8-2.4'
  },
  design: {
    shape: 'M24 2.5 45.5 24 24 45.5 2.5 24Z',
    sign: 'M5 19l1.1-4.3L15.6 5.2a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L9.3 17.9 5 19ZM13.8 7l3.2 3.2'
  },
  progress: {
    shape: 'M15.5 4h17L44 15.5v17L32.5 44h-17L4 32.5v-17Z',
    sign: 'M5 4.5h14v7H5ZM10.3 11.5h3.4V20h-3.4Z'
  },
  hands: {
    shape: 'M24 3.5a20.5 20.5 0 1 0 0 41 20.5 20.5 0 1 0 0-41Z',
    sign: 'M7.6 12.6V7a1.35 1.35 0 0 1 2.7 0v4.2M10.3 11V5a1.35 1.35 0 0 1 2.7 0v6M13 11V6a1.35 1.35 0 0 1 2.7 0v5.6M15.7 11.6V8.6a1.3 1.3 0 0 1 2.6 0v6.1c0 3.3-2.3 5.6-5.4 5.6-2.4 0-3.9-1-5-2.8L5.2 13.6c-.9-1.5 1-2.8 2.1-1.5l1.3 1.6'
  },
  finished: {
    shape: 'M12.5 5h23A7.5 7.5 0 0 0 43 12.5v23A7.5 7.5 0 0 0 35.5 43h-23A7.5 7.5 0 0 0 5 35.5v-23A7.5 7.5 0 0 0 12.5 5Z',
    sign: 'M12 3.8l2.4 5 5.5.7-4 3.8 1 5.4L12 16.1l-4.9 2.6 1-5.4-4-3.8 5.5-.7Z'
  },
  receipt: {
    shape: 'M7.5 43.5V20.5a16.5 16.5 0 0 1 33 0v23Z',
    sign: 'M6.5 4h11v16l-2.2-1.5L13.1 20l-2.2-1.5L8.7 20l-2.2-1.5ZM9.3 8.3h5.4M9.3 12h5.4'
  }
};
export const KINDS = Object.keys(MARKS);
export const NEEDED = { progress: 2 };

export function tally(steps) {
  const count = Object.fromEntries(KINDS.map(k => [k, 0]));
  for (const s of steps) if (count[s.kind] !== undefined) count[s.kind]++;
  const struck = Object.fromEntries(KINDS.map(k => [k, count[k] >= (NEEDED[k] || 1)]));
  return { count, struck, total: KINDS.filter(k => struck[k]).length, next: KINDS.find(k => !struck[k]) || 'progress' };
}

export function markSvg(kind, struck, size = 48) {
  const m = MARKS[kind];
  return `<svg class="mark ${struck ? 'struck' : 'blank'}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path class="cart" d="${m.shape}"/>${struck ? `<path class="edge" d="${m.shape}" transform="translate(24 24) scale(.86) translate(-24 -24)"/>` : ''}<path class="sign" transform="translate(12 12)" d="${m.sign}"/></svg>`;
}

// Same drawing on a canvas, for the PDF and the shop picture.
export function drawMark(g, kind, x, y, size, struck, tone = {}) {
  const m = MARKS[kind], k = size / 48;
  const { fill = '#C9983F', edge = '#8F6620', sign = '#0E2F28', blank = '#A9B7B2' } = tone;
  g.save();
  g.translate(x, y); g.scale(k, k);
  g.lineJoin = g.lineCap = 'round';
  const shape = new Path2D(m.shape);
  if (struck) {
    g.fillStyle = fill; g.fill(shape);
    g.strokeStyle = edge; g.lineWidth = 1.4; g.stroke(shape);
    g.save(); g.translate(24, 24); g.scale(.86, .86); g.translate(-24, -24);
    g.globalAlpha = .55; g.lineWidth = 1; g.stroke(shape); g.restore();
  } else {
    g.strokeStyle = blank; g.lineWidth = 1.4; g.setLineDash([3.2, 3]); g.stroke(shape); g.setLineDash([]);
  }
  g.translate(12, 12);
  g.strokeStyle = struck ? sign : blank; g.lineWidth = 1.7;
  g.stroke(new Path2D(m.sign));
  g.restore();
}
