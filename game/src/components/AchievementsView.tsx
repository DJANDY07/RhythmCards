import { useMemo, useState } from "react";
import type { AchievementProgress } from "../engine/achievements";
import type { GameAchievements, GameplayParams, ResourceKey } from "../types";

export interface AchievementsViewProps {
  achievements: GameAchievements;
  evaluated: AchievementProgress[];
  params: GameplayParams;
  onClaim: (achievementId: string) => void;
  onClaimAll: () => void;
}

export function AchievementsView({
  achievements,
  evaluated,
  params,
  onClaim,
  onClaimAll,
}: AchievementsViewProps) {
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [onlyClaimable, setOnlyClaimable] = useState(false);

  const totalClaimable = useMemo(
    () => evaluated.filter((a) => a.claimable).length,
    [evaluated]
  );
  const totalCompleted = useMemo(
    () => evaluated.filter((a) => a.completed).length,
    [evaluated]
  );

  const filtered = useMemo(() => {
    return evaluated
      .filter((item) => {
        if (onlyClaimable && !item.claimable) return false;
        if (!onlyClaimable && activeCategory !== "all" && item.def.category !== activeCategory) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.claimable !== b.claimable) return a.claimable ? -1 : 1;
        if (a.claimed !== b.claimed) return a.claimed ? 1 : -1;
        const pa = a.current / Math.max(1, a.target);
        const pb = b.current / Math.max(1, b.target);
        if (pb !== pa) return pb - pa;
        return a.def.name.localeCompare(b.def.name);
      });
  }, [evaluated, activeCategory, onlyClaimable]);

  const categories = [
    { key: "all", label: `全部 (${achievements.totalAchievements})` },
    ...Object.entries(achievements.categoryLabels).map(([key, label]) => ({
      key,
      label: `${label} (${achievements.summaryByCategory[key] || 0})`,
    })),
  ];

  return (
    <section className="page-section">
      <div className="section-banner">
        <div>
          <h2>成就系统 · {totalCompleted} / {achievements.totalAchievements} 已达成</h2>
          <p className="detail-subtle">
            取消称号，所有成就均直接赠送实打实的抽卡资源（CREDIT、机种定向券、通行证、升格券、新曲雷达、聚焦透镜、UR 信号/自选券）。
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
            onClick={onClaimAll}
          >
            一键全领 ({totalClaimable})
          </button>
        </div>
      </div>

      <div className="col-tabs">
        {categories.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`tab-pill ${!onlyClaimable && activeCategory === c.key ? "tab-pill-active" : ""}`}
            onClick={() => {
              setOnlyClaimable(false);
              setActiveCategory(c.key);
            }}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="ach-grid">
        {filtered.length === 0 && (
          <p className="empty-state-box">当前筛选下没有成就条目。</p>
        )}
        {filtered.map((item) => {
          const pct = Math.min(100, Math.round((item.current / Math.max(1, item.target)) * 100));
          return (
            <article
              key={item.def.id}
              className={`ach-card ${
                item.claimable ? "ach-claimable" : item.claimed ? "ach-claimed" : ""
              }`}
            >
              <div className="ach-card-head">
                <div>
                  <span className="col-subcat">
                    {achievements.categoryLabels[item.def.category] || item.def.category}
                  </span>
                  <h3>{item.def.name}</h3>
                </div>
                <strong className="ach-ratio">
                  {item.current} / {item.target}
                </strong>
              </div>
              <p className="detail-subtle">{item.def.description}</p>
              <div className="col-bar">
                <div className="col-bar-fill" style={{ width: `${pct}%` }} />
              </div>

              <div className="ach-card-foot">
                <div className="ach-reward-chips">
                  {Object.entries(item.def.rewards).map(([rk, rv]) => (
                    <span key={rk} className="reward-chip">
                      {params.resources[rk as ResourceKey]?.short || rk} +{rv}
                    </span>
                  ))}
                </div>
                {item.claimed ? (
                  <span className="claimed-tag">已领取</span>
                ) : item.claimable ? (
                  <button
                    type="button"
                    className="mini-btn mini-btn-active"
                    onClick={() => onClaim(item.def.id)}
                  >
                    领取奖励
                  </button>
                ) : (
                  <span className="detail-subtle">{pct}%</span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
