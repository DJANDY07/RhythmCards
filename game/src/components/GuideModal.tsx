import { useMemo, useState } from "react";
import type { GameCatalog, GameplayParams, Tier } from "../types";

type GuideTab = "quickstart" | "gacha" | "rarity" | "workshop";

export interface GuideModalProps {
  params: GameplayParams;
  catalog: GameCatalog;
  isFirstVisit: boolean;
  onClose: () => void;
}

export function GuideModal({ params, catalog, isFirstVisit, onClose }: GuideModalProps) {
  const [tab, setTab] = useState<GuideTab>("quickstart");

  const tierRateText = useMemo(() => {
    const total = params.tiers.reduce((acc, t) => acc + params.base_tier_weights[t], 0);
    return params.tiers
      .map((t) => `${t} ${((params.base_tier_weights[t] / Math.max(1, total)) * 100).toFixed(1)}%`)
      .join(" · ");
  }, [params]);

  const poolCounts = useMemo(() => {
    const cnt: Record<Tier, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
    for (const c of Object.values(catalog.cards)) cnt[c.tier] += 1;
    return cnt;
  }, [catalog.cards]);

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="RhythmCards 玩法规则与新手指南"
    >
      <div className="guide-modal" onClick={(e) => e.stopPropagation()}>
        <header className="detail-top">
          <div>
            <span className="guide-kicker">RHYTHMCARDS FIELD MANUAL · {params.params_version}</span>
            <h2 className="guide-title">玩法规则与新手指南</h2>
          </div>
          <button type="button" className="icon-close" onClick={onClose} aria-label="关闭指南">
            ×
          </button>
        </header>

        <div className="guide-tabs" role="tablist">
          {(
            [
              { id: "quickstart", label: "① 30秒速通" },
              { id: "gacha", label: "② 抽卡、保底与7类道具" },
              { id: "rarity", label: "③ 稀有度与六维图" },
              { id: "workshop", label: "④ 碎片工坊与固定兑换码" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`tab-pill ${tab === t.id ? "tab-pill-active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="guide-body">
          {tab === "quickstart" && (
            <div className="guide-section">
              <p className="guide-lead">
                <strong>RhythmCards</strong> 是一款基于真实音游曲库（beatmania IIDX / maimai DX / Arcaea / Phigros，共 4,211 首歌曲）的抽卡收藏与轻量增量游戏。目标很简单：<strong>开卡包、听歌识曲、集齐活动/作曲家组合与全图鉴</strong>。
              </p>

              <div className="guide-step-grid">
                <div className="guide-step-card">
                  <span className="guide-step-num">STEP 01</span>
                  <h3>选卡包，单抽或十连</h3>
                  <p>
                    在大厅选择全曲库、四机种包或随等级解锁的主题包。初始自带{" "}
                    <strong>{params.credit_recovery.initial_credits} CREDIT + 1 SR+券 + 1 新曲雷达</strong>
                    ，可直接开抽；CREDIT 每 <strong>{params.credit_recovery.seconds_per_credit} 秒</strong>自动恢复 +1（上限 {params.credit_recovery.natural_cap}），每多收 500 首歌曲恢复提速 +5%（最高 +40%）。
                  </p>
                </div>

                <div className="guide-step-card">
                  <span className="guide-step-num">STEP 02</span>
                  <h3>撕开金属包，按序逐张揭晓</h3>
                  <p>
                    每次抽卡会先静默预加载曲绘与试听（绝不剧透），就绪后点击/拖动或按空格撕开卡包。十连<strong>严格按抽出顺序</strong>逐张翻开，SR/SSR/UR 会按歌曲真实 BPM 倒数铺垫并自动试听。
                  </p>
                </div>

                <div className="guide-step-card">
                  <span className="guide-step-num">STEP 03</span>
                  <h3>领 453 组组合与 102 项成就</h3>
                  <p>
                    没有每日任务和打卡负担。随时去「收集组合」和「成就」页点击<strong>一键全领</strong>，直接获取机种十连券、主题通行证、升格券、新曲雷达、聚焦透镜、UR 信号/自选券等多样抽卡资源。
                  </p>
                </div>

                <div className="guide-step-card">
                  <span className="guide-step-num">STEP 04</span>
                  <h3>固定歌曲兑换码，好友互换传唱</h3>
                  <p>
                    全库 4,211 首歌每首都有唯一的永久固定码（<code>RC-XXXX-XXXX</code>）。抽到后可在歌曲详情或工坊复制分享；未拥有该曲的朋友粘贴码或分享文案即可直接领卡。
                  </p>
                </div>
              </div>

              <div className="guide-callout">
                <strong>轻量增量节奏说明（方案 B）：</strong>
                开局前 100–180 抽可借升级与初期成就/组合畅快连抽，快速上手四机种曲库；中后期自然恢复 CREDIT 与组合/成就爆发相辅相成，到 Lv.30 后还能用重复卡碎片直接铸造任意缺失的非 UR 曲目。
              </div>
            </div>
          )}

          {tab === "gacha" && (
            <div className="guide-section">
              <div className="guide-two-col">
                <div className="guide-box">
                  <h3>基础出货率与等级成长</h3>
                  <ul className="guide-list">
                    <li>
                      <strong>基础权重</strong>：{tierRateText}（主题包若缺某档会自动重分配概率，大厅右侧实时公示）。
                    </li>
                    <li>
                      <strong>Lv.1–{params.leveling.max_level} 成长</strong>：抽卡得 XP（新曲 ×2），每升 1 级令 SR/SSR/UR 相对权重 <strong>+0.6%</strong>（满级 Lv.50 合计 +30%），每级赠 {params.leveling.rewards.every_level_credits} CR，逢 3/5/10 级额外赠各类券与道具。
                    </li>
                    <li>
                      <strong>单抽/十连共享保底</strong>：连续 <strong>{params.pity.r_plus_every}</strong> 抽必出 R+，连续 <strong>{params.pity.ssr_plus_every}</strong> 抽必出 SSR+；出货立即清零对应计数。
                    </li>
                    <li>
                      <strong>图鉴保护 ×{params.protection.unowned_weight_multiplier}</strong>：同稀有度内尚未拥有的歌曲默认拥有 3 倍权重，大幅减少前期重复。
                    </li>
                  </ul>
                </div>

                <div className="guide-box">
                  <h3>卡包消耗与解锁规则</h3>
                  <ul className="guide-list">
                    <li>
                      <strong>标准包 / 四机种包</strong>（初始全开放）：单抽 {params.draw_costs.standard.single} CR / 十连 {params.draw_costs.standard.ten} CR。
                    </li>
                    <li>
                      <strong>主题包（68 包）</strong>：单抽 {params.draw_costs.theme.single} CR / 十连 {params.draw_costs.theme.ten} CR。
                    </li>
                    <li>
                      <strong>等级解锁</strong>：三路线包（Lv.{params.packs.unlock_levels.route}）、年代包（Lv.{params.packs.unlock_levels.era}）、特色词条包（Lv.{params.packs.unlock_levels.tag}）、BPM 包（Lv.{params.packs.unlock_levels.bpm}）。
                    </li>
                    <li>
                      <strong>55 位作曲家包</strong>：拥有该作曲家任意 {params.packs.artist_pack_unlock_owned} 首歌曲即自动解锁。
                    </li>
                  </ul>
                </div>
              </div>

              <div className="guide-box">
                <h3>7 类抽卡资源与附加道具用法速查</h3>
                <div className="guide-resource-grid">
                  <div>
                    <strong>机种定向十连券</strong>
                    <span>选中对应机种包时，在抽卡按钮区直接免 CR 十连。</span>
                  </div>
                  <div>
                    <strong>主题通行证</strong>
                    <span>选中任意已解锁主题包（含作曲家包）时，免 15 CR 十连。</span>
                  </div>
                  <div>
                    <strong>SR+ / SSR+ 保底券</strong>
                    <span>抽卡前在道具栏勾选附加，保证本轮至少 1 张 SR+ / SSR+。</span>
                  </div>
                  <div>
                    <strong>新曲雷达 ×10</strong>
                    <span>十连前勾选，未拥有歌曲权重由 ×3 暴涨至 ×10，补漏神器。</span>
                  </div>
                  <div>
                    <strong>三路线聚焦透镜 ×5</strong>
                    <span>抽卡前勾选，SR+ 命中对应路线（挑战/奇异/人气）权重 ×5。</span>
                  </div>
                  <div>
                    <strong>UR 信号券 / UR 自选券</strong>
                    <span>信号券在含 UR 的包内直接单抽必出 UR；自选券在工坊任选未拥有 UR。</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "rarity" && (
            <div className="guide-section">
              <p className="guide-lead">
                本曲库采用实证驱动的 <strong>三路线特长模型（<code>{params.rule_version}</code>）</strong>，<strong>不硬编码任何指定名曲</strong>。一首歌不必全能，只要在任意一条维度上做到同机种突出即可脱离 N 档进入 R/SR/SSR/UR（当前池分布：UR {poolCounts.UR} · SSR {poolCounts.SSR} · SR {poolCounts.SR} · R {poolCounts.R.toLocaleString()} · N {poolCounts.N.toLocaleString()}）。
              </p>

              <div className="guide-three-col">
                <div className="guide-box guide-route-chal">
                  <h3>挑战性（Challenge）</h3>
                  <p>
                    依据各机种实际难度（IIDX CPI/Pred、maimai 拟合定数、Arcaea 通关分档、Phigros 官方定数）与高物量计算，代表各游戏魔王与硬核技术曲。
                  </p>
                </div>
                <div className="guide-box guide-route-quirk">
                  <h3>奇异特征（Quirk）</h3>
                  <p>
                    依据极限高低速 BPM、剧烈变速（Soflan）、同星级显著诈称/逆诈称及社区公认地雷/强个人差投票计算，代表“一听/一打就忘不掉”的特色名曲。
                  </p>
                </div>
                <div className="guide-box guide-route-pop">
                  <h3>人气与文化（Popularity）</h3>
                  <p>
                    依据跨 13 款官方音游传播数、真实玩家覆盖/超额人气、官方赛事（KAC/BPL/APV）、段位常客与本代终局魔王谱系计算。
                  </p>
                </div>
              </div>

              <div className="guide-box">
                <h3>如何看懂卡面上的六维实证图？</h3>
                <ul className="guide-list">
                  <li>
                    <strong>五轴雷达（难度 / 物量 / 速度 / 变速 / 传播）</strong>：展示该曲在机种内的相对分位位置；若某轴标记为灰色 <code>·无</code>，说明真实数据源中无该项记录（例如恒速曲无变速幅度），<strong>系统绝不把缺失值当成 0</strong>。
                  </li>
                  <li>
                    <strong>下方有符号「诈称 / 逆诈称」刻度条</strong>：向右（红/琥珀）表示玩家实感难于官标等级（诈称），向左（蓝）表示低于官标（逆诈称）。
                  </li>
                  <li>
                    <strong>一句稀有原因</strong>：每张卡都会直接写明它因哪条主特长进入当前稀有度；点「查看详情」可展开全谱面、社区评语、完整试听与所属组合。
                  </li>
                </ul>
              </div>
            </div>
          )}

          {tab === "workshop" && (
            <div className="guide-section">
              <div className="guide-two-col">
                <div className="guide-box">
                  <h3>唱片碎片与定向铸造</h3>
                  <ul className="guide-list">
                    <li>
                      <strong>重复卡自动分解</strong>：N {params.shards.duplicate_yield.N} · R {params.shards.duplicate_yield.R} · SR {params.shards.duplicate_yield.SR} · SSR {params.shards.duplicate_yield.SSR} · UR {params.shards.duplicate_yield.UR} 碎片。
                    </li>
                    <li>
                      <strong>随时换道具</strong>：{params.shards.shop_costs.credits_10} 碎换 10 CR · {params.shards.shop_costs.radar_1} 碎换新曲雷达 · {params.shards.shop_costs.lens_1} 碎换任意聚焦透镜。
                    </li>
                    <li>
                      <strong>Lv.{params.shards.craft_unlock_level} 解锁定向铸造</strong>：可直接用碎片铸造任意尚未拥有的 N（{params.shards.craft_card_costs.N}）/ R（{params.shards.craft_card_costs.R}）/ SR（{params.shards.craft_card_costs.SR}）/ SSR（{params.shards.craft_card_costs.SSR}）歌曲，精准收官缺失组合。
                    </li>
                    <li>
                      <strong>UR 保持稀缺</strong>：不可用碎片铸造，可通过抽卡（50 抽保底 SSR+）、UR 信号券或终极成就产出的 <strong>UR 自选券</strong> 获取。
                    </li>
                  </ul>
                </div>

                <div className="guide-box">
                  <h3>每首歌曲固定兑换码（RC-XXXX-XXXX）</h3>
                  <ul className="guide-list">
                    <li>
                      <strong>全球永久固定</strong>：全库 4,211 首曲目每首对应唯一固定兑换码，不随存档或设备变化。
                    </li>
                    <li>
                      <strong>拥有后可分享</strong>：抽到任意歌曲后，在歌曲详情页、图鉴或「工坊 &amp; 兑换码」即可看到该曲固定码，支持一键复制码或整段安利文案。
                    </li>
                    <li>
                      <strong>未拥有可直接兑换</strong>：在大厅右侧快捷框或「工坊 &amp; 兑换码」粘贴好友发来的兑换码（甚至整段聊天文案），即可免费领取该曲卡片并获得新曲 XP。
                    </li>
                    <li>
                      <strong>防刷保护</strong>：每首歌限通过兑换码领取 1 次，且不可兑换自己已经拥有的歌曲（防止自刷重复碎片）。
                    </li>
                  </ul>
                </div>
              </div>

              <div className="guide-callout">
                <strong>快捷键与音效提示：</strong>
                揭示界面支持 <code>空格</code> / <code>回车</code> 一键撕包、翻卡与切下一张；若不想等待每张动画，可在顶部开启「自动逐张」或点击「跳过（默认遇 SSR/UR 自动暂停）」。顶部 HUD 随时可控制大厅休息室回声 BGM、一键切换原声/回声与音量（点开单曲试听自动切换高清原声）。
              </div>
            </div>
          )}
        </div>

        <footer className="guide-footer">
          <span className="detail-subtle">
            随时可点击页面右上角「📖 玩法指南」重新查阅本手册。
          </span>
          <button type="button" className="primary-btn compact-cta" onClick={onClose}>
            {isFirstVisit ? "我明白了，开始抽卡！" : "返回游戏"}
          </button>
        </footer>
      </div>
    </div>
  );
}
