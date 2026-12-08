import type {
  BoosterItem,
  FamilyId,
  GameCard,
  GameCatalog,
  GameplayParams,
  PackDef,
  PendingReveal,
  PullCardResult,
  PullRequest,
  ResourceKey,
  SaveState,
  Tier,
} from "../types";
import { addResources, applyRecoveryToSave, applyXpGain, computeEffectiveTierWeights } from "./economy";
import { cloneRngState, nextUint32, weightedPickIndex } from "./rng";

const TIER_RANK: Record<Tier, number> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
const GAME_TICKET_KEY: Record<string, ResourceKey> = {
  iidx: "ticket_iidx",
  maimai_dx: "ticket_maimai_dx",
  arcaea: "ticket_arcaea",
  phigros: "ticket_phigros",
};

export function isPackUnlocked(pack: PackDef, save: SaveState, catalog: GameCatalog): boolean {
  if (pack.unlock.type === "initial") return true;
  if (pack.unlock.type === "level") return save.level >= pack.unlock.level;
  if (pack.unlock.type === "artist_owned") {
    let ownedCount = 0;
    for (const wid of Object.keys(save.owned)) {
      if (catalog.cards[wid]?.artist === pack.unlock.artist) {
        ownedCount += 1;
      }
    }
    return ownedCount >= pack.unlock.count;
  }
  return false;
}

export function groupPackByTier(pack: PackDef, cards: Record<string, GameCard>): Record<Tier, string[]> {
  const byTier: Record<Tier, string[]> = { N: [], R: [], SR: [], SSR: [], UR: [] };
  for (const id of pack.ids) {
    const card = cards[id];
    if (card) byTier[card.tier].push(id);
  }
  return byTier;
}

export function computePackProbabilities(
  pack: PackDef,
  cards: Record<string, GameCard>,
  level: number,
  params: GameplayParams,
  minTier?: Tier
): Record<Tier, number> {
  const byTier = groupPackByTier(pack, cards);
  const effWeights = computeEffectiveTierWeights(level, params);
  const minRank = minTier ? TIER_RANK[minTier] : 0;

  let activeWeights: Record<Tier, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
  let total = 0;
  for (const t of params.tiers) {
    if (TIER_RANK[t] >= minRank && byTier[t].length > 0 && effWeights[t] > 0) {
      activeWeights[t] = effWeights[t];
      total += effWeights[t];
    }
  }
  // If no cards exist at or above minTier in a themed pack, gracefully fall back to highest available tier
  if (total <= 0) {
    for (let i = params.tiers.length - 1; i >= 0; i--) {
      const t = params.tiers[i];
      if (byTier[t].length > 0) {
        activeWeights = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
        activeWeights[t] = 1;
        total = 1;
        break;
      }
    }
  }
  const probs: Record<Tier, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
  for (const t of params.tiers) {
    probs[t] = total > 0 ? activeWeights[t] / total : 0;
  }
  return probs;
}

export function getCreditCost(pack: PackDef, count: 1 | 10, params: GameplayParams): number {
  const table = params.draw_costs[pack.kind];
  return count === 10 ? table.ten : table.single;
}

