import type {
  GameCard,
  GameCatalog,
  GameplayParams,
  PendingReveal,
  PreloadedCardAsset,
  PreloadReport,
} from "../types";

export function resolveDataUrl(relPath: string, baseUrl = import.meta.env.BASE_URL): string {
  const base = baseUrl || "/";
  return `${base.endsWith("/") ? base : `${base}/`}data/${relPath.replace(/^\/+/, "")}`;
}

export function resolveCoverUrl(raw: string | null, baseUrl = import.meta.env.BASE_URL): string | null {
  if (!raw) return null;
  if (raw.startsWith("local-covers/")) {
    return resolveDataUrl(raw, baseUrl);
  }
  return raw;
}

export function getCoverCandidates(
  card: Pick<GameCard, "cover" | "coverFallback">,
  preloaded?: PreloadedCardAsset,
  baseUrl = import.meta.env.BASE_URL
): string[] {
  const direct = [
    resolveCoverUrl(card.cover, baseUrl),
    resolveCoverUrl(card.coverFallback, baseUrl),
  ].filter((u): u is string => Boolean(u));

  if (preloaded !== undefined) {
    if (preloaded.coverMode === "image" && preloaded.coverSrc) {
      return Array.from(new Set([preloaded.coverSrc, ...direct]));
    }
    if (preloaded.coverFallbackReason === "no_cover_url") {
      return [];
    }
  }
  return Array.from(new Set(direct));
}

// Keep recent decoded Image instances alive so mobile Safari/Chrome doesn't evict them before reveal mounts
const decodedImageCache: HTMLImageElement[] = [];
function retainDecodedImage(img: HTMLImageElement): void {
  decodedImageCache.push(img);
  if (decodedImageCache.length > 24) {
    decodedImageCache.shift();
  }
}

function loadAndDecodeImage(url: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    let done = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
    };
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("image_timeout"));
    }, timeoutMs);

    const finishOk = () => {
      if (done) return;
      done = true;
      cleanup();
      retainDecodedImage(img);
      resolve(url);
    };
    const finishErr = (reason: string) => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error(reason));
    };

    img.onload = () => {
      if (typeof img.decode === "function") {
        // Never let a stalled mobile decode() fail an already-downloaded image
        Promise.race([
          img.decode().catch(() => {}),
          new Promise<void>((r) => window.setTimeout(r, 800)),
        ]).then(finishOk);
      } else {
        finishOk();
      }
    };
    img.onerror = () => finishErr("image_error");
    img.src = url;
  });
}

async function preloadCardImage(
  card: GameCard,
  timeoutMs: number
): Promise<{ src: string | null; mode: "image" | "fallback"; reason: string | null }> {
  const candidates = [resolveCoverUrl(card.cover), resolveCoverUrl(card.coverFallback)].filter(
    (u): u is string => Boolean(u)
  );
  if (candidates.length === 0) {
    return { src: null, mode: "fallback", reason: "no_cover_url" };
  }
  const perTryMs = candidates.length > 1 ? Math.max(2000, Math.floor(timeoutMs * 0.65)) : timeoutMs;
  let lastReason = "load_failed";
  for (const url of candidates) {
    try {
      const okUrl = await loadAndDecodeImage(url, perTryMs);
      return { src: okUrl, mode: "image", reason: null };
    } catch (err) {
      lastReason = err instanceof Error ? err.message : "load_failed";
    }
  }
  return { src: null, mode: "fallback", reason: lastReason };
}

function preloadAudioViaElement(url: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    audio.preload = "auto";
    let done = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      audio.oncanplaythrough = null;
      audio.onloadeddata = null;
      audio.onerror = null;
    };
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("audio_timeout"));
    }, timeoutMs);

    const onReady = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve(url);
    };
    audio.oncanplaythrough = onReady;
    audio.onloadeddata = onReady;
    audio.onerror = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("audio_error"));
    };
    audio.src = url;
    audio.load();
  });
}

async function preloadAudioUrl(
  url: string | null,
  timeoutMs: number
): Promise<{
  src: string | null;
  mode: "blob" | "stream" | "none" | "failed";
  revokeUrl: string | null;
}> {
  if (!url) {
    return { src: null, mode: "none", revokeUrl: null };
  }
  const ctrl = new AbortController();
  const fetchTimer = window.setTimeout(() => ctrl.abort(), Math.min(timeoutMs, 4500));
  try {
    const resp = await fetch(url, { mode: "cors", signal: ctrl.signal });
    window.clearTimeout(fetchTimer);
    if (resp.ok) {
      const blob = await resp.blob();
      if (blob.size > 1024) {
        const objUrl = URL.createObjectURL(blob);
        return { src: objUrl, mode: "blob", revokeUrl: objUrl };
      }
    }
  } catch {
    window.clearTimeout(fetchTimer);
  }
  try {
    const streamUrl = await preloadAudioViaElement(url, timeoutMs);
    return { src: streamUrl, mode: "stream", revokeUrl: null };
  } catch {
    return { src: null, mode: "failed", revokeUrl: null };
  }
}

interface ResolvedApiRecord {
  id: string;
  url: string | null;
  source: string;
  matchType: string | null;
  albumName: string | null;
}

async function resolveOnePreview(
  card: GameCard,
  timeoutMs: number
): Promise<ResolvedApiRecord | null> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch("/api/resolve-previews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ id: card.id, title: card.title, artist: card.artist }],
      }),
      signal: ctrl.signal,
    });
    window.clearTimeout(timer);
    if (!resp.ok) return null;
    const json = (await resp.json()) as { resolved?: Record<string, ResolvedApiRecord> };
    return json.resolved?.[card.id] || null;
  } catch {
    window.clearTimeout(timer);
    return null;
  }
}

