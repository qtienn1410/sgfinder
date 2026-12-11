// SGFinder – mã nguồn giao diện. Sửa file này rồi chạy `npm run build` (GitHub Action tự chạy khi đẩy lên main).
import * as React from 'react';
import * as ReactDOM from 'react-dom/client';
import { createPortal } from 'react-dom';
import { Laugh, Volume2, Image as ImageIcon, Music, Heart, Search, Moon, Sun, Download, Link as LinkIcon, Play, Pause, SkipForward, SkipBack, Square, Upload, X, Check, Trash2, Settings, Share2, ArrowLeft, ExternalLink, Flame, Globe, Wand2, Copy, Film, LayoutGrid, List, VolumeX, Keyboard, Shield, LogOut, Pencil, RefreshCw, Shuffle, Scissors, Flag, User, Trophy, Lightbulb, Quote as QuoteIcon, Monitor, Sparkles, Type, ThumbsUp, MessageCircle, Users, Eye, EyeOff, Compass } from 'lucide-react';
const { useState, useEffect, useRef, useMemo, useCallback } = React;

/* ============ IndexedDB: lưu sound nhập từ máy ============ */
const IDB = {
  db: null,
  open() {
    if (this.db) return this.db;
    this.db = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('sgfinder', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('sounds', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
    return this.db;
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('sounds', mode); const r = fn(t.objectStore('sounds'));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  all() { return this.tx('readonly', s => s.getAll()).catch(() => []); },
  put(v) { return this.tx('readwrite', s => s.put(v)).then(() => true).catch(() => false); },
  del(id) { return this.tx('readwrite', s => s.delete(id)).catch(() => null); },
};
const prettyName = (f) => f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^./, ch => ch.toUpperCase()) || 'Sound';
const isAudio = (f) => /^audio\//.test(f.type) || /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm|opus)$/i.test(f.name);

/* ============ LocalStorage an toàn ============ */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
/* Đã từng vào web chưa: đọc trước khi app ghi gì vào localStorage (khách mới thì không hiện bảng Có gì mới). */
const RETURNING = (() => { try { return Object.keys(localStorage).some(k => k.startsWith('sg-')); } catch (e) { return false; } })();

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sgfinder';
const fmt = (sec) => { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/* ============ Audio engine (Web Audio API) ============ */
const AE = {
  ctx: null, master: null, sfx: null, bgm: null, bgmVol: store.get('sg-vol', 0.7),
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12; comp.ratio.value = 4;
      comp.connect(this.ctx.destination);
      this.master = this.ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(comp);
      this.sfx = this.mk(1);
      this.bgm = this.mk(this.bgmVol);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  },
  mk(v) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; },
  fadeOut(node) {
    try { node.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015); setTimeout(() => { try { node.disconnect(); } catch (e) {} }, 150); } catch (e) {}
  },
  resetSfx() { if (!this.ctx) return; const o = this.sfx; this.sfx = this.mk(1); this.fadeOut(o); },
  resetBgm() { if (!this.ctx) return; const o = this.bgm; this.bgm = this.mk(this.bgmVol); this.fadeOut(o); },
  setBgmVol(v) { this.bgmVol = v; store.set('sg-vol', v); if (this.bgm) this.bgm.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
};

const noiseCache = new WeakMap();
function noiseBuf(c) {
  let b = noiseCache.get(c);
  if (!b) {
    b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(c, b);
  }
  return b;
}
function envGain(c, out, t, a, h, d, peak) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  g.gain.setValueAtTime(Math.max(peak, 0.0002), t + a + h);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + h + d);
  g.connect(out);
  return g;
}
function tone(c, out, t, { f = 440, f2 = null, glide = null, type = 'sine', a = 0.005, h = 0, d = 0.2, v = 0.3, filter = null, q = 1, vib = 0 }) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + (glide || a + h + d));
  const g = envGain(c, out, t, a, h, d, v);
  if (filter) {
    const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = filter; fl.Q.value = q;
    o.connect(fl); fl.connect(g);
  } else o.connect(g);
  const end = t + a + h + d + 0.05;
  if (vib) {
    const l = c.createOscillator(); l.frequency.value = vib.rate || 6;
    const lg = c.createGain(); lg.gain.value = vib.depth || 8;
    l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(end);
  }
  o.start(t); o.stop(end);
}
function noise(c, out, t, { type = 'lowpass', f = 1000, f2 = null, glide = null, q = 1, a = 0.002, h = 0, d = 0.3, v = 0.4 }) {
  const s = c.createBufferSource(); s.buffer = noiseBuf(c); s.loop = true;
  const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + (glide || a + h + d));
  const g = envGain(c, out, t, a, h, d, v);
  s.connect(fl); fl.connect(g);
  s.start(t, Math.random()); s.stop(t + a + h + d + 0.05);
}
const kick = (c, o, t, v = 0.8) => tone(c, o, t, { f: 150, f2: 40, glide: 0.12, d: 0.3, v });
const snare = (c, o, t, v = 0.3) => { noise(c, o, t, { type: 'highpass', f: 1200, d: 0.14, v }); tone(c, o, t, { f: 200, f2: 120, d: 0.08, v: v * 0.6, type: 'triangle' }); };
const hat = (c, o, t, v = 0.08) => noise(c, o, t, { type: 'highpass', f: 7000, d: 0.04, v });

const PALETTE = ['#ff3b3b', '#ff8a00', '#ffc400', '#22c55e', '#00b8d9', '#3d7bff', '#ff4fa3', '#14b8a6', '#f43f5e', '#84cc16'];

/* ============ BGM: bộ tạo nhạc theo bước 16 nốt ============ */
const BGM = [
  { id: 'mua-dem', name: 'Mưa Đêm Sài Gòn', artist: 'Mây Lofi', cat: 'Lo-fi', tags: ['chill', 'mưa', 'học bài'], bpm: 76, loops: 4, swing: .22, crackle: true,
    chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
    inst: { pad: { type: 'triangle', a: .01, d: 2.2, v: .045, filter: 1600 }, bass: { type: 'sine', pat: 'x.....x...x.....', v: .3, h: .25, d: .3 },
      lead: { type: 'sine', pat: ['....4...3..2....', '..5.4...2...1...', '....4...5..6....', '..3.2...1...0...'], v: .07, d: .5 } },
    drums: { k: 'x.........x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', kv: .6, sv: .12, hv: .04 } },
  { id: 'ca-phe', name: 'Cà Phê Sáng', artist: 'Sóng Chill', cat: 'Lo-fi', tags: ['cafe', 'buổi sáng', 'vlog'], bpm: 84, loops: 4, swing: .18, crackle: true,
    chords: [[57, 60, 64, 67], [50, 54, 57, 60], [55, 59, 62, 66], [48, 52, 55, 59]],
    inst: { pad: { type: 'triangle', a: .01, d: 1.6, v: .045, filter: 2000 }, bass: { type: 'triangle', pat: 'x.......x..x....', v: .3 },
      lead: { type: 'triangle', pat: ['2...3.4.....3...', '4...2.1.....0...'], v: .06, d: .4 } },
    drums: { k: 'x......x..x.....', s: '....x.......x..x', h: 'x.xxx.x.x.xxx.x.', kv: .6, sv: .12, hv: .035 } },
  { id: '8bit', name: '8-bit Phiêu Lưu', artist: 'Pixel Hồ Gươm', cat: 'Gaming', tags: ['retro', 'chiptune', 'platformer'], bpm: 140, loops: 4,
    chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
    inst: { bass: { type: 'triangle', pat: 'x.x.x.x.x.x.x.x.', v: .3, h: .08, d: .05 },
      lead: { type: 'square', pat: ['0.1.2.4.2.1.0.2.', '3.2.1.0.1...2...', '4.4.3.2.3.4.5...', '5.4.3.2.1.0.1...'], v: .06, h: .08, d: .06, filter: 4000 } },
    drums: { k: 'x...x...x...x...', s: '....x.......x...', h: '..x...x...x...x.', kv: .5, sv: .15, hv: .05 } },
  { id: 'boss', name: 'Trùm Cuối', artist: 'Pixel Hồ Gươm', cat: 'Gaming', tags: ['boss', 'căng thẳng', 'combat'], bpm: 165, loops: 4,
    chords: [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]],
    inst: { pad: { type: 'square', a: .02, d: 1, v: .02, filter: 900 }, bass: { type: 'sawtooth', pat: 'x.xx.xx.x.xx.xx.', v: .13, h: .05, d: .05, filter: 700 },
      lead: { type: 'sawtooth', pat: ['0123210123432101', '3210123454321012'], oct: 0, v: .035, h: .04, d: .04, filter: 2600 } },
    drums: { k: 'x.x...x.x.x...x.', s: '....x.......x...', h: 'xxxxxxxxxxxxxxxx', kv: .7, sv: .2, hv: .035 } },
  { id: 'su-thi', name: 'Chân Trời Sử Thi', artist: 'Ánh Sáng Studio', cat: 'Cinematic', tags: ['epic', 'trailer', 'hùng tráng'], bpm: 68, loops: 3,
    chords: [[50, 57, 62, 65], [46, 53, 58, 62], [53, 60, 65, 69], [48, 55, 60, 64]],
    inst: { pad: { type: 'sawtooth', a: .5, h: 1.5, d: 1.6, v: .035, filter: 900 }, bass: { type: 'sine', pat: 'x.......x.......', v: .4, h: .6, d: .8 },
      lead: { type: 'triangle', pat: ['3.......5...4...', '6.......5...3...'], v: .08, a: .05, d: 1.2 } },
    drums: { k: 'x.......x.....x.', kv: .9 } },
  { id: 'sakura', name: 'Hoa Anh Đào Mở Đầu', artist: 'Kumo Kumo', cat: 'Anime', tags: ['opening', 'tươi sáng', 'j-pop'], bpm: 150, loops: 4,
    chords: [[53, 57, 60], [55, 59, 62], [52, 55, 59], [57, 60, 64]],
    inst: { pad: { type: 'triangle', a: .01, d: 1.2, v: .04, filter: 3000 }, bass: { type: 'sawtooth', pat: 'x.x.x.x.x.x.x.x.', v: .1, h: .1, d: .06, filter: 800 },
      lead: { type: 'square', pat: ['3.3.4.5...4.3...', '2.3.4...5.4.3.2.', '3.4.5.6...5.4...', '5...4...3...2...'], v: .05, h: .1, d: .12, filter: 3500 } },
    drums: { k: 'x...x...x...x...', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', kv: .6, sv: .18, hv: .04 } },
  { id: 'chase', name: 'Rượt Đuổi Hoạt Hình', artist: 'Tí Nị Band', cat: 'Hài hước', tags: ['cartoon', 'vui nhộn', 'rượt đuổi'], bpm: 172, loops: 4,
    chords: [[60, 64, 67], [56, 60, 63], [60, 64, 67], [55, 59, 62]],
    inst: { bass: { type: 'triangle', pat: 'x...x...x...x...', v: .3, h: .06, d: .05 },
      lead: { type: 'triangle', pat: ['0.2.1.3.2.4.3.5.', '5.4.3.2.1.0.1.2.'], v: .12, a: .002, d: .08 } },
    drums: { k: 'x...x...x...x...', h: '..x...x...x...x.', kv: .5, hv: .06 } },
  { id: 'thang-may', name: 'Thang Máy Meme', artist: 'Bossa Văn Phòng', cat: 'Meme', tags: ['elevator', 'chờ đợi', 'bossa'], bpm: 104, loops: 4,
    chords: [[48, 52, 55, 59], [45, 49, 52, 55], [50, 53, 57, 60], [43, 47, 50, 53]],
    inst: { pad: { type: 'sine', a: .01, d: 1.6, v: .05 }, bass: { type: 'sine', pat: 'x..x..x.x..x..x.', v: .3, h: .12, d: .1 },
      lead: { type: 'sine', pat: ['..4..5..6...5...', '..5..4..3...2...'], v: .08, d: .4 } },
    drums: { s: '...x..x....x..x.', h: 'x.x.x.x.x.x.x.x.', sv: .06, hv: .03 } },
].map(b => ({ ...b, type: 'bgm', base: b.id }));

const trackSteps = (tr) => tr.chords.length * 16 * tr.loops;
const trackDur = (tr) => trackSteps(tr) * 60 / tr.bpm / 4;

function scheduleStep(c, o, tr, step, t) {
  const sd = 60 / tr.bpm / 4, s = step % 16, bar = Math.floor(step / 16) % tr.chords.length, ch = tr.chords[bar];
  if (tr.swing && s % 2) t += sd * tr.swing;
  const I = tr.inst || {};
  if (s === 0 && I.pad) ch.forEach(m => tone(c, o, t, { f: mtof(m), type: I.pad.type, a: I.pad.a || .02, h: I.pad.h || 0, d: I.pad.d || sd * 14, v: I.pad.v, filter: I.pad.filter }));
  if (I.bass && I.bass.pat[s] === 'x') {
    let m = ch[0]; while (m > 45) m -= 12;
    tone(c, o, t, { f: mtof(m), type: I.bass.type, a: .005, h: I.bass.h != null ? I.bass.h : sd * .8, d: I.bass.d || sd * 1.2, v: I.bass.v, filter: I.bass.filter });
  }
  if (I.lead) {
    const pat = I.lead.pat[bar % I.lead.pat.length], k = pat[s];
    if (k >= '0' && k <= '9') {
      const tones = [...ch, ...ch.map(m => m + 12), ...ch.map(m => m + 24)];
      const m = tones[+k] + (I.lead.oct != null ? I.lead.oct : 12);
      tone(c, o, t, { f: mtof(m), type: I.lead.type, a: I.lead.a || .005, h: I.lead.h || 0, d: I.lead.d || sd * 2.5, v: I.lead.v, filter: I.lead.filter });
    }
  }
  const D = tr.drums || {};
  if (D.k && D.k[s] === 'x') kick(c, o, t, D.kv || .7);
  if (D.s && D.s[s] === 'x') snare(c, o, t, D.sv || .25);
  if (D.h && D.h[s] === 'x') hat(c, o, t, D.hv || .08);
  if (tr.crackle && Math.random() < .35) noise(c, o, t + Math.random() * sd, { type: 'highpass', f: 2500, a: .001, d: .01, v: .04 + Math.random() * .07 });
}

function createBgmEngine() {
  const e = { tr: null, step: 0, total: 1, playing: false, nextT: 0, timer: null, subs: new Set(), onEnd: null };
  e.emit = () => e.subs.forEach(f => f());
  e.load = (tr) => { e.halt(true); e.tr = tr; e.step = 0; e.total = trackSteps(tr); e.emit(); };
  e.tick = () => {
    const c = AE.ctx; if (!c || !e.tr) return;
    const sd = 60 / e.tr.bpm / 4;
    if (e.nextT < c.currentTime - 0.2) e.nextT = c.currentTime + 0.02;
    let n = 0;
    while (e.nextT < c.currentTime + 0.18 && n < 64) {
      if (e.step >= e.total) { e.halt(false); e.step = 0; e.emit(); e.onEnd && e.onEnd(); return; }
      scheduleStep(c, AE.bgm, e.tr, e.step, e.nextT);
      e.step++; e.nextT += sd; n++;
    }
    e.emit();
  };
  e.play = () => {
    if (!e.tr) return false;
    const c = AE.init(); if (!c) return false;
    e.playing = true; e.nextT = c.currentTime + 0.06;
    clearInterval(e.timer); e.timer = setInterval(e.tick, 25); e.tick();
    return true;
  };
  e.halt = (cut) => { e.playing = false; clearInterval(e.timer); e.timer = null; if (cut) AE.resetBgm(); e.emit(); };
  e.pause = () => e.halt(true);
  e.seek = (frac) => {
    e.step = Math.max(0, Math.min(e.total - 1, Math.floor(frac * e.total)));
    if (e.playing && AE.ctx) { AE.resetBgm(); e.nextT = AE.ctx.currentTime + 0.05; }
    e.emit();
  };
  return e;
}

/* ============ Xuất file: WAV, ZIP, tải xuống ============ */
function toWav(buf) {
  const chs = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  const data = new Float32Array(n);
  for (let c = 0; c < chs; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) data[i] += d[i] / chs; }
  const ab = new ArrayBuffer(44 + n * 2), v = new DataView(ab);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++, o += 2) { const s = Math.max(-1, Math.min(1, data[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(ab);
}
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipOne(name, u8) {
  const nm = new TextEncoder().encode(name), crc = crc32(u8), n = u8.length;
  const lh = new DataView(new ArrayBuffer(30));
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
  lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, n, true);
  lh.setUint32(22, n, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
  const cd = new DataView(new ArrayBuffer(46));
  cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
  cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true);
  cd.setUint32(20, n, true); cd.setUint32(24, n, true); cd.setUint16(28, nm.length, true);
  cd.setUint16(30, 0, true); cd.setUint16(32, 0, true); cd.setUint16(34, 0, true); cd.setUint16(36, 0, true);
  cd.setUint32(38, 0, true); cd.setUint32(42, 0, true);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true); end.setUint16(8, 1, true);
  end.setUint16(10, 1, true); end.setUint32(12, 46 + nm.length, true); end.setUint32(16, 30 + nm.length + n, true); end.setUint16(20, 0, true);
  return new Blob([lh, nm, u8, cd, nm, end], { type: 'application/zip' });
}

/* Zip nhiều file, không nén (dùng cho bộ font nhiều độ đậm). */
function zipFiles(files) {
  const parts = [], cds = []; let off = 0;
  for (const f of files) {
    const nm = new TextEncoder().encode(f.name), crc = crc32(f.data), n = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, n, true); lh.setUint32(22, n, true); lh.setUint16(26, nm.length, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true); cd.setUint32(20, n, true); cd.setUint32(24, n, true); cd.setUint16(28, nm.length, true);
    cd.setUint32(42, off, true);
    parts.push(lh, nm, f.data); cds.push(cd, nm); off += 30 + nm.length + n;
  }
  const cdSize = cds.reduce((a, x) => a + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cds, end], { type: 'application/zip' });
}

let dlPromise = null;
function getDownloads() {
  if (!dlPromise) {
    dlPromise = (window.claude && typeof window.claude.use === 'function')
      ? Promise.resolve(window.claude.use('downloads')).catch(() => null)
      : Promise.resolve(null);
  }
  return dlPromise;
}
function anchorDownload(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function saveFile(filename, blob, notify) {
  const dl = await getDownloads();
  if (dl) {
    try { await dl.save({ filename, data: blob }); notify('Đã lưu ' + filename); }
    catch (e) {
      const code = e && e.code;
      if (code === 'declined') notify('Anh đã huỷ tải xuống');
      else if (code === 'rate_limited') notify('Đang có một hộp thoại tải xuống mở, thử lại sau nhé');
      else notify('Trình xem này không cho tải file');
    }
    return;
  }
  try { anchorDownload(filename, blob); notify('Đang tải ' + filename); }
  catch (e) { notify('Trình xem này chặn tải xuống'); }
}
async function saveAudio(baseName, wavU8, notify) {
  const dl = await getDownloads();
  if (dl) return saveFile(baseName + '.zip', zipOne(baseName + '.wav', wavU8), notify);
  return saveFile(baseName + '.wav', new Blob([wavU8], { type: 'audio/wav' }), notify);
}
async function renderBgm(tr) {
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const sr = 44100, dur = trackDur(tr), off = new OC(1, Math.ceil(sr * (dur + 2.5)), sr);
  const sd = 60 / tr.bpm / 4, total = trackSteps(tr);
  for (let s = 0; s < total; s++) scheduleStep(off, off.destination, tr, s, 0.05 + s * sd);
  return toWav(await off.startRendering());
}

/* ============ Icons ============ */
// (nhập ở đầu file)

/* ============ Cấu hình: key GIPHY / Freesound / proxy ============ */
const cfg = () => ({ proxy: '', giphyKey: '', freesoundKey: '', klipyKey: '', ...(window.SG_CONFIG || {}), ...pick(store.get('sg-keys', {})) });
function pick(o) { const r = {}; Object.keys(o || {}).forEach(k => { if (o[k]) r[k] = String(o[k]).trim(); }); return r; }
const proxyBase = () => (cfg().proxy || '').replace(/\/+$/, '');
// Proxy tải file: Cloudflare Worker nếu có, không thì Supabase Edge Function "file" (xem hướng dẫn Bước 9)
const fileProxy = (u) => {
  const c = cfg(), p = proxyBase();
  if (p) return p + '/file?u=' + encodeURIComponent(u);
  if (c.supabaseUrl) return c.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/file?u=' + encodeURIComponent(u);
  return null;
};

async function getJSON(url) {
  // dữ liệu trong repo: luôn hỏi lại máy chủ (rẻ, dùng ETag) để danh sách mới hiện ngay, không chờ cache 10 phút
  const r = await fetch(url, /^https?:/.test(url) ? undefined : { cache: 'no-cache' });
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
function giphyUrl(path, params) {
  // GIPHY yêu cầu gọi thẳng từ trình duyệt, không qua proxy, không lưu cache
  const c = cfg(), qs = new URLSearchParams(params);
  if (!c.giphyKey) return null;
  qs.set('api_key', c.giphyKey);
  return 'https://api.giphy.com/v1/' + path + '?' + qs;
}
function freesoundUrl(params) {
  const c = cfg(), p = proxyBase(), qs = new URLSearchParams(params);
  if (p) return p + '/freesound/search/text/?' + qs;
  if (!c.freesoundKey) return null;
  qs.set('token', c.freesoundKey);
  return 'https://freesound.org/apiv2/search/text/?' + qs;
}

/* ============ Phát sound: bấm lần nữa là dừng ============ */
const SP = {
  map: new Map(), subs: new Set(), loading: new Set(), primed: new Map(),
  emit() { this.subs.forEach(f => f()); },
  isOn(id) { return this.map.has(id); },
  isLoading(id) { return this.loading.has(id); },
  // nạp trước khi rê chuột / chạm vào nút, bấm là phát ngay
  prime(item) {
    if (!item || this.map.has(item.id) || this.primed.has(item.id)) return;
    const a = new Audio(); a.preload = 'auto'; a.src = item.local || item.url;
    this.primed.set(item.id, a);
    if (this.primed.size > 12) { const k = this.primed.keys().next().value; this.primed.delete(k); }
  },
  stop(id) { const a = this.map.get(id); this.loading.delete(id); if (a) { try { a.pause(); a.currentTime = 0; } catch (e) {} this.map.delete(id); this.emit(); } },
  stopAll() { [...this.map.keys()].forEach(k => this.stop(k)); },
  vol: (() => { const v = store.get('sg-sfxvol', 0.8); return typeof v === 'number' ? v : 0.8; })(),
  setVol(v) { this.vol = v; store.set('sg-sfxvol', v); this.map.forEach(a => { a.volume = v * (a._g || 1); }); this.emit(); },
  // Mặc định mỗi lúc chỉ một sound: bấm sound khác thì sound đang kêu tự dừng. Bật "Phát chồng" trong hộp âm lượng để nghe nhiều sound cùng lúc.
  overlap: store.get('sg-overlap', false) === true,
  setOverlap(on) { this.overlap = !!on; store.set('sg-overlap', this.overlap); this.emit(); },
  toggle(item, onErr) {
    if (this.map.has(item.id)) { this.stop(item.id); return; }
    if (!this.overlap) [...this.map.keys()].forEach(k => this.stop(k));
    if (item.src === 'mi' || item.src === 'repo') { History.record(item.id); Cloud.played(item.id); }
    const a = this.primed.get(item.id) || new Audio(item.local || item.url);
    this.primed.delete(item.id);
    a.preload = 'auto';
    if (a.readyState < 3) { this.loading.add(item.id); a.onplaying = () => { this.loading.delete(item.id); this.emit(); }; }
    a._g = Math.min(1, Math.max(0.05, +item.g || 1));
    a.volume = this.vol * a._g;
    a.onloadedmetadata = () => { if (isFinite(a.duration)) { DUR.set(item.id, a.duration); } };
    a.onended = () => { this.map.delete(item.id); this.loading.delete(item.id); this.emit(); };
    a.onerror = () => { this.map.delete(item.id); this.loading.delete(item.id); this.emit(); onErr && onErr(); };
    this.map.set(item.id, a); this.emit();
    const p = a.play(); if (p && p.catch) p.catch(() => { this.map.delete(item.id); this.loading.delete(item.id); this.emit(); onErr && onErr(); });
  },
};
const DUR = new Map();
const ACCENTS = ['#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];
const btnColor = (it) => (it.src === 'mi' && it.color) ? it.color : accentOf(it.id);
const accentOf = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return ACCENTS[Math.abs(h) % ACCENTS.length]; };
function useSP() { const [, f] = useState(0); useEffect(() => { const g = () => f(x => x + 1); SP.subs.add(g); return () => SP.subs.delete(g); }, []); return SP; }

/* ============ Dữ liệu ============ */
const SOUND_CATS = ['Meme', 'Gaming', 'Anime', 'Hài hước', 'Hiệu ứng', 'Phim', 'Âm nhạc', 'Thể thao'];
const FS_SUGGEST = [['Whoosh', 'whoosh'], ['Chuyển cảnh', 'transition swoosh'], ['Pop', 'pop'], ['Click', 'click'], ['Ding', 'ding'],
  ['Bước chân', 'footsteps'], ['Vỗ tay', 'applause'], ['Khán giả cười', 'audience laugh'], ['Gõ phím', 'keyboard typing'],
  ['Mưa', 'rain'], ['Gió', 'wind'], ['Riser', 'riser'], ['Boom', 'boom impact'], ['Glitch', 'glitch']];
const NAV = [
  { id: 'vn', label: 'Việt Nam', Icon: Flame },
  { id: 'world', label: 'Thịnh hành', Icon: Globe },
  { id: 'gif', label: 'GIF', Icon: ImageIcon },
  { id: 'meme', label: 'Ảnh Meme', Icon: Laugh },
  { id: 'font', label: 'Font chữ', Icon: Type },
  { id: 'bgm', label: 'Nhạc nền', Icon: Music },
  { id: 'ref', label: 'Tham khảo', Icon: Compass },
  { id: 'saved', label: 'Đã lưu', Icon: Heart },
  { id: 'community', label: 'Cộng đồng', Icon: Users },
];
const PAGE = 48;

function useCatalog() {
  const [state, set] = useState({ items: [], ready: false, error: false });
  useEffect(() => {
    Promise.all([
      getJSON('data/myinstants.json').catch(() => null),
      getJSON('sounds/index.json').catch(() => []),
    ]).then(([mi, repo]) => {
      const byMi = {}; (repo || []).forEach((r, i) => { r._i = i; byMi[r.mi || r.file] = r; });
      const used = new Set(), items = [];
      if (mi && mi.items) mi.items.forEach(x => {
        const r = byMi[x.f];
        if (r) used.add(r.file);
        items.push({ id: x.id, name: x.n, color: x.c || '#FF0000', vn: !!x.vn, tvn: x.tvn, tg: x.tg, cat: x.cat || (r && r.cat),
          url: mi.base + encodeURI(x.f), local: r ? 'sounds/' + encodeURIComponent(r.file) : null, fileName: r ? r.file : x.f,
          page: mi.page + x.id + '/', src: 'mi', g: r && r.g, ri: r ? r._i : undefined, _h: norm(x.n) });
      });
      (repo || []).forEach((r, i) => {
        if (used.has(r.file)) return;
        const tags = r.tags || [];
        items.push({ id: 'k-' + r.file.replace(/\.[^.]+$/, ''), name: r.name, color: PALETTE[i % PALETTE.length], vn: tags.includes('tiếng việt'),
          cat: r.cat, url: 'sounds/' + encodeURIComponent(r.file), local: 'sounds/' + encodeURIComponent(r.file), fileName: r.file, src: 'repo', g: r.g, ri: r._i,
          _h: norm([r.name, ...tags].join(' ')) });
      });
      set({ items, ready: true, error: !mi });
    });
  }, []);
  return state;
}

/* ============ Gợi ý sound theo thói quen ============
   Tín hiệu: sound đã lưu (nặng nhất) + sound hay bấm (đếm số lần, phai dần theo thời gian, nửa đời 14 ngày).
   Mỗi sound được tả bằng: các từ trong tên (bỏ dấu), thể loại, có phải sound tiếng Việt không.
   1. Dựng "khẩu vị": cộng trọng số các từ (nhân IDF để từ hiếm có giá trị hơn), thể loại, tỉ lệ sound Việt.
   2. Chấm điểm mọi sound chưa lưu: khớp từ (chuẩn hoá theo độ dài tên) + khớp thể loại + khớp Việt/quốc tế + độ hot.
   3. Chọn ra danh sách đa dạng (MMR): sound nào quá giống sound đã chọn thì bị trừ điểm, để không ra 10 bản "bruh".
   Chạy hoàn toàn trên máy người dùng; khi có Supabase sẽ đồng bộ lịch sử giữa các máy. */
const History = {
  KEY: 'sg-plays', MAX: 400,
  get() { const h = store.get(this.KEY, {}); return h && typeof h === 'object' ? h : {}; },
  record(id) {
    const h = this.get(), now = Date.now(), cur = h[id] || { n: 0, t: 0 };
    h[id] = { n: cur.n + 1, t: now };
    const ids = Object.keys(h);
    if (ids.length > this.MAX) ids.sort((a, b) => h[a].t - h[b].t).slice(0, ids.length - this.MAX).forEach(k => delete h[k]);
    store.set(this.KEY, h);
  },
};
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'is', 'it', 'for', 'sound', 'sounds', 'effect', 'effects', 'sfx', 'meme', 'memes', 'hd', 'mp3', 'audio', 'original', 'version', 'remix', 'tiktok', 'full', 'song', 'music', 'la', 'cai', 'cua', 'va', 'thi', 'ma', 'nay', 'do', 'nhe', 'nha', 'oi', 'am', 'thanh', 'nhac', 'hieu', 'ung']);
const tokens = (name) => [...new Set(norm(name).split(/[^a-z0-9]+/).filter(w => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)))];
const HALF_LIFE = 14 * 864e5;