export function validatePullRequest(
  save: SaveState,
  catalog: GameCatalog,
  pack: PackDef,
  req: PullRequest,
  params: GameplayParams
): { ok: true; costDelta: Partial<Record<ResourceKey, number>> } | { ok: false; reason: string } {
  if (save.pendingReveal) {
    return { ok: false, reason: "尚有未揭示完成的抽卡，请先完成当前揭示。" };
  }
  if (!isPackUnlocked(pack, save, catalog)) {
    return { ok: false, reason: "该卡包尚未解锁。" };
  }

  const costDelta: Partial<Record<ResourceKey, number>> = {};
  const spend = (key: ResourceKey, amount: number): string | null => {
    const nextNeed = Math.abs(costDelta[key] || 0) + amount;
    if ((save.resources[key] || 0) < nextNeed) {
      return `${params.resources[key].label}不足（需要 ${nextNeed}，当前 ${save.resources[key] || 0}）。`;
    }
    costDelta[key] = -nextNeed;
    return null;
  };

  if (req.payment === "credits") {
    const err = spend("credits", getCreditCost(pack, req.count, params));
    if (err) return { ok: false, reason: err };
  } else if (req.payment === "game_ticket") {
    if (req.count !== 10 || pack.kind !== "game" || !pack.game) {
      return { ok: false, reason: "机种定向券仅可用于对应机种包十连。" };
    }
    const err = spend(GAME_TICKET_KEY[pack.game], 1);
    if (err) return { ok: false, reason: err };
  } else if (req.payment === "theme_pass") {
    if (req.count !== 10 || pack.kind !== "theme") {
      return { ok: false, reason: "主题通行证仅可用于主题卡包十连。" };
    }
    const err = spend("theme_pass", 1);
    if (err) return { ok: false, reason: err };
  } else if (req.payment === "ur_signal") {
    if (req.count !== 1) {
      return { ok: false, reason: "UR 信号券为单张必出 UR 抽取。" };
    }
    const hasUr = pack.ids.some((id) => catalog.cards[id]?.tier === "UR");
    if (!hasUr) {
      return { ok: false, reason: "当前卡包不含 UR 曲目，无法使用 UR 信号券。" };
    }
    const err = spend("ur_signal", 1);
    if (err) return { ok: false, reason: err };
  }

  if (req.guaranteeTicket) {
    if (req.payment === "ur_signal") {
      return { ok: false, reason: "UR 信号券已保底 UR，无需叠加升格券。" };
    }
    const err = spend(req.guaranteeTicket, 1);
    if (err) return { ok: false, reason: err };
  }

  if (req.booster) {
    if (req.booster === "radar" && req.count !== 10) {
      return { ok: false, reason: "新曲雷达仅可附加于十连抽卡。" };
    }
    const err = spend(req.booster, 1);
    if (err) return { ok: false, reason: err };
  }

  return { ok: true, costDelta };
}

function lensFamilyOf(booster: BoosterItem | undefined): FamilyId | null {
  if (booster === "lens_challenge") return "challenge";
  if (booster === "lens_quirk") return "quirk";
  if (booster === "lens_popularity") return "popularity";
  return null;
}

function detectFunEvents(
  pack: PackDef,
  results: PullCardResult[],
  cards: Record<string, GameCard>
): string[] {
  const events: string[] = [];
  if (results.length === 1) {
    const t = results[0].tier;
    if (t === "SSR" || t === "UR") events.push("single_ssr_plus");
    return events;
  }
  const srPlusCount = results.filter((r) => TIER_RANK[r.tier] >= TIER_RANK.SR).length;
  const ssrPlusCount = results.filter((r) => TIER_RANK[r.tier] >= TIER_RANK.SSR).length;
  const hasUr = results.some((r) => r.tier === "UR");
  const hasSsr = results.some((r) => r.tier === "SSR");

  if (ssrPlusCount >= 2) events.push("ten_2_ssr_plus");
  if (srPlusCount >= 3) events.push("ten_3_sr_plus");
  if (hasUr && hasSsr) events.push("ten_ur_and_ssr");
  if (results.every((r) => r.isNew)) events.push("ten_all_new");

  for (let i = 1; i < results.length; i++) {
    if (TIER_RANK[results[i - 1].tier] >= TIER_RANK.SR && TIER_RANK[results[i].tier] >= TIER_RANK.SR) {
      events.push("ten_consecutive_sr_plus");
      break;
    }
  }

  const seenGames = new Set<string>();
  for (const r of results) {
    for (const g of cards[r.cardId]?.games || []) seenGames.add(g);
  }
  if (seenGames.size >= 4) events.push("ten_all_4_games");

  if (pack.id === "all") {
    let streak = 1;
    let prevGame = cards[results[0].cardId]?.games[0] || "";
    for (let i = 1; i < results.length; i++) {
      const g = cards[results[i].cardId]?.games[0] || "";
      if (g && g === prevGame) {
        streak += 1;
        if (streak >= 4) {
          events.push("all_pack_4_same_game_streak");
          break;
        }
      } else {
        prevGame = g;
        streak = 1;
      }
    }
  }

  let asc = 1;
  let desc = 1;
  let hasHot = false;
  let hasCold = false;
  for (let i = 0; i < results.length; i++) {
    const bpm = cards[results[i].cardId]?.bpm;
    if (typeof bpm === "number") {
      if (bpm >= 220) hasHot = true;
      if (bpm <= 100) hasCold = true;
    }
    if (i > 0) {
      const prev = cards[results[i - 1].cardId]?.bpm;
      if (typeof bpm === "number" && typeof prev === "number") {
        if (bpm > prev) {
          asc += 1;
          desc = 1;
        } else if (bpm < prev) {
          desc += 1;
          asc = 1;
        } else {
          asc = 1;
          desc = 1;
        }
        if (asc >= 5 && !events.includes("ten_bpm_asc_5")) events.push("ten_bpm_asc_5");
        if (desc >= 5 && !events.includes("ten_bpm_desc_5")) events.push("ten_bpm_desc_5");
      } else {
        asc = 1;
        desc = 1;
      }
    }
  }
  if (hasHot && hasCold) events.push("ten_bpm_ice_fire");

  return events;
}

