import { useMemo, useState } from "react";
import { findCollectionSetsForCard } from "../engine/collections";
import { formatSongShareSnippet, getSongRedeemCode } from "../engine/redeemCode";
import type {
  CollectionSet,
  GameCard,
  GameCatalog,
  GameCollections,
  PreloadedCardAsset,
} from "../types";
import { CardCoverArt } from "./CardFace";
import { SixAxisChart } from "./SixAxisChart";

export interface CardDetailModalProps {
  card: GameCard;
  catalog: GameCatalog;
  collections?: GameCollections | null;
  visibleOwned?: Record<string, { count: number; firstAt: number; firstPackId: string }>;
  preloaded?: PreloadedCardAsset;
  ownedInfo?: { count: number; firstAt: number; firstPackId: string } | null;
  playingCardId: string | null;
  onPlayPreview: (card: GameCard, durationSec: 15 | 30) => void;
  onStopPreview: () => void;
  onCopyRedeemCode?: (card: GameCard, text: string, label: string) => void;
  onJumpToCollectionSet?: (set: CollectionSet) => void;
  onClose: () => void;
}

export function CardDetailModal({
  card,
  catalog,
  collections,
  visibleOwned,
  preloaded,
  ownedInfo,
  playingCardId,
  onPlayPreview,
  onStopPreview,
  onCopyRedeemCode,
  onJumpToCollectionSet,
  onClose,
}: CardDetailModalProps) {
  const [copiedMode, setCopiedMode] = useState<"code" | "snippet" | null>(null);
  const isPlaying = playingCardId === card.id;
  const playableUrl = preloaded?.audioSrc || card.preview?.[0] || null;
  const searchQuery = encodeURIComponent(`${card.title} ${card.artist}`.trim());

  const fixedCode = useMemo(() => (ownedInfo ? getSongRedeemCode(card.id) : null), [card.id, ownedInfo]);

  const belongingSets = useMemo(() => {
    if (!collections) return [];
    return findCollectionSetsForCard(card.id, collections);
  }, [card.id, collections]);

  const handleCopy = (mode: "code" | "snippet") => {
    if (!fixedCode) return;
    const text = mode === "code" ? fixedCode : formatSongShareSnippet(card, catalog);
    if (onCopyRedeemCode) {
      onCopyRedeemCode(card, text, mode === "code" ? "固定兑换码" : "分享文案");
    } else if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode(null), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={card.title}>
      <div className="detail-modal" onClick={(e) => e.stopPropagation()}>
        <header className="detail-top">
          <div className="detail-top-badges">
            <span className={`tier-pill tier-pill-${card.tier.toLowerCase()}`}>{card.tier}</span>
            {card.rank !== null && (
              <span className="rank-chip">
                总榜 #{card.rank} / {catalog.cardCount.toLocaleString()}
              </span>
            )}
            {ownedInfo ? (
              <span className="dup-pill">
                已持有 ×{ownedInfo.count}
                {ownedInfo.firstPackId === "redeem_code"
                  ? " · 兑换码"
                  : ownedInfo.firstPackId === "workshop_craft"
                    ? " · 碎片铸造"
                    : ownedInfo.firstPackId === "ur_selector"
                      ? " · UR自选"
                      : ""}
              </span>
            ) : (
              <span className="unowned-pill">图鉴未拥有</span>
            )}
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="关闭详情">
            ×
          </button>
        </header>

        <div className="detail-hero">
          <CardCoverArt card={card} preloaded={preloaded} className="detail-cover" />
          <div className="detail-head-meta">
            <h2>{card.title}</h2>
            <p className="detail-artist">{card.artist || "未知署名"}</p>
            {card.aliases.length > 0 && (
              <p className="detail-subtle">社区俗称：{card.aliases.join(" / ")}</p>
            )}
            <div className="rc-card-game-row">
              {card.games.map((g) => (
                <span key={g} className={`game-badge game-${g}`}>
                  {catalog.games[g]}
                </span>
              ))}
              {card.eraYear && <span className="spec-chip">{card.eraYear} 年收录</span>}
              {card.maimaiCategory && <span className="spec-chip">{card.maimaiCategory}</span>}
              {card.iidx?.[0] && <span className="spec-chip">{card.iidx[0]}</span>}
            </div>
            {(card.illustrator || card.charter || card.duration) && (
              <p className="detail-subtle">
                {[
                  card.illustrator ? `画师 ${card.illustrator}` : null,
                  card.charter ? `谱师 ${card.charter}` : null,
                  card.duration ? `时长 ${card.duration}` : null,
                ]
                  .filter(Boolean)
                  .join(" ｜ ")}
              </p>
            )}
            <div className="detail-preview-row">
              {playableUrl ? (
                <>
                  <button
                    type="button"
                    className={`mini-btn ${isPlaying ? "mini-btn-active" : ""}`}
                    onClick={() => (isPlaying ? onStopPreview() : onPlayPreview(card, 15))}
                  >
                    {isPlaying ? "■ 停止" : "▶ 试听 15s"}
                  </button>
                  <button
                    type="button"
                    className="mini-btn mini-btn-ghost"
                    onClick={() => onPlayPreview(card, 30)}
                  >
                    ▶ 完整 30s
                  </button>
                </>
              ) : (
                <span className="detail-subtle">暂无公开直连试听</span>
              )}
              <a
                className="ext-link"
                href={`https://music.163.com/#/search/m/?s=${searchQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                网易云搜索 ↗
              </a>
              <a
                className="ext-link"
                href={`https://search.bilibili.com/all?keyword=${searchQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                B站搜索 ↗
              </a>
              <a
                className="ext-link"
                href={`https://www.youtube.com/results?search_query=${searchQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                YouTube ↗
              </a>
            </div>
          </div>
        </div>

        {/* SONG FIXED REDEEM CODE SHARE PLATE */}
        <section className={`detail-code-plate ${fixedCode ? "code-unlocked" : "code-locked"}`}>
          {fixedCode ? (
            <>
              <div className="code-plate-left">
                <span className="code-plate-label">固定歌曲分享兑换码（可分享给未拥有此曲的朋友直接兑换）</span>
                <code className="code-plate-value">{fixedCode}</code>
              </div>
              <div className="code-plate-actions">
                <button type="button" className="mini-btn mini-btn-active" onClick={() => handleCopy("code")}>
                  {copiedMode === "code" ? "✓ 已复制码" : "复制兑换码"}
                </button>
                <button type="button" className="mini-btn mini-btn-ghost" onClick={() => handleCopy("snippet")}>
                  {copiedMode === "snippet" ? "✓ 已复制文案" : "复制分享文案"}
                </button>
              </div>
            </>
          ) : (
            <div className="code-plate-left">
              <span className="code-plate-label">歌曲固定兑换码</span>
              <span className="detail-subtle">
                🔒 抽到或兑换拥有此曲后即可查看固定兑换码并分享；也可在「工坊 & 兑换码」输入他人分享的兑换码直接获取此卡。
              </span>
            </div>
          )}
        </section>

        <div className="detail-reason-box">
          <strong>{card.reason}</strong>
          {card.secondary && (
            <span className="detail-subtle">
              副特长：{catalog.families[card.secondary[0]]} · {catalog.features[card.secondary[1]] || card.secondary[1]} ({card.secondary[2].toFixed(2)})
            </span>
          )}
        </div>

        <div className="detail-grid">
          <section className="detail-panel">
            <h3>六维实证分布（缺失不补零）</h3>
            <SixAxisChart axes={card.axes} misratingSigned={card.misratingSigned} />
          </section>

          <section className="detail-panel">
            <h3>主谱面与实际难度</h3>
            <ul className="detail-list">
              {card.charts.map((ch, idx) => (
                <li key={idx}>
                  <strong>
                    {catalog.games[ch[0]]} {ch[1]} {ch[2]}
                  </strong>
                  <span>
                    {[
                      ch[3] ? `Lv.${ch[3]}` : null,
                      ch[4] !== null ? `定数 ${ch[4]}` : null,
                      ch[5] !== null ? `${ch[5].toLocaleString()} notes` : null,
                      ch[7],
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {belongingSets.length > 0 && (
          <section className="detail-panel">
            <h3>所属收集组合（{belongingSets.length} 组）</h3>
            <div className="detail-set-chips">
              {belongingSets.map((set) => {
                const ownedCnt = visibleOwned
                  ? set.ids.filter((wid) => Boolean(visibleOwned[wid])).length
                  : null;
                return (
                  <button
                    key={set.id}
                    type="button"
                    className="detail-set-chip"
                    onClick={() => {
                      if (onJumpToCollectionSet) {
                        onJumpToCollectionSet(set);
                        onClose();
                      }
                    }}
                  >
                    <span>{set.name}</span>
                    {ownedCnt !== null && (
                      <small>
                        {ownedCnt}/{set.count}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {card.popularity.length > 0 && (
          <section className="detail-panel">
            <h3>人气与文化证据</h3>
            <ul className="detail-list">
              {card.popularity.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </section>
        )}

        {(card.opinions.length > 0 || card.notes.length > 0) && (
          <section className="detail-panel">
            <h3>社区地雷 / 诈称与玩家点评</h3>
            <ul className="detail-list">
              {card.opinions.map((op, i) => (
                <li key={`op-${i}`}>{op}</li>
              ))}
              {card.notes.map(([h, txt], i) => (
                <li key={`nt-${i}`}>
                  <strong>{h}</strong>：{txt}
                </li>
              ))}
            </ul>
          </section>
        )}

        {card.tags.length > 0 && (
          <div className="rc-card-tags">
            {card.tags.map((tg) => (
              <span key={tg} className="tag-chip">
                {tg}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