function buildIndex(all) {
  const df = new Map(), toks = new Map();
  all.forEach(it => { const t = tokens(it.name); toks.set(it.id, t); t.forEach(w => df.set(w, (df.get(w) || 0) + 1)); });
  const N = all.length || 1, idf = new Map();
  df.forEach((c, w) => idf.set(w, Math.log(1 + N / c)));
  return { toks, idf };
}

function recommend(all, idx, favIds, hist, k = 12, crowd = null) {
  const byId = new Map(all.map(it => [it.id, it])), now = Date.now();
  const signals = [];
  favIds.forEach(id => byId.has(id) && signals.push([id, 3]));
  Object.entries(hist).forEach(([id, h]) => { if (byId.has(id)) signals.push([id, Math.log2(1 + h.n) * Math.pow(0.5, (now - h.t) / HALF_LIFE)]); });
  if (signals.filter(([, w]) => w > 0.2).length < 2) return null;
  const prof = new Map(), cats = new Map(); let vnW = 0, totW = 0;
  signals.forEach(([id, w]) => {
    const it = byId.get(id), t = idx.toks.get(id) || [];
    t.forEach(x => prof.set(x, (prof.get(x) || 0) + w * (idx.idf.get(x) || 1) / Math.sqrt(t.length || 1)));
    if (it.cat) cats.set(it.cat, (cats.get(it.cat) || 0) + w);
    vnW += it.vn ? w : 0; totW += w;
  });
  const pmax = Math.max(1e-6, ...prof.values()), cmax = Math.max(1e-6, ...cats.values()), vnRatio = vnW / (totW || 1);
  const crowdMax = crowd ? Math.max(1, ...crowd.values()) : 1;
  const seen = new Set([...favIds, ...Object.keys(hist)]); // đã lưu hoặc đã bấm rồi thì không gợi ý lại
  const scored = [];
  for (const it of all) {
    if (seen.has(it.id)) continue;
    const t = idx.toks.get(it.id) || [];
    let m = 0; t.forEach(x => { const v = prof.get(x); if (v) m += v * (idx.idf.get(x) || 1); });
    m = m / pmax / Math.sqrt(t.length || 1);
    const c = it.cat ? (cats.get(it.cat) || 0) / cmax : 0;
    const v = it.vn ? vnRatio : 1 - vnRatio;
    const rank = it.vn ? it.tvn : it.tg, pop = rank ? 1 / (1 + rank / 15) : 0;
    const cr = crowd && crowd.get(it.id) ? Math.min(1, crowd.get(it.id) / crowdMax) : 0; // người có cùng gu cũng dùng
    const score = 1.0 * Math.min(m, 3) + 0.5 * c + 0.45 * v + 0.35 * pop + 1.2 * cr + 0.05 * Math.random();
    scored.push([score, it]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const pool = scored.slice(0, 80), out = [], outT = [];
  const jac = (a, b) => { if (!a.length || !b.length) return 0; const B = new Set(b); let i = 0; a.forEach(x => B.has(x) && i++); return i / (a.length + b.length - i); };
  while (out.length < k && pool.length) {
    let best = 0, bestV = -1e9;
    pool.forEach(([sc, it], i) => { const t = idx.toks.get(it.id) || []; const sim = Math.max(0, ...outT.map(o => jac(t, o))); const val = sc - 1.2 * sim; if (val > bestV) { bestV = val; best = i; } });
    const [, it] = pool.splice(best, 1)[0]; out.push(it); outT.push(idx.toks.get(it.id) || []);
  }
  const topWord = [...prof.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w)[0];
  return { items: out, hint: topWord };
}

function RecoStrip({ all, favs, notify, onFav, layout }) {
  const idx = useMemo(() => buildIndex(all), [all]);
  const [seed, setSeed] = useState(0);
  const favIds = useMemo(() => [...favs].filter(k => k.startsWith('s:')).map(k => k.slice(2)), [favs]);
  const [crowd, setCrowd] = useState(null);
  useEffect(() => {
    if (!Cloud.enabled) return;
    const h = History.get(), seeds = [...favIds, ...Object.keys(h).sort((a, b) => h[b].n - h[a].n).slice(0, 15)];
    Cloud.alsoLiked([...new Set(seeds)]).then(rows => setCrowd(rows.length ? new Map(rows.map(r => [r.item_id, r.score])) : null), () => {});
  }, [favIds]);
  const res = useMemo(() => all.length ? recommend(all, idx, favIds, History.get(), 12, crowd) : null, [all, idx, favIds, seed, crowd]);
  if (!res || !res.items.length) return null;
  return (
    <section className="mb-12 pb-10 border-b border-zinc-200/70 dark:border-white/10">
      <div className="flex items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">Gợi ý cho bạn</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">{crowd ? 'Dựa trên sound bạn đã lưu, hay bấm, và sound người cùng gu hay dùng.' : 'Dựa trên sound bạn đã lưu và hay bấm.'}</p>
        </div>
        <button type="button" onClick={() => setSeed(x => x + 1)} className="btn-soft !h-10 !px-4 shrink-0" title="Đổi gợi ý khác"><RefreshCw size={16} /><span className="hidden sm:inline">Đổi gợi ý</span></button>
      </div>
      <SoundGrid items={res.items.slice(0, window.innerWidth < 640 ? 6 : layout === 'list' ? 8 : 12)} favs={favs} onFav={onFav} notify={notify} />
    </section>
  );
}

/* ============ Đường dẫn trong trang (#/vn, #/s/<id>…) ============ */
/* ============ Ngôn ngữ (Tiếng Việt / English) ============
   Chữ trong code viết bằng tiếng Việt. Khi chọn English, lớp này đổi chữ trên màn hình theo i18n/en.json
   (khoá là câu tiếng Việt, giá trị là câu tiếng Anh). Khoá kết thúc bằng dấu cách, “ " ( : @ là tiền tố cho câu có phần thay đổi
   (vd "Đã lưu " + tên sound); khoá bắt đầu bằng dấu cách hoặc " là hậu tố. Phần tử có translate="no" (tên sound…) giữ nguyên.
   Thêm chữ mới vào giao diện: thêm một dòng "câu tiếng Việt": "English" vào i18n/en.json. */
const LANG = (() => {
  let q = '';
  try { q = new URLSearchParams(location.search).get('lang') || ''; } catch (e) {}
  if (q === 'en' || q === 'vi') { store.set('sg-lang', q); return q; }
  const s = store.get('sg-lang', '');
  if (s === 'en' || s === 'vi') return s;
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']).join(',');
  return /(^|,)vi/i.test(langs) || /Ho_Chi_Minh|Saigon/.test(tz) ? 'vi' : 'en';
})();
const I18N = {
  dict: null, pre: [], suf: [], ATTRS: ['aria-label', 'title', 'placeholder', 'alt'],
  set(l) {
    store.set('sg-lang', l);
    const u = new URL(location.href);
    if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); location.replace(u.href); } else location.reload();
  },
  tr(s) {
    if (!this.dict || typeof s !== 'string') return s;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), core = m[2];
    if (!core) return s;
    let out = this.dict[core];
    if (out == null) out = this.affix(core);
    if (out == null) return s;
    return (/^[.,;:!?)]/.test(out) ? '' : m[1]) + out + m[3];
  },
  affix(t) {
    for (const p of this.pre) if (t.length > p.length && t.startsWith(p)) { const rest = t.slice(p.length), r = this.suffix(rest); return this.dict[p] + (r == null ? rest : r); }
    return this.suffix(t);
  },
  suffix(t) { for (const x of this.suf) if (t.length > x.length && t.endsWith(x)) return t.slice(0, -x.length) + this.dict[x]; return null; },
  attrs(el) { for (const a of this.ATTRS) { const v = el.getAttribute(a); if (v) { const t = this.tr(v); if (t !== v) el.setAttribute(a, t); } } },
  text(n) { const v = n.nodeValue, t = this.tr(v); if (t !== v) n.nodeValue = t; },
  skip(el) { return !el || /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE)$/.test(el.tagName) || !!el.closest('[translate="no"]'); },
  node(n) {
    if (n.nodeType === 3) { if (!this.skip(n.parentElement)) this.text(n); return; }
    if (n.nodeType !== 1 || this.skip(n)) return;
    this.attrs(n);
    const w = document.createTreeWalker(n, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: (x) =>
      x.nodeType === 1 && (x.getAttribute('translate') === 'no' || /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE)$/.test(x.tagName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let x;
    while ((x = w.nextNode())) { if (x.nodeType === 3) this.text(x); else this.attrs(x); }
  },
  boot() {
    if (LANG !== 'en') return Promise.resolve();
    document.documentElement.lang = 'en';
    return fetch('i18n/en.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => {
      this.dict = d && typeof d === 'object' ? d : {};
      const ks = Object.keys(this.dict).sort((a, b) => b.length - a.length);
      this.pre = ks.filter(k => /[ “"(:@]$/.test(k));
      this.suf = ks.filter(k => /^[ "”]/.test(k));
      const tt = () => { const t = this.tr(document.title); if (t !== document.title) document.title = t; };
      tt();
      const ti = document.querySelector('title');
      if (ti) new MutationObserver(tt).observe(ti, { childList: true, characterData: true, subtree: true });
      ['confirm', 'alert', 'prompt'].forEach(f => { const o = window[f].bind(window); window[f] = (msg, ...r) => o(this.tr(msg), ...r); });
      new MutationObserver(ms => {
        for (const m of ms) {
          if (m.type === 'characterData') { if (!this.skip(m.target.parentElement)) this.text(m.target); }
          else if (m.type === 'attributes') { if (!this.skip(m.target)) this.attrs(m.target); }
          else m.addedNodes.forEach(n => this.node(n));
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: this.ATTRS });
      this.node(document.body);
    });
  },
};

function parseRoute() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [a, ...rest] = h.split('/');
  if (a === 's' && rest.length) return { view: 'sound', id: rest.join('/') };
  if (a === 'admin') return { view: 'admin' };
  if (['about', 'credits', 'privacy', 'community', 'mcp'].includes(a)) return { view: a };
  if (NAV.some(n => n.id === a)) return { view: a };
  return { view: LANG === 'en' ? 'world' : 'vn' };
}
const go = (path) => { location.hash = '#/' + path; };

/* ============ Tải file ============ */
async function fetchBlob(url) {
  const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob();
}
async function downloadSound(it, notify) {
  const name = slug(it.name) + '.mp3';
  try {
    if (it.local) return saveFile(name, await fetchBlob(it.local), notify);
    if (it.blob) return saveFile(it.fileName || name, it.blob, notify);
    if (it.src === 'mi') {
      const fp = fileProxy(it.url);
      if (fp) { try { return await saveFile(name, await fetchBlob(fp), notify); } catch (e) { /* proxy chưa dựng: mở file gốc */ } }
      window.open(it.url, '_blank', 'noopener');
      notify('Đã mở file gốc ở tab mới, bấm ⋮ → Tải xuống nhé');
      return;
    }
    const u = it.dlUrl || it.url;
    try { return await saveFile(name, await fetchBlob(u), notify); }
    catch (e) { const fp = fileProxy(u); if (!fp) throw e; return saveFile(name, await fetchBlob(fp), notify); }
  } catch (e) {
    window.open(it.url, '_blank', 'noopener');
    notify('Không tải trực tiếp được, đã mở file ở tab mới');
  }
}
async function copyText(text, notify, okMsg) {
  try { await navigator.clipboard.writeText(text); notify(okMsg); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} ta.remove();
    notify(ok ? okMsg : text);
  }
}
const SHARE_PAGES = new Set(['mi', 'repo']);
const soundLink = (it) => location.href.split('#')[0].replace(/[^/]*$/, '') + (SHARE_PAGES.has(it.src) ? 's/' + encodeURIComponent(it.id) + '/' : '#/s/' + encodeURIComponent(it.id));
async function shareSound(it, notify) {
  const url = soundLink(it);
  if (navigator.share) { try { await navigator.share({ title: it.name, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  copyText(url, notify, 'Đã copy link "' + it.name + '"');
}

/* ============ Thành phần giao diện ============ */
function IconBtn({ label, onClick, active, children, className = '' }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`icon-btn ${active ? 'text-brand' : 'text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200'} ${className}`}>
      {children}
    </button>
  );
}

function PlayButton({ item, big = false, onError }) {
  const sp = useSP(), on = sp.isOn(item.id), wait = on && sp.isLoading(item.id);
  return (
    <button type="button" onClick={() => SP.toggle(item, onError)} onPointerEnter={() => SP.prime(item)} onTouchStart={() => SP.prime(item)}
      aria-label={(wait ? 'Đang tải ' : on ? 'Dừng ' : 'Phát ') + item.name} aria-pressed={on} aria-busy={wait}
      className={`play ${big ? 'play-lg' : ''} ${on ? 'is-on' : ''}`} style={{ '--c': btnColor(item) }}>
      {wait ? <span className="spinner !w-4 !h-4 !border-2 !border-white/40 !border-t-white" /> : on ? <Square size={big ? 26 : 14} fill="currentColor" strokeWidth={0} /> : <Play size={big ? 30 : 16} fill="currentColor" strokeWidth={0} className={big ? 'ml-1.5' : 'ml-0.5'} />}
    </button>
  );
}

function Progress({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    let raf;
    const tick = () => { const a = SP.map.get(id); if (a && ref.current) ref.current.style.transform = 'scaleX(' + (a.duration ? a.currentTime / a.duration : 0) + ')'; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [id]);
  return <span className="row-progress" ref={ref} />;
}

function SoundRow({ item, fav, onFav, notify, onDelete }) {
  const sp = useSP(), on = sp.isOn(item.id);
  const err = () => notify('Không phát được "' + item.name + '"');
  const d = item.dur || DUR.get(item.id);
  const meta = [item.cat, item.vn ? 'Việt Nam' : null, d ? fmt(Math.max(1, d)) : null].filter(Boolean).join(' · ');
  return (
    <div className={`srow ${on ? 'is-on' : ''}`} style={{ '--c': btnColor(item) }}>
      <PlayButton item={item} onError={err} />
      <div className="min-w-0 flex-1">
        {item.src === 'mine'
          ? <div className="srow-name" translate="no">{item.name}</div>
          : <a href={'#/s/' + encodeURIComponent(item.id)} translate="no" className="srow-name hover:underline underline-offset-2">{item.name}</a>}
        {meta && <div className="text-[12.5px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5">{meta}</div>}
      </div>
      <div className="flex items-center shrink-0 -mr-2">
        {onFav && <IconBtn label={fav ? 'Bỏ lưu' : 'Lưu'} onClick={() => onFav(item)} active={fav}><Heart size={17} fill={fav ? 'currentColor' : 'none'} /></IconBtn>}
        <IconBtn label="Tải mp3" onClick={() => downloadSound(item, notify)}><Download size={17} /></IconBtn>
        {onDelete
          ? <IconBtn label="Xoá" onClick={() => onDelete(item)}><Trash2 size={17} /></IconBtn>
          : <IconBtn label="Chia sẻ" onClick={() => shareSound(item, notify)} className="hidden sm:inline-flex"><Share2 size={17} /></IconBtn>}
      </div>
      {on && <Progress id={item.id} />}
    </div>
  );
}

function RingProgress({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    let raf;
    const tick = () => { const a = SP.map.get(id); if (a && ref.current) ref.current.style.strokeDashoffset = String(100 - (a.duration ? a.currentTime / a.duration : 0) * 100); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [id]);
  return (
    <svg className="mbtn-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="16" pathLength="100" className="mbtn-ring-bg" />
      <circle cx="18" cy="18" r="16" pathLength="100" ref={ref} className="mbtn-ring-fg" />
    </svg>
  );
}

function MButton({ item, big = false, onError }) {
  const sp = useSP(), on = sp.isOn(item.id);
  const [pop, setPop] = useState(0);
  return (
    <button type="button" aria-label={(on ? 'Dừng ' : 'Phát ') + item.name} aria-pressed={on}
      onClick={() => { SP.toggle(item, onError); setPop(k => k + 1); }} onPointerEnter={() => SP.prime(item)} onTouchStart={() => SP.prime(item)}
      className={`mbtn ${big ? 'mbtn-lg' : ''} ${on ? 'is-on' : ''}`} style={{ '--c': btnColor(item) }}>
      {on && <RingProgress id={item.id} />}
      {on && <><span className="mbtn-wave" /><span className="mbtn-wave w2" /></>}
      <span className="mbtn-base" />
      <span key={pop} className={`mbtn-face ${pop ? 'pop' : ''}`}>
        <span className="mbtn-shine" />
        {on && sp.isLoading(item.id)
          ? <span className="spinner !w-6 !h-6 !border-[3px] !border-white/40 !border-t-white" aria-label="Đang tải" />
          : on
          ? <span className="mbtn-eq"><i /><i /><i /><i /></span>
          : <Play size={big ? 30 : 18} fill="currentColor" strokeWidth={0} className="mbtn-icon" />}
      </span>
    </button>
  );
}

function SoundCard({ item, fav, onFav, notify, onDelete, hotkey }) {
  const sp = useSP(), on = sp.isOn(item.id);
  const err = () => notify('Không phát được "' + item.name + '"');
  return (
    <div className="relative flex flex-col items-center text-center">
      {hotkey ? <kbd className="kbd absolute right-1 top-0 hidden sm:inline-flex" title={'Phím tắt ' + hotkey}>{hotkey}</kbd> : null}
      <MButton item={item} onError={err} />
      {item.src === 'mine'
        ? <div translate="no" className={`block w-full mt-3 text-[14px] font-semibold leading-snug line-clamp-2 min-h-[2.6em] px-1 ${on ? 'text-[color:var(--c)]' : ''}`} style={{ '--c': btnColor(item) }}>{item.name}</div>
        : <a href={'#/s/' + encodeURIComponent(item.id)} style={{ '--c': btnColor(item) }}
            translate="no" className={`block w-full mt-3 text-[14px] font-semibold leading-snug line-clamp-2 min-h-[2.6em] px-1 transition-colors hover:underline underline-offset-2 ${on ? 'text-[color:var(--c)]' : ''}`}>{item.name}</a>}
      <div className="flex items-center gap-1 mt-0.5">
        {onFav && <IconBtn label={fav ? 'Bỏ lưu' : 'Lưu'} onClick={() => onFav(item)} active={fav}><Heart size={17} fill={fav ? 'currentColor' : 'none'} /></IconBtn>}
        <IconBtn label="Tải mp3" onClick={() => downloadSound(item, notify)}><Download size={17} /></IconBtn>
        {onDelete
          ? <IconBtn label="Xoá" onClick={() => onDelete(item)}><Trash2 size={17} /></IconBtn>
          : <IconBtn label="Chia sẻ" onClick={() => shareSound(item, notify)} className="hidden sm:inline-flex"><Share2 size={17} /></IconBtn>}
      </div>
    </div>
  );
}

const LayoutCtx = React.createContext('grid');
function SoundGrid({ items, favs, onFav, notify, onDelete, hotkeys }) {
  const layout = React.useContext(LayoutCtx);
  if (layout === 'list') return (
    <div className="slist">
      {items.map(it => <SoundRow key={it.id} item={it} fav={favs && favs.has('s:' + it.id)} onFav={onFav} notify={notify} onDelete={onDelete} />)}
    </div>
  );
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-x-3 gap-y-8">
      {items.map((it, i) => <SoundCard key={it.id} item={it} fav={favs && favs.has('s:' + it.id)} onFav={onFav} notify={notify} onDelete={onDelete} hotkey={hotkeys && i < 9 ? i + 1 : 0} />)}
    </div>
  );
}

function LayoutToggle({ value, onChange }) {
  return (
    <div className="seg" role="group" aria-label="Kiểu hiển thị">
      <button type="button" aria-pressed={value === 'grid'} onClick={() => onChange('grid')} title="Nút bấm"><LayoutGrid size={16} /><span className="hidden sm:inline">Nút</span></button>
      <button type="button" aria-pressed={value === 'list'} onClick={() => onChange('list')} title="Danh sách"><List size={16} /><span className="hidden sm:inline">Danh sách</span></button>
    </div>
  );
}

function MoreButton({ shown, total, onMore }) {
  if (shown >= total) return null;
  return (
    <div className="flex flex-col items-center gap-2 pt-10">
      <button type="button" onClick={onMore} className="btn-soft">Xem thêm</button>
      <span className="text-xs text-zinc-400">{shown} / {total}</span>
    </div>
  );
}

function Chips({ items, value, onChange, small = false, label = '' }) {
  return (
    <div className={`flex ${small ? 'gap-1.5 items-center' : 'gap-2'} scrollx -mx-4 px-4 pb-1 sm:flex-wrap sm:!overflow-visible sm:mx-0 sm:px-0`}>
      {label && <span className="shrink-0 mr-1 text-[13px] font-medium text-zinc-400 dark:text-zinc-500">{label}</span>}
      {items.map(([v, text]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={`chip ${small ? 'chip-sm' : ''} ${value === v ? 'chip-on' : ''}`}>{text}</button>
      ))}
    </div>
  );
}

function Empty({ title, sub, action }) {
  return (
    <div className="py-20 text-center max-w-sm mx-auto">
      <div className="font-semibold text-[17px]">{title}</div>
      {sub && <div className="text-sm text-zinc-500 dark:text-zinc-400 mt-2 leading-relaxed">{sub}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function Loading() {
  return <div className="py-20 flex justify-center"><span className="spinner" aria-label="Đang tải" /></div>;
}

function PageTitle({ title, sub, right }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-balance">{title}</h1>
        {sub && <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/* ---------- Trang sound (giống trang chi tiết của MyInstants) ---------- */
function Trimmer({ item, notify }) {
  const [st, setSt] = useState({ buf: null, err: '', loading: true });
  const [a, setA] = useState(0), [b, setB] = useState(1);
  const cv = useRef(null), src = useRef(null);
  useEffect(() => {
    let dead = false;
    const url = item.local || (item.src === 'mi' ? fileProxy(item.url) : item.blob ? null : item.url);
    (async () => {
      try {
        const ctx = AE.init(); if (!ctx) throw new Error('noaudio');
        let ab;
        if (item.blob) ab = await item.blob.arrayBuffer();
        else if (url) ab = await (await fetchBlob(url)).arrayBuffer();
        else throw new Error('cors');
        const buf = await new Promise((res, rej) => { const q = ctx.decodeAudioData(ab, res, rej); if (q && q.then) q.then(res, rej); });
        if (!dead) { setSt({ buf, err: '', loading: false }); setA(0); setB(1); }
      } catch (e) {
        if (!dead) setSt({ buf: null, loading: false, err: e.message === 'cors' ? 'Sound này nằm trên MyInstants, cần dựng Worker (xem README) mới cắt được.' : 'Không đọc được file để cắt.' });
      }
    })();
    return () => { dead = true; try { src.current && src.current.stop(); } catch (e) {} };
  }, [item.id]);
  useEffect(() => {
    const c = cv.current, buf = st.buf; if (!c || !buf) return;
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    const d = buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / w));
    const col = getComputedStyle(c).getPropertyValue('--c') || '#ef3b3b';
    for (let x = 0; x < w; x++) {
      let mx = 0; for (let i = x * step, e = Math.min(d.length, i + step); i < e; i += 4) { const v = Math.abs(d[i]); if (v > mx) mx = v; }
      const bh = Math.max(1, mx * h * 0.9), on = x / w >= a && x / w <= b;
      g.fillStyle = on ? col : 'rgba(161,161,170,.45)'; g.fillRect(x, (h - bh) / 2, 1, bh);
    }
  }, [st.buf, a, b]);
  const dur = st.buf ? st.buf.duration : 0;
  const preview = () => {
    const ctx = AE.init(); if (!ctx || !st.buf) return;
    try { src.current && src.current.stop(); } catch (e) {}
    const s = ctx.createBufferSource(); s.buffer = st.buf; const gn = ctx.createGain(); gn.gain.value = SP.vol; s.connect(gn); gn.connect(ctx.destination);
    s.start(0, a * dur, Math.max(0.05, (b - a) * dur)); src.current = s;
  };
  const save = async () => {
    const buf = st.buf; if (!buf) return;
    const sr = buf.sampleRate, s0 = Math.floor(a * buf.length), s1 = Math.max(s0 + 1, Math.floor(b * buf.length));
    const out = new AudioBuffer({ length: s1 - s0, numberOfChannels: buf.numberOfChannels, sampleRate: sr });
    for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(s0, s1), ch);
    await saveFile(slug(item.name) + '-cat.wav', new Blob([toWav(out)], { type: 'audio/wav' }), notify);
  };
  if (st.loading) return <div className="py-6"><Loading /></div>;
  if (st.err) return <p className="text-sm text-zinc-500 py-4">{st.err}</p>;
  return (
    <div className="w-full max-w-xl text-left" style={{ '--c': btnColor(item) }}>
      <canvas ref={cv} className="w-full h-20 rounded-xl bg-zinc-100 dark:bg-white/5" style={{ '--c': btnColor(item) }} aria-hidden="true" />
      <div className="grid grid-cols-2 gap-4 mt-4">
        <label className="text-sm"><span className="flex justify-between font-semibold mb-1">Bắt đầu<span className="tabular-nums text-zinc-400 font-normal">{(a * dur).toFixed(2)}s</span></span>
          <input type="range" min="0" max="1000" value={Math.round(a * 1000)} onChange={(e) => setA(Math.min(+e.target.value / 1000, b - 0.01))} className="w-full accent-brand" /></label>
        <label className="text-sm"><span className="flex justify-between font-semibold mb-1">Kết thúc<span className="tabular-nums text-zinc-400 font-normal">{(b * dur).toFixed(2)}s</span></span>
          <input type="range" min="0" max="1000" value={Math.round(b * 1000)} onChange={(e) => setB(Math.max(+e.target.value / 1000, a + 0.01))} className="w-full accent-brand" /></label>
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        <button type="button" onClick={preview} className="btn-soft"><Play size={16} fill="currentColor" strokeWidth={0} />Nghe đoạn cắt ({((b - a) * dur).toFixed(1)}s)</button>
        <button type="button" onClick={save} className="btn-primary"><Download size={17} />Tải đoạn cắt (.wav)</button>
      </div>
    </div>
  );
}

const REPORT_PREFIX = '[Báo lỗi]';
function reportUrl(it) {
  const body = [`Sound: ${it.name}`, `Mã: ${it.id}`, `Link: ${soundLink(it)}`, '', 'Lỗi gì vậy? (giữ dòng đúng, xoá dòng sai)',
    '- Không phát được', '- Sai tên / tên khó tìm', '- Sai thể loại', '- Nội dung không phù hợp', '- Khác: ', '', 'Ghi chú thêm:'].join('\n');
  return `https://github.com/${detectRepo()}/issues/new?` + new URLSearchParams({ title: `${REPORT_PREFIX} ${it.name}`, body });
}

const REASONS = ['Không phát được', 'Sai tên / khó tìm', 'Sai thể loại', 'Nội dung không phù hợp', 'Bị trùng sound khác', 'Khác'];
/* Ô "Hiện công khai" + chọn hiện tên hay ẩn danh khi gửi góp ý. */
function useAuthor() {
  const g = Cloud.user && Cloud.user.user_metadata ? (Cloud.user.user_metadata.full_name || Cloud.user.user_metadata.name || '') : '';
  const [pub, setPub] = useState(true);
  const [anon, setAnon] = useState(() => store.get('sg-fb-anon', false));
  const [name, setName] = useState(() => store.get('sg-nick', '') || g);
  const author = !pub || anon ? null : (name.trim().replace(/\s+/g, ' ').slice(0, 40) || null);
  const remember = () => { store.set('sg-fb-anon', anon); if (name.trim()) store.set('sg-nick', name.trim().slice(0, 40)); };
  const el = (
    <div className="mb-5 text-sm">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} className="w-4 h-4 mt-0.5 accent-brand shrink-0" />
        <span><b>Hiện công khai</b> trên trang <a href="#/community" className="underline underline-offset-2">Cộng đồng</a> để mọi người cùng xem và ủng hộ. Đừng ghi email hay số điện thoại vào đây nhé.</span>
      </label>
      {pub && (
        <div className="mt-3 ml-[26px] flex flex-wrap items-center gap-2">
          {[['name', 'Hiện tên'], ['anon', 'Ẩn danh']].map(([v, l]) => (
            <button key={v} type="button" aria-pressed={(v === 'anon') === anon} onClick={() => setAnon(v === 'anon')} className={`chip !h-9 ${(v === 'anon') === anon ? 'chip-on' : ''}`}>{l}</button>))}
          {!anon && <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Tên hiển thị" className="input !h-9 text-sm flex-1 min-w-[140px]" aria-label="Tên hiển thị" />}
        </div>
      )}
    </div>
  );
  return { pub, author, remember, el };
}

function ReportModal({ item, onClose, notify }) {
  const [picked, setPicked] = useState([]), [note, setNote] = useState(''), [busy, setBusy] = useState(false); const who = useAuthor();
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const send = async () => {
    setBusy(true);
    try { await Cloud.report(item, picked, note.trim().slice(0, 500), who.pub, who.author); who.remember(); notify('Đã gửi! Phản hồi sẽ hiện ở trang Cộng đồng'); onClose(); }
    catch (e) { setBusy(false); notify('Gửi chưa được, thử lại sau nhé'); }
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Báo sound lỗi" className="w-full sm:max-w-md bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between mb-1"><h2 className="text-xl font-bold">Báo sound lỗi</h2><IconBtn label="Đóng" onClick={onClose}><X size={20} /></IconBtn></div>
        <p translate="no" className="text-sm text-zinc-500 dark:text-zinc-400 mb-5 truncate">{item.name}</p>
        <div className="grid grid-cols-2 gap-2 mb-4">
          {REASONS.map(r => { const on = picked.includes(r); return (
            <button key={r} type="button" aria-pressed={on} onClick={() => setPicked(p => on ? p.filter(x => x !== r) : [...p, r])}
              className={`text-left text-sm px-3 py-2.5 rounded-xl border transition ${on ? 'border-brand bg-red-50 dark:bg-red-500/10 font-semibold' : 'border-zinc-200 dark:border-white/10'}`}>{r}</button>); })}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} placeholder="Ghi chú thêm (không bắt buộc)" className="input !h-auto py-3 mb-4 resize-none" />
        {who.el}
        <button type="button" disabled={!picked.length || busy} onClick={send} className="btn-primary w-full justify-center disabled:opacity-50">{busy ? 'Đang gửi…' : 'Gửi báo lỗi'}</button>
      </div>
    </div>, document.body);
}

function SoundPage({ item, related, favs, onFav, notify }) {
  const [reporting, setReporting] = useState(false);
  const [trim, setTrim] = useState(false);
  useEffect(() => { setTrim(false); }, [item && item.id]);
  if (!item) return <Empty title="Không tìm thấy sound này" sub="Có thể link đã cũ hoặc sound đến từ một lượt tìm kiếm trước." action={<a href="#/vn" className="btn-soft">Về trang chính</a>} />;
  const fav = favs.has('s:' + item.id);
  return (
    <div>
      <a href="#/vn" onClick={(e) => { if (history.length > 1) { e.preventDefault(); history.back(); } }}
        className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white mb-6"><ArrowLeft size={16} />Quay lại</a>
      <div className="flex flex-col items-center text-center pb-12 border-b border-zinc-200/70 dark:border-white/10">
        <MButton item={item} big onError={() => notify('Không phát được "' + item.name + '"')} />
        <h1 translate="no" className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight text-balance max-w-xl">{item.name}</h1>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          {[item.cat, item.vn ? 'Việt Nam' : null, item.dur ? fmt(item.dur) : null].filter(Boolean).join(' · ') || 'Sound'}
          {item.credit && <> · {item.credit}</>}
        </p>
        <div className="flex flex-wrap justify-center gap-2 mt-6">
          <button type="button" onClick={() => downloadSound(item, notify)} className="btn-primary"><Download size={18} />Tải mp3</button>
          <button type="button" onClick={() => onFav(item)} className="btn-soft"><Heart size={18} fill={fav ? 'currentColor' : 'none'} className={fav ? 'text-brand' : ''} />{fav ? 'Đã lưu' : 'Lưu'}</button>
          <button type="button" onClick={() => shareSound(item, notify)} className="btn-soft"><Share2 size={18} />Chia sẻ</button>
          <button type="button" onClick={() => setTrim(t => !t)} aria-pressed={trim} className="btn-soft"><Scissors size={18} />Cắt sound</button>
        </div>
        {trim && <div className="w-full flex justify-center mt-8"><Trimmer item={item} notify={notify} /></div>}
        {item.creditLine && (
          <button type="button" onClick={() => copyText(item.creditLine, notify, 'Đã copy dòng ghi nguồn')} className="mt-4 text-sm text-zinc-500 hover:text-brand inline-flex items-center gap-1.5"><Copy size={15} />Copy dòng ghi nguồn cho mô tả video</button>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-zinc-400">
          {item.page && <a href={item.page} target="_blank" rel="noopener" className="hover:text-zinc-600 inline-flex items-center gap-1">Nguồn: {item.src === 'fs' ? 'Freesound' : item.src === 'ov' ? (item.source || 'Openverse') : 'MyInstants'}<ExternalLink size={12} /></a>}
          {Cloud.enabled
            ? <button type="button" onClick={() => setReporting(true)} className="hover:text-brand inline-flex items-center gap-1"><Flag size={12} />Báo sound lỗi</button>
            : <a href={reportUrl(item)} target="_blank" rel="noopener" className="hover:text-brand inline-flex items-center gap-1"><Flag size={12} />Báo sound lỗi</a>}
          {reporting && <ReportModal item={item} onClose={() => setReporting(false)} notify={notify} />}
        </div>
      </div>
      {related.length > 0 && (<>
        <h2 className="text-lg font-bold mt-10 mb-6">Sound khác</h2>
        <SoundGrid items={related} favs={favs} onFav={onFav} notify={notify} />
      </>)}
    </div>
  );
}

/* ---------- Hiệu ứng (Freesound) ---------- */
const fsLicense = (l) => /zero|cc0/i.test(l || '') ? 'CC0' : /attribution/i.test(l || '') || /\/by\//.test(l || '') ? 'CC BY' : 'CC';
function useFreesound(query, enabled) {
  const [st, set] = useState({ items: [], loading: false, error: '', next: null });
  const load = useCallback(async (q, page) => {
    const url = freesoundUrl({ query: q, page, page_size: 30, fields: 'id,name,previews,duration,username,license,url',
      filter: 'duration:[0 TO 20] license:("Creative Commons 0" OR "Attribution")', sort: 'score' });
    if (!url) return;
    set(s => ({ ...s, loading: true, error: '' }));
    try {
      const d = await getJSON(url);
      const items = (d.results || []).map((x, i) => {
        const lic = fsLicense(x.license);
        return { id: 'fs' + x.id, name: x.name.replace(/\.(wav|mp3|ogg|aif+|flac)$/i, ''), color: PALETTE[(x.id + i) % PALETTE.length],
          url: x.previews['preview-hq-mp3'], dur: x.duration, src: 'fs', page: x.url, cat: 'Hiệu ứng', lic,
          credit: lic + ' · ' + x.username, creditLine: lic === 'CC BY' ? `"${x.name}" by ${x.username} (${x.url}) – CC BY 4.0` : '' };
      });
      items.forEach(it => FS_CACHE.set(it.id, it));
      set(s => ({ items: page > 1 ? [...s.items, ...items] : items, loading: false, error: '', next: d.next ? page + 1 : null }));
    } catch (e) {
      set(s => ({ ...s, loading: false, error: e.status === 401 ? 'Key Freesound không đúng' : 'Không gọi được Freesound, thử lại sau nhé' }));
    }
  }, []);
  useEffect(() => { if (enabled) load(query, 1); }, [query, enabled, load]);
  return { ...st, more: () => st.next && load(query, st.next) };
}
const FS_CACHE = new Map();

/* ---------- Openverse: nhạc và hiệu ứng giấy phép mở, không cần key ----------
   Gọi thẳng từ trình duyệt người dùng (mỗi người có hạn mức riêng của Openverse). Chỉ lấy loại được dùng thương mại. */
const OV_CACHE = new Map();
const ovLicense = (r) => 'CC ' + (r.license === 'cc0' ? '0' : String(r.license || '').toUpperCase()) + (r.license_version && r.license !== 'cc0' ? ' ' + r.license_version : '');
function useOpenverse(category, query, length, enabled = true) {
  const [st, set] = useState({ items: [], loading: false, error: '', page: 1, more: false });
  const load = useCallback(async (page) => {
    const qs = new URLSearchParams({ q: query, category, license_type: 'commercial', page_size: '20', page: String(page), mature: 'false' });
    if (length) qs.set('length', length);
    set(s => ({ ...s, loading: true, error: '' }));
    try {
      const r = await fetch('https://api.openverse.org/v1/audio/?' + qs);
      if (r.status === 429) throw Object.assign(new Error('rate'), { rate: true });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      const items = (d.results || []).filter(x => x.url).map((x, i) => {
        const lic = ovLicense(x);
        const it = { id: 'ov-' + x.id, name: (x.title || 'Không tên').replace(/\.(wav|mp3|ogg|flac|aiff?)$/i, ''), artist: x.creator || 'Không rõ',
          url: String(x.url).replace(/([?&]format=)mp32\b/, '$1mp31'), dlUrl: x.url, dur: x.duration ? x.duration / 1000 : 0, src: 'ov', page: x.foreign_landing_url, lic, source: x.source,
          cat: category === 'music' ? 'Nhạc nền' : 'Hiệu ứng', color: PALETTE[(i + page * 7) % PALETTE.length],
          credit: lic + ' · ' + (x.creator || ''), creditLine: lic === 'CC 0' ? '' : (x.attribution || `"${x.title}" by ${x.creator} – ${lic}`) };
        OV_CACHE.set(it.id, it); return it;
      });
      set(s => ({ items: page > 1 ? [...s.items, ...items] : items, loading: false, error: '', page, more: page < (d.page_count || 1) && page < 12 }));
    } catch (e) {
      set(s => ({ ...s, loading: false, error: e.rate ? 'Bạn tìm hơi nhiều, Openverse nhờ đợi một chút rồi thử lại nhé' : 'Không kết nối được Openverse, thử lại sau nhé' }));
    }
  }, [category, query, length]);
  useEffect(() => { if (enabled && query) load(1); }, [load, enabled, query]);
  return { ...st, loadMore: () => st.more && load(st.page + 1) };
}

function SfxView({ q, favs, onFav, notify, openSettings, keysVer, layout, setLayout }) {
  const fsOn = !!freesoundUrl({});
  const [srcSel, setSrcSel] = useState(() => store.get('sg-sfxsrc', 'ov'));
  useEffect(() => { store.set('sg-sfxsrc', srcSel); }, [srcSel]);
  const src = srcSel === 'fs' && fsOn ? 'fs' : 'ov';
  const [pickOv, setPickOv] = useState(FS_SUGGEST[0][1]);
  const [len, setLen] = useState('');
  const [dq, setDq] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 450); return () => clearTimeout(t); }, [q]);
  const queryOv = dq || pickOv;
  const ov = useOpenverse('sound_effect', queryOv, len, src === 'ov');
  if (src === 'ov') return (
    <div>
      <PageTitle right={<LayoutToggle value={layout} onChange={setLayout} />} title={dq ? `Hiệu ứng cho “${dq}”` : 'Hiệu ứng dựng phim'} sub="Âm thanh giấy phép mở gom từ Freesound, Wikimedia… qua Openverse, chỉ lấy loại dùng được cho video kiếm tiền." />
      {fsOn && <div className="mb-4"><Chips items={[['ov', 'Openverse'], ['fs', 'Freesound']]} value={src} onChange={setSrcSel} /></div>}
      {!dq && <div className="mb-3"><Chips items={FS_SUGGEST.map(([l, v]) => [v, l])} value={pickOv} onChange={setPickOv} /></div>}
      <div className="mb-8"><Chips items={[['', 'Mọi độ dài'], ['shortest', 'Dưới 30 giây'], ['short', '30 giây – 2 phút']]} value={len} onChange={setLen} /></div>
      {ov.error ? <Empty title={ov.error} />
        : ov.loading && !ov.items.length ? <Loading />
        : !ov.items.length ? <Empty title="Không có kết quả" sub="Tìm bằng tiếng Anh sẽ ra nhiều hơn, ví dụ: whoosh, pop, laugh." />
        : (<>
          <SoundGrid items={ov.items} favs={favs} onFav={onFav} notify={notify} />
          {ov.more && <div className="flex justify-center pt-10"><button type="button" onClick={ov.loadMore} disabled={ov.loading} className="btn-soft">{ov.loading ? 'Đang tải…' : 'Xem thêm'}</button></div>}
        </>)}
    </div>
  );
  return <FreesoundView q={q} favs={favs} onFav={onFav} notify={notify} openSettings={openSettings} keysVer={keysVer} layout={layout} setLayout={setLayout} switcher={<div className="mb-4"><Chips items={[['ov', 'Openverse'], ['fs', 'Freesound']]} value={src} onChange={setSrcSel} /></div>} />;
}

function FreesoundView({ q, favs, onFav, notify, openSettings, keysVer, layout, setLayout, switcher }) {
  const [pick, setPick] = useState(FS_SUGGEST[0][1]);
  const enabled = !!freesoundUrl({});
  const query = q.trim() || pick;
  const fs = useFreesound(query, enabled && keysVer >= 0);
  return (
    <div>
      <PageTitle right={<LayoutToggle value={layout} onChange={setLayout} />} title={q.trim() ? `Hiệu ứng cho “${q.trim()}”` : 'Hiệu ứng dựng phim'} sub="Âm thanh từ Freesound, chỉ lấy loại được dùng cho video kiếm tiền (CC0 hoặc ghi nguồn)." />
      {switcher}
      {!enabled ? (
        <Empty title="Cần key Freesound" sub="Tạo key miễn phí ở freesound.org/apiv2/apply rồi dán vào Cài đặt." action={<button type="button" onClick={openSettings} className="btn-primary"><Settings size={18} />Mở cài đặt</button>} />
      ) : (<>
        {!q.trim() && <div className="mb-8"><Chips items={FS_SUGGEST.map(([l, v]) => [v, l])} value={pick} onChange={setPick} /></div>}
        {fs.error ? <Empty title={fs.error} action={<button type="button" onClick={openSettings} className="btn-soft">Kiểm tra cài đặt</button>} />
          : fs.loading && !fs.items.length ? <Loading />
          : !fs.items.length ? <Empty title="Không có kết quả" sub="Freesound tìm bằng tiếng Anh sẽ ra nhiều hơn, ví dụ: whoosh, pop, laugh." />
          : (<>
            <SoundGrid items={fs.items} favs={favs} onFav={onFav} notify={notify} />
            {fs.next && <div className="flex justify-center pt-10"><button type="button" onClick={fs.more} disabled={fs.loading} className="btn-soft">{fs.loading ? 'Đang tải…' : 'Xem thêm'}</button></div>}
          </>)}
      </>)}
    </div>
  );
}

/* ---------- GIF (GIPHY) ---------- */
function useGiphy(kind, q, enabled) {
  const [st, set] = useState({ items: [], loading: false, error: '', offset: 0, total: 0 });
  const load = useCallback(async (offset) => {
    const path = kind + (q ? '/search' : '/trending');
    const params = { limit: 24, offset, rating: 'pg-13', bundle: 'messaging_non_clips' };
    if (q) { params.q = q; params.lang = 'vi'; }
    const url = giphyUrl(path, params); if (!url) return;
    set(s => ({ ...s, loading: true, error: '' }));
    try {
      const d = await getJSON(url);
      const items = (d.data || []).map(g => {
        const im = g.images || {}, prev = im.fixed_width || im.downsized || im.original || {};
        return { id: g.id, title: g.title || 'GIF', preview: prev.webp || prev.url, w: +prev.width || 200, h: +prev.height || 150,
          gif: (im.original || {}).url, mp4: (im.original_mp4 || im.original || {}).mp4, page: g.url };
      });
      const tot = (d.pagination && d.pagination.total_count) || 0;
      set(s => ({ items: offset ? [...s.items, ...items] : items, loading: false, error: '', offset: offset + items.length, total: tot }));
    } catch (e) {
      set(s => ({ ...s, loading: false, error: e.status === 401 || e.status === 403 ? 'Key GIPHY không đúng hoặc hết lượt' : 'Không gọi được GIPHY, thử lại sau nhé' }));
    }
  }, [kind, q]);
  useEffect(() => { if (enabled) load(0); }, [load, enabled]);
  return { ...st, more: () => load(st.offset) };
}

/* ---------- KLIPY (GIF/sticker miễn phí, hạn mức cao hơn GIPHY) ---------- */
function useKlipy(kind, q, enabled) {
  const [st, set] = useState({ items: [], loading: false, error: '', page: 1, more: false });
  const load = useCallback(async (page) => {
    const key = cfg().klipyKey; if (!key) return;
    const qs = new URLSearchParams({ page: String(page), per_page: '24', rating: 'pg-13', locale: 'vi_VN' });
    if (q) qs.set('q', q);
    set(s => ({ ...s, loading: true, error: '' }));
    try {
      const r = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(key)}/${kind}/${q ? 'search' : 'trending'}?` + qs);
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('key'), { key: true });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json(); if (d.result === false) throw Object.assign(new Error('key'), { key: true });
      const box = d.data || {}, rows = box.data || [];
      const pickF = (f, sizes, fmts) => { for (const z of sizes) for (const t of fmts) { const v = f && f[z] && f[z][t]; if (v && v.url) return v; } return null; };
      const items = rows.filter(x => x && x.file).map(x => {
        const pv = pickF(x.file, ['sm', 'xs', 'md'], ['webp', 'gif', 'png', 'jpg']) || {}, gif = pickF(x.file, ['hd', 'md'], ['gif']) || {}, mp4 = pickF(x.file, ['hd', 'md', 'sm'], ['mp4']) || {};
        if (kind === 'static-memes') {
          const big = pickF(x.file, ['hd', 'md', 'sm'], ['png', 'jpg', 'webp']) || pv;
          return { id: 'km-' + (x.slug || x.id), title: x.title || 'Meme', preview: pv.url, w: +pv.width || 300, h: +pv.height || 300, gif: big.url, still: true, ext: ((big.url || '').split('?')[0].split('.').pop() || 'png').toLowerCase(), page: null };
        }
        return { id: 'k-' + (x.slug || x.id), title: x.title || 'GIF', preview: pv.url, w: +pv.width || 200, h: +pv.height || 150, gif: gif.url, mp4: mp4.url, page: null };
      }).filter(x => x.preview);
      set(s => ({ items: page > 1 ? [...s.items, ...items] : items, loading: false, error: '', page, more: !!box.has_next }));
    } catch (e) { set(s => ({ ...s, loading: false, error: e.key ? 'Key KLIPY không đúng' : 'Không gọi được KLIPY, thử lại sau nhé' })); }
  }, [kind, q]);
  useEffect(() => { if (enabled) load(1); }, [load, enabled]);
  return { ...st, loadMore: () => st.more && load(st.page + 1) };
}

function GifCard({ g, fav, onFav, notify, kind }) {
  const dl = async (ext) => {
    if (g.home) { try { await saveFile(g.file, await fetchBlob(g.preview), notify); } catch (e) { notify('Tải không thành công'); } return; }
    if (g.still) ext = g.ext || 'png';
    const url = ext === 'mp4' ? g.mp4 : g.gif;
    if (!url) { notify('GIF này không có bản ' + ext.toUpperCase()); return; }
    try { await saveFile(slug(g.title) + '.' + ext, await fetchBlob(url), notify); } catch (e) { window.open(url, '_blank', 'noopener'); }
  };
  return (
    <figure className="gif-card">
      <div className={`relative rounded-2xl overflow-hidden ${kind === 'stickers' ? 'checker' : 'bg-zinc-100 dark:bg-white/5'}`} style={{ aspectRatio: g.w + ' / ' + g.h }}>
        {g.green && <span className="absolute left-2 top-2 z-10 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/90 text-emerald-700">Phông xanh</span>}
        {g.video
          ? <video src={g.preview} muted loop autoPlay playsInline preload="metadata" className="w-full h-full object-cover" aria-label={g.title} />
          : <img src={g.preview} alt={g.title} loading="lazy" width={g.w} height={g.h} className="w-full h-full object-cover" />}
      </div>
      <figcaption className="flex items-center gap-1 mt-2">
        <span translate="no" className="text-[13px] text-zinc-500 dark:text-zinc-400 truncate flex-1 pl-1">{g.title}</span>
        <IconBtn label={fav ? 'Bỏ lưu' : 'Lưu'} onClick={() => onFav(g)} active={fav}><Heart size={16} fill={fav ? 'currentColor' : 'none'} /></IconBtn>
        {!g.home && !g.still && kind !== 'stickers' && <IconBtn label="Tải MP4 (dễ chèn vào CapCut, Premiere)" onClick={() => dl('mp4')}><Film size={16} /></IconBtn>}
        <IconBtn label={g.home ? 'Tải về' : g.still ? 'Tải ảnh' : 'Tải GIF'} onClick={() => dl('gif')}><Download size={16} /></IconBtn>
      </figcaption>
    </figure>
  );
}

function GifGrid({ items, favs, onFav, notify, kind }) {
  return (
    <div className="columns-2 sm:columns-3 lg:columns-4 gap-4 [&>*]:mb-6 [&>*]:break-inside-avoid">
      {items.map(g => <GifCard key={g.id} g={g} kind={g.kind || kind} fav={favs.has('g:' + g.id)} onFav={onFav} notify={notify} />)}
    </div>
  );
}

function useHomeGifs(dir = 'gifs') {
  const [st, set] = useState({ items: [], ready: false });
  const meme = dir === 'memes';
  useEffect(() => {
    getJSON(dir + '/index.json').then(list => set({ ready: true, items: (list || []).filter(x => x && x.file).map(x => ({
      id: (meme ? 'hm-' : 'h-') + x.file, title: x.name || x.file, file: x.file, preview: dir + '/' + encodeURIComponent(x.file),
      w: x.w || (meme ? 1 : 16), h: x.h || (meme ? 1 : 9), tags: x.tags || [], green: !!x.green, home: true, still: meme && !/\.gif$/i.test(x.file), video: /\.(mp4|webm)$/i.test(x.file),
      _h: norm([x.name, x.file, ...(x.tags || [])].join(' ')) })) })).catch(() => set({ items: [], ready: true }));
  }, []);
  return st;
}

/* ---------- Ảnh meme: KLIPY static-memes (thịnh hành + tìm) và Imgflip (100 mẫu kinh điển) ---------- */
function useImgflip(enabled) {
  const [st, set] = useState({ items: [], loading: false, error: '' });
  useEffect(() => {
    if (!enabled || st.items.length || st.loading) return;
    set(s => ({ ...s, loading: true, error: '' }));
    fetch('https://api.imgflip.com/get_memes').then(r => r.json()).then(d => {
      const items = ((d && d.data && d.data.memes) || []).filter(m => m && m.url).map(m => ({
        id: 'if-' + m.id, title: m.name || 'Meme', preview: m.url, w: +m.width || 400, h: +m.height || 400, gif: m.url,
        still: true, ext: (m.url.split('.').pop() || 'jpg').toLowerCase(), _h: norm(m.name || '') }));
      set({ items, loading: false, error: '' });
    }).catch(() => set({ items: [], loading: false, error: 'Không tải được danh sách Imgflip, thử lại sau nhé' }));
  }, [enabled]);
  return st;
}

function MemeView({ q, favs, onFav, notify, openSettings }) {
  const hasKlipy = !!cfg().klipyKey;
  const home = useHomeGifs('memes');
  const hasHome = home.items.length > 0;
  const SRCS = [...(hasHome ? [['home', 'Meme Việt']] : []), ...(hasKlipy ? [['hot', 'Đang hot']] : []), ['classic', 'Kinh điển']];
  const [want, setWant] = useState(() => store.get('sg-memesrc', LANG === 'en' ? 'hot' : 'home'));
  const setSrc = (v) => { setWant(v); store.set('sg-memesrc', v); };
  const src = SRCS.some(x => x[0] === want) ? want : SRCS[0][0];
  const [dq, setDq] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 400); return () => clearTimeout(t); }, [q]);
  const kp = useKlipy('static-memes', dq, src === 'hot' && hasKlipy && !(want === 'home' && !home.ready));
  const ifl = useImgflip(src === 'classic');
  const chips = SRCS.length > 1 ? <div className="mb-8"><Chips items={SRCS} value={src} onChange={setSrc} /></div> : null;
  const more = (st) => st.more && <div className="flex justify-center pt-6"><button type="button" onClick={st.loadMore} disabled={st.loading} className="btn-soft">{st.loading ? 'Đang tải…' : 'Xem thêm'}</button></div>;
  if (want === 'home' && !home.ready) return <Loading />;
  if (src === 'home') {
    const hw = norm(dq).split(/\s+/).filter(Boolean);
    const hl = home.items.filter(g => hw.every(w => g._h.includes(w)));
    return (
      <div>
        <PageTitle title={dq ? `Meme Việt cho “${dq}”` : 'Meme Việt'} sub="Ảnh meme Việt do SGFinder gom lại. Tải về chèn chữ hoặc đưa thẳng vào video." />
        {chips}
        {!hl.length ? <Empty title="Không có ảnh nào khớp" sub="Thử từ khoá khác hoặc tìm ở mục Đang hot nhé." />
          : <GifGrid items={hl} favs={favs} onFav={(g) => onFav(g)} notify={notify} kind="memes" />}
      </div>
    );
  }
  if (src === 'hot') return (
    <div>
      <PageTitle title={dq ? `Ảnh meme cho “${dq}”` : 'Ảnh meme thịnh hành'} sub="Ảnh meme đang được chia sẻ nhiều. Tìm bằng tiếng Anh sẽ ra nhiều hơn."
        right={<span className="hidden sm:block text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">Powered by KLIPY</span>} />
      {chips}
      {kp.error ? <Empty title={kp.error} action={<button type="button" onClick={openSettings} className="btn-soft">Kiểm tra cài đặt</button>} />
        : kp.loading && !kp.items.length ? <Loading />
        : !kp.items.length ? <Empty title="Không có ảnh nào" sub="Thử từ khoá khác, tiếng Anh thường ra nhiều hơn." />
        : (<><GifGrid items={kp.items} favs={favs} onFav={(g) => onFav(g)} notify={notify} kind="memes" />{more(kp)}</>)}
      <p className="sm:hidden text-center text-[11px] font-semibold tracking-wide text-zinc-400 uppercase mt-8">Powered by KLIPY</p>
    </div>
  );
  const words = norm(dq).split(/\s+/).filter(Boolean);
  const list = ifl.items.filter(g => words.every(w => g._h.includes(w)));
  return (
    <div>
      <PageTitle title={dq ? `Ảnh meme cho “${dq}”` : 'Meme kinh điển'} sub="100 mẫu meme được dùng nhiều nhất trên Imgflip. Tải về để chèn chữ hoặc đưa vào video."
        right={<span className="hidden sm:block text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">Nguồn: Imgflip</span>} />
      {chips}
      {ifl.error ? <Empty title={ifl.error} />
        : ifl.loading && !ifl.items.length ? <Loading />
        : !list.length ? <Empty title="Không có ảnh nào" sub={hasKlipy ? 'Thử tìm ở mục Đang hot nhé.' : 'Thử từ khoá khác nhé.'} />
        : <GifGrid items={list} favs={favs} onFav={(g) => onFav(g)} notify={notify} kind="memes" />}
    </div>
  );
}

/* ---------- Font chữ: font Google (OFL/Apache), chia gõ được tiếng Việt / không. Dữ liệu từ scripts/build_fonts.py ---------- */
const FONT_CATS = [['pick', 'Gợi ý cho video'], ['all', 'Tất cả'], ['s', 'Không chân'], ['r', 'Có chân'], ['d', 'Trang trí'], ['h', 'Viết tay'], ['m', 'Đơn cách']];
const FONT_CAT_NAME = { s: 'Không chân', r: 'Có chân', d: 'Trang trí', h: 'Viết tay', m: 'Đơn cách' };
const FONT_PICKS = ['be-vietnam-pro', 'montserrat', 'anton', 'bungee', 'oswald', 'baloo-2', 'lexend', 'paytone-one', 'sigmar-one', 'dela-gothic-one', 'pacifico', 'dancing-script', 'lobster', 'patrick-hand', 'chakra-petch', 'bangers', 'nunito', 'playfair-display', 'josefin-sans', 'barlow-condensed', 'archivo-black', 'saira-stencil-one', 'itim', 'mali',
  'bebas-neue', 'luckiest-guy', 'permanent-marker', 'poppins', 'press-start-2p', 'creepster', 'rubik-mono-one', 'black-ops-one', 'righteous', 'fredoka', 'bowlby-one-sc', 'titan-one', 'monoton', 'bungee-shade', 'shrikhand', 'russo-one', 'caveat', 'kaushan-script', 'satisfy', 'staatliches', 'abril-fatface', 'alfa-slab-one', 'audiowide', 'orbitron'];
const WEIGHT_NAME = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
let fontsTtf = null;
const loadedFontCss = new Set();
function loadFontCss(id, w) {
  const k = id + '/' + w; if (loadedFontCss.has(k)) return; loadedFontCss.add(k);
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `https://cdn.jsdelivr.net/npm/@fontsource/${id}@latest/${w}.css`; document.head.appendChild(l);
}
function FontCard({ f, text, notify }) {
  const [id, family, cat, vi, ws] = f;
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const w = ws.includes(400) ? 400 : ws.reduce((a, b) => Math.abs(b - 400) < Math.abs(a - 400) ? b : a, ws[0]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { loadFontCss(id, w); io.disconnect(); } }, { rootMargin: '300px' });
    io.observe(el); return () => io.disconnect();
  }, [id, w]);
  const download = async () => {
    if (busy) return; setBusy(true);
    try {
      if (!fontsTtf) fontsTtf = getJSON('data/fonts-ttf.json');
      const map = (await fontsTtf)[id] || {};
      const list = Object.keys(map).map(Number).sort((a, b) => a - b);
      if (!list.length) throw new Error('none');
      const base = family.replace(/[^A-Za-z0-9]+/g, '');
      const files = await Promise.all(list.map(async (wt) => {
        const r = await fetch('https://fonts.gstatic.com/' + map[wt]); if (!r.ok) throw new Error('http');
        return { name: `${base}-${WEIGHT_NAME[wt] || wt}.ttf`, data: new Uint8Array(await r.arrayBuffer()) };
      }));
      if (files.length === 1) await saveFile(files[0].name, new Blob([files[0].data], { type: 'font/ttf' }), notify);
      else await saveFile(base + '.zip', zipFiles(files), notify);
    } catch (e) { fontsTtf = null; notify('Tải font không thành công, thử lại sau nhé'); }
    setBusy(false);
  };
  return (
    <div ref={ref} className="rounded-2xl border border-zinc-200 dark:border-white/10 p-4 sm:p-5 flex flex-col min-w-0">
      <div className="text-[28px] sm:text-[32px] leading-tight break-words min-h-[2.6em] mb-3" style={{ fontFamily: `'${family}', system-ui`, fontWeight: w }} translate="no">{text || family}</div>
      <div className="mt-auto flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-semibold truncate" translate="no">{family}</div>
          <div className="text-[12.5px] text-zinc-500 dark:text-zinc-400 truncate">{FONT_CAT_NAME[cat]} · {ws.length} độ đậm{vi ? ' · Tiếng Việt' : ''}</div>
        </div>
        <IconBtn label="Xem trên Google Fonts" onClick={() => window.open('https://fonts.google.com/specimen/' + family.replace(/ /g, '+'), '_blank', 'noopener')}><ExternalLink size={16} /></IconBtn>
        <button type="button" onClick={download} disabled={busy} className="btn-soft !px-3 shrink-0"><Download size={16} />{busy ? 'Đang tải…' : 'Tải font'}</button>
      </div>
    </div>
  );
}
function FontView({ q, notify }) {
  const [data, setData] = useState(null);
  useEffect(() => { getJSON('data/fonts.json').then(d => setData((d && d.fonts) || []), () => setData([])); }, []);
  const [vi, setVi] = useState(() => store.get('sg-fontvi', LANG === 'en' ? 'other' : 'vi'));
  const [cat, setCat] = useState(() => store.get('sg-fontcat', 'pick'));
  useEffect(() => { store.set('sg-fontvi', vi); store.set('sg-fontcat', cat); }, [vi, cat]);
  const [text, setText] = useState('');
  const [lim, setLim] = useState(30);
  useEffect(() => setLim(30), [vi, cat, q]);
  const words = norm(q.trim()).split(/\s+/).filter(Boolean);
  const list = useMemo(() => {
    if (!data) return [];
    let l = data.filter(f => (vi === 'vi') === !!f[3]);
    if (words.length) l = l.filter(f => words.every(w => norm(f[1] + ' ' + FONT_CAT_NAME[f[2]]).includes(w)));
    else if (cat === 'pick') { const ix = new Map(FONT_PICKS.map((x, i) => [x, i])); l = l.filter(f => ix.has(f[0])).sort((a, b) => ix.get(a[0]) - ix.get(b[0])); }
    else if (cat !== 'all') l = l.filter(f => f[2] === cat);
    return l;
  }, [data, vi, cat, q]);
  const sample = text || (vi === 'vi' ? 'Hôm nay quay gì đây ta?' : 'Make it pop!');
  return (
    <div>
      <PageTitle title={q.trim() ? `Font cho “${q.trim()}”` : 'Font chữ'} sub="Font miễn phí từ Google Fonts, dùng được cả cho video kiếm tiền. Tải về, cài vào máy rồi chọn trong CapCut hay Premiere."
        right={<span className="hidden sm:block text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">Nguồn: Google Fonts</span>} />
      <div className="mb-4"><Chips items={[['vi', 'Gõ được tiếng Việt'], ['other', 'Không có tiếng Việt']]} value={vi} onChange={setVi} /></div>
      {!words.length && <div className="mb-5"><Chips items={FONT_CATS} value={cat} onChange={setCat} /></div>}
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="Gõ chữ để xem thử…" className="input mb-6 max-w-xl" aria-label="Chữ xem thử" />
      {!data ? <Loading /> : !list.length ? <Empty title={data.length ? 'Không có font nào khớp' : 'Chưa tải được danh sách font'} sub={data.length ? 'Thử từ khoá khác hoặc đổi nhóm nhé.' : 'Thử lại sau nhé.'} />
        : (<>
          <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mb-3">{list.length} font</p>
          <div className="grid sm:grid-cols-2 gap-3">{list.slice(0, lim).map(f => <FontCard key={f[0]} f={f} text={sample} notify={notify} />)}</div>
          {list.length > lim && <div className="flex justify-center pt-6"><button type="button" onClick={() => setLim(l => l + 30)} className="btn-soft">Xem thêm</button></div>}
          {vi === 'other' && <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-8">Font nhóm này không có dấu tiếng Việt: gõ tiếng Việt sẽ bị lỗi chữ, hợp với tiêu đề tiếng Anh hoặc chữ không dấu.</p>}
        </>)}
    </div>
  );
}

function GifView({ q, favs, onFav, notify, openSettings, keysVer }) {
  const hasKlipy = !!cfg().klipyKey, hasGiphy = !!giphyUrl('gifs/trending', {});
  const SRCS = [['home', 'Kho nhà làm'], ...(hasKlipy ? [['kgifs', 'GIF KLIPY'], ['kstickers', 'Sticker KLIPY']] : []), ...(hasGiphy || !hasKlipy ? [['gifs', 'GIF GIPHY'], ['stickers', 'Sticker GIPHY']] : [])];
  const [src, setSrc] = useState(() => { const v = store.get('sg-gifsrc', 'home'); return SRCS.some(x => x[0] === v) ? v : 'home'; });
  useEffect(() => { store.set('sg-gifsrc', src); }, [src]);
  const [dq, setDq] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 400); return () => clearTimeout(t); }, [q]);
  const home = useHomeGifs();
  const isKlipy = src === 'kgifs' || src === 'kstickers';
  const isGiphy = src === 'gifs' || src === 'stickers';
  const enabled = isGiphy && hasGiphy && keysVer >= 0;
  const gp = useGiphy(isGiphy ? src : 'gifs', dq, enabled);
  const kp = useKlipy(src === 'kstickers' ? 'stickers' : 'gifs', dq, isKlipy && hasKlipy);
  const tagged = gp.items.map(g => ({ ...g, kind: src }));
  const words = norm(dq).split(/\s+/).filter(Boolean);
  const [greenOnly, setGreenOnly] = useState(false);
  const homeList = home.items.filter(g => words.every(w => g._h.includes(w)) && (!greenOnly || g.green));
  const chips = <div className="mb-8"><Chips items={SRCS} value={src} onChange={setSrc} /></div>;
  if (isKlipy) return (
    <div>
      <PageTitle title={dq ? `KLIPY cho “${dq}”` : src === 'kstickers' ? 'Sticker thịnh hành' : 'GIF thịnh hành'} sub="Tải MP4 để kéo thẳng vào CapCut hay Premiere. Sticker có nền trong suốt."
        right={<span className="hidden sm:block text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">Powered by KLIPY</span>} />
      {chips}
      {kp.error ? <Empty title={kp.error} action={<button type="button" onClick={openSettings} className="btn-soft">Kiểm tra cài đặt</button>} />
        : kp.loading && !kp.items.length ? <Loading />
        : !kp.items.length ? <Empty title="Không có GIF nào" sub="Thử từ khoá khác, tiếng Anh thường ra nhiều hơn." />
        : (<>
          <GifGrid items={kp.items.map(g => ({ ...g, kind: src === 'kstickers' ? 'stickers' : 'gifs' }))} favs={favs} onFav={(g) => onFav(g)} notify={notify} kind={src === 'kstickers' ? 'stickers' : 'gifs'} />
          {kp.more && <div className="flex justify-center pt-6"><button type="button" onClick={kp.loadMore} disabled={kp.loading} className="btn-soft">{kp.loading ? 'Đang tải…' : 'Xem thêm'}</button></div>}
        </>)}
      <p className="sm:hidden text-center text-[11px] font-semibold tracking-wide text-zinc-400 uppercase mt-8">Powered by KLIPY</p>
    </div>
  );
  if (!isGiphy) return (
    <div>
      <PageTitle title={dq ? `GIF cho “${dq}”` : 'Kho GIF nhà làm'} sub="GIF và clip phông xanh của kênh, tải về chèn thẳng vào video. Phông xanh thì dùng Chroma Key trong CapCut để xoá nền." />
      {chips}
      {home.items.some(g => g.green) && <div className="-mt-4 mb-6"><Chips items={[['all', 'Tất cả'], ['green', 'Chỉ phông xanh']]} value={greenOnly ? 'green' : 'all'} onChange={(v) => setGreenOnly(v === 'green')} /></div>}
      {!home.ready ? <Loading /> : !homeList.length
        ? <Empty title={home.items.length ? 'Không có GIF nào khớp' : 'Kho còn trống'} sub={home.items.length ? 'Thử từ khoá khác hoặc tìm bên GIPHY.' : 'Bỏ file .gif hoặc .mp4 vào thư mục gifs/ trên GitHub là tự hiện ở đây.'} />
        : <GifGrid items={homeList} favs={favs} onFav={(g) => onFav(g)} notify={notify} />}
    </div>
  );
  return (
    <div>
      <PageTitle title={dq ? `GIPHY cho “${dq}”` : src === 'stickers' ? 'Sticker thịnh hành' : 'GIF thịnh hành'} sub="Tải MP4 để kéo thẳng vào CapCut hay Premiere. Sticker có nền trong suốt."
        right={<span className="hidden sm:block text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">Powered by GIPHY</span>} />
      {chips}
      {!enabled ? (
        <Empty title="Cần key GIPHY hoặc KLIPY" sub="Tạo key miễn phí (xem hướng dẫn Bước 8) rồi điền vào config.js, hoặc dán vào Cài đặt để dùng riêng trên máy này." action={<button type="button" onClick={openSettings} className="btn-primary"><Settings size={18} />Mở cài đặt</button>} />
      ) : gp.error ? <Empty title={gp.error} action={<button type="button" onClick={openSettings} className="btn-soft">Kiểm tra cài đặt</button>} />
        : gp.loading && !gp.items.length ? <Loading />
        : !gp.items.length ? <Empty title="Không có GIF nào" sub="Thử từ khoá khác, tiếng Anh thường ra nhiều hơn." />
        : (<>
          <GifGrid items={tagged} favs={favs} onFav={(g) => onFav(g)} notify={notify} kind={src} />
          {gp.offset < gp.total && <div className="flex justify-center pt-6"><button type="button" onClick={gp.more} disabled={gp.loading} className="btn-soft">{gp.loading ? 'Đang tải…' : 'Xem thêm'}</button></div>}
        </>)}
      <p className="sm:hidden text-center text-[11px] font-semibold tracking-wide text-zinc-400 uppercase mt-8">Powered by GIPHY</p>
    </div>
  );
}

/* ---------- Nhạc nền ---------- */
function TrackRow({ it, notify }) {
  const sp = useSP(), on = sp.isOn(it.id);
  const credit = it.creditLine || `"${it.name}" by ${it.artist}${it.page ? ' (' + it.page + ')' : ''} – ${it.lic}`;
  const dl = () => {
    const u = it.dlUrl || it.url;
    const ext = ((u.split('?')[0].match(/\.(mp3|ogg|wav|flac|m4a)$/i) || [])[1] || 'mp3').toLowerCase();
    fetchBlob(u).then(b => saveFile(slug(it.name) + '.' + ext, b, notify))
      .catch(() => fileProxy(u) ? fetchBlob(fileProxy(u)).then(b => saveFile(slug(it.name) + '.' + ext, b, notify)) : Promise.reject())
      .catch(() => { window.open(it.page || it.url, '_blank', 'noopener'); notify('Đã mở trang bài nhạc, bấm Download ở đó nhé'); });
  };
  return (
    <div className={`srow ${on ? 'is-on' : ''}`} style={{ '--c': btnColor(it) }}>
      <PlayButton item={it} onError={() => notify('Không phát được bài này, thử mở trang gốc nhé')} />
      <div className="min-w-0 flex-1">
        <div className="srow-name" translate="no">{it.name}</div>
        <div className="text-[12.5px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5">{[it.artist, it.source, it.dur ? fmt(it.dur) : null].filter(Boolean).join(' · ')}</div>
      </div>
      {it.lic && <span className="hidden sm:inline-flex shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-emerald-500/40 text-emerald-700 dark:text-emerald-300">{it.lic}</span>}
      <div className="flex items-center shrink-0 -mr-2">
        {it.lic && it.lic !== 'CC 0' && <IconBtn label="Copy dòng ghi nguồn" onClick={() => copyText(credit, notify, 'Đã copy dòng ghi nguồn, dán vào mô tả video nhé')}><Copy size={17} /></IconBtn>}
        <IconBtn label="Tải về" onClick={dl}><Download size={17} /></IconBtn>
      </div>
      {on && <Progress id={it.id} />}
    </div>
  );
}

const BGM_MOODS = [['Chill', 'chill'], ['Tin tức', 'news'], ['Tin nóng', 'breaking news'], ['Drama', 'dramatic'], ['Kể chuyện', 'documentary'], ['Bí ẩn', 'mystery'], ['Vui nhộn', 'happy upbeat'], ['Hùng tráng', 'epic cinematic'], ['Lo-fi', 'lofi'], ['Piano', 'piano'], ['Hip-hop', 'hip hop beat'], ['Acoustic', 'acoustic guitar'], ['Buồn', 'sad'], ['Hồi hộp', 'suspense tension'], ['Điện tử', 'electronic']];

function useHomeMusic() {
  const [st, set] = useState({ items: [], ready: false });
  useEffect(() => {
    getJSON('music/index.json').then(list => set({ ready: true, items: (list || []).filter(x => x && (x.file || x.yt)).map(x => ({
      id: 'mu-' + (x.file || x.yt), name: x.name || prettyName(x.file || ''), artist: x.artist || '', url: x.file ? 'music/' + encodeURIComponent(x.file) : '', yt: x.yt || '', src: 'home',
      group: x.group || '', views: +x.views || 0, source: x.by ? 'Hay dùng bởi ' + x.by : '', tags: x.tags || [], lic: '', _h: norm([x.name, x.artist, x.by, x.group, ...(x.tags || [])].join(' ')) })) }))
      .catch(() => set({ items: [], ready: true }));
  }, []);
  return st;
}

const fmtViews = (v) => { try { return new Intl.NumberFormat(LANG === 'en' ? 'en' : 'vi', { notation: 'compact', maximumFractionDigits: 1 }).format(v) + (LANG === 'en' ? ' views' : ' lượt xem'); } catch (e) { return v + ''; } };
/* Bài chỉ có link YouTube (chưa có file): nghe bằng trình phát YouTube nhúng, copy tên để tìm trong CapCut. */
function LinkTrackRow({ it, n, open, onToggle, notify }) {
  return (
    <div className={`border-b border-zinc-200/70 dark:border-white/10 ${open ? 'pb-3' : ''}`}>
      <div className="flex items-center gap-3 py-3">
        <button type="button" onClick={onToggle} aria-label={(open ? 'Đóng ' : 'Nghe ') + it.name}
          className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center transition ${open ? 'bg-brand text-white' : 'bg-zinc-100 dark:bg-white/10'}`}>
          {open ? <X size={18} /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
        </button>
        <span className="w-6 shrink-0 text-right text-sm tabular-nums text-zinc-400">{n}</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold truncate" translate="no">{it.name}</div>
          <div className="text-[12.5px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5">{[it.artist, it.source].filter(Boolean).join(' · ')}</div>
        </div>
        {it.views > 0 && <span className="hidden sm:inline shrink-0 text-[12px] tabular-nums text-zinc-400" title="Lượt xem trên YouTube">{fmtViews(it.views)}</span>}
        <div className="flex items-center shrink-0 -mr-2">
          <IconBtn label="Copy tên bài (dán vào ô tìm nhạc CapCut)" onClick={() => copyText(it.name, notify, 'Đã copy tên bài, dán vào ô tìm nhạc nhé')}><Copy size={17} /></IconBtn>
          <IconBtn label="Copy link YouTube" onClick={() => copyText('https://www.youtube.com/watch?v=' + it.yt, notify, 'Đã copy link YouTube')}><LinkIcon size={17} /></IconBtn>
          <IconBtn label="Mở trên YouTube" onClick={() => window.open('https://www.youtube.com/watch?v=' + it.yt, '_blank', 'noopener')}><ExternalLink size={17} /></IconBtn>
        </div>
      </div>
      {open && (
        <div className="rounded-xl overflow-hidden bg-black aspect-video max-w-xl">
          <iframe src={`https://www.youtube-nocookie.com/embed/${it.yt}?autoplay=1&rel=0`} title={it.name} className="w-full h-full" allow="autoplay; encrypted-media; picture-in-picture; clipboard-write; web-share" allowFullScreen />
        </div>
      )}
    </div>
  );
}

/* ---------- Tham khảo: nhạc nền và hiệu ứng mà từng kênh hay dùng (data/ref.json) ---------- */
function RefView({ q, notify }) {
  const [data, setData] = useState(null);
  useEffect(() => { getJSON('data/ref.json').then(d => setData(Array.isArray(d) ? d : []), () => setData([])); }, []);
  const [pick, setPick] = useState(() => store.get('sg-ref', ''));
  const [openYt, setOpenYt] = useState('');
  const [lim, setLim] = useState(50);
  useEffect(() => setLim(50), [pick, q]);
  if (!data) return <Loading />;
  if (!data.length) return <Empty title="Chưa có kênh nào" />;
  const ch = data.find(c => c.id === pick) || data[0];
  const ws = norm(q.trim()).split(/\s+/).filter(Boolean);
  const hit = (...xs) => { const h = norm(xs.filter(Boolean).join(' ')); return ws.every(w => h.includes(w)); };
  const music = (ch.music || []).map(m => ({ id: 'ref-' + ch.id + '-' + m.yt, yt: m.yt, name: m.name, artist: m.artist || '', views: +m.views || 0, source: m.note || '' }))
    .filter(m => hit(m.name, m.artist, m.source)).sort((a, b) => b.views - a.views);
  const sfx = (ch.sfx || []).map((x, i) => x.yt
    ? ({ id: 'ref-sfx-' + ch.id + '-' + i, yt: x.yt, name: x.name, artist: x.artist || '', views: +x.views || 0, source: x.note || '' })
    : ({ id: 'ref-sfx-' + ch.id + '-' + i, name: x.name, artist: x.artist, url: x.url, dlUrl: x.url, page: x.page, lic: 'CC 0', source: x.title, src: 'ov' }))
    .filter(x => hit(x.name, x.source, x.artist));
  const sfxYt = sfx.filter(x => x.yt), sfxCc = sfx.filter(x => !x.yt);
  const sec = (title, n) => <h2 className="text-lg font-bold mt-10 mb-4">{title} <span className="text-zinc-400 font-semibold">{n}</span></h2>;
  return (
    <div>
      <PageTitle title="Tham khảo" sub="Nhạc nền và hiệu ứng mà các kênh nổi tiếng hay dùng. Chọn kênh để xem." />
      {data.length > 1 && <div className="mb-6"><Chips items={data.map(c => [c.id, c.name])} value={ch.id} onChange={(v) => { setPick(v); store.set('sg-ref', v); }} /></div>}
      <div className="rounded-2xl border border-zinc-200 dark:border-white/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-xl font-bold" translate="no">{ch.name}</div>
          {ch.desc && <p className="text-[14px] text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">{ch.desc}</p>}
        </div>
        {ch.channel && <a href={ch.channel} target="_blank" rel="noopener" className="btn-soft shrink-0"><ExternalLink size={16} />Xem kênh</a>}
      </div>
      {music.length > 0 && (<>
        {sec('Nhạc nền hay dùng', music.length)}
        <div className="slist">{music.slice(0, lim).map((it, i) => <LinkTrackRow key={it.id} it={it} n={i + 1} open={openYt === it.id} onToggle={() => setOpenYt(o => o === it.id ? '' : it.id)} notify={notify} />)}</div>
        {music.length > lim && <div className="flex justify-center pt-6"><button type="button" onClick={() => setLim(l => l + 50)} className="btn-soft">Xem thêm ({music.length - lim} bài)</button></div>}
      </>)}
      {sfx.length > 0 && (<>
        {sec('Hiệu ứng hay dùng', sfx.length)}
        {sfxYt.length > 0 && <div className="slist mb-6">{sfxYt.map((it, i) => <LinkTrackRow key={it.id} it={it} n={i + 1} open={openYt === it.id} onToggle={() => setOpenYt(o => o === it.id ? '' : it.id)} notify={notify} />)}</div>}
        {sfxCc.length > 0 && (<>
          <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mb-4">Bản miễn phí bản quyền (CC0) có âm thanh tương tự, tải về dùng thoải mái, kể cả video kiếm tiền.</p>
          <div className="slist">{sfxCc.map(it => <TrackRow key={it.id} it={it} notify={notify} />)}</div>
        </>)}
      </>)}
      {!music.length && !sfx.length && <Empty title="Không có gì khớp" sub="Thử từ khoá khác nhé." />}
      <p className="text-xs text-zinc-400 mt-10 leading-relaxed">Danh sách do SGFinder tổng hợp từ người hâm mộ và nguồn công khai, có thể chưa đầy đủ hoặc chưa chính xác 100%. Nhạc có bản quyền chỉ để nghe thử và tìm tên bài.</p>
    </div>
  );
}

function BgmView({ notify, q = '' }) {
  const pop = useHomeMusic();
  const [pick, setPick] = useState(() => store.get('sg-bgmtab', null));
  const tab = pick === 'pop' || pick === 'cc' ? pick : (pop.items.length ? 'pop' : 'cc');
  const setTab = (v) => { setPick(v); store.set('sg-bgmtab', v); };
  const [ptag, setPtag] = useState('');
  const [pgroup, setPgroup] = useState('');
  const [openYt, setOpenYt] = useState('');
  const [plim, setPlim] = useState(50);
  const [mood, setMood] = useState(BGM_MOODS[0][1]);
  const [len, setLen] = useState('');
  const [dq, setDq] = useState(q.trim());
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 450); return () => clearTimeout(t); }, [q]);
  useEffect(() => setPlim(50), [pgroup, ptag, dq]);
  const ov = useOpenverse('music', dq || mood, len, tab === 'cc');
  const ws = norm(q).split(/\s+/).filter(Boolean);
  const hitW = (txt) => { const h = norm(txt); return ws.every(w => h.includes(w)); };
  const chips = <div className="mb-8"><Chips items={[['pop', 'Nhạc hay dùng'], ['cc', 'Nhạc có giấy phép']]} value={tab} onChange={setTab} /></div>;
  if (tab === 'pop') {
    const groups = [...new Set(pop.items.map(x => x.group || 'Khác'))];
    const curGroup = groups.includes(pgroup) ? pgroup : groups[0];
    const inGroup = (dq ? pop.items : pop.items.filter(x => (x.group || 'Khác') === curGroup)).slice().sort((a, b) => b.views - a.views);
    const tags = [...new Set(inGroup.flatMap(x => x.tags))].filter(t => !groups.some(g => norm(g) === norm(t))).slice(0, 20);
    const list = inGroup.filter(x => ws.every(w => x._h.includes(w)) && (!ptag || x.tags.includes(ptag)));
    return (
      <div>
        <PageTitle title={dq ? `Nhạc cho “${dq}”` : 'Nhạc nền'} sub="Những bài nhạc nền mà các YouTuber, TikToker và trang tin hay dùng, do SGFinder tìm và gom lại." />
        <div className="-mt-2 mb-6 flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[13.5px] leading-snug text-amber-800 dark:text-amber-300">
          <Flag size={15} className="mt-0.5 shrink-0" />
          <span><b>Lưu ý:</b> nhạc ở đây có thể bị dính bản quyền. Dùng trong video đăng YouTube, Facebook, TikTok có thể bị tắt tiếng, chặn kiếm tiền hoặc gỡ video. Cần nhạc an toàn thì chọn mục <b>Nhạc có giấy phép</b>.</span>
        </div>
        {chips}
        {groups.length > 0 && !dq && <div className="-mt-4 mb-4"><Chips items={groups.map(g => [g, g])} value={curGroup} onChange={(v) => { setPgroup(v); setPtag(''); }} /></div>}
        {tags.length > 1 && !dq && (
          <div className="mb-6 overflow-hidden rounded-2xl bg-zinc-100/80 dark:bg-white/[.04] border border-zinc-200/70 dark:border-white/10 px-3 sm:px-4 py-3">
            <Chips small items={[['', 'Tất cả'], ...tags.map(t => [t, t])]} value={ptag} onChange={setPtag} />
          </div>
        )}
        {!pop.ready ? <Loading /> : !list.length
          ? <Empty title={pop.items.length ? 'Không có bài nào khớp' : 'Sắp có nhạc ở đây'} sub={pop.items.length ? 'Thử từ khoá khác nhé.' : 'Tụi mình đang gom những bài nhạc nền các creator hay dùng. Trong lúc chờ, xem mục Nhạc có giấy phép nhé.'}
              action={!pop.items.length && <button type="button" onClick={() => setTab('cc')} className="btn-soft">Xem Nhạc có giấy phép</button>} />
          : (<>
            {list.some(x => !x.url) && <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mb-4">Bài có biểu tượng ▶ nghe ngay trên web qua YouTube. Bấm nút copy để lấy tên bài, dán vào ô tìm nhạc của CapCut hoặc TikTok là ra.</p>}
            <div className="slist">{list.slice(0, plim).map((it, i) => it.url ? <TrackRow key={it.id} it={it} notify={notify} />
              : <LinkTrackRow key={it.id} it={it} n={i + 1} open={openYt === it.id} onToggle={() => setOpenYt(o => o === it.id ? '' : it.id)} notify={notify} />)}</div>
            {list.length > plim && <div className="flex justify-center pt-8"><button type="button" onClick={() => setPlim(l => l + 50)} className="btn-soft">Xem thêm ({list.length - plim} bài)</button></div>}
          </>)}
      </div>
    );
  }
  if (tab === 'cc') return (
    <div>
      <PageTitle title={dq ? `Nhạc cho “${dq}”` : 'Nhạc nền'} sub="Nhạc người thật sáng tác (Jamendo, Wikimedia, Freesound…) qua Openverse, chỉ lấy loại dùng được cho video kiếm tiền. Bài cần ghi nguồn có nút copy dòng ghi nguồn." />
      {chips}
      {!dq && <div className="-mt-4 mb-3"><Chips items={BGM_MOODS.map(([l, v]) => [v, l])} value={mood} onChange={setMood} /></div>}
      <div className="mb-6"><Chips items={[['', 'Mọi độ dài'], ['short', '30 giây – 2 phút'], ['medium', '2 – 10 phút']]} value={len} onChange={setLen} /></div>
      {ov.error ? <Empty title={ov.error} />
        : ov.loading && !ov.items.length ? <Loading />
        : !ov.items.length ? <Empty title="Không có bài nào" sub="Thử từ khoá tiếng Anh như chill, piano, happy, epic." />
        : (<>
          <div className="slist">{ov.items.map(it => <TrackRow key={it.id} it={it} notify={notify} />)}</div>
          {ov.more && <div className="flex justify-center pt-8"><button type="button" onClick={ov.loadMore} disabled={ov.loading} className="btn-soft">{ov.loading ? 'Đang tải…' : 'Xem thêm'}</button></div>}
        </>)}
    </div>
  );
  return null;
}

