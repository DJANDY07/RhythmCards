import type { GameplayParams, ResourceKey, SaveState } from "../types";
import { ALL_RESOURCE_KEYS, createEmptyResources } from "./economy";
import { createRngState } from "./rng";

export const SAVE_STORAGE_KEY = "rhythmcards_save_v1";

export function createInitialSave(
  seed: number,
  params: GameplayParams,
  nowMs: number = Date.now()
): SaveState {
  const resources = createEmptyResources(params.credit_recovery.initial_credits);
  // Starter sample of varied draw resources so the player can immediately feel them
  resources.sr_ticket = 1;
  resources.radar = 1;

  return {
    saveVersion: 1,
    paramsVersion: params.params_version,
    rng: createRngState(seed),
    resources,
    lastRecoveryAt: nowMs,
    recoveryRemainderSec: 0,
    level: 1,
    xp: 0,
    pityR: 0,
    pitySsr: 0,
    owned: {},
    claimedCollectionTiers: [],
    claimedAchievements: [],
    redeemedSongIds: [],
    pendingReveal: null,
    stats: {
      totalDraws: 0,
      singlePulls: 0,
      tenPulls: 0,
      boostersUsed: 0,
      shopExchanges: 0,
      codesShared: 0,
      codesRedeemed: 0,
      previewsPlayed: 0,
      uniquePreviewsPlayed: [],
      uniqueDetailsViewed: [],
      funEventsTriggered: [],
    },
    settings: {
      autoPreview: true,
      previewDurationSec: 15,
      stopSkipOnSsr: true,
      reducedMotion: false,
      sfxMuted: false,
      bgmEnabled: true,
      bgmVolume: 0.22,
      bgmLoungeFx: true,
      hasSeenGuide: false,
    },
  };
}

/**
 * Normalizes a persisted or imported SaveState to safely fill any newer fields
 * (such as bgmEnabled, bgmVolume, redeemedSongIds, codesShared/codesRedeemed).
 */
export function normalizeSaveState(
  raw: unknown,
  params: GameplayParams,
  nowMs: number = Date.now()
): SaveState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<SaveState>;
  if (obj.saveVersion !== 1 || !obj.rng || !obj.resources || !obj.owned || typeof obj.owned !== "object") {
    return null;
  }
  const rng = obj.rng;
  if (
    typeof rng.a !== "number" ||
    typeof rng.b !== "number" ||
    typeof rng.c !== "number" ||
    typeof rng.d !== "number"
  ) {
    return null;
  }

  const normalizedResources = createEmptyResources(0);
  for (const key of ALL_RESOURCE_KEYS) {
    const val = (obj.resources as Partial<Record<ResourceKey, unknown>>)[key];
    normalizedResources[key] = typeof val === "number" && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  }

  const rawSettings = obj.settings || ({} as Partial<SaveState["settings"]>);
  const rawStats = obj.stats || ({} as Partial<SaveState["stats"]>);

  return {
    saveVersion: 1,
    paramsVersion: typeof obj.paramsVersion === "string" ? obj.paramsVersion : params.params_version,
    rng: { a: rng.a >>> 0, b: rng.b >>> 0, c: rng.c >>> 0, d: rng.d >>> 0 },
    resources: normalizedResources,
    lastRecoveryAt: typeof obj.lastRecoveryAt === "number" ? obj.lastRecoveryAt : nowMs,
    recoveryRemainderSec: typeof obj.recoveryRemainderSec === "number" ? obj.recoveryRemainderSec : 0,
    level: typeof obj.level === "number" && obj.level >= 1 ? Math.min(params.leveling.max_level, Math.floor(obj.level)) : 1,
    xp: typeof obj.xp === "number" && obj.xp >= 0 ? Math.floor(obj.xp) : 0,
    pityR: typeof obj.pityR === "number" && obj.pityR >= 0 ? Math.floor(obj.pityR) : 0,
    pitySsr: typeof obj.pitySsr === "number" && obj.pitySsr >= 0 ? Math.floor(obj.pitySsr) : 0,
    owned: obj.owned,
    claimedCollectionTiers: Array.isArray(obj.claimedCollectionTiers) ? obj.claimedCollectionTiers : [],
    claimedAchievements: Array.isArray(obj.claimedAchievements) ? obj.claimedAchievements : [],
    redeemedSongIds: Array.isArray(obj.redeemedSongIds) ? obj.redeemedSongIds : [],
    pendingReveal: obj.pendingReveal ?? null,
    stats: {
      totalDraws: Number(rawStats.totalDraws) || 0,
      singlePulls: Number(rawStats.singlePulls) || 0,
      tenPulls: Number(rawStats.tenPulls) || 0,
      boostersUsed: Number(rawStats.boostersUsed) || 0,
      shopExchanges: Number(rawStats.shopExchanges) || 0,
      codesShared: Number(rawStats.codesShared) || 0,
      codesRedeemed: Number(rawStats.codesRedeemed) || 0,
      previewsPlayed: Number(rawStats.previewsPlayed) || 0,
      uniquePreviewsPlayed: Array.isArray(rawStats.uniquePreviewsPlayed) ? rawStats.uniquePreviewsPlayed : [],
      uniqueDetailsViewed: Array.isArray(rawStats.uniqueDetailsViewed) ? rawStats.uniqueDetailsViewed : [],
      funEventsTriggered: Array.isArray(rawStats.funEventsTriggered) ? rawStats.funEventsTriggered : [],
    },
    settings: {
      autoPreview: rawSettings.autoPreview ?? true,
      previewDurationSec: rawSettings.previewDurationSec === 30 ? 30 : 15,
      stopSkipOnSsr: rawSettings.stopSkipOnSsr ?? true,
      reducedMotion: rawSettings.reducedMotion ?? false,
      sfxMuted: rawSettings.sfxMuted ?? false,
      bgmEnabled: rawSettings.bgmEnabled ?? true,
      bgmVolume:
        typeof rawSettings.bgmVolume === "number" && Number.isFinite(rawSettings.bgmVolume)
          ? Math.max(0.05, Math.min(0.85, rawSettings.bgmVolume))
          : 0.22,
      bgmLoungeFx: rawSettings.bgmLoungeFx ?? true,
      hasSeenGuide:
        typeof rawSettings.hasSeenGuide === "boolean"
          ? rawSettings.hasSeenGuide
          : Number(rawStats.totalDraws) > 0,
    },
  };
}

export function exportSaveToJson(save: SaveState): string {
  return JSON.stringify(save, null, 2);
}

export function importSaveFromJson(
  rawText: string,
  params: GameplayParams,
  nowMs: number = Date.now()
): SaveState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("存档文件不是有效的 JSON 格式");
  }
  const normalized = normalizeSaveState(parsed, params, nowMs);
  if (!normalized) {
    throw new Error("存档结构不匹配或版本不受支持（需要 saveVersion = 1）");
  }
  return normalized;
}

export function loadSaveFromStorage(params: GameplayParams, nowMs: number = Date.now()): SaveState {
  try {
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (raw) {
      const normalized = normalizeSaveState(JSON.parse(raw), params, nowMs);
      if (normalized) return normalized;
    }
  } catch {
    // Fall back to fresh save if corrupted
  }
  const seed = (nowMs ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  const fresh = createInitialSave(seed, params, nowMs);
  persistSaveToStorage(fresh);
  return fresh;
}

export function persistSaveToStorage(save: SaveState): void {
  try {
    window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}
