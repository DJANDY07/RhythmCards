export type Tier = "N" | "R" | "SR" | "SSR" | "UR";
export type GameId = "iidx" | "maimai_dx" | "arcaea" | "phigros";
export type FamilyId = "challenge" | "quirk" | "popularity";

export type ResourceKey =
  | "credits"
  | "shards"
  | "ticket_iidx"
  | "ticket_maimai_dx"
  | "ticket_arcaea"
  | "ticket_phigros"
  | "theme_pass"
  | "sr_ticket"
  | "ssr_ticket"
  | "ur_signal"
  | "ur_selector"
  | "radar"
  | "lens_challenge"
  | "lens_quirk"
  | "lens_popularity";

export type ResourcesMap = Record<ResourceKey, number>;

export interface GameplayParams {
  params_version: string;
  rule_version: string;
  draw_rule_version: string;
  tiers: Tier[];
  base_tier_weights: Record<Tier, number>;
  draw_costs: Record<"standard" | "game" | "theme", { single: number; ten: number }>;
  credit_recovery: {
    initial_credits: number;
    seconds_per_credit: number;
    natural_cap: number;
    daily_open_bonus: number;
    collection_speed_step_songs: number;
    collection_speed_step_bonus: number;
    collection_speed_max_bonus: number;
  };
  pity: {
    r_plus_every: number;
    ssr_plus_every: number;
  };
  protection: {
    unowned_weight_multiplier: number;
    radar_unowned_weight_multiplier: number;
    lens_family_weight_multiplier: number;
  };
  leveling: {
    max_level: number;
    xp_by_tier: Record<Tier, number>;
    new_card_xp_multiplier: number;
    xp_formula: { base: number; per_level: number };
    high_tier_weight_growth_per_level: number;
    high_tiers: Tier[];
    rewards: {
      every_level_credits: number;
      every_3_levels_rotation: ResourceKey[];
      every_5_levels: { sr_ticket: number; lens_rotate: number };
      every_10_levels: { ssr_ticket: number; radar: number };
      max_level_50: { ur_signal: number; credits: number };
    };
  };
  shards: {
    duplicate_yield: Record<Tier, number>;
    shop_costs: { credits_10: number; radar_1: number; lens_1: number };
    craft_unlock_level: number;
    craft_card_costs: Record<"N" | "R" | "SR" | "SSR", number>;
    craft_excluded_tiers: Tier[];
  };
  resources: Record<
    ResourceKey,
    { label: string; short: string; kind: string; game?: GameId; min_tier?: Tier; family?: FamilyId }
  >;
  preload_gate: {
    min_display_ms: number;
    image_timeout_ms: number;
    audio_timeout_ms: number;
    font_timeout_ms: number;
    total_timeout_single_ms: number;
    total_timeout_ten_ms: number;
  };
  reveal_timing: {
    bpm_min_norm: number;
    bpm_max_norm: number;
    bpm_fallback: number;
    beats_by_tier: Record<Tier, number>;
  };
  packs: {
    unlock_levels: { route: number; era: number; tag: number; bpm: number };
    artist_pack_min_songs: number;
    artist_pack_unlock_owned: number;
  };
}

export type RepChartTuple = [
  GameId,
  string, // play_mode
  string, // difficulty_label
  string | null, // shown_level
  number | null, // rating_constant
  number | null, // notes_total
  string | null, // actual_diff formatted
];

export type ChartTuple = [
  GameId,
  string,
  string,
  string | null,
  number | null,
  number | null,
  string | null, // version_label
  string | null, // actual_diff formatted
];

export interface GameCard {
  id: string;
  title: string;
  artist: string;
  games: GameId[];
  tier: Tier;
  rank: number | null;
  owner: GameId | null;
  percentile: number;
  score: number | null;
  primary: [FamilyId, string, number] | null;
  secondary: [FamilyId, string, number] | null;
  families: Record<FamilyId, [string, number] | null>;
  reason: string;
  axes: Record<string, number | null>;
  misratingSigned: number | null;
  bpm: number | null;
  bpmBasis: string;
  bpmRange: [number, number] | null;
  eraYear: number | null;
  originCategory: string | null;
  sourceGroups: Partial<Record<GameId, string>> | null;
  sourceVersions: Partial<Record<GameId, string>> | null;
  maimaiCategory: string | null;
  tags: string[];
  cover: string | null;
  coverFallback: string | null;
  coverSource: string | null;
  aliases: string[];
  illustrator: string | null;
  charter: string | null;
  duration: string | null;
  iidx: [string | null, string | null, string | null, string | null] | null;
  preview: [string, string, string, string | null] | null;
  repChart: RepChartTuple | null;
  charts: ChartTuple[];
  popularity: string[];
  opinions: string[];
  notes: [string, string][];
}

