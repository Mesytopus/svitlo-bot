// Draws the plan-versus-actual chart as a PNG, pixel by pixel, without a graphics library.
import { DEFAULT_QUEUE } from './config.js';
import { getKV, setKV } from './db.js';
import { todayOut } from './messages.js';
import { randomCode } from './telegram-api.js';
import { dayKey, lday, now, parts, tzOffset } from './time.js';

export async function imgSec(env) {
  let s = await getKV(env, 'imgsec');
  if (!s) {
    s = randomCode().slice(0, 16);
    await setKV(env, 'imgsec', s);
  }
  return s;
}

export function fnv(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export async function photoSrc(env, g, t) {
  const [, , iv] = await todayOut(env, t);
  const td = g && g.days && g.days[dayKey(t)],
    tm = g && g.days && g.days[dayKey(t + 86400)];
  const key = fnv(
    `${dayKey(t)}|${td || ''}|${tm || ''}|${(g && g.queue) || ''}|${iv
      .filter(([a, b]) => b - a >= 300)
      .map(([a, b]) => Math.floor(a / 60) + '-' + (b >= t - 1 ? 'n' : Math.floor(b / 60)))
      .join(',')}|${Math.floor(lday(t, tzOffset(t)) / 300)}`,
  );
  const im = await getKV(env, 'img');
  if (im && im.k === key && im.f) return { key, src: im.f };
  const origin = await getKV(env, 'origin');
  if (!origin) return null;
  return { key, src: `${origin}/chart.png?k=${key}&s=${await imgSec(env)}`, url: true };
}

export async function keepFid(env, ps, res) {
  const p = res && res.result && res.result.photo;
  if (ps && ps.url && p && p.length) await setKV(env, 'img', { k: ps.key, f: p[p.length - 1].file_id });
}

export async function chartRoute(env, url) {
  const sec = await getKV(env, 'imgsec');
  if (!sec || url.searchParams.get('s') !== sec) return new Response('forbidden', { status: 403 });
  const t = now();
  const [, , iv] = await todayOut(env, t);
  const png = await chartPng(env, await getKV(env, 'gpv'), iv, t);
  return png
    ? new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } })
    : new Response('no atlas', { status: 503 });
}

export let ATL = null;

export const CW = 960,
  CH = 752,
  CX0 = 40,
  CX1 = 920;

export const PAL = [
  ['#FFFFFF', '#1C1C1E'],
  ['#E5E5EA', '#1C1C1E'],
  ['#98989F', '#1C1C1E'],
  ['#FFFFFF', '#FF453A'],
  ['#2C2C2E', '#1C1C1E'],
  ['#FFD60A', '#2C2C2E'],
  ['#4A4A4E', '#2C2C2E'],
  ['#FF453A', '#1C1C1E'],
  ['#FFD60A', '#1C1C1E'],
  ['#4A4A4E', '#1C1C1E'],
  ['#98989F', '#2C2C2E'],
];

export async function atlas(env) {
  if (ATL) return ATL;
  const a = await getKV(env, 'atlas');
  if (!a) return null;
  const b = atob(a.d),
    z = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) z[i] = b.charCodeAt(i);
  ATL = {
    m: a.m,
    raw: new Uint8Array(
      await new Response(
        new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate')),
      ).arrayBuffer(),
    ),
  };
  return ATL;
}

export function segs48(str) {
  const S = [];
  for (let i = 0; i < 48; i++) {
    const on = str[i] === '0',
      h = i / 2;
    if (S.length && S[S.length - 1][2] === on) S[S.length - 1][1] = h + 0.5;
    else S.push([h, h + 0.5, on]);
  }
  return S;
}

export const CRC = (() => {
  const T = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    T[n] = c >>> 0;
  }
  return T;
})();

export function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length),
    dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  dv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}

