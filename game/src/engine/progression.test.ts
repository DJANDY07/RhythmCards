import { describe, expect, it } from "vitest";
import rawParams from "../../config/gameplay-params.json";
import type {
  GameAchievements,
  GameCard,
  GameCatalog,
  GameCollections,
  GameId,
  GameplayParams,
  Tier,
} from "../types";
import {
  claimAchievement,
  claimAllAchievements,
  evaluateAllAchievements,
} from "./achievements";
import { claimAllCollectionTiers } from "./collections";
import {
  buildRedeemCodeIndex,
  extractRedeemCode,
  formatSongShareSnippet,
  getSongRedeemCode,
  recordCodeShared,
  redeemSongCode,
  sha256Bytes,
} from "./redeemCode";
import {
  createInitialSave,
  exportSaveToJson,
  importSaveFromJson,
  normalizeSaveState,
} from "./saveStore";
import {
  craftCardWithShards,
  exchangeShardsForCredits,
  exchangeShardsForLens,
  exchangeShardsForRadar,
  redeemUrSelector,
} from "./workshop";

const PARAMS = rawParams as unknown as GameplayParams;

function makeSyntheticCard(overrides: Partial<GameCard> & { id: string; tier: Tier; games: GameId[] }): GameCard {
  return {
    title: `SYNTH_${overrides.id}`,
    artist: "SYNTH_ARTIST",
    rank: 1,
    owner: overrides.games[0],
    percentile: 50,
    score: 50,
    primary: ["challenge", "difficulty", 80],
    secondary: null,
    families: { challenge: ["difficulty", 80], quirk: null, popularity: null },
    reason: "synthetic test card",
    axes: { difficulty: 80, notes: 70, speed: 60, soflan: null, spread: null },
    misratingSigned: null,
    bpm: 160,
    bpmBasis: "max",
    bpmRange: null,
    eraYear: 2020,
    originCategory: "original",
    sourceGroups: null,
    sourceVersions: null,
    maimaiCategory: null,
    tags: [],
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
    ...overrides,
  };
}

