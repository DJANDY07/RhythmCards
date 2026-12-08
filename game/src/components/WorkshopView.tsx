import { useMemo, useState } from "react";
import { getVisibleOwned } from "../engine/drawEngine";
import {
  extractRedeemCode,
  formatSongShareSnippet,
  getSongRedeemCode,
} from "../engine/redeemCode";
import type {
  FamilyId,
  GameCard,
  GameCatalog,
  GameplayParams,
  SaveState,
  Tier,
} from "../types";

const TIER_ORDER: Record<Tier, number> = { UR: 5, SSR: 4, SR: 3, R: 2, N: 1 };

export interface WorkshopViewProps {
  catalog: GameCatalog;
  params: GameplayParams;
  save: SaveState;
  codeIndex: Map<string, string>;
  onRedeemCode: (rawInput: string) => void;
  onCopyRedeemCode: (card: GameCard, text: string, label: string) => void;
  onExchangeCredits: () => void;
  onExchangeRadar: () => void;
  onExchangeLens: (family: FamilyId) => void;
  onCraftCard: (card: GameCard) => void;
  onRedeemUrSelector: (card: GameCard) => void;
  onOpenCard: (card: GameCard) => void;
}

export function WorkshopView({
  catalog,
  params,
  save,
  codeIndex,
  onRedeemCode,
  onCopyRedeemCode,
  onExchangeCredits,
  onExchangeRadar,
  onExchangeLens,
  onCraftCard,
  onRedeemUrSelector,
  onOpenCard,
}: WorkshopViewProps) {
  const [codeInput, setCodeInput] = useState("");
  const [craftQuery, setCraftQuery] = useState("");
  const [craftTier, setCraftTier] = useState<"SSR" | "SR" | "R" | "N">("SSR");
  const [urQuery, setUrQuery] = useState("");
  const [shareQuery, setShareQuery] = useState("");

  const visibleOwned = useMemo(() => getVisibleOwned(save), [save]);
  const allCards = useMemo(() => Object.values(catalog.cards), [catalog.cards]);

  // Live preview of extracted redeem code format
  const parsedCode = useMemo(() => extractRedeemCode(codeInput), [codeInput]);
  const matchedPreviewCard = useMemo(() => {
    if (!parsedCode) return null;
    const cid = codeIndex.get(parsedCode);
    return cid ? catalog.cards[cid] || null : null;
  }, [parsedCode, codeIndex, catalog.cards]);

  // Owned cards available to share (sorted rarest first)
  const shareableOwned = useMemo(() => {
    const q = shareQuery.trim().toLowerCase();
    return Object.keys(visibleOwned)
      .map((id) => catalog.cards[id])
      .filter((c): c is GameCard => Boolean(c))
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          c.artist.toLowerCase().includes(q) ||
          getSongRedeemCode(c.id).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (TIER_ORDER[b.tier] !== TIER_ORDER[a.tier]) return TIER_ORDER[b.tier] - TIER_ORDER[a.tier];
        return (a.rank ?? 99999) - (b.rank ?? 99999);
      });
  }, [visibleOwned, catalog.cards, shareQuery]);

  // Unowned craftable cards (Lv.30+, N/R/SR/SSR only, excluding UR)
  const craftUnlocked = save.level >= params.shards.craft_unlock_level;
  const craftCandidates = useMemo(() => {
    const q = craftQuery.trim().toLowerCase();
    return allCards
      .filter((c) => c.tier === craftTier && !visibleOwned[c.id])
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          c.artist.toLowerCase().includes(q) ||
          c.aliases.some((a) => a.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => (a.rank ?? 99999) - (b.rank ?? 99999));
  }, [allCards, craftTier, visibleOwned, craftQuery]);

  // Unowned UR cards for UR Selector
  const unownedUrs = useMemo(() => {
    const q = urQuery.trim().toLowerCase();
    return allCards
      .filter((c) => c.tier === "UR" && !visibleOwned[c.id])
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          c.artist.toLowerCase().includes(q) ||
          c.aliases.some((a) => a.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => (a.rank ?? 99999) - (b.rank ?? 99999));
  }, [allCards, visibleOwned, urQuery]);

  const handleSubmitCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;
    onRedeemCode(codeInput);
    setCodeInput("");
  };

  return (
    <section className="page-section workshop-layout">
      {/* SECTION 1: FIXED SONG REDEEM CODE TERMINAL */}
      <div className="workshop-panel redeem-hero-panel">
        <div className="panel-head">
          <div>
            <h2>歌曲固定兑换码 · 分享与兑换终端</h2>
            <p className="detail-subtle">
              全库 4,211 首歌曲每首拥有唯一且永久固定的兑换码（<code>RC-XXXX-XXXX</code>）。抽到歌曲后可分享给好友，未拥有该曲的玩家输入兑换码即可直接领取卡片（每曲限兑 1 次）。
            </p>
          </div>
          <span className="rank-chip">
            已分享 {save.stats.codesShared} 次 · 已兑换 {save.stats.codesRedeemed} 首
          </span>
        </div>

        <form className="redeem-form" onSubmit={handleSubmitCode}>
          <input
            type="text"
            className="redeem-input"
            placeholder="输入歌曲兑换码（如 RC-7K4M-9P2X），或直接粘贴好友发来的整段分享文案…"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
          />
          <button type="submit" className="primary-btn compact-cta" disabled={!codeInput.trim()}>
            立即兑换歌曲卡片
          </button>
        </form>

        {codeInput.trim() && (
          <div className="redeem-live-hint">
            {parsedCode ? (
              matchedPreviewCard ? (
                visibleOwned[matchedPreviewCard.id] ? (
                  <span className="hint-warn">
                    识别到固定码 <code>{parsedCode}</code>（{matchedPreviewCard.title}）— 你已拥有此曲，可直接将该码分享给他人！
                  </span>
                ) : (
                  <span className="hint-ok">
                    ✓ 已识别有效歌曲固定兑换码 <code>{parsedCode}</code>，点击「立即兑换歌曲卡片」揭晓并入库！
                  </span>
                )
              ) : (
                <span className="hint-err">
                  格式正确（<code>{parsedCode}</code>），但曲库中无对应歌曲，请检查字母是否拼错。
                </span>
              )
            ) : (
              <span className="hint-muted">
                请输入 <code>RC-XXXX-XXXX</code> 格式兑换码，或直接粘贴包含兑换码的整段分享文案。
              </span>
            )}
          </div>
        )}

        {/* MY SHAREABLE CODES */}
        <div className="share-subpanel">
          <div className="panel-head">
            <h3>我已拥有、可分享的歌曲固定码（{shareableOwned.length} 首）</h3>
            <input
              type="search"
              className="search-input search-input-sm"
              placeholder="筛选已拥有曲名/作者/兑换码…"
              value={shareQuery}
              onChange={(e) => setShareQuery(e.target.value)}
            />
          </div>
          {shareableOwned.length === 0 ? (
            <p className="detail-subtle">还没有拥有歌曲，先去抽卡大厅开一包吧！抽到后即可在这里或歌曲详情页复制固定兑换码分享给朋友。</p>
          ) : (
            <div className="share-code-list">
              {shareableOwned.slice(0, 18).map((card) => {
                const code = getSongRedeemCode(card.id);
                return (
                  <div key={card.id} className="share-code-row">
                    <button
                      type="button"
                      className="share-song-link"
                      onClick={() => onOpenCard(card)}
                    >
                      <span className={`tier-pill tier-pill-${card.tier.toLowerCase()}`}>{card.tier}</span>
                      <strong>{card.title}</strong>
                      <span className="detail-subtle">{card.artist || "未知署名"}</span>
                    </button>
                    <div className="share-code-right">
                      <code className="code-badge">{code}</code>
                      <button
                        type="button"
                        className="mini-btn mini-btn-active"
                        onClick={() => onCopyRedeemCode(card, code, "固定兑换码")}
                      >
                        复制码
                      </button>
                      <button
                        type="button"
                        className="mini-btn mini-btn-ghost"
                        onClick={() =>
                          onCopyRedeemCode(card, formatSongShareSnippet(card, catalog), "分享文案")
                        }
                      >
                        复制文案
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: SHARD EXCHANGE BOOTH */}
      <div className="workshop-panel">
        <div className="panel-head">
          <div>
            <h2>唱片碎片工坊 · 资源兑换</h2>
            <p className="detail-subtle">
              重复曲目自动分解为唱片碎片（N 1 / R 3 / SR 10 / SSR 30 / UR 100），可换取抽卡资源与定向道具。
            </p>
          </div>
          <span className="rank-chip">当前持有：{save.resources.shards} 碎片</span>
        </div>

        <div className="shop-grid">
          <div className="shop-item">
            <strong>10 CREDIT 投币包</strong>
            <p className="detail-subtle">立即可用于单抽或十连。</p>
            <button
              type="button"
              className="mini-btn mini-btn-active"
              disabled={save.resources.shards < params.shards.shop_costs.credits_10}
              onClick={onExchangeCredits}
            >
              {params.shards.shop_costs.credits_10} 碎片兑换
            </button>
          </div>

          <div className="shop-item">
            <strong>新曲雷达 ×1</strong>
            <p className="detail-subtle">十连附加后，未拥有歌曲权重提升至 ×10。</p>
            <button
              type="button"
              className="mini-btn mini-btn-active"
              disabled={save.resources.shards < params.shards.shop_costs.radar_1}
              onClick={onExchangeRadar}
            >
              {params.shards.shop_costs.radar_1} 碎片兑换
            </button>
          </div>

          {(
            [
              { fam: "challenge", label: "挑战聚焦透镜 ×1", desc: "SR+ 挑战路线主特长权重 ×5。" },
              { fam: "quirk", label: "奇异聚焦透镜 ×1", desc: "SR+ 奇异路线主特长权重 ×5。" },
              { fam: "popularity", label: "人气聚焦透镜 ×1", desc: "SR+ 人气路线主特长权重 ×5。" },
            ] as const
          ).map((item) => (
            <div key={item.fam} className="shop-item">
              <strong>{item.label}</strong>
              <p className="detail-subtle">{item.desc}</p>
              <button
                type="button"
                className="mini-btn mini-btn-active"
                disabled={save.resources.shards < params.shards.shop_costs.lens_1}
                onClick={() => onExchangeLens(item.fam)}
              >
                {params.shards.shop_costs.lens_1} 碎片兑换
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION 3: LV.30 DIRECT CARD CRAFTING */}
      <div className="workshop-panel">
        <div className="panel-head">
          <div>
            <h2>碎片定向铸造（Lv.{params.shards.craft_unlock_level} 解锁 · 不含 UR）</h2>
            <p className="detail-subtle">
              可直接消耗碎片铸造任意尚未拥有的 N（20）/ R（60）/ SR（200）/ SSR（600）曲目，精准收官缺失组合。
            </p>
          </div>
          <span className="rank-chip">
            {craftUnlocked ? "已解锁" : `当前 Lv.${save.level} / 需 Lv.${params.shards.craft_unlock_level}`}
          </span>
        </div>

        <div className="workshop-filter-row">
          <div className="col-tabs">
            {(["SSR", "SR", "R", "N"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`tab-pill ${craftTier === t ? "tab-pill-active" : ""}`}
                onClick={() => setCraftTier(t)}
              >
                {t} ({params.shards.craft_card_costs[t]} 碎)
              </button>
            ))}
          </div>
          <input
            type="search"
            className="search-input search-input-sm"
            placeholder={`搜索未拥有 ${craftTier} 曲名或作曲家…`}
            value={craftQuery}
            onChange={(e) => setCraftQuery(e.target.value)}
          />
        </div>

        <div className="craft-list">
          {craftCandidates.slice(0, 24).map((card) => {
            const cost = params.shards.craft_card_costs[craftTier];
            const canCraft = craftUnlocked && save.resources.shards >= cost;
            return (
              <div key={card.id} className="craft-row">
                <button type="button" className="share-song-link" onClick={() => onOpenCard(card)}>
                  <span className={`tier-pill tier-pill-${card.tier.toLowerCase()}`}>{card.tier}</span>
                  <strong>{card.title}</strong>
                  <span className="detail-subtle">
                    {card.artist || "未知署名"} · {card.games.map((g) => catalog.games[g]).join("/")}
                  </span>
                </button>
                <button
                  type="button"
                  className="mini-btn mini-btn-active"
                  disabled={!canCraft}
                  onClick={() => onCraftCard(card)}
                >
                  {cost} 碎片铸造
                </button>
              </div>
            );
          })}
          {craftCandidates.length === 0 && (
            <p className="detail-subtle">当前筛选下已无未拥有的 {craftTier} 歌曲！</p>
          )}
        </div>
      </div>

      {/* SECTION 4: UR SELECTOR BOOTH */}
      <div className="workshop-panel ur-booth-panel">
        <div className="panel-head">
          <div>
            <h2>UR 自选券兑换台（剩余未拥有 {unownedUrs.length} 首 UR）</h2>
            <p className="detail-subtle">
              来自终极图鉴/大满贯成就的「UR 自选券」可在此任选 1 首尚未拥有的殿堂级 UR 曲目。
            </p>
          </div>
          <span className="rank-chip">持有 UR 自选券：{save.resources.ur_selector}</span>
        </div>

        <input
          type="search"
          className="search-input"
          placeholder="搜索未拥有的 UR 曲名、别名或作曲家…"
          value={urQuery}
          onChange={(e) => setUrQuery(e.target.value)}
        />

        <div className="craft-list">
          {unownedUrs.map((card) => (
            <div key={card.id} className="craft-row craft-row-ur">
              <button type="button" className="share-song-link" onClick={() => onOpenCard(card)}>
                <span className="tier-pill tier-pill-ur">UR</span>
                <strong>{card.title}</strong>
                <span className="detail-subtle">
                  {card.artist || "未知署名"} · {card.reason}
                </span>
              </button>
              <button
                type="button"
                className="ur-mini-btn"
                disabled={save.resources.ur_selector < 1}
                onClick={() => onRedeemUrSelector(card)}
              >
                自选领取
              </button>
            </div>
          ))}
          {unownedUrs.length === 0 && (
            <p className="detail-subtle">恭喜！你已经集齐全部 UR 曲目！</p>
          )}
        </div>
      </div>
    </section>
  );
}
