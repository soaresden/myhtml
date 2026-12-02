// app.js — interface : choix de la vidéo, réglages, conversion, aperçu GBA et export de la ROM.
import {
  chooseSize, buildContainer, buildRom, makeTitleBlob, audioRate, findContainer,
  VBLANK_HZ, MAX_ROM, TITLE_W, TITLE_H,
} from './gbav.js';
import { GbaPlayer, KEY } from './preview.js';

const $ = (id) => document.getElementById(id);
const player = new GbaPlayer($('screen'));
const settings = { width: 120, mode: 'fit', fps: 15, quality: 5, spv: 224, key: 3 };
const QUALITY = ['', 'Minuscule', 'Très légère', 'Légère', 'Économe', 'Équilibrée', 'Soignée', 'Belle', 'Très belle', 'Superbe', 'Maximale'];

let file = null;          // vidéo source
let srcURL = null;
let meta = null;          // { w, h, duration }
let rom = null;           // dernière ROM produite
let romIsFull = false;
let busy = false;
let audioCache = null;    // { file, rate, buffer }
let playerBin = null;

// ───────────────────────── Réglages ─────────────────────────
document.querySelectorAll('.seg').forEach((seg) => {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    const v = b.dataset.val;
    settings[seg.dataset.set] = isNaN(+v) ? v : +v;
  });
});
$('quality').addEventListener('input', (e) => { settings.quality = +e.target.value; showQuality(); });
function showQuality() { $('qlabel').textContent = `${settings.quality} · ${QUALITY[settings.quality]}`; }
showQuality();

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
}));

// ───────────────────────── Choix du fichier ─────────────────────────
const drop = $('drop');
$('file').addEventListener('change', (e) => e.target.files[0] && openFile(e.target.files[0]));
['dragenter', 'dragover'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); if (t === 'drop' || e.target === document.documentElement) drop.classList.remove('over'); }));
document.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) openFile(f); });
$('change').addEventListener('click', () => $('file').click());

