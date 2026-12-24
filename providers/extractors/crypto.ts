// Pure-JS UTF-8, Base64, MD5, HMAC-MD5, and AES-128-CBC (no Node crypto/Buffer deps).
// Safe for React Native Hermes / QuickJS / Vega sandbox.

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function utf8ToBytes(str: string): number[] {
  const out: number[] = [];
  const s = String(str ?? "");
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const c2 = s.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

export function bytesToUtf8(bytes: number[]): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0) {
      const b2 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0) {
      const b2 = bytes[i++] ?? 0;
      const b3 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else {
      const b2 = bytes[i++] ?? 0;
      const b3 = bytes[i++] ?? 0;
      const b4 = bytes[i++] ?? 0;
      const cp = (((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

export function base64DecodeBytes(input: string): number[] {
  let clean = String(input || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/[^A-Za-z0-9+/=]/g, "");
  while (clean.length % 4 !== 0) clean += "=";
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = B64_CHARS.indexOf(clean.charAt(i));
    const e2 = B64_CHARS.indexOf(clean.charAt(i + 1));
    const e3 = clean.charAt(i + 2) === "=" ? -1 : B64_CHARS.indexOf(clean.charAt(i + 2));
    const e4 = clean.charAt(i + 3) === "=" ? -1 : B64_CHARS.indexOf(clean.charAt(i + 3));
    if (e1 < 0 || e2 < 0) break;
    out.push((e1 << 2) | (e2 >> 4));
    if (e3 !== -1) out.push(((e2 & 15) << 4) | (e3 >> 2));
    if (e4 !== -1) out.push(((e3 & 3) << 6) | e4);
  }
  return out;
}

export function base64EncodeBytes(bytes: number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const has2 = i + 1 < bytes.length;
    const has3 = i + 2 < bytes.length;
    const b2 = has2 ? bytes[i + 1] : 0;
    const b3 = has3 ? bytes[i + 2] : 0;
    out += B64_CHARS.charAt(b1 >> 2);
    out += B64_CHARS.charAt(((b1 & 3) << 4) | (b2 >> 4));
    out += has2 ? B64_CHARS.charAt(((b2 & 15) << 2) | (b3 >> 6)) : "=";
    out += has3 ? B64_CHARS.charAt(b3 & 63) : "=";
  }
  return out;
}

export function base64UrlEncodeAscii(str: string): string {
  return base64EncodeBytes(utf8ToBytes(str)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64DecodeUtf8(input: string): string {
  return bytesToUtf8(base64DecodeBytes(input));
}

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

export function md5Bytes(inputBytes: number[]): number[] {
  const msg = inputBytes.slice();
  const origBitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  const lowBits = origBitLen >>> 0;
  const highBits = Math.floor(origBitLen / 4294967296) >>> 0;
  for (let b = 0; b < 4; b++) msg.push((lowBits >>> (b * 8)) & 0xff);
  for (let b = 0; b < 4; b++) msg.push((highBits >>> (b * 8)) & 0xff);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < msg.length; offset += 64) {
    const M = new Array<number>(16);
    for (let j = 0; j < 16; j++) {
      const idx = offset + j * 4;
      M[j] = msg[idx] | (msg[idx + 1] << 8) | (msg[idx + 2] << 16) | (msg[idx + 3] << 24);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const sum = (A + F + MD5_K[i] + M[g]) | 0;
      const s = MD5_S[i];
      const rot = (sum << s) | (sum >>> (32 - s));
      A = D;
      D = C;
      C = B;
      B = (B + rot) | 0;
    }
    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }

  const words = [a0, b0, c0, d0];
  const digest: number[] = [];
  for (let w = 0; w < 4; w++) {
    digest.push(
      words[w] & 0xff,
      (words[w] >>> 8) & 0xff,
      (words[w] >>> 16) & 0xff,
      (words[w] >>> 24) & 0xff
    );
  }
  return digest;
}

export function md5Hex(bytes: number[]): string {
  const d = md5Bytes(bytes);
  let hex = "";
  for (let i = 0; i < d.length; i++) {
    const h = d[i].toString(16);
    hex += h.length === 1 ? "0" + h : h;
  }
  return hex;
}

export function hmacMd5Bytes(keyBytes: number[], messageBytes: number[]): number[] {
  let k = keyBytes.slice();
  if (k.length > 64) k = md5Bytes(k);
  while (k.length < 64) k.push(0);
  const oPad = new Array<number>(64);
  const iPad = new Array<number>(64);
  for (let i = 0; i < 64; i++) {
    oPad[i] = k[i] ^ 0x5c;
    iPad[i] = k[i] ^ 0x36;
  }
  return md5Bytes(oPad.concat(md5Bytes(iPad.concat(messageBytes))));
}

const AES_SBOX = [
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
];

const AES_INV_SBOX = new Array<number>(256);
for (let i = 0; i < 256; i++) AES_INV_SBOX[AES_SBOX[i]] = i;

const AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

function gmul(a: number, b: number): number {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>>= 1;
  }
  return p;
}

function aes128KeyExpand(keyBytes: number[]): number[] {
  const w = keyBytes.slice(0, 16);
  let i = 4;
  while (w.length < 176) {
    let t0 = w[w.length - 4];
    let t1 = w[w.length - 3];
    let t2 = w[w.length - 2];
    let t3 = w[w.length - 1];
    if (i % 4 === 0) {
      const tmp = t0;
      t0 = AES_SBOX[t1] ^ AES_RCON[i / 4 - 1];
      t1 = AES_SBOX[t2];
      t2 = AES_SBOX[t3];
      t3 = AES_SBOX[tmp];
    }
    const base = w.length - 16;
    w.push(w[base] ^ t0, w[base + 1] ^ t1, w[base + 2] ^ t2, w[base + 3] ^ t3);
    i++;
  }
  return w;
}

function aesAddRoundKey(s: number[], w: number[], round: number): void {
  const off = round * 16;
  for (let i = 0; i < 16; i++) s[i] ^= w[off + i];
}

function aes128DecryptBlock(block: number[], w: number[]): number[] {
  const s = block.slice();
  aesAddRoundKey(s, w, 10);
  for (let r = 9; r >= 0; r--) {
    let t = s[13];
    s[13] = s[9];
    s[9] = s[5];
    s[5] = s[1];
    s[1] = t;
    t = s[2];
    s[2] = s[10];
    s[10] = t;
    t = s[6];
    s[6] = s[14];
    s[14] = t;
    t = s[3];
    s[3] = s[7];
    s[7] = s[11];
    s[11] = s[15];
    s[15] = t;
    for (let i = 0; i < 16; i++) s[i] = AES_INV_SBOX[s[i]];
    aesAddRoundKey(s, w, r);
    if (r > 0) {
      for (let c = 0; c < 16; c += 4) {
        const s0 = s[c], s1 = s[c + 1], s2 = s[c + 2], s3 = s[c + 3];
        s[c] = gmul(s0, 14) ^ gmul(s1, 11) ^ gmul(s2, 13) ^ gmul(s3, 9);
        s[c + 1] = gmul(s0, 9) ^ gmul(s1, 14) ^ gmul(s2, 11) ^ gmul(s3, 13);
        s[c + 2] = gmul(s0, 13) ^ gmul(s1, 9) ^ gmul(s2, 14) ^ gmul(s3, 11);
        s[c + 3] = gmul(s0, 11) ^ gmul(s1, 13) ^ gmul(s2, 9) ^ gmul(s3, 14);
      }
    }
  }
  return s;
}

export function aes128CbcDecryptBase64(cipherB64: string, keyBytes: number[], ivBytes: number[]): string {
  const bytes = base64DecodeBytes(cipherB64.trim());
  if (bytes.length < 16 || bytes.length % 16 !== 0) {
    throw new Error("Invalid AES-128-CBC ciphertext length");
  }
  const rk = aes128KeyExpand(keyBytes);
  let prev = ivBytes.slice(0, 16);
  let plain: number[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const block = bytes.slice(i, i + 16);
    const dec = aes128DecryptBlock(block, rk);
    for (let j = 0; j < 16; j++) plain.push(dec[j] ^ prev[j]);
    prev = block;
  }
  const pad = plain[plain.length - 1];
  if (pad > 0 && pad <= 16 && pad <= plain.length) {
    let validPad = true;
    for (let p = 1; p <= pad; p++) {
      if (plain[plain.length - p] !== pad) {
        validPad = false;
        break;
      }
    }
    if (validPad) plain = plain.slice(0, plain.length - pad);
  }
  return bytesToUtf8(plain);
}
