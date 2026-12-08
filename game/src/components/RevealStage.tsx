import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { normalizeRevealBpm } from "../engine/drawEngine";
import { xpRequiredForNextLevel } from "../engine/economy";
import { previewPlayer } from "../media/audioPlayer";
import { bgmPlayer } from "../media/bgmPlayer";
import {
  releasePreloadedAssets,
  resolveCoverUrl,
  runPreloadGate,
  type PreloadProgress,
} from "../media/preloader";
import { sfx } from "../media/sfx";
import { SlotFxCanvas } from "../media/slotFxCanvas";
import type {
  GameCard,
  GameCatalog,
  GameplayParams,
  PendingReveal,
  PreloadReport,
  ResourceKey,
  UserSettings,
} from "../types";
import { BoosterPack, type PackLaunchOrigin } from "./BoosterPack";
import { CardCoverArt, CardFace } from "./CardFace";

type StagePhase =
  | "preloading"
  | "pack_ready"
  | "tearing"
  | "stack"
  | "freeze"
  | "countdown"
  | "focus"
  | "summary";

const FUN_EVENT_LABELS: Record<string, string> = {
  single_ssr_plus: "单抽一发入魂",
  ten_2_ssr_plus: "十连双黄",
  ten_3_sr_plus: "十连三星高照",
  ten_consecutive_sr_plus: "连续高能",
  ten_all_new: "十全十美",
  ten_ur_and_ssr: "虹金同框",
  ten_all_4_games: "四海一家",
  all_pack_4_same_game_streak: "机种连击",
  ten_bpm_asc_5: "渐速引擎",
  ten_bpm_desc_5: "减速刹车",
  ten_bpm_ice_fire: "冰火两重天",
};

export interface RevealStageProps {
  pending: PendingReveal;
  catalog: GameCatalog;
  params: GameplayParams;
  settings: UserSettings;
  launchOrigin?: PackLaunchOrigin | null;
  canRepeatPull: boolean;
  repeatLabel: string;
  playingCardId: string | null;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onAdvanceReveal: (revealedCount: number) => void;
  onOpenDetail: (card: GameCard, preloadedReport: PreloadReport | null) => void;
  onPlayPreview: (card: GameCard, durationSec: 15 | 30, preloadedReport: PreloadReport | null) => void;
  onStopPreview: () => void;
  onFinishToLobby: () => void;
  onRepeatPull: () => void;
}

