// worker.js — encode la vidéo en arrière-plan pour garder la page fluide.
import { GbavEncoder } from './gbav.js';

let enc = null;
let lastRecon = -10;

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'start') {
      enc = new GbavEncoder(m.opts);
      lastRecon = -10;
      enc.onRecon = (i, pix) => {
        if (i - lastRecon >= 2) { lastRecon = i; self.postMessage({ type: 'recon', i, pix }, [pix.buffer]); }
      };
    } else if (m.type === 'frame') {
      const before = enc.frames.length;
      enc.pushFrame(new Uint8ClampedArray(m.data));
      if (enc.frames.length !== before) self.postMessage({ type: 'progress', encoded: enc.frames.length });
    } else if (m.type === 'finish') {
      const video = enc.finish({
        audio: m.audio ? new Int16Array(m.audio) : null,
        spv: m.spv,
        title: m.title ? new Uint8Array(m.title) : null,
      });
      self.postMessage({
        type: 'done', video: video.buffer,
        stats: { blocks: enc.stats.blocks, psnr: enc.psnr, frames: enc.frames.length, videoBytes: enc.stats.videoBytes },
      }, [video.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message || err) });
  }
};
