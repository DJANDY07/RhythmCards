import type {
  AchievementDef,
  FamilyId,
  GameAchievements,
  GameCatalog,
  GameCollections,
  GameId,
  ResourcesMap,
  SaveState,
  Tier,
} from "../types";
import { countClaimableCollectionTiers } from "./collections";
import { getVisibleOwned } from "./drawEngine";
import { addResources } from "./economy";

const TIER_RANK: Record<Tier, number> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
const ALL_GAMES: readonly GameId[] = ["iidx", "maimai_dx", "arcaea", "phigros"];
const ALL_FAMILIES: readonly FamilyId[] = ["challenge", "quirk", "popularity"];

export interface AchievementProgress {
  def: AchievementDef;
  current: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  claimable: boolean;
}

interface EvalContext {
  visibleIds: string[];
  visibleOwnedSet: Set<string>;
  ownedByTier: Record<Tier, number>;
  ownedByGame: Record<GameId, number>;
  maxTierByGame: Record<GameId, number>;
  ownedByFamilyMinTier: Record<FamilyId, Record<Tier, number>>;
  completedCollectionTiers: number;
  sameTitlePairsCompleted: number;
  eraSpan: number;
  bpmGteCache: Map<number, number>;
  bpmRatioGteCache: Map<number, number>;
  funEvents: Set<string>;
  stats: SaveState["stats"];
  catalog: GameCatalog;
}

function buildEvalContext(
  save: SaveState,
  catalog: GameCatalog,
  collections: GameCollections,
  achievements: GameAchievements
): EvalContext {
  const visibleOwned = getVisibleOwned(save);
  const visibleIds = Object.keys(visibleOwned);
  const visibleOwnedSet = new Set(visibleIds);

  const ownedByTier: Record<Tier, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
  const ownedByGame: Record<GameId, number> = { iidx: 0, maimai_dx: 0, arcaea: 0, phigros: 0 };
  const maxTierByGame: Record<GameId, number> = { iidx: -1, maimai_dx: -1, arcaea: -1, phigros: -1 };
  const ownedByFamilyMinTier: Record<FamilyId, Record<Tier, number>> = {
    challenge: { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 },
    quirk: { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 },
    popularity: { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 },
  };

  let minEra = Infinity;
  let maxEra = -Infinity;

  for (const wid of visibleIds) {
    const card = catalog.cards[wid];
    if (!card) continue;
    const rank = TIER_RANK[card.tier];
    ownedByTier[card.tier] += 1;

    for (const g of card.games) {
      ownedByGame[g] += 1;
      if (rank > maxTierByGame[g]) {
        maxTierByGame[g] = rank;
      }
    }

    const fam = card.primary?.[0];
    if (fam && ownedByFamilyMinTier[fam]) {
      for (const t of ["N", "R", "SR", "SSR", "UR"] as const) {
        if (rank >= TIER_RANK[t]) {
          ownedByFamilyMinTier[fam][t] += 1;
        }
      }
    }

    if (typeof card.eraYear === "number" && Number.isFinite(card.eraYear)) {
      if (card.eraYear < minEra) minEra = card.eraYear;
      if (card.eraYear > maxEra) maxEra = card.eraYear;
    }
  }

  let sameTitlePairsCompleted = 0;
  for (const group of achievements.sameTitleGroups) {
    let ownedInGroup = 0;
    for (const wid of group) {
      if (visibleOwnedSet.has(wid)) {
        ownedInGroup += 1;
        if (ownedInGroup >= 2) {
          sameTitlePairsCompleted += 1;
          break;
        }
      }
    }
  }

  const { completedTotal } = countClaimableCollectionTiers(save, collections);

  // Mask fun events from an unfinished pendingReveal so achievements never spoil an unrevealed pull
  let funEvents = new Set(save.stats.funEventsTriggered);
  if (save.pendingReveal && save.pendingReveal.revealedCount < save.pendingReveal.count) {
    const masked = new Set(save.stats.funEventsTriggered);
    for (const ev of save.pendingReveal.funEvents) {
      masked.delete(ev);
    }
    funEvents = masked;
  }

  return {
    visibleIds,
    visibleOwnedSet,
    ownedByTier,
    ownedByGame,
    maxTierByGame,
    ownedByFamilyMinTier,
    completedCollectionTiers: completedTotal,
    sameTitlePairsCompleted,
    eraSpan: maxEra >= minEra && Number.isFinite(minEra) ? maxEra - minEra : 0,
    bpmGteCache: new Map(),
    bpmRatioGteCache: new Map(),
    funEvents,
    stats: save.stats,
    catalog,
  };
}