export function releasePreloadedAssets(report: PreloadReport | null): void {
  if (!report) return;
  for (const asset of Object.values(report.assets)) {
    if (asset.audioRevokeUrl) {
      URL.revokeObjectURL(asset.audioRevokeUrl);
    }
  }
}

/**
 * Strictly spoiler-free preload progress:
 * Never exposes song titles, resource types, or audio counts before reveal.
 */
export interface PreloadProgress {
  percent: number;
  stageText: string;
}

function stageTextForPercent(percent: number): string {
  if (percent >= 100) return "全部资源已就绪";
  if (percent >= 85) return "封包即将就绪…";
  if (percent >= 55) return "正在同步音频与封套…";
  if (percent >= 25) return "正在校准轨道信号…";
  return "正在准备卡包…";
}

/**
 * Hard Preload Gate:
 * 1. Resolves missing previews for ALL songs (N/R/SR/SSR/UR) via local official API cache.
 * 2. Concurrently decodes ALL covers and buffers ALL available previews.
 * 3. Never leaks song names or preview counts during loading.
 */
export async function runPreloadGate(
  pending: PendingReveal,
  catalog: GameCatalog,
  params: GameplayParams,
  _autoPreview: boolean,
  onProgress?: (progress: PreloadProgress) => void
): Promise<PreloadReport> {
  const startedAt = performance.now();
  const uniqueCardIds = Array.from(new Set(pending.cards.map((c) => c.cardId)));
  const cards = uniqueCardIds
    .map((id) => catalog.cards[id])
    .filter((c): c is GameCard => Boolean(c));

  // Fixed weight budget regardless of how many songs have previews -> zero count spoiler!
  const totalSteps = cards.length * 2 + 1; // images + per-card preview resolve&buffer + font
  let completedSteps = 0;

  const emitProgress = () => {
    const pct = Math.min(98, Math.round((completedSteps / Math.max(1, totalSteps)) * 100));
    onProgress?.({ percent: pct, stageText: stageTextForPercent(pct) });
  };
  onProgress?.({ percent: 4, stageText: stageTextForPercent(4) });

  const assets: Record<string, PreloadedCardAsset> = {};
  for (const c of cards) {
    assets[c.id] = {
      cardId: c.id,
      coverSrc: null,
      coverMode: "fallback",
      coverFallbackReason: "pending",
      audioSrc: null,
      audioMode: "none",
      audioRevokeUrl: null,
    };
  }

  const cfg = params.preload_gate;
  const totalBudgetMs =
    pending.count === 1 ? cfg.total_timeout_single_ms : cfg.total_timeout_ten_ms;

  const fontTask = (async () => {
    try {
      if (typeof document !== "undefined" && document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((r) => window.setTimeout(r, cfg.font_timeout_ms)),
        ]);
      }
    } finally {
      completedSteps += 1;
      emitProgress();
    }
  })();

  const imageTasks = cards.map(async (card) => {
    const res = await preloadCardImage(card, cfg.image_timeout_ms);
    assets[card.id].coverSrc = res.src;
    assets[card.id].coverMode = res.mode;
    assets[card.id].coverFallbackReason = res.reason;
    completedSteps += 1;
    emitProgress();
  });

  // Prioritize cover images on mobile networks so concurrent .m4a audio downloads don't starve large PNG covers
  const imagesAll = Promise.allSettled(imageTasks);
  await Promise.race([
    imagesAll,
    new Promise<void>((r) => window.setTimeout(r, Math.min(4000, totalBudgetMs))),
  ]);

  // Per-card parallel preview resolution + audio buffering: fast hits buffer immediately!
  const audioTasks = cards.map(async (card) => {
    let url = card.preview?.[0] || null;
    const needsLookup = !url || card.preview?.[1] === "deezer";
    if (needsLookup && import.meta.env.DEV) {
      const rec = await resolveOnePreview(card, 5200);
      if (rec?.url) {
        url = rec.url;
        card.preview = [rec.url, rec.source, rec.matchType || "exact", rec.albumName];
      }
    }
    if (!url) {
      assets[card.id].audioMode = "none";
      completedSteps += 1;
      emitProgress();
      return;
    }
    const res = await preloadAudioUrl(url, Math.min(cfg.audio_timeout_ms, 5000));
    assets[card.id].audioSrc = res.src;
    assets[card.id].audioMode = res.mode;
    assets[card.id].audioRevokeUrl = res.revokeUrl;
    completedSteps += 1;
    emitProgress();
  });

  const allWork = Promise.allSettled([fontTask, imagesAll, ...audioTasks]);
  let timedOut = false;
  const remainingBudgetMs = Math.max(0, totalBudgetMs - (performance.now() - startedAt));
  await Promise.race([
    allWork,
    new Promise<void>((resolve) => {
      window.setTimeout(() => {
        timedOut = true;
        resolve();
      }, remainingBudgetMs);
    }),
  ]);

  const elapsed = performance.now() - startedAt;
  if (elapsed < cfg.min_display_ms) {
    await new Promise((r) => window.setTimeout(r, cfg.min_display_ms - elapsed));
  }

  let imageFallbacks = 0;
  let audioReady = 0;
  let audioFailed = 0;
  for (const a of Object.values(assets)) {
    if (a.coverMode === "fallback") imageFallbacks += 1;
    if (a.audioMode === "blob" || a.audioMode === "stream") audioReady += 1;
    if (a.audioMode === "failed") audioFailed += 1;
  }

  onProgress?.({ percent: 100, stageText: "全部资源已就绪" });

  return {
    durationMs: Math.round(performance.now() - startedAt),
    totalItems: totalSteps,
    settledItems: totalSteps,
    imageFallbacks,
    audioReady,
    audioFailed,
    timedOut,
    assets,
  };
}
