import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import rawParams from "../config/gameplay-params.json";
import { AchievementsView } from "./components/AchievementsView";
import { BgmPlayerBar } from "./components/BgmPlayerBar";
import type { PackLaunchOrigin } from "./components/BoosterPack";
import { CardDetailModal } from "./components/CardDetailModal";
import { CodexView } from "./components/CodexView";
import { CollectionsView } from "./components/CollectionsView";
import { GuideModal } from "./components/GuideModal";
import { RevealStage } from "./components/RevealStage";
import { WorkshopView } from "./components/WorkshopView";
import {
  claimAchievement,
  claimAllAchievements,
  evaluateAllAchievements,
} from "./engine/achievements";
import {
  claimAllCollectionTiers,
  claimCollectionTier,
  countClaimableCollectionTiers,
} from "./engine/collections";
import {
  advanceRevealProgress,
  completePendingReveal,
  computePackProbabilities,
  executePull,
  getCreditCost,
  getVisibleOwned,
  isPackUnlocked,
  validatePullRequest,
} from "./engine/drawEngine";
import {
  applyRecoveryToSave,
  computeCreditRecovery,
  xpRequiredForNextLevel,
} from "./engine/economy";
import {
  buildRedeemCodeIndex,
  recordCodeShared,
  redeemSongCode,
} from "./engine/redeemCode";
import {
  createInitialSave,
  exportSaveToJson,
  importSaveFromJson,
  loadSaveFromStorage,
  persistSaveToStorage,
} from "./engine/saveStore";
import {
  craftCardWithShards,
  exchangeShardsForCredits,
  exchangeShardsForLens,
  exchangeShardsForRadar,
  redeemUrSelector,
} from "./engine/workshop";
import { previewPlayer } from "./media/audioPlayer";
import { bgmPlayer } from "./media/bgmPlayer";
import { resolveDataUrl } from "./media/preloader";
import { sfx } from "./media/sfx";
import type {
  BoosterItem,
  CollectionSet,
  FamilyId,
  GameAchievements,
  GameCard,
  GameCatalog,
  GameCollections,
  GameplayParams,
  GuaranteeTicket,
  PackDef,
  PaymentMethod,
  PreloadReport,
  PullRequest,
  ResourceKey,
  ResourcesMap,
  SaveState,
  UserSettings,
} from "./types";

const PARAMS = rawParams as unknown as GameplayParams;

type AppTab = "lobby" | "codex" | "collections" | "achievements" | "workshop";
type PackCategory = "core" | "route" | "era" | "tag" | "bpm" | "artist";

function formatRewardsBrief(rewards: Partial<ResourcesMap>): string {
  return Object.entries(rewards)
    .filter(([, v]) => typeof v === "number" && v > 0)
    .map(([rk, rv]) => `${PARAMS.resources[rk as ResourceKey]?.short || rk} +${rv}`)
    .join(" · ");
}

