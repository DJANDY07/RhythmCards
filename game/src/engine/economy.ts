import type {
  GameplayParams,
  LevelUpRecord,
  ResourceKey,
  ResourcesMap,
  SaveState,
  Tier,
} from "../types";

export const ALL_RESOURCE_KEYS: readonly ResourceKey[] = [
  "credits",
  "shards",
  "ticket_iidx",
  "ticket_maimai_dx",
  "ticket_arcaea",
  "ticket_phigros",
  "theme_pass",
  "sr_ticket",
  "ssr_ticket",
  "ur_signal",
  "ur_selector",
  "radar",
  "lens_challenge",
  "lens_quirk",
  "lens_popularity",
];

const LENS_ROTATION: readonly ResourceKey[] = [
  "lens_challenge",
  "lens_quirk",
  "lens_popularity",
];

export function createEmptyResources(initialCredits = 0): ResourcesMap {
  return {
    credits: initialCredits,
    shards: 0,
    ticket_iidx: 0,
    ticket_maimai_dx: 0,
    ticket_arcaea: 0,
    ticket_phigros: 0,
    theme_pass: 0,
    sr_ticket: 0,
    ssr_ticket: 0,
    ur_signal: 0,
    ur_selector: 0,
    radar: 0,
    lens_challenge: 0,
    lens_quirk: 0,
    lens_popularity: 0,
  };
}

export function addResources(base: ResourcesMap, delta: Partial<ResourcesMap>): ResourcesMap {
  const next: ResourcesMap = { ...base };
  for (const [k, v] of Object.entries(delta) as [ResourceKey, number | undefined][]) {
    if (typeof v === "number" && v !== 0) {
      next[k] = (next[k] || 0) + v;
    }
  }
  return next;
}

export function xpRequiredForNextLevel(level: number, params: GameplayParams): number {
  return params.leveling.xp_formula.base + params.leveling.xp_formula.per_level * level;
}

export function computeEffectiveTierWeights(
  level: number,
  params: GameplayParams
): Record<Tier, number> {
  const clampedLv = Math.max(1, Math.min(params.leveling.max_level, level));
  const multiplier = 1 + (clampedLv - 1) * params.leveling.high_tier_weight_growth_per_level;
  const highSet = new Set<Tier>(params.leveling.high_tiers);
  const result = {} as Record<Tier, number>;
  for (const tier of params.tiers) {
    const base = params.base_tier_weights[tier];
    result[tier] = highSet.has(tier) ? base * multiplier : base;
  }
  return result;
}

export function computeRecoverySpeedBonus(uniqueOwnedCount: number, params: GameplayParams): number {
  const steps = Math.floor(uniqueOwnedCount / params.credit_recovery.collection_speed_step_songs);
  return Math.min(
    params.credit_recovery.collection_speed_max_bonus,
    steps * params.credit_recovery.collection_speed_step_bonus
  );
}

export function computeSecondsPerCredit(uniqueOwnedCount: number, params: GameplayParams): number {
  const bonus = computeRecoverySpeedBonus(uniqueOwnedCount, params);
  return params.credit_recovery.seconds_per_credit / (1 + bonus);
}

export interface RecoverySnapshot {
  credits: number;
  lastRecoveryAt: number;
  recoveryRemainderSec: number;
  secondsToNextCredit: number | null;
  secondsPerCredit: number;
  speedBonusPct: number;
}

