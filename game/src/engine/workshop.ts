import type {
  FamilyId,
  GameCard,
  GameplayParams,
  ResourceKey,
  SaveState,
} from "../types";
import { addResources } from "./economy";

const FAMILY_LENS_KEY: Record<FamilyId, ResourceKey> = {
  challenge: "lens_challenge",
  quirk: "lens_quirk",
  popularity: "lens_popularity",
};

export function exchangeShardsForCredits(
  save: SaveState,
  params: GameplayParams
): { save: SaveState; cost: number; gainedCredits: number } {
  const cost = params.shards.shop_costs.credits_10;
  if (save.resources.shards < cost) {
    throw new Error(`唱片碎片不足（需要 ${cost}，当前 ${save.resources.shards}）`);
  }
  return {
    cost,
    gainedCredits: 10,
    save: {
      ...save,
      resources: addResources(save.resources, { shards: -cost, credits: 10 }),
      stats: { ...save.stats, shopExchanges: save.stats.shopExchanges + 1 },
    },
  };
}

export function exchangeShardsForRadar(
  save: SaveState,
  params: GameplayParams
): { save: SaveState; cost: number } {
  const cost = params.shards.shop_costs.radar_1;
  if (save.resources.shards < cost) {
    throw new Error(`唱片碎片不足（需要 ${cost}，当前 ${save.resources.shards}）`);
  }
  return {
    cost,
    save: {
      ...save,
      resources: addResources(save.resources, { shards: -cost, radar: 1 }),
      stats: { ...save.stats, shopExchanges: save.stats.shopExchanges + 1 },
    },
  };
}

export function exchangeShardsForLens(
  save: SaveState,
  family: FamilyId,
  params: GameplayParams
): { save: SaveState; cost: number; lensKey: ResourceKey } {
  const cost = params.shards.shop_costs.lens_1;
  if (save.resources.shards < cost) {
    throw new Error(`唱片碎片不足（需要 ${cost}，当前 ${save.resources.shards}）`);
  }
  const lensKey = FAMILY_LENS_KEY[family];
  return {
    cost,
    lensKey,
    save: {
      ...save,
      resources: addResources(save.resources, { shards: -cost, [lensKey]: 1 }),
      stats: { ...save.stats, shopExchanges: save.stats.shopExchanges + 1 },
    },
  };
}

export function craftCardWithShards(
  save: SaveState,
  card: GameCard,
  params: GameplayParams,
  nowMs: number = Date.now()
): { save: SaveState; cost: number } {
  if (save.level < params.shards.craft_unlock_level) {
    throw new Error(`需达到 Lv.${params.shards.craft_unlock_level} 解锁碎片定向兑换`);
  }
  if (params.shards.craft_excluded_tiers.includes(card.tier) || card.tier === "UR") {
    throw new Error("UR 曲目不可使用唱片碎片直接兑换，请通过抽卡、UR 信号券或 UR 自选券获取");
  }
  if (save.owned[card.id]) {
    throw new Error("图鉴已拥有此歌曲，碎片定向兑换仅限未拥有曲目");
  }
  const cost = params.shards.craft_card_costs[card.tier];
  if (save.resources.shards < cost) {
    throw new Error(`唱片碎片不足（兑换 ${card.tier} 需 ${cost}，当前 ${save.resources.shards}）`);
  }

  return {
    cost,
    save: {
      ...save,
      resources: addResources(save.resources, { shards: -cost }),
      owned: {
        ...save.owned,
        [card.id]: { count: 1, firstAt: nowMs, firstPackId: "workshop_craft" },
      },
      stats: { ...save.stats, shopExchanges: save.stats.shopExchanges + 1 },
    },
  };
}

export function redeemUrSelector(
  save: SaveState,
  card: GameCard,
  nowMs: number = Date.now()
): { save: SaveState } {
  if (save.resources.ur_selector < 1) {
    throw new Error("当前没有可用的 UR 自选券");
  }
  if (card.tier !== "UR") {
    throw new Error("UR 自选券仅可兑换 UR 级歌曲");
  }
  if (save.owned[card.id]) {
    throw new Error("图鉴已拥有此 UR 歌曲，请选择尚未拥有的 UR 曲目");
  }

  return {
    save: {
      ...save,
      resources: addResources(save.resources, { ur_selector: -1 }),
      owned: {
        ...save.owned,
        [card.id]: { count: 1, firstAt: nowMs, firstPackId: "ur_selector" },
      },
      stats: { ...save.stats, shopExchanges: save.stats.shopExchanges + 1 },
    },
  };
}
