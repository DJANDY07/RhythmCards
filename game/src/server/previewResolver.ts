import fs from "node:fs";
import path from "node:path";

const ARRANGEMENT_MARKERS = [
  "remix",
  "arr.",
  "arrange",
  "orchestra",
  "acoustic",
  "piano",
  "instrumental",
  "karaoke",
  "off vocal",
  "live",
  "cover",
  "8bit",
  "8-bit",
  "tribute",
  "vip",
  "edit",
];

const GAME_OST_HINTS = [
  "beatmania",
  "iidx",
  "bemani",
  "arcaea",
  "maimai",
  "phigros",
  "chunithm",
  "sound voltex",
  "sdvx",
  "jubeat",
  "ongeki",
  "gekichumai",
  "sega",
  "konami",
  "lowiro",
  "pigeon",
];

const COMPOSER_ALIASES: Record<string, string[]> = {
  "削除": ["sakuzyo", "sakujo"],
  sakuzyo: ["削除"],
  "かめりあ": ["camellia", "kameria"],
  camellia: ["かめりあ"],
  "黒沢ダイスケ": ["kurosawa", "96"],
  "肥塚良彦": ["koetsuka"],
  "神楽": ["kagura"],
  "光吉猛修": ["mitsuyoshi"],
  sasakure: ["ささくれ"],
  "黒魔": ["chroma"],
  chroma: ["黒魔"],
  void: ["mournfinale"],
  xi: ["さい"],
  "あさき": ["asaki"],
  "猫叉master": ["nekomata"],
  "dj yoshitaka": ["yoshitaka"],
  "dj taka": ["taka", "lion musashi", "amuro"],
  wac: ["wakita"],
  tag: ["tag"],
  "l.e.d.": ["led", "kakuta"],
  "kors k": ["korsk", "terashima"],
  "ryu☆": ["ryu", "nakahara"],
};

export function foldKey(text: string | null | undefined): string {
  const s = (text || "").normalize("NFKC").toLowerCase().trim();
  return s.replace(/[^\p{L}\p{N}]+/gu, "");
}

export function cleanTitleBase(text: string | null | undefined): string {
  const t = (text || "")
    .normalize("NFKC")
    .trim()
    .replace(
      /\s*[\(\[（【](?:feat\.?|ft\.?|cv\.?|game\s*ver\.?|short\s*ver\.?|long\s*ver\.?|original\s*mix|full\s*ver\.?|extended).*?[\)\]）】]/gi,
      ""
    );
  return foldKey(t);
}

