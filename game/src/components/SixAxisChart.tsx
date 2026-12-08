const RADAR_AXES: { key: string; label: string; short: string }[] = [
  { key: "difficulty", label: "难度", short: "难度" },
  { key: "notes", label: "物量", short: "物量" },
  { key: "speed", label: "速度", short: "速度" },
  { key: "variation", label: "变速", short: "变速" },
  { key: "spread", label: "传播", short: "传播" },
];

export interface SixAxisChartProps {
  axes: Record<string, number | null>;
  misratingSigned: number | null;
  compact?: boolean;
}

export function SixAxisChart({ axes, misratingSigned, compact = false }: SixAxisChartProps) {
  const cx = 110;
  const cy = 104;
  const r = compact ? 62 : 68;
  const angleFor = (idx: number) => -Math.PI / 2 + (idx * 2 * Math.PI) / RADAR_AXES.length;

  const rings = [0.25, 0.5, 0.75, 1.0].map((ratio) =>
    RADAR_AXES.map((_, i) => {
      const a = angleFor(i);
      return `${(cx + r * ratio * Math.cos(a)).toFixed(1)},${(cy + r * ratio * Math.sin(a)).toFixed(1)}`;
    }).join(" ")
  );

  // Only connect non-null dimensions; missing dimensions are NEVER plotted as 0!
  const knownPts: { x: number; y: number; idx: number; val: number }[] = [];
  RADAR_AXES.forEach((ax, i) => {
    const v = axes[ax.key];
    if (typeof v === "number") {
      const a = angleFor(i);
      const rad = Math.max(0.08, Math.min(1, v)) * r;
      knownPts.push({ x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a), idx: i, val: v });
    }
  });

  // Clamp signed misrating meter to [-1, +1] visual range
  const misClamped =
    misratingSigned !== null ? Math.max(-1, Math.min(1, misratingSigned / 0.6)) : null;

  return (
    <div className={`six-axis-box ${compact ? "six-axis-compact" : ""}`}>
      <svg
        viewBox="0 0 220 208"
        className={compact ? "radar-svg radar-svg-compact" : "radar-svg"}
        role="img"
        aria-label="六维属性图（五轴雷达与诈称刻度）"
      >
        {rings.map((pts, i) => (
          <polygon key={i} points={pts} className="radar-ring" />
        ))}
        {RADAR_AXES.map((ax, i) => {
          const a = angleFor(i);
          const x2 = cx + r * Math.cos(a);
          const y2 = cy + r * Math.sin(a);
          const lx = cx + (r + (compact ? 21 : 23)) * Math.cos(a);
          const ly = cy + (r + (compact ? 17 : 18)) * Math.sin(a);
          const v = axes[ax.key];
          const missing = typeof v !== "number";
          return (
            <g key={ax.key}>
              <line
                x1={cx}
                y1={cy}
                x2={x2}
                y2={y2}
                className={missing ? "radar-spoke radar-spoke-missing" : "radar-spoke"}
              />
              <text
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="middle"
                className={missing ? "radar-label radar-label-missing" : "radar-label"}
              >
                {compact ? ax.short : ax.label}
                {missing ? (compact ? "·无" : "(无数据)") : ""}
              </text>
            </g>
          );
        })}
        {knownPts.length >= 3 && (
          <polygon
            points={knownPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
            className="radar-area"
          />
        )}
        {knownPts.map((p) => (
          <circle key={p.idx} cx={p.x} cy={p.y} r={compact ? 3.2 : 3.6} className="radar-dot" />
        ))}
      </svg>

      <div className="misrating-meter">
        <div className="misrating-meter-head">
          <span>诈称 / 逆诈称</span>
          {misratingSigned !== null ? (
            <strong
              className={
                misratingSigned > 0.05
                  ? "mis-hard"
                  : misratingSigned < -0.05
                    ? "mis-easy"
                    : ""
              }
            >
              {misratingSigned > 0 ? `+${misratingSigned}` : misratingSigned}
              {!compact &&
                (misratingSigned > 0.05
                  ? "（偏难）"
                  : misratingSigned < -0.05
                    ? "（偏易）"
                    : "（适正）")}
            </strong>
          ) : (
            <span className="missing-badge">无数据</span>
          )}
        </div>
        <div className="misrating-track" aria-hidden="true">
          <div className="misrating-center" />
          {misClamped !== null && (
            <div
              className={`misrating-fill ${misClamped >= 0 ? "mis-fill-hard" : "mis-fill-easy"}`}
              style={
                misClamped >= 0
                  ? { left: "50%", width: `${Math.round(misClamped * 50)}%` }
                  : { right: "50%", width: `${Math.round(-misClamped * 50)}%` }
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