function PlayerBar({ eng, track, playing, onToggle, onNext, onPrev, onClose }) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(x => x + 1); eng.subs.add(f); return () => eng.subs.delete(f); }, [eng]);
  const total = trackSteps(track), frac = eng.tr === track ? Math.min(1, eng.step / total) : 0;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 bg-white/90 dark:bg-[#15171c]/90 backdrop-blur border-t border-zinc-200/70 dark:border-white/10" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="h-0.5 bg-zinc-200 dark:bg-white/10"><div className="h-full bg-brand" style={{ width: frac * 100 + '%' }} /></div>
      <div className="max-w-[1080px] mx-auto px-4 h-16 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold truncate">{track.name}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{track.artist}</div>
        </div>
        <IconBtn label="Bài trước" onClick={onPrev}><SkipBack size={18} /></IconBtn>
        <button type="button" onClick={onToggle} aria-label={playing ? 'Tạm dừng' : 'Phát'} className="w-11 h-11 rounded-full bg-brand text-white flex items-center justify-center active:scale-95 transition">
          {playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" className="ml-0.5" />}
        </button>
        <IconBtn label="Bài tiếp" onClick={onNext}><SkipForward size={18} /></IconBtn>
        <IconBtn label="Đóng trình phát" onClick={onClose}><X size={18} /></IconBtn>
      </div>
    </div>
  );
}