export function executePull(
  rawSave: SaveState,
  catalog: GameCatalog,
  pack: PackDef,
  req: PullRequest,
  params: GameplayParams,
  nowMs: number
): { save: SaveState; pending: PendingReveal } {
  const recovered = applyRecoveryToSave(rawSave, nowMs, params);
  const check = validatePullRequest(recovered, catalog, pack, req, params);
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const rng = cloneRngState(recovered.rng);
  const byTier = groupPackByTier(pack, catalog.cards);
  const ownedMap: Record<string, { count: number; firstAt: number; firstPackId: string }> = {
    ...recovered.owned,
  };
  let pityR = recovered.pityR;
  let pitySsr = recovered.pitySsr;
  const lensFamily = lensFamilyOf(req.booster);
  const unownedMult =
    req.booster === "radar"
      ? params.protection.radar_unowned_weight_multiplier
      : params.protection.unowned_weight_multiplier;
  const lensMult = params.protection.lens_family_weight_multiplier;

  let guaranteeUsed = false;
  const results: PullCardResult[] = [];
  let totalXpGained = 0;
  let totalShardsGained = 0;

  for (let slot = 0; slot < req.count; slot++) {
    const isLastSlot = slot === req.count - 1;
    let forcedMinTier: Tier | undefined;
    let triggeredPity: PullCardResult["triggeredPity"] = null;

    if (req.payment === "ur_signal") {
      forcedMinTier = "UR";
      triggeredPity = "UR_SIGNAL";
    } else if (pitySsr + 1 >= params.pity.ssr_plus_every) {
      forcedMinTier = "SSR";
      triggeredPity = "SSR+";
    } else if (req.guaranteeTicket === "ssr_ticket" && isLastSlot && !guaranteeUsed) {
      forcedMinTier = "SSR";
      triggeredPity = "SSR_TICKET";
    } else if (req.guaranteeTicket === "sr_ticket" && isLastSlot && !guaranteeUsed) {
      forcedMinTier = "SR";
      triggeredPity = "SR_TICKET";
    } else if (pityR + 1 >= params.pity.r_plus_every) {
      forcedMinTier = "R";
      triggeredPity = "R+";
    }

    const probs = computePackProbabilities(pack, catalog.cards, recovered.level, params, forcedMinTier);
    const tierWeights = params.tiers.map((t) => probs[t]);
    const tier = params.tiers[weightedPickIndex(rng, tierWeights)];
    const candidates = byTier[tier];

    const isHighTier = TIER_RANK[tier] >= TIER_RANK.SR;
    const cardWeights = candidates.map((cid) => {
      let w = ownedMap[cid] ? 1.0 : unownedMult;
      if (lensFamily && isHighTier && catalog.cards[cid].primary?.[0] === lensFamily) {
        w *= lensMult;
      }
      return w;
    });
    const cardId = candidates[weightedPickIndex(rng, cardWeights)];

    // Update shared pity counters
    if (TIER_RANK[tier] >= TIER_RANK.SSR) {
      pitySsr = 0;
      pityR = 0;
    } else if (TIER_RANK[tier] >= TIER_RANK.R) {
      pityR = 0;
      pitySsr += 1;
    } else {
      pityR += 1;
      pitySsr += 1;
    }

    // Track whether the attached guarantee ticket was already satisfied earlier in a 10-pull
    if (
      (req.guaranteeTicket === "ssr_ticket" && TIER_RANK[tier] >= TIER_RANK.SSR) ||
      (req.guaranteeTicket === "sr_ticket" && TIER_RANK[tier] >= TIER_RANK.SR)
    ) {
      guaranteeUsed = true;
    }

    const existing = ownedMap[cardId];
    const isNew = !existing;
    const copyNumber = existing ? existing.count + 1 : 1;
    ownedMap[cardId] = existing
      ? { ...existing, count: copyNumber }
      : { count: 1, firstAt: nowMs, firstPackId: pack.id };

    const shardsGained = isNew ? 0 : params.shards.duplicate_yield[tier];
    const baseXp = params.leveling.xp_by_tier[tier];
    const xpGained = isNew ? Math.round(baseXp * params.leveling.new_card_xp_multiplier) : baseXp;
    totalShardsGained += shardsGained;
    totalXpGained += xpGained;

    results.push({
      orderIndex: slot,
      cardId,
      tier,
      isNew,
      copyNumber,
      shardsGained,
      xpGained,
      triggeredPity,
    });
  }

  // Strictly keep draw order! Compute honest omen without spoiling card position.
  const omen: PendingReveal["omen"] = results.some((r) => r.tier === "UR")
    ? "UR"
    : results.some((r) => r.tier === "SSR")
      ? "SSR"
      : "NONE";

  const xpResult = applyXpGain(recovered.level, recovered.xp, totalXpGained, params);
  let nextResources = addResources(recovered.resources, check.costDelta);
  nextResources = addResources(nextResources, { shards: totalShardsGained });
  nextResources = addResources(nextResources, xpResult.totalRewards);

  const funEvents = detectFunEvents(pack, results, catalog.cards);
  const mergedFunEvents = Array.from(new Set([...recovered.stats.funEventsTriggered, ...funEvents]));
  const usedBoosterOrTicket =
    req.payment !== "credits" || Boolean(req.guaranteeTicket) || Boolean(req.booster);

  const pullId = `pull_${nowMs}_${nextUint32(rng).toString(16)}`;
  const pending: PendingReveal = {
    pullId,
    packId: pack.id,
    packName: pack.name,
    count: req.count,
    createdAt: nowMs,
    omen,
    cards: results,
    revealedCount: 0,
    xpBefore: { level: recovered.level, xp: recovered.xp },
    xpAfter: { level: xpResult.level, xp: xpResult.xp },
    totalXpGained,
    totalShardsGained,
    levelUps: xpResult.levelUps,
    funEvents,
    isSettled: false,
  };

  const nextSave: SaveState = {
    ...recovered,
    rng,
    resources: nextResources,
    level: xpResult.level,
    xp: xpResult.xp,
    pityR,
    pitySsr,
    owned: ownedMap,
    pendingReveal: pending,
    stats: {
      ...recovered.stats,
      totalDraws: recovered.stats.totalDraws + req.count,
      singlePulls: recovered.stats.singlePulls + (req.count === 1 ? 1 : 0),
      tenPulls: recovered.stats.tenPulls + (req.count === 10 ? 1 : 0),
      boostersUsed: recovered.stats.boostersUsed + (usedBoosterOrTicket ? 1 : 0),
      funEventsTriggered: mergedFunEvents,
    },
  };

  return { save: nextSave, pending };
}