export interface PackDef {
  id: string;
  name: string;
  kind: "standard" | "game" | "theme";
  game?: GameId;
  themeGroup?: string;
  artist?: string;
  description: string;
  unlock:
    | { type: "initial" }
    | { type: "level"; level: number }
    | { type: "artist_owned"; artist: string; count: number };
  ids: string[];
}

export interface GameCatalog {
  schemaVersion: string;
  ruleVersion: string;
  paramsVersion: string;
  scheme: string;
  tiers: Tier[];
  games: Record<GameId, string>;
  families: Record<FamilyId, string>;
  features: Record<string, string>;
  axes: Record<string, string>;
  cardCount: number;
  packs: PackDef[];
  cards: Record<string, GameCard>;
}

export interface CollectionTier {
  target: number;
  label: string;
  rewards: Partial<ResourcesMap>;
}

export interface CollectionSet {
  id: string;
  category: string;
  subcategory: string;
  name: string;
  description: string;
  game: GameId | null;
  count: number;
  ids: string[];
  tiers: CollectionTier[];
  sourceNote: string | null;
}

export interface GameCollections {
  schemaVersion: string;
  totalSets: number;
  totalTiers: number;
  categoryLabels: Record<string, string>;
  summaryByCategory: Record<string, number>;
  summaryBySubcategory: Record<string, number>;
  sets: CollectionSet[];
}

export interface AchievementDef {
  id: string;
  category: string;
  name: string;
  description: string;
  rule: Record<string, unknown>;
  rewards: Partial<ResourcesMap>;
}

export interface GameAchievements {
  schemaVersion: string;
  totalAchievements: number;
  categoryLabels: Record<string, string>;
  summaryByCategory: Record<string, number>;
  sameTitleGroups: string[][];
  achievements: AchievementDef[];
}

export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

export type PaymentMethod = "credits" | "game_ticket" | "theme_pass" | "ur_signal";
export type GuaranteeTicket = "sr_ticket" | "ssr_ticket" | null;
export type BoosterItem = "radar" | "lens_challenge" | "lens_quirk" | "lens_popularity" | null;

export interface PullRequest {
  packId: string;
  count: 1 | 10;
  payment: PaymentMethod;
  guaranteeTicket?: GuaranteeTicket;
  booster?: BoosterItem;
}

export interface PullCardResult {
  orderIndex: number;
  cardId: string;
  tier: Tier;
  isNew: boolean;
  copyNumber: number;
  shardsGained: number;
  xpGained: number;
  triggeredPity: "R+" | "SSR+" | "SR_TICKET" | "SSR_TICKET" | "UR_SIGNAL" | null;
}

export interface LevelUpRecord {
  level: number;
  rewards: Partial<ResourcesMap>;
}

export interface PendingReveal {
  pullId: string;
  packId: string;
  packName: string;
  count: 1 | 10;
  createdAt: number;
  omen: "NONE" | "SSR" | "UR";
  cards: PullCardResult[];
  revealedCount: number;
  xpBefore: { level: number; xp: number };
  xpAfter: { level: number; xp: number };
  totalXpGained: number;
  totalShardsGained: number;
  levelUps: LevelUpRecord[];
  funEvents: string[];
  isSettled: boolean;
}

export interface UserSettings {
  autoPreview: boolean;
  previewDurationSec: 15 | 30;
  stopSkipOnSsr: boolean;
  reducedMotion: boolean;
  sfxMuted: boolean;
  bgmEnabled: boolean;
  bgmVolume: number;
  bgmLoungeFx: boolean;
  hasSeenGuide: boolean;
}

export interface SaveStats {
  totalDraws: number;
  singlePulls: number;
  tenPulls: number;
  boostersUsed: number;
  shopExchanges: number;
  codesShared: number;
  codesRedeemed: number;
  previewsPlayed: number;
  uniquePreviewsPlayed: string[];
  uniqueDetailsViewed: string[];
  funEventsTriggered: string[];
}

export interface SaveState {
  saveVersion: 1;
  paramsVersion: string;
  rng: RngState;
  resources: ResourcesMap;
  lastRecoveryAt: number;
  recoveryRemainderSec: number;
  level: number;
  xp: number;
  pityR: number;
  pitySsr: number;
  owned: Record<string, { count: number; firstAt: number; firstPackId: string }>;
  claimedCollectionTiers: string[];
  claimedAchievements: string[];
  redeemedSongIds: string[];
  pendingReveal: PendingReveal | null;
  stats: SaveStats;
  settings: UserSettings;
}

export interface PreloadedCardAsset {
  cardId: string;
  coverSrc: string | null;
  coverMode: "image" | "fallback";
  coverFallbackReason: string | null;
  audioSrc: string | null;
  audioMode: "blob" | "stream" | "none" | "failed";
  audioRevokeUrl: string | null;
}

export interface PreloadReport {
  durationMs: number;
  totalItems: number;
  settledItems: number;
  imageFallbacks: number;
  audioReady: number;
  audioFailed: number;
  timedOut: boolean;
  assets: Record<string, PreloadedCardAsset>;
}