function VolumeControl() {
  const sp = useSP(); const [open, setOpen] = useState(false); const ref = useRef(null);
  useEffect(() => { if (!open) return; const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }; document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f); }, [open]);
  const v = sp.vol;
  return (
    <div className="relative" ref={ref}>
      <IconBtn label={'Âm lượng sound: ' + Math.round(v * 100) + '%'} onClick={() => setOpen(o => !o)} active={open}>{v === 0 ? <VolumeX size={19} /> : <Volume2 size={19} />}</IconBtn>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-64 rounded-2xl p-4 bg-[color:var(--surface)] border border-zinc-200 dark:border-white/10 shadow-xl">
          <div className="flex items-center justify-between text-sm font-semibold mb-3"><span>Âm lượng sound</span><span className="tabular-nums text-zinc-400">{Math.round(v * 100)}%</span></div>
          <input type="range" min="0" max="100" value={Math.round(v * 100)} onChange={(e) => SP.setVol(+e.target.value / 100)} aria-label="Âm lượng sound" className="w-full accent-brand" />
          <label className="flex items-start gap-2.5 mt-4 pt-4 border-t border-zinc-200 dark:border-white/10 text-sm cursor-pointer">
            <input type="checkbox" checked={sp.overlap} onChange={(e) => SP.setOverlap(e.target.checked)} className="mt-0.5 w-4 h-4 accent-brand" />
            <span><span className="font-semibold">Phát chồng nhiều sound</span><span className="block text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Tắt: bấm sound khác thì sound đang kêu tự dừng.</span></span>
          </label>
        </div>
      )}
    </div>
  );
}