async function openFile(f) {
  if (busy) return;
  if (/\.gba$/i.test(f.name)) return openRom(f);
  file = f;
  if (srcURL) URL.revokeObjectURL(srcURL);
  srcURL = URL.createObjectURL(f);
  const v = $('srcvideo');
  v.src = srcURL;
  try { await once(v, 'loadedmetadata', 15000); } catch {
    status('❌ Ce format vidéo n\'est pas lisible par le navigateur (essaie un MP4 ou utilise tools/convert.mjs)', 0);
    return;
  }
  meta = { w: v.videoWidth, h: v.videoHeight, duration: v.duration };
  $('source').hidden = false; drop.hidden = true;
  $('srcname').textContent = '🎞️ ' + f.name;
  $('srcinfo').textContent = `${meta.w}×${meta.h} · ${fmtDur(meta.duration)} · ${(f.size / 1048576).toFixed(1)} Mo`;
  $('title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_.]+/g, ' ').slice(0, 40);
  $('quick').disabled = $('full').disabled = false;
  $('download').disabled = true; rom = null;
  audioCache = null;
  status('✅ Vidéo prête — lance ⚡ Aperçu 10 s pour voir le rendu GBA', 0);
  overlay('⚡ Lance un aperçu de 10 s pour voir le rendu sur GBA');
}

async function openRom(f) {
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (findContainer(bytes) < 0) { status('❌ Cette ROM ne contient pas de vidéo GBA Vidéo', 0); return; }
  rom = bytes; romIsFull = true;
  overlay(null);
  player.load(rom);
  $('download').disabled = true;
  showGauge(rom.length, null, null);
  status(`📼 ${f.name} chargée — utilise les boutons de la console`, 100);
}

// ───────────────────────── Conversion ─────────────────────────
$('quick').addEventListener('click', () => convert(true));
$('full').addEventListener('click', () => convert(false));
$('download').addEventListener('click', () => {
  if (!rom) return;
  const name = ($('title').value.trim() || 'video').replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) + '.gba';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rom], { type: 'application/octet-stream' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

async function convert(quick) {
  if (busy || !file) return;
  busy = true; setButtons();
  player.stop();
  const s = { ...settings, normalize: $('normalize').checked, title: $('title').value.trim() };
  const v = $('srcvideo');
  const size = chooseSize(meta.w, meta.h, s.width, s.mode);
  const vpf = Math.round(VBLANK_HZ / s.fps);
  const fps = VBLANK_HZ / vpf;
  const keyInterval = Math.max(1, Math.round(s.key * fps));
  const start = quick ? Math.min(v.currentTime || 0, Math.max(0, meta.duration - 10)) : 0;
  const dur = quick ? Math.min(10, meta.duration - start) : meta.duration;
  const total = Math.max(1, Math.floor(dur * fps));
  const t0 = performance.now();

  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  let encoded = 0, sent = 0, waiters = [];
  const done = new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') { encoded = m.encoded; waiters.forEach((w) => w()); waiters = []; progress(); }
      else if (m.type === 'recon') { overlay(null); player.showRaw(m.pix, size.width, size.height); }
      else if (m.type === 'done') resolve(m);
      else if (m.type === 'error') reject(new Error(m.message));
    };
    worker.onerror = (e) => reject(new Error(e.message || 'erreur du worker'));
  });
  const progress = () => {
    const p = (encoded + sent) / 2 / total;
    const el = (performance.now() - t0) / 1000;
    const eta = p > 0.02 ? Math.round(el / p - el) : null;
    status(`⏳ ${quick ? 'Aperçu' : 'Conversion'} : ${Math.min(100, Math.round(p * 100))} %${eta != null ? ` · encore ≈ ${fmtDur(eta)}` : ''}`, p * 100);
  };
  worker.postMessage({ type: 'start', opts: { width: size.width, height: size.height, vblanksPerFrame: vpf, keyInterval, quality: s.quality } });

  try {
    const audioP = s.spv ? extractAudio(start, dur, s.spv, s.normalize).catch((err) => { console.warn(err); return null; }) : Promise.resolve(null);
    await extractFrames(v, {
      ...size, fps, start, total,
      onFrame: (data) => { worker.postMessage({ type: 'frame', data: data.buffer }, [data.buffer]); sent++; progress(); },
      shouldWait: () => sent - encoded > keyInterval * 2 + 8,
      wait: () => new Promise((r) => waiters.push(r)),
    });
    status('🔊 Préparation du son…', 99);
    const audio = await audioP;
    const title = s.title ? renderTitle(s.title) : null;
    worker.postMessage({ type: 'finish', audio: audio?.buffer ?? null, spv: audio ? s.spv : 0, title: title?.buffer ?? null },
      [audio?.buffer, title?.buffer].filter(Boolean));
    const res = await done;
    const bin = await getPlayer();
    rom = buildRom(bin, buildContainer([new Uint8Array(res.video)]));
    romIsFull = !quick;
    overlay(null);
    player.load(rom);
    const secs = (performance.now() - t0) / 1000;
    const dataBytes = rom.length - bin.length;
    const estFull = quick ? bin.length + dataBytes / dur * meta.duration : rom.length;
    showGauge(rom.length, estFull, { ...res.stats, dur, secs, quick, audio: !!audio, bytesPerSec: dataBytes / dur, playerBytes: bin.length });
    if (quick) {
      status(`✅ Aperçu prêt en ${secs.toFixed(1)} s — joue avec les boutons de la console 🎮`, 100);
    } else {
      $('download').disabled = false;
      status(`🎉 Cartouche prête : ${(rom.length / 1048576).toFixed(2)} Mo en ${fmtDur(secs)} !`, 100);
      celebrate();
    }
    if (s.spv && !audio) status('⚠️ Son illisible dans ce fichier : la vidéo sera muette', 100);
  } catch (err) {
    console.error(err);
    status('❌ ' + err.message, 0);
  } finally {
    worker.terminate();
    v.pause(); v.playbackRate = 1; v.controls = true;
    busy = false; setButtons();
  }
}

