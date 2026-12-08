import { useEffect, useMemo, useState } from "react";
import { evaluateCollectionSet } from "../engine/collections";
import { getVisibleOwned } from "../engine/drawEngine";
import type {
  CollectionSet,
  GameCard,
  GameCatalog,
  GameCollections,
  GameplayParams,
  ResourceKey,
  SaveState,
} from "../types";

export interface CollectionsViewProps {
  collections: GameCollections;
  catalog: GameCatalog;
  params: GameplayParams;
  save: SaveState;
  focusSetId?: string | null;
  onClaimTier: (set: CollectionSet, tierIndex: number) => void;
  onClaimAllTiers: () => void;
  onOpenCard: (card: GameCard) => void;
  onSelectPack?: (packId: string) => void;
}

export function CollectionsView({
  collections,
  catalog,
  params,
  save,
  focusSetId,
  onClaimTier,
  onClaimAllTiers,
  onOpenCard,
  onSelectPack,
}: CollectionsViewProps) {
  const [activeCategory, setActiveCategory] = useState<string>("event");
  const [onlyClaimable, setOnlyClaimable] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(focusSetId || null);

  useEffect(() => {
    if (!focusSetId) return;
    const found = collections.sets.find((s) => s.id === focusSetId);
    if (found) {
      setActiveCategory(found.category);
      setOnlyClaimable(false);
      setQuery(found.name);
      setExpandedId(found.id);
    }
  }, [focusSetId, collections.sets]);

  const visibleOwned = useMemo(() => getVisibleOwned(save), [save]);
  const claimedSet = useMemo(() => new Set(save.claimedCollectionTiers), [save.claimedCollectionTiers]);

  const allEvaluated = useMemo(
    () => collections.sets.map((s) => evaluateCollectionSet(s, visibleOwned, claimedSet)),
    [collections.sets, visibleOwned, claimedSet]
  );

  const totalClaimable = useMemo(
    () => allEvaluated.reduce((acc, r) => acc + r.claimableTiers.length, 0),
    [allEvaluated]
  );
  const totalCompletedTiers = useMemo(
    () => allEvaluated.reduce((acc, r) => acc + r.completedTiers, 0),
    [allEvaluated]
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allEvaluated
      .filter(({ set, claimableTiers }) => {
        if (onlyClaimable && claimableTiers.length === 0) return false;
        if (!onlyClaimable && activeCategory !== "all" && set.category !== activeCategory) return false;
        if (!q) return true;
        if (
          set.name.toLowerCase().includes(q) ||
          set.subcategory.toLowerCase().includes(q) ||
          set.description.toLowerCase().includes(q)
        ) {
          return true;
        }
        return set.ids.some((id) => catalog.cards[id]?.title.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (b.claimableTiers.length !== a.claimableTiers.length) {
          return b.claimableTiers.length - a.claimableTiers.length;
        }
        const pa = a.ownedCount / a.set.count;
        const pb = b.ownedCount / b.set.count;
        if (pb !== pa) return pb - pa;
        return a.set.name.localeCompare(b.set.name);
      });
  }, [allEvaluated, activeCategory, onlyClaimable, query, catalog.cards]);

  const catTabs = [
    { key: "event", label: `${collections.categoryLabels.event} (${collections.summaryByCategory.event || 0})` },
    { key: "series", label: `${collections.categoryLabels.series} (${collections.summaryByCategory.series || 0})` },
    { key: "pack_chapter", label: `${collections.categoryLabels.pack_chapter} (${collections.summaryByCategory.pack_chapter || 0})` },
    { key: "creator", label: `${collections.categoryLabels.creator} (${collections.summaryByCategory.creator || 0})` },
    { key: "style_feature", label: `${collections.categoryLabels.style_feature} (${collections.summaryByCategory.style_feature || 0})` },
    { key: "all", label: `全部 (${collections.totalSets})` },
  ];

  // Quick lookup for artist packs to provide missing-song pack hints
  const artistPackMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of catalog.packs) {
      if (p.artist) m.set(p.artist, p.id);
    }
    return m;
  }, [catalog.packs]);

  return (
    <section className="page-section">
      <div className="section-banner">
        <div>
          <h2>收集组合图鉴 · {collections.totalSets} 组 / {collections.totalTiers} 领奖档位</h2>
          <p className="detail-subtle">
            已完成 {totalCompletedTiers} / {collections.totalTiers} 档 · 覆盖官方活动/赛事、曲系、曲包章节、创作者与特色专题，奖励 7 类抽卡资源。
          </p>
        </div>
        <div className="section-banner-actions">
          <button
            type="button"
            className={`mini-btn ${onlyClaimable ? "mini-btn-active" : "mini-btn-ghost"}`}
            onClick={() => setOnlyClaimable((v) => !v)}
          >
            仅看可领奖 ({totalClaimable})
          </button>
          <button
            type="button"
            className="primary-btn compact-cta"
            disabled={totalClaimable === 0}
            onClick={onClaimAllTiers}
          >
            一键全领 ({totalClaimable})
          </button>
        </div>
      </div>

      <div className="col-filters">
        <div className="col-tabs">
          {catTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`tab-pill ${!onlyClaimable && activeCategory === t.key ? "tab-pill-active" : ""}`}
              onClick={() => {
                setOnlyClaimable(false);
                setActiveCategory(t.key);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="search-input"
          placeholder="搜索活动、系列、作曲家或包含的曲名…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="col-list-page">
        {rows.length === 0 && (
          <p className="empty-state-box">当前筛选下暂无匹配的收集组合。</p>
        )}
        {rows.slice(0, 80).map(({ set, ownedCount, claimableTiers }) => {
          const pct = Math.round((ownedCount / set.count) * 100);
          const expanded = expandedId === set.id;
          const suggestedPackId =
            set.game
              ? `game_${set.game}`
              : set.name.startsWith("作曲家 · ")
                ? artistPackMap.get(set.name.replace("作曲家 · ", "")) || null
                : null;
          const suggestedPack = suggestedPackId
            ? catalog.packs.find((p) => p.id === suggestedPackId) || null
            : null;

          return (
            <article key={set.id} className={`col-card ${claimableTiers.length > 0 ? "col-card-claimable" : ""}`}>
              <div className="col-card-top" onClick={() => setExpandedId(expanded ? null : set.id)}>
                <div>
                  <span className="col-subcat">{set.subcategory}</span>
                  <h3>{set.name}</h3>
                  <p className="detail-subtle">{set.description}</p>
                </div>
                <div className="col-progress-col">
                  <strong>
                    {ownedCount} / {set.count}
                  </strong>
                  <div className="col-bar">
                    <div className="col-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="detail-subtle">{expanded ? "收起曲目 ▲" : "展开曲目 ▼"}</span>
                </div>
              </div>

              <div className="col-tiers">
                {set.tiers.map((tier, idx) => {
                  const key = `${set.id}#${idx}`;
                  const claimed = claimedSet.has(key);
                  const reached = ownedCount >= tier.target;
                  const rewardText = Object.entries(tier.rewards)
                    .map(([rk, rv]) => `${params.resources[rk as ResourceKey]?.short || rk} +${rv}`)
                    .join(" · ");
                  return (
                    <div key={idx} className={`col-tier-row ${claimed ? "tier-claimed" : reached ? "tier-ready" : ""}`}>
                      <span>
                        <strong>{tier.label}</strong> → {rewardText}
                      </span>
                      {claimed ? (
                        <span className="claimed-tag">已领取</span>
                      ) : reached ? (
                        <button type="button" className="mini-btn mini-btn-active" onClick={() => onClaimTier(set, idx)}>
                          领取奖励
                        </button>
                      ) : (
                        <span className="detail-subtle">还差 {tier.target - ownedCount} 首</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {expanded && (
                <div className="col-expanded-body">
                  {suggestedPack && ownedCount < set.count && onSelectPack && (
                    <div className="missing-hint-row">
                      <span>缺曲线索：推荐前往「{suggestedPack.name}」抽取</span>
                      <button
                        type="button"
                        className="mini-btn mini-btn-ghost"
                        onClick={() => onSelectPack(suggestedPack.id)}
                      >
                        去抽此包 →
                      </button>
                    </div>
                  )}
                  <div className="col-songs-grid">
                    {set.ids.map((wid) => {
                      const card = catalog.cards[wid];
                      if (!card) return null;
                      const owned = Boolean(visibleOwned[wid]);
                      return (
                        <button
                          key={wid}
                          type="button"
                          className={`col-song-chip ${owned ? "song-owned" : "song-missing"}`}
                          onClick={() => onOpenCard(card)}
                        >
                          <span className={`tier-dot tier-dot-${card.tier.toLowerCase()}`}>{card.tier}</span>
                          <span className="col-song-name">{card.title}</span>
                          {owned && <span className="owned-check">✓</span>}
                        </button>
                      );
                    })}
                    {set.sourceNote && <p className="col-source-note">证据来源：{set.sourceNote}</p>}
                  </div>
                </div>
              )}
            </article>
          );
        })}
        {rows.length > 80 && (
          <p className="detail-subtle" style={{ textAlign: "center", padding: "12px" }}>
            当前匹配 {rows.length} 组，已显示前 80 组，请用搜索框缩小范围。
          </p>
        )}
      </div>
    </section>
  );
}