/* ---------- Trang quản trị (sửa thẳng repo GitHub) ---------- */
const detectRepo = () => {
  const c = cfg(); if (c.repo) return c.repo;
  const h = location.hostname;
  if (h.endsWith('.github.io')) { const seg = location.pathname.split('/').filter(Boolean)[0]; return h.split('.')[0] + '/' + (seg || h); }
  return 'qtienn1410/sgfinder';
};
const b64utf8 = (str) => btoa(unescape(encodeURIComponent(str)));
const unb64utf8 = (b) => decodeURIComponent(escape(atob(String(b).replace(/\n/g, ''))));
const fileB64 = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
const safeName = (name, ext) => slug(name).slice(0, 60) + '.' + ext;

function makeGH(token, repo) {
  const call = async (path, opts = {}) => {
    const r = await fetch('https://api.github.com' + path, { ...opts, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 404 && opts.allow404) return null;
    if (!r.ok) { const e = new Error('GitHub ' + r.status); e.status = r.status; try { e.detail = (await r.json()).message; } catch (x) {} throw e; }
    return r.status === 204 ? null : r.json();
  };
  const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
  return {
    repo,
    me: () => call('/user'),
    info: () => call('/repos/' + repo),
    getJSON: async (path, fallback) => { const f = await call('/repos/' + repo + '/contents/' + enc(path), { allow404: true }); return f ? { sha: f.sha, data: JSON.parse(unb64utf8(f.content)) } : { sha: null, data: fallback }; },
    sha: async (path) => { const f = await call('/repos/' + repo + '/contents/' + enc(path), { allow404: true }); return f ? f.sha : null; },
    put: (path, b64, message, sha) => call('/repos/' + repo + '/contents/' + enc(path), { method: 'PUT', body: JSON.stringify({ message, content: b64, ...(sha ? { sha } : {}) }) }),
    issues: () => call('/repos/' + repo + '/issues?state=open&per_page=100'),
    closeIssue: (n, note) => call('/repos/' + repo + '/issues/' + n + '/comments', { method: 'POST', body: JSON.stringify({ body: note }) })
      .then(() => call('/repos/' + repo + '/issues/' + n, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) })),
    del: (path, sha, message) => call('/repos/' + repo + '/contents/' + enc(path), { method: 'DELETE', body: JSON.stringify({ message, sha }) }),
  };
}

function AdminView({ notify }) {
  const [token, setToken] = useState(() => store.get('sg-gh', ''));
  const [input, setInput] = useState('');
  const [who, setWho] = useState(null);
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  const repo = detectRepo();
  const gh = useMemo(() => token ? makeGH(token, repo) : null, [token, repo]);
  useEffect(() => {
    if (!gh) { setWho(null); return; }
    setChecking(true); setErr('');
    Promise.all([gh.me(), gh.info()]).then(([u, r]) => {
      if (!r.permissions || !r.permissions.push) { setErr(`Tài khoản @${u.login} chưa có quyền sửa repo ${repo}. Nhờ chủ repo vào Settings → Collaborators để thêm.`); setWho(null); }
      else setWho(u);
    }).catch(e => { setErr(e.status === 401 ? 'Token không đúng hoặc đã hết hạn.' : e.status === 404 ? `Token chưa được cấp quyền vào repo ${repo}.` : 'Không kết nối được GitHub, thử lại nhé.'); setWho(null); })
      .finally(() => setChecking(false));
  }, [gh]);
  const logout = () => { store.set('sg-gh', ''); setToken(''); setWho(null); };
  if (!token || (!who && !checking)) return (
    <div className="max-w-lg">
      <PageTitle title="Trang quản trị" sub={`Thêm, đổi tên, xoá sound và GIF trong kho. Chỉ người có quyền sửa repo ${repo} trên GitHub mới vào được.`} />
      {err && <p className="mb-5 text-sm font-medium text-brand">{err}</p>}
      <ol className="text-sm text-zinc-600 dark:text-zinc-300 space-y-2 mb-6 list-decimal pl-5 leading-relaxed">
        <li>Mở <a className="text-brand underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">trang tạo token của GitHub</a>.</li>
        <li>Repository access: chọn <b>Only select repositories</b> → <b>{repo}</b>.</li>
        <li>Permissions → Repository permissions → <b>Contents: Read and write</b>. Bấm Generate token.</li>
        <li>Dán token vào ô dưới. Token chỉ lưu trong trình duyệt này, không gửi cho ai ngoài GitHub.</li>
      </ol>
      <form onSubmit={(e) => { e.preventDefault(); if (!input.trim()) return; store.set('sg-gh', input.trim()); setToken(input.trim()); setInput(''); }} className="flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="github_pat_…" autoComplete="off" spellCheck="false" className="input flex-1" aria-label="Token GitHub" />
        <button type="submit" className="btn-primary">Đăng nhập</button>
      </form>
    </div>
  );
  if (!who) return <Loading />;
  return <AdminPanel gh={gh} who={who} onLogout={logout} notify={notify} />;
}

function CloudReports({ notify }) {
  const cloud = useCloud(); const [st, setSt] = useState({ admin: null, list: null });
  const [which, setWhich] = useState('open');
  const [draft, setDraft] = useState({});
  const load = useCallback(async () => {
    const admin = await Cloud.isAdmin(); if (!admin) { setSt({ admin: false, list: null }); return; }
    try { setSt({ admin: true, list: await Cloud.listReports(which === 'done') }); } catch (e) { setSt({ admin: true, list: [] }); notify('Không tải được báo lỗi'); }
  }, [which]);
  useEffect(() => { if (cloud.user) load(); }, [cloud.user && cloud.user.id, which]);
  if (!cloud.ready) return <Loading />;
  if (!cloud.user) return <Empty title="Đăng nhập Google để xem báo lỗi" sub="Báo lỗi lưu trên Supabase; chỉ email có trong danh sách admin mới xem được. Bấm Đăng nhập ở góc trên." />;
  if (st.admin === false) return <Empty title="Tài khoản này chưa là admin" sub={`Nhờ Tiến thêm ${cloud.user.email} vào bảng admins trên Supabase (xem hướng dẫn, mục 7).`} />;
  const chips = <div className="mb-6"><Chips items={[['open', 'Chưa xử lý'], ['done', 'Đã xử lý']]} value={which} onChange={(v) => { setWhich(v); setSt(s => ({ ...s, list: null })); }} /></div>;
  if (!st.list) return <>{chips}<Loading /></>;
  if (!st.list.length) return <>{chips}<Empty title={which === 'done' ? 'Chưa có mục nào đã xử lý' : 'Không có báo lỗi nào'} sub="Khách gửi góp ý hoặc bấm “Báo sound lỗi” thì sẽ hiện ở đây." /></>;
  const act = (p, ok) => p.then(() => { notify(ok); load(); }, () => notify('Chưa lưu được, thử lại nhé'));
  const done = (r) => act(Cloud.doneReport(r.id), 'Đã đánh dấu xử lý xong');
  const reply = (r) => { const t = (draft[r.id] || '').trim(); if (!t) return; act(Cloud.replyReport(r.id, t.slice(0, 1000)), 'Đã gửi trả lời'); setDraft(d => ({ ...d, [r.id]: undefined })); };
  const hide = (r) => act(Cloud.hideReport(r.id, !r.hidden), r.hidden ? 'Đã hiện lại trên trang Cộng đồng' : 'Đã ẩn khỏi trang Cộng đồng');
  return (
    <div className="max-w-3xl">
      {chips}
      <div className="divide-y divide-zinc-200/70 dark:divide-white/10">
      {st.list.map(r => (
        <div key={r.id} className="py-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold truncate">{r.sound_name || r.sound_id}</div>
              <div className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1">{(r.reasons || []).join(' · ')}</div>
              {r.note && <div className="text-[13px] mt-1 break-words whitespace-pre-line">{r.note}</div>}
              <div className="text-xs text-zinc-400 mt-1">{new Date(r.created_at).toLocaleString('vi-VN')} · {r.is_public ? (r.hidden ? 'Công khai (đang ẩn)' : 'Công khai') : 'Riêng tư'}</div>
            </div>
            {r.sound_id !== FEEDBACK_ID && <a href={'#/s/' + encodeURIComponent(r.sound_id)} className="btn-soft !h-9 !px-3 text-sm shrink-0">Mở sound</a>}
            {r.is_public && <IconBtn label={r.hidden ? 'Hiện lại trên trang Cộng đồng' : 'Ẩn khỏi trang Cộng đồng'} onClick={() => hide(r)}>{r.hidden ? <Eye size={16} /> : <EyeOff size={16} />}</IconBtn>}
            {!r.done && <button type="button" onClick={() => done(r)} className="btn-soft !h-9 !px-3 text-sm shrink-0"><Check size={16} />Xong</button>}
          </div>
          {r.reply && <div className="mt-3 rounded-xl bg-zinc-100 dark:bg-white/5 p-3 text-[13px]"><b>Đã trả lời:</b> <span className="whitespace-pre-line">{r.reply}</span></div>}
          <div className="mt-3 flex gap-2">
            <textarea value={draft[r.id] || ''} onChange={(e) => setDraft(d => ({ ...d, [r.id]: e.target.value }))} rows={1} maxLength={1000}
              placeholder={r.reply ? 'Sửa câu trả lời…' : 'Trả lời người gửi (hiện ở trang Cộng đồng)…'} className="input !h-auto py-2 text-sm resize-y flex-1" />
            <button type="button" disabled={!(draft[r.id] || '').trim()} onClick={() => reply(r)} className="btn-primary !h-9 !px-3 text-sm shrink-0 self-start disabled:opacity-50"><MessageCircle size={16} />Trả lời</button>
          </div>
        </div>
      ))}
      </div>
    </div>
  );
}

function ReportsPanel({ gh, notify }) {
  const [list, setList] = useState(null);
  const load = useCallback(() => gh.issues().then(xs => setList((xs || []).filter(x => !x.pull_request && (x.title || '').startsWith(REPORT_PREFIX))))
    .catch(() => { setList([]); notify('Không tải được danh sách báo lỗi'); }), [gh]);
  useEffect(() => { load(); }, [load]);
  const done = (x) => gh.closeIssue(x.number, 'Đã xử lý trên Trang quản trị SGFinder. Cảm ơn bạn đã báo!').then(() => { notify('Đã đánh dấu xử lý xong'); load(); }).catch(() => notify('Không đóng được báo lỗi này'));
  if (!list) return <Loading />;
  if (!list.length) return <Empty title="Không có báo lỗi nào" sub="Khách bấm “Báo sound lỗi” trên trang sound thì sẽ hiện ở đây." />;
  return (
    <div className="divide-y divide-zinc-200/70 dark:divide-white/10 max-w-3xl">
      {list.map(x => {
        const id = ((x.body || '').match(/Mã:\s*(\S+)/) || [])[1];
        const lines = (x.body || '').split('\n').filter(l => /^- /.test(l)).map(l => l.slice(2)).join(' · ');
        const note = ((x.body || '').split('Ghi chú thêm:')[1] || '').trim();
        return (
          <div key={x.number} className="py-4 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{x.title.replace(REPORT_PREFIX, '').trim()}</div>
              <div className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1">{lines}</div>
              {note && <div className="text-[13px] mt-1">{note}</div>}
              <div className="text-xs text-zinc-400 mt-1">@{x.user && x.user.login} · {new Date(x.created_at).toLocaleDateString('vi-VN')} · <a href={x.html_url} target="_blank" rel="noopener" className="underline">xem trên GitHub</a></div>
            </div>
            {id && <a href={'#/s/' + encodeURIComponent(id)} className="btn-soft !h-9 !px-3 text-sm shrink-0">Mở sound</a>}
            <button type="button" onClick={() => done(x)} className="btn-primary !h-9 !px-3 text-sm shrink-0"><Check size={16} />Xong</button>
          </div>
        );
      })}
    </div>
  );
}

function AdminPanel({ gh, who, onLogout, notify }) {
  const [tab, setTab] = useState('sound');
  const [busy, setBusy] = useState('');
  const [sounds, setSounds] = useState(null);
  const [gifLib, setGifs] = useState(null);
  const [memeLib, setMemes] = useState(null);
  const [musicLib, setMusic] = useState(null);
  const load = useCallback(async () => {
    const [a, b, c, d, e, m1, m2] = await Promise.all([gh.getJSON('sounds/index.json', []), gh.getJSON('gifs/index.json', []), gh.getJSON('gifs/meta.json', {}), gh.getJSON('memes/index.json', []), gh.getJSON('memes/meta.json', {}), gh.getJSON('music/index.json', []), gh.getJSON('music/meta.json', {})]);
    setSounds(a); setGifs({ index: b, meta: c }); setMemes({ index: d, meta: e }); setMusic({ index: m1, meta: m2 });
  }, [gh]);
  useEffect(() => { load().catch(() => notify('Không tải được danh sách từ GitHub')); }, [load]);
  const run = async (label, fn) => {
    if (busy) return; setBusy(label);
    try { await fn(); await load(); notify('Xong! Khoảng 1–2 phút nữa web cập nhật'); }
    catch (e) { notify(e.status === 409 ? 'Có người vừa sửa cùng lúc, thử lại nhé' : 'Lỗi: ' + (e.detail || e.message)); }
    finally { setBusy(''); }
  };
  const [up, setUp] = useState({ files: [], name: '', cat: 'Hài hước', vn: true, green: false, tags: '', artist: '', by: '' });
  const pickRef = useRef(null);
  const isSound = tab === 'sound';
  const isMeme = tab === 'meme';
  const isMusic = tab === 'music';
  const dir = isMusic ? 'music' : isMeme ? 'memes' : 'gifs';
  const gifs = isMusic ? musicLib : isMeme ? memeLib : gifLib;
  const what = isMusic ? 'nhạc' : isMeme ? 'ảnh meme' : 'GIF';

  const addSounds = () => run('Đang thêm sound…', async () => {
    const list = sounds.data.slice(); const used = new Set(list.map(x => x.file));
    for (const f of up.files) {
      const ext = (f.name.split('.').pop() || 'mp3').toLowerCase();
      const name = up.files.length === 1 && up.name.trim() ? up.name.trim() : prettyName(f.name);
      let fn = safeName(name, ext), i = 2; while (used.has(fn)) fn = safeName(name + '-' + i++, ext);
      used.add(fn);
      await gh.put('sounds/' + fn, await fileB64(f), 'Thêm sound: ' + name);
      list.unshift({ file: fn, name, cat: up.cat, tags: up.vn ? ['tiếng việt'] : [] });
    }
    await gh.put('sounds/index.json', b64utf8(JSON.stringify(list, null, 1)), 'Cập nhật danh sách sound', sounds.sha);
    setUp(u => ({ ...u, files: [], name: '' }));
  });
  const addGifs = () => run(isMusic ? 'Đang thêm nhạc…' : isMeme ? 'Đang thêm ảnh…' : 'Đang thêm GIF…', async () => {
    const meta = { ...gifs.meta.data }; const index = gifs.index.data.slice(); const used = new Set(index.map(x => x.file));
    for (const f of up.files) {
      const ext = (f.name.split('.').pop() || 'gif').toLowerCase();
      const name = up.files.length === 1 && up.name.trim() ? up.name.trim() : prettyName(f.name);
      let fn = safeName(name, ext), i = 2; while (used.has(fn)) fn = safeName(name + '-' + i++, ext);
      used.add(fn);
      const dim = isMusic ? null : await new Promise(res => { if (/^video\//.test(f.type)) { const v = document.createElement('video'); v.onloadedmetadata = () => res([v.videoWidth, v.videoHeight]); v.onerror = () => res(null); v.src = URL.createObjectURL(f); } else { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res(null); im.src = URL.createObjectURL(f); } });
      await gh.put(dir + '/' + fn, await fileB64(f), 'Thêm ' + what + ': ' + name);
      const tags = up.tags.split(',').map(x => x.trim()).filter(Boolean);
      const extra = isMusic ? { ...(up.artist.trim() ? { artist: up.artist.trim() } : {}), ...(up.by.trim() ? { by: up.by.trim() } : {}) } : {};
      const green = up.green && !isMeme && !isMusic;
      meta[fn] = { name, tags, ...extra, ...(green ? { greenscreen: true } : {}), ...(dim ? { w: dim[0], h: dim[1] } : {}) };
      index.unshift({ file: fn, name, tags, ...extra, ...(dim ? { w: dim[0], h: dim[1] } : {}), ...(green ? { green: true } : {}) });
    }
    await gh.put(dir + '/meta.json', b64utf8(JSON.stringify(meta, null, 1)), 'Cập nhật thông tin ' + what, gifs.meta.sha);
    await gh.put(dir + '/index.json', b64utf8(JSON.stringify(index, null, 1)), 'Cập nhật danh sách ' + what, gifs.index.sha);
    setUp(u => ({ ...u, files: [], name: '', tags: '', artist: '', by: '' }));
  });
  const removeSound = (x) => { if (!confirm(`Xoá hẳn "${x.name}" khỏi kho? Không hoàn tác được.`)) return; run('Đang xoá…', async () => {
    const sha = await gh.sha('sounds/' + x.file); if (sha) await gh.del('sounds/' + x.file, sha, 'Xoá sound: ' + x.name);
    await gh.put('sounds/index.json', b64utf8(JSON.stringify(sounds.data.filter(y => y.file !== x.file), null, 1)), 'Cập nhật danh sách sound', sounds.sha);
  }); };
  const renameSound = (x) => { const n = prompt('Tên mới cho sound:', x.name); if (!n || n.trim() === x.name) return; run('Đang đổi tên…', async () => {
    await gh.put('sounds/index.json', b64utf8(JSON.stringify(sounds.data.map(y => y.file === x.file ? { ...y, name: n.trim() } : y), null, 1)), 'Đổi tên sound: ' + n.trim(), sounds.sha);
  }); };
  const removeGif = (x) => { if (!confirm(`Xoá hẳn "${x.name}" khỏi kho? Không hoàn tác được.`)) return; run('Đang xoá…', async () => {
    const sha = x.file ? await gh.sha(dir + '/' + x.file) : null; if (sha) await gh.del(dir + '/' + x.file, sha, 'Xoá ' + what + ': ' + x.name);
    const meta = { ...gifs.meta.data }; delete meta[x.file];
    await gh.put(dir + '/meta.json', b64utf8(JSON.stringify(meta, null, 1)), 'Cập nhật thông tin ' + what, gifs.meta.sha);
    await gh.put(dir + '/index.json', b64utf8(JSON.stringify(gifs.index.data.filter(y => (y.file || y.yt) !== (x.file || x.yt)), null, 1)), 'Cập nhật danh sách ' + what, gifs.index.sha);
  }); };
  const renameGif = (x) => { const n = prompt(isMusic ? 'Tên mới cho bài nhạc:' : isMeme ? 'Tên mới cho ảnh meme:' : 'Tên mới cho GIF:', x.name); if (!n || n.trim() === x.name) return; run('Đang đổi tên…', async () => {
    const meta = { ...gifs.meta.data, [x.file]: { ...(gifs.meta.data[x.file] || {}), name: n.trim() } };
    await gh.put(dir + '/meta.json', b64utf8(JSON.stringify(meta, null, 1)), 'Đổi tên ' + what + ': ' + n.trim(), gifs.meta.sha);
    await gh.put(dir + '/index.json', b64utf8(JSON.stringify(gifs.index.data.map(y => (y.file || y.yt) === (x.file || x.yt) ? { ...y, name: n.trim() } : y), null, 1)), 'Cập nhật danh sách ' + what, gifs.index.sha);
  }); };

  const [f, setF] = useState(''); const [lim, setLim] = useState(100);
  const allRows = isSound ? (sounds ? sounds.data : null) : (gifs ? gifs.index.data : null);
  const fw = norm(f).split(/\s+/).filter(Boolean);
  const rows = allRows && allRows.filter(x => fw.every(w => norm(x.name + ' ' + x.file).includes(w)));
  return (
    <div>
      <PageTitle title="Trang quản trị" sub={`Đăng nhập: @${who.login} · repo ${gh.repo}`}
        right={<button type="button" onClick={onLogout} className="btn-soft"><LogOut size={17} />Đăng xuất</button>} />
      <div className="mb-8"><Chips items={[['sound', 'Sound trong kho'], ['gif', 'Kho GIF'], ['meme', 'Kho ảnh meme'], ['music', 'Nhạc hay dùng'], ['report', 'Báo lỗi']]} value={tab} onChange={(v) => { setTab(v); setUp(u => ({ ...u, files: [] })); }} /></div>
      {tab === 'report' ? (Cloud.enabled ? <CloudReports notify={notify} /> : <ReportsPanel gh={gh} notify={notify} />) : (<>

      <section className="rounded-2xl border border-zinc-200 dark:border-white/10 p-5 mb-10 max-w-2xl">
        <h2 className="font-bold mb-4">{isSound ? 'Thêm sound' : isMusic ? 'Thêm nhạc hay dùng' : isMeme ? 'Thêm ảnh meme' : 'Thêm GIF'}</h2>
        <input ref={pickRef} type="file" multiple className="hidden" accept={isSound || isMusic ? 'audio/*,.mp3,.wav,.ogg,.m4a' : isMeme ? 'image/jpeg,image/png,image/webp,image/gif' : 'image/gif,image/webp,image/png,video/mp4,video/webm'}
          onChange={(e) => { setUp(u => ({ ...u, files: [...e.target.files] })); e.target.value = ''; }} />
        <button type="button" onClick={() => pickRef.current && pickRef.current.click()} className="btn-soft mb-4"><Upload size={17} />{up.files.length ? `Đã chọn ${up.files.length} file` : 'Chọn file'}</button>
        {up.files.length === 1 && <input value={up.name} onChange={(e) => setUp({ ...up, name: e.target.value })} placeholder={'Tên hiển thị (mặc định: ' + prettyName(up.files[0].name) + ')'} className="input mb-3" />}
        {isSound ? (
          <div className="flex flex-wrap items-center gap-4 mb-4">
            <select value={up.cat} onChange={(e) => setUp({ ...up, cat: e.target.value })} className="input w-auto" aria-label="Thể loại">{SOUND_CATS.map(c => <option key={c}>{c}</option>)}</select>
            <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={up.vn} onChange={(e) => setUp({ ...up, vn: e.target.checked })} className="w-4 h-4 accent-brand" />Hiện ở mục Việt Nam</label>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4 mb-4">
            {isMusic && <input value={up.artist} onChange={(e) => setUp({ ...up, artist: e.target.value })} placeholder="Tác giả / ca sĩ" className="input flex-1 min-w-[180px]" />}
            {isMusic && <input value={up.by} onChange={(e) => setUp({ ...up, by: e.target.value })} placeholder="Hay dùng bởi (vd: Theanh28, Schannel)" className="input flex-1 min-w-[200px]" />}
            <input value={up.tags} onChange={(e) => setUp({ ...up, tags: e.target.value })} placeholder={isMusic ? 'Tâm trạng, cách nhau bằng dấu phẩy (vd: tin tức, drama, hài)' : 'Tag, cách nhau bằng dấu phẩy'} className="input flex-1 min-w-[200px]" />
            {!isMeme && !isMusic && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={up.green} onChange={(e) => setUp({ ...up, green: e.target.checked })} className="w-4 h-4 accent-brand" />Phông xanh</label>}
          </div>
        )}
        <button type="button" disabled={!up.files.length || !!busy || !rows} onClick={isSound ? addSounds : addGifs} className="btn-primary disabled:opacity-50">{busy || 'Thêm vào kho'}</button>
        {up.files.some(f => f.size > 10 * 1024 * 1024) && <p className="text-sm text-brand mt-3">Có file lớn hơn 10 MB, nên nén nhỏ lại để web tải nhanh.</p>}
      </section>

      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold">{isSound ? 'Sound trong kho' : isMusic ? 'Nhạc trong kho' : isMeme ? 'Ảnh meme trong kho' : 'GIF trong kho'} {allRows && <span className="text-zinc-400 font-semibold">{allRows.length}</span>}</h2>
        <IconBtn label="Tải lại danh sách" onClick={() => load()}><RefreshCw size={17} /></IconBtn>
      </div>
      <input value={f} onChange={(e) => { setF(e.target.value); setLim(100); }} placeholder="Lọc theo tên…" className="input mb-2 max-w-md" aria-label="Lọc danh sách" />
      {!rows ? <Loading /> : !rows.length ? <p className="text-sm text-zinc-500">Chưa có gì.</p> : (
        <div className="divide-y divide-zinc-200/70 dark:divide-white/10">
          {rows.slice(0, lim).map(x => (
            <div key={x.file || x.yt} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold truncate">{x.name}</div>
                <div className="text-[12.5px] text-zinc-400 truncate">{x.file || (x.yt ? 'YouTube: ' + x.yt : '')}{x.group ? ' · ' + x.group : ''}{x.cat ? ' · ' + x.cat : ''}{x.artist ? ' · ' + x.artist : ''}{x.by ? ' · hay dùng bởi ' + x.by : ''}</div>
              </div>
              <IconBtn label="Đổi tên" onClick={() => isSound ? renameSound(x) : renameGif(x)}><Pencil size={16} /></IconBtn>
              <IconBtn label="Xoá" onClick={() => isSound ? removeSound(x) : removeGif(x)}><Trash2 size={16} /></IconBtn>
            </div>
          ))}
        </div>
      )}
      {rows && rows.length > lim && <div className="flex justify-center pt-6"><button type="button" onClick={() => setLim(l => l + 200)} className="btn-soft">Xem thêm ({rows.length - lim})</button></div>}
      <p className="text-xs text-zinc-400 mt-8 leading-relaxed">Mỗi thay đổi là một commit trên GitHub, xem lại hoặc khôi phục được ở tab Commits của repo.</p>
      </>)}
    </div>
  );
}

/* ---------- Cài đặt ---------- */
/* ============ Cài web lên máy (PWA) ============
   Chrome/Edge: bắt sự kiện beforeinstallprompt rồi hiện hộp cài của trình duyệt (tạo lối tắt ngoài màn hình,
   menu Start/Launchpad, mở ra là cửa sổ SGFinder riêng). Safari/Firefox không có sự kiện này: hiện hướng dẫn từng bước. */
let installEvt = null;
const isStandalone = () => { try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (e) { return false; } };
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; window.dispatchEvent(new Event('sg-install')); });
  window.addEventListener('appinstalled', () => { installEvt = null; window.dispatchEvent(new Event('sg-install')); });
}
function useInstall() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((x) => x + 1); window.addEventListener('sg-install', f); return () => window.removeEventListener('sg-install', f); }, []);
  return { can: !!installEvt, installed: isStandalone() };
}
async function promptInstall() {
  const e = installEvt; if (!e) return null;
  e.prompt();
  let r = null; try { r = await e.userChoice; } catch (er) {}
  installEvt = null; window.dispatchEvent(new Event('sg-install'));
  return r && r.outcome;
}
function browserKind() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Edg\//.test(ua)) return 'edge';
  if (/OPR\/|Opera/.test(ua)) return 'chrome';
  if (/Chrome\//.test(ua)) return /Android/.test(ua) ? 'android' : 'chrome';
  if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return 'mac-safari';
  return 'other';
}
const INSTALL_STEPS = {
  chrome: ['Bấm biểu tượng cài đặt (màn hình có mũi tên) ở cuối thanh địa chỉ.', 'Hoặc bấm ⋮ góc trên bên phải → Truyền, lưu và chia sẻ → Cài đặt trang dưới dạng ứng dụng.', 'Bấm Cài đặt. SGFinder nằm trong menu Start (Windows) hoặc Launchpad (Mac), bấm vào là mở ra ngay.'],
  edge: ['Bấm biểu tượng ứng dụng (ba ô vuông có dấu +) ở cuối thanh địa chỉ.', 'Hoặc bấm … góc trên bên phải → Ứng dụng → Cài đặt trang web này dưới dạng ứng dụng.', 'Bấm Cài đặt, tick thêm Tạo lối tắt trên màn hình nền nếu được hỏi. SGFinder nằm trong menu Start (Windows) hoặc Launchpad (Mac), bấm vào là mở ra ngay.'],
  'mac-safari': ['Trên thanh menu, chọn Tệp (File) → Thêm vào Dock.', 'Bấm Thêm. SGFinder nằm trên Dock và trong Launchpad, bấm vào là mở ra ngay.'],
  ios: ['Bấm nút Chia sẻ (ô vuông có mũi tên lên).', 'Chọn Thêm vào MH chính, rồi bấm Thêm.'],
  android: ['Bấm ⋮ góc trên bên phải.', 'Chọn Cài đặt ứng dụng (hoặc Thêm vào màn hình chính).'],
  firefox: ['Firefox trên máy tính chưa cài được web như ứng dụng.', 'Cách nhanh: kéo biểu tượng ổ khoá bên trái thanh địa chỉ thả ra ngoài màn hình để tạo lối tắt.', 'Hoặc mở sgfinder.net bằng Chrome hay Edge rồi bấm lại nút này để cài đầy đủ.'],
  other: ['Mở sgfinder.net bằng Chrome hoặc Edge.', 'Bấm lại nút Cài SGFinder để cài, hoặc tìm mục Cài đặt ứng dụng trong menu trình duyệt.'],
};
function InstallModal({ onClose }) {
  const kind = browserKind(), steps = INSTALL_STEPS[kind] || INSTALL_STEPS.other;
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Cài SGFinder lên máy"
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xl font-bold">Cài SGFinder lên máy</h2>
          <IconBtn label="Đóng" onClick={onClose}><X size={20} /></IconBtn>
        </div>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-5 leading-relaxed">Cài xong, SGFinder mở trong cửa sổ riêng như một ứng dụng, không cần gõ địa chỉ. Miễn phí, không tốn dung lượng.</p>
        <ol className="space-y-3 mb-6">
          {steps.map((t, i) => (
            <li key={i} className="flex gap-3 text-[15px] leading-relaxed">
              <span className="shrink-0 w-7 h-7 rounded-full bg-brand text-white text-sm font-bold inline-flex items-center justify-center">{i + 1}</span>
              <span className="pt-0.5">{t}</span>
            </li>
          ))}
        </ol>
        {(kind === 'chrome' || kind === 'edge') && <DesktopNote />}
        <button type="button" onClick={onClose} className="btn-primary w-full justify-center">Đã hiểu</button>
      </div>
    </div>
  );
}
function DesktopNote() {
  return (
    <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 bg-amber-50 dark:bg-amber-400/10 border border-amber-200/70 dark:border-amber-300/20 rounded-2xl px-4 py-3 mb-5">
      <b>Lưu ý:</b> Chrome có thể không tự tạo biểu tượng ngoài Desktop. Muốn có, gõ <b>chrome://apps</b> vào thanh địa chỉ (Edge: <b>edge://apps</b>), chuột phải vào SGFinder → <b>Tạo lối tắt</b> → tick <b>Màn hình nền</b>.
    </p>
  );
}
function InstallButton({ notify }) {
  const { can, installed } = useInstall();
  const [open, setOpen] = useState(false), [note, setNote] = useState(false);
  if (installed && !note) return null;
  const click = async () => {
    if (can) { const r = await promptInstall(); if (r === 'accepted') { notify("Đã cài SGFinder lên máy"); if (/Chrome\//.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) setNote(true); } return; }
    setOpen(true);
  };
  return (
    <>
      <button type="button" onClick={click} title="Cài SGFinder lên máy, mở nhanh bằng lối tắt"
        className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 mr-1 rounded-full text-[13px] font-semibold text-brand bg-brand/10 hover:bg-brand/15 transition-colors">
        <Monitor size={16} />Cài lên máy
      </button>
      <span className="hidden sm:inline-flex md:hidden"><IconBtn label="Cài SGFinder lên máy" onClick={click}><Monitor size={19} /></IconBtn></span>
      {open && createPortal(<InstallModal onClose={() => setOpen(false)} />, document.body)}
      {note && createPortal(
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && setNote(false)}>
          <div role="dialog" aria-modal="true" aria-label="Đã cài SGFinder" className="w-full sm:max-w-md bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
            <h2 className="text-xl font-bold mb-2">Đã cài SGFinder 🎉</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4 leading-relaxed">Trên Windows: bấm phím Windows rồi gõ SGFinder. Trên Mac: mở Launchpad.</p>
            <DesktopNote />
            <button type="button" onClick={() => setNote(false)} className="btn-primary w-full justify-center">Đã hiểu</button>
          </div>
        </div>, document.body)}
    </>
  );
}

/* Bảng mời góp ý: thiếu nhạc, sound, GIF… thì gửi ở tab Cộng đồng. Ẩn được, nhớ trong trình duyệt. */
const REQ_VIEWS = ['vn', 'world', 'gif', 'meme', 'font', 'bgm', 'ref', 'saved'];
function RequestBanner({ view }) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('sg-req-hide') === '1'; } catch (e) { return false; } });
  if (hidden || !REQ_VIEWS.includes(view)) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem('sg-req-hide', '1'); } catch (e) {} };
  return (
    <div className="mb-7 flex items-start sm:items-center gap-3 rounded-2xl border border-brand/25 bg-brand/[.06] dark:bg-brand/10 px-4 py-3">
      <span className="shrink-0 mt-0.5 sm:mt-0 w-9 h-9 rounded-full bg-brand/15 text-brand inline-flex items-center justify-center"><Users size={18} /></span>
      <div className="flex-1 min-w-0 sm:flex sm:items-center sm:gap-3">
        <p className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-200 flex-1">Cần thêm nhạc, sound, GIF hay gì khác? Góp ý ở tab <b>Cộng đồng</b> để admin thêm vào nhé!</p>
        <a href="#/community" onClick={() => window.scrollTo(0, 0)} className="inline-flex mt-2 sm:mt-0 shrink-0 items-center h-8 px-3.5 rounded-full bg-brand text-white text-[13px] font-semibold hover:opacity-90">Góp ý ngay</a>
      </div>
      <button type="button" onClick={hide} aria-label="Ẩn" title="Ẩn" className="shrink-0 -mr-1 w-8 h-8 inline-flex items-center justify-center rounded-full text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10"><X size={16} /></button>
    </div>
  );
}