export function advanceRevealProgress(save: SaveState, nextRevealedCount: number): SaveState {
  if (!save.pendingReveal) return save;
  const clamped = Math.max(
    save.pendingReveal.revealedCount,
    Math.min(save.pendingReveal.count, nextRevealedCount)
  );
  return {
    ...save,
    pendingReveal: {
      ...save.pendingReveal,
      revealedCount: clamped,
    },
  };
}

export function completePendingReveal(save: SaveState): SaveState {
  if (!save.pendingReveal) return save;
  return {
    ...save,
    pendingReveal: null,
  };
}

/**
 * Returns the player's owned map with not-yet-revealed cards in `pendingReveal`
 * masked out so the binder/HUD never spoils unflipped cards.
 */
export function getVisibleOwned(
  save: SaveState
): Record<string, { count: number; firstAt: number; firstPackId: string }> {
  const pending = save.pendingReveal;
  if (!pending || pending.revealedCount >= pending.count) {
    return save.owned;
  }
  const hiddenCounts: Record<string, number> = {};
  for (let i = pending.revealedCount; i < pending.cards.length; i++) {
    const cid = pending.cards[i].cardId;
    hiddenCounts[cid] = (hiddenCounts[cid] || 0) + 1;
  }
  const visible: Record<string, { count: number; firstAt: number; firstPackId: string }> = {};
  for (const [cid, entry] of Object.entries(save.owned)) {
    const rem = entry.count - (hiddenCounts[cid] || 0);
    if (rem > 0) {
      visible[cid] = { ...entry, count: rem };
    }
  }
  return visible;
}

export function normalizeRevealBpm(bpm: number | null, params: GameplayParams): number {
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm <= 0) {
    return params.reveal_timing.bpm_fallback;
  }
  let v = bpm;
  while (v > params.reveal_timing.bpm_max_norm) v /= 2;
  while (v < params.reveal_timing.bpm_min_norm) v *= 2;
  return Math.round(v * 10) / 10;
}