export default function App() {
  const [catalog, setCatalog] = useState<GameCatalog | null>(null);
  const [collections, setCollections] = useState<GameCollections | null>(null);
  const [achievements, setAchievements] = useState<GameAchievements | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadSlow, setLoadSlow] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [save, setSave] = useState<SaveState>(() => {
    const loaded = loadSaveFromStorage(PARAMS);
    return applyRecoveryToSave(loaded, Date.now(), PARAMS);
  });

  const [activeTab, setActiveTab] = useState<AppTab>("lobby");
  const [packCategory, setPackCategory] = useState<PackCategory>("core");
  const [packQuery, setPackQuery] = useState("");
  const [selectedPackId, setSelectedPackId] = useState<string>("all");
  const [guaranteeTicket, setGuaranteeTicket] = useState<GuaranteeTicket>(null);
  const [booster, setBooster] = useState<BoosterItem>(null);
  const [lastPullRequest, setLastPullRequest] = useState<PullRequest | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [quickCodeInput, setQuickCodeInput] = useState("");
  const [focusCollectionSetId, setFocusCollectionSetId] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState<boolean>(() => !save.settings.hasSeenGuide);
  const [dismissQuickStrip, setDismissQuickStrip] = useState(false);
  const [launchOrigin, setLaunchOrigin] = useState<PackLaunchOrigin | null>(null);

  const [playingCardId, setPlayingCardId] = useState<string | null>(null);
  const [detailState, setDetailState] = useState<{
    card: GameCard;
    report: PreloadReport | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const heroPackRef = useRef<HTMLDivElement | null>(null);
  const prevClaimableRef = useRef<{ col: number; ach: number } | null>(null);

  // Sync muted setting to SFX engine
  useEffect(() => {
    sfx.muted = save.settings.sfxMuted;
  }, [save.settings.sfxMuted]);

  // Sync ambient BGM settings
  useEffect(() => {
    bgmPlayer.setVolume(save.settings.bgmVolume);
    bgmPlayer.setLoungeFx(save.settings.bgmLoungeFx);
    bgmPlayer.setEnabled(save.settings.bgmEnabled);
  }, [save.settings.bgmEnabled, save.settings.bgmVolume, save.settings.bgmLoungeFx]);

  // Persist save on every state change
  useEffect(() => {
    persistSaveToStorage(save);
  }, [save]);

  // Subscribe to preview player state
  useEffect(() => {
    return previewPlayer.subscribe(() => {
      setPlayingCardId(previewPlayer.getPlayingCardId());
    });
  }, []);

  // 1-second tick for live CREDIT natural recovery countdown
  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      setSave((prev) => applyRecoveryToSave(prev, t, PARAMS));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Fetch exported game-catalog.json, game-collections.json, and game-achievements.json
  useEffect(() => {
    let active = true;
    setLoadError(null);
    setLoadSlow(false);
    const ctrl = new AbortController();
    const slowTimer = window.setTimeout(() => {
      if (active) setLoadSlow(true);
    }, 5000);
    const abortTimer = window.setTimeout(() => ctrl.abort(), 35_000);

    Promise.all([
      fetch(resolveDataUrl("game-catalog.json"), { signal: ctrl.signal }).then((r) => {
        if (!r.ok) throw new Error(`加载曲库失败 (HTTP ${r.status})`);
        return r.json() as Promise<GameCatalog>;
      }),
      fetch(resolveDataUrl("game-collections.json"), { signal: ctrl.signal }).then((r) => {
        if (!r.ok) throw new Error(`加载收集组合失败 (HTTP ${r.status})`);
        return r.json() as Promise<GameCollections>;
      }),
      fetch(resolveDataUrl("game-achievements.json"), { signal: ctrl.signal }).then((r) => {
        if (!r.ok) throw new Error(`加载成就配置失败 (HTTP ${r.status})`);
        return r.json() as Promise<GameAchievements>;
      }),
    ])
      .then(([cat, cols, achs]) => {
        if (!active) return;
        window.clearTimeout(slowTimer);
        window.clearTimeout(abortTimer);
        setCatalog(cat);
        setCollections(cols);
        setAchievements(achs);
        bgmPlayer.initPool(cat);
      })
      .catch((err) => {
        if (!active) return;
        window.clearTimeout(slowTimer);
        window.clearTimeout(abortTimer);
        const msg =
          err instanceof DOMException && err.name === "AbortError"
            ? "曲库数据加载超时，请检查网络连接后重试"
            : err instanceof Error
              ? err.message
              : "数据加载失败";
        setLoadError(msg);
      });
    return () => {
      active = false;
      window.clearTimeout(slowTimer);
      window.clearTimeout(abortTimer);
      ctrl.abort();
    };
  }, [reloadTick]);

  const flashToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3400);
  }, []);

  const recovery = useMemo(
    () => computeCreditRecovery(save, nowMs, PARAMS),
    [save, nowMs]
  );

  const visibleOwned = useMemo(() => getVisibleOwned(save), [save]);
  const visibleOwnedCount = Object.keys(visibleOwned).length;

  const codeIndex = useMemo(() => {
    if (!catalog) return new Map<string, string>();
    return buildRedeemCodeIndex(catalog);
  }, [catalog]);

  const claimableStats = useMemo(() => {
    if (!collections) return { claimableCount: 0, completedTotal: 0 };
    return countClaimableCollectionTiers(save, collections);
  }, [save, collections]);

  const evaluatedAchievements = useMemo(() => {
    if (!catalog || !collections || !achievements) return [];
    return evaluateAllAchievements(save, catalog, collections, achievements);
  }, [save, catalog, collections, achievements]);

  const claimableAchCount = useMemo(
    () => evaluatedAchievements.filter((a) => a.claimable).length,
    [evaluatedAchievements]
  );
  const completedAchCount = useMemo(
    () => evaluatedAchievements.filter((a) => a.completed).length,
    [evaluatedAchievements]
  );

  // Non-intrusive toast when new collection tiers or achievements unlock outside active reveal
  useEffect(() => {
    if (!catalog || !collections || !achievements) return;
    if (save.pendingReveal && save.pendingReveal.revealedCount < save.pendingReveal.count) {
      return;
    }
    const prev = prevClaimableRef.current;
    const cur = { col: claimableStats.claimableCount, ach: claimableAchCount };
    if (prev !== null) {
      const gainedCol = cur.col - prev.col;
      const gainedAch = cur.ach - prev.ach;
      if (gainedCol > 0 || gainedAch > 0) {
        const parts: string[] = [];
        if (gainedCol > 0) parts.push(`${gainedCol} 个收集组合档位`);
        if (gainedAch > 0) parts.push(`${gainedAch} 项成就`);
        flashToast(`★ 新解锁可领奖：${parts.join("、")}，前往对应标签页一键领取抽卡资源！`);
      }
    }
    prevClaimableRef.current = cur;
  }, [
    catalog,
    collections,
    achievements,
    save.pendingReveal,
    claimableStats.claimableCount,
    claimableAchCount,
    flashToast,
  ]);

  const selectedPack: PackDef | null = useMemo(() => {
    if (!catalog) return null;
    return catalog.packs.find((p) => p.id === selectedPackId) || catalog.packs[0] || null;
  }, [catalog, selectedPackId]);

  const selectedPackProbs = useMemo(() => {
    if (!catalog || !selectedPack) return null;
    return computePackProbabilities(selectedPack, catalog.cards, save.level, PARAMS);
  }, [catalog, selectedPack, save.level]);

  const selectedPackOwned = useMemo(() => {
    if (!selectedPack) return 0;
    let c = 0;
    for (const id of selectedPack.ids) {
      if (visibleOwned[id]) c += 1;
    }
    return c;
  }, [selectedPack, visibleOwned]);

  const packsByCategory = useMemo(() => {
    if (!catalog) {
      return { core: [], route: [], era: [], tag: [], bpm: [], artist: [] } as Record<
        PackCategory,
        PackDef[]
      >;
    }
    const map: Record<PackCategory, PackDef[]> = {
      core: [],
      route: [],
      era: [],
      tag: [],
      bpm: [],
      artist: [],
    };
    for (const p of catalog.packs) {
      if (p.kind === "standard" || p.kind === "game") {
        map.core.push(p);
      } else if (p.themeGroup === "route") {
        map.route.push(p);
      } else if (p.themeGroup === "era") {
        map.era.push(p);
      } else if (p.themeGroup === "tag") {
        map.tag.push(p);
      } else if (p.themeGroup === "bpm") {
        map.bpm.push(p);
      } else if (p.themeGroup === "artist") {
        map.artist.push(p);
      }
    }
    return map;
  }, [catalog]);

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSave((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const handlePlayPreview = useCallback(
    (card: GameCard, durationSec: 15 | 30, report: PreloadReport | null = null) => {
      const preloadedUrl = report?.assets[card.id]?.audioSrc;
      const url = preloadedUrl || card.preview?.[0];
      if (!url) return;
      previewPlayer.play(card.id, url, durationSec);
      setSave((prev) => {
        const seen = prev.stats.uniquePreviewsPlayed.includes(card.id)
          ? prev.stats.uniquePreviewsPlayed
          : [...prev.stats.uniquePreviewsPlayed, card.id];
        return {
          ...prev,
          stats: {
            ...prev.stats,
            previewsPlayed: prev.stats.previewsPlayed + 1,
            uniquePreviewsPlayed: seen,
          },
        };
      });
    },
    []
  );

  const handleOpenDetail = useCallback(
    (card: GameCard, report: PreloadReport | null = null) => {
      setDetailState({ card, report });
      setSave((prev) => {
        if (prev.stats.uniqueDetailsViewed.includes(card.id)) return prev;
        return {
          ...prev,
          stats: {
            ...prev.stats,
            uniqueDetailsViewed: [...prev.stats.uniqueDetailsViewed, card.id],
          },
        };
      });
      const hasUrl = Boolean(report?.assets[card.id]?.audioSrc || card.preview?.[0]);
      if (!hasUrl && import.meta.env.DEV) {
        void fetch("/api/resolve-previews", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: [{ id: card.id, title: card.title, artist: card.artist }] }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              data: {
                resolved?: Record<
                  string,
                  { url: string | null; source: string; matchType: string | null; albumName: string | null }
                >;
              } | null
            ) => {
              const rec = data?.resolved?.[card.id];
              if (rec?.url) {
                card.preview = [rec.url, rec.source, rec.matchType || "exact", rec.albumName];
                setDetailState((cur) => (cur && cur.card.id === card.id ? { ...cur, card: { ...card } } : cur));
              }
            }
          )
          .catch(() => {});
      }
    },
    []
  );

  const handleCopyRedeemCode = useCallback(
    (card: GameCard, text: string, label: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).catch(() => {});
      }
      setSave((prev) => recordCodeShared(prev));
      flashToast(`已复制「${card.title}」的${label}，快分享给朋友吧！`);
    },
    [flashToast]
  );

  const handleRedeemCode = useCallback(
    (rawInput: string) => {
      if (!catalog) return;
      try {
        const res = redeemSongCode(save, rawInput, catalog, PARAMS, codeIndex, Date.now());
        setSave(res.save);
        sfx.unlock();
        sfx.playCardFlip(res.card.tier);
        flashToast(`兑换成功！获得 [${res.card.tier}] ${res.card.title}（+${res.xpGained} XP）`);
        handleOpenDetail(res.card, null);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "兑换失败");
      }
    },
    [catalog, save, codeIndex, flashToast, handleOpenDetail]
  );

  const startPull = useCallback(
    (req: PullRequest) => {
      if (!catalog) return;
      const pack = catalog.packs.find((p) => p.id === req.packId);
      if (!pack) return;
      sfx.unlock();
      previewPlayer.stop();

      // Capture the Lobby pack card's exact viewport coordinates so the BoosterPack physically flies out of it
      const rect = heroPackRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = Math.max(-420, Math.min(420, cx - window.innerWidth / 2));
        const dy = Math.max(-340, Math.min(340, cy - window.innerHeight / 2));
        const scale = Math.max(0.46, Math.min(0.84, rect.width / 350));
        setLaunchOrigin({ dx, dy, scale });
      } else {
        setLaunchOrigin({ dx: 0, dy: 240, scale: 0.62 });
      }

      const now = Date.now();
      try {
        const { save: nextSave } = executePull(save, catalog, pack, req, PARAMS, now);
        setSave(nextSave);
        setLastPullRequest(req);
        setGuaranteeTicket(null);
        setBooster(null);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "无法抽卡");
      }
    },
    [catalog, save, flashToast]
  );

  const handleRepeatPull = useCallback(() => {
    if (!catalog || !save.pendingReveal) return;
    setLaunchOrigin({ dx: 0, dy: 260, scale: 0.6 });
    const baseReq: PullRequest = lastPullRequest
      ? {
          packId: lastPullRequest.packId,
          count: lastPullRequest.count,
          payment: "credits",
        }
      : {
          packId: save.pendingReveal.packId,
          count: save.pendingReveal.count,
          payment: "credits",
        };
    const cleared = completePendingReveal(save);
    const pack = catalog.packs.find((p) => p.id === baseReq.packId);
    if (!pack) {
      setSave(cleared);
      return;
    }
    const now = Date.now();
    try {
      const { save: nextSave } = executePull(cleared, catalog, pack, baseReq, PARAMS, now);
      setSave(nextSave);
      setLastPullRequest(baseReq);
    } catch (err) {
      setSave(cleared);
      flashToast(err instanceof Error ? err.message : "CREDIT 不足，已返回大厅");
    }
  }, [catalog, save, lastPullRequest, flashToast]);

  const handleClaimCollectionTier = useCallback(
    (set: CollectionSet, tierIndex: number) => {
      try {
        const res = claimCollectionTier(save, set, tierIndex);
        setSave(res.save);
        flashToast(`领取「${set.name}」奖励：${formatRewardsBrief(res.rewards)}`);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "领取失败");
      }
    },
    [save, flashToast]
  );

  const handleClaimAllCollectionTiers = useCallback(() => {
    if (!collections) return;
    const res = claimAllCollectionTiers(save, collections);
    if (res.claimedCount === 0) return;
    setSave(res.save);
    flashToast(`一键领取 ${res.claimedCount} 个组合档位：${formatRewardsBrief(res.totalRewards)}`);
  }, [collections, save, flashToast]);

  const handleClaimAchievement = useCallback(
    (achievementId: string) => {
      if (!catalog || !collections || !achievements) return;
      try {
        const res = claimAchievement(save, achievementId, catalog, collections, achievements);
        setSave(res.save);
        flashToast(`领取成就「${res.def.name}」：${formatRewardsBrief(res.rewards)}`);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "领取失败");
      }
    },
    [catalog, collections, achievements, save, flashToast]
  );

  const handleClaimAllAchievements = useCallback(() => {
    if (!catalog || !collections || !achievements) return;
    const res = claimAllAchievements(save, catalog, collections, achievements);
    if (res.claimedCount === 0) return;
    setSave(res.save);
    flashToast(`一键领取 ${res.claimedCount} 项成就：${formatRewardsBrief(res.totalRewards)}`);
  }, [catalog, collections, achievements, save, flashToast]);

  const handleExchangeCredits = useCallback(() => {
    try {
      const res = exchangeShardsForCredits(save, PARAMS);
      setSave(res.save);
      flashToast(`消耗 ${res.cost} 碎片，兑换 +${res.gainedCredits} CREDIT`);
    } catch (err) {
      flashToast(err instanceof Error ? err.message : "兑换失败");
    }
  }, [save, flashToast]);

  const handleExchangeRadar = useCallback(() => {
    try {
      const res = exchangeShardsForRadar(save, PARAMS);
      setSave(res.save);
      flashToast(`消耗 ${res.cost} 碎片，兑换 新曲雷达 ×1`);
    } catch (err) {
      flashToast(err instanceof Error ? err.message : "兑换失败");
    }
  }, [save, flashToast]);

  const handleExchangeLens = useCallback(
    (family: FamilyId) => {
      try {
        const res = exchangeShardsForLens(save, family, PARAMS);
        setSave(res.save);
        flashToast(`消耗 ${res.cost} 碎片，兑换 ${PARAMS.resources[res.lensKey].label} ×1`);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "兑换失败");
      }
    },
    [save, flashToast]
  );

  const handleCraftCard = useCallback(
    (card: GameCard) => {
      try {
        const res = craftCardWithShards(save, card, PARAMS, Date.now());
        setSave(res.save);
        sfx.unlock();
        sfx.playCardFlip(card.tier);
        flashToast(`消耗 ${res.cost} 碎片，成功铸造 [${card.tier}] ${card.title}`);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "铸造失败");
      }
    },
    [save, flashToast]
  );

  const handleRedeemUrSelector = useCallback(
    (card: GameCard) => {
      try {
        const res = redeemUrSelector(save, card, Date.now());
        setSave(res.save);
        sfx.unlock();
        sfx.playCardFlip("UR");
        flashToast(`使用 UR 自选券，迎回殿堂曲 [UR] ${card.title}！`);
        handleOpenDetail(card, null);
      } catch (err) {
        flashToast(err instanceof Error ? err.message : "自选失败");
      }
    },
    [save, flashToast, handleOpenDetail]
  );

  const handleExportSave = useCallback(() => {
    const json = exportSaveToJson(save);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rhythmcards-save-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashToast("已导出本地存档 JSON 文件");
  }, [save, flashToast]);

  const handleImportSaveFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = importSaveFromJson(String(reader.result || ""), PARAMS, Date.now());
          previewPlayer.stop();
          setSave(applyRecoveryToSave(imported, Date.now(), PARAMS));
          flashToast(
            `存档导入成功！Lv.${imported.level} · 已收 ${Object.keys(imported.owned).length} 首`
          );
        } catch (err) {
          flashToast(err instanceof Error ? err.message : "存档导入失败");
        }
      };
      reader.readAsText(file, "utf-8");
    },
    [flashToast]
  );

  const handleResetSave = useCallback(() => {
    previewPlayer.stop();
    const fresh = createInitialSave((Date.now() ^ 0x20261204) >>> 0, PARAMS, Date.now());
    fresh.settings.hasSeenGuide = true;
    setSave(fresh);
    setGuaranteeTicket(null);
    setBooster(null);
    setDismissQuickStrip(false);
    prevClaimableRef.current = { col: 0, ach: 0 };
    flashToast("已重置本地存档（初始 30 CREDIT + 1 SR+券 + 1 新曲雷达）");
  }, [flashToast]);

  const handleCloseGuide = useCallback(() => {
    setShowGuide(false);
    setSave((prev) =>
      prev.settings.hasSeenGuide
        ? prev
        : { ...prev, settings: { ...prev.settings, hasSeenGuide: true } }
    );
  }, []);

  const handleJumpToPack = useCallback(
    (packId: string) => {
      if (!catalog) return;
      const target = catalog.packs.find((p) => p.id === packId);
      if (!target) return;
      setSelectedPackId(target.id);
      if (target.kind === "standard" || target.kind === "game") {
        setPackCategory("core");
      } else if (target.themeGroup) {
        setPackCategory(target.themeGroup as PackCategory);
      }
      setActiveTab("lobby");
    },
    [catalog]
  );

  const handleJumpToCollectionSet = useCallback((set: CollectionSet) => {
    setFocusCollectionSetId(set.id);
    setActiveTab("collections");
  }, []);

  if (loadError) {
    return (
      <div className="boot-screen">
        <h1>RhythmCards</h1>
        <p className="err-text">{loadError}</p>
        <p className="detail-subtle">
          首次打开需下载约 1.8 MB 曲库数据，移动端或弱网环境下偶发超时时可点击重试。
        </p>
        <button
          type="button"
          className="primary-btn"
          onClick={() => setReloadTick((n) => n + 1)}
        >
          重新加载
        </button>
      </div>
    );
  }

  if (!catalog || !collections || !achievements || !selectedPack || !selectedPackProbs) {
    return (
      <div className="boot-screen">
        <div className="eq-bars" aria-hidden="true">
          <i /><i /><i /><i /><i />
        </div>
        <h1>RhythmCards</h1>
        <p className="detail-subtle">正在加载 4,211 首真实音游曲库、453 组收集组合与 102 项成就…</p>
        {loadSlow && (
          <p className="detail-subtle">曲库压缩包约 1.8 MB，移动端网络较慢时请稍候…</p>
        )}
      </div>
    );
  }

  const singleCost = getCreditCost(selectedPack, 1, PARAMS);
  const tenCost = getCreditCost(selectedPack, 10, PARAMS);
  const packUnlocked = isPackUnlocked(selectedPack, save, catalog);

  const gameTicketKey: ResourceKey | null =
    selectedPack.kind === "game" && selectedPack.game
      ? (`ticket_${selectedPack.game}` as ResourceKey)
      : null;
  const canUseGameTicket = Boolean(gameTicketKey && save.resources[gameTicketKey] > 0);
  const canUseThemePass = selectedPack.kind === "theme" && save.resources.theme_pass > 0;
  const canUseUrSignal =
    save.resources.ur_signal > 0 && selectedPack.ids.some((id) => catalog.cards[id]?.tier === "UR");

  const checkSingle = validatePullRequest(
    save,
    catalog,
    selectedPack,
    {
      packId: selectedPack.id,
      count: 1,
      payment: "credits",
      guaranteeTicket,
      booster: booster === "radar" ? null : booster,
    },
    PARAMS
  );
  const checkTen = validatePullRequest(
    save,
    catalog,
    selectedPack,
    {
      packId: selectedPack.id,
      count: 10,
      payment: "credits",
      guaranteeTicket,
      booster,
    },
    PARAMS
  );

  const repeatPack = save.pendingReveal
    ? catalog.packs.find((p) => p.id === save.pendingReveal!.packId) || selectedPack
    : selectedPack;
  const repeatCount = save.pendingReveal?.count || 10;
  const repeatCost = getCreditCost(repeatPack, repeatCount, PARAMS);
  const canRepeatPull = save.resources.credits >= repeatCost;

  const visiblePacksInCat = packsByCategory[packCategory].filter((p) => {
    const q = packQuery.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
  });

  const recentOwnedCards = Object.entries(visibleOwned)
    .sort((a, b) => b[1].firstAt - a[1].firstAt)
    .slice(0, 8)
    .map(([id, info]) => ({ card: catalog.cards[id], info }))
    .filter((x) => Boolean(x.card));

  const nonZeroTickets = (
    [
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
    ] as ResourceKey[]
  ).filter((k) => save.resources[k] > 0);

  return (
    <div className="app-shell">
      {/* TOP HUD */}
      <header className="top-hud">
        <div className="hud-brand">
          <div className="brand-bars" aria-hidden="true">
            <i /><i /><i />
          </div>
          <div>
            <strong>RhythmCards</strong>
            <span>4,211 首真实音游歌曲收藏</span>
          </div>
        </div>

        <BgmPlayerBar
          catalog={catalog}
          bgmEnabled={save.settings.bgmEnabled}
          bgmVolume={save.settings.bgmVolume}
          bgmLoungeFx={save.settings.bgmLoungeFx}
          onUpdateBgmSettings={(patch) => handleUpdateSettings(patch)}
          onOpenCard={(c) => handleOpenDetail(c, null)}
        />

        <div className="hud-resources">
          <div className="res-pill res-credits">
            <span className="res-label">CREDIT</span>
            <strong>
              {save.resources.credits}
              <small>/{PARAMS.credit_recovery.natural_cap}</small>
            </strong>
            <span className="res-sub">
              {recovery.secondsToNextCredit !== null
                ? `${recovery.secondsToNextCredit}s +1`
                : "已蓄满"}
            </span>
          </div>

          <div className="res-pill">
            <span className="res-label">碎片</span>
            <strong>{save.resources.shards}</strong>
          </div>

          <div className="res-pill">
            <span className="res-label">Lv.{save.level}</span>
            <strong>
              {save.level >= PARAMS.leveling.max_level
                ? "MAX"
                : `${save.xp}/${xpRequiredForNextLevel(save.level, PARAMS)}`}
            </strong>
            <span className="res-sub">
              高档 +{((save.level - 1) * PARAMS.leveling.high_tier_weight_growth_per_level * 100).toFixed(1)}%
            </span>
          </div>

          <button
            type="button"
            className="hud-guide-btn"
            onClick={() => setShowGuide(true)}
            title="随时查阅完整玩法规则、保底概率、道具说明与固定兑换码指南"
          >
            📖 玩法指南
          </button>
        </div>
      </header>

      {/* PRIMARY MODE NAVIGATION */}
      <nav className="app-nav" aria-label="主功能导航">
        <button
          type="button"
          className={`nav-tab ${activeTab === "lobby" ? "nav-tab-active" : ""}`}
          onClick={() => setActiveTab("lobby")}
        >
          抽卡大厅
          <span className="nav-sub">{catalog.packs.length} 包</span>
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === "codex" ? "nav-tab-active" : ""}`}
          onClick={() => setActiveTab("codex")}
        >
          歌曲图鉴
          <span className="nav-sub">
            {visibleOwnedCount}/{catalog.cardCount}
          </span>
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === "collections" ? "nav-tab-active" : ""}`}
          onClick={() => setActiveTab("collections")}
        >
          收集组合
          <span className="nav-sub">{collections.totalSets}</span>
          {claimableStats.claimableCount > 0 && (
            <span className="badge-dot">{claimableStats.claimableCount} 可领</span>
          )}
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === "achievements" ? "nav-tab-active" : ""}`}
          onClick={() => setActiveTab("achievements")}
        >
          成就
          <span className="nav-sub">
            {completedAchCount}/{achievements.totalAchievements}
          </span>
          {claimableAchCount > 0 && (
            <span className="badge-dot">{claimableAchCount} 可领</span>
          )}
        </button>

        <button
          type="button"
          className={`nav-tab ${activeTab === "workshop" ? "nav-tab-active" : ""}`}
          onClick={() => setActiveTab("workshop")}
        >
          工坊 &amp; 兑换码
          {save.resources.ur_selector > 0 && (
            <span className="badge-dot">UR自选 ×{save.resources.ur_selector}</span>
          )}
        </button>
      </nav>

      {nonZeroTickets.length > 0 && (
        <div className="ticket-strip" aria-label="持有抽卡道具与券">
          <span className="strip-label">道具背包：</span>
          {nonZeroTickets.map((k) => (
            <span key={k} className="bag-chip">
              {PARAMS.resources[k].short} <b>×{save.resources[k]}</b>
            </span>
          ))}
        </div>
      )}

      {/* TAB 1: LOBBY */}
      {activeTab === "lobby" && (
        <main className="lobby-layout">
          <section className="lobby-main">
            {!dismissQuickStrip &&
              (save.stats.totalDraws < 20 ||
                (save.claimedCollectionTiers.length === 0 && save.claimedAchievements.length === 0)) && (
                <section className="onboarding-strip" aria-label="新手快速指南">
                  <div className="onboarding-head">
                    <div>
                      <strong>新手 3 步快速上手</strong>
                      <span className="detail-subtle">
                        {" "}
                        · CREDIT 每 40 秒恢复 +1（上限 100），10 抽保底 R+ / 50 抽保底 SSR+，无每日任务
                      </span>
                    </div>
                    <div className="onboarding-actions">
                      <button
                        type="button"
                        className="mini-btn mini-btn-active"
                        onClick={() => setShowGuide(true)}
                      >
                        查看完整规则与道具说明
                      </button>
                      <button
                        type="button"
                        className="mini-btn mini-btn-ghost"
                        onClick={() => setDismissQuickStrip(true)}
                      >
                        收起
                      </button>
                    </div>
                  </div>
                  <div className="onboarding-steps">
                    <div className={`ob-step ${save.stats.totalDraws > 0 ? "ob-done" : ""}`}>
                      <span>{save.stats.totalDraws > 0 ? "✓" : "1"}</span>
                      <div>
                        <b>投币开包</b>
                        <small>下方直接点「单抽」或「十连」，可先勾选自带 SR+券 / 新曲雷达</small>
                      </div>
                    </div>
                    <div className={`ob-step ${save.stats.uniqueDetailsViewed.length > 0 ? "ob-done" : ""}`}>
                      <span>{save.stats.uniqueDetailsViewed.length > 0 ? "✓" : "2"}</span>
                      <div>
                        <b>看六维与固定分享码</b>
                        <small>点开已拥有歌曲详情，可听歌、看六维与复制固定码分享给好友</small>
                      </div>
                    </div>
                    <div
                      className={`ob-step ${
                        save.claimedCollectionTiers.length > 0 || save.claimedAchievements.length > 0
                          ? "ob-done"
                          : ""
                      }`}
                    >
                      <span>
                        {save.claimedCollectionTiers.length > 0 || save.claimedAchievements.length > 0
                          ? "✓"
                          : "3"}
                      </span>
                      <div>
                        <b>领组合与成就资源</b>
                        <small>去「收集组合」或「成就」一键领取机种券、通行证与升格券</small>
                      </div>
                    </div>
                  </div>
                </section>
              )}

            <div className="pack-selector-panel">
              <div className="panel-head">
                <h2>选择卡包（共 {catalog.packs.length} 包）</h2>
                {packCategory === "artist" && (
                  <input
                    type="search"
                    className="search-input search-input-sm"
                    placeholder="搜索 55 位作曲家包…"
                    value={packQuery}
                    onChange={(e) => setPackQuery(e.target.value)}
                  />
                )}
              </div>

              <div className="pack-cat-tabs">
                {(
                  [
                    { key: "core", label: `标准与四机种 (${packsByCategory.core.length})` },
                    { key: "route", label: `三路线 (${packsByCategory.route.length})` },
                    { key: "era", label: `收录年代 (${packsByCategory.era.length})` },
                    { key: "tag", label: `特色词条 (${packsByCategory.tag.length})` },
                    { key: "bpm", label: `BPM (${packsByCategory.bpm.length})` },
                    { key: "artist", label: `作曲家 (${packsByCategory.artist.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    className={`tab-pill ${packCategory === tab.key ? "tab-pill-active" : ""}`}
                    onClick={() => {
                      setPackCategory(tab.key);
                      setPackQuery("");
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className={packCategory === "core" ? "pack-pills" : "theme-pack-grid"}>
                {visiblePacksInCat.map((p) => {
                  const unlocked = isPackUnlocked(p, save, catalog);
                  let ownedInPack = 0;
                  for (const id of p.ids) {
                    if (visibleOwned[id]) ownedInPack += 1;
                  }
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`${packCategory === "core" ? "pack-pill" : "theme-pill"} ${
                        selectedPack.id === p.id ? "pack-pill-active" : ""
                      } ${unlocked ? "" : "theme-locked"}`}
                      onClick={() => setSelectedPackId(p.id)}
                    >
                      <strong>{p.name}</strong>
                      <span>
                        {unlocked
                          ? `${ownedInPack}/${p.ids.length} 首`
                          : p.unlock.type === "level"
                            ? `🔒 Lv.${p.unlock.level} 解锁`
                            : p.unlock.type === "artist_owned"
                              ? `🔒 拥有 ${p.unlock.count} 首解锁`
                              : `${p.ids.length} 首`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <section className="stage-hero-card">
              <div className="hero-pack-visual">
                <div className="mini-booster-preview" ref={heroPackRef}>
                  <span className="pack-emblem">RHYTHMCARDS</span>
                  <h3>{selectedPack.name}</h3>
                  <p>{selectedPack.description}</p>
                  <div className="hero-pack-meta">
                    <span>曲库 {selectedPack.ids.length.toLocaleString()} 首</span>
                    <span>
                      已收 {selectedPackOwned} / {selectedPack.ids.length} (
                      {((selectedPackOwned / Math.max(1, selectedPack.ids.length)) * 100).toFixed(1)}%)
                    </span>
                  </div>
                </div>

                <div className="pity-status-bar">
                  <div className="pity-item">
                    <span>R+ 共享小保底</span>
                    <strong>
                      {save.pityR} / {PARAMS.pity.r_plus_every}
                    </strong>
                  </div>
                  <div className="pity-item">
                    <span>SSR+ 共享大保底</span>
                    <strong>
                      {save.pitySsr} / {PARAMS.pity.ssr_plus_every}
                    </strong>
                  </div>
                  <div className="pity-item">
                    <span>图鉴保护</span>
                    <strong>未拥有 ×{booster === "radar" ? 10 : 3}</strong>
                  </div>
                </div>
              </div>

              {/* OPTIONAL BOOSTERS & GUARANTEE TICKETS */}
              <div className="booster-bar">
                <span className="booster-title">
                  可选附加道具（单抽/十连前勾选，悬停看效果 · 雷达仅十连生效）：
                </span>
                <div className="booster-chips">
                  <button
                    type="button"
                    disabled={save.resources.sr_ticket <= 0}
                    title="保证本轮抽卡至少出现 1 张 SR 及以上歌曲"
                    className={`booster-btn ${guaranteeTicket === "sr_ticket" ? "booster-on" : ""}`}
                    onClick={() =>
                      setGuaranteeTicket((cur) => (cur === "sr_ticket" ? null : "sr_ticket"))
                    }
                  >
                    SR+ 保底券 ({save.resources.sr_ticket})
                  </button>
                  <button
                    type="button"
                    disabled={save.resources.ssr_ticket <= 0}
                    title="保证本轮抽卡至少出现 1 张 SSR 及以上歌曲"
                    className={`booster-btn ${guaranteeTicket === "ssr_ticket" ? "booster-on" : ""}`}
                    onClick={() =>
                      setGuaranteeTicket((cur) => (cur === "ssr_ticket" ? null : "ssr_ticket"))
                    }
                  >
                    SSR+ 保底券 ({save.resources.ssr_ticket})
                  </button>
                  <button
                    type="button"
                    disabled={save.resources.radar <= 0}
                    title="十连专用：未拥有曲目权重从 ×3 暴涨至 ×10，大幅减少重复"
                    className={`booster-btn ${booster === "radar" ? "booster-on" : ""}`}
                    onClick={() => setBooster((cur) => (cur === "radar" ? null : "radar"))}
                  >
                    新曲雷达 ×10 ({save.resources.radar})
                  </button>
                  {(["lens_challenge", "lens_quirk", "lens_popularity"] as const).map((lk) => (
                    <button
                      key={lk}
                      type="button"
                      disabled={save.resources[lk] <= 0}
                      title="SR 及以上出货时，命中对应特长路线的曲目权重提升至 ×5"
                      className={`booster-btn ${booster === lk ? "booster-on" : ""}`}
                      onClick={() => setBooster((cur) => (cur === lk ? null : lk))}
                    >
                      {PARAMS.resources[lk].short} ({save.resources[lk]})
                    </button>
                  ))}
                </div>
              </div>

              {/* DRAW ACTIONS */}
              <div className="draw-cta-row">
                <button
                  type="button"
                  className="secondary-btn draw-btn"
                  disabled={!packUnlocked || !checkSingle.ok}
                  title={checkSingle.ok ? "" : checkSingle.reason}
                  onClick={() =>
                    startPull({
                      packId: selectedPack.id,
                      count: 1,
                      payment: "credits",
                      guaranteeTicket,
                      booster: booster === "radar" ? null : booster,
                    })
                  }
                >
                  <strong>单抽 1 张</strong>
                  <span>{singleCost} CREDIT</span>
                </button>

                <button
                  type="button"
                  className="primary-btn draw-btn"
                  disabled={!packUnlocked || !checkTen.ok}
                  title={checkTen.ok ? "" : checkTen.reason}
                  onClick={() =>
                    startPull({
                      packId: selectedPack.id,
                      count: 10,
                      payment: "credits",
                      guaranteeTicket,
                      booster,
                    })
                  }
                >
                  <strong>十连 10 张（逐张按顺序揭示）</strong>
                  <span>{tenCost} CREDIT · 保底 R+</span>
                </button>

                {(canUseGameTicket || canUseThemePass) && (
                  <button
                    type="button"
                    className="ticket-btn draw-btn"
                    disabled={!packUnlocked}
                    onClick={() =>
                      startPull({
                        packId: selectedPack.id,
                        count: 10,
                        payment: (canUseGameTicket ? "game_ticket" : "theme_pass") as PaymentMethod,
                        guaranteeTicket,
                        booster,
                      })
                    }
                  >
                    <strong>{canUseGameTicket ? "使用机种十连券" : "使用主题通行证"}</strong>
                    <span>免 CREDIT 抽 10 张</span>
                  </button>
                )}

                {canUseUrSignal && (
                  <button
                    type="button"
                    className="ur-btn draw-btn"
                    disabled={!packUnlocked}
                    onClick={() =>
                      startPull({
                        packId: selectedPack.id,
                        count: 1,
                        payment: "ur_signal",
                      })
                    }
                  >
                    <strong>使用 UR 信号券</strong>
                    <span>必出 1 张 UR</span>
                  </button>
                )}
              </div>
              {!packUnlocked && (
                <p className="locked-note">
                  此主题包尚未解锁：
                  {selectedPack.unlock.type === "level"
                    ? `达到 Lv.${selectedPack.unlock.level} 自动解锁`
                    : selectedPack.unlock.type === "artist_owned"
                      ? `收集 ${selectedPack.unlock.count} 首「${selectedPack.unlock.artist}」曲目后解锁`
                      : ""}
                </p>
              )}
            </section>
          </section>

          {/* RIGHT SIDEBAR */}
          <aside className="lobby-side">
            <section className="side-card">
              <h3>当前包实时出货率（含 Lv.{save.level} 成长）</h3>
              <div className="rate-list">
                {PARAMS.tiers.map((tier) => {
                  const prob = selectedPackProbs[tier];
                  const cnt = selectedPack.ids.filter((id) => catalog.cards[id]?.tier === tier).length;
                  return (
                    <div key={tier} className="rate-row">
                      <span className={`tier-pill tier-pill-${tier.toLowerCase()}`}>{tier}</span>
                      <span className="rate-cnt">{cnt} 曲</span>
                      <div className="rate-bar-mini">
                        <div
                          className={`rate-bar-fill tier-fill-${tier.toLowerCase()}`}
                          style={{ width: `${Math.max(prob > 0 ? 3 : 0, Math.round(prob * 100))}%` }}
                        />
                      </div>
                      <strong className="rate-pct">{(prob * 100).toFixed(2)}%</strong>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* QUICK SONG REDEEM CODE WIDGET */}
            <section className="side-card side-card-redeem">
              <div className="panel-head">
                <h3>歌曲兑换码</h3>
                <button
                  type="button"
                  className="mini-btn mini-btn-ghost"
                  onClick={() => setActiveTab("workshop")}
                >
                  我的分享码 →
                </button>
              </div>
              <p className="detail-subtle">输入好友分享的固定歌曲码（如 RC-XXXX-XXXX），直接兑换该曲卡片。</p>
              <form
                className="quick-redeem-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickCodeInput.trim()) return;
                  handleRedeemCode(quickCodeInput);
                  setQuickCodeInput("");
                }}
              >
                <input
                  type="text"
                  className="search-input"
                  placeholder="粘贴兑换码或分享文案…"
                  value={quickCodeInput}
                  onChange={(e) => setQuickCodeInput(e.target.value)}
                />
                <button type="submit" className="mini-btn mini-btn-active" disabled={!quickCodeInput.trim()}>
                  兑换
                </button>
              </form>
            </section>

            <section className="side-card">
              <div className="panel-head">
                <h3>本地收藏进度</h3>
                <span className="detail-subtle">
                  {visibleOwnedCount} / {catalog.cardCount.toLocaleString()}
                </span>
              </div>
              <div className="mini-stat-grid">
                <div>
                  <span>总抽数</span>
                  <strong>{save.stats.totalDraws}</strong>
                </div>
                <div>
                  <span>恢复加速</span>
                  <strong>+{recovery.speedBonusPct}%</strong>
                </div>
                <div>
                  <span>组合达成</span>
                  <strong>{claimableStats.completedTotal} 档</strong>
                </div>
              </div>
              {recentOwnedCards.length === 0 ? (
                <p className="detail-subtle">尚未抽取歌曲。点击「单抽」或「十连」开始收藏！</p>
              ) : (
                <div className="recent-list">
                  {recentOwnedCards.map(({ card, info }) => (
                    <button
                      key={card.id}
                      type="button"
                      className="recent-row"
                      onClick={() => handleOpenDetail(card, null)}
                    >
                      <span className={`tier-pill tier-pill-${card.tier.toLowerCase()}`}>{card.tier}</span>
                      <span className="recent-title">{card.title}</span>
                      <span className="detail-subtle">×{info.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="side-card">
              <h3>体验设置与存档管理</h3>
              <div className="settings-list">
                <label>
                  <input
                    type="checkbox"
                    checked={save.settings.bgmEnabled}
                    onChange={(e) => handleUpdateSettings({ bgmEnabled: e.target.checked })}
                  />
                  <span>空闲时随机播放曲库背景音乐（试听/揭示自动暂停）</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={save.settings.bgmLoungeFx}
                    onChange={(e) => handleUpdateSettings({ bgmLoungeFx: e.target.checked })}
                  />
                  <span>大厅 BGM 遥远回声 / 休息室电梯音响效果</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={save.settings.autoPreview}
                    onChange={(e) => handleUpdateSettings({ autoPreview: e.target.checked })}
                  />
                  <span>翻卡自动试听（全稀有度曲目均预加载）</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={save.settings.stopSkipOnSsr}
                    onChange={(e) => handleUpdateSettings({ stopSkipOnSsr: e.target.checked })}
                  />
                  <span>跳过时遇到 SSR/UR 自动暂停</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={save.settings.reducedMotion}
                    onChange={(e) => handleUpdateSettings({ reducedMotion: e.target.checked })}
                  />
                  <span>减少动态效果（跳过 BPM 倒数与粒子）</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={save.settings.sfxMuted}
                    onChange={(e) => handleUpdateSettings({ sfxMuted: e.target.checked })}
                  />
                  <span>关闭界面合成音效</span>
                </label>
              </div>
              <div className="settings-actions">
                <button type="button" className="mini-btn mini-btn-ghost" onClick={handleExportSave}>
                  导出存档 JSON
                </button>
                <button
                  type="button"
                  className="mini-btn mini-btn-ghost"
                  onClick={() => fileInputRef.current?.click()}
                >
                  导入存档
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: "none" }}
                  onChange={handleImportSaveFile}
                />
                <button type="button" className="mini-btn mini-btn-ghost" onClick={handleResetSave}>
                  重置存档
                </button>
              </div>
              <div className="settings-debug-row">
                <span className="detail-subtle">原型调试：</span>
                <button
                  type="button"
                  className="mini-btn mini-btn-ghost"
                  onClick={() => {
                    setSave((prev) => ({
                      ...prev,
                      resources: {
                        ...prev.resources,
                        credits: prev.resources.credits + 50,
                        ssr_ticket: prev.resources.ssr_ticket + 1,
                        ur_signal: prev.resources.ur_signal + 1,
                      },
                    }));
                    flashToast("测试调试：+50 CREDIT · +1 SSR+券 · +1 UR 信号券");
                  }}
                >
                  +50 CR / SSR+ / UR券
                </button>
              </div>
            </section>
          </aside>
        </main>
      )}

      {/* TAB 2: SONG CODEX */}
      {activeTab === "codex" && (
        <CodexView
          catalog={catalog}
          params={PARAMS}
          save={save}
          onOpenCard={(c) => handleOpenDetail(c, null)}
          onCopyRedeemCode={handleCopyRedeemCode}
        />
      )}

      {/* TAB 3: COLLECTIONS */}
      {activeTab === "collections" && (
        <CollectionsView
          collections={collections}
          catalog={catalog}
          params={PARAMS}
          save={save}
          focusSetId={focusCollectionSetId}
          onClaimTier={handleClaimCollectionTier}
          onClaimAllTiers={handleClaimAllCollectionTiers}
          onOpenCard={(c) => handleOpenDetail(c, null)}
          onSelectPack={handleJumpToPack}
        />
      )}

      {/* TAB 4: ACHIEVEMENTS */}
      {activeTab === "achievements" && (
        <AchievementsView
          achievements={achievements}
          evaluated={evaluatedAchievements}
          params={PARAMS}
          onClaim={handleClaimAchievement}
          onClaimAll={handleClaimAllAchievements}
        />
      )}

      {/* TAB 5: WORKSHOP & REDEEM CODES */}
      {activeTab === "workshop" && (
        <WorkshopView
          catalog={catalog}
          params={PARAMS}
          save={save}
          codeIndex={codeIndex}
          onRedeemCode={handleRedeemCode}
          onCopyRedeemCode={handleCopyRedeemCode}
          onExchangeCredits={handleExchangeCredits}
          onExchangeRadar={handleExchangeRadar}
          onExchangeLens={handleExchangeLens}
          onCraftCard={handleCraftCard}
          onRedeemUrSelector={handleRedeemUrSelector}
          onOpenCard={(c) => handleOpenDetail(c, null)}
        />
      )}

      {/* ACTIVE PRELOAD GATE + ONE-BY-ONE REVEAL STAGE */}
      {save.pendingReveal && (
        <RevealStage
          pending={save.pendingReveal}
          catalog={catalog}
          params={PARAMS}
          settings={save.settings}
          launchOrigin={launchOrigin}
          canRepeatPull={canRepeatPull}
          repeatLabel={
            canRepeatPull
              ? `再来一次${repeatCount === 10 ? "十连" : "单抽"} (${repeatCost} CR)`
              : `CREDIT 不足 (需 ${repeatCost})`
          }
          playingCardId={playingCardId}
          onUpdateSettings={handleUpdateSettings}
          onAdvanceReveal={(n) => setSave((prev) => advanceRevealProgress(prev, n))}
          onOpenDetail={(card, rep) => handleOpenDetail(card, rep)}
          onPlayPreview={(card, dur, rep) => handlePlayPreview(card, dur, rep)}
          onStopPreview={() => previewPlayer.stop()}
          onFinishToLobby={() => {
            previewPlayer.stop();
            setSave((prev) => completePendingReveal(prev));
          }}
          onRepeatPull={handleRepeatPull}
        />
      )}

      {/* CARD DETAIL MODAL */}
      {detailState && (
        <CardDetailModal
          card={detailState.card}
          catalog={catalog}
          collections={collections}
          visibleOwned={visibleOwned}
          preloaded={detailState.report?.assets[detailState.card.id]}
          ownedInfo={visibleOwned[detailState.card.id] || null}
          playingCardId={playingCardId}
          onPlayPreview={(c, dur) => handlePlayPreview(c, dur, detailState.report)}
          onStopPreview={() => previewPlayer.stop()}
          onCopyRedeemCode={handleCopyRedeemCode}
          onJumpToCollectionSet={handleJumpToCollectionSet}
          onClose={() => setDetailState(null)}
        />
      )}

      {/* RULES & GUIDE MODAL */}
      {showGuide && (
        <GuideModal
          params={PARAMS}
          catalog={catalog}
          isFirstVisit={!save.settings.hasSeenGuide}
          onClose={handleCloseGuide}
        />
      )}

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