function SettingsModal({ onClose, onSave }) {
  const cur = store.get('sg-keys', {}), site = window.SG_CONFIG || {};
  const [v, setV] = useState({ giphyKey: cur.giphyKey || '', klipyKey: cur.klipyKey || '', freesoundKey: cur.freesoundKey || '', proxy: cur.proxy || '' });
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const field = (id, label, hint, ph) => (
    <div className="mb-5">
      <label htmlFor={id} className="block text-sm font-semibold mb-1.5">{label}</label>
      <input id={id} value={v[id]} onChange={(e) => setV({ ...v, [id]: e.target.value })} placeholder={site[id] ? 'Đang dùng key chung của trang' : ph}
        autoComplete="off" spellCheck="false" className="input" />
      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">{hint}</p>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form role="dialog" aria-modal="true" aria-label="Cài đặt" onSubmit={(e) => { e.preventDefault(); onSave(v); }}
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xl font-bold">Cài đặt</h2>
          <IconBtn label="Đóng" onClick={onClose}><X size={20} /></IconBtn>
        </div>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-6 leading-relaxed">Key chỉ lưu trong trình duyệt này, không gửi đi đâu ngoài GIPHY và Freesound.</p>
        {field('giphyKey', 'Key GIPHY', 'Dùng cho trang GIF. Tạo ở developers.giphy.com (chọn API).', 'Dán key vào đây')}
        {field('klipyKey', 'Key KLIPY', 'Dùng cho trang GIF, hạn mức cao hơn GIPHY. Tạo ở partner.klipy.com.', 'Dán key vào đây')}
        {field('freesoundKey', 'Key Freesound', 'Dùng cho trang Hiệu ứng. Tạo ở freesound.org/apiv2/apply.', 'Dán key vào đây')}
        {field('proxy', 'Địa chỉ proxy (không bắt buộc)', 'Nếu đã dựng Cloudflare Worker trong thư mục worker/ thì dán link vào đây: tải mp3 MyInstants thẳng về máy, và mọi người dùng chung key Freesound. GIPHY luôn dùng key riêng ở trên.', 'https://sgfinder.ten-anh.workers.dev')}
        <a href="#/admin" onClick={onClose} className="flex items-center gap-2 text-sm font-semibold text-zinc-600 dark:text-zinc-300 hover:text-brand mb-5"><Shield size={16} />Trang quản trị (cho admin)</a>
        <div className="flex gap-2 mt-2">
          <button type="button" onClick={onClose} className="btn-soft flex-1 justify-center">Huỷ</button>
          <button type="submit" className="btn-primary flex-[2] justify-center">Lưu cài đặt</button>
        </div>
      </form>
    </div>
  );
}

/* ============ Tài khoản (Supabase) ============
   Chỉ bật khi config.js có supabaseUrl + supabaseKey. Thư viện Supabase chỉ tải khi bật. */
const SUPA_SRC = 'https://esm.sh/@supabase/supabase-js@2.120.0';
const newUuid = () => { try { return crypto.randomUUID(); } catch (e) { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }); } };
const Cloud = {
  sb: null, user: null, ready: false, subs: new Set(), _init: null, _played: new Map(),
  get enabled() { const c = cfg(); return !!(c.supabaseUrl && c.supabaseKey); },
  emit() { this.subs.forEach(f => f()); },
  init() {
    if (!this.enabled) return Promise.resolve(null);
    if (this._init) return this._init;
    const c = cfg();
    this._init = import(/* @vite-ignore */ SUPA_SRC).then(({ createClient }) => {
      this.sb = createClient(c.supabaseUrl, c.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
      this.sb.auth.onAuthStateChange((_e, session) => { this.user = session ? session.user : null; this.ready = true; this.emit(); });
      return this.sb.auth.getSession().then(({ data }) => { this.user = data.session ? data.session.user : null; this.ready = true; this.emit(); return this.sb; });
    }).catch(() => { this.ready = true; this.emit(); return null; });
    return this._init;
  },
  async signIn() { const sb = await this.init(); if (!sb) throw new Error('off'); const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }); if (error) throw error; },
  async signOut() { if (this.sb) await this.sb.auth.signOut(); this.user = null; this.emit(); },
  async deleteAccount() {
    const sb = this.sb, uid = this.user && this.user.id; if (!sb || !uid) return;
    const { data: files } = await sb.storage.from('my-sounds').list(uid, { limit: 1000 });
    if (files && files.length) await sb.storage.from('my-sounds').remove(files.map(f => uid + '/' + f.name));
    const { error } = await sb.rpc('delete_me'); if (error) throw error;
    await sb.auth.signOut(); this.user = null; this.emit();
  },
  // sound đã lưu
  async pullFavs() { const { data, error } = await this.sb.from('favorites').select('kind,item_id,data'); if (error) throw error; return data || []; },
  async pushFavs(rows) { if (rows.length) { const { error } = await this.sb.from('favorites').upsert(rows, { onConflict: 'user_id,kind,item_id' }); if (error) throw error; } },
  setFav(kind, id, on, data) {
    if (!this.user || !this.sb) return;
    const q = on ? this.sb.from('favorites').upsert({ kind, item_id: id, data: data || null }, { onConflict: 'user_id,kind,item_id' })
      : this.sb.from('favorites').delete().eq('kind', kind).eq('item_id', id);
    q.then(() => {}, () => {});
  },
  // cài đặt
  async pullSettings() { const { data } = await this.sb.from('settings').select('data').maybeSingle(); return (data && data.data) || null; },
  pushSettings(d) { if (this.user && this.sb) this.sb.from('settings').upsert({ data: d, updated_at: new Date().toISOString() }).then(() => {}, () => {}); },
  // lịch sử + lượt bấm
  async pullHistory() { const { data } = await this.sb.from('history').select('item_id,n,last_at').order('last_at', { ascending: false }).limit(400); return data || []; },
  played(id) {
    if (!this.sb) return;
    if (this.user) this.sb.rpc('bump_history', { sid: id }).then(() => {}, () => {});
    const last = this._played.get(id) || 0; if (Date.now() - last < 60e3) return; this._played.set(id, Date.now());
    this.sb.rpc('count_play', { sid: id }).then(() => {}, () => {});
  },
  async top(days = 7) { const sb = await this.init(); if (!sb) return []; const { data } = await sb.rpc('top_sounds', { days, lim: 96 }); return data || []; },
  async alsoLiked(ids) { const sb = await this.init(); if (!sb || !ids.length) return []; const { data } = await sb.rpc('also_liked', { ids: ids.slice(0, 30), lim: 40 }); return data || []; },
  // báo sound lỗi
  async report(it, reasons, note, isPublic = false, author = null) {
    const sb = await this.init(); if (!sb) throw new Error('off');
    const token = newUuid();
    const { error } = await sb.from('reports').insert({ sound_id: it.id, sound_name: it.name, reasons, note: note || null, token, is_public: !!isPublic, author_name: isPublic && author ? author : null }); if (error) throw error;
    store.set('sg-fb-tokens', [token, ...store.get('sg-fb-tokens', [])].slice(0, 200));
  },
  async myReports() { const sb = await this.init(); if (!sb) return []; const t = store.get('sg-fb-tokens', []); if (!t.length && !this.user) return []; const { data, error } = await sb.rpc('my_reports', { tokens: t }); if (error) throw error; return data || []; },
  async community() { const sb = await this.init(); if (!sb) throw new Error('off'); const { data, error } = await sb.rpc('community_reports', { lim: 200 }); if (error) throw error; return data || []; },
  async vote(rid, on) { const sb = await this.init(); if (!sb) throw new Error('off'); let v = store.get('sg-voter', null); if (!v) { v = newUuid(); store.set('sg-voter', v); } const { data, error } = await sb.rpc('vote_report', { rid, voter: v, on_: on }); if (error) throw error; return data; },
  async replyReport(id, reply) { const { error } = await this.sb.from('reports').update({ reply: reply || null, replied_at: reply ? new Date().toISOString() : null, done: true }).eq('id', id); if (error) throw error; },
  async hideReport(id, hidden) { const { error } = await this.sb.from('reports').update({ hidden }).eq('id', id); if (error) throw error; },
  async isOwner() { if (!this.sb || !this.user) return false; const { data } = await this.sb.rpc('is_owner'); return !!data; },
  async isAdmin() { if (!this.sb || !this.user) return false; const { data } = await this.sb.rpc('is_admin'); return !!data; },
  async listReports(done = false) { const { data, error } = await this.sb.from('reports').select('*').eq('done', done).order('created_at', { ascending: false }).limit(200); if (error) throw error; return data || []; },
  async doneReport(id) { const { error } = await this.sb.from('reports').update({ done: true }).eq('id', id); if (error) throw error; },
  // mp3 của tôi
  async listMine() {
    const { data, error } = await this.sb.from('my_sounds').select('id,name,path,created_at').order('created_at', { ascending: false }); if (error) throw error;
    if (!data || !data.length) return [];
    const { data: urls } = await this.sb.storage.from('my-sounds').createSignedUrls(data.map(r => r.path), 6 * 3600);
    const m = new Map((urls || []).map(u => [u.path, u.signedUrl]));
    return data.map(r => ({ ...r, url: m.get(r.path) }));
  },
  async uploadMine(file, name) {
    const uid = this.user.id, ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
    const path = uid + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.' + ext;
    const up = await this.sb.storage.from('my-sounds').upload(path, file, { contentType: file.type || 'audio/mpeg', upsert: false }); if (up.error) throw up.error;
    const { data, error } = await this.sb.from('my_sounds').insert({ name, path }).select('id,name,path,created_at').single(); if (error) throw error;
    const { data: su } = await this.sb.storage.from('my-sounds').createSignedUrl(path, 6 * 3600);
    return { ...data, url: su && su.signedUrl };
  },
  async removeMine(row) { await this.sb.storage.from('my-sounds').remove([row.path]); await this.sb.from('my_sounds').delete().eq('id', row.id); },
};
function useCloud() { const [, f] = useState(0); useEffect(() => { const g = () => f(x => x + 1); Cloud.subs.add(g); Cloud.init(); return () => Cloud.subs.delete(g); }, []); return Cloud; }

function LoginModal({ onClose, notify }) {
  const [ok, setOk] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const go = async () => { setBusy(true); try { await Cloud.signIn(); } catch (e) { setBusy(false); notify('Không mở được đăng nhập Google, thử lại sau nhé'); } };
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Đăng nhập" className="w-full sm:max-w-md bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between mb-2"><h2 className="text-xl font-bold">Đăng nhập</h2><IconBtn label="Đóng" onClick={onClose}><X size={20} /></IconBtn></div>
        <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed mb-4">Đăng nhập để giữ sound đã lưu, mp3 của bạn, lịch sử bấm và cài đặt, dùng được trên mọi máy. Sound bạn hay dùng giúp web gợi ý chuẩn hơn.</p>
        <label className="flex items-start gap-3 text-sm leading-relaxed mb-6 cursor-pointer">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 w-4 h-4 shrink-0 accent-brand" />
          <span>Tôi đồng ý cho SGFinder lưu email, sound đã lưu, mp3 tải lên và lịch sử bấm của tôi. Tôi có thể xoá tài khoản và toàn bộ dữ liệu bất cứ lúc nào.</span>
        </label>
        <button type="button" disabled={!ok || busy} onClick={go} className="btn-primary w-full justify-center disabled:opacity-50">{busy ? 'Đang mở Google…' : 'Đăng nhập bằng Google'}</button>
      </div>
    </div>
  );
}

function AccountMenu({ user, onClose, notify }) {
  const ref = useRef(null);
  useEffect(() => { const f = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); }; document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f); }, [onClose]);
  const del = async () => {
    if (!confirm('Xoá tài khoản và toàn bộ dữ liệu (sound đã lưu trên mây, mp3 tải lên, lịch sử)? Không hoàn tác được.')) return;
    try { await Cloud.deleteAccount(); notify('Đã xoá tài khoản và dữ liệu'); onClose(); } catch (e) { notify('Xoá không thành công, thử lại sau nhé'); }
  };
  const name = (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || user.email;
  return (
    <div ref={ref} className="absolute right-0 top-12 z-40 w-72 rounded-2xl p-2 bg-[color:var(--surface)] border border-zinc-200 dark:border-white/10 shadow-xl">
      <div className="px-3 py-2.5">
        <div className="font-semibold truncate">{name}</div>
        <div className="text-xs text-zinc-500 truncate">{user.email}</div>
        <div className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">Đang đồng bộ sound đã lưu và lịch sử</div>
      </div>
      <button type="button" onClick={() => { Cloud.signOut(); onClose(); notify('Đã đăng xuất'); }} className="w-full text-left px-3 h-11 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/5 text-sm font-semibold inline-flex items-center gap-2"><LogOut size={16} />Đăng xuất</button>
      <button type="button" onClick={del} className="w-full text-left px-3 h-11 rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 text-sm font-semibold text-brand inline-flex items-center gap-2"><Trash2 size={16} />Xoá tài khoản và dữ liệu</button>
    </div>
  );
}

/* Số người đang mở web (Supabase Realtime Presence, không lưu gì vào database) */
function useOnline() {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!Cloud.enabled) return;
    let ch = null, dead = false;
    let me = store.get('sg-presence-id', ''); if (!me) { me = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('sg-presence-id', me); }
    Cloud.init().then(sb => {
      if (!sb || dead || !sb.channel) return;
      ch = sb.channel('sgfinder-online', { config: { presence: { key: me } } });
      ch.on('presence', { event: 'sync' }, () => setN(Object.keys(ch.presenceState()).length));
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') ch.track({ at: Date.now() }); });
    });
    return () => { dead = true; if (ch && Cloud.sb) Cloud.sb.removeChannel(ch); };
  }, []);
  return n;
}