function evaluateRule(rule: Record<string, unknown>, ctx: EvalContext): { current: number; target: number } {
  const type = String(rule.type || "");

  if (type === "unique_owned") {
    return { current: ctx.visibleIds.length, target: Number(rule.target || 1) };
  }
  if (type === "tier_owned") {
    const tier = rule.tier as Tier;
    return { current: ctx.ownedByTier[tier] || 0, target: Number(rule.target || 1) };
  }
  if (type === "event") {
    const ev = String(rule.event || "");
    return { current: ctx.funEvents.has(ev) ? 1 : 0, target: 1 };
  }
  if (type === "game_owned") {
    const game = rule.game as GameId;
    return { current: ctx.ownedByGame[game] || 0, target: Number(rule.target || 1) };
  }
  if (type === "all_games_min_tier") {
    const minTier = String(rule.min_tier || "ANY");
    const minRank = minTier === "ANY" ? 0 : TIER_RANK[minTier as Tier] ?? 0;
    let count = 0;
    for (const g of ALL_GAMES) {
      if (ctx.maxTierByGame[g] >= minRank) count += 1;
    }
    return { current: count, target: ALL_GAMES.length };
  }
  if (type === "family_min_tier_owned") {
    const family = rule.family as FamilyId;
    const minTier = (rule.min_tier as Tier) || "SR";
    return {
      current: ctx.ownedByFamilyMinTier[family]?.[minTier] || 0,
      target: Number(rule.target || 1),
    };
  }
  if (type === "all_families_ur") {
    let count = 0;
    for (const fam of ALL_FAMILIES) {
      if ((ctx.ownedByFamilyMinTier[fam]?.UR || 0) >= 1) count += 1;
    }
    return { current: count, target: ALL_FAMILIES.length };
  }
  if (type === "bpm_gte_owned") {
    const threshold = Number(rule.bpm || 300);
    let count = ctx.bpmGteCache.get(threshold);
    if (count === undefined) {
      count = 0;
      for (const wid of ctx.visibleIds) {
        const card = ctx.catalog.cards[wid];
        if (!card) continue;
        const maxBpm = card.bpmRange ? Math.max(card.bpmRange[0], card.bpmRange[1]) : card.bpm;
        if (typeof maxBpm === "number" && maxBpm >= threshold) {
          count += 1;
        }
      }
      ctx.bpmGteCache.set(threshold, count);
    }
    return { current: count, target: Number(rule.target || 1) };
  }
  if (type === "bpm_ratio_gte_owned") {
    const ratio = Number(rule.ratio || 4.0);
    let count = ctx.bpmRatioGteCache.get(ratio);
    if (count === undefined) {
      count = 0;
      for (const wid of ctx.visibleIds) {
        const range = ctx.catalog.cards[wid]?.bpmRange;
        if (range && range[0] > 0 && range[1] / range[0] >= ratio) {
          count += 1;
        }
      }
      ctx.bpmRatioGteCache.set(ratio, count);
    }
    return { current: count, target: Number(rule.target || 1) };
  }
  if (type === "era_span_gte") {
    return { current: ctx.eraSpan, target: Number(rule.years || 25) };
  }
  if (type === "same_title_pairs") {
    return { current: ctx.sameTitlePairsCompleted, target: Number(rule.target || 1) };
  }
  if (type === "collection_tiers_completed") {
    return { current: ctx.completedCollectionTiers, target: Number(rule.target || 1) };
  }
  if (type === "stat_gte") {
    const statKey = String(rule.stat || "") as keyof SaveState["stats"];
    const val = ctx.stats[statKey];
    const current = Array.isArray(val) ? val.length : typeof val === "number" ? val : 0;
    return { current, target: Number(rule.target || 1) };
  }

  return { current: 0, target: 1 };
}

export function evaluateAllAchievements(
  save: SaveState,
  catalog: GameCatalog,
  collections: GameCollections,
  achievements: GameAchievements
): AchievementProgress[] {
  const ctx = buildEvalContext(save, catalog, collections, achievements);
  const claimedSet = new Set(save.claimedAchievements);

  return achievements.achievements.map((def) => {
    const { current, target } = evaluateRule(def.rule, ctx);
    const completed = current >= target;
    const claimed = claimedSet.has(def.id);
    return {
      def,
      current: Math.min(current, target),
      target,
      completed,
      claimed,
      claimable: completed && !claimed,
    };
  });
}

export function countClaimableAchievements(
  save: SaveState,
  catalog: GameCatalog,
  collections: GameCollections,
  achievements: GameAchievements
): { claimableCount: number; completedCount: number } {
  const list = evaluateAllAchievements(save, catalog, collections, achievements);
  let claimableCount = 0;
  let completedCount = 0;
  for (const item of list) {
    if (item.completed) completedCount += 1;
    if (item.claimable) claimableCount += 1;
  }
  return { claimableCount, completedCount };
}

export function claimAchievement(
  save: SaveState,
  achievementId: string,
  catalog: GameCatalog,
  collections: GameCollections,
  achievements: GameAchievements
): { save: SaveState; def: AchievementDef; rewards: Partial<ResourcesMap> } {
  if (save.claimedAchievements.includes(achievementId)) {
    throw new Error("该成就奖励已领取");
  }
  const list = evaluateAllAchievements(save, catalog, collections, achievements);
  const found = list.find((a) => a.def.id === achievementId);
  if (!found) throw new Error("未找到指定成就");
  if (!found.completed) throw new Error("尚未达成该成就条件");

  return {
    def: found.def,
    rewards: found.def.rewards,
    save: {
      ...save,
      resources: addResources(save.resources, found.def.rewards),
      claimedAchievements: [...save.claimedAchievements, achievementId],
    },
  };
}

export function claimAllAchievements(
  save: SaveState,
  catalog: GameCatalog,
  collections: GameCollections,
  achievements: GameAchievements
): { save: SaveState; claimedCount: number; totalRewards: Partial<ResourcesMap> } {
  const list = evaluateAllAchievements(save, catalog, collections, achievements);
  const claimable = list.filter((a) => a.claimable);
  if (claimable.length === 0) {
    return { save, claimedCount: 0, totalRewards: {} };
  }

  let resources = { ...save.resources };
  const totalRewards: Partial<ResourcesMap> = {};
  const nextClaimed = [...save.claimedAchievements];

  for (const item of claimable) {
    resources = addResources(resources, item.def.rewards);
    nextClaimed.push(item.def.id);
    for (const [k, v] of Object.entries(item.def.rewards) as [keyof ResourcesMap, number][]) {
      totalRewards[k] = (totalRewards[k] || 0) + v;
    }
  }

  return {
    claimedCount: claimable.length,
    totalRewards,
    save: {
      ...save,
      resources,
      claimedAchievements: nextClaimed,
    },
  };
}