function artistTokens(text: string | null | undefined): Set<string> {
  const t = (text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/bemani\s+sound\s+team/g, " ")
    .replace(/\b(?:feat|ft|vs|meets|with|covered\s+by|by|and|the|dj|mc|cv)\b/g, " ")
    .replace(/[^0-9a-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, " ");
  return new Set(t.split(/\s+/).filter((tok) => tok.length >= 2));
}

export function artistsCompatible(
  expectedArtist: string | null | undefined,
  candidateArtist: string | null | undefined,
  albumName = ""
): boolean {
  const expF = foldKey(expectedArtist);
  const candF = foldKey(candidateArtist);
  if (!expF || !candF) return false;
  if (
    expF === candF ||
    (expF.length >= 4 && candF.includes(expF)) ||
    (candF.length >= 4 && expF.includes(candF))
  ) {
    return true;
  }
  const et = artistTokens(expectedArtist);
  const ct = artistTokens(candidateArtist);
  for (const tok of et) {
    if (ct.has(tok)) return true;
  }
  for (const [k, vals] of Object.entries(COMPOSER_ALIASES)) {
    const kf = foldKey(k);
    if (expF.includes(kf) && vals.some((v) => candF.includes(foldKey(v)))) return true;
    if (candF.includes(kf) && vals.some((v) => expF.includes(foldKey(v)))) return true;
  }
  const alb = (albumName || "").toLowerCase();
  if (GAME_OST_HINTS.some((h) => alb.includes(h))) return true;
  return false;
}

export function verifyAudioCandidate(
  expectedTitle: string,
  expectedArtist: string,
  candTitle: string | undefined,
  candArtist: string | undefined,
  albumName = ""
): { matchType: "exact" | "arrangement"; score: number } | null {
  const ef = foldKey(expectedTitle);
  const cf = foldKey(candTitle);
  const eb = cleanTitleBase(expectedTitle);
  const cb = cleanTitleBase(candTitle);
  if (!ef || !cf) return null;

  const titleExact = ef === cf || (Boolean(eb) && eb === cb);
  const titleStarts =
    !titleExact && eb.length >= 4 && cb.startsWith(eb) && cb.length <= eb.length + 32;
  if (!titleExact && !titleStarts) return null;

  if (!artistsCompatible(expectedArtist, candArtist, albumName)) return null;

  const ctLow = (candTitle || "").toLowerCase();
  const etLow = (expectedTitle || "").toLowerCase();
  const isArr = ARRANGEMENT_MARKERS.some((m) => ctLow.includes(m) && !etLow.includes(m));
  if (titleExact && !isArr) {
    const bonus = GAME_OST_HINTS.some((h) => (albumName || "").toLowerCase().includes(h)) ? 20 : 10;
    return { matchType: "exact", score: 100 + bonus };
  }
  if (titleExact || (titleStarts && isArr)) {
    return { matchType: "arrangement", score: 70 };
  }
  return null;
}

export interface ResolvedPreviewRecord {
  id: string;
  url: string | null;
  source: "itunes_jp" | "itunes_us" | "itunes_cn" | "deezer" | "none";
  matchType: "exact" | "arrangement" | null;
  albumName: string | null;
  checkedAt: number;
}

interface CacheFileSchema {
  schemaVersion: 1;
  entries: Record<string, ResolvedPreviewRecord>;
}

const MISS_TTL_MS = 7 * 24 * 3600 * 1000;
const DEEZER_TTL_MS = 10 * 60 * 1000;

async function fetchJsonWithTimeout(url: string, timeoutMs = 2600): Promise<unknown | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "RhythmCards/0.1 (local preview resolver)" },
      signal: ctrl.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type HitResult = {
  score: number;
  record: Omit<ResolvedPreviewRecord, "id" | "checkedAt">;
};

async function queryItunesSingle(
  query: string,
  title: string,
  artist: string,
  country: "jp" | "us" | "cn"
): Promise<HitResult | null> {
  if (!query) return null;
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${country}&entity=song&limit=6`;
  const data = (await fetchJsonWithTimeout(url, 2600)) as {
    results?: {
      previewUrl?: string;
      trackName?: string;
      artistName?: string;
      collectionName?: string;
    }[];
  } | null;
  let best: HitResult | null = null;
  for (const item of data?.results || []) {
    if (!item.previewUrl) continue;
    const ver = verifyAudioCandidate(
      title,
      artist,
      item.trackName,
      item.artistName,
      item.collectionName || ""
    );
    if (ver && (!best || ver.score > best.score)) {
      best = {
        score: ver.score,
        record: {
          url: item.previewUrl,
          source: `itunes_${country}` as "itunes_jp" | "itunes_us" | "itunes_cn",
          matchType: ver.matchType,
          albumName: item.collectionName || null,
        },
      };
    }
  }
  return best;
}

async function queryDeezerSingle(
  query: string,
  title: string,
  artist: string
): Promise<HitResult | null> {
  if (!query) return null;
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=6`;
  const data = (await fetchJsonWithTimeout(url, 2600)) as {
    data?: {
      preview?: string;
      title?: string;
      artist?: { name?: string };
      album?: { title?: string };
    }[];
  } | null;
  let best: HitResult | null = null;
  for (const item of data?.data || []) {
    if (!item.preview) continue;
    const ver = verifyAudioCandidate(
      title,
      artist,
      item.title,
      item.artist?.name,
      item.album?.title || ""
    );
    if (ver && (!best || ver.score > best.score)) {
      best = {
        score: ver.score,
        record: {
          url: item.preview,
          source: "deezer",
          matchType: ver.matchType,
          albumName: item.album?.title || null,
        },
      };
    }
  }
  return best;
}

