import type {
  CollectionSet,
  GameCollections,
  ResourcesMap,
  SaveState,
} from "../types";
import { addResources } from "./economy";
import { getVisibleOwned } from "./drawEngine";

export function collectionTierKey(setId: string, tierIndex: number): string {
  return `${setId}#${tierIndex}`;
}

export interface SetProgress {
  set: CollectionSet;
  ownedCount: number;
  claimableTiers: { tierIndex: number; target: number; label: string; rewards: Partial<ResourcesMap> }[];
  completedTiers: number;
}

export function evaluateCollectionSet(
  set: CollectionSet,
  visibleOwned: Record<string, unknown>,
  claimedSet: Set<string>
): SetProgress {
  let ownedCount = 0;
  for (const wid of set.ids) {
    if (visibleOwned[wid]) ownedCount += 1;
  }
  const claimableTiers: SetProgress["claimableTiers"] = [];
  let completedTiers = 0;
  set.tiers.forEach((tier, idx) => {
    if (ownedCount >= tier.target) {
      completedTiers += 1;
      const key = collectionTierKey(set.id, idx);
      if (!claimedSet.has(key)) {
        claimableTiers.push({
          tierIndex: idx,
          target: tier.target,
          label: tier.label,
          rewards: tier.rewards,
        });
      }
    }
  });
  return { set, ownedCount, claimableTiers, completedTiers };
}

export function countClaimableCollectionTiers(
  save: SaveState,
  collections: GameCollections
): { claimableCount: number; completedTotal: number } {
  const visible = getVisibleOwned(save);
  const claimed = new Set(save.claimedCollectionTiers);
  let claimableCount = 0;
  let completedTotal = 0;
  for (const set of collections.sets) {
    const p = evaluateCollectionSet(set, visible, claimed);
    claimableCount += p.claimableTiers.length;
    completedTotal += p.completedTiers;
  }
  return { claimableCount, completedTotal };
}

export function claimCollectionTier(
  save: SaveState,
  set: CollectionSet,
  tierIndex: number
): { save: SaveState; rewards: Partial<ResourcesMap> } {
  const tier = set.tiers[tierIndex];
  if (!tier) throw new Error("无效的收集组合档位");
  const key = collectionTierKey(set.id, tierIndex);
  if (save.claimedCollectionTiers.includes(key)) {
    throw new Error("该组合档位奖励已领取");
  }
  const visible = getVisibleOwned(save);
  let ownedCount = 0;
  for (const wid of set.ids) {
    if (visible[wid]) ownedCount += 1;
  }
  if (ownedCount < tier.target) {
    throw new Error("尚未达到该组合档位的收集数量");
  }
  return {
    rewards: tier.rewards,
    save: {
      ...save,
      resources: addResources(save.resources, tier.rewards),
      claimedCollectionTiers: [...save.claimedCollectionTiers, key],
    },
  };
}

export function claimAllCollectionTiers(
  save: SaveState,
  collections: GameCollections
): { save: SaveState; claimedCount: number; totalRewards: Partial<ResourcesMap> } {
  const visible = getVisibleOwned(save);
  const claimedSet = new Set(save.claimedCollectionTiers);
  let resources = { ...save.resources };
  const nextClaimed = [...save.claimedCollectionTiers];
  const totalRewards: Partial<ResourcesMap> = {};
  let claimedCount = 0;

  for (const set of collections.sets) {
    const progress = evaluateCollectionSet(set, visible, claimedSet);
    for (const ct of progress.claimableTiers) {
      const key = collectionTierKey(set.id, ct.tierIndex);
      if (claimedSet.has(key)) continue;
      claimedSet.add(key);
      nextClaimed.push(key);
      resources = addResources(resources, ct.rewards);
      claimedCount += 1;
      for (const [rk, rv] of Object.entries(ct.rewards) as [keyof ResourcesMap, number][]) {
        totalRewards[rk] = (totalRewards[rk] || 0) + rv;
      }
    }
  }

  if (claimedCount === 0) {
    return { save, claimedCount: 0, totalRewards: {} };
  }

  return {
    claimedCount,
    totalRewards,
    save: {
      ...save,
      resources,
      claimedCollectionTiers: nextClaimed,
    },
  };
}

export function findCollectionSetsForCard(
  cardId: string,
  collections: GameCollections
): CollectionSet[] {
  return collections.sets.filter((s) => s.ids.includes(cardId));
}
