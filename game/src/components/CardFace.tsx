import { useState } from "react";
import type { FamilyId, GameCard, GameCatalog, PreloadedCardAsset, PullCardResult } from "../types";
import { resolveCoverUrl } from "../media/preloader";
import { SixAxisChart } from "./SixAxisChart";

const IIDX_PALETTE: Record<string, [string, string]> = {
  "1": ["#28344f", "#5b89d6"],
  "9": ["#223446", "#5fb8e8"],
  "10": ["#43222b", "#db5a73"],
  "11": ["#4a1c1c", "#e14646"],
  "12": ["#163c4b", "#38b7d4"],
  "13": ["#2f263e", "#9b6fe0"],
  "14": ["#4a3914", "#e3b444"],
  "15": ["#253924", "#70b857"],
  "16": ["#4a1e3c", "#df5ea8"],
  "17": ["#1b2b4a", "#4e8ef0"],
  "18": ["#153c3d", "#33c7a7"],
  "19": ["#253652", "#6ea8ff"],
  "20": ["#3e223d", "#d864c9"],
  "21": ["#471f23", "#dc5454"],
  "22": ["#2d2549", "#9874f5"],
  "23": ["#233a49", "#4dbbe2"],
  "24": ["#3d232b", "#d65d78"],
  "25": ["#47301b", "#e39543"],
  "26": ["#1e3148", "#5ea4f0"],
  "27": ["#2c2448", "#8f71f7"],
  "28": ["#3b2c1d", "#d99d54"],
  "29": ["#2a2346", "#9f6ff0"],
  "30": ["#1f2e42", "#52b4e8"],
  "31": ["#1d3448", "#42c6d4"],
  "32": ["#45213c", "#ec6cc3"],
  "33": ["#1f3944", "#55d3ce"],
  "34": ["#382542", "#c878f5"],
};

const FAMILY_LIST: { key: FamilyId; label: string }[] = [
  { key: "challenge", label: "挑战性" },
  { key: "quirk", label: "奇异特征" },
  { key: "popularity", label: "人气与文化" },
];

export interface CardFaceProps {
  card: GameCard;
  catalog: GameCatalog;
  pullResult?: PullCardResult;
  preloaded?: PreloadedCardAsset;
  playingCardId?: string | null;
  onPlayPreview?: (card: GameCard, durationSec: 15 | 30) => void;
  onStopPreview?: () => void;
  onOpenDetail?: (card: GameCard) => void;
  compact?: boolean;
}

export function CardCoverArt({
  card,
  preloaded,
  className = "",
}: {
  card: GameCard;
  preloaded?: PreloadedCardAsset;
  className?: string;
}) {
  const candidates =
    preloaded !== undefined
      ? preloaded.coverMode === "image" && preloaded.coverSrc
        ? [preloaded.coverSrc]
        : []
      : Array.from(
          new Set(
            [resolveCoverUrl(card.cover), resolveCoverUrl(card.coverFallback)].filter(
              (u): u is string => Boolean(u)
            )
          )
        );
  const stateKey = `${card.id}|${candidates.join("|")}`;
  const [failedState, setFailedState] = useState<{ key: string; idx: number }>({
    key: stateKey,
    idx: 0,
  });
  const activeIdx = failedState.key === stateKey ? failedState.idx : 0;
  const imgSrc = candidates[activeIdx] ?? null;

  if (imgSrc) {
    return (
      <div className={`cover-frame ${className}`}>
        <img
          src={imgSrc}
          alt={card.title}
          referrerPolicy="no-referrer"
          className="cover-img"
          draggable={false}
          onError={() =>
            setFailedState((prev) => ({
              key: stateKey,
              idx: (prev.key === stateKey ? prev.idx : 0) + 1,
            }))
          }
        />
      </div>
    );
  }

  const verCode = card.iidx?.[0] || "";
  const [c1, c2] = IIDX_PALETTE[verCode] || ["#1b2235", "#5a72a8"];
  return (
    <div
      className={`cover-frame cover-fallback tier-bg-${card.tier.toLowerCase()} ${className}`}
      style={card.iidx ? { background: `linear-gradient(135deg, ${c1}, ${c2})` } : undefined}
    >
      <div className="fallback-inner">
        <span className="fallback-ver">{card.iidx?.[1] || card.games.join(" / ").toUpperCase()}</span>
        {card.iidx?.[2] && <span className="fallback-genre">{card.iidx[2]}</span>}
        <strong className="fallback-title">{card.title}</strong>
      </div>
    </div>
  );
}

