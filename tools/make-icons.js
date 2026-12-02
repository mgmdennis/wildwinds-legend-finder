// Generates icons/icon{16,48,128}.png — navy circle, gold coin, dark "W".
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(w, h, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const W = [
  'X...X',
  'X...X',
  'X...X',
  'X.X.X',
  'XX.XX',
  'X.X.X',
  '.X.X.',
];

function draw(S) {
  const buf = Buffer.alloc(S * S * 4);
  const NAVY = [30, 58, 138, 255];
  const GOLD = [234, 179, 8, 255];
  const DARK = [17, 24, 39, 255];
  const c = (S - 1) / 2;
  const R = S / 2 - 0.5;
  const coinR = R * 0.8;
  const lw = W[0].length;
  const lh = W.length;
  const bw = S * 0.52;
  const bh = S * 0.58;
  const bx = (S - bw) / 2;
  const by = (S - bh) / 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - c, y - c);
      let col = [0, 0, 0, 0];
      if (d <= R) col = d <= coinR ? GOLD : NAVY;
      if (d <= coinR) {
        const lx = Math.floor(((x - bx) / bw) * lw);
        const ly = Math.floor(((y - by) / bh) * lh);
        if (lx >= 0 && lx < lw && ly >= 0 && ly < lh && W[ly][lx] === 'X') col = DARK;
      }
      const o = (y * S + x) * 4;
      buf[o] = col[0];
      buf[o + 1] = col[1];
      buf[o + 2] = col[2];
      buf[o + 3] = col[3];
    }
  }
  return encodePng(S, S, buf);
}

const outDir = path.join(__dirname, '..', 'icons');
for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon${size}.png`), draw(size));
  console.log(`wrote icons/icon${size}.png`);
}