export async function chartPng(env, g, iv, t) {
  const A = await atlas(env);
  if (!A) return null;
  const W = CW,
    H = CH,
    B = new Uint8Array(W * H),
    off = tzOffset(t),
    mid = t - lday(t, off),
    nowH = lday(t, off) / 3600,
    X = (h) => CX0 + ((CX1 - CX0) * h) / 24;
  const fill = (x0, y0, x1, y1, c) => {
    x0 = Math.max(0, Math.round(x0));
    x1 = Math.min(W, Math.round(x1));
    if (x1 <= x0) return;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) B.fill(c, y * W + x0, y * W + x1);
  };
  const cm = {};
  const corner = (r) =>
    cm[r] ||
    (cm[r] = (() => {
      const m = new Uint8Array(r * r);
      for (let y = 0; y < r; y++)
        for (let x = 0; x < r; x++) {
          let n = 0;
          for (let sy = 0; sy < 4; sy++)
            for (let sx = 0; sx < 4; sx++) {
              const dx = r - x - (sx + 0.5) / 4,
                dy = r - y - (sy + 0.5) / 4;
              if (dx * dx + dy * dy <= r * r) n++;
            }
          m[y * r + x] = Math.round((n * 15) / 16);
        }
      return m;
    })());
  const rr = (x0, y0, x1, y1, r, p) => {
    x0 = Math.round(x0);
    x1 = Math.round(x1);
    r = Math.max(0, Math.min(r, Math.floor((x1 - x0) / 2), Math.floor((y1 - y0) / 2)));
    const c = p * 16 + 15;
    fill(x0 + r, y0, x1 - r, y1, c);
    fill(x0, y0 + r, x0 + r, y1 - r, c);
    fill(x1 - r, y0 + r, x1, y1 - r, c);
    if (!r) return;
    const m = corner(r);
    for (let y = 0; y < r; y++)
      for (let x = 0; x < r; x++) {
        const l = m[y * r + x];
        if (!l) continue;
        const v = p * 16 + l;
        B[(y0 + y) * W + x0 + x] = v;
        B[(y0 + y) * W + x1 - 1 - x] = v;
        B[(y1 - 1 - y) * W + x0 + x] = v;
        B[(y1 - 1 - y) * W + x1 - 1 - x] = v;
      }
  };
  const tw = (s, f) => {
    const q = A.m[f][s];
    if (q) return q[4];
    let w = 0;
    for (const ch of s) w += A.m[f][ch] ? A.m[f][ch][4] : 8;
    return w;
  };
  const blit = (q, x, by, p) => {
    const [w, h, ox, oy, , o] = q,
      X0 = Math.round(x + ox),
      Y0 = by + oy;
    for (let y = 0; y < h; y++) {
      const yy = Y0 + y;
      if (yy < 0 || yy >= H) continue;
      for (let i = 0; i < w; i++) {
        const l = A.raw[o + y * w + i],
          xx = X0 + i;
        if (l && xx >= 0 && xx < W) B[yy * W + xx] = p * 16 + l;
      }
    }
  };
  const text = (s, x, by, f, p, al) => {
    const w = tw(s, f);
    x = al === 'r' ? x - w : al === 'c' ? x - w / 2 : x;
    const sp = A.m[f][s];
    if (sp) {
      blit(sp, x, by, p);
      return;
    }
    for (const ch of s) {
      const q = A.m[f][ch];
      if (q && q[0]) blit(q, x, by, p);
      x += q ? q[4] : 8;
    }
  };
  const hh = (h) => {
    const m = Math.floor(h * 60 + 1e-6);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  const bar = (y0, y1, r, S) => {
    rr(X(0), y0, X(24), y1, r, 4);
    for (const [a, b, on] of S)
      if (b > a) rr(X(a) + 3, y0, Math.max(X(b) - 3, X(a) + 9), y1, r - 2, on ? 5 : 6);
  };
  const edges = (pts, by) => {
    let last = -1e9;
    for (const h of pts) {
      const s = hh(h),
        w = tw(s, 'E'),
        cx = Math.min(Math.max(X(h), CX0 + w / 2), CX1 - w / 2),
        two = cx - w / 2 < last + 12,
        y = two ? by + 34 : by;
      fill(cx - w / 2 - 6, y - 30, cx + w / 2 + 6, y + 8, 0);
      text(s, cx, y, 'E', 1, 'c');
      if (!two) last = cx + w / 2;
    }
  };
  const empty = (y0, y1) => {
    rr(X(0), y0, X(24), y1, 12, 4);
    text('графік ще не опубліковано', (X(0) + X(24)) / 2, Math.round((y0 + y1) / 2) + 9, 'L', 10, 'c');
  };
  const p = parts(t),
    wd = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][
      new Date(Date.UTC(+p.year, +p.month - 1, +p.day)).getUTCDay()
    ];
  text('Сьогодні', CX0, 64, 'T', 0);
  text(`черга ${(g && g.queue) || DEFAULT_QUEUE} · ${wd} ${p.day}.${p.month}`, CX1, 62, 'M', 2, 'r');
  const td = g && g.days && g.days[dayKey(t)],
    tm = g && g.days && g.days[dayKey(t + 86400)];
  text('ГРАФІК ДТЕК', CX0, 168, 'R', 2);
  text('ФАКТ', CX0, 352, 'R', 2);
  if (td) bar(182, 246, 14, segs48(td));
  else empty(182, 246);
  const out = [];
  for (const [a, b] of iv) {
    if (b - a < 300) continue;
    const x = (a - mid) / 3600,
      y = (b - mid) / 3600;
    if (out.length && x - out[out.length - 1][1] < 2 / 60) out[out.length - 1][1] = y;
    else out.push([x, y]);
  }
  const F = [];
  let c = 0;
  for (const [a, b] of out) {
    if (a > c) F.push([c, a, true]);
    F.push([a, Math.min(b, nowH), false]);
    c = Math.min(b, nowH);
  }
  if (nowH > c) F.push([c, nowH, true]);
  bar(366, 430, 14, F);
  const nx = Math.round(X(nowH));
  fill(nx - 2, 128, nx + 2, 430, 7 * 16 + 15);
  if (td)
    edges(
      segs48(td)
        .slice(1)
        .map((s) => s[0]),
      284,
    );
  edges(
    F.slice(1)
      .map((s) => +s[0])
      .filter((h) => h < nowH - 0.01),
    468,
  );
  const w1 = tw('зараз', 'P'),
    pw = w1 + 32,
    pc = Math.min(Math.max(nx, CX0 + pw / 2), CX1 - pw / 2);
  rr(pc - pw / 2, 92, pc + pw / 2, 128, 18, 7);
  text('зараз', pc - pw / 2 + 16, 119, 'P', 3);
  fill(CX0, 519, CX1, 521, 4 * 16 + 15);
  text('ЗАВТРА', CX0, 562, 'R', 2);
  if (tm) {
    bar(576, 626, 12, segs48(tm));
    edges(
      segs48(tm)
        .slice(1)
        .map((s) => s[0]),
      664,
    );
  } else empty(576, 626);
  rr(CX0, 708, CX0 + 24, 732, 6, 8);
  text('є світло', CX0 + 36, 729, 'L', 2);
  rr(CX0 + 190, 708, CX0 + 214, 732, 6, 9);
  text('немає', CX0 + 226, 729, 'L', 2);
  const pal = new Uint8Array(PAL.length * 48);
  PAL.forEach(([fg, bg], i) => {
    const f = [1, 3, 5].map((k) => parseInt(fg.slice(k, k + 2), 16)),
      b = [1, 3, 5].map((k) => parseInt(bg.slice(k, k + 2), 16));
    for (let l = 0; l < 16; l++)
      for (let k = 0; k < 3; k++) pal[(i * 16 + l) * 3 + k] = Math.round(b[k] + ((f[k] - b[k]) * l) / 15);
  });
  const raw = new Uint8Array((W + 1) * H);
  for (let y = 0; y < H; y++) raw.set(B.subarray(y * W, y * W + W), y * (W + 1) + 1);
  const ih = new Uint8Array(13),
    dv = new DataView(ih.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ih[8] = 8;
  ih[9] = 3;
  const parts2 = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ih),
    pngChunk('PLTE', pal),
    pngChunk(
      'IDAT',
      new Uint8Array(
        await new Response(
          new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate')),
        ).arrayBuffer(),
      ),
    ),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  return new Blob(parts2, { type: 'image/png' });
}
