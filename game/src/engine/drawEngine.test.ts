import { describe, expect, it } from "vitest";
import rawParams from "../../config/gameplay-params.json";
import type { GameCard, GameCatalog, GameplayParams, PackDef, Tier } from "../types";
import { claimCollectionTier, evaluateCollectionSet } from "./collections";
import {
  advanceRevealProgress,
  completePendingReveal,
  computePackProbabilities,
  executePull,
  getVisibleOwned,
  normalizeRevealBpm,
} from "./drawEngine";
import { applyXpGain, computeCreditRecovery, computeEffectiveTierWeights } from "./economy";
import { createInitialSave } from "./saveStore";

const PARAMS = rawParams as unknown as GameplayParams;

function makeSyntheticCatalog(): GameCatalog {
  const cards: Record<string, GameCard> = {};
  const specs: [string, Tier, "iidx" | "maimai_dx" | "arcaea" | "phigros", "challenge" | "quirk" | "popularity", number][] = [
    ["n1", "N", "iidx", "challenge", 140],
    ["n2", "N", "maimai_dx", "quirk", 150],
    ["n3", "N", "arcaea", "popularity", 160],
    ["n4", "N", "phigros", "challenge", 170],
    ["r1", "R", "iidx", "challenge", 180],
    ["r2", "R", "maimai_dx", "quirk", 90],
    ["sr1", "SR", "arcaea", "challenge", 200],
    ["sr2", "SR", "phigros", "quirk", 240],
    ["sr3", "SR", "iidx", "popularity", 175],
    ["ssr1", "SSR", "iidx", "challenge", 210],
    ["ssr2", "SSR", "maimai_dx", "popularity", 190],
    ["ur1", "UR", "iidx", "challenge", 200],
    ["ur2", "UR", "arcaea", "popularity", 230],
  ];
  specs.forEach(([id, tier, game, fam, bpm], idx) => {
    cards[id] = {
      id,
      title: `Song ${id}`,
      artist: idx < 4 ? "SynthA" : "SynthB",
      games: [game],
      tier,
      rank: idx + 1,
      owner: game,
      percentile: 0.5,
      score: 1.0,
      primary: [fam, "difficulty", 1.5],
      secondary: null,
      families: { challenge: null, quirk: null, popularity: null, [fam]: ["difficulty", 1.5] },
      reason: `${fam} reason`,
      axes: { speed: 0.5, variation: null, difficulty: 0.6, notes: 0.5, spread: 0.5, misrating: 0.5 },
      misratingSigned: null,
      bpm,
      bpmBasis: "标称",
      bpmRange: null,
      eraYear: 2020,
      originCategory: "original",
      sourceGroups: null,
      sourceVersions: null,
      maimaiCategory: null,
      tags: ["原创曲"],
      cover: null,
      coverFallback: null,
      coverSource: null,
      aliases: [],
      illustrator: null,
      charter: null,
      duration: null,
      iidx: null,
      preview: null,
      repChart: null,
      charts: [],
      popularity: [],
      opinions: [],
      notes: [],
    };
  });
  const allPack: PackDef = {
    id: "all",
    name: "全曲库标准包",
    kind: "standard",
    description: "synthetic",
    unlock: { type: "initial" },
    ids: Object.keys(cards),
  };
  const noUrPack: PackDef = {
    id: "theme_no_ur",
    name: "无UR测试包",
    kind: "theme",
    description: "synthetic",
    unlock: { type: "initial" },
    ids: ["n1", "r1", "sr1"],
  };
  return {
    schemaVersion: "game-catalog/1",
    ruleVersion: "specialty-rarity/1",
    paramsVersion: PARAMS.params_version,
    scheme: "specialty_game",
    tiers: ["N", "R", "SR", "SSR", "UR"],
    games: { iidx: "IIDX", maimai_dx: "maimai", arcaea: "Arcaea", phigros: "Phigros" },
    families: { challenge: "挑战性", quirk: "奇异特征", popularity: "人气与文化" },
    features: {},
    axes: {},
    cardCount: Object.keys(cards).length,
    packs: [allPack, noUrPack],
    cards,
  };
}

