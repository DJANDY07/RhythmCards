import type { GameCard, GameCatalog, GameplayParams, SaveState } from "../types";
import { addResources, applyXpGain } from "./economy";

/**
 * Unambiguous 32-character Base32 alphabet (no 0/O/1/I confusion):
 * 8 digits (2-9) + 24 uppercase letters (A-Z excluding I, O) = 32 symbols.
 */
const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_SALT = "RhythmCards:SongCode:v1:";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Pure synchronous FIPS 180-4 SHA-256 over UTF-8 strings.
 * Identical to Python `hashlib.sha256(s.encode("utf-8")).digest()`.
 */
export function sha256Bytes(message: string): Uint8Array {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

/**
 * Returns the permanent, globally fixed shareable redeem code for a song (`RC-XXXX-XXXX`).
 * Derived from 40 bits (5 bytes) of salted SHA-256 of `cardId` encoded in Crockford Base32.
 */
export function getSongRedeemCode(cardId: string): string {
  const digest = sha256Bytes(`${CODE_SALT}${cardId}`);
  // Pack first 5 bytes (40 bits) into eight 5-bit symbols
  const b0 = digest[0];
  const b1 = digest[1];
  const b2 = digest[2];
  const b3 = digest[3];
  const b4 = digest[4];

  const idx = [
    b0 >>> 3,
    ((b0 & 0x07) << 2) | (b1 >>> 6),
    (b1 >>> 1) & 0x1f,
    ((b1 & 0x01) << 4) | (b2 >>> 4),
    ((b2 & 0x0f) << 1) | (b3 >>> 7),
    (b3 >>> 2) & 0x1f,
    ((b3 & 0x03) << 3) | (b4 >>> 5),
    b4 & 0x1f,
  ];
  const body = idx.map((i) => CODE_ALPHABET[i]).join("");
  return `RC-${body.slice(0, 4)}-${body.slice(4, 8)}`;
}

/**
 * Extracts and normalizes an `RC-XXXX-XXXX` redeem code from raw input or pasted chat text.
 */
export function extractRedeemCode(rawInput: string): string | null {
  const upper = rawInput.trim().toUpperCase();
  if (!upper) return null;

  // Match RC-XXXX-XXXX anywhere inside a shared chat message
  const match = upper.match(/RC[-\s]?([2-9A-HJ-NP-Z]{4})[-\s]?([2-9A-HJ-NP-Z]{4})/);
  if (match) {
    return `RC-${match[1]}-${match[2]}`;
  }

  // Also allow pasting bare 8-char code without RC prefix
  const compact = upper.replace(/[\s-]+/g, "");
  if (/^[2-9A-HJ-NP-Z]{8}$/.test(compact)) {
    return `RC-${compact.slice(0, 4)}-${compact.slice(4, 8)}`;
  }

  return null;
}

export function buildRedeemCodeIndex(catalog: GameCatalog): Map<string, string> {
  const map = new Map<string, string>();
  for (const cardId of Object.keys(catalog.cards)) {
    map.set(getSongRedeemCode(cardId), cardId);
  }
  return map;
}

export function formatSongShareSnippet(card: GameCard, catalog: GameCatalog): string {
  const code = getSongRedeemCode(card.id);
  const gamesText = card.games.map((g) => catalog.games[g]).join(" / ");
  return `【RhythmCards 歌曲分享】[${card.tier}] ${card.title} - ${card.artist || "未知署名"}（${gamesText}）｜固定兑换码：${code}`;
}

export function recordCodeShared(save: SaveState): SaveState {
  return {
    ...save,
    stats: {
      ...save.stats,
      codesShared: save.stats.codesShared + 1,
    },
  };
}

/**
 * Redeems a song card using its fixed shareable redeem code.
 * Rules:
 * - Code is fixed per song and resolved deterministically across all clients.
 * - Cannot redeem a song you already own (prevents self-redeeming your own cards for duplicate shards).
 * - Each song's code can only be redeemed once per save.
 * - Grants the song card to `owned` + normal new-card XP.
 */
export function redeemSongCode(
  save: SaveState,
  rawInput: string,
  catalog: GameCatalog,
  params: GameplayParams,
  codeIndex?: Map<string, string>,
  nowMs: number = Date.now()
): { save: SaveState; card: GameCard; code: string; xpGained: number } {
  const normalized = extractRedeemCode(rawInput);
  if (!normalized) {
    throw new Error("兑换码格式无效，请输入形如 RC-XXXX-XXXX 的歌曲兑换码（也可直接粘贴整段分享文案）。");
  }

  const index = codeIndex ?? buildRedeemCodeIndex(catalog);
  const cardId = index.get(normalized);
  if (!cardId || !catalog.cards[cardId]) {
    throw new Error(`未找到兑换码 ${normalized} 对应的歌曲，请核对后重试。`);
  }

  const card = catalog.cards[cardId];
  if (save.redeemedSongIds.includes(cardId)) {
    throw new Error(`你已经通过兑换码领取过「${card.title}」了。`);
  }
  if (save.owned[cardId]) {
    throw new Error(`图鉴中已拥有「${card.title}」，你可以将该兑换码分享给还没抽到的朋友！`);
  }

  const baseXp = params.leveling.xp_by_tier[card.tier];
  const xpGained = Math.round(baseXp * params.leveling.new_card_xp_multiplier);
  const xpResult = applyXpGain(save.level, save.xp, xpGained, params);

  return {
    card,
    code: normalized,
    xpGained,
    save: {
      ...save,
      level: xpResult.level,
      xp: xpResult.xp,
      resources: addResources(save.resources, xpResult.totalRewards),
      owned: {
        ...save.owned,
        [cardId]: { count: 1, firstAt: nowMs, firstPackId: "redeem_code" },
      },
      redeemedSongIds: [...save.redeemedSongIds, cardId],
      stats: {
        ...save.stats,
        codesRedeemed: save.stats.codesRedeemed + 1,
      },
    },
  };
}