export function CardFace({
  card,
  catalog,
  pullResult,
  preloaded,
  playingCardId,
  onPlayPreview,
  onStopPreview,
  onOpenDetail,
  compact = false,
}: CardFaceProps) {
  const isPlaying = playingCardId === card.id;
  const resolvedAudioUrl = preloaded?.audioSrc || card.preview?.[0] || null;
  const hasPlayablePreview =
    Boolean(resolvedAudioUrl) && (preloaded === undefined || preloaded.audioMode !== "failed");
  const searchQuery = encodeURIComponent(`${card.title} ${card.artist}`.trim());

  const gameSubtitle = (() => {
    if (card.iidx) {
      return [card.iidx[1], card.iidx[2]].filter(Boolean).join(" · ");
    }
    const g = card.games[0];
    if (card.sourceGroups?.[g]) {
      return card.sourceGroups[g]!.split(" / ")[0];
    }
    if (card.sourceVersions?.[g]) {
      return card.sourceVersions[g]!;
    }
    return card.eraYear ? `${card.eraYear} 年收录` : "";
  })();

  const rep = card.repChart;
  const repLine = rep
    ? [
        `${rep[1]} ${rep[2]} ${rep[3] ?? ""}`.trim(),
        rep[5] ? `${rep[5].toLocaleString()} notes` : null,
        rep[6],
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const bpmText = card.bpmRange
    ? `${card.bpmRange[0]}–${card.bpmRange[1]} BPM 变速`
    : typeof card.bpm === "number"
      ? `${card.bpm} BPM${card.bpmBasis === "核心" ? " (核心)" : ""}`
      : "BPM 未知";

  const visibleTags = card.tags.filter((t) => !t.endsWith("年收录")).slice(0, 3);

  return (
    <article className={`rc-card tier-${card.tier.toLowerCase()} ${compact ? "rc-card-compact" : ""}`}>
      <div className="rc-card-foil" aria-hidden="true" />

      <header className="rc-card-head">
        <div className="rc-card-head-left">
          <span className={`tier-pill tier-pill-${card.tier.toLowerCase()}`}>{card.tier}</span>
          {card.rank !== null && (
            <span className="rank-chip">
              #{card.rank} / {catalog.cardCount.toLocaleString()}
            </span>
          )}
        </div>
        <div className="rc-card-head-right">
          {pullResult && pullResult.isNew && <span className="new-pill">NEW!</span>}
          {pullResult && !pullResult.isNew && (
            <span className="dup-pill">
              ×{pullResult.copyNumber} · +{pullResult.shardsGained} 碎片
            </span>
          )}
          {pullResult?.triggeredPity && (
            <span className="pity-pill">
              {pullResult.triggeredPity === "SSR+"
                ? "大保底"
                : pullResult.triggeredPity === "R+"
                  ? "小保底"
                  : "券保底"}
            </span>
          )}
        </div>
      </header>

      <div className="rc-card-hero">
        <CardCoverArt card={card} preloaded={preloaded} className="rc-card-cover" />
        <div className="rc-card-meta">
          <h2 className="rc-card-title" title={card.title}>
            {card.title}
          </h2>
          <p className="rc-card-artist">{card.artist || "未知署名"}</p>
          {card.aliases.length > 0 && <p className="rc-card-alias">俗称：{card.aliases[0]}</p>}
          <div className="rc-card-game-row">
            {card.games.map((g) => (
              <span key={g} className={`game-badge game-${g}`}>
                {catalog.games[g]}
              </span>
            ))}
            {gameSubtitle && <span className="game-sub">{gameSubtitle}</span>}
          </div>
          <div className="rc-card-specs">
            <span className="spec-chip">{bpmText}</span>
            {card.eraYear && <span className="spec-chip">{card.eraYear} 年收录</span>}
          </div>
        </div>
      </div>

      {repLine && <div className="rc-card-chart-line">{repLine}</div>}

      <div className="rc-card-reason">
        <span className="reason-label">稀有原因</span>
        <strong className="reason-text">{card.reason}</strong>
      </div>

      {/* SIX-AXIS RADAR + THREE-ROUTE SPECIALTY SIDE-BY-SIDE */}
      <div className="rc-card-analytics">
        <SixAxisChart axes={card.axes} misratingSigned={card.misratingSigned} compact />
        <div className="rc-card-analytics-right">
          <div className="rc-card-families">
            <span className="analytics-subhead">三路线特长</span>
            {FAMILY_LIST.map(({ key, label }) => {
              const entry = card.families[key];
              const val = entry ? entry[1] : 0;
              const pct = Math.min(100, Math.round((val / 3.6) * 100));
              const isPrimary = card.primary?.[0] === key;
              return (
                <div key={key} className={`fam-row ${isPrimary ? "fam-primary" : ""}`}>
                  <span className="fam-name">{label}</span>
                  <div className="fam-bar">
                    <div className={`fam-fill fam-fill-${key}`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="fam-val">{val > 0 ? val.toFixed(2) : "常规"}</span>
                </div>
              );
            })}
          </div>
          {visibleTags.length > 0 && (
            <div className="rc-card-tags">
              {visibleTags.map((tg) => (
                <span key={tg} className="tag-chip">
                  {tg}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <footer className="rc-card-foot">
        <div className="foot-preview-controls">
          {hasPlayablePreview && onPlayPreview && onStopPreview ? (
            <>
              <button
                type="button"
                className={`mini-btn ${isPlaying ? "mini-btn-active" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isPlaying) onStopPreview();
                  else onPlayPreview(card, 15);
                }}
              >
                {isPlaying ? "■ 停止试听" : "▶ 试听 15s"}
              </button>
              <button
                type="button"
                className="mini-btn mini-btn-ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayPreview(card, 30);
                }}
              >
                30s
              </button>
            </>
          ) : (
            <div className="foot-search-row" onClick={(e) => e.stopPropagation()}>
              <span className="foot-hint">无直连试听：</span>
              <a
                className="card-ext-link"
                href={`https://music.163.com/#/search/m/?s=${searchQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                网易云 ↗
              </a>
              <a
                className="card-ext-link"
                href={`https://search.bilibili.com/all?keyword=${searchQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                B站 ↗
              </a>
              <a
                className="card-ext-link"
                href={`https://www.youtube.com/results?search_query=${searchQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                YT ↗
              </a>
            </div>
          )}
        </div>
        {onOpenDetail && (
          <button
            type="button"
            className="mini-btn mini-btn-ghost"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(card);
            }}
          >
            完整详情 ↗
          </button>
        )}
      </footer>
    </article>
  );
}