/** Lit la vidéo (accélérée, muette) et capture une image à chaque instant voulu. */
async function extractFrames(v, o) {
  const { width: W, height: H, crop, fps, start, total } = o;
  const big = document.createElement('canvas'); big.width = W * 4; big.height = H * 4;
  const small = document.createElement('canvas'); small.width = W; small.height = H;
  const bctx = big.getContext('2d'), sctx = small.getContext('2d', { willReadFrequently: true });
  bctx.imageSmoothingQuality = 'high'; sctx.imageSmoothingQuality = 'high';
  const grab = () => {
    bctx.drawImage(v, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, W * 4, H * 4);
    sctx.drawImage(big, 0, 0, W, H);
    return sctx.getImageData(0, 0, W, H).data;
  };
  v.controls = false; v.pause();
  v.currentTime = start;
  await once(v, 'seeked', 20000);
  let next = 0, held = false;
  const emit = async (img) => {
    o.onFrame(new Uint8ClampedArray(img));
    next++;
    // l'encodeur est en retard : on met la lecture en pause le temps qu'il rattrape
    if (o.shouldWait() && !v.paused) { v.pause(); held = true; }
    while (o.shouldWait()) await o.wait();
  };

  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
    // repli : une recherche par image (plus lent mais exact)
    while (next < total) {
      v.currentTime = start + next / fps + 0.001;
      await once(v, 'seeked', 20000);
      await emit(grab());
    }
    return;
  }

  let prev = grab();
  await new Promise((resolve, reject) => {
    let finished = false;
    const finish = async () => {
      if (finished) return; finished = true;
      v.pause();
      while (next < total) await emit(prev);
      resolve();
    };
    const onFrame = async (_now, md) => {
      if (finished) return;
      const t = md.mediaTime - start;
      while (next < total && next / fps < t - 1e-4) await emit(prev);
      if (next >= total) return finish();
      prev = grab();
      v.requestVideoFrameCallback(onFrame);
      if (held) { held = false; await v.play().catch(reject); }
    };
    v.requestVideoFrameCallback(onFrame);
    v.onended = finish;
    v.playbackRate = 2;
    v.play().catch(reject);
  });
  v.onended = null;
}

/** Décode la piste son au bon débit, en mono 16 bits. */
async function extractAudio(start, dur, spv, normalize) {
  const rate = Math.round(audioRate(spv));
  if (!audioCache || audioCache.file !== file || audioCache.rate !== rate) {
    const ctx = new OfflineAudioContext(1, 1, rate);
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    audioCache = { file, rate, buffer };
  }
  const b = audioCache.buffer;
  const s0 = Math.floor(start * rate), n = Math.floor(dur * rate);
  const out = new Int16Array(n);
  const ch = [];
  for (let c = 0; c < b.numberOfChannels; c++) ch.push(b.getChannelData(c));
  let peak = 1e-6;
  const mix = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; for (const d of ch) s += d[s0 + i] || 0;
    s /= ch.length; mix[i] = s; peak = Math.max(peak, Math.abs(s));
  }
  const g = normalize ? Math.min(8, 0.92 / peak) : 1;
  for (let i = 0; i < n; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(mix[i] * g * 32767)));
  return out;
}

function renderTitle(text) {
  const c = document.createElement('canvas'); c.width = TITLE_W; c.height = TITLE_H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#000'; x.fillRect(0, 0, TITLE_W, TITLE_H);
  x.fillStyle = '#fff'; x.font = 'bold 12px "Segoe UI", system-ui, sans-serif'; x.textBaseline = 'middle';
  x.fillText(text, 4, TITLE_H / 2 + 0.5);
  const d = x.getImageData(0, 0, TITLE_W, TITLE_H).data;
  const g = new Uint8Array(TITLE_W * TITLE_H);
  for (let i = 0; i < g.length; i++) g[i] = Math.round(d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11);
  return makeTitleBlob(g);
}

async function getPlayer() {
  if (!playerBin) playerBin = new Uint8Array(await (await fetch(new URL('./player.gba', import.meta.url))).arrayBuffer());
  return playerBin;
}

