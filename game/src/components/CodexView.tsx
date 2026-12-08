import { useMemo, useState } from "react";
import { getVisibleOwned } from "../engine/drawEngine";
import { computeRecoverySpeedBonus, computeSecondsPerCredit } from "../engine/economy";
import { formatSongShareSnippet, getSongRedeemCode } from "../engine/redeemCode";
import type {
  FamilyId,
  GameCard,
  GameCatalog,
  GameId,
  GameplayParams,
  SaveState,
  Tier,
} from "../types";
import { CardCoverArt } from "./CardFace";

const TIER_ORDER: Record<Tier, number> = { UR: 5, SSR: 4, SR: 3, R: 2, N: 1 };
const PAGE_SIZE = 60;

export interface CodexViewProps {
  catalog: GameCatalog;
  params: GameplayParams;
  save: SaveState;
  onOpenCard: (card: GameCard) => void;
  onCopyRedeemCode: (card: GameCard, text: string, label: string) => void;
}

export function CodexView({
  catalog,
  params,
  save,
  onOpenCard,
  onCopyRedeemCode,
}: CodexViewProps) {
  const [query, setQuery] = useState("");
  const [gameFilter, setGameFilter] = useState<GameId | "all">("all");
  const [tierFilter, setTierFilter] = useState<Tier | "all">("all");
  const [familyFilter, setFamilyFilter] = useState<FamilyId | "all">("all");
  const [ownedFilter, setOwnedFilter] = useState<"all" | "owned" | "unowned">("all");
  const [sortBy, setSortBy] = useState<"rank" | "tier" | "bpm" | "owned_recent" | "copies">("rank");
  const [page, setPage] = useState(1);

  const visibleOwned = useMemo(() => getVisibleOwned(save), [save]);
  const ownedCount = Object.keys(visibleOwned).length;
  const speedBonusPct = Math.round(computeRecoverySpeedBonus(ownedCount, params) * 100);
  const secPerCredit = computeSecondsPerCredit(ownedCount, params);
  const step = params.credit_recovery.collection_speed_step_songs;
  const nextMilestone = Math.min(
    Math.ceil((params.credit_recovery.collection_speed_max_bonus / params.credit_recovery.collection_speed_step_bonus)) * step,
    (Math.floor(ownedCount / step) + 1) * step
  );

  const allCards = useMemo(() => Object.values(catalog.cards), [catalog.cards]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = allCards.filter((card) => {
      const isOwned = Boolean(visibleOwned[card.id]);
      if (ownedFilter === "owned" && !isOwned) return false;
      if (ownedFilter === "unowned" && isOwned) return false;
      if (gameFilter !== "all" && !card.games.includes(gameFilter)) return false;
      if (tierFilter !== "all" && card.tier !== tierFilter) return false;
      if (familyFilter !== "all" && card.primary?.[0] !== familyFilter) return false;
      if (!q) return true;
      if (card.title.toLowerCase().includes(q) || card.artist.toLowerCase().includes(q)) return true;
      if (card.aliases.some((a) => a.toLowerCase().includes(q))) return true;
      if (card.tags.some((t) => t.toLowerCase().includes(q))) return true;
      return false;
    });

    list.sort((a, b) => {
      if (sortBy === "tier") {
        if (TIER_ORDER[b.tier] !== TIER_ORDER[a.tier]) return TIER_ORDER[b.tier] - TIER_ORDER[a.tier];
        return (a.rank ?? 99999) - (b.rank ?? 99999);
      }
      if (sortBy === "bpm") {
        return (b.bpm ?? -1) - (a.bpm ?? -1);
      }
      if (sortBy === "owned_recent") {
        const ta = visibleOwned[a.id]?.firstAt ?? 0;
        const tb = visibleOwned[b.id]?.firstAt ?? 0;
        if (tb !== ta) return tb - ta;
        return (a.rank ?? 99999) - (b.rank ?? 99999);
      }
      if (sortBy === "copies") {
        const ca = visibleOwned[a.id]?.count ?? 0;
        const cb = visibleOwned[b.id]?.count ?? 0;
        if (cb !== ca) return cb - ca;
        return (a.rank ?? 99999) - (b.rank ?? 99999);
      }
      return (a.rank ?? 99999) - (b.rank ?? 99999);
    });

    return list;
  }, [allCards, visibleOwned, ownedFilter, gameFilter, tierFilter, familyFilter, query, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageCards = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <section className="page-section">
      <div className="section-banner">
        <div>
          <h2>
            歌曲图鉴 · 已收 {ownedCount.toLocaleString()} / {catalog.cardCount.toLocaleString()}（
            {((ownedCount / catalog.cardCount) * 100).toFixed(1)}%）
          </h2>
          <p className="detail-subtle">
            图鉴恢复加速：当前 <strong>+{speedBonusPct}%</strong>（约 {secPerCredit.toFixed(1)}s / CREDIT）· 每收集 {step} 首 +5%，上限 +40%
            {speedBonusPct < 40 ? ` · 下一档 ${nextMilestone} 首` : " · 已达最高加速"}
          </p>
        </div>
        <div className="codex-tier-summary">
          {(["UR", "SSR", "SR", "R", "N"] as const).map((tier) => {
            const total = allCards.filter((c) => c.tier === tier).length;
            const owned = allCards.filter((c) => c.tier === tier && visibleOwned[c.id]).length;
            return (
              <span key={tier} className="codex-tier-stat">
                <span className={`tier-pill tier-pill-${tier.toLowerCase()}`}>{tier}</span>
                <b>
                  {owned}/{total}
                </b>
              </span>
            );
          })}
        </div>
      </div>

      <div className="codex-filter-bar">
        <input
          type="search"
          className="search-input"
          placeholder="搜索曲名、作曲家、社区别名或词条（如 FREEDOM DiVE、病女、变速）…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />

        <select
          className="filter-select"
          value={gameFilter}
          onChange={(e) => {
            setGameFilter(e.target.value as GameId | "all");
            setPage(1);
          }}
        >
          <option value="all">全部机种</option>
          {(Object.entries(catalog.games) as [GameId, string][]).map(([gid, label]) => (
            <option key={gid} value={gid}>
              {label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={tierFilter}
          onChange={(e) => {
            setTierFilter(e.target.value as Tier | "all");
            setPage(1);
          }}
        >
          <option value="all">全部稀有度</option>
          {(["UR", "SSR", "SR", "R", "N"] as const).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={familyFilter}
          onChange={(e) => {
            setFamilyFilter(e.target.value as FamilyId | "all");
            setPage(1);
          }}
        >
          <option value="all">全部主路线</option>
          {(Object.entries(catalog.families) as [FamilyId, string][]).map(([fid, label]) => (
            <option key={fid} value={fid}>
              {label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={ownedFilter}
          onChange={(e) => {
            setOwnedFilter(e.target.value as "all" | "owned" | "unowned");
            setPage(1);
          }}
        >
          <option value="all">全部状态</option>
          <option value="owned">仅已拥有 ({ownedCount})</option>
          <option value="unowned">仅未拥有 ({catalog.cardCount - ownedCount})</option>
        </select>

        <select
          className="filter-select"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as typeof sortBy);
            setPage(1);
          }}
        >
          <option value="rank">按总榜排名</option>
          <option value="tier">按稀有度高→低</option>
          <option value="owned_recent">按最近获得</option>
          <option value="copies">按持有张数</option>
          <option value="bpm">按 BPM 高→低</option>
        </select>
      </div>

      <div className="codex-result-meta">
        <span>
          匹配 {filtered.length.toLocaleString()} 首歌曲 · 第 {safePage} / {totalPages} 页
        </span>
        {totalPages > 1 && (
          <div className="pager-controls">
            <button
              type="button"
              className="mini-btn mini-btn-ghost"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </button>
            <button
              type="button"
              className="mini-btn mini-btn-ghost"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
            </button>
          </div>
        )}
      </div>

      <div className="codex-grid">
        {pageCards.map((card) => {
          const info = visibleOwned[card.id];
          return (
            <article
              key={card.id}
              className={`codex-tile tier-border-${card.tier.toLowerCase()} ${
                info ? "codex-owned" : "codex-unowned"
              }`}
            >
              <button type="button" className="codex-tile-main" onClick={() => onOpenCard(card)}>
                <div className="codex-tile-top">
                  <span className={`tier-pill tier-pill-${card.tier.toLowerCase()}`}>{card.tier}</span>
                  {card.rank !== null && <span className="codex-rank">#{card.rank}</span>}
                  {info ? (
                    <span className="dup-pill">×{info.count}</span>
                  ) : (
                    <span className="codex-lock-dot">未收</span>
                  )}
                </div>
                <CardCoverArt card={card} className="codex-cover" />
                <strong className="codex-title" title={card.title}>
                  {card.title}
                </strong>
                <span className="codex-artist" title={card.artist}>
                  {card.artist || "未知署名"}
                </span>
                <div className="codex-foot-meta">
                  <span>{card.games.map((g) => catalog.games[g].replace("beatmania ", "")).join("/")}</span>
                  {card.bpm !== null && <span>{Math.round(card.bpm)} BPM</span>}
                </div>
              </button>

              {info && (
                <div className="codex-share-row">
                  <code className="codex-code-mini">{getSongRedeemCode(card.id)}</code>
                  <button
                    type="button"
                    className="codex-copy-btn"
                    title="复制歌曲分享文案（含固定兑换码）"
                    onClick={() => onCopyRedeemCode(card, formatSongShareSnippet(card, catalog), "分享文案")}
                  >
                    分享码
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="pager-bottom">
          <button
            type="button"
            className="mini-btn mini-btn-ghost"
            disabled={safePage <= 1}
            onClick={() => setPage(1)}
          >
            首页
          </button>
          <button
            type="button"
            className="mini-btn mini-btn-ghost"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            上一页
          </button>
          <span className="detail-subtle">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            className="mini-btn mini-btn-ghost"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            下一页
          </button>
          <button
            type="button"
            className="mini-btn mini-btn-ghost"
            disabled={safePage >= totalPages}
            onClick={() => setPage(totalPages)}
          >
            末页
          </button>
        </div>
      )}
    </section>
  );
}
