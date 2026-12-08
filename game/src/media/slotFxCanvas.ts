import type { Tier } from "../types";

interface Coin {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  spin: number;
  spinSpeed: number;
  tilt: number;
  tiltSpeed: number;
  palette: "gold" | "silver" | "prism";
  hue: number;
  life: number;
  maxLife: number;
  bounces: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  color: string;
  core: string;
  life: number;
  maxLife: number;
  drag: number;
}

interface ShockRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  width: number;
  life: number;
  maxLife: number;
}

interface Spotlight {
  originX: number;
  originY: number;
  angle: number;
  sweepAmp: number;
  sweepFreq: number;
  phase: number;
  width: number;
  color: string;
  alpha: number;
}

/**
 * High-DPI 60fps HTML5 Canvas FX engine crafted after Japanese Pachislot & arcade cabinets:
 * - Tumbling 3D-perspective metallic coins with specular highlights & floor bounce
 * - Crisp incandescent spark streaks (no muddy blurred blobs)
 * - Mechanical shockwave rings & sweeping cabinet searchlights
 */
export class SlotFxCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rafId: number | null = null;
  private lastTs = 0;
  private width = 0;
  private height = 0;
  private dpr = 1;

  private coins: Coin[] = [];
  private sparks: Spark[] = [];
  private rings: ShockRing[] = [];
  private spotlights: Spotlight[] = [];
  private flashAlpha = 0;
  private flashColor = "#ffffff";
  private elapsed = 0;
  public reducedMotion = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private ensureRunning(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.elapsed += dt;
      this.step(dt);
      this.render();
      if (
        this.coins.length > 0 ||
        this.sparks.length > 0 ||
        this.rings.length > 0 ||
        this.spotlights.length > 0 ||
        this.flashAlpha > 0.004
      ) {
        this.rafId = window.requestAnimationFrame(loop);
      } else {
        this.rafId = null;
        this.ctx.clearRect(0, 0, this.width, this.height);
      }
    };
    this.rafId = window.requestAnimationFrame(loop);
  }

  clear(): void {
    this.coins = [];
    this.sparks = [];
    this.rings = [];
    this.spotlights = [];
    this.flashAlpha = 0;
    this.ctx.clearRect(0, 0, this.width, this.height);
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy(): void {
    this.clear();
  }

  setReachSpotlights(tier: "SR" | "SSR" | "UR" | null): void {
    if (!tier || this.reducedMotion) {
      this.spotlights = [];
      return;
    }
    const w = this.width;
    const h = this.height;
    if (tier === "SR") {
      this.spotlights = [
        { originX: w * 0.15, originY: h, angle: -1.1, sweepAmp: 0.32, sweepFreq: 2.2, phase: 0, width: 0.16, color: "225, 29, 72", alpha: 0.14 },
        { originX: w * 0.85, originY: h, angle: -2.04, sweepAmp: 0.32, sweepFreq: 2.2, phase: Math.PI, width: 0.16, color: "225, 29, 72", alpha: 0.14 },
      ];
    } else if (tier === "SSR") {
      this.spotlights = [
        { originX: w * 0.12, originY: h, angle: -1.05, sweepAmp: 0.42, sweepFreq: 2.9, phase: 0, width: 0.19, color: "245, 158, 11", alpha: 0.2 },
        { originX: w * 0.5, originY: h, angle: -1.57, sweepAmp: 0.35, sweepFreq: 2.1, phase: 1.1, width: 0.17, color: "254, 240, 138", alpha: 0.16 },
        { originX: w * 0.88, originY: h, angle: -2.09, sweepAmp: 0.42, sweepFreq: 2.9, phase: Math.PI, width: 0.19, color: "245, 158, 11", alpha: 0.2 },
      ];
    } else {
      this.spotlights = [
        { originX: w * 0.08, originY: h, angle: -1.0, sweepAmp: 0.52, sweepFreq: 3.6, phase: 0, width: 0.2, color: "245, 158, 11", alpha: 0.24 },
        { originX: w * 0.35, originY: h, angle: -1.35, sweepAmp: 0.46, sweepFreq: 3.1, phase: 1.5, width: 0.18, color: "239, 68, 68", alpha: 0.2 },
        { originX: w * 0.65, originY: h, angle: -1.79, sweepAmp: 0.46, sweepFreq: 3.1, phase: 3.2, width: 0.18, color: "14, 165, 233", alpha: 0.2 },
        { originX: w * 0.92, originY: h, angle: -2.14, sweepAmp: 0.52, sweepFreq: 3.6, phase: 4.5, width: 0.2, color: "253, 224, 71", alpha: 0.24 },
      ];
    }
    this.ensureRunning();
  }

  triggerFlash(color: string, alpha = 0.65): void {
    if (this.reducedMotion) return;
    this.flashColor = color;
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
    this.ensureRunning();
  }

  burstSparks(cx?: number, cy?: number, count = 36, color = "#fbbf24"): void {
    if (this.reducedMotion) return;
    const ox = cx ?? this.width * 0.5;
    const oy = cy ?? this.height * 0.48;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 220 + Math.random() * 680;
      this.sparks.push({
        x: ox + (Math.random() - 0.5) * 26,
        y: oy + (Math.random() - 0.5) * 18,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90,
        len: 10 + Math.random() * 20,
        color,
        core: "#fffbeb",
        life: 0,
        maxLife: 0.35 + Math.random() * 0.45,
        drag: 0.94,
      });
    }
    this.ensureRunning();
  }

  burstShockRing(color: string, maxR?: number, width = 4): void {
    if (this.reducedMotion) return;
    this.rings.push({
      x: this.width * 0.5,
      y: this.height * 0.48,
      r: 36,
      maxR: maxR ?? Math.min(this.width, this.height) * 0.62,
      color,
      width,
      life: 0,
      maxLife: 0.52,
    });
    this.ensureRunning();
  }

  burstCoins(count: number, palette: "gold" | "silver" | "prism", fountain = true): void {
    if (this.reducedMotion) return;
    const cx = this.width * 0.5;
    const cy = fountain ? this.height * 0.52 : this.height * 0.2;
    for (let i = 0; i < count; i++) {
      const spreadAngle = fountain
        ? -Math.PI / 2 + (Math.random() - 0.5) * 1.45
        : Math.PI / 2 + (Math.random() - 0.5) * 1.2;
      const speed = fountain ? 360 + Math.random() * 640 : 80 + Math.random() * 240;
      this.coins.push({
        x: cx + (Math.random() - 0.5) * (fountain ? 180 : this.width * 0.7),
        y: cy + (Math.random() - 0.5) * 40,
        vx: Math.cos(spreadAngle) * speed,
        vy: Math.sin(spreadAngle) * speed - (fountain ? 120 : 0),
        radius: 9 + Math.random() * 7,
        spin: Math.random() * Math.PI * 2,
        spinSpeed: 8 + Math.random() * 14,
        tilt: (Math.random() - 0.5) * 1.4,
        tiltSpeed: (Math.random() - 0.5) * 6,
        palette,
        hue: (i * 29 + Math.random() * 40) % 360,
        life: 0,
        maxLife: 2.1 + Math.random() * 1.3,
        bounces: 0,
      });
    }
    this.ensureRunning();
  }

  triggerTierCelebration(tier: Tier): void {
    if (this.reducedMotion) return;
    if (tier === "N") {
      this.burstSparks(undefined, undefined, 10, "#cbd5e1");
      return;
    }
    if (tier === "R") {
      this.burstSparks(undefined, undefined, 24, "#38bdf8");
      this.burstShockRing("#38bdf8", Math.min(this.width, this.height) * 0.36, 3);
      this.burstCoins(8, "silver", true);
      return;
    }
    if (tier === "SR") {
      this.triggerFlash("#fda4af", 0.38);
      this.burstSparks(undefined, undefined, 54, "#fb7185");
      this.burstSparks(undefined, undefined, 26, "#fbbf24");
      this.burstShockRing("#f43f5e", Math.min(this.width, this.height) * 0.52, 5);
      this.burstCoins(22, "gold", true);
      return;
    }
    if (tier === "SSR") {
      this.triggerFlash("#fef08a", 0.72);
      this.burstSparks(undefined, undefined, 88, "#fbbf24");
      this.burstSparks(undefined, undefined, 40, "#fef08a");
      this.burstShockRing("#fbbf24", Math.min(this.width, this.height) * 0.68, 7);
      this.burstCoins(58, "gold", true);
      window.setTimeout(() => this.burstCoins(34, "gold", false), 260);
      return;
    }
    // UR JACKPOT ERUPTION
    this.triggerFlash("#ffffff", 0.92);
    this.burstSparks(undefined, undefined, 120, "#fbbf24");
    this.burstSparks(undefined, undefined, 80, "#fb7185");
    this.burstSparks(undefined, undefined, 60, "#38bdf8");
    this.burstShockRing("#ffffff", Math.min(this.width, this.height) * 0.85, 9);
    this.burstShockRing("#fbbf24", Math.min(this.width, this.height) * 0.65, 6);
    this.burstCoins(78, "gold", true);
    this.burstCoins(38, "prism", true);
    window.setTimeout(() => {
      this.burstCoins(48, "gold", false);
      this.burstSparks(undefined, undefined, 60, "#fef08a");
    }, 320);
  }

  private step(dt: number): void {
    const gravity = 1280;
    const floorY = this.height - 16;

    this.coins = this.coins.filter((c) => {
      c.life += dt;
      if (c.life >= c.maxLife) return false;
      c.vy += gravity * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.spin += c.spinSpeed * dt;
      c.tilt += c.tiltSpeed * dt;
      if (c.y + c.radius > floorY && c.vy > 0 && c.bounces < 2) {
        c.y = floorY - c.radius;
        c.vy = -c.vy * (0.46 + Math.random() * 0.14);
        c.vx *= 0.84;
        c.bounces += 1;
      }
      return c.y < this.height + 60;
    });

    this.sparks = this.sparks.filter((s) => {
      s.life += dt;
      if (s.life >= s.maxLife) return false;
      const damp = Math.pow(s.drag, dt * 60);
      s.vx *= damp;
      s.vy = s.vy * damp + 540 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      return true;
    });

    this.rings = this.rings.filter((r) => {
      r.life += dt;
      if (r.life >= r.maxLife) return false;
      const t = 1 - Math.pow(1 - r.life / r.maxLife, 3);
      r.r = 36 + (r.maxR - 36) * t;
      return true;
    });

    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.4);
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Sweeping cabinet searchlight beams
    if (this.spotlights.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const beamLen = Math.hypot(this.width, this.height) * 1.15;
      for (const sp of this.spotlights) {
        const a = sp.angle + Math.sin(this.elapsed * sp.sweepFreq + sp.phase) * sp.sweepAmp;
        const a1 = a - sp.width * 0.5;
        const a2 = a + sp.width * 0.5;
        const grad = ctx.createRadialGradient(
          sp.originX,
          sp.originY,
          10,
          sp.originX,
          sp.originY,
          beamLen
        );
        grad.addColorStop(0, `rgba(${sp.color}, ${sp.alpha})`);
        grad.addColorStop(0.6, `rgba(${sp.color}, ${sp.alpha * 0.35})`);
        grad.addColorStop(1, `rgba(${sp.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(sp.originX, sp.originY);
        ctx.lineTo(sp.originX + Math.cos(a1) * beamLen, sp.originY + Math.sin(a1) * beamLen);
        ctx.lineTo(sp.originX + Math.cos(a2) * beamLen, sp.originY + Math.sin(a2) * beamLen);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Impact shockwave rings
    for (const r of this.rings) {
      const alpha = Math.max(0, 1 - r.life / r.maxLife);
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = Math.max(1, r.width * alpha);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Sharp velocity-aligned welder sparks
    if (this.sparks.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (const s of this.sparks) {
        const alpha = 1 - s.life / s.maxLife;
        const spd = Math.hypot(s.vx, s.vy) || 1;
        const dx = (s.vx / spd) * s.len * (0.45 + alpha * 0.7);
        const dy = (s.vy / spd) * s.len * (0.45 + alpha * 0.7);
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = alpha * 0.9;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(s.x - dx, s.y - dy);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();

        ctx.strokeStyle = s.core;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(s.x - dx * 0.45, s.y - dy * 0.45);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. 3D-perspective tumbling metallic arcade medals / coins
    for (const c of this.coins) {
      const alpha = c.life > c.maxLife * 0.78 ? (1 - c.life / c.maxLife) / 0.22 : 1;
      const scaleX = Math.max(0.14, Math.abs(Math.cos(c.spin)));
      const rimThickness = (1 - scaleX) * 4.2;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(c.x, c.y);
      ctx.rotate(c.tilt);

      const faceLight =
        c.palette === "gold"
          ? "#fef08a"
          : c.palette === "silver"
            ? "#f1f5f9"
            : `hsl(${(c.hue + c.life * 220) % 360}, 95%, 78%)`;
      const faceMid =
        c.palette === "gold"
          ? "#f59e0b"
          : c.palette === "silver"
            ? "#94a3b8"
            : `hsl(${(c.hue + 40 + c.life * 220) % 360}, 90%, 56%)`;
      const edgeDark =
        c.palette === "gold" ? "#92400e" : c.palette === "silver" ? "#475569" : "#701a75";

      // Coin extruded metallic rim
      ctx.fillStyle = edgeDark;
      ctx.beginPath();
      ctx.ellipse(rimThickness * 0.5, 0, c.radius * scaleX, c.radius, 0, 0, Math.PI * 2);
      ctx.fill();

      // Coin face gradient
      const grad = ctx.createLinearGradient(-c.radius, -c.radius, c.radius, c.radius);
      grad.addColorStop(0, faceLight);
      grad.addColorStop(0.5, faceMid);
      grad.addColorStop(1, edgeDark);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, c.radius * scaleX, c.radius, 0, 0, Math.PI * 2);
      ctx.fill();

      // Embossed inner ring + glint
      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, c.radius * scaleX * 0.68, c.radius * 0.68, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    // 5. Crisp camera impact flash
    if (this.flashAlpha > 0.004) {
      ctx.save();
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }
  }
}