export function RevealStage({
  pending,
  catalog,
  params,
  settings,
  launchOrigin,
  canRepeatPull,
  repeatLabel,
  playingCardId,
  onUpdateSettings,
  onAdvanceReveal,
  onOpenDetail,
  onPlayPreview,
  onStopPreview,
  onFinishToLobby,
  onRepeatPull,
}: RevealStageProps) {
  const [phase, setPhase] = useState<StagePhase>("preloading");
  const [progress, setProgress] = useState<PreloadProgress>({
    percent: 0,
    stageText: "正在准备卡包…",
  });
  const [report, setReport] = useState<PreloadReport | null>(null);
  const [currentIdx, setCurrentIdx] = useState<number>(Math.min(pending.revealedCount, pending.count - 1));
  const [beatState, setBeatState] = useState<{ current: number; total: number; bpm: number } | null>(null);
  const [shaking, setShaking] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<SlotFxCanvas | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(fn, delayMs);
    timersRef.current.push(id);
    return id;
  }, []);

  // Mount high-DPI 60fps Canvas Pachislot FX engine
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let fx: SlotFxCanvas | null = null;
    try {
      fx = new SlotFxCanvas(el);
      fx.reducedMotion = settings.reducedMotion;
      fxRef.current = fx;
    } catch {
      fxRef.current = null;
    }
    const onResize = () => fx?.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      fx?.destroy();
      fxRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (fxRef.current) {
      fxRef.current.reducedMotion = settings.reducedMotion;
      if (settings.reducedMotion) fxRef.current.clear();
    }
  }, [settings.reducedMotion]);

  // Pause ambient BGM during high-tension tear / blackout freeze / BPM reach cues
  useEffect(() => {
    const dramaActive = phase === "tearing" || phase === "freeze" || phase === "countdown";
    bgmPlayer.setSuspended("reveal_drama", dramaActive);
    return () => {
      bgmPlayer.setSuspended("reveal_drama", false);
    };
  }, [phase]);

  // Hard Preload Gate: mounts before ANY reveal UI appears; zero spoilers during loading!
  useEffect(() => {
    let cancelled = false;
    let activeReport: PreloadReport | null = null;
    clearTimers();
    previewPlayer.stop();
    fxRef.current?.clear();
    setPhase("preloading");
    setReport(null);
    setBeatState(null);
    setShaking(false);
    setCurrentIdx(Math.min(pending.revealedCount, pending.count - 1));

    const launchStartedAt = performance.now();
    const shouldAnimateLaunch = pending.revealedCount === 0 && !settings.reducedMotion;
    if (shouldAnimateLaunch) {
      sfx.playPackDispense();
      schedule(() => {
        fxRef.current?.burstSparks(undefined, undefined, 22, "#fbbf24");
        fxRef.current?.burstShockRing("#f59e0b", undefined, 3);
      }, 450);
    }

    void runPreloadGate(pending, catalog, params, settings.autoPreview, (p) => {
      if (!cancelled) setProgress(p);
    }).then((res) => {
      if (cancelled) {
        releasePreloadedAssets(res);
        return;
      }
      activeReport = res;
      const elapsed = performance.now() - launchStartedAt;
      const minLaunchMs = shouldAnimateLaunch ? 600 : 0;
      const finishPreload = () => {
        if (cancelled) return;
        setReport(res);
        sfx.playPackReady();
        if (pending.revealedCount >= pending.count) {
          setPhase("summary");
        } else if (pending.revealedCount > 0) {
          setCurrentIdx(pending.revealedCount);
          setPhase("stack");
        } else {
          setPhase("pack_ready");
        }
      };
      if (elapsed < minLaunchMs) {
        schedule(finishPreload, Math.round(minLaunchMs - elapsed));
      } else {
        finishPreload();
      }
    });

    return () => {
      cancelled = true;
      clearTimers();
      previewPlayer.stop();
      fxRef.current?.clear();
      releasePreloadedAssets(activeReport);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending.pullId]);

  const currentPullCard = pending.cards[currentIdx];
  const currentCard = currentPullCard ? catalog.cards[currentPullCard.cardId] : null;
  const currentAsset = currentCard && report ? report.assets[currentCard.id] : undefined;

  const triggerTear = useCallback(() => {
    if (phase !== "pack_ready") return;
    sfx.unlock();
    sfx.playPackTear(pending.omen);
    setPhase("tearing");

    if (!settings.reducedMotion) {
      if (pending.omen === "UR") {
        fxRef.current?.triggerFlash("#ffffff", 0.62);
        fxRef.current?.burstSparks(undefined, undefined, 60, "#fbbf24");
        fxRef.current?.burstSparks(undefined, undefined, 40, "#f43f5e");
        fxRef.current?.burstSparks(undefined, undefined, 30, "#38bdf8");
        fxRef.current?.burstShockRing("#fde047", undefined, 6);
      } else if (pending.omen === "SSR") {
        fxRef.current?.triggerFlash("#fef08a", 0.42);
        fxRef.current?.burstSparks(undefined, undefined, 48, "#fbbf24");
        fxRef.current?.burstShockRing("#f59e0b", undefined, 5);
      } else {
        fxRef.current?.burstSparks(undefined, undefined, 16, "#cbd5e1");
      }
    }

    const dur = settings.reducedMotion ? 140 : 520;
    schedule(() => {
      setCurrentIdx(0);
      setPhase("stack");
    }, dur);
  }, [phase, pending.omen, settings.reducedMotion, schedule]);

  const enterFocus = useCallback(
    (idx: number) => {
      const pullCard = pending.cards[idx];
      const card = catalog.cards[pullCard.cardId];
      clearTimers();
      setBeatState(null);
      fxRef.current?.setReachSpotlights(null);
      setPhase("focus");
      sfx.playCardFlip(pullCard.tier);
      fxRef.current?.triggerTierCelebration(pullCard.tier);
      onAdvanceReveal(idx + 1);

      if (!settings.reducedMotion && (pullCard.tier === "SSR" || pullCard.tier === "UR")) {
        setShaking(true);
        schedule(() => setShaking(false), pullCard.tier === "UR" ? 560 : 380);
      }

      if (settings.autoPreview && card && report) {
        const asset = report.assets[card.id];
        if (asset?.audioSrc && (asset.audioMode === "blob" || asset.audioMode === "stream")) {
          onPlayPreview(card, settings.previewDurationSec, report);
        }
      }
    },
    [
      pending.cards,
      catalog.cards,
      clearTimers,
      onAdvanceReveal,
      settings.reducedMotion,
      settings.autoPreview,
      settings.previewDurationSec,
      report,
      onPlayPreview,
      schedule,
    ]
  );

  const flipCurrentCard = useCallback(() => {
    if (phase !== "stack" || !currentPullCard || !currentCard) return;
    sfx.unlock();
    clearTimers();

    const tier = currentPullCard.tier;
    const beats = settings.reducedMotion ? 0 : params.reveal_timing.beats_by_tier[tier];
    if (beats <= 0) {
      enterFocus(currentIdx);
      return;
    }

    const bpm = normalizeRevealBpm(currentCard.bpm, params);
    const beatMs = Math.round(60_000 / bpm);

    const startReachCountdown = (offsetMs: number) => {
      schedule(() => {
        setPhase("countdown");
        sfx.playReachAlert(tier as "SR" | "SSR" | "UR");
        fxRef.current?.setReachSpotlights(tier as "SR" | "SSR" | "UR");
        setBeatState({ current: 1, total: beats, bpm });
        sfx.playBeatTick(0, beats, tier);
        fxRef.current?.burstSparks(
          undefined,
          undefined,
          tier === "UR" ? 36 : tier === "SSR" ? 26 : 18,
          tier === "SR" ? "#fb7185" : "#fbbf24"
        );
      }, offsetMs);

      for (let b = 1; b < beats; b++) {
        schedule(() => {
          setBeatState({ current: b + 1, total: beats, bpm });
          sfx.playBeatTick(b, beats, tier);
          fxRef.current?.burstSparks(
            undefined,
            undefined,
            tier === "UR" ? 42 : 24,
            tier === "UR" && b % 2 === 1 ? "#38bdf8" : "#fbbf24"
          );
          if (tier === "UR") {
            fxRef.current?.triggerFlash("#ffffff", 0.24);
          }
        }, offsetMs + b * beatMs);
      }

      schedule(() => enterFocus(currentIdx), offsetMs + beats * beatMs);
    };

    if (tier === "UR") {
      // Pachislot-style TOTAL BLACKOUT FREEZE (全消灯 480ms) before the 4-beat BPM countdown!
      setPhase("freeze");
      setBeatState(null);
      sfx.playBlackoutFreeze();
      fxRef.current?.setReachSpotlights(null);
      startReachCountdown(500);
    } else {
      startReachCountdown(0);
    }
  }, [
    phase,
    currentPullCard,
    currentCard,
    clearTimers,
    settings.reducedMotion,
    params,
    enterFocus,
    currentIdx,
    schedule,
  ]);

  const stowAndNext = useCallback(() => {
    if (phase !== "focus") return;
    clearTimers();
    onStopPreview();
    sfx.playStow();
    const nextIdx = currentIdx + 1;
    if (nextIdx >= pending.count) {
      onAdvanceReveal(pending.count);
      fxRef.current?.setReachSpotlights(null);
      setPhase("summary");
      sfx.playSettlement();
    } else {
      setCurrentIdx(nextIdx);
      setPhase("stack");
    }
  }, [phase, clearTimers, onStopPreview, currentIdx, pending.count, onAdvanceReveal]);

  const handleSkip = useCallback(() => {
    if (phase !== "stack" && phase !== "focus" && phase !== "countdown" && phase !== "freeze") return;
    clearTimers();
    onStopPreview();
    fxRef.current?.setReachSpotlights(null);
    setBeatState(null);
    setShaking(false);

    const startSearch = phase === "focus" ? currentIdx + 1 : currentIdx;
    if (settings.stopSkipOnSsr) {
      for (let i = startSearch; i < pending.cards.length; i++) {
        const t = pending.cards[i].tier;
        if (t === "SSR" || t === "UR") {
          onAdvanceReveal(i);
          setCurrentIdx(i);
          setPhase("stack");
          return;
        }
      }
    }
    onAdvanceReveal(pending.count);
    setPhase("summary");
    sfx.playSettlement();
  }, [
    phase,
    clearTimers,
    onStopPreview,
    currentIdx,
    settings.stopSkipOnSsr,
    pending.cards,
    pending.count,
    onAdvanceReveal,
  ]);

  // Auto-advance timer when user toggles "自动逐张"
  useEffect(() => {
    if (!autoAdvance) return;
    if (phase === "stack") {
      const tid = window.setTimeout(() => flipCurrentCard(), 260);
      return () => window.clearTimeout(tid);
    }
    if (phase === "focus" && currentPullCard) {
      const waitMs =
        currentPullCard.tier === "UR"
          ? 2900
          : currentPullCard.tier === "SSR"
            ? 2100
            : currentPullCard.tier === "SR"
              ? 1500
              : 740;
      const tid = window.setTimeout(() => stowAndNext(), waitMs);
      return () => window.clearTimeout(tid);
    }
  }, [autoAdvance, phase, currentPullCard, flipCurrentCard, stowAndNext]);

  // Keyboard shortcut: Space / Enter drives tear -> flip -> next
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === "Space" || e.code === "Enter") {
        if (phase === "pack_ready") {
          e.preventDefault();
          triggerTear();
        } else if (phase === "stack") {
          e.preventDefault();
          flipCurrentCard();
        } else if (phase === "focus") {
          e.preventDefault();
          stowAndNext();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, triggerTear, flipCurrentCard, stowAndNext]);

  const revealedSlots = useMemo(() => {
    return pending.cards.map((pc, idx) => ({
      pullCard: pc,
      card: catalog.cards[pc.cardId],
      revealed: idx < pending.revealedCount,
      isCurrent:
        idx === currentIdx &&
        (phase === "stack" || phase === "freeze" || phase === "countdown" || phase === "focus"),
    }));
  }, [pending.cards, pending.revealedCount, catalog.cards, currentIdx, phase]);

  const urBackdropSrc =
    currentPullCard?.tier === "UR" && (phase === "countdown" || phase === "focus")
      ? currentAsset?.coverSrc || (currentCard ? resolveCoverUrl(currentCard.cover) : null)
      : null;

  const inCardSequence =
    phase === "stack" || phase === "freeze" || phase === "countdown" || phase === "focus";

  return (
    <section
      className={`reveal-overlay ${phase === "freeze" ? "overlay-blackout" : ""} ${
        currentPullCard && (phase === "countdown" || phase === "focus")
          ? `focus-tier-${currentPullCard.tier.toLowerCase()}`
          : ""
      } ${shaking ? "stage-shake" : ""} ${settings.reducedMotion ? "reduced-motion" : ""}`}
      aria-label="卡包抽卡揭示舞台"
    >
      {/* 60fps High-DPI Canvas Pachislot FX Layer (Coins, Sparks, Spotlights, Shockwaves) */}
      <canvas ref={canvasRef} className="slot-fx-canvas" aria-hidden="true" />

      {urBackdropSrc && (
        <div
          className="ur-cinema-bg"
          style={{ backgroundImage: `url(${urBackdropSrc})` }}
          aria-hidden="true"
        />
      )}

      {/* Pachislot-style ambient top chasing lamp strip on SR/SSR/UR excitement */}
      {(phase === "countdown" ||
        phase === "focus" ||
        (phase === "tearing" && pending.omen !== "NONE")) &&
        ((phase === "tearing" && pending.omen !== "NONE") ||
          currentPullCard?.tier === "SR" ||
          currentPullCard?.tier === "SSR" ||
          currentPullCard?.tier === "UR") && (
          <div
            className={`stage-chase-rail chase-tier-${(
              phase === "tearing" ? pending.omen : currentPullCard?.tier || "SR"
            ).toLowerCase()}`}
            aria-hidden="true"
          >
            {Array.from({ length: 18 }).map((_, i) => (
              <i key={i} style={{ animationDelay: `${i * 55}ms` }} />
            ))}
          </div>
        )}

      <header className="stage-topbar">
        <div className="stage-title-group">
          <strong>{pending.packName}</strong>
          <span className="stage-badge">
            {pending.count === 10 ? "十连 · 按抽出顺序揭示" : "单抽"}
          </span>
          {report && phase === "summary" && (
            <span className="stage-telemetry" title="进入揭示前已完成全量资源预加载">
              预加载 {(report.durationMs / 1000).toFixed(2)}s
              {report.imageFallbacks > 0 ? ` · ${report.imageFallbacks} 离线卡面` : " · 曲绘全就绪"}
            </span>
          )}
          {report && phase !== "summary" && phase !== "preloading" && (
            <span className="stage-telemetry">资源已就绪</span>
          )}
        </div>

        <div className="stage-controls">
          {inCardSequence && (
            <>
              <span className="stage-counter">
                第 {currentIdx + 1} / {pending.count} 张
              </span>
              {pending.count > 1 && (
                <>
                  <button
                    type="button"
                    className={`ctrl-btn ${autoAdvance ? "ctrl-btn-on" : ""}`}
                    onClick={() => setAutoAdvance((v) => !v)}
                  >
                    {autoAdvance ? "自动中" : "自动逐张"}
                  </button>
                  <button type="button" className="ctrl-btn" onClick={handleSkip}>
                    跳过{settings.stopSkipOnSsr ? " (遇SSR+停)" : ""}
                  </button>
                </>
              )}
            </>
          )}
          <button
            type="button"
            className={`ctrl-btn ${settings.reducedMotion ? "ctrl-btn-on" : ""}`}
            onClick={() => onUpdateSettings({ reducedMotion: !settings.reducedMotion })}
          >
            减动效
          </button>
          <button
            type="button"
            className={`ctrl-btn ${settings.sfxMuted ? "ctrl-btn-on" : ""}`}
            onClick={() => onUpdateSettings({ sfxMuted: !settings.sfxMuted })}
          >
            {settings.sfxMuted ? "已静音" : "音效开"}
          </button>
        </div>
      </header>

      {/* PHASE 1: BOOSTER PACK PRELOAD GATE -> READY -> TEAR */}
      {(phase === "preloading" || phase === "pack_ready" || phase === "tearing") && (
        <BoosterPack
          pullId={pending.pullId}
          phase={phase}
          packName={pending.packName}
          count={pending.count}
          preloadPercent={progress.percent}
          preloadStageText={progress.stageText}
          omen={pending.omen}
          launchOrigin={launchOrigin}
          onTear={triggerTear}
        />
      )}

      {/* PHASE 2: FACE-DOWN CARD STACK -> FREEZE / BPM REACH -> FOCUSED CARD FACE */}
      {inCardSequence && currentPullCard && currentCard && (
        <div className="reveal-center-area">
          {phase === "stack" && (
            <div className="stack-wrapper">
              <div className="stack-depth-cards" aria-hidden="true">
                {pending.count - currentIdx > 2 && <div className="card-back-ghost ghost-2" />}
                {pending.count - currentIdx > 1 && <div className="card-back-ghost ghost-1" />}
              </div>
              <button
                type="button"
                className="card-back-interactive"
                onClick={flipCurrentCard}
                aria-label={`翻开第 ${currentIdx + 1} 张卡`}
              >
                <div className="card-back-pattern">
                  <span className="card-back-index">
                    CARD #{String(currentIdx + 1).padStart(2, "0")} / {String(pending.count).padStart(2, "0")}
                  </span>
                  <div className="card-back-disc" aria-hidden="true">
                    <div className="card-back-disc-core" />
                  </div>
                  <strong>点击翻开此卡</strong>
                  <span className="card-back-hint">按空格键也可翻开</span>
                </div>
              </button>
            </div>
          )}

          {phase === "freeze" && (
            <div className="freeze-stage" aria-live="polite">
              <div className="freeze-crt-line" />
              <span className="freeze-label">— BLACKOUT FREEZE —</span>
            </div>
          )}

          {phase === "countdown" && beatState && (
            <div className={`countdown-stage countdown-tier-${currentPullCard.tier.toLowerCase()}`}>
              <div className="beat-ring-pulse" key={beatState.current} />
              <div className="card-back-interactive card-back-charging">
                <div className="card-back-pattern">
                  <span className="countdown-tier-stamp">
                    {currentPullCard.tier === "UR"
                      ? "ULTRA REACH"
                      : currentPullCard.tier === "SSR"
                        ? "SUPER REACH"
                        : "REACH"}
                  </span>
                  <span className="countdown-bpm">{beatState.bpm} BPM</span>
                  <strong className="countdown-cue">
                    {currentPullCard.tier === "UR"
                      ? beatState.current === beatState.total
                        ? "GO!!"
                        : beatState.current === 1
                          ? "READY…"
                          : `${beatState.total - beatState.current + 1}`
                      : currentPullCard.tier === "SSR"
                        ? beatState.current === beatState.total
                          ? "DROP!!"
                          : "SYNC…"
                        : "BEAT!"}
                  </strong>
                  <div className="beat-pips">
                    {Array.from({ length: beatState.total }).map((_, idx) => (
                      <i key={idx} className={idx < beatState.current ? "pip-lit" : ""} />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {phase === "focus" && (
            <div className="focus-stage" onClick={stowAndNext}>
              <div
                className={`focus-card-enter tier-enter-${currentPullCard.tier.toLowerCase()}`}
                onClick={(e) => e.stopPropagation()}
              >
                <CardFace
                  card={currentCard}
                  catalog={catalog}
                  pullResult={currentPullCard}
                  preloaded={currentAsset}
                  playingCardId={playingCardId}
                  onPlayPreview={(c, dur) => onPlayPreview(c, dur, report)}
                  onStopPreview={onStopPreview}
                  onOpenDetail={(c) => onOpenDetail(c, report)}
                />
              </div>
              <div className="focus-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="primary-btn" onClick={stowAndNext}>
                  {currentIdx + 1 >= pending.count
                    ? "查看本轮结算 (空格)"
                    : `下一张 (${currentIdx + 2}/${pending.count}) · 空格`}
                </button>
              </div>
            </div>
          )}

          {/* Bottom Revealed Dock */}
          <div className="revealed-dock" aria-label="已揭示卡片槽位">
            {revealedSlots.map(({ pullCard, card, revealed, isCurrent }) => (
              <button
                key={pullCard.orderIndex}
                type="button"
                disabled={!revealed}
                className={`dock-slot ${revealed ? `dock-revealed dock-tier-${pullCard.tier.toLowerCase()}` : "dock-locked"} ${
                  isCurrent ? "dock-active" : ""
                }`}
                onClick={() => {
                  if (revealed && card) onOpenDetail(card, report);
                }}
                title={
                  revealed && card
                    ? `#${pullCard.orderIndex + 1} [${pullCard.tier}] ${card.title}`
                    : `第 ${pullCard.orderIndex + 1} 张（未揭示）`
                }
              >
                <span className="dock-idx">{pullCard.orderIndex + 1}</span>
                {revealed && card ? (
                  <>
                    <CardCoverArt card={card} preloaded={report?.assets[card.id]} className="dock-thumb" />
                    <span className={`dock-tier-tag tier-pill-${pullCard.tier.toLowerCase()}`}>
                      {pullCard.tier}
                    </span>
                  </>
                ) : (
                  <span className="dock-q">?</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* PHASE 3: SETTLEMENT SUMMARY */}
      {phase === "summary" && (
        <div className="summary-stage">
          <div className="summary-header">
            <div>
              <h2>本轮揭示结算</h2>
              <p className="detail-subtle">
                按抽出顺序展示 · 新增 {pending.cards.filter((c) => c.isNew).length} 首 · 重复碎片 +
                {pending.totalShardsGained} · XP +{pending.totalXpGained}
              </p>
            </div>
            {pending.funEvents.length > 0 && (
              <div className="fun-event-list">
                {pending.funEvents.map((ev) => (
                  <span key={ev} className="fun-pill">
                    ★ {FUN_EVENT_LABELS[ev] || ev}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className={`summary-grid ${pending.count === 1 ? "summary-grid-single" : ""}`}>
            {pending.cards.map((pc) => {
              const card = catalog.cards[pc.cardId];
              if (!card) return null;
              return (
                <button
                  key={pc.orderIndex}
                  type="button"
                  className={`summary-tile tier-border-${pc.tier.toLowerCase()}`}
                  onClick={() => onOpenDetail(card, report)}
                >
                  <div className="summary-tile-top">
                    <span className="summary-order">#{pc.orderIndex + 1}</span>
                    <span className={`tier-pill tier-pill-${pc.tier.toLowerCase()}`}>{pc.tier}</span>
                    {pc.isNew ? (
                      <span className="new-pill">NEW</span>
                    ) : (
                      <span className="dup-pill">+{pc.shardsGained}碎</span>
                    )}
                  </div>
                  <CardCoverArt card={card} preloaded={report?.assets[card.id]} className="summary-cover" />
                  <strong className="summary-title">{card.title}</strong>
                  <span className="summary-artist">{card.artist || "未知署名"}</span>
                  <span className="summary-reason">{card.reason}</span>
                </button>
              );
            })}
          </div>

          <div className="summary-xp-panel">
            <div className="xp-row">
              <strong>
                Lv.{pending.xpAfter.level}
                {pending.levelUps.length > 0 && (
                  <span className="levelup-tag"> ↑ 升级！(+{pending.levelUps.length})</span>
                )}
              </strong>
              <span>
                +{pending.totalXpGained} XP（
                {pending.xpAfter.level >= params.leveling.max_level
                  ? "MAX"
                  : `${pending.xpAfter.xp} / ${xpRequiredForNextLevel(pending.xpAfter.level, params)}`}
                ）
              </span>
            </div>
            <div className="xp-bar-track">
              <div
                className="xp-bar-fill"
                style={{
                  width: `${
                    pending.xpAfter.level >= params.leveling.max_level
                      ? 100
                      : Math.min(
                          100,
                          Math.round(
                            (pending.xpAfter.xp / xpRequiredForNextLevel(pending.xpAfter.level, params)) *
                              100
                          )
                        )
                  }%`,
                }}
              />
            </div>

            {pending.levelUps.length > 0 && (
              <div className="levelup-rewards">
                <span>升级资源奖励（无称号，纯抽卡资源）：</span>
                {pending.levelUps.map((lu) => (
                  <span key={lu.level} className="reward-group-chip">
                    Lv.{lu.level}:{" "}
                    {Object.entries(lu.rewards)
                      .map(([rk, rv]) => `${params.resources[rk as ResourceKey]?.short || rk} +${rv}`)
                      .join(" · ")}
                  </span>
                ))}
              </div>
            )}

            {report && (
              <p className="preload-audit-line">
                预加载闸门审计：耗时 {(report.durationMs / 1000).toFixed(2)}s · 曲绘{" "}
                {pending.count - report.imageFallbacks}/{pending.count} 在线/本地命中
                {report.imageFallbacks > 0 ? `（${report.imageFallbacks} 张使用离线卡面回退）` : ""} · 试听{" "}
                {report.audioReady} 首就绪{report.timedOut ? " · 触发总时限保护" : ""}
              </p>
            )}
          </div>

          <div className="summary-actions">
            <button type="button" className="secondary-btn" onClick={onFinishToLobby}>
              返回大厅
            </button>
            <button
              type="button"
              className="primary-btn"
              disabled={!canRepeatPull}
              onClick={onRepeatPull}
            >
              {repeatLabel}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