function OnlineBadge({ n, className = '', short = false }) {
  if (!n) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-zinc-500 dark:text-zinc-400 whitespace-nowrap ${className}`} title="Số người đang mở SGFinder">
      <span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full bg-emerald-500 opacity-60 animate-ping" /><span className="relative w-2 h-2 rounded-full bg-emerald-500" /></span>
      {n.toLocaleString('vi-VN')} {short ? 'online' : 'người đang online'}
    </span>
  );
}

function AccountButton({ notify }) {
  const cloud = useCloud(); const [open, setOpen] = useState(false), [login, setLogin] = useState(false);
  if (!cloud.enabled) return null;
  if (!cloud.ready) return <span className="w-10 h-10 inline-flex items-center justify-center"><span className="spinner !w-4 !h-4 !border-2" /></span>;
  if (!cloud.user) return (<>
    <button type="button" onClick={() => setLogin(true)} className="btn-soft !h-9 !px-3 text-sm ml-1"><User size={16} /><span className="hidden sm:inline">Đăng nhập</span></button>
    {login && createPortal(<LoginModal onClose={() => setLogin(false)} notify={notify} />, document.body)}
  </>);
  const meta = cloud.user.user_metadata || {}, pic = meta.avatar_url || meta.picture;
  return (
    <div className="relative ml-1">
      <button type="button" onClick={() => setOpen(o => !o)} aria-label="Tài khoản" className="w-10 h-10 rounded-full inline-flex items-center justify-center overflow-hidden bg-zinc-200 dark:bg-white/10 font-bold">
        {pic ? <img src={pic} alt="" referrerPolicy="no-referrer" className="w-8 h-8 rounded-full" /> : (cloud.user.email || '?')[0].toUpperCase()}
      </button>
      {open && <AccountMenu user={cloud.user} onClose={() => setOpen(false)} notify={notify} />}
    </div>
  );
}

/* ============ App ============ */
/* ============ Giao diện theo mùa ============
   Lịch các dịp nằm ở data/seasons.json (sửa file đó để thêm, bớt hoặc dời ngày; Tết và Trung thu ghi ngày dương lịch của từng năm).
   Thử trước một mùa: thêm ?season=tet vào link, hoặc đặt season: 'tet' trong config.js. Đặt 'off' để tắt hẳn. */
const SEASONS = {
  xmas: { name: 'Giáng sinh', greet: 'Giáng sinh an lành', brand: '214 40 40', fx: 'snow', hat: true,
    tags: /christmas|giang sinh|noel|santa|xmas|ho ho ho|jingle bell|merry/ },
  newyear: { name: 'Năm mới', greet: 'Chúc mừng năm mới', brand: '202 138 4', fx: 'confetti',
    tags: /new year|nam moi|countdown|firework|phao hoa|auld lang/ },
  tet: { name: 'Tết', greet: 'Chúc mừng năm mới, vạn sự như ý', brand: '220 38 38', fx: 'mai',
    tags: /\btet\b|xuan|chuc mung nam moi|li xi|phao|mung xuan|happy new year/ },
  valentine: { name: 'Valentine', greet: 'Valentine ngọt ngào', brand: '219 39 119', fx: 'hearts',
    tags: /valentine|romance|tinh yeu|love/ },
  national: { name: 'ngày lễ', greet: 'Chúc mừng ngày lễ', brand: '218 37 29', fx: 'stars',
    tags: /viet nam|vietnam|quoc ca|tien quan ca/ },
  halloween: { name: 'Halloween', greet: 'Halloween rùng rợn', brand: '234 88 12', fx: 'leaves',
    tags: /halloween|scary|horror|ghost|jumpscare|spooky|scream/ },
};
const SEASON_DATES = [
  { id: 'xmas', from: '12-01', to: '12-26' },
  { id: 'newyear', from: '12-27', to: '01-02' },
  { id: 'tet', from: '2027-01-27', to: '2027-02-16' },
  { id: 'tet', from: '2028-01-17', to: '2028-02-06' },
  { id: 'valentine', from: '02-10', to: '02-14' },
  { id: 'national', from: '04-28', to: '05-01' },
  { id: 'national', from: '08-31', to: '09-02' },
  { id: 'halloween', from: '10-20', to: '10-31' },
];
function seasonFor(d, list) {
  const p = (n) => String(n).padStart(2, '0');
  const md = p(d.getMonth() + 1) + '-' + p(d.getDate()), ymd = d.getFullYear() + '-' + md;
  for (const s of list || []) {
    if (!s || !SEASONS[s.id] || typeof s.from !== 'string' || typeof s.to !== 'string') continue;
    const x = s.from.length > 5 ? ymd : md;
    if (s.from <= s.to ? (x >= s.from && x <= s.to) : (x >= s.from || x <= s.to)) return s.id;
  }
  return null;
}
function forcedSeason() {
  let f = '';
  try { f = new URLSearchParams(location.search).get('season') || ''; } catch (e) {}
  if (!f) f = String((window.SG_CONFIG || {}).season || '');
  if (f === 'off') return 'off';
  return SEASONS[f] ? f : '';
}
function useSeason() {
  const [id, setId] = useState(() => { const f = forcedSeason(); return f === 'off' ? null : f || seasonFor(new Date(), SEASON_DATES); });
  useEffect(() => {
    if (forcedSeason()) return;
    getJSON('data/seasons.json').then(list => { if (Array.isArray(list)) setId(seasonFor(new Date(), list)); }).catch(() => {});
  }, []);
  useEffect(() => {
    const root = document.documentElement, S = id && SEASONS[id];
    if (S) { root.dataset.season = id; root.style.setProperty('--brand-rgb', S.brand); }
    else { delete root.dataset.season; root.style.removeProperty('--brand-rgb'); }
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', S ? 'rgb(' + S.brand.split(' ').join(',') + ')' : '#ef3b3b');
  }, [id]);
  return id;
}

const FX_COLORS = {
  confetti: ['#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#ec4899', '#eab308'],
  mai: ['#facc15', '#fde047', '#eab308'],
  hearts: ['#f43f5e', '#fb7185', '#ec4899'],
  leaves: ['#ea580c', '#f97316', '#b45309', '#facc15'],
  stars: ['#facc15', '#fde68a', '#fbbf24'],
};
function SeasonFx({ kind }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !kind) return;
    let reduce = false;
    try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    if (reduce) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const root = document.documentElement, dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0, raf = 0, last = 0;
    const size = () => { W = window.innerWidth; H = window.innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    size();
    window.addEventListener('resize', size);
    const cols = FX_COLORS[kind] || ['#ffffff'];
    const big = kind !== 'snow';
    const mk = (y) => ({
      x: Math.random() * W, y: y == null ? Math.random() * H : y,
      r: big ? 4 + Math.random() * 5 : 1.5 + Math.random() * 3,
      vy: 0.35 + Math.random() * (kind === 'confetti' ? 1.3 : 0.8), vx: -0.25 + Math.random() * 0.5,
      a: Math.random() * 6.28, va: -0.03 + Math.random() * 0.06, sw: Math.random() * 6.28,
      c: cols[Math.floor(Math.random() * cols.length)],
    });
    const ps = Array.from({ length: W < 640 ? 18 : 36 }, () => mk());
    const star = (r) => { ctx.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r, an = i * Math.PI / 5 - Math.PI / 2; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.closePath(); ctx.fill(); };
    const draw = (p, dark) => {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      if (kind === 'snow') {
        ctx.fillStyle = dark ? 'rgba(255,255,255,.85)' : 'rgba(125,170,230,.55)';
        ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.283); ctx.fill();
      } else if (kind === 'confetti') {
        ctx.fillStyle = p.c; ctx.fillRect(-p.r * 0.8, -p.r * 0.4, p.r * 1.6, p.r * 0.8);
      } else if (kind === 'mai') {
        ctx.fillStyle = p.c;
        for (let i = 0; i < 5; i++) { ctx.rotate(1.2566); ctx.beginPath(); ctx.ellipse(0, -p.r * 0.55, p.r * 0.38, p.r * 0.55, 0, 0, 6.283); ctx.fill(); }
        ctx.fillStyle = '#c2410c'; ctx.beginPath(); ctx.arc(0, 0, p.r * 0.2, 0, 6.283); ctx.fill();
      } else if (kind === 'hearts') {
        const s = p.r / 8; ctx.scale(s, s); ctx.fillStyle = p.c; ctx.beginPath();
        ctx.moveTo(0, 4); ctx.bezierCurveTo(-9, -3, -5, -10, 0, -5); ctx.bezierCurveTo(5, -10, 9, -3, 0, 4); ctx.fill();
      } else if (kind === 'leaves') {
        ctx.fillStyle = p.c; ctx.beginPath(); ctx.ellipse(0, 0, p.r * 0.45, p.r, 0, 0, 6.283); ctx.fill();
      } else {
        ctx.fillStyle = p.c; star(p.r * 0.8);
      }
      ctx.restore();
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) { last = t; return; }
      const dt = last ? Math.min(3, (t - last) / 16.7) : 1;
      last = t;
      const dark = root.classList.contains('dark');
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = 0.85;
      for (const p of ps) {
        p.sw += 0.02 * dt; p.a += p.va * dt;
        p.x += (p.vx + Math.sin(p.sw) * 0.4) * dt; p.y += p.vy * dt;
        if (p.y > H + 14) Object.assign(p, mk(-14));
        if (p.x < -14) p.x = W + 14; else if (p.x > W + 14) p.x = -14;
        draw(p, dark);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', size); ctx.clearRect(0, 0, W, H); };
  }, [kind]);
  if (!kind) return null;
  return <canvas ref={ref} aria-hidden="true" className="fixed inset-0 w-full h-full pointer-events-none z-[25]" />;
}

function SantaHat() {
  return (
    <svg viewBox="0 0 40 32" aria-hidden="true" className="absolute -top-3 -left-1.5 w-7 h-6 -rotate-[18deg] pointer-events-none">
      <path d="M6 24 C10 10 22 2 33 8 C29 11 27 16 27 24 Z" fill="#dc2626" />
      <rect x="3" y="22" width="27" height="7" rx="3.5" fill="#fff" />
      <circle cx="34" cy="9" r="4" fill="#fff" />
    </svg>
  );
}

function SeasonBand({ id, all, favs, onFav, notify, fxOn, setFxOn }) {
  const S = SEASONS[id];
  const items = useMemo(() => {
    if (!S) return [];
    const seen = new Set();
    return all.filter(i => i._h && S.tags.test(i._h) && !seen.has(i._h) && seen.add(i._h))
      .sort((a, b) => (b.vn ? 1 : 0) - (a.vn ? 1 : 0)).slice(0, 12);
  }, [S, all]);
  if (!S) return null;
  return (
    <section className="season-band mb-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-1">
        <h2 className="text-[17px] font-bold">{S.greet}</h2>
        <button type="button" onClick={() => setFxOn(!fxOn)} className="btn-soft !h-9 !px-3 text-sm ml-auto">{fxOn ? 'Tắt hiệu ứng' : 'Bật hiệu ứng'}</button>
      </div>
      {items.length >= 4 ? (<>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-5">Sound hợp mùa {S.name}</p>
        <SoundGrid items={items} favs={favs} onFav={onFav} notify={notify} />
      </>) : <p className="text-sm text-zinc-500 dark:text-zinc-400">SGFinder đang khoác áo mùa {S.name}.</p>}
    </section>
  );
}

/* ============ Cuối trang, trang thông tin, góp ý chung ============ */
const FEEDBACK_ID = 'gop-y';
const FEEDBACK_REASONS = ['Web bị lỗi', 'Xin thêm sound', 'Gợi ý tính năng', 'Báo bản quyền / xin gỡ', 'Khác'];
function FeedbackModal({ onClose, notify }) {
  const [picked, setPicked] = useState([]), [note, setNote] = useState(''), [busy, setBusy] = useState(false); const who = useAuthor();
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const ok = picked.length > 0 && note.trim().length >= 3;
  const send = async () => {
    setBusy(true);
    try { await Cloud.report({ id: FEEDBACK_ID, name: 'Góp ý chung' }, picked, note.trim().slice(0, 500), who.pub, who.author); who.remember(); notify('Đã gửi! Phản hồi sẽ hiện ở trang Cộng đồng'); onClose(); if (location.hash === '#/community') window.dispatchEvent(new Event('sg-community')); }
    catch (e) { setBusy(false); notify('Gửi chưa được, thử lại sau nhé'); }
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Góp ý / báo lỗi" className="w-full sm:max-w-md bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between mb-1"><h2 className="text-xl font-bold">Góp ý / báo lỗi</h2><IconBtn label="Đóng" onClick={onClose}><X size={20} /></IconBtn></div>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-5 leading-relaxed">Lỗi ở một sound cụ thể thì mở trang sound đó và bấm <b>Báo sound lỗi</b> sẽ nhanh hơn. Góp ý của bạn và phản hồi của admin xem ở trang <a href="#/community" onClick={onClose} className="underline underline-offset-2">Cộng đồng</a>.</p>
        <div className="grid grid-cols-2 gap-2 mb-4">
          {FEEDBACK_REASONS.map(r => { const on = picked.includes(r); return (
            <button key={r} type="button" aria-pressed={on} onClick={() => setPicked(p => on ? p.filter(x => x !== r) : [...p, r])}
              className={`text-left text-sm px-3 py-2.5 rounded-xl border transition ${on ? 'border-brand bg-red-50 dark:bg-red-500/10 font-semibold' : 'border-zinc-200 dark:border-white/10'}`}>{r}</button>); })}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={4} placeholder="Bạn muốn nói gì với SGFinder?" className="input !h-auto py-3 mb-4 resize-none" aria-label="Nội dung góp ý" />
        {who.el}
        <button type="button" disabled={!ok || busy} onClick={send} className="btn-primary w-full justify-center disabled:opacity-50">{busy ? 'Đang gửi…' : 'Gửi góp ý'}</button>
      </div>
    </div>, document.body);
}

/* ============ Trang Cộng đồng: góp ý công khai + phản hồi của admin ============ */
const fmtWhen = (t) => { try { return new Date(t).toLocaleString(LANG === 'en' ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric', year: 'numeric' }); } catch (e) { return ''; } };
function AdminReplyBox({ r, onSaved, notify }) {
  const [t, setT] = useState(r.reply || ''), [busy, setBusy] = useState(false), [open, setOpen] = useState(!r.reply);
  const save = async (done) => {
    setBusy(true);
    try {
      if (t.trim()) await Cloud.replyReport(r.id, t.trim().slice(0, 1000)); else if (done) await Cloud.doneReport(r.id);
      notify(t.trim() ? 'Đã gửi trả lời' : 'Đã đánh dấu xử lý xong'); setOpen(false); onSaved();
    } catch (e) { notify('Chưa lưu được, thử lại nhé'); }
    setBusy(false);
  };
  const hide = () => Cloud.hideReport(r.id, true).then(() => { notify('Đã ẩn khỏi trang Cộng đồng'); onSaved(); }, () => notify('Chưa ẩn được'));
  if (!open) return (
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={() => setOpen(true)} className="btn-soft !h-8 !px-3 text-[13px]"><Pencil size={14} />Sửa trả lời</button>
      <button type="button" onClick={hide} className="btn-soft !h-8 !px-3 text-[13px]"><EyeOff size={14} />Ẩn bài</button>
    </div>
  );
  return (
    <div className="mt-4 rounded-xl border border-dashed border-brand/50 p-3">
      <div className="text-[12.5px] font-bold text-brand mb-2">Admin trả lời</div>
      <textarea value={t} onChange={(e) => setT(e.target.value)} rows={3} maxLength={1000} placeholder="Viết câu trả lời, mọi người sẽ thấy ngay dưới góp ý này…" className="input !h-auto py-2.5 text-sm resize-y mb-2" />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !t.trim()} onClick={() => save(true)} className="btn-primary !h-9 !px-3 text-sm disabled:opacity-50"><MessageCircle size={16} />{busy ? 'Đang gửi…' : 'Gửi trả lời'}</button>
        {!r.done && <button type="button" disabled={busy} onClick={() => { setT(''); Cloud.doneReport(r.id).then(() => { notify('Đã đánh dấu xử lý xong'); onSaved(); }, () => notify('Chưa lưu được')); }} className="btn-soft !h-9 !px-3 text-sm"><Check size={16} />Xong, không trả lời</button>}
        {r.reply && <button type="button" onClick={() => { setT(r.reply); setOpen(false); }} className="btn-soft !h-9 !px-3 text-sm">Huỷ</button>}
        <button type="button" onClick={hide} className="btn-soft !h-9 !px-3 text-sm"><EyeOff size={16} />Ẩn bài</button>
      </div>
    </div>
  );
}
function PostCard({ r, mine, voted, onVote, admin }) {
  const general = r.sound_id === FEEDBACK_ID;
  return (
    <article className="rounded-2xl border border-zinc-200 dark:border-white/10 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 mb-2">
        <span className={`px-2 py-0.5 rounded-full font-semibold ${r.done ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}`}>{r.done ? 'Đã xử lý' : 'Đang chờ'}</span>
        <span className="font-semibold text-zinc-700 dark:text-zinc-200" translate={r.author_name ? 'no' : undefined}>{r.author_name || 'Ẩn danh'}</span>
        {mine && <span className="px-2 py-0.5 rounded-full font-semibold bg-brand/15 text-brand">Của bạn</span>}
        {mine && r.is_public === false && <span className="inline-flex items-center gap-1"><EyeOff size={13} />Chỉ mình bạn thấy</span>}
        <span translate="no">{fmtWhen(r.created_at)}</span>
      </div>
      <h3 className="font-bold leading-snug">
        {general ? (r.reasons || []).join(' · ') || 'Góp ý'
          : <>Báo lỗi sound: <a href={'#/s/' + encodeURIComponent(r.sound_id)} className="underline underline-offset-2" translate="no">{r.sound_name || r.sound_id}</a></>}
      </h3>
      {!general && (r.reasons || []).length > 0 && <div className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1">{r.reasons.join(' · ')}</div>}
      {r.note && <p className="text-[15px] leading-relaxed mt-2 whitespace-pre-line break-words" translate="no">{r.note}</p>}
      {r.reply && (
        <div className="mt-4 rounded-xl bg-zinc-100 dark:bg-white/5 p-3.5">
          <div className="flex items-center gap-2 text-[13px] font-bold mb-1"><img src="favicon.svg" alt="" width="18" height="18" className="w-[18px] h-[18px]" />SGFinder trả lời<span className="font-normal text-zinc-500 dark:text-zinc-400" translate="no">{r.replied_at ? '· ' + fmtWhen(r.replied_at) : ''}</span></div>
          <p className="text-[15px] leading-relaxed whitespace-pre-line break-words" translate="no">{r.reply}</p>
        </div>
      )}
      {admin}
      {onVote && (
        <div className="mt-3">
          <button type="button" onClick={onVote} aria-pressed={voted} className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[13px] font-semibold border transition ${voted ? 'border-brand text-brand bg-brand/10' : 'border-zinc-200 dark:border-white/10 hover:border-zinc-400'}`}>
            <ThumbsUp size={14} />Mình cũng muốn{r.votes > 0 ? ' · ' + r.votes : ''}
          </button>
        </div>
      )}
    </article>
  );
}
function CommunityPage({ onFeedback, notify }) {
  const [tab, setTab] = useState('new');
  const [pub, setPub] = useState(null), [mine, setMine] = useState([]), [err, setErr] = useState('');
  const [voted, setVoted] = useState(() => new Set(store.get('sg-voted', [])));
  const cloud = useCloud(); const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => { if (cloud.user) Cloud.isAdmin().then(setIsAdmin, () => setIsAdmin(false)); else setIsAdmin(false); }, [cloud.user && cloud.user.id]);
  const load = useCallback(() => {
    Cloud.community().then(setPub, () => { setPub([]); setErr('Chưa tải được trang Cộng đồng, thử lại sau nhé'); });
    Cloud.myReports().then(setMine, () => {});
  }, []);
  useEffect(() => { load(); const f = () => load(); window.addEventListener('sg-community', f); return () => window.removeEventListener('sg-community', f); }, [load]);
  const mineIds = useMemo(() => new Set(mine.map(r => r.id)), [mine]);
  const unseen = mine.some(r => r.replied_at && r.replied_at > store.get('sg-fb-seen', ''));
  useEffect(() => { if (tab === 'mine' && mine.length) store.set('sg-fb-seen', new Date().toISOString()); }, [tab, mine]);
  const vote = async (r) => {
    const on = !voted.has(r.id);
    const nv = new Set(voted); on ? nv.add(r.id) : nv.delete(r.id); setVoted(nv); store.set('sg-voted', [...nv].slice(-500));
    setPub(l => l.map(x => x.id === r.id ? { ...x, votes: Math.max(0, (+x.votes || 0) + (on ? 1 : -1)) } : x));
    try { const n = await Cloud.vote(r.id, on); if (n != null) setPub(l => l.map(x => x.id === r.id ? { ...x, votes: n } : x)); } catch (e) { notify('Chưa ghi nhận được, thử lại sau nhé'); }
  };
  if (!Cloud.enabled) return <Empty title="Trang Cộng đồng chưa bật" />;
  const list = tab === 'mine' ? mine
    : tab === 'top' ? (pub || []).slice().sort((a, b) => (+b.votes || 0) - (+a.votes || 0) || (a.created_at < b.created_at ? 1 : -1))
    : tab === 'replied' ? (pub || []).filter(r => r.reply) : (pub || []);
  const tabs = [['new', 'Mới nhất'], ['top', 'Nhiều người muốn'], ['replied', 'Đã phản hồi'], ['mine', unseen ? 'Của bạn •' : 'Của bạn']];
  return (
    <div className="max-w-3xl">
      <PageTitle title="Cộng đồng" sub="Góp ý, xin thêm sound, báo lỗi và phản hồi từ đội SGFinder. Thấy góp ý hay thì bấm “Mình cũng muốn” để admin ưu tiên làm."
        right={<button type="button" onClick={onFeedback} className="btn-primary shrink-0"><MessageCircle size={17} />Gửi góp ý</button>} />
      <div className="mb-6"><Chips items={tabs} value={tab} onChange={setTab} /></div>
      {err && tab !== 'mine' ? <Empty title={err} />
        : !pub ? <Loading />
        : !list.length ? <Empty title={tab === 'mine' ? 'Bạn chưa gửi góp ý nào' : 'Chưa có góp ý nào'} sub={tab === 'mine' ? 'Góp ý bạn gửi từ trình duyệt này (hoặc khi đã đăng nhập) sẽ hiện ở đây.' : 'Hãy là người đầu tiên góp ý nhé.'}
            action={<button type="button" onClick={onFeedback} className="btn-soft">Gửi góp ý</button>} />
        : <div className="space-y-3">{list.map(r => <PostCard key={r.id} r={r} mine={mineIds.has(r.id)} voted={voted.has(r.id)} onVote={tab === 'mine' ? null : () => vote(r)}
          admin={isAdmin && tab !== 'mine' ? <AdminReplyBox key={r.id + ':' + (r.replied_at || '')} r={r} onSaved={load} notify={notify} /> : null} />)}</div>}
    </div>
  );
}

const INFO_VIEWS = ['about', 'credits', 'privacy'];
function InfoSection({ title, children }) {
  return <section className="mb-9"><h2 className="text-[17px] font-bold mb-3">{title}</h2><div className="text-[15px] leading-relaxed text-zinc-700 dark:text-zinc-300 space-y-3">{children}</div></section>;
}
/* ============ Trang hướng dẫn dùng SGFinder qua MCP (Claude, Cursor…) ============ */
const MCP_URL = 'https://skhbzjjozeqthaxnvbxq.supabase.co/functions/v1/mcp';
function CodeBox({ text, notify }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 p-3">
      <pre className="flex-1 min-w-0 overflow-x-auto text-[13px] leading-relaxed m-0 whitespace-pre" translate="no">{text}</pre>
      <IconBtn label="Copy" onClick={() => copyText(text, notify, 'Đã copy')}><Copy size={16} /></IconBtn>
    </div>
  );
}
function McpPage({ notify }) {
  const cursor = JSON.stringify({ mcpServers: { sgfinder: { url: MCP_URL } } }, null, 2);
  return (
    <article className="max-w-3xl">
      <PageTitle title="Dùng SGFinder với AI (MCP)" sub="Kết nối SGFinder vào Claude, Cursor hay các app AI hỗ trợ MCP, rồi chỉ cần nhắn: “tìm cho mình vài sound bất ngờ”, AI sẽ tự tìm trong kho và đưa link tải." />
      <InfoSection title="Link máy chủ MCP">
        <CodeBox text={MCP_URL} notify={notify} />
        <p>Miễn phí, không cần tài khoản hay key. Kiểu kết nối: Streamable HTTP.</p>
      </InfoSection>
      <InfoSection title="Claude (web, desktop, điện thoại)">
        <p>Vào <b>Cài đặt → Connectors</b>, chọn thêm connector tuỳ chỉnh (custom connector), đặt tên <b>SGFinder</b> và dán link ở trên. Một số gói có thể cần quản trị viên bật tính năng này.</p>
      </InfoSection>
      <InfoSection title="Claude Code">
        <CodeBox text={'claude mcp add --transport http sgfinder ' + MCP_URL} notify={notify} />
      </InfoSection>
      <InfoSection title="Cursor">
        <p>Thêm vào file <code>~/.cursor/mcp.json</code> (hoặc Cài đặt → MCP → Add new MCP server):</p>
        <CodeBox text={cursor} notify={notify} />
      </InfoSection>
      <InfoSection title="AI làm được gì">
        <ul className="list-disc pl-5 space-y-1.5">
          <li><b>Tìm sound meme, hiệu ứng</b>: gần 6.000 sound, lọc riêng sound Việt hoặc hiệu ứng CC0 dùng được cho video kiếm tiền.</li>
          <li><b>Sound đang hot</b> ở Việt Nam và thế giới.</li>
          <li><b>Tìm nhạc nền</b>: nhạc các kênh hay dùng (có thể dính bản quyền) và nhạc có giấy phép.</li>
          <li><b>Tìm ảnh meme, GIF</b>: 100 mẫu meme kinh điển, Meme Việt, GIF phông xanh.</li>
          <li><b>Tham khảo theo kênh</b>: nhạc và hiệu ứng kiểu MrBeast…</li>
        </ul>
      </InfoSection>
      <InfoSection title="Thử nhắn AI">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>“Tìm 5 sound kiểu bất ngờ, hài cho video TikTok”</li>
          <li>“Sound nào đang hot ở Việt Nam tuần này?”</li>
          <li>“Gợi ý nhạc nền chill dùng được cho video kiếm tiền”</li>
          <li>“Kênh MrBeast hay dùng hiệu ứng gì?”</li>
        </ul>
      </InfoSection>
    </article>
  );
}

function InfoPage({ kind, onFeedback }) {
  const fb = <button type="button" onClick={onFeedback} className="text-brand font-semibold underline underline-offset-2">Góp ý / báo lỗi</button>;
  if (kind === 'credits') return (
    <div className="max-w-2xl">
      <PageTitle title="Nguồn & ghi công" sub="SGFinder gom sound, hiệu ứng, GIF và nhạc từ các nguồn dưới đây. Bản quyền thuộc về người tạo." />
      <InfoSection title="Sound meme">
        <p><a className="underline" href="https://www.myinstants.com" target="_blank" rel="noopener">MyInstants</a>: danh sách sound meme Việt Nam và thế giới. Mỗi trang sound có link <b>Nguồn: MyInstants</b> về trang gốc. Một phần sound được lưu sẵn trong kho của SGFinder để phát ổn định hơn.</p>
      </InfoSection>
      <InfoSection title="Hiệu ứng và nhạc">
        <p><a className="underline" href="https://freesound.org" target="_blank" rel="noopener">Freesound</a> và <a className="underline" href="https://openverse.org" target="_blank" rel="noopener">Openverse</a>: chỉ lấy âm thanh giấy phép CC0 hoặc CC BY (dùng được cho mục đích thương mại). Sound CC BY có nút copy dòng ghi nguồn, nhớ dán vào mô tả video.</p>
        <p>Nhạc nền: một phần do SGFinder tự tạo bằng code (dùng thoải mái), phần còn lại ghi rõ tác giả và giấy phép ngay trong danh sách.</p>
      </InfoSection>
      <InfoSection title="GIF">
        <p>Tìm GIF qua <b>Powered by GIPHY</b> và <b>Powered by KLIPY</b>; file vẫn nằm trên máy chủ của họ. Kho GIF nhà làm là GIF của SGFinder.</p>
      </InfoSection>
      <InfoSection title="Font chữ">
        <p>Font lấy từ <a className="underline" href="https://fonts.google.com" target="_blank" rel="noopener">Google Fonts</a> (giấy phép SIL Open Font License hoặc Apache), danh sách qua <a className="underline" href="https://fontsource.org" target="_blank" rel="noopener">Fontsource</a>. Dùng miễn phí cho cả video thương mại; chỉ không được bán lại chính file font.</p>
      </InfoSection>
      <InfoSection title="Ảnh meme">
        <p>Ảnh meme thịnh hành tìm qua <b>Powered by KLIPY</b>; meme kinh điển lấy từ danh sách mẫu phổ biến của <a className="underline" href="https://imgflip.com" target="_blank" rel="noopener">Imgflip</a>. Ảnh vẫn nằm trên máy chủ của họ. Meme Việt là ảnh do SGFinder gom lại.</p>
      </InfoSection>
      <InfoSection title="Giao diện">
        <p>Font Be Vietnam Pro (Google Fonts), icon Lucide, giao diện viết bằng React và Tailwind CSS, chạy trên GitHub Pages và Supabase.</p>
      </InfoSection>
      <InfoSection title="Bạn là chủ sở hữu và muốn gỡ?">
        <p>Gửi qua {fb}, chọn <b>Báo bản quyền / xin gỡ</b> và ghi tên sound hoặc link. SGFinder sẽ gỡ sớm.</p>
      </InfoSection>
    </div>
  );
  if (kind === 'privacy') return (
    <div className="max-w-2xl">
      <PageTitle title="Quyền riêng tư" sub="SGFinder lưu những gì, ở đâu, và cách bạn xoá." />
      <InfoSection title="Không đăng nhập">
        <p>Sound đã lưu, mp3 bạn tự thêm, âm lượng và các cài đặt chỉ nằm trong trình duyệt của bạn. Xoá dữ liệu trình duyệt là mất hết.</p>
        <p>Mỗi lần bấm phát, SGFinder đếm thêm một lượt cho sound đó để làm bảng <b>Top tuần</b>. Lượt đếm không gắn với bạn.</p>
      </InfoSection>
      <InfoSection title="Khi đăng nhập Google">
        <p>SGFinder lưu email, tên và ảnh đại diện Google của bạn, sound đã lưu, mp3 bạn tải lên (tối đa 5 MB mỗi file), lịch sử bấm và cài đặt, để dùng được trên mọi máy và gợi ý sound hợp gu.</p>
        <p>Dữ liệu nằm trên máy chủ Supabase đặt ở nước ngoài (Nhật Bản). Mỗi người chỉ đọc được dữ liệu của chính mình; mp3 tải lên để riêng tư, không công khai.</p>
        <p>Mục gợi ý “người cùng gu” chỉ dùng số đếm gộp từ ít nhất 2 người, không cho ai biết bạn đã lưu sound nào.</p>
      </InfoSection>
      <InfoSection title="Báo lỗi và góp ý">
        <p>Báo sound lỗi và góp ý không gắn với tài khoản. Chỉ admin của SGFinder đọc được. Đừng ghi thông tin riêng tư vào đó nếu không cần.</p>
      </InfoSection>
      <InfoSection title="Xoá dữ liệu">
        <p>Bấm ảnh đại diện ở góc trên → <b>Xoá tài khoản và dữ liệu</b>. Toàn bộ dữ liệu trên máy chủ, kể cả mp3 tải lên, bị xoá ngay và không khôi phục được.</p>
        <p>Có câu hỏi thì gửi qua {fb}.</p>
      </InfoSection>
    </div>
  );
  return (
    <div className="max-w-2xl">
      <PageTitle title="Giới thiệu SGFinder" sub="Bảng nút sound meme, hiệu ứng, GIF và nhạc nền cho người làm video." />
      <InfoSection title="SGFinder là gì">
        <p>Chỗ tìm nhanh sound meme tiếng Việt và thế giới, hiệu ứng, GIF và nhạc nền để chèn vào video. Bấm là nghe, bấm <b>Tải mp3</b> là có file. Miễn phí, không cần đăng ký.</p>
        <p>SGFinder do <b>Tiến</b> và <b>Minto</b> làm và vận hành.</p>
      </InfoSection>
      <InfoSection title="Mẹo dùng nhanh">
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Bấm nút tròn để nghe, bấm lần nữa để dừng. Phím <kbd className="kbd">Esc</kbd> dừng tất cả.</li>
          <li>Bấm tim để lưu. 9 sound đã lưu đầu tiên phát được bằng phím <kbd className="kbd">1</kbd> đến <kbd className="kbd">9</kbd>.</li>
          <li>Kéo thả file mp3 vào trang để thêm sound của riêng bạn.</li>
          <li>Đăng nhập Google để giữ sound đã lưu trên mọi máy.</li>
        </ul>
      </InfoSection>
      <InfoSection title="Cách báo sound lỗi">
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>Bấm vào <b>tên sound</b> để mở trang của sound đó.</li>
          <li>Bấm <b>Báo sound lỗi</b> ở dưới các nút Tải, Lưu, Chia sẻ.</li>
          <li>Chọn lý do (không phát được, sai tên, sai thể loại, trùng…), ghi thêm nếu cần, rồi bấm <b>Gửi báo lỗi</b>.</li>
        </ol>
        <p>Không cần đăng nhập. Admin sẽ xem và sửa. Lỗi chung của web hay muốn xin thêm sound thì dùng {fb}.</p>
      </InfoSection>
    </div>
  );
}

function SiteFooter({ onFeedback }) {
  const col = (title, links) => (
    <div>
      <div className="text-xs font-bold tracking-wide text-zinc-400 mb-3">{title}</div>
      <ul className="space-y-2.5 text-[14px] font-semibold">
        {links.map(([label, href, onClick]) => <li key={label}>{onClick
          ? <button type="button" onClick={onClick} className="hover:text-brand text-left">{label}</button>
          : <a href={href} className="hover:text-brand" {...(/^https?:/.test(href) ? { target: '_blank', rel: 'noopener' } : {})}>{label}</a>}</li>)}
      </ul>
    </div>
  );
  return (
    <footer className="mt-20 border-t border-zinc-200/70 dark:border-white/10">
      <div className="max-w-[1080px] mx-auto px-4 pt-10 pb-8 grid gap-8 grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="col-span-2 lg:col-span-1 max-w-sm">
          <a href="#/vn" className="inline-flex items-center gap-2 mb-3" aria-label="SGFinder, về trang chính">
            <img src="favicon.svg" alt="" width="32" height="32" className="w-8 h-8" />
            <span className="text-[19px] font-black tracking-tight"><span className="text-brand">SG</span>Finder</span>
          </a>
          <p className="text-[14px] text-zinc-600 dark:text-zinc-400 leading-relaxed">Nơi tìm Sound Meme, GIF và nhạc nền cho những ai đam mê làm Video. Bấm là nghe, tải về dùng ngay.</p>
          <p className="text-[13px] text-zinc-500 mt-3">Tiến và Minto làm và vận hành. <a href="#/about" className="underline underline-offset-2">Xem thêm</a></p>
        </div>
        {col('KHÁM PHÁ', NAV.filter(n => n.id !== 'community').map(n => [n.label, '#/' + n.id]))}
        {col('CỘNG ĐỒNG', [['Trang cộng đồng', '#/community'], ['Góp ý / báo lỗi', null, onFeedback], ['Cách báo sound lỗi', '#/about']])}
        {col('THÔNG TIN', [['Giới thiệu', '#/about'], ['Dùng với AI (MCP)', '#/mcp'], ['Nguồn & ghi công', '#/credits'], ['Quyền riêng tư', '#/privacy']])}
      </div>
      <div className="max-w-[1080px] mx-auto px-4 pb-10 text-xs text-zinc-400">© {new Date().getFullYear()} SGFinder · Sound, GIF và nhạc thuộc bản quyền của người tạo, xem <a href="#/credits" className="underline">Nguồn & ghi công</a>.</div>
    </footer>
  );
}

/* ============ Câu hôm nay ============
   data/quotes.json: { t: 'tip' | 'quote', text, season? }. Mỗi ngày một câu, ai vào cũng thấy giống nhau.
   Ngày chẵn là mẹo edit, ngày lẻ là câu động lực; trong dịp lễ, cứ 3 ngày có 1 ngày dùng câu của mùa đó. */
