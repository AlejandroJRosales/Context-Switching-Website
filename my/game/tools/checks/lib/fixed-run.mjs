// What makes two runs of the game identical. The first two functions run inside the page before its own code
import zlib from 'node:zlib';

export function fixRandomAndClock() {
  const SEED = 3132024, FIXED_MS = Date.UTC(2026, 11, 22, 18);
  let state = SEED;
  window.reseed = () => { state = SEED; };
  window.randomState = () => state;
  Math.random = () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const RealDate = Date;
  window.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(FIXED_MS); }
    static now() { return FIXED_MS; }
  };
}

// The game's own frame waits for runFrame, while other animation callbacks run as usual
export function holdFrames() {
  const request = window.requestAnimationFrame.bind(window);
  let held = null;
  window.requestAnimationFrame = callback => {
    if (callback.name !== 'frame') return request(callback);
    held = callback;
    return 1;
  };
  window.runFrame = now => { const callback = held; held = null; if (callback) callback(now); return callback !== null; };
}

const TILE_PX = 256;
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  let crc = 0xFFFFFFFF;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xFFFFFFFF) >>> 0, body.length + 4);
  return out;
}
// Made-up rolling ground in the Terrarium encoding, so a test needs no download and still runs the measured-height code
export function heightTile(z, tileX, tileY) {
  const rows = Buffer.alloc(TILE_PX * (TILE_PX * 3 + 1));
  const perPx = 2 ** (14 - z);
  for (let y = 0, o = 0; y < TILE_PX; y++) {
    o++;   // the row's filter byte stays 0
    for (let x = 0; x < TILE_PX; x++, o += 3) {
      const u = (tileX * TILE_PX + x) * perPx, v = (tileY * TILE_PX + y) * perPx;
      const encoded = 32768 + 12 + 6 * Math.sin(u / 41) * Math.cos(v / 37) + 1.5 * Math.sin(u / 9 + v / 13);
      rows[o] = encoded >> 8; rows[o + 1] = encoded & 255; rows[o + 2] = (encoded % 1) * 256;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(TILE_PX, 0); header.writeUInt32BE(TILE_PX, 4);
  header[8] = 8; header[9] = 2;   // 8 bits per channel, RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(rows)), pngChunk('IEND', Buffer.alloc(0))]);
}