function buildSyntheticFixtures(): {
  catalog: GameCatalog;
  collections: GameCollections;
  achievements: GameAchievements;
} {
  const cardsList: GameCard[] = [
    makeSyntheticCard({ id: "c_iidx_n", tier: "N", games: ["iidx"], eraYear: 1999, bpm: 150, primary: ["challenge", "difficulty", 50] }),
    makeSyntheticCard({ id: "c_mai_r", tier: "R", games: ["maimai_dx"], eraYear: 2018, bpm: 190, primary: ["quirk", "bpm_extreme", 70] }),
    makeSyntheticCard({ id: "c_arc_sr", tier: "SR", games: ["arcaea"], eraYear: 2022, bpm: 310, bpmRange: [80, 320], primary: ["quirk", "soflan", 85] }),
    makeSyntheticCard({ id: "c_phi_ssr", tier: "SSR", games: ["phigros"], eraYear: 2024, bpm: 220, primary: ["popularity", "spread", 92] }),
    makeSyntheticCard({ id: "c_ur_chal", tier: "UR", games: ["iidx"], eraYear: 2025, bpm: 200, primary: ["challenge", "difficulty", 99] }),
    makeSyntheticCard({ id: "c_ur_quirk", tier: "UR", games: ["maimai_dx", "arcaea"], eraYear: 2024, bpm: 185, primary: ["quirk", "soflan", 98] }),
    makeSyntheticCard({ id: "c_ur_pop", tier: "UR", games: ["phigros"], eraYear: 2024, bpm: 170, primary: ["popularity", "spread", 98] }),
  ];
  const cards: Record<string, GameCard> = {};
  for (const c of cardsList) cards[c.id] = c;

  const catalog: GameCatalog = {
    schemaVersion: "game-catalog/1",
    ruleVersion: "synthetic/1",
    paramsVersion: PARAMS.params_version,
    scheme: "synthetic",
    tiers: ["N", "R", "SR", "SSR", "UR"],
    games: { iidx: "IIDX", maimai_dx: "maimai DX", arcaea: "Arcaea", phigros: "Phigros" },
    families: { challenge: "挑战性", quirk: "奇异特征", popularity: "人气与文化" },
    features: {},
    axes: {},
    cardCount: cardsList.length,
    packs: [
      {
        id: "all",
        name: "SYNTH ALL",
        kind: "standard",
        description: "synthetic all",
        unlock: { type: "initial" },
        ids: cardsList.map((c) => c.id),
      },
    ],
    cards,
  };

  const collections: GameCollections = {
    schemaVersion: "game-collections/1",
    totalSets: 1,
    totalTiers: 2,
    categoryLabels: { event: "活动" },
    summaryByCategory: { event: 1 },
    summaryBySubcategory: { synth: 1 },
    sets: [
      {
        id: "set_synth_1",
        category: "event",
        subcategory: "synth",
        name: "Synthetic Test Set",
        description: "Test set",
        game: null,
        count: 3,
        ids: ["c_iidx_n", "c_mai_r", "c_arc_sr"],
        tiers: [
          { target: 1, label: "1/3", rewards: { credits: 10 } },
          { target: 2, label: "2/3", rewards: { theme_pass: 1, shards: 20 } },
        ],
        sourceNote: null,
      },
    ],
  };

  const achievements: GameAchievements = {
    schemaVersion: "game-achievements/1",
    totalAchievements: 13,
    categoryLabels: { milestone: "里程碑" },
    summaryByCategory: { milestone: 13 },
    sameTitleGroups: [["c_iidx_n", "c_mai_r"]],
    achievements: [
      { id: "a_unique", category: "milestone", name: "Unique", description: "", rule: { type: "unique_owned", target: 4 }, rewards: { credits: 10 } },
      { id: "a_tier", category: "milestone", name: "Tier", description: "", rule: { type: "tier_owned", tier: "UR", target: 3 }, rewards: { shards: 30 } },
      { id: "a_event", category: "milestone", name: "Event", description: "", rule: { type: "event", event: "ten_all_4_games" }, rewards: { theme_pass: 1 } },
      { id: "a_game", category: "milestone", name: "Game", description: "", rule: { type: "game_owned", game: "iidx", target: 2 }, rewards: { ticket_iidx: 1 } },
      { id: "a_all4", category: "milestone", name: "All4", description: "", rule: { type: "all_games_min_tier", min_tier: "UR" }, rewards: { ur_selector: 1 } },
      { id: "a_fam", category: "milestone", name: "Fam", description: "", rule: { type: "family_min_tier_owned", family: "quirk", min_tier: "SR", target: 2 }, rewards: { lens_quirk: 1 } },
      { id: "a_triple", category: "milestone", name: "Triple", description: "", rule: { type: "all_families_ur" }, rewards: { radar: 1 } },
      { id: "a_bpm", category: "milestone", name: "Bpm", description: "", rule: { type: "bpm_gte_owned", bpm: 300, target: 1 }, rewards: { credits: 5 } },
      { id: "a_ratio", category: "milestone", name: "Ratio", description: "", rule: { type: "bpm_ratio_gte_owned", ratio: 4.0, target: 1 }, rewards: { credits: 5 } },
      { id: "a_era", category: "milestone", name: "Era", description: "", rule: { type: "era_span_gte", years: 25 }, rewards: { credits: 5 } },
      { id: "a_twins", category: "milestone", name: "Twins", description: "", rule: { type: "same_title_pairs", target: 1 }, rewards: { credits: 5 } },
      { id: "a_sets", category: "milestone", name: "Sets", description: "", rule: { type: "collection_tiers_completed", target: 2 }, rewards: { sr_ticket: 1 } },
      { id: "a_stat", category: "milestone", name: "Stat", description: "", rule: { type: "stat_gte", stat: "uniquePreviewsPlayed", target: 2 }, rewards: { ssr_ticket: 1 } },
    ],
  };

  return { catalog, collections, achievements };
}