export class LocalPreviewResolver {
  private cache: CacheFileSchema = { schemaVersion: 1, entries: {} };
  private inflight = new Map<string, Promise<ResolvedPreviewRecord>>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly cachePath: string) {
    this.loadCache();
  }

  private loadCache(): void {
    try {
      if (fs.existsSync(this.cachePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.cachePath, "utf-8")) as CacheFileSchema;
        if (parsed && parsed.schemaVersion === 1 && parsed.entries) {
          this.cache = parsed;
        }
      }
    } catch {
      this.cache = { schemaVersion: 1, entries: {} };
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistCacheNow();
    }, 300);
  }

  private persistCacheNow(): void {
    try {
      const dir = path.dirname(this.cachePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.cachePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2), "utf-8");
      fs.renameSync(tmp, this.cachePath);
    } catch {
      // Ignore transient disk errors
    }
  }

  private isFresh(rec: ResolvedPreviewRecord, nowMs: number): boolean {
    if (rec.source.startsWith("itunes_") && rec.url) {
      return true;
    }
    if (rec.source === "deezer" && rec.url) {
      return nowMs - rec.checkedAt < DEEZER_TTL_MS;
    }
    return nowMs - rec.checkedAt < MISS_TTL_MS;
  }

  async resolveOne(item: { id: string; title: string; artist: string }): Promise<ResolvedPreviewRecord> {
    const nowMs = Date.now();
    const cached = this.cache.entries[item.id];
    if (cached && this.isFresh(cached, nowMs)) {
      return cached;
    }
    const existing = this.inflight.get(item.id);
    if (existing) return existing;

    const job = (async (): Promise<ResolvedPreviewRecord> => {
      const cleanArt = item.artist
        .replace(/bemani\s+sound\s+team/gi, "")
        .replace(/["'“”]/g, "")
        .trim();
      const fullQ = `${item.title} ${cleanArt}`.trim();
      const titleQ = item.title.trim();

      // Round 1 (fast parallel): iTunes JP + Deezer (~0.4–1.0s)
      const [jpHit, dzHit] = await Promise.all([
        queryItunesSingle(fullQ, item.title, item.artist, "jp"),
        queryDeezerSingle(fullQ, item.title, item.artist),
      ]);

      // Prefer permanent iTunes JP; if missed, run Round 2 parallel (title-only JP + US + CN)
      let chosen: HitResult | null = jpHit;
      if (!chosen) {
        const [jpTitleHit, usHit, cnHit] = await Promise.all([
          cleanArt ? queryItunesSingle(titleQ, item.title, item.artist, "jp") : Promise.resolve(null),
          queryItunesSingle(fullQ, item.title, item.artist, "us"),
          queryItunesSingle(fullQ, item.title, item.artist, "cn"),
        ]);
        chosen = jpTitleHit || usHit || cnHit || dzHit || null;
      }

      const record: ResolvedPreviewRecord = chosen
        ? { id: item.id, ...chosen.record, checkedAt: Date.now() }
        : { id: item.id, url: null, source: "none", matchType: null, albumName: null, checkedAt: Date.now() };
      this.cache.entries[item.id] = record;
      this.schedulePersist();
      return record;
    })();

    this.inflight.set(item.id, job);
    try {
      return await job;
    } finally {
      this.inflight.delete(item.id);
    }
  }

  async resolveBatch(
    items: { id: string; title: string; artist: string }[]
  ): Promise<Record<string, ResolvedPreviewRecord>> {
    const out: Record<string, ResolvedPreviewRecord> = {};
    const list = items.slice(0, 12);
    await Promise.all(
      list.map(async (item) => {
        out[item.id] = await this.resolveOne(item);
      })
    );
    this.persistCacheNow();
    return out;
  }
}