// ───────────────────────── Affichage ─────────────────────────
function status(text, pct) { $('ptext').textContent = text; $('pbar').style.width = `${Math.max(0, Math.min(100, pct))}%`; }
function overlay(text) { const o = $('overlay'); o.hidden = !text; if (text) o.firstElementChild.textContent = text; }
function setButtons() {
  $('quick').disabled = $('full').disabled = busy || !file;
  $('quick').textContent = busy ? '⏳ …' : '⚡ Aperçu 10 s';
  if (busy) $('download').disabled = true;
}

function showGauge(bytes, estFull, st) {
  $('gauge').hidden = false;
  const shown = estFull ?? bytes;
  const pct = shown / MAX_ROM * 100;
  $('gfill').style.width = `${Math.min(100, pct)}%`;
  $('gfill').classList.toggle('over', shown > MAX_ROM);
  $('gtext').textContent = `${st?.quick ? '≈ ' : ''}${(shown / 1048576).toFixed(1)} Mo / 32 Mo`;
  if (!st) { $('stats').innerHTML = ''; return; }
  const b = st.blocks, nb = b.reduce((a, c) => a + c, 0) || 1;
  const capacity = (MAX_ROM - st.playerBytes) / st.bytesPerSec;
  $('stats').innerHTML = [
    st.quick ? `🔮 vidéo entière ≈ <b>${(estFull / 1048576).toFixed(1)} Mo</b>` : `📦 <b>${(bytes / 1048576).toFixed(2)} Mo</b>`,
    `📈 <b>${(st.bytesPerSec / 1024).toFixed(1)} Ko/s</b>`,
    `⏱️ tient jusqu'à <b>${fmtDur(capacity)}</b>`,
    `🎯 netteté <b>${st.psnr.toFixed(1)} dB</b>`,
    `⏭️ <b>${Math.round(b[0] / nb * 100)} %</b> de blocs réutilisés`,
    shown > MAX_ROM ? '⚠️ <b>trop gros</b> : baisse la qualité ou la fluidité' : '',
  ].filter(Boolean).map((s) => `<span>${s}</span>`).join('');
}

function celebrate() {
  const em = ['🎉', '✨', '📼', '🎮', '⭐', '🍿'];
  for (let i = 0; i < 28; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    s.textContent = em[i % em.length];
    s.style.left = `${Math.random() * 100}vw`;
    s.style.animationDuration = `${1.6 + Math.random() * 1.6}s`;
    s.style.animationDelay = `${Math.random() * 0.4}s`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 3800);
  }
}

// ───────────────────────── Commandes de la console ─────────────────────────
document.querySelectorAll('.console [data-k]').forEach((b) => {
  const k = KEY[b.dataset.k];
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('pressed'); player.press(k); });
  const up = () => { b.classList.remove('pressed'); player.release(k); };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
});
const KEYMAP = { ' ': 'A', a: 'A', b: 'B', l: 'L', r: 'R', s: 'SELECT', Enter: 'START', ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT' };
const keyBtn = (name) => document.querySelector(`.console [data-k="${name}"]`);
for (const [type, fn] of [['keydown', 'press'], ['keyup', 'release']]) {
  document.addEventListener(type, (e) => {
    if (e.target.closest('input, textarea, video') || e.ctrlKey || e.metaKey || e.altKey) return;
    const name = KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!name || !player.dec) return;
    e.preventDefault();
    if (e.repeat) return;
    player[fn](KEY[name]);
    keyBtn(name)?.classList.toggle('pressed', fn === 'press');
  });
}

// ───────────────────────── Utilitaires ─────────────────────────
function once(el, ev, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { el.removeEventListener(ev, h); reject(new Error(`délai dépassé (${ev})`)); }, timeout);
    const h = () => { clearTimeout(t); resolve(); };
    el.addEventListener(ev, h, { once: true });
  });
}
function fmtDur(s) {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : m ? `${m} min ${String(r).padStart(2, '0')} s` : `${r} s`;
}
