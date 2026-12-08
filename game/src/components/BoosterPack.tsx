import { useRef, useState, type CSSProperties } from "react";

export interface PackLaunchOrigin {
  dx: number;
  dy: number;
  scale: number;
}

export interface BoosterPackProps {
  pullId: string;
  phase: "preloading" | "pack_ready" | "tearing";
  packName: string;
  count: 1 | 10;
  preloadPercent: number;
  preloadStageText: string;
  omen: "NONE" | "SSR" | "UR";
  launchOrigin?: PackLaunchOrigin | null;
  onTear: () => void;
}

/**
 * Tactile brushed-chrome & foil collectible booster pack (card-pack UI)
 * paired with Pachislot-style high-contrast metallic lighting & Sakibare omen burst.
 */
export function BoosterPack({
  pullId,
  phase,
  packName,
  count,
  preloadPercent,
  preloadStageText,
  omen,
  launchOrigin,
  onTear,
}: BoosterPackProps) {
  const [tearDrag, setTearDrag] = useState(0);
  const dragStartX = useRef<number | null>(null);
  const ready = phase === "pack_ready";
  const tearing = phase === "tearing";
  const shownOmen = phase === "preloading" ? "hidden" : omen.toLowerCase();

  const launchStyle = {
    "--launch-dx": `${Math.round(launchOrigin?.dx ?? 0)}px`,
    "--launch-dy": `${Math.round(launchOrigin?.dy ?? 240)}px`,
    "--launch-scale": String(launchOrigin?.scale ?? 0.62),
  } as CSSProperties;

  return (
    <div className="pack-stage-center" key={pullId}>
      <div className="foil-pack-flight" style={launchStyle}>
        <div
          className={`foil-pack omen-${shownOmen} ${ready ? "foil-pack-ready" : ""} ${
            tearing ? "foil-pack-tearing" : ""
          }`}
        onClick={() => {
          if (ready) onTear();
        }}
        role={ready ? "button" : undefined}
        tabIndex={ready ? 0 : undefined}
      >
        {/* Top metallic crimp + tear-off cap */}
        <div
          className="foil-top-cap"
          onPointerDown={(e) => {
            if (!ready) return;
            e.stopPropagation();
            dragStartX.current = e.clientX;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!ready || dragStartX.current === null) return;
            const dx = Math.max(0, e.clientX - dragStartX.current);
            const frac = Math.min(1, dx / 170);
            setTearDrag(frac);
            if (frac >= 0.82) {
              dragStartX.current = null;
              setTearDrag(1);
              onTear();
            }
          }}
          onPointerUp={() => {
            dragStartX.current = null;
            if (ready && tearDrag < 0.82) setTearDrag(0);
          }}
        >
          <div className="foil-crimp-ridges" aria-hidden="true" />
          <div className="foil-tear-band">
            <span>
              {phase === "preloading"
                ? "SEALED FOIL PACK"
                : tearing
                  ? "OPENING…"
                  : "⟶ 拖动封条撕开 / 点击 / 空格 ⟶"}
            </span>
          </div>
          <div
            className="foil-tear-seam"
            style={{ width: `${tearing ? 100 : Math.round(tearDrag * 100)}%` }}
          />
        </div>

        {/* Blinding omen light slit peeking from the torn seam */}
        <div
          className={`foil-seam-flare ${tearing || tearDrag > 0.12 ? "flare-active" : ""}`}
          aria-hidden="true"
        />

        {/* Metallic embossed pack body */}
        <div className="foil-body">
          <div className="foil-sheen" aria-hidden="true" />
          <div className="foil-corner-marks" aria-hidden="true">
            <span /><span /><span /><span />
          </div>

          <div className="foil-header-meta">
            <span className="foil-serial">RHYTHMCARDS // EDITION 04</span>
            <span className="foil-count-stamp">{count === 10 ? "10 CARDS" : "1 CARD"}</span>
          </div>

          <div className="foil-emblem-ring" aria-hidden="true">
            <div className="foil-emblem-disc">
              <span>RC</span>
            </div>
          </div>

          <h3 className="foil-pack-title">{packName}</h3>
          <p className="foil-pack-sub">ARCADE SOUND ARCHIVE BOOSTER</p>

          {phase === "preloading" ? (
            <div className="foil-gate-box">
              <div className="vfd-progress-track">
                <div className="vfd-progress-fill" style={{ width: `${preloadPercent}%` }} />
              </div>
              <strong className="foil-gate-pct">准备中 {preloadPercent}%</strong>
              <span className="foil-gate-text">{preloadStageText}</span>
            </div>
          ) : (
            <div className="foil-ready-box">
              <span className="shutter-ready-lamp" />
              <strong>
                {tearing
                  ? omen === "UR"
                    ? "虹光先告知 · ULTRA 确认！"
                    : omen === "SSR"
                      ? "金光先告知 · SSR+ 确认！"
                      : "正在拆封卡包…"
                  : "全部资源已就绪 · 点击 / 拖动封条撕开"}
              </strong>
            </div>
          )}

          <div className="foil-crimp-ridges foil-crimp-bottom" aria-hidden="true" />
        </div>
      </div>
      </div>
    </div>
  );
}