describe("achievements, collections claim-all, workshop, song redeem codes & saveStore", () => {
  it("evaluates all 13 achievement rule types and supports single + bulk claim with double-claim guard", () => {
    const { catalog, collections, achievements } = buildSyntheticFixtures();
    const save = createInitialSave(12345, PARAMS, 1_700_000_000_000);
    for (const id of Object.keys(catalog.cards)) {
      save.owned[id] = { count: 1, firstAt: 1_700_000_000_000, firstPackId: "all" };
    }
    save.stats.funEventsTriggered = ["ten_all_4_games"];
    save.stats.uniquePreviewsPlayed = ["c_iidx_n", "c_mai_r"];

    const evaluated = evaluateAllAchievements(save, catalog, collections, achievements);
    expect(evaluated.every((e) => e.completed && e.claimable)).toBe(true);

    // Single claim
    const single = claimAchievement(save, "a_unique", catalog, collections, achievements);
    expect(single.save.resources.credits).toBe(save.resources.credits + 10);
    expect(() => claimAchievement(single.save, "a_unique", catalog, collections, achievements)).toThrow();

    // Claim all remaining 12
    const bulk = claimAllAchievements(single.save, catalog, collections, achievements);
    expect(bulk.claimedCount).toBe(12);
    expect(bulk.save.resources.ur_selector).toBe(1);
    expect(bulk.save.resources.ssr_ticket).toBe(1);
    expect(bulk.save.resources.sr_ticket).toBe(save.resources.sr_ticket + 1);

    // Claim all again yields 0
    const again = claimAllAchievements(bulk.save, catalog, collections, achievements);
    expect(again.claimedCount).toBe(0);
  });

  it("claims all collection tiers in one action without duplicating rewards", () => {
    const { collections } = buildSyntheticFixtures();
    const save = createInitialSave(99, PARAMS, 1_700_000_000_000);
    save.owned["c_iidx_n"] = { count: 1, firstAt: 1, firstPackId: "all" };
    save.owned["c_mai_r"] = { count: 1, firstAt: 2, firstPackId: "all" };

    const res = claimAllCollectionTiers(save, collections);
    expect(res.claimedCount).toBe(2);
    expect(res.totalRewards.credits).toBe(10);
    expect(res.totalRewards.theme_pass).toBe(1);
    expect(res.totalRewards.shards).toBe(20);
    expect(res.save.claimedCollectionTiers).toHaveLength(2);

    const second = claimAllCollectionTiers(res.save, collections);
    expect(second.claimedCount).toBe(0);
  });

  it("enforces workshop rules: shard exchanges, Lv.30 craft gate, UR exclusion, and UR selector", () => {
    const { catalog } = buildSyntheticFixtures();
    let save = createInitialSave(42, PARAMS, 1_700_000_000_000);
    save.resources.shards = 1000;
    save.resources.ur_selector = 1;

    // Exchanges
    const exCr = exchangeShardsForCredits(save, PARAMS);
    expect(exCr.save.resources.credits).toBe(save.resources.credits + 10);
    expect(exCr.save.resources.shards).toBe(950);
    expect(exCr.save.stats.shopExchanges).toBe(1);

    const exRadar = exchangeShardsForRadar(exCr.save, PARAMS);
    expect(exRadar.save.resources.radar).toBe(save.resources.radar + 1);

    const exLens = exchangeShardsForLens(exRadar.save, "challenge", PARAMS);
    expect(exLens.save.resources.lens_challenge).toBe(1);

    // Crafting locked below Lv.30
    expect(() => craftCardWithShards(exLens.save, catalog.cards["c_phi_ssr"], PARAMS, 1000)).toThrow("Lv.30");

    // Unlock Lv.30 -> SSR craft allowed, UR craft rejected
    save = { ...exLens.save, level: 30 };
    expect(() => craftCardWithShards(save, catalog.cards["c_ur_chal"], PARAMS, 1000)).toThrow("UR");

    const crafted = craftCardWithShards(save, catalog.cards["c_phi_ssr"], PARAMS, 1000);
    expect(crafted.save.owned["c_phi_ssr"]?.count).toBe(1);
    expect(crafted.save.resources.shards).toBe(save.resources.shards - 600);
    expect(() => craftCardWithShards(crafted.save, catalog.cards["c_phi_ssr"], PARAMS, 1000)).toThrow("已拥有");

    // UR Selector redeems unowned UR only
    expect(() => redeemUrSelector(crafted.save, catalog.cards["c_arc_sr"], 1000)).toThrow("UR");
    const redeemed = redeemUrSelector(crafted.save, catalog.cards["c_ur_chal"], 1000);
    expect(redeemed.save.resources.ur_selector).toBe(0);
    expect(redeemed.save.owned["c_ur_chal"]?.count).toBe(1);
  });

  it("generates fixed per-song SHA-256 redeem codes, extracts from share text, and guards redemption", () => {
    // Verify FIPS 180-4 SHA-256 test vector ("abc")
    const abcHex = Array.from(sha256Bytes("abc"))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    expect(abcHex).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    const { catalog } = buildSyntheticFixtures();
    const index = buildRedeemCodeIndex(catalog);
    expect(index.size).toBe(Object.keys(catalog.cards).length);

    // Fixed per song across repeated calls
    const urCard = catalog.cards["c_ur_chal"];
    const code1 = getSongRedeemCode(urCard.id);
    const code2 = getSongRedeemCode(urCard.id);
    expect(code1).toBe(code2);
    expect(code1).toMatch(/^RC-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);

    // Extraction works from full chat share snippet, lowercase, or bare 8-char code
    const snippet = formatSongShareSnippet(urCard, catalog);
    expect(extractRedeemCode(snippet)).toBe(code1);
    expect(extractRedeemCode(code1.toLowerCase())).toBe(code1);
    expect(extractRedeemCode(code1.replace(/^RC-|-/g, ""))).toBe(code1);

    // Player A shares -> Player B redeems from full share text
    let saveA = createInitialSave(11, PARAMS, 1_700_000_000_000);
    saveA.owned[urCard.id] = { count: 1, firstAt: 1, firstPackId: "all" };
    saveA = recordCodeShared(saveA);
    expect(saveA.stats.codesShared).toBe(1);
    // Player A already owns the song, so cannot self-redeem for free shards
    expect(() => redeemSongCode(saveA, code1, catalog, PARAMS, index)).toThrow("已拥有");

    // Player B does not own it yet -> redeems successfully
    const saveB = createInitialSave(22, PARAMS, 1_700_000_000_000);
    const redeemed = redeemSongCode(saveB, snippet, catalog, PARAMS, index, 1_700_000_000_000);
    expect(redeemed.card.id).toBe(urCard.id);
    expect(redeemed.save.owned[urCard.id]?.firstPackId).toBe("redeem_code");
    expect(redeemed.save.stats.codesRedeemed).toBe(1);
    expect(redeemed.save.redeemedSongIds).toContain(urCard.id);
    // UR new card gives 120 XP -> levels up from Lv.1
    expect(redeemed.save.level).toBeGreaterThan(1);

    // Player B cannot redeem the same song a second time
    expect(() => redeemSongCode(redeemed.save, code1, catalog, PARAMS, index)).toThrow("已经通过兑换码");
    // Invalid format / unknown code
    expect(() => redeemSongCode(saveB, "INVALID", catalog, PARAMS, index)).toThrow("格式无效");
    expect(() => redeemSongCode(saveB, "RC-2222-2222", catalog, PARAMS, index)).toThrow("未找到");
  });

  it("exports, imports, and normalizes legacy saves without losing progress", () => {
    const now = 1_700_000_000_000;
    const save = createInitialSave(31415, PARAMS, now);
    save.owned["c_iidx_n"] = { count: 2, firstAt: now, firstPackId: "all" };

    const json = exportSaveToJson(save);
    const imported = importSaveFromJson(json, PARAMS, now);
    expect(imported.owned["c_iidx_n"]?.count).toBe(2);
    expect(imported.settings.bgmEnabled).toBe(true);

    // Simulate legacy save missing bgmEnabled/bgmVolume/redeemedSongIds/codesShared
    const legacy = JSON.parse(json);
    delete legacy.settings.bgmEnabled;
    delete legacy.settings.bgmVolume;
    delete legacy.redeemedSongIds;
    delete legacy.stats.codesShared;
    delete legacy.stats.codesRedeemed;
    const migrated = normalizeSaveState(legacy, PARAMS, now);
    expect(migrated?.settings.bgmEnabled).toBe(true);
    expect(migrated?.settings.bgmVolume).toBeCloseTo(0.22, 4);
    expect(migrated?.redeemedSongIds).toEqual([]);
    expect(migrated?.stats.codesRedeemed).toBe(0);

    expect(() => importSaveFromJson("{not json", PARAMS, now)).toThrow();
    expect(() => importSaveFromJson(JSON.stringify({ saveVersion: 99 }), PARAMS, now)).toThrow();
  });
});