export function computeCreditRecovery(
  save: SaveState,
  nowMs: number,
  params: GameplayParams
): RecoverySnapshot {
  const uniqueOwned = Object.keys(save.owned).length;
  const speedBonus = computeRecoverySpeedBonus(uniqueOwned, params);
  const secPerCredit = params.credit_recovery.seconds_per_credit / (1 + speedBonus);
  const cap = params.credit_recovery.natural_cap;

  if (save.resources.credits >= cap) {
    return {
      credits: save.resources.credits,
      lastRecoveryAt: nowMs,
      recoveryRemainderSec: 0,
      secondsToNextCredit: null,
      secondsPerCredit: secPerCredit,
      speedBonusPct: Math.round(speedBonus * 100),
    };
  }

  const elapsedSec = Math.max(0, (nowMs - save.lastRecoveryAt) / 1000) + save.recoveryRemainderSec;
  const gained = Math.floor(elapsedSec / secPerCredit);
  const nextCredits = Math.min(cap, save.resources.credits + gained);
  const atCap = nextCredits >= cap;
  const remainder = atCap ? 0 : elapsedSec - gained * secPerCredit;

  return {
    credits: nextCredits,
    lastRecoveryAt: nowMs,
    recoveryRemainderSec: remainder,
    secondsToNextCredit: atCap ? null : Math.max(1, Math.ceil(secPerCredit - remainder)),
    secondsPerCredit: secPerCredit,
    speedBonusPct: Math.round(speedBonus * 100),
  };
}

export function applyRecoveryToSave(
  save: SaveState,
  nowMs: number,
  params: GameplayParams
): SaveState {
  const snap = computeCreditRecovery(save, nowMs, params);
  if (
    snap.credits === save.resources.credits &&
    snap.lastRecoveryAt === save.lastRecoveryAt &&
    snap.recoveryRemainderSec === save.recoveryRemainderSec
  ) {
    return save;
  }
  return {
    ...save,
    resources: { ...save.resources, credits: snap.credits },
    lastRecoveryAt: snap.lastRecoveryAt,
    recoveryRemainderSec: snap.recoveryRemainderSec,
  };
}

export function levelRewardFor(level: number, params: GameplayParams): Partial<ResourcesMap> {
  const rew: Partial<ResourcesMap> = {};
  const cfg = params.leveling.rewards;
  const add = (k: ResourceKey, n: number) => {
    rew[k] = (rew[k] || 0) + n;
  };
  add("credits", cfg.every_level_credits);
  if (level % 3 === 0) {
    const idx = Math.floor(level / 3 - 1) % cfg.every_3_levels_rotation.length;
    add(cfg.every_3_levels_rotation[idx], 1);
  }
  if (level % 5 === 0) {
    add("sr_ticket", cfg.every_5_levels.sr_ticket);
    const lensIdx = Math.floor(level / 5 - 1) % LENS_ROTATION.length;
    add(LENS_ROTATION[lensIdx], cfg.every_5_levels.lens_rotate);
  }
  if (level % 10 === 0) {
    add("ssr_ticket", cfg.every_10_levels.ssr_ticket);
    add("radar", cfg.every_10_levels.radar);
  }
  if (level === params.leveling.max_level) {
    add("ur_signal", cfg.max_level_50.ur_signal);
    add("credits", cfg.max_level_50.credits);
  }
  return rew;
}

export function applyXpGain(
  level: number,
  xp: number,
  xpGain: number,
  params: GameplayParams
): { level: number; xp: number; levelUps: LevelUpRecord[]; totalRewards: Partial<ResourcesMap> } {
  let curLevel = level;
  let curXp = xp + xpGain;
  const maxLv = params.leveling.max_level;
  const levelUps: LevelUpRecord[] = [];
  const totalRewards: Partial<ResourcesMap> = {};

  while (curLevel < maxLv) {
    const needed = xpRequiredForNextLevel(curLevel, params);
    if (curXp < needed) break;
    curXp -= needed;
    curLevel += 1;
    const rew = levelRewardFor(curLevel, params);
    levelUps.push({ level: curLevel, rewards: rew });
    for (const [k, v] of Object.entries(rew) as [ResourceKey, number][]) {
      totalRewards[k] = (totalRewards[k] || 0) + v;
    }
  }
  if (curLevel >= maxLv) {
    curXp = 0;
  }
  return { level: curLevel, xp: curXp, levelUps, totalRewards };
}
