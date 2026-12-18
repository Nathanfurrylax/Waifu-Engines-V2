import { stripAccents } from "./featureExtraction.js";

export const DEFAULT_DIM = 384;

// Standard IEEE 802.3 CRC32 table for deterministic hashing matching Python zlib.crc32
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();

export class HashingEmbedder {
  constructor(dim = DEFAULT_DIM) {
    this.name = "hashing-v1";
    this.dim = dim;
  }

  *tokens(text) {
    const t = stripAccents(String(text || "").toLowerCase());
    const words = t.match(/[a-z0-9]+/g) || [];
    for (const w of words) {
      yield w;
    }
    for (const w of words) {
      const padded = `#${w}#`;
      for (let i = 0; i < padded.length - 2; i++) {
        yield padded.slice(i, i + 3);
      }
    }
  }

  encode(text) {
    const vec = new Array(this.dim).fill(0.0);
    for (const tok of this.tokens(text)) {
      const tokBytes = encoder.encode(tok);
      const h = crc32Bytes(tokBytes);
      const sBytes = new Uint8Array(tokBytes.length + 1);
      sBytes[0] = 115; // 's'
      sBytes.set(tokBytes, 1);
      const sign = (crc32Bytes(sBytes) & 1) ? 1.0 : -1.0;
      vec[h % this.dim] += sign;
    }
    let sumSq = 0;
    for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
    const norm = Math.sqrt(sumSq);
    return norm > 0 ? vec.map((v) => v / norm) : vec;
  }

  encodeMany(texts) {
    return Array.from(texts, (t) => this.encode(t));
  }
}

export function getEmbedder() {
  return new HashingEmbedder();
}