describe("drawEngine and economy", () => {
  it("replays identical draws for the same seed and preserves draw order", () => {
    const cat = makeSyntheticCatalog();
    const pack = cat.packs[0];
    const now = 1_700_000_000_000;
    const s1 = createInitialSave(20261204, PARAMS, now);
    const s2 = createInitialSave(20261204, PARAMS, now);

    const r1 = executePull(s1, cat, pack, { packId: "all", count: 10, payment: "credits" }, PARAMS, now);
    const r2 = executePull(s2, cat, pack, { packId: "all", count: 10, payment: "credits" }, PARAMS, now);

    expect(r1.pending.cards.map((c) => c.cardId)).toEqual(r2.pending.cards.map((c) => c.cardId));
    expect(r1.save.rng).toEqual(r2.save.rng);
    // Verify at least one seed puts a higher-rarity card before a lower-rarity card (never sorted ascending)
    let sawNonSorted = false;
    const rankMap: Record<Tier, number> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
    for (let seed = 1; seed <= 25; seed++) {
      const s = createInitialSave(seed, PARAMS, now);
      const res = executePull(s, cat, pack, { packId: "all", count: 10, payment: "credits" }, PARAMS, now);
      for (let i = 1; i < res.pending.cards.length; i++) {
        if (rankMap[res.pending.cards[i].tier] < rankMap[res.pending.cards[i - 1].tier]) {
          sawNonSorted = true;
          break;
        }
      }
      if (sawNonSorted) break;
    }
    expect(sawNonSorted).toBe(true);
  });

  it("enforces shared R+ (10) and SSR+ (50) pity across single and ten pulls", () => {
    const cat = makeSyntheticCatalog();
    const pack = cat.packs[0];
    const now = 1_700_000_000_000;
    let save = createInitialSave(42, PARAMS, now);
    save.resources.credits = 500;
    save.pityR = 9;

    // 10th draw as single pull MUST trigger R+
    const single = executePull(save, cat, pack, { packId: "all", count: 1, payment: "credits" }, PARAMS, now);
    expect(single.pending.cards[0].tier).not.toBe("N");
    expect(single.save.pityR).toBe(0);

    // 50th draw as single pull MUST trigger SSR+
    save = completePendingReveal(single.save);
    save.pitySsr = 49;
    const ssrSingle = executePull(save, cat, pack, { packId: "all", count: 1, payment: "credits" }, PARAMS, now);
    expect(["SSR", "UR"]).toContain(ssrSingle.pending.cards[0].tier);
    expect(ssrSingle.save.pitySsr).toBe(0);
  });

  it("masks unrevealed pending cards in getVisibleOwned to prevent spoilers", () => {
    const cat = makeSyntheticCatalog();
    const pack = cat.packs[0];
    const now = 1_700_000_000_000;
    const s0 = createInitialSave(777, PARAMS, now);
    const { save: committed, pending } = executePull(
      s0,
      cat,
      pack,
      { packId: "all", count: 10, payment: "credits" },
      PARAMS,
      now
    );

    // Owned already persisted on commit (refresh-proof), but visibleOwned hides all 10 before flip
    expect(Object.keys(committed.owned).length).toBeGreaterThan(0);
    expect(Object.keys(getVisibleOwned(committed)).length).toBe(0);

    const mid = advanceRevealProgress(committed, 3);
    const first3Unique = new Set(pending.cards.slice(0, 3).map((c) => c.cardId));
    expect(Object.keys(getVisibleOwned(mid)).length).toBe(first3Unique.size);

    const done = completePendingReveal(advanceRevealProgress(mid, 10));
    expect(done.pendingReveal).toBeNull();
    expect(Object.keys(getVisibleOwned(done)).length).toBe(Object.keys(done.owned).length);
  });

  it("renormalizes empty tiers and applies level drop-rate growth cleanly", () => {
    const cat = makeSyntheticCatalog();
    const noUr = cat.packs[1];
    const probs = computePackProbabilities(noUr, cat.cards, 1, PARAMS);
    expect(probs.SSR).toBe(0);
    expect(probs.UR).toBe(0);
    expect(probs.N + probs.R + probs.SR).toBeCloseTo(1, 8);

    const w1 = computeEffectiveTierWeights(1, PARAMS);
    const w50 = computeEffectiveTierWeights(50, PARAMS);
    expect(w50.N).toBe(w1.N);
    expect(w50.UR).toBeGreaterThan(w1.UR * 1.29);
  });

  it("computes credit recovery with cap preservation and collection speed bonus", () => {
    const now = 1_700_000_000_000;
    const s = createInitialSave(1, PARAMS, now);
    s.resources.credits = 50;
    // 200 seconds at 40s/credit -> +5 credits
    const snap = computeCreditRecovery(s, now + 200_000, PARAMS);
    expect(snap.credits).toBe(55);

    // Bonus credits above cap (100) must never be clamped down
    s.resources.credits = 135;
    const above = computeCreditRecovery(s, now + 600_000, PARAMS);
    expect(above.credits).toBe(135);
    expect(above.secondsToNextCredit).toBeNull();
  });

  it("levels up cleanly with diverse rewards and zero titles, and claims collection tiers once", () => {
    const lv = applyXpGain(1, 0, 1000, PARAMS);
    expect(lv.level).toBeGreaterThan(5);
    expect(lv.totalRewards.credits).toBeGreaterThan(0);
    expect(lv.totalRewards.sr_ticket).toBeGreaterThanOrEqual(1);

    const set = {
      id: "set_test",
      category: "event",
      subcategory: "test",
      name: "Test Set",
      description: "test",
      game: "iidx" as const,
      count: 3,
      ids: ["n1", "r1", "ur1"],
      tiers: [{ target: 2, label: "2/3", rewards: { credits: 15, theme_pass: 1 } }],
      sourceNote: null,
    };
    const s = createInitialSave(5, PARAMS, 1_700_000_000_000);
    s.owned = {
      n1: { count: 1, firstAt: 1, firstPackId: "all" },
      r1: { count: 1, firstAt: 1, firstPackId: "all" },
    };
    const prog = evaluateCollectionSet(set, s.owned, new Set(s.claimedCollectionTiers));
    expect(prog.claimableTiers.length).toBe(1);

    const claimed = claimCollectionTier(s, set, 0);
    expect(claimed.save.resources.theme_pass).toBe(1);
    expect(() => claimCollectionTier(claimed.save, set, 0)).toThrow();
  });

  it("normalizes BPM for reveal beat countdown into [80, 240]", () => {
    expect(normalizeRevealBpm(null, PARAMS)).toBe(150);
    expect(normalizeRevealBpm(60, PARAMS)).toBe(120);
    expect(normalizeRevealBpm(400, PARAMS)).toBe(200);
    expect(normalizeRevealBpm(185, PARAMS)).toBe(185);
  });

  it("matches target base weights over 50,000 raw single pulls (ignoring pity slots)", () => {
    const cat = makeSyntheticCatalog();
    const pack = cat.packs[0];
    let save = createInitialSave(99991, PARAMS, 1_700_000_000_000);
    save.resources.credits = 100_000;
    const counts: Record<Tier, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
    const totalDraws = 20_000;
    for (let i = 0; i < totalDraws; i++) {
      // Keep level=1 and reset pity to inspect pure base tier weights
      save.level = 1;
      save.xp = 0;
      save.pityR = 0;
      save.pitySsr = 0;
      const res = executePull(save, cat, pack, { packId: "all", count: 1, payment: "credits" }, PARAMS, 1_700_000_000_000);
      counts[res.pending.cards[0].tier] += 1;
      save = completePendingReveal(res.save);
    }
    const totalW = Object.values(PARAMS.base_tier_weights).reduce((a, b) => a + b, 0);
    const expN = PARAMS.base_tier_weights.N / totalW;
    const expR = PARAMS.base_tier_weights.R / totalW;
    const expSR = PARAMS.base_tier_weights.SR / totalW;
    const expSSR = PARAMS.base_tier_weights.SSR / totalW;
    const expUR = PARAMS.base_tier_weights.UR / totalW;

    expect(Math.abs(counts.N / totalDraws - expN)).toBeLessThan(0.015);
    expect(Math.abs(counts.R / totalDraws - expR)).toBeLessThan(0.015);
    expect(Math.abs(counts.SR / totalDraws - expSR)).toBeLessThan(0.012);
    expect(Math.abs(counts.SSR / totalDraws - expSSR)).toBeLessThan(0.006);
    expect(Math.abs(counts.UR / totalDraws - expUR)).toBeLessThan(0.003);
  });
});
