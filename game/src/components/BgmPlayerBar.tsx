import { useEffect, useState } from "react";
import { bgmPlayer, type BgmSnapshot } from "../media/bgmPlayer";
import type { GameCard, GameCatalog } from "../types";

export interface BgmPlayerBarProps {
  catalog: GameCatalog;
  bgmEnabled: boolean;
  bgmVolume: number;
  bgmLoungeFx: boolean;
  onUpdateBgmSettings: (patch: {
    bgmEnabled?: boolean;
    bgmVolume?: number;
    bgmLoungeFx?: boolean;
  }) => void;
  onOpenCard: (card: GameCard) => void;
}

export function BgmPlayerBar({
  catalog,
  bgmEnabled,
  bgmVolume,
  bgmLoungeFx,
  onUpdateBgmSettings,
  onOpenCard,
}: BgmPlayerBarProps) {
  const [snap, setSnap] = useState<BgmSnapshot>(() => bgmPlayer.getSnapshot());

  useEffect(() => {
    return bgmPlayer.subscribe(() => setSnap(bgmPlayer.getSnapshot()));
  }, []);

  const currentCard = snap.currentTrack ? catalog.cards[snap.currentTrack.cardId] || null : null;

  const handleToggle = () => {
    const nextOn = bgmPlayer.toggleManualPlay();
    onUpdateBgmSettings({ bgmEnabled: nextOn });
  };

  const handleNext = () => {
    bgmPlayer.nextTrackImmediate();
    if (!bgmEnabled) {
      onUpdateBgmSettings({ bgmEnabled: true });
    }
  };

  const handleToggleLounge = () => {
    const nextFx = !bgmLoungeFx;
    bgmPlayer.setLoungeFx(nextFx);
    onUpdateBgmSettings({ bgmLoungeFx: nextFx });
  };

  const statusText = !bgmEnabled
    ? "待机 BGM 已关闭"
    : snap.suspended
      ? "曲目试听中 · BGM 暂停"
      : snap.waitingForGesture
        ? `休息室 BGM 就绪 (${snap.poolSize} 首随机) · 点击播放`
        : snap.currentTrack
          ? `${snap.currentTrack.title} · ${snap.currentTrack.artist}`
          : `随机 BGM 加载中 (${snap.poolSize} 首)…`;

  return (
    <div className={`bgm-strip ${snap.playing ? "bgm-strip-playing" : ""}`} aria-label="随机背景音乐控制器">
      <div className={`bgm-eq ${snap.playing ? "bgm-eq-active" : ""}`} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <div className="bgm-track-meta">
        <span className="bgm-label">
          {bgmLoungeFx ? "LOUNGE BGM · 休息室回声" : "AMBIENT BGM · 原声直出"}
        </span>
        {currentCard && bgmEnabled ? (
          <button
            type="button"
            className="bgm-track-link"
            onClick={() => onOpenCard(currentCard)}
            title="点击查看当前背景曲详情"
          >
            {statusText}
          </button>
        ) : (
          <span className="bgm-track-text">{statusText}</span>
        )}
      </div>

      <div className="bgm-controls">
        <button
          type="button"
          className="bgm-btn"
          onClick={handleToggle}
          title={bgmEnabled && snap.playing ? "暂停背景音乐" : "播放随机背景音乐"}
          aria-label={bgmEnabled && snap.playing ? "暂停背景音乐" : "播放随机背景音乐"}
        >
          {bgmEnabled && snap.playing ? "⏸" : "▶"}
        </button>
        <button
          type="button"
          className="bgm-btn"
          onClick={handleNext}
          disabled={snap.poolSize === 0}
          title="切到下一首随机 BGM"
          aria-label="切到下一首随机 BGM"
        >
          ⏭
        </button>
        <button
          type="button"
          className={`bgm-fx-btn ${bgmLoungeFx ? "bgm-fx-on" : ""}`}
          onClick={handleToggleLounge}
          title="切换遥远回声 / 休息室电梯音响效果（单曲试听仍保持高清原声）"
        >
          回声
        </button>
        <input
          type="range"
          className="bgm-vol-slider"
          min={5}
          max={85}
          step={5}
          value={Math.round(bgmVolume * 100)}
          aria-label="背景音乐音量"
          title={`BGM 音量 ${Math.round(bgmVolume * 100)}%`}
          onChange={(e) => {
            const vol = Number(e.target.value) / 100;
            bgmPlayer.setVolume(vol);
            onUpdateBgmSettings({ bgmVolume: vol });
          }}
        />
      </div>
    </div>
  );
}