function pickDaily(list, season, d = new Date()) {
  const day = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / 864e5);
  const ok = (list || []).filter(x => x && typeof x.text === 'string' && x.text.trim());
  const seas = season ? ok.filter(x => x.season === season) : [];
  const n = Math.abs(day);
  if (seas.length && n % 3 === 0) return seas[Math.floor(n / 3) % seas.length];
  const pool = ok.filter(x => !x.season && (n % 2 === 0 ? x.t === 'tip' : x.t !== 'tip'));
  const any = pool.length ? pool : ok.filter(x => !x.season);
  return any.length ? any[Math.floor(n / 2) % any.length] : null;
}
/* ============ Bảng "Có gì mới" ============
   Đọc data/updates.json (mới nhất ở đầu). Hiện một lần cho người quay lại web khi có bản cập nhật họ chưa xem;
   xem xong lưu id vào sg-seen-update. Khách mới thì đánh dấu đã xem luôn, không hiện. */
/* Có admin trả lời góp ý mà người này chưa xem: báo một lần khi mở web. */
function ReplyWatcher({ notify }) {
  useEffect(() => {
    if (!Cloud.enabled || !store.get('sg-fb-tokens', []).length) return;
    const t = setTimeout(() => {
      Cloud.myReports().then(l => {
        const seen = store.get('sg-fb-seen', '');
        const fresh = l.filter(r => r.replied_at && r.replied_at > seen && r.replied_at > store.get('sg-fb-told', ''));
        if (!fresh.length) return;
        store.set('sg-fb-told', fresh.map(r => r.replied_at).sort().pop());
        notify('SGFinder đã trả lời góp ý của bạn, xem ở trang Cộng đồng → Của bạn');
      }, () => {});
    }, 4000);
    return () => clearTimeout(t);
  }, []);
  return null;
}

function WhatsNew({ onGo }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    let t;
    getJSON('data/updates.json').then(l => {
      const all = (Array.isArray(l) ? l : []).filter(x => x && x.id && Array.isArray(x.items));
      if (!all.length) return;
      const seen = store.get('sg-seen-update', null);
      if (!seen && !RETURNING) { store.set('sg-seen-update', all[0].id); return; }
      const fresh = all.filter(x => !seen || String(x.id) > String(seen)).slice(0, 3);
      if (fresh.length) t = setTimeout(() => setList(fresh), 1200);
    }).catch(() => {});
    return () => clearTimeout(t);
  }, []);
  const close = useCallback(() => { if (list) store.set('sg-seen-update', list[0].id); setList(null); }, [list]);
  useEffect(() => { if (!list) return; const k = (e) => e.key === 'Escape' && close(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [list, close]);
  if (!list) return null;
  const tx = (o, k) => (LANG === 'en' && o[k + '_en']) || o[k];
  const fmtD = (d) => { try { return new Date(d + 'T00:00:00').toLocaleDateString(LANG === 'en' ? 'en-US' : 'vi-VN', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return d; } };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label="Có gì mới" className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto bg-white dark:bg-[#1a1c22] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-xl font-bold inline-flex items-center gap-2.5"><span className="daily-ic w-9 h-9 rounded-full inline-flex items-center justify-center"><Sparkles size={18} /></span>Có gì mới trên SGFinder</h2>
          <IconBtn label="Đóng" onClick={close}><X size={20} /></IconBtn>
        </div>
        {list.map(u => (
          <section key={u.id} className="mb-5 last:mb-6">
            <div className="text-[12.5px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1" translate="no">{fmtD(u.date || u.id)}</div>
            {u.title && <h3 className="font-bold mb-2" translate="no">{tx(u, 'title')}</h3>}
            <ul className="space-y-2.5">
              {u.items.map((it, i) => (
                <li key={i} className="flex gap-2.5 text-[15px] leading-snug">
                  <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-brand shrink-0" />
                  <span translate="no">{tx(it, 'text')}{it.go && <> <button type="button" onClick={() => { close(); onGo(it.go); }} className="text-brand font-semibold underline underline-offset-2">{LANG === 'en' ? 'Take a look' : 'Xem thử'}</button></>}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <button type="button" onClick={close} className="btn-primary w-full justify-center">Đã hiểu</button>
      </div>
    </div>, document.body);
}

function DailyLine({ season }) {
  const [list, setList] = useState(null);
  useEffect(() => { getJSON('data/quotes.json').then(l => setList(Array.isArray(l) ? l : []), () => setList([])); }, []);
  const it = useMemo(() => list && pickDaily(list, season), [list, season]);
  if (!it) return null;
  const tip = it.t === 'tip';
  return (
    <div className="daily mb-8 flex items-start gap-3 rounded-2xl px-4 py-3.5">
      <span className="daily-ic shrink-0 w-9 h-9 rounded-full inline-flex items-center justify-center">{tip ? <Lightbulb size={18} /> : <QuoteIcon size={17} />}</span>
      <div className="min-w-0">
        <div className="text-[12.5px] font-semibold text-zinc-500 dark:text-zinc-400">{tip ? 'Mẹo edit hôm nay' : 'Câu hôm nay'}</div>
        <p className="text-[15px] leading-snug mt-0.5 text-balance" translate="no">{LANG === 'en' && it.en ? it.en : it.text}</p>
      </div>
    </div>
  );
}

function App() {
  const [route, setRoute] = useState(parseRoute);
  const [vnMode, setVnMode] = useState('hot');
  const [layout, setLayout] = useState(() => store.get('sg-layout', 'grid'));
  useEffect(() => { store.set('sg-layout', layout); }, [layout]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const season = useSeason();
  const [feedback, setFeedback] = useState(false);
  const [fxOn, setFxOn] = useState(() => store.get('sg-fx', true) !== false);
  const setFx = (v) => { setFxOn(v); store.set('sg-fx', v); };
  const [favs, setFavs] = useState(() => new Set(store.get('sg-favs2', [])));
  const [favData, setFavData] = useState(() => store.get('sg-favdata', {}));
  const [mine, setMine] = useState([]);
  const [toast, setToast] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [keysVer, setKeysVer] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const sp = useSP();
  const cat_ = useCatalog();
  const fileRef = useRef(null);
  const toastT = useRef(null);

  const engRef = useRef(null); if (!engRef.current) engRef.current = createBgmEngine();
  const eng = engRef.current;
  const [curId, setCurId] = useState(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { const f = () => setPlaying(eng.playing); eng.subs.add(f); return () => eng.subs.delete(f); }, [eng]);

  const notify = useCallback((msg) => { setToast({ msg, k: Date.now() }); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), 2600); }, []);

  useEffect(() => { const f = () => { setRoute(parseRoute()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => { setLimit(PAGE); }, [route.view, q, cat]);
  useEffect(() => { store.set('sg-favs2', [...favs]); store.set('sg-favdata', favData); }, [favs, favData]);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  useEffect(() => {
    IDB.all().then(recs => setMine((recs || []).filter(r => r && r.blob).sort((a, b) => b.added - a.added).map(toMine)));
  }, []);

  /* đồng bộ khi đăng nhập */
  const cloud = useCloud();
  const uid = cloud.user && cloud.user.id;
  const [cloudMine, setCloudMine] = useState([]);
  const syncedRef = useRef(null);
  useEffect(() => {
    if (!uid) { setCloudMine([]); syncedRef.current = null; return; }
    if (syncedRef.current === uid) return; syncedRef.current = uid;
    (async () => {
      try {
        const rows = await Cloud.pullFavs();
        const server = new Set(rows.map(r => r.kind + ':' + r.item_id));
        const local = [...favs];
        const fd = store.get('sg-favdata', {});
        await Cloud.pushFavs(local.filter(k => !server.has(k)).map(k => ({ kind: k[0], item_id: k.slice(2), data: fd[k] || null })));
        setFavs(prev => new Set([...prev, ...server]));
        setFavData(d => { const n = { ...d }; rows.forEach(r => { if (r.data) n[r.kind + ':' + r.item_id] = r.data; }); return n; });
        const hist = await Cloud.pullHistory(), h = History.get();
        hist.forEach(r => { const t = Date.parse(r.last_at) || 0, cur = h[r.item_id]; h[r.item_id] = { n: Math.max(r.n, cur ? cur.n : 0), t: Math.max(t, cur ? cur.t : 0) }; });
        store.set(History.KEY, h);
        const st = await Cloud.pullSettings();
        if (st) { if (st.layout) setLayout(st.layout); if (typeof st.vol === 'number') SP.setVol(st.vol); if (st.theme) { setDark(st.theme === 'dark'); store.set('sg-theme', st.theme); } }
        setCloudMine((await Cloud.listMine()).map(toCloudMine));
        notify('Đã đồng bộ với tài khoản');
      } catch (e) { notify('Đồng bộ chưa được, thử tải lại trang nhé'); }
    })();
  }, [uid]);
  useEffect(() => { if (!uid) return; const t = setTimeout(() => Cloud.pushSettings({ layout, vol: SP.vol, theme: dark ? 'dark' : 'light' }), 1500); return () => clearTimeout(t); }, [uid, layout, dark, sp.vol]);
  function toCloudMine(r) { return { id: 'c-' + r.id, row: r, name: r.name, url: r.url, src: 'mine', cloud: true, color: PALETTE[r.name.length % PALETTE.length], cat: 'Của tôi', _h: norm(r.name) }; }

  function toMine(r) { return { id: r.id, name: r.name, color: r.color || PALETTE[0], blob: r.blob, fileName: r.fileName, url: URL.createObjectURL(r.blob), src: 'mine', cat: 'Của tôi', _h: norm(r.name) }; }

  const toggleFav = (it, kind = it.preview ? 'g' : 's') => {
    const k = kind + ':' + it.id;
    setFavs(prev => {
      const n = new Set(prev);
      if (n.has(k)) { n.delete(k); notify('Đã bỏ lưu'); }
      else { n.add(k); notify('Đã lưu "' + (it.name || it.title) + '"'); }
      return n;
    });
    const k0 = kind + ':' + it.id, willOn = !favs.has(k0);
    Cloud.setFav(kind, it.id, willOn, kind === 'g' ? { id: it.id, title: it.title, preview: it.preview, w: it.w, h: it.h, gif: it.gif, mp4: it.mp4, kind: it.kind, home: it.home, file: it.file, video: it.video, green: it.green } : (it.src === 'fs' || it.src === 'ov') ? { ...it, blob: undefined } : null);
    if (kind === 'g' || it.src === 'fs' || it.src === 'ov') setFavData(d => { const n = { ...d }; if (n[k]) delete n[k]; else n[k] = kind === 'g' ? { id: it.id, title: it.title, preview: it.preview, w: it.w, h: it.h, gif: it.gif, mp4: it.mp4, kind: it.kind, home: it.home, file: it.file, video: it.video, green: it.green } : { ...it, blob: undefined }; return n; });
  };

  const importFiles = async (list) => {
    const files = [...(list || [])].filter(isAudio);
    if (!files.length) { notify('Không thấy file âm thanh nào'); return; }
    if (uid) {
      let n = 0;
      for (const f of files) {
        if (f.size > 5 * 1024 * 1024) { notify('"' + f.name + '" lớn hơn 5 MB, bỏ qua'); continue; }
        try { const r = await Cloud.uploadMine(f, prettyName(f.name)); setCloudMine(p => [toCloudMine(r), ...p]); n++; } catch (e) { notify('Tải lên "' + f.name + '" không được'); }
      }
      if (n) notify('Đã thêm ' + n + ' sound vào tài khoản');
      return;
    }
    const now = Date.now();
    const recs = files.map((f, i) => ({ id: 'm' + now.toString(36) + i, name: prettyName(f.name), color: PALETTE[(mine.length + i) % PALETTE.length], blob: f, fileName: f.name, added: now + i }));
    for (const r of recs) await IDB.put(r);
    setMine(p => [...recs.slice().reverse().map(toMine), ...p]);
    notify('Đã thêm ' + recs.length + ' sound vào "Của tôi"');
  };
  const removeMine = (it) => {
    SP.stop(it.id);
    if (it.cloud) { Cloud.removeMine(it.row).then(() => { setCloudMine(p => p.filter(x => x.id !== it.id)); notify('Đã xoá ' + it.name); }, () => notify('Xoá không được, thử lại nhé')); return; }
    IDB.del(it.id); setMine(p => p.filter(x => x.id !== it.id)); notify('Đã xoá ' + it.name); };

  /* lọc */
  const all = cat_.items;
  const byIdAll = useMemo(() => new Map(all.map(i => [i.id, i])), [all]);
  const [topList, setTopList] = useState([]);
  useEffect(() => { if (vnMode !== 'top') return; setTopList([]); Cloud.top(7).then(setTopList, () => setTopList([])); }, [vnMode]);
  const byId = useMemo(() => { const m = new Map(); all.forEach(i => m.set(i.id, i)); mine.forEach(i => m.set(i.id, i)); cloudMine.forEach(i => m.set(i.id, i)); return m; }, [all, mine, cloudMine]);
  const words = norm(q).split(/\s+/).filter(Boolean);
  const hit = (it) => words.every(w => it._h.includes(w));
  const list = useMemo(() => {
    if (route.view === 'vn') {
      if (vnMode === 'new' && !words.length) return all.filter(i => i.ri != null).sort((a, b) => a.ri - b.ri);
      if (vnMode === 'top' && !words.length) return topList.map(r => byIdAll.get(r.sound_id)).filter(Boolean);
      let l = all.filter(i => i.vn);
      if (words.length) l = l.filter(hit);
      return l.slice().sort((a, b) => (a.tvn || 999) - (b.tvn || 999));
    }
    if (route.view === 'world') {
      let l = words.length ? all.filter(hit) : all.filter(i => !i.vn);
      if (cat !== 'all') l = l.filter(i => i.cat === cat);
      return l.slice().sort((a, b) => (a.tg || 999) - (b.tg || 999));
    }
    return [];
  }, [route.view, all, q, cat, vnMode, topList]);

  /* nhạc nền */
  const bgmIdx = Math.max(0, BGM.findIndex(t => t.id === curId));
  const playTrack = (i) => { const n = BGM.length, tr = BGM[((i % n) + n) % n]; setCurId(tr.id); eng.load(tr); if (!eng.play()) notify('Trình duyệt không hỗ trợ Web Audio'); };
  useEffect(() => { eng.onEnd = () => playTrack(bgmIdx + 1); });
  const toggleTrack = (tr) => { if (tr.id === curId && eng.tr === tr) { eng.playing ? eng.pause() : eng.play(); return; } playTrack(BGM.indexOf(tr)); };
  const downloadBgm = async (tr) => {
    if (busyId) return; setBusyId(tr.id); notify('Đang xuất nhạc thành WAV…');
    try { await saveAudio(slug(tr.name), await renderBgm(tr), notify); } catch (e) { notify('Xuất file không thành công'); } finally { setBusyId(null); }
  };

  const anyPlaying = sp.map.size > 0;
  const online = useOnline();
  const cloudNow = useCloud();
  const [owner, setOwner] = useState(false);  // chỉ chủ web (bảng owners trên Supabase) mới thấy số người online
  useEffect(() => { setOwner(false); if (cloudNow.user) Cloud.isOwner().then(setOwner, () => setOwner(false)); }, [cloudNow.user && cloudNow.user.id]);
  const savedAll = useMemo(() => [...favs].filter(k => k.startsWith('s:')).map(k => byId.get(k.slice(2)) || favData[k]).filter(Boolean), [favs, byId, favData]);
  const hotRef = useRef([]); hotRef.current = savedAll.slice(0, 9);
  useEffect(() => {
    const f = (e) => {
      const t = e.target; if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'Escape') { SP.stopAll(); return; }
      const n = /^[1-9]$/.test(e.key) ? +e.key : 0;
      const it = n && hotRef.current[n - 1];
      if (it) { e.preventDefault(); SP.toggle(it, () => notify('Không phát được "' + it.name + '"')); }
    };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [notify]);
  const view = route.view;
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
  const searchPh = view === 'ref' ? (narrow ? 'Tìm bài, hiệu ứng…' : 'Tìm trong Tham khảo: tên bài, hiệu ứng…') : view === 'font' ? (narrow ? 'Tìm font…' : 'Tìm font theo tên: montserrat, be vietnam…') : view === 'meme' ? (narrow ? 'Tìm ảnh meme…' : 'Tìm ảnh meme: mèo, drake, shocked…') : narrow ? (view === 'gif' ? 'Tìm GIF…' : view === 'sfx' ? 'Tìm hiệu ứng…' : view === 'bgm' ? 'Tìm nhạc…' : 'Tìm sound…') : view === 'gif' ? 'Tìm GIF: cười, wow, mèo…' : view === 'sfx' ? 'Tìm hiệu ứng: whoosh, pop, laugh…' : view === 'bgm' ? 'Tìm nhạc: chill, piano, happy, tên tác giả…' : 'Tìm sound: trời ơi, bruh, vine boom…';

  let content;
  if (view === 'sound') {
    const it = byId.get(route.id) || FS_CACHE.get(route.id) || OV_CACHE.get(route.id) || favData['s:' + route.id];
    const related = it ? all.filter(x => x.id !== it.id && (it.vn ? x.vn : x.cat === it.cat)).slice(0, 12) : [];
    content = <SoundPage item={it} related={related} favs={favs} onFav={toggleFav} notify={notify} />;
  } else if (view === 'vn' || view === 'world') {
    const title = words.length ? `Kết quả cho “${q.trim()}”` : view === 'vn' ? (vnMode === 'new' ? 'Sfx mới' : vnMode === 'top' ? 'Top tuần trên SGFinder' : 'Đang hot ở Việt Nam') : 'Thịnh hành thế giới';
    const sub = words.length ? `${list.length} sound` : view === 'vn' ? 'Meme tiếng Việt. Bấm để nghe, bấm lần nữa để dừng.' : 'Meme và hiệu ứng nổi tiếng khắp nơi.';
    content = (<>
      <PageTitle title={title} sub={sub} right={<div className="flex items-center gap-2">
        <button type="button" className="btn-soft !h-10 !px-4" title="Phát một sound ngẫu nhiên" onClick={() => { if (!list.length) return; const it = list[Math.floor(Math.random() * list.length)]; SP.toggle(it, () => notify('Không phát được "' + it.name + '"')); notify('🎲 ' + it.name); }}><Shuffle size={16} /><span className="hidden sm:inline">Ngẫu nhiên</span></button>
        <LayoutToggle value={layout} onChange={setLayout} /></div>} />
      {view === 'vn' && vnMode === 'hot' && !words.length && <DailyLine season={season} />}
      {view === 'vn' && vnMode === 'hot' && !words.length && season && cat_.ready && <SeasonBand id={season} all={all} favs={favs} onFav={toggleFav} notify={notify} fxOn={fxOn} setFxOn={setFx} />}
      {(view === 'vn' && vnMode === 'hot' || view === 'world' && cat === 'all') && !words.length && cat_.ready && <RecoStrip all={all} favs={favs} notify={notify} onFav={toggleFav} layout={layout} />}
      {view === 'vn' && !words.length && <div className="mb-8"><Chips items={[['hot', 'Đang hot'], ...(Cloud.enabled ? [['top', 'Top tuần trên SGFinder']] : []), ['new', 'Sfx mới']]} value={vnMode} onChange={setVnMode} /></div>}
      {view === 'world' && <div className="mb-8"><Chips items={[['all', 'Tất cả'], ...SOUND_CATS.map(c => [c, c])]} value={cat} onChange={setCat} /></div>}
      {!cat_.ready ? <Loading /> : !list.length ? (vnMode === 'top' && view === 'vn' && !words.length ? <Empty title="Chưa có lượt bấm nào tuần này" sub="Bảng xếp hạng đếm lượt bấm của mọi người trên SGFinder, cập nhật liên tục." /> : <Empty title="Không tìm thấy sound nào" sub={view === 'vn' ? 'Thử tìm ở mục Thịnh hành nhé.' : 'Thử từ khoá khác nhé.'} />) : (<>
        <SoundGrid items={list.slice(0, limit)} favs={favs} onFav={toggleFav} notify={notify} />
        <MoreButton shown={Math.min(limit, list.length)} total={list.length} onMore={() => setLimit(l => l + PAGE)} />
      </>)}
    </>);
  } else if (view === 'sfx') content = <SfxView layout={layout} setLayout={setLayout} q={q} favs={favs} onFav={toggleFav} notify={notify} openSettings={() => setShowSettings(true)} keysVer={keysVer} key={'s' + keysVer} />;
  else if (view === 'ref') content = <RefView q={q} notify={notify} />;
  else if (view === 'font') content = <FontView q={q} notify={notify} />;
  else if (view === 'meme') content = <MemeView q={q} favs={favs} onFav={toggleFav} notify={notify} openSettings={() => setShowSettings(true)} />;
  else if (view === 'gif') content = <GifView q={q} favs={favs} onFav={toggleFav} notify={notify} openSettings={() => setShowSettings(true)} keysVer={keysVer} key={'g' + keysVer} />;
  else if (view === 'admin') content = <AdminView notify={notify} />;
  else if (view === 'mcp') content = <McpPage notify={notify} />;
  else if (view === 'community') content = <CommunityPage onFeedback={() => setFeedback(true)} notify={notify} />;
  else if (INFO_VIEWS.includes(view)) content = <InfoPage kind={view} onFeedback={() => setFeedback(true)} />;
  else if (view === 'bgm') content = <BgmView q={q} notify={notify} />;
  else {
    const savedSounds = savedAll.filter(i => !words.length || hit(i));
    const savedGifs = [...favs].filter(k => k.startsWith('g:')).map(k => favData[k]).filter(Boolean);
    const mineF = [...cloudMine, ...mine].filter(i => !words.length || hit(i));
    content = (<>
      <PageTitle title="Đã lưu" sub={uid ? 'Sound và GIF đã thả tim, cùng sound tự thêm. Đang đồng bộ với tài khoản của bạn.' : 'Sound và GIF đã thả tim, cùng sound tự thêm. Chỉ lưu trên trình duyệt này, đăng nhập để dùng trên mọi máy.'} right={<LayoutToggle value={layout} onChange={setLayout} />} />
      {savedSounds.length > 0 && <p className="hidden sm:flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400 -mt-2 mb-8"><Keyboard size={16} />Phím <kbd className="kbd">1</kbd>–<kbd className="kbd">9</kbd> phát 9 sound đầu tiên ở bất kỳ trang nào, <kbd className="kbd">Esc</kbd> dừng tất cả.</p>}
      {!savedSounds.length && !savedGifs.length && !mine.length && <Empty title="Chưa lưu gì cả" sub="Bấm trái tim dưới mỗi sound hoặc GIF để gom về đây." />}
      {savedSounds.length > 0 && <section className="mb-14"><h2 className="text-lg font-bold mb-6">Sound</h2><SoundGrid items={savedSounds} favs={favs} onFav={toggleFav} notify={notify} hotkeys={!words.length} /></section>}
      {savedGifs.length > 0 && <section className="mb-14"><h2 className="text-lg font-bold mb-6">GIF</h2><GifGrid items={savedGifs} favs={favs} onFav={(g) => toggleFav(g, 'g')} notify={notify} /></section>}
      <section className="mb-8">
        <div className="flex items-center justify-between gap-4 mb-6">
          <h2 className="text-lg font-bold">Của tôi</h2>
          <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a" multiple className="hidden" onChange={(e) => { importFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" onClick={() => fileRef.current && fileRef.current.click()} className="btn-soft"><Upload size={17} />Thêm mp3</button>
        </div>
        {mineF.length ? (
          <SoundGrid items={mineF} notify={notify} onDelete={removeMine} />
        ) : <p className="text-sm text-zinc-500 dark:text-zinc-400">Chọn file mp3 trên máy để thêm vào danh sách, hoặc kéo thả file vào trang này.</p>}
      </section>
    </>);
  }

  const showPlayer = !!curId;
  return (
    <div className="min-h-screen" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) { importFiles(e.dataTransfer.files); go('saved'); } }}
      style={{ paddingBottom: showPlayer ? 120 : 64 }}>
      <SeasonFx kind={season && fxOn ? SEASONS[season].fx : null} />
      <header className="sticky top-0 z-30 bg-[color:var(--bg)]/90 backdrop-blur border-b border-zinc-200/70 dark:border-white/10">
        <div className="max-w-[1080px] mx-auto px-4 h-16 flex items-center gap-3 sm:gap-6">
          <a href="#/vn" className="flex items-center gap-2 shrink-0" aria-label="SGFinder, về trang chính">
            <span className="relative inline-flex -mr-1"><img src="favicon.svg" alt="" width="40" height="40" className="w-10 h-10" />{season && SEASONS[season].hat && <SantaHat />}</span>
            <span className="text-[20px] font-black tracking-tight hidden sm:inline"><span className="text-brand">SG</span>Finder</span>
          </a>
          <div className="relative flex-1 max-w-xl">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <input value={q} onChange={(e) => { setQ(e.target.value); if (view === 'sound' || view === 'saved') go('vn'); }} type="search"
              placeholder={searchPh} aria-label="Tìm kiếm" className="search" />
            {q && <button type="button" aria-label="Xoá tìm kiếm" onClick={() => setQ('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full text-zinc-400 hover:text-zinc-700 inline-flex items-center justify-center"><X size={17} /></button>}
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <OnlineBadge short n={owner ? online : 0} className="hidden sm:inline-flex mr-2 shrink-0" />
            <InstallButton notify={notify} />
            <button type="button" translate="no" onClick={() => I18N.set(LANG === 'en' ? 'vi' : 'en')} aria-label={LANG === 'en' ? 'Chuyển sang tiếng Việt' : 'Switch to English'} title={LANG === 'en' ? 'Tiếng Việt' : 'English'}
              className="h-9 min-w-[40px] px-2 rounded-full text-[12.5px] font-bold border border-zinc-200 dark:border-white/15 text-zinc-600 dark:text-zinc-300 hover:border-zinc-400 hover:text-zinc-900 dark:hover:text-white transition">{LANG === 'en' ? 'VI' : 'EN'}</button>
            <IconBtn label={dark ? 'Giao diện sáng' : 'Giao diện tối'} onClick={() => { const d = !dark; setDark(d); store.set('sg-theme', d ? 'dark' : 'light'); }}>{dark ? <Sun size={19} /> : <Moon size={19} />}</IconBtn>
            <div className="hidden sm:block"><VolumeControl /></div>
            <AccountButton notify={notify} />
            <IconBtn label="Cài đặt" onClick={() => setShowSettings(true)}><Settings size={19} /></IconBtn>
          </div>
        </div>
        <nav className="max-w-[1080px] mx-auto px-2 sm:px-4 flex items-center scrollx" aria-label="Mục">
          {NAV.map(({ id, label, Icon }) => {
            const on = view === id;
            return (
              <a key={id} href={'#/' + id} aria-current={on ? 'page' : undefined}
                className={`shrink-0 relative h-11 px-3 sm:px-2.5 lg:px-3 inline-flex items-center gap-1.5 text-[14px] font-semibold transition-colors ${on ? 'text-zinc-900 dark:text-white' : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'}`}>
                <Icon size={16} className={`hidden sm:block ${on ? "text-brand" : ""}`} />{label}
                {on && <span className="absolute left-3 right-3 bottom-0 h-0.5 rounded-full bg-brand" />}
              </a>
            );
          })}
        </nav>
      </header>

      <LayoutCtx.Provider value={layout}>
      <main className="max-w-[1080px] mx-auto px-4 pt-8 sm:pt-10">
        <OnlineBadge n={owner ? online : 0} className="sm:hidden -mt-3 mb-5" />
        {cat_.error && (view === 'vn' || view === 'world') && <p className="text-sm text-zinc-500 mb-6">Chưa tải được danh sách MyInstants, đang hiện sound có sẵn trong kho.</p>}
        <RequestBanner view={view} />
        {content}
      </main>
      <SiteFooter onFeedback={() => setFeedback(true)} />
      {feedback && <FeedbackModal onClose={() => setFeedback(false)} notify={notify} />}
      <WhatsNew onGo={(h) => { location.hash = h; window.scrollTo(0, 0); }} />
      <ReplyWatcher notify={notify} />
      </LayoutCtx.Provider>


      {anyPlaying && (
        <button type="button" onClick={() => SP.stopAll()} className="stop-all" style={{ bottom: (showPlayer ? 84 : 20) + 'px' }}>
          <Square size={14} fill="currentColor" strokeWidth={0} />Dừng tất cả{sp.map.size > 1 ? ` (${sp.map.size})` : ''}
        </button>
      )}

      {showPlayer && <PlayerBar eng={eng} track={BGM[bgmIdx]} playing={playing}
        onToggle={() => { if (eng.tr !== BGM[bgmIdx]) { eng.load(BGM[bgmIdx]); eng.play(); } else if (eng.playing) eng.pause(); else eng.play(); }}
        onNext={() => playTrack(bgmIdx + 1)} onPrev={() => playTrack(bgmIdx - 1)} onClose={() => { eng.pause(); setCurId(null); }} />}

      {toast && (
        <div key={toast.k} role="status" className="toast" style={{ bottom: (showPlayer ? 84 : 20) + (anyPlaying ? 60 : 0) + 'px' }}>
          <Check size={16} /><span className="truncate">{toast.msg}</span>
        </div>
      )}

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)}
        onSave={(v) => { store.set('sg-keys', pick(v)); setShowSettings(false); setKeysVer(x => x + 1); notify('Đã lưu cài đặt'); }} />}
    </div>
  );
}

I18N.boot().then(() => ReactDOM.createRoot(document.getElementById('root')).render(<App />));
