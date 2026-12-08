/**
 * WorldRenderer — 60 FPS HTML5 Canvas renderer for Vida IA 2D
 */

const DEFAULT_ZONES = [
  { id: "plaza", name: "Plaza Central", x: 600, y: 400, w: 220, h: 170, type: "social" },
  { id: "homes", name: "Cabañas", x: 220, y: 210, w: 240, h: 180, type: "rest" },
  { id: "market", name: "Mercado y Taller", x: 960, y: 220, w: 230, h: 180, type: "work" },
  { id: "tavern", name: "Café y Taberna", x: 240, y: 600, w: 230, h: 160, type: "food" },
  { id: "forest", name: "Bosque y Lago", x: 960, y: 600, w: 250, h: 180, type: "nature" },
  { id: "library", name: "Biblioteca", x: 600, y: 140, w: 200, h: 130, type: "knowledge" },
  { id: "farm", name: "Campos de Cultivo", x: 600, y: 650, w: 230, h: 150, type: "farm" },
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export class WorldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");

    this.worldWidth = 1200;
    this.worldHeight = 800;
    this.baseScale = 1;
    this.baseOffsetX = 0;
    this.baseOffsetY = 0;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.dpr = window.devicePixelRatio || 1;

    this.snapshot = null;
    this.selectedId = null;
    this.hoveredId = null;

    // Interpolated render state per being
    this.beingVisuals = new Map();

    // Weather particles
    this.rainDrops = Array.from({ length: 130 }, () => ({
      x: Math.random() * 1200,
      y: Math.random() * 800,
      len: 10 + Math.random() * 12,
      speed: 420 + Math.random() * 240,
    }));

    this.confetti = Array.from({ length: 70 }, () => ({
      x: Math.random() * 1200,
      y: Math.random() * 800,
      size: 2.5 + Math.random() * 3.5,
      vx: (Math.random() - 0.5) * 28,
      vy: 18 + Math.random() * 32,
      phase: Math.random() * Math.PI * 2,
      color: ["#fbbf24", "#f472b6", "#38bdf8", "#34d399", "#a78bfa", "#fb7185"][
        Math.floor(Math.random() * 6)
      ],
    }));

    this.snowflakes = Array.from({ length: 110 }, () => ({
      x: Math.random() * 1200,
      y: Math.random() * 800,
      r: 1.4 + Math.random() * 2.4,
      speed: 24 + Math.random() * 34,
      phase: Math.random() * Math.PI * 2,
    }));

    this.wildlifeVisuals = new Map();

    // Deterministic decorative trees & wildflowers around the village perimeter
    this.meadowFlowers = this._generateMeadowFlowers();
    this.perimeterTrees = this._generatePerimeterTrees();

    this.time = 0;
    this.lightningAlpha = 0;
    this.nextLightning = 3.5;

    this.resize();
  }

  _generateMeadowFlowers() {
    const flowers = [];
    const colors = ["#fde047", "#f9a8d4", "#fef08a", "#ffffff", "#93c5fd"];
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const count = Math.round(95 * (this.worldWidth / 1200) * (this.worldHeight / 800));
    for (let i = 0; i < count; i++) {
      flowers.push({
        x: 35 + rand() * (this.worldWidth - 70),
        y: 35 + rand() * (this.worldHeight - 70),
        r: 1.5 + rand() * 1.8,
        color: colors[Math.floor(rand() * colors.length)],
      });
    }
    return flowers;
  }

  _generatePerimeterTrees() {
    return [
      { x: 52, y: 70, s: 1.05 }, { x: 95, y: 45, s: 0.9 }, { x: 42, y: 360, s: 1.0 },
      { x: 58, y: 440, s: 0.85 }, { x: 48, y: 730, s: 1.1 }, { x: 110, y: 760, s: 0.9 },
      { x: 420, y: 48, s: 0.95 }, { x: 785, y: 48, s: 0.95 }, { x: 1145, y: 68, s: 1.1 },
      { x: 1160, y: 390, s: 0.95 }, { x: 1152, y: 465, s: 0.85 },
      { x: 430, y: 755, s: 1.0 }, { x: 770, y: 755, s: 0.95 },
      { x: 390, y: 430, s: 0.8 }, { x: 805, y: 395, s: 0.8 },
    ];
  }

  _syncTransform() {
    this.scale = this.baseScale * this.zoom;
    this.offsetX = this.baseOffsetX + this.panX;
    this.offsetY = this.baseOffsetY + this.panY;
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const cssW = Math.max(1, Math.floor(rect.width));
    const cssH = Math.max(1, Math.floor(rect.height));

    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(cssW * this.dpr);
    this.canvas.height = Math.floor(cssH * this.dpr);

    const scaleX = cssW / this.worldWidth;
    const scaleY = cssH / this.worldHeight;
    this.baseScale = Math.min(scaleX, scaleY);
    this.baseOffsetX = (cssW - this.worldWidth * this.baseScale) / 2;
    this.baseOffsetY = (cssH - this.worldHeight * this.baseScale) / 2;
    this._syncTransform();
  }

  zoomAt(factor, canvasCssX, canvasCssY) {
    const prevZoom = this.zoom;
    const maxZoom = Math.max(8.0, 2.8 / Math.max(0.02, this.baseScale));
    const nextZoom = clamp(prevZoom * factor, 0.5, maxZoom);
    if (Math.abs(nextZoom - prevZoom) < 0.0001) return this.zoom;

    const wx = (canvasCssX - (this.baseOffsetX + this.panX)) / (this.baseScale * prevZoom);
    const wy = (canvasCssY - (this.baseOffsetY + this.panY)) / (this.baseScale * prevZoom);

    this.zoom = nextZoom;
    this.panX = canvasCssX - this.baseOffsetX - wx * this.baseScale * nextZoom;
    this.panY = canvasCssY - this.baseOffsetY - wy * this.baseScale * nextZoom;
    this._clampPan();
    this._syncTransform();
    return this.zoom;
  }

  zoomIn() {
    const cssW = this.canvas.width / this.dpr;
    const cssH = this.canvas.height / this.dpr;
    return this.zoomAt(1.38, cssW / 2, cssH / 2);
  }

  zoomOut() {
    const cssW = this.canvas.width / this.dpr;
    const cssH = this.canvas.height / this.dpr;
    return this.zoomAt(1 / 1.38, cssW / 2, cssH / 2);
  }

  focusOn(worldX, worldY, desiredScale = 1.15) {
    const cssW = this.canvas.width / this.dpr;
    const cssH = this.canvas.height / this.dpr;
    const maxZoom = Math.max(8.0, 2.8 / Math.max(0.02, this.baseScale));
    const targetZoom = clamp(
      Math.max(this.zoom, desiredScale / Math.max(0.02, this.baseScale)),
      1.0,
      maxZoom
    );
    this.zoom = targetZoom;
    this.panX = cssW / 2 - this.baseOffsetX - worldX * this.baseScale * this.zoom;
    this.panY = cssH / 2 - this.baseOffsetY - worldY * this.baseScale * this.zoom;
    this._clampPan();
    this._syncTransform();
    return this.zoom;
  }

  _charScale() {
    // Mantiene a los muñequitos legibles y visibles incluso en celulares o mapas muy expandidos
    return clamp(0.85 / Math.max(0.18, this.scale), 1.0, 2.35);
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this._syncTransform();
    return this.zoom;
  }

  panBy(dx, dy) {
    this.panX += dx;
    this.panY += dy;
    this._clampPan();
    this._syncTransform();
  }

  _clampPan() {
    const cssW = this.canvas.width / this.dpr;
    const cssH = this.canvas.height / this.dpr;
    const worldScreenW = this.worldWidth * this.baseScale * this.zoom;
    const worldScreenH = this.worldHeight * this.baseScale * this.zoom;
    const margin = 120;
    const minOffsetX = margin - worldScreenW;
    const maxOffsetX = cssW - margin;
    const minOffsetY = margin - worldScreenH;
    const maxOffsetY = cssH - margin;
    const effX = clamp(this.baseOffsetX + this.panX, minOffsetX, maxOffsetX);
    const effY = clamp(this.baseOffsetY + this.panY, minOffsetY, maxOffsetY);
    this.panX = effX - this.baseOffsetX;
    this.panY = effY - this.baseOffsetY;
  }

  setSnapshot(snapshot) {
    this.snapshot = snapshot;
    if (snapshot?.world_width && snapshot?.world_height) {
      if (snapshot.world_width !== this.worldWidth || snapshot.world_height !== this.worldHeight) {
        this.worldWidth = snapshot.world_width;
        this.worldHeight = snapshot.world_height;
        this.meadowFlowers = this._generateMeadowFlowers();
        this.resize();
      }
    }

    const activeIds = new Set();
    for (const b of snapshot?.beings || []) {
      activeIds.add(b.id);
      const existing = this.beingVisuals.get(b.id);
      if (!existing) {
        this.beingVisuals.set(b.id, {
          x: b.x ?? 600,
          y: b.y ?? 400,
          walkPhase: Math.random() * Math.PI * 2,
          moving: false,
          blinkTimer: 1.5 + Math.random() * 4,
          blinking: false,
        });
      }
    }
    for (const id of this.beingVisuals.keys()) {
      if (!activeIds.has(id)) {
        this.beingVisuals.delete(id);
      }
    }
  }

  setSelected(id) {
    this.selectedId = id;
  }

  setHovered(id) {
    this.hoveredId = id;
  }

  screenToWorld(canvasCssX, canvasCssY) {
    return {
      x: (canvasCssX - this.offsetX) / this.scale,
      y: (canvasCssY - this.offsetY) / this.scale,
    };
  }

  getBeingAt(canvasCssX, canvasCssY) {
    if (!this.snapshot?.beings?.length) return null;
    const { x: wx, y: wy } = this.screenToWorld(canvasCssX, canvasCssY);

    // Check frontmost (highest y) first
    const sorted = [...this.snapshot.beings].sort((a, b) => {
      const va = this.beingVisuals.get(a.id) || a;
      const vb = this.beingVisuals.get(b.id) || b;
      return vb.y - va.y;
    });

    const hitR = Math.max(26, 30 / Math.max(0.2, this.scale));
    const hitR2 = hitR * hitR;
    for (const being of sorted) {
      const vis = this.beingVisuals.get(being.id) || being;
      const dx = wx - vis.x;
      const dy = wy - (vis.y - 12);
      if (dx * dx + dy * dy <= hitR2) {
        return being;
      }
    }
    return null;
  }

  getStructureAt(canvasCssX, canvasCssY) {
    if (!this.snapshot) return null;
    const { x: wx, y: wy } = this.screenToWorld(canvasCssX, canvasCssY);

    // 1. Primero comprobar edificios construidos / en obra
    const buildings = this.snapshot?.civilization?.buildings || [];
    const hitR = Math.max(36, 34 / Math.max(0.25, this.scale));
    const hitR2 = hitR * hitR;
    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      const dx = wx - b.x;
      const dy = wy - b.y;
      if (dx * dx + dy * dy <= hitR2) {
        return { category: "building", data: b };
      }
    }

    // 2. Luego comprobar zonas del mapa (cabañas, mercado, biblioteca, campos, zonas fundadas...)
    const zones = this._getZones();
    for (let i = zones.length - 1; i >= 0; i--) {
      const z = zones[i];
      if (Math.abs(wx - z.x) <= z.w / 2 && Math.abs(wy - z.y) <= z.h / 2) {
        return { category: "zone", data: z };
      }
    }
    return null;
  }

  _getZones() {
    const raw = this.snapshot?.zones;
    if (!raw) return DEFAULT_ZONES;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    if (typeof raw === "object") {
      return Object.entries(raw).map(([id, z]) => ({ id, ...z }));
    }
    return DEFAULT_ZONES;
  }

  _normalizeWeather(weather) {
    const w = String(weather || "soleado").toLowerCase();
    if (w.includes("torment") || w.includes("storm")) return "storm";
    if (w.includes("lluv") || w.includes("rain")) return "rain";
    if (w.includes("fest")) return "festival";
    if (w.includes("abund")) return "abundance";
    return "sunny";
  }

  _normalizeSeason(season) {
    const s = String(season || "Primavera").toLowerCase();
    if (s.includes("inviern") || s.includes("winter")) return "winter";
    if (s.includes("oto") || s.includes("autumn") || s.includes("fall")) return "autumn";
    if (s.includes("veran") || s.includes("summer")) return "summer";
    return "spring";
  }

  render(dt) {
    const safeDt = Math.min(dt, 0.05);
    this.time += safeDt;

    const ctx = this.ctx;
    const cssW = this.canvas.width / this.dpr;
    const cssH = this.canvas.height / this.dpr;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Letterbox backdrop
    ctx.fillStyle = "#0b1322";
    ctx.fillRect(0, 0, cssW, cssH);

    // World transform
    ctx.save();
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Clip to world bounds
    roundRectPath(ctx, 0, 0, this.worldWidth, this.worldHeight, 14);
    ctx.clip();

    const hour = this.snapshot?.hour ?? 10;
    const nightFactor = this._computeNightFactor(hour);
    const weatherKey = this._normalizeWeather(this.snapshot?.weather);
    const seasonKey = this._normalizeSeason(this.snapshot?.civilization?.season);
    const zones = this._getZones();

    // 1. Terrain & Grass (seasonal)
    this._drawTerrain(ctx, seasonKey);

    // 1b. Rivers, natural lagoons & wooden bridges (seasonal ice in winter)
    this._drawWaterways(ctx, seasonKey);

    // 2. Cobblestone paths connecting plaza to all zones
    this._drawPaths(ctx, zones);

    // 3. Zones & stylized buildings/landmarks
    for (const z of zones) {
      this._drawZone(ctx, z, nightFactor, seasonKey);
    }

    // 3b. Civilization constructed buildings & scaffolding
    this._drawCivilizationBuildings(ctx, nightFactor);

    // 4. Perimeter trees (seasonal canopy)
    const treeDark = seasonKey === "autumn" ? "#9a3412" : seasonKey === "winter" ? "#475569" : "#2d6a4f";
    const treeLight = seasonKey === "autumn" ? "#d97706" : seasonKey === "winter" ? "#e2e8f0" : "#40916c";
    for (const t of this.perimeterTrees) {
      this._drawTree(ctx, t.x, t.y, t.s, treeDark, treeLight);
    }

    // 4b. Ground & water wildlife (fish, deer, wolf)
    this._drawWildlife(ctx, safeDt, "ground");

    // 5. Update & draw beings (sorted by Y for depth)
    this._updateBeings(safeDt);
    const beings = [...(this.snapshot?.beings || [])].sort((a, b) => {
      const va = this.beingVisuals.get(a.id) || a;
      const vb = this.beingVisuals.get(b.id) || b;
      return va.y - vb.y;
    });

    for (const being of beings) {
      this._drawBeing(ctx, being);
    }

    // 5b. Flying wildlife (birds above trees and beings)
    this._drawWildlife(ctx, safeDt, "air");

    // 6. Zone labels (subtle floating pills)
    for (const z of zones) {
      this._drawZoneLabel(ctx, z);
    }

    // 7. Day/Night Ambient Lighting & Glowing Lanterns
    this._drawAmbientLighting(ctx, hour, nightFactor, zones);

    // 8. Weather & Seasonal Effects (snowflakes in winter)
    this._drawWeather(ctx, safeDt, weatherKey, seasonKey);

    // 9. Speech bubbles & thought pills on top of lighting so they stay crisp & readable
    for (const being of beings) {
      this._drawBeingOverlay(ctx, being);
    }

    ctx.restore();
    ctx.restore();
  }

  _computeNightFactor(hour) {
    // 0 at midday, 1 at deep night
    if (hour >= 8 && hour <= 17) return 0;
    if (hour > 17 && hour < 21) return (hour - 17) / 4;
    if (hour >= 21 || hour <= 4.5) return 1;
    if (hour > 4.5 && hour < 8) return 1 - (hour - 4.5) / 3.5;
    return 0;
  }

  _drawTerrain(ctx, seasonKey = "spring") {
    // Seasonal meadow gradient
    const grad = ctx.createLinearGradient(0, 0, this.worldWidth, this.worldHeight);
    if (seasonKey === "winter") {
      grad.addColorStop(0, "#cbd5e1");
      grad.addColorStop(0.5, "#e2e8f0");
      grad.addColorStop(1, "#b6cde0");
    } else if (seasonKey === "autumn") {
      grad.addColorStop(0, "#9c8545");
      grad.addColorStop(0.5, "#b3954c");
      grad.addColorStop(1, "#826b37");
    } else if (seasonKey === "spring") {
      grad.addColorStop(0, "#59a853");
      grad.addColorStop(0.5, "#72c260");
      grad.addColorStop(1, "#4e9650");
    } else {
      grad.addColorStop(0, "#5c9e56");
      grad.addColorStop(0.5, "#6ab05e");
      grad.addColorStop(1, "#4e8d52");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);

    // Soft rolling meadow patches
    const patchAlpha = seasonKey === "winter" ? 0.16 : 0.26;
    const patches = [
      { x: 240, y: 220, rx: 190, ry: 135, c: seasonKey === "winter" ? `rgba(255,255,255,${patchAlpha})` : `rgba(134, 197, 108, ${patchAlpha})` },
      { x: 960, y: 230, rx: 185, ry: 135, c: seasonKey === "autumn" ? "rgba(217, 119, 6, 0.2)" : `rgba(181, 212, 122, ${patchAlpha})` },
      { x: 960, y: 600, rx: 220, ry: 165, c: seasonKey === "winter" ? "rgba(148, 163, 184, 0.22)" : "rgba(45, 118, 78, 0.3)" },
      { x: 250, y: 600, rx: 185, ry: 130, c: seasonKey === "autumn" ? "rgba(245, 158, 11, 0.22)" : `rgba(155, 198, 108, ${patchAlpha})` },
      { x: 600, y: 400, rx: 185, ry: 145, c: seasonKey === "winter" ? "rgba(241, 245, 249, 0.32)" : `rgba(173, 212, 130, ${patchAlpha})` },
    ];
    for (const p of patches) {
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wildflowers (extra vibrant in spring, fallen leaves in autumn, hidden in winter)
    if (seasonKey !== "winter") {
      for (const f of this.meadowFlowers) {
        ctx.fillStyle = seasonKey === "autumn" ? "#d97706" : f.color;
        ctx.globalAlpha = seasonKey === "spring" ? 0.88 : 0.62;
        ctx.beginPath();
        ctx.arc(f.x, f.y, seasonKey === "spring" ? f.r * 1.25 : f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  _drawPaths(ctx, zones) {
    const CORE_IDS = new Set(["plaza", "homes", "market", "tavern", "forest", "library", "farm"]);
    const plaza = zones.find((z) => z.id === "plaza") || { x: 600, y: 400 };

    // Build path segments: core zones -> plaza; custom zones -> nearest earlier zone
    const segments = [];
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (z.id === "plaza") continue;
      if (!z.is_custom && CORE_IDS.has(z.id)) {
        segments.push([plaza, z]);
      } else {
        let nearest = plaza;
        let bestDist = Infinity;
        for (let j = 0; j < i; j++) {
          const prev = zones[j];
          const d = Math.hypot(z.x - prev.x, z.y - prev.y);
          if (d < bestDist) {
            bestDist = d;
            nearest = prev;
          }
        }
        segments.push([nearest, z]);
      }
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Path border (warm earthy edge)
    ctx.strokeStyle = "#b89f74";
    ctx.lineWidth = 34;
    for (const [a, b] of segments) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Inner cobblestone fill
    ctx.strokeStyle = "#e0cfb0";
    ctx.lineWidth = 26;
    for (const [a, b] of segments) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Dashed subtle stones
    ctx.strokeStyle = "rgba(166, 140, 102, 0.4)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 10]);
    for (const [a, b] of segments) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawZone(ctx, z, nightFactor, seasonKey = "spring") {
    const left = z.x - z.w / 2;
    const top = z.y - z.h / 2;

    ctx.save();
    switch (z.id) {
      case "plaza":
        this._drawPlaza(ctx, z, nightFactor);
        break;
      case "homes":
        this._drawHomes(ctx, z, left, top, nightFactor);
        break;
      case "market":
        this._drawMarket(ctx, z, left, top, nightFactor);
        break;
      case "tavern":
        this._drawTavern(ctx, z, left, top, nightFactor);
        break;
      case "forest":
        this._drawForest(ctx, z, left, top, seasonKey);
        break;
      case "library":
        this._drawLibrary(ctx, z, left, top, nightFactor);
        break;
      case "farm":
        this._drawFarm(ctx, z, left, top);
        break;
      default:
        this._drawCustomZone(ctx, z, left, top, nightFactor);
    }
    ctx.restore();
  }

  _drawCustomZone(ctx, z, left, top, nightFactor) {
    const accent = z.color || "#38bdf8";
    const type = String(z.type || "social").toLowerCase();

    // Stylized frontier clearing with custom color accent
    ctx.fillStyle = "rgba(226, 214, 185, 0.65)";
    roundRectPath(ctx, left, top, z.w, z.h, 22);
    ctx.fill();

    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, left + 4, top + 4, z.w - 8, z.h - 8, 18);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (type === "knowledge") {
      // Observatory dome + telescope slit
      ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
      ctx.beginPath();
      ctx.arc(z.x + 4, z.y - 4, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.arc(z.x, z.y - 8, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(z.x, z.y - 10, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(z.x - 3, z.y - 30, 6, 22);
      ctx.fillStyle = nightFactor > 0.2 ? "#fde047" : "#bae6fd";
      ctx.beginPath();
      ctx.arc(z.x, z.y - 10, 6, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === "work") {
      // Stone forge / mine workshop
      this._drawCottage(ctx, z.x - 42, z.y - 34, 84, 54, "#475569", nightFactor);
      // Glowing forge hearth
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(z.x + 46, z.y + 4, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(z.x + 46, z.y + 4, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === "farm") {
      // Surcos extensos de cultivos dorados/verdes + cerca de madera en cualquier zona agrícola del mapa
      ctx.strokeStyle = "#8d5b34";
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, left + 10, top + 12, z.w - 20, z.h - 24, 8);
      ctx.stroke();

      const rows = 4;
      const rowH = (z.h - 42) / rows;
      for (let r = 0; r < rows; r++) {
        const ry = top + 22 + r * rowH;
        ctx.fillStyle = "#7c5032";
        roundRectPath(ctx, left + 20, ry, z.w - 40, Math.max(12, rowH - 6), 4);
        ctx.fill();
        for (let cx = left + 28; cx < left + z.w - 28; cx += 16) {
          const sway = Math.sin(this.time * 2.2 + cx * 0.1 + r) * 1.4;
          ctx.fillStyle = (r + Math.floor(cx)) % 2 === 0 ? "#4ade80" : "#eab308";
          ctx.beginPath();
          ctx.arc(cx + sway, ry + Math.max(6, (rowH - 6) / 2), 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (type === "nature") {
      // Frontier pond + wooden pier + pines
      ctx.fillStyle = "#0ea5e9";
      ctx.beginPath();
      ctx.ellipse(z.x + 12, z.y, 48, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#92400e";
      ctx.fillRect(z.x - 50, z.y - 6, 36, 12);
      this._drawTree(ctx, left + 28, top + 30, 0.9, "#1b4332", "#2d6a4f");
      this._drawTree(ctx, left + z.w - 28, top + 30, 0.9, "#1b4332", "#2d6a4f");
    } else if (type === "rest") {
      // New frontier cottages
      this._drawCottage(ctx, left + 24, top + 20, 62, 46, accent, nightFactor);
      this._drawCottage(ctx, left + z.w - 86, top + 28, 62, 46, "#b45309", nightFactor);
    } else {
      // Social amphitheater / frontier plaza
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(z.x, z.y - 4, 34, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(z.x, z.y - 10, 14, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawPlaza(ctx, z, nightFactor) {
    // Stone plaza circle
    ctx.fillStyle = "#c9b896";
    ctx.beginPath();
    ctx.ellipse(z.x, z.y, z.w * 0.52, z.h * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e6dcc5";
    ctx.beginPath();
    ctx.ellipse(z.x, z.y, z.w * 0.47, z.h * 0.47, 0, 0, Math.PI * 2);
    ctx.fill();

    // Decorative inner ring
    ctx.strokeStyle = "rgba(148, 128, 96, 0.38)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(z.x, z.y, z.w * 0.34, z.h * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Wooden benches
    const benches = [
      { x: z.x - 66, y: z.y - 34, w: 26, h: 8 },
      { x: z.x + 40, y: z.y - 34, w: 26, h: 8 },
      { x: z.x - 66, y: z.y + 30, w: 26, h: 8 },
      { x: z.x + 40, y: z.y + 30, w: 26, h: 8 },
    ];
    for (const b of benches) {
      ctx.fillStyle = "#8d5b3c";
      roundRectPath(ctx, b.x, b.y, b.w, b.h, 3);
      ctx.fill();
    }

    // Central Fountain
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.arc(z.x, z.y, 29, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(z.x, z.y, 23, 0, Math.PI * 2);
    ctx.fill();

    // Animated water ripples
    const r1 = 8 + ((this.time * 12) % 14);
    const r2 = 8 + (((this.time * 12) + 7) % 14);
    ctx.strokeStyle = "rgba(224, 242, 254, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(z.x, z.y, r1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(z.x, z.y, r2, 0, Math.PI * 2);
    ctx.stroke();

    // Fountain center spire
    ctx.fillStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.arc(z.x, z.y, 6, 0, Math.PI * 2);
    ctx.fill();

    // 4 Corner lanterns
    const lanterns = [
      [z.x - 86, z.y - 54],
      [z.x + 86, z.y - 54],
      [z.x - 86, z.y + 54],
      [z.x + 86, z.y + 54],
    ];
    for (const [lx, ly] of lanterns) {
      ctx.fillStyle = "#334155";
      ctx.fillRect(lx - 2, ly - 8, 4, 12);
      ctx.fillStyle = nightFactor > 0.25 ? "#fde047" : "#fef08a";
      ctx.beginPath();
      ctx.arc(lx, ly - 10, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawCottage(ctx, x, y, w, h, roofColor, nightFactor) {
    // Shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
    roundRectPath(ctx, x + 5, y + 6, w, h, 6);
    ctx.fill();

    // Walls
    ctx.fillStyle = "#f4ebd9";
    roundRectPath(ctx, x, y + h * 0.35, w, h * 0.65, 5);
    ctx.fill();

    // Roof
    ctx.fillStyle = roofColor;
    roundRectPath(ctx, x - 4, y, w + 8, h * 0.58, 7);
    ctx.fill();

    // Roof ridge highlight
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + h * 0.28);
    ctx.lineTo(x + w - 4, y + h * 0.28);
    ctx.stroke();

    // Chimney
    ctx.fillStyle = "#7f5539";
    ctx.fillRect(x + w - 16, y + 4, 9, 13);

    // Door
    ctx.fillStyle = "#7c4d2b";
    roundRectPath(ctx, x + w / 2 - 6, y + h - 16, 12, 16, 3);
    ctx.fill();

    // Windows (warm glow at night)
    ctx.fillStyle = nightFactor > 0.2 ? "#fde047" : "#bae6fd";
    ctx.fillRect(x + 9, y + h - 16, 10, 9);
    ctx.fillRect(x + w - 19, y + h - 16, 10, 9);
  }

  _drawHomes(ctx, z, left, top, nightFactor) {
    // Cozy dirt courtyard
    ctx.fillStyle = "rgba(222, 205, 172, 0.55)";
    roundRectPath(ctx, left, top, z.w, z.h, 24);
    ctx.fill();

    this._drawCottage(ctx, left + 18, top + 16, 66, 52, "#c85a3a", nightFactor);
    this._drawCottage(ctx, left + 132, top + 18, 72, 54, "#b45309", nightFactor);
    this._drawCottage(ctx, left + 46, top + 104, 68, 52, "#9a3412", nightFactor);

    // Little garden hedge
    this._drawBush(ctx, left + 150, top + 128, 12);
    this._drawBush(ctx, left + 172, top + 132, 10);
  }

  _drawMarket(ctx, z, left, top, nightFactor) {
    ctx.fillStyle = "rgba(224, 211, 184, 0.72)";
    roundRectPath(ctx, left, top, z.w, z.h, 20);
    ctx.fill();

    // Workshop building
    this._drawCottage(ctx, left + 124, top + 18, 86, 58, "#475569", nightFactor);

    // Striped market stalls
    this._drawMarketStall(ctx, left + 22, top + 24, 64, 34, "#dc2626", "#fef2f2");
    this._drawMarketStall(ctx, left + 24, top + 114, 66, 34, "#0d9488", "#f0fdfa");
    this._drawMarketStall(ctx, left + 128, top + 116, 68, 34, "#d97706", "#fffbeb");

    // Wooden crates
    ctx.fillStyle = "#a16207";
    ctx.fillRect(left + 98, top + 86, 14, 14);
    ctx.fillStyle = "#ca8a04";
    ctx.fillRect(left + 114, top + 90, 11, 11);
  }

  _drawMarketStall(ctx, x, y, w, h, c1, c2) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
    roundRectPath(ctx, x + 3, y + 4, w, h, 5);
    ctx.fill();

    const stripes = 6;
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? c1 : c2;
      ctx.fillRect(x + i * sw, y, sw + 0.5, h);
    }
    ctx.strokeStyle = "rgba(15, 23, 42, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
  }

  _drawTavern(ctx, z, left, top, nightFactor) {
    ctx.fillStyle = "rgba(219, 198, 164, 0.65)";
    roundRectPath(ctx, left, top, z.w, z.h, 22);
    ctx.fill();

    // Main Tavern Hall
    this._drawCottage(ctx, left + 24, top + 18, 108, 66, "#92400e", nightFactor);

    // Chimney smoke puff
    const puffY = (this.time * 16) % 24;
    ctx.fillStyle = `rgba(241, 245, 249, ${0.45 * (1 - puffY / 24)})`;
    ctx.beginPath();
    ctx.arc(left + 120 + Math.sin(this.time * 2) * 3, top + 14 - puffY, 5 + puffY * 0.25, 0, Math.PI * 2);
    ctx.fill();

    // Outdoor café tables
    const tables = [
      [left + 168, top + 46],
      [left + 178, top + 106],
      [left + 72, top + 118],
    ];
    for (const [tx, ty] of tables) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
      ctx.beginPath();
      ctx.arc(tx + 2, ty + 3, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#b45309";
      ctx.beginPath();
      ctx.arc(tx, ty, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fef3c7";
      ctx.beginPath();
      ctx.arc(tx, ty, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawForest(ctx, z, left, top, seasonKey = "spring") {
    // Deep forest floor
    ctx.fillStyle = seasonKey === "winter" ? "rgba(148, 163, 184, 0.35)" : "rgba(38, 107, 68, 0.45)";
    roundRectPath(ctx, left, top, z.w, z.h, 36);
    ctx.fill();

    // Sparkling lake/pond
    const lx = z.x + 18;
    const ly = z.y + 12;
    ctx.fillStyle = seasonKey === "winter" ? "#7dd3fc" : "#0ea5e9";
    ctx.beginPath();
    ctx.ellipse(lx, ly, 72, 46, -0.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = seasonKey === "winter" ? "#bae6fd" : "#38bdf8";
    ctx.beginPath();
    ctx.ellipse(lx - 6, ly - 4, 58, 34, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Animated water shimmer ripples
    const ripple = (this.time * 9) % 24;
    ctx.strokeStyle = `rgba(224, 242, 254, ${0.55 * (1 - ripple / 24)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(lx - 10, ly - 2, 10 + ripple, 6 + ripple * 0.6, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Lily pads
    if (seasonKey !== "winter") {
      ctx.fillStyle = "#22c55e";
      ctx.beginPath();
      ctx.arc(lx + 34, ly + 10, 6, 0.3, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx - 32, ly + 16, 5, 0.6, Math.PI * 2);
      ctx.fill();
    }

    // Gran Bosque denso (26 árboles frondosos escalados por ecosystem.trees / max_trees)
    const treeSlots = [
      [left + 16, top + 20, 1.1], [left + 54, top + 16, 0.95], [left + 96, top + 14, 1.05],
      [left + 142, top + 16, 0.9], [left + 188, top + 18, 1.05], [left + 230, top + 24, 1.15],
      [left + 12, top + 62, 1.0], [left + 44, top + 58, 0.85], [left + 216, top + 58, 0.95],
      [left + 244, top + 66, 1.1], [left + 14, top + 104, 1.05], [left + 52, top + 106, 0.9],
      [left + 228, top + 106, 1.0], [left + 252, top + 114, 0.95], [left + 22, top + 148, 1.15],
      [left + 64, top + 152, 0.95], [left + 108, top + 164, 0.9], [left + 154, top + 166, 1.0],
      [left + 196, top + 158, 1.05], [left + 236, top + 152, 1.1], [left - 18, top + 40, 1.0],
      [left - 20, top + 124, 1.05], [left + 268, top + 40, 1.05], [left + 270, top + 136, 1.0],
      [left + 78, top + 184, 0.95], [left + 178, top + 184, 1.0],
    ];
    const eco = this.snapshot?.civilization?.ecosystem;
    const ratio = eco && eco.max_trees > 0 ? clamp(eco.trees / eco.max_trees, 0.35, 1) : 0.8;
    const visibleCount = Math.round(treeSlots.length * ratio);
    const dark = seasonKey === "autumn" ? "#9a3412" : seasonKey === "winter" ? "#334155" : "#1b4332";
    const light = seasonKey === "autumn" ? "#ea580c" : seasonKey === "winter" ? "#cbd5e1" : "#2d6a4f";

    for (let i = 0; i < visibleCount; i++) {
      const [tx, ty, s] = treeSlots[i];
      this._drawTree(ctx, tx, ty, s, dark, light);
    }
  }

  _drawWildlife(ctx, dt, layer) {
    const wildlife = this.snapshot?.civilization?.ecosystem?.wildlife || [];
    if (!wildlife.length) return;

    const lerpRate = clamp(dt * 7.5, 0.05, 0.45);

    for (const w of wildlife) {
      const isAir = w.kind === "bird";
      if (layer === "air" && !isAir) continue;
      if (layer === "ground" && isAir) continue;

      let vis = this.wildlifeVisuals.get(w.id);
      if (!vis) {
        vis = { x: w.x ?? 960, y: w.y ?? 600 };
        this.wildlifeVisuals.set(w.id, vis);
      } else if (Math.hypot((w.x ?? vis.x) - vis.x, (w.y ?? vis.y) - vis.y) > 200) {
        vis.x = w.x ?? vis.x;
        vis.y = w.y ?? vis.y;
      } else {
        vis.x = lerp(vis.x, w.x ?? vis.x, lerpRate);
        vis.y = lerp(vis.y, w.y ?? vis.y, lerpRate);
      }

      const dir = (w.vx ?? 1) >= 0 ? 1 : -1;
      ctx.save();
      ctx.translate(vis.x, vis.y);

      if (w.kind === "bird") {
        // Soft shadow below
        ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
        ctx.beginPath();
        ctx.ellipse(2, 18, 6, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // Flapping V-shaped bird
        const flap = Math.sin(this.time * 13 + vis.x * 0.1) * 4;
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-7, flap);
        ctx.quadraticCurveTo(-3, -3, 0, 0);
        ctx.quadraticCurveTo(3, -3, 7, flap);
        ctx.stroke();
      } else if (w.kind === "fish") {
        // Shimmering little fish in lake
        const wiggle = Math.sin(this.time * 10 + vis.x) * 1.5;
        ctx.scale(dir, 1);
        ctx.fillStyle = "#fb923c";
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.5, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(-9, -3 + wiggle);
        ctx.lineTo(-9, 3 + wiggle);
        ctx.closePath();
        ctx.fill();
      } else if (w.kind === "deer") {
        // Cute brown 2D deer
        const step = Math.abs(Math.sin(this.time * 7 + vis.x * 0.1)) * 1.5;
        ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
        ctx.beginPath();
        ctx.ellipse(0, 4, 9, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.scale(dir, 1);
        // Legs
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-5, -2); ctx.lineTo(-5, 4 - step);
        ctx.moveTo(5, -2); ctx.lineTo(5, 4 - (1.5 - step));
        ctx.stroke();

        // Body
        ctx.fillStyle = "#b45309";
        roundRectPath(ctx, -8, -8 - step * 0.4, 15, 8, 4);
        ctx.fill();
        // White tail spot
        ctx.fillStyle = "#fef3c7";
        ctx.beginPath();
        ctx.arc(-8, -6 - step * 0.4, 2, 0, Math.PI * 2);
        ctx.fill();
        // Head & little antlers
        ctx.fillStyle = "#b45309";
        ctx.beginPath();
        ctx.arc(8, -11 - step * 0.4, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#fde68a";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(8, -14 - step * 0.4);
        ctx.lineTo(10, -18 - step * 0.4);
        ctx.moveTo(7, -14 - step * 0.4);
        ctx.lineTo(5, -18 - step * 0.4);
        ctx.stroke();
      } else if (w.kind === "wolf") {
        // Sleek gray wolf
        const step = Math.abs(Math.sin(this.time * 9 + vis.x * 0.1)) * 1.6;
        ctx.fillStyle = "rgba(15, 23, 42, 0.26)";
        ctx.beginPath();
        ctx.ellipse(0, 4, 9, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.scale(dir, 1);
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-5, -2); ctx.lineTo(-5, 4 - step);
        ctx.moveTo(5, -2); ctx.lineTo(5, 4 - (1.6 - step));
        ctx.stroke();

        // Body & tail
        ctx.fillStyle = "#64748b";
        roundRectPath(ctx, -8, -8 - step * 0.3, 15, 7.5, 3.5);
        ctx.fill();
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-8, -6);
        ctx.lineTo(-13, -3);
        ctx.stroke();
        // Head & pointed ears
        ctx.fillStyle = "#475569";
        ctx.beginPath();
        ctx.arc(8, -9 - step * 0.3, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath();
        ctx.arc(9.5, -9.5 - step * 0.3, 1, 0, Math.PI * 2);
        ctx.fill();
      } else if (w.kind === "horse") {
        // Galloping wild/domestic horse
        const gallop = Math.abs(Math.sin(this.time * 10 + vis.x * 0.08)) * 2.2;
        ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
        ctx.beginPath();
        ctx.ellipse(0, 5, 12, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.scale(dir, 1);
        ctx.strokeStyle = "#451a03";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-7, -2); ctx.lineTo(-8, 5 - gallop);
        ctx.moveTo(6, -2); ctx.lineTo(8, 5 - (2.2 - gallop));
        ctx.stroke();

        // Body & tail
        ctx.fillStyle = "#92400e";
        roundRectPath(ctx, -10, -10 - gallop * 0.4, 19, 9, 4.5);
        ctx.fill();
        ctx.strokeStyle = "#292524";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-10, -7); ctx.lineTo(-15, -2 + gallop * 0.3);
        ctx.stroke();

        // Neck, head & mane
        ctx.fillStyle = "#78350f";
        roundRectPath(ctx, 5, -17 - gallop * 0.4, 6, 9, 3);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(10, -16 - gallop * 0.4, 5.5, 3.2, 0.25, 0, Math.PI * 2);
        ctx.fill();
      } else if (w.kind === "sheep") {
        // Fluffy grazing sheep
        const hop = Math.abs(Math.sin(this.time * 5 + vis.x * 0.1)) * 1.0;
        ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
        ctx.beginPath();
        ctx.ellipse(0, 4, 8, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.scale(dir, 1);
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-4, -1); ctx.lineTo(-4, 4 - hop);
        ctx.moveTo(4, -1); ctx.lineTo(4, 4 - hop);
        ctx.stroke();
        // Wool clouds
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(-4, -6 - hop, 5, 0, Math.PI * 2);
        ctx.arc(2, -7 - hop, 5.5, 0, Math.PI * 2);
        ctx.arc(-1, -4 - hop, 4.8, 0, Math.PI * 2);
        ctx.fill();
        // Little dark face
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.arc(7.5, -6 - hop, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (w.kind === "duck") {
        // Cute duck swimming on the river
        const floatY = Math.sin(this.time * 5 + vis.x * 0.15) * 1.2;
        ctx.scale(dir, 1);
        // Water ripple
        ctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, 2, 7.5, 2.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        // Body & head
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.ellipse(0, -1 + floatY, 5.5, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(4.5, -4.5 + floatY, 2.8, 0, Math.PI * 2);
        ctx.fill();
        // Orange beak
        ctx.fillStyle = "#f97316";
        ctx.beginPath();
        ctx.moveTo(7, -4.5 + floatY);
        ctx.lineTo(10.5, -3.8 + floatY);
        ctx.lineTo(7, -3 + floatY);
        ctx.closePath();
        ctx.fill();
      } else if (w.kind === "fox") {
        // Zorro salvaje del bosque
        const step = Math.abs(Math.sin(this.time * 9 + vis.x * 0.1)) * 1.4;
        ctx.scale(dir, 1);
        ctx.fillStyle = "#ea580c";
        roundRectPath(ctx, -7, -7 - step * 0.3, 13, 6.5, 3);
        ctx.fill();
        // Cola esponjosa con punta blanca
        ctx.fillStyle = "#c2410c";
        ctx.beginPath();
        ctx.ellipse(-10, -5 - step * 0.3, 5, 2.6, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(-14, -6 - step * 0.3, 1.8, 0, Math.PI * 2);
        ctx.fill();
        // Cabeza
        ctx.fillStyle = "#ea580c";
        ctx.beginPath();
        ctx.arc(7, -8.5 - step * 0.3, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (w.kind === "bear") {
        // Oso pardo grande del bosque
        const step = Math.abs(Math.sin(this.time * 5 + vis.x * 0.08)) * 1.2;
        ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
        ctx.beginPath();
        ctx.ellipse(0, 5, 13, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.scale(dir, 1);
        ctx.fillStyle = "#5c3a21";
        roundRectPath(ctx, -12, -13 - step * 0.3, 22, 13, 6);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(10, -11 - step * 0.3, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(8, -16 - step * 0.3, 2.2, 0, Math.PI * 2);
        ctx.arc(12, -16 - step * 0.3, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (w.kind === "rabbit") {
        // Conejito saltando por el bosque
        const hop = Math.abs(Math.sin(this.time * 11 + vis.x * 0.12)) * 3.5;
        ctx.scale(dir, 1);
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.ellipse(0, -3 - hop, 4.2, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(3.5, -5.5 - hop, 2.4, 0, Math.PI * 2);
        ctx.fill();
        // Orejitas
        ctx.strokeStyle = "#f1f5f9";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(3, -7.5 - hop); ctx.lineTo(2, -11.5 - hop);
        ctx.moveTo(4.2, -7.5 - hop); ctx.lineTo(4.5, -11.5 - hop);
        ctx.stroke();
      }

      // Collar celeste/dorado para distinguir animales domesticados por la comunidad
      if (w.domesticated) {
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, -16, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  _drawLibrary(ctx, z, left, top, nightFactor) {
    ctx.fillStyle = "rgba(218, 214, 200, 0.72)";
    roundRectPath(ctx, left, top, z.w, z.h, 18);
    ctx.fill();

    // Classical library building
    const bx = z.x - 58;
    const by = top + 14;
    const bw = 116;
    const bh = 68;

    ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
    roundRectPath(ctx, bx + 5, by + 6, bw, bh, 6);
    ctx.fill();

    // Stone body
    ctx.fillStyle = "#e2e8f0";
    roundRectPath(ctx, bx, by + 22, bw, bh - 22, 5);
    ctx.fill();

    // Indigo slate roof
    ctx.fillStyle = "#312e81";
    roundRectPath(ctx, bx - 5, by, bw + 10, 36, 7);
    ctx.fill();

    // Roof dome accent
    ctx.fillStyle = "#4338ca";
    ctx.beginPath();
    ctx.arc(z.x, by + 18, 14, 0, Math.PI * 2);
    ctx.fill();

    // Entrance columns
    ctx.fillStyle = "#f8fafc";
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(bx + 18 + i * 24, by + 40, 6, 26);
    }

    // Glowing arched windows
    ctx.fillStyle = nightFactor > 0.2 ? "#fde047" : "#93c5fd";
    ctx.fillRect(bx + 28, by + 46, 12, 12);
    ctx.fillRect(bx + 76, by + 46, 12, 12);

    // Hedges
    this._drawBush(ctx, left + 22, top + 82, 11);
    this._drawBush(ctx, left + z.w - 22, top + 82, 11);
  }

  _drawFarm(ctx, z, left, top) {
    // Rich sunlit field clearing
    ctx.fillStyle = "rgba(180, 148, 92, 0.45)";
    roundRectPath(ctx, left, top, z.w, z.h, 16);
    ctx.fill();

    // Wooden fence perimeter
    ctx.strokeStyle = "#8d5b3c";
    ctx.lineWidth = 3;
    roundRectPath(ctx, left + 6, top + 6, z.w - 12, z.h - 12, 10);
    ctx.stroke();

    // Fence posts
    ctx.fillStyle = "#6b4423";
    const postPositions = [
      [left + 6, top + 6], [left + z.w - 6, top + 6],
      [left + 6, top + z.h - 6], [left + z.w - 6, top + z.h - 6],
      [z.x, top + 6], [z.x, top + z.h - 6],
      [left + 6, z.y], [left + z.w - 6, z.y],
    ];
    for (const [px, py] of postPositions) {
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4 Plowed soil rows
    const rowCount = 4;
    const rowLeft = left + 22;
    const rowW = z.w - 58;
    const rowStartY = top + 22;
    const rowGap = 27;

    for (let r = 0; r < rowCount; r++) {
      const ry = rowStartY + r * rowGap;
      ctx.fillStyle = "#7c5032";
      roundRectPath(ctx, rowLeft, ry, rowW, 18, 6);
      ctx.fill();

      ctx.strokeStyle = "rgba(62, 36, 19, 0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(rowLeft + 6, ry + 9);
      ctx.lineTo(rowLeft + rowW - 6, ry + 9);
      ctx.stroke();
    }

    // Swaying crops scaled by civilization.crops_planted
    const cropsPlanted = Math.max(0, Math.round(this.snapshot?.civilization?.crops_planted ?? 6));
    const maxSlots = 24;
    const visibleCrops = Math.min(maxSlots, Math.max(2, cropsPlanted * 2));
    const colsPerRow = 6;

    for (let i = 0; i < visibleCrops; i++) {
      const r = Math.floor(i / colsPerRow);
      const c = i % colsPerRow;
      const cx = rowLeft + 14 + c * ((rowW - 28) / (colsPerRow - 1));
      const cy = rowStartY + r * rowGap + 9;
      const sway = Math.sin(this.time * 2.4 + i * 0.7) * 2;
      const isGolden = i % 3 === 0 || cropsPlanted >= 8;

      // Stalks / leaves
      ctx.strokeStyle = isGolden ? "#eab308" : "#22c55e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy + 3);
      ctx.lineTo(cx + sway, cy - 7);
      ctx.moveTo(cx - 3, cy + 2);
      ctx.lineTo(cx - 5 + sway * 0.7, cy - 5);
      ctx.moveTo(cx + 3, cy + 2);
      ctx.lineTo(cx + 5 + sway * 0.7, cy - 5);
      ctx.stroke();

      // Crop head
      ctx.fillStyle = isGolden ? "#fde047" : "#4ade80";
      ctx.beginPath();
      ctx.arc(cx + sway, cy - 8, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Water barrel & tool crate on right edge
    ctx.fillStyle = "#5c3a21";
    ctx.beginPath();
    ctx.arc(left + z.w - 22, top + 34, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(left + z.w - 22, top + 34, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawCivilizationBuildings(ctx, nightFactor) {
    const buildings = this.snapshot?.civilization?.buildings || [];
    if (!buildings.length) return;

    for (const b of buildings) {
      const bx = b.x;
      const by = b.y;
      if (bx == null || by == null) continue;

      ctx.save();
      ctx.translate(bx, by);

      if (!b.completed) {
        // Construction site foundation & wooden scaffolding
        ctx.fillStyle = "rgba(180, 148, 92, 0.6)";
        roundRectPath(ctx, -26, -18, 52, 36, 6);
        ctx.fill();

        ctx.strokeStyle = "#a16207";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-22, -16, 44, 30);

        // Crossbeams
        ctx.strokeStyle = "#d97706";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-22, -16);
        ctx.lineTo(22, 14);
        ctx.moveTo(22, -16);
        ctx.lineTo(-22, 14);
        ctx.stroke();

        // Mini progress bar
        const pct = clamp(Number(b.progress ?? 0), 0, 100) / 100;
        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        roundRectPath(ctx, -22, -28, 44, 7, 3.5);
        ctx.fill();
        ctx.fillStyle = "#fbbf24";
        roundRectPath(ctx, -21, -27, 42 * pct, 5, 2.5);
        ctx.fill();
      } else {
        // Completed stylized structure by kind
        const kind = String(b.kind || "houses").toLowerCase();
        ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
        roundRectPath(ctx, -23, -15, 50, 36, 7);
        ctx.fill();

        if (kind === "infirmary") {
          ctx.fillStyle = "#f8fafc";
          roundRectPath(ctx, -24, -18, 48, 36, 6);
          ctx.fill();
          ctx.fillStyle = "#cbd5e1";
          roundRectPath(ctx, -26, -20, 52, 18, 6);
          ctx.fill();
          // Red cross emblem
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(-3, -17, 6, 12);
          ctx.fillRect(-6, -14, 12, 6);
        } else if (kind === "granary") {
          ctx.fillStyle = "#b91c1c";
          roundRectPath(ctx, -24, -18, 48, 34, 6);
          ctx.fill();
          ctx.fillStyle = "#f59e0b";
          ctx.beginPath();
          ctx.arc(16, -6, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#fef3c7";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(-18, -4, 22, 16);
        } else if (kind === "school") {
          ctx.fillStyle = "#e2e8f0";
          roundRectPath(ctx, -25, -16, 50, 34, 5);
          ctx.fill();
          ctx.fillStyle = "#4338ca";
          roundRectPath(ctx, -27, -20, 54, 18, 6);
          ctx.fill();
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(0, -11, 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === "monument") {
          // Marble pedestal + obelisk + golden aura
          ctx.fillStyle = "rgba(253, 224, 71, 0.22)";
          ctx.beginPath();
          ctx.arc(0, -4, 24 + Math.sin(this.time * 2) * 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#cbd5e1";
          roundRectPath(ctx, -16, 2, 32, 12, 3);
          ctx.fill();
          ctx.fillStyle = "#f8fafc";
          ctx.beginPath();
          ctx.moveTo(0, -26);
          ctx.lineTo(9, 4);
          ctx.lineTo(-9, 4);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = "#fbbf24";
          ctx.beginPath();
          ctx.arc(0, -26, 3.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === "farm_plot" || kind === "garden") {
          ctx.fillStyle = kind === "garden" ? "#0ea5e9" : "#7c5032";
          roundRectPath(ctx, -24, -14, 48, 28, 6);
          ctx.fill();
          ctx.fillStyle = kind === "garden" ? "#86efac" : "#4ade80";
          for (let i = -16; i <= 16; i += 8) {
            ctx.beginPath();
            ctx.arc(i, -4, 3.5, 0, Math.PI * 2);
            ctx.arc(i, 5, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (kind === "windmill") {
          // Stone tower + animated rotating blades
          ctx.fillStyle = "#e2e8f0";
          ctx.beginPath();
          ctx.moveTo(-12, 16);
          ctx.lineTo(-7, -16);
          ctx.lineTo(7, -16);
          ctx.lineTo(12, 16);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = "#b45309";
          ctx.beginPath();
          ctx.arc(0, -16, 8, Math.PI, 0);
          ctx.fill();
          ctx.save();
          ctx.translate(0, -13);
          ctx.rotate(this.time * 1.6);
          ctx.strokeStyle = "#fde68a";
          ctx.lineWidth = 2.6;
          for (let i = 0; i < 4; i++) {
            ctx.rotate(Math.PI / 2);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, -18);
            ctx.stroke();
          }
          ctx.restore();
        } else if (kind === "aqueduct") {
          ctx.fillStyle = "#cbd5e1";
          roundRectPath(ctx, -26, -12, 52, 24, 4);
          ctx.fill();
          ctx.fillStyle = "#38bdf8";
          ctx.fillRect(-24, -10, 48, 6);
          ctx.fillStyle = "#475569";
          for (let i = -16; i <= 16; i += 16) {
            ctx.beginPath();
            ctx.arc(i, 10, 6, Math.PI, 0);
            ctx.fill();
          }
        } else if (kind === "observatory" || kind === "academy") {
          ctx.fillStyle = "#e2e8f0";
          ctx.beginPath();
          ctx.arc(0, -2, 20, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = kind === "observatory" ? "#4338ca" : "#0284c7";
          ctx.beginPath();
          ctx.arc(0, -4, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(0, -4, 4, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === "theater") {
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(0, 2, 19, Math.PI * 0.1, Math.PI * 0.9);
          ctx.stroke();
          ctx.fillStyle = "#be123c";
          roundRectPath(ctx, -14, -14, 28, 12, 4);
          ctx.fill();
        } else if (kind === "workshop") {
          this._drawCottage(ctx, -22, -18, 44, 34, "#475569", nightFactor);
          ctx.fillStyle = "#f97316";
          ctx.beginPath();
          ctx.arc(18, 4, 5, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === "clinic") {
          ctx.fillStyle = "#f8fafc";
          roundRectPath(ctx, -24, -18, 48, 36, 6);
          ctx.fill();
          ctx.fillStyle = "#0ea5e9";
          roundRectPath(ctx, -26, -20, 52, 16, 6);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(-2.5, -17, 5, 10);
          ctx.fillRect(-5, -14.5, 10, 5);
        } else if (kind === "clocktower") {
          ctx.fillStyle = "#cbd5e1";
          roundRectPath(ctx, -11, -24, 22, 40, 3);
          ctx.fill();
          ctx.fillStyle = "#1e293b";
          ctx.beginPath();
          ctx.arc(0, -12, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(0, -12, 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === "town_hall") {
          // Ayuntamiento azul y dorado con escudo
          ctx.fillStyle = "#e2e8f0";
          roundRectPath(ctx, -28, -16, 56, 34, 5);
          ctx.fill();
          ctx.fillStyle = "#1d4ed8";
          roundRectPath(ctx, -31, -22, 62, 16, 6);
          ctx.fill();
          ctx.fillStyle = "#fbbf24";
          ctx.beginPath();
          ctx.arc(0, -14, 5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // houses / generic cozy building
          this._drawCottage(ctx, -22, -18, 44, 34, "#0f766e", nightFactor);
        }
      }

      // Subtle building label
      const label = b.name || b.kind;
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      const lw = ctx.measureText(label).width + 10;
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      roundRectPath(ctx, -lw / 2, 18, lw, 14, 7);
      ctx.fill();
      ctx.fillStyle = b.completed ? "#e2e8f0" : "#fde68a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 0, 25.2);

      ctx.restore();
    }
  }

  _drawTree(ctx, x, y, scale, darkColor, lightColor) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
    ctx.beginPath();
    ctx.ellipse(4, 14, 18, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    ctx.fillStyle = "#6b4423";
    ctx.fillRect(-4, 2, 8, 14);

    // Layered canopy
    ctx.fillStyle = darkColor;
    ctx.beginPath();
    ctx.arc(0, -4, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = lightColor;
    ctx.beginPath();
    ctx.arc(-4, -9, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawBush(ctx, x, y, r) {
    ctx.fillStyle = "#2d6a4f";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#40916c";
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawZoneLabel(ctx, z) {
    const label = z.name || z.id;
    const sub = z.founded_by ? `Fundado por ${z.founded_by}` : "";
    ctx.save();
    ctx.font = "600 11.5px Inter, system-ui, sans-serif";
    const mainW = ctx.measureText(label).width;
    ctx.font = "500 9.5px Inter, system-ui, sans-serif";
    const subW = sub ? ctx.measureText(sub).width : 0;

    const pw = Math.max(mainW, subW) + 18;
    const ph = sub ? 31 : 20;
    const px = z.x - pw / 2;
    const py = z.y + z.h / 2 - (sub ? 16 : 12);

    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    roundRectPath(ctx, px, py, pw, ph, 10);
    ctx.fill();
    ctx.strokeStyle = z.is_custom && z.color ? z.color : "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "#f1f5f9";
    ctx.font = "600 11.5px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, z.x, py + (sub ? 10.5 : ph / 2 + 0.5));

    if (sub) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 9.5px Inter, system-ui, sans-serif";
      ctx.fillText(sub, z.x, py + 22.5);
    }
    ctx.restore();
  }

  _updateBeings(dt) {
    const beings = this.snapshot?.beings || [];
    const lerpRate = clamp(dt * 8.5, 0.05, 0.5);

    for (const b of beings) {
      let vis = this.beingVisuals.get(b.id);
      if (!vis) {
        vis = {
          x: b.x ?? 600,
          y: b.y ?? 400,
          walkPhase: 0,
          moving: false,
          blinkTimer: 2,
          blinking: false,
        };
        this.beingVisuals.set(b.id, vis);
      }

      const tx = b.x ?? vis.x;
      const ty = b.y ?? vis.y;
      const dist = Math.hypot(tx - vis.x, ty - vis.y);

      if (b.alive === false) {
        vis.x = tx;
        vis.y = ty;
        vis.moving = false;
      } else if (dist > 220) {
        // Teleport/snap on reset
        vis.x = tx;
        vis.y = ty;
        vis.moving = false;
      } else {
        vis.x = lerp(vis.x, tx, lerpRate);
        vis.y = lerp(vis.y, ty, lerpRate);
        const targetDist = Math.hypot((b.target_x ?? tx) - tx, (b.target_y ?? ty) - ty);
        vis.moving = dist > 0.6 || targetDist > 4;
      }

      if (vis.moving) {
        vis.walkPhase += dt * 11;
      }

      vis.blinkTimer -= dt;
      if (vis.blinkTimer <= 0) {
        if (vis.blinking) {
          vis.blinking = false;
          vis.blinkTimer = 2.2 + Math.random() * 3.8;
        } else {
          vis.blinking = true;
          vis.blinkTimer = 0.12;
        }
      }
    }
  }

  _drawBeing(ctx, being) {
    const vis = this.beingVisuals.get(being.id);
    if (!vis) return;

    const x = vis.x;
    const y = vis.y;
    const isSelected = being.id === this.selectedId;
    const isHovered = being.id === this.hoveredId;

    const cScale = this._charScale();

    // Respectful memorial tombstone if deceased
    if (being.alive === false) {
      ctx.save();
      ctx.translate(x, y);
      if (cScale !== 1) ctx.scale(cScale, cScale);

      if (isSelected) {
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 2, 17, 9, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Shadow
      ctx.fillStyle = "rgba(15, 23, 42, 0.3)";
      ctx.beginPath();
      ctx.ellipse(0, 3, 11, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stone base
      ctx.fillStyle = "#64748b";
      roundRectPath(ctx, -10, -2, 20, 5, 2);
      ctx.fill();

      // Arched tombstone
      ctx.fillStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(-8, -1);
      ctx.lineTo(-8, -14);
      ctx.arc(0, -14, 8, Math.PI, 0);
      ctx.lineTo(8, -1);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Small engraved cross
      ctx.fillStyle = "#475569";
      ctx.fillRect(-1, -18, 2, 9);
      ctx.fillRect(-3.5, -15.5, 7, 2);

      // Tiny remembrance flower
      ctx.fillStyle = "#f472b6";
      ctx.beginPath();
      ctx.arc(7, 1, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Name label
      const name = `🪦 ${being.name || "Ser"}`;
      ctx.font = "600 10.5px Inter, system-ui, sans-serif";
      const nw = ctx.measureText(name).width + 10;
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      roundRectPath(ctx, -nw / 2, 7, nw, 15, 7);
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, 0, 14.8);

      ctx.restore();
      return;
    }

    const bob = vis.moving ? Math.abs(Math.sin(vis.walkPhase)) * 3.2 : Math.sin(this.time * 2.4 + x) * 0.6;

    ctx.save();
    ctx.translate(x, y);
    if (cScale !== 1) ctx.scale(cScale, cScale);

    // Movilidad / Transporte 2D cuando el habitante viaja largas distancias
    const tr = being.transport || "foot";
    if (tr !== "foot" && vis.moving) {
      this._drawBeingTransport(ctx, tr, bob);
    }

    // Sickness fever aura
    if (being.is_sick) {
      const sp = 1 + Math.sin(this.time * 4.5) * 0.12;
      ctx.fillStyle = "rgba(163, 230, 53, 0.24)";
      ctx.beginPath();
      ctx.ellipse(0, 1, 17 * sp, 9.5 * sp, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(234, 179, 8, 0.65)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Selection / Hover Ring
    if (isSelected) {
      const pulse = 1 + Math.sin(this.time * 5) * 0.08;
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 2, 18 * pulse, 10 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
      ctx.fill();
    } else if (isHovered) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, 2, 16, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Drop Shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
    ctx.beginPath();
    ctx.ellipse(0, 3, 11, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Little Feet
    const footSwing = vis.moving ? Math.sin(vis.walkPhase) * 3 : 0;
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(-4 + footSwing, 1, 2.8, 0, Math.PI * 2);
    ctx.arc(4 - footSwing, 1, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Body (being.color)
    ctx.fillStyle = being.color || "#38bdf8";
    roundRectPath(ctx, -9, -15 - bob, 18, 16, 7);
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.32)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Head
    ctx.fillStyle = "#fde6cd";
    ctx.beginPath();
    ctx.arc(0, -21 - bob, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Hair (being.hair_color)
    ctx.fillStyle = being.hair_color || "#3b2f2f";
    ctx.beginPath();
    ctx.arc(0, -23.5 - bob, 9.6, Math.PI * 1.05, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();

    // Cute bangs
    ctx.beginPath();
    ctx.ellipse(-4, -27 - bob, 4.5, 3, -0.3, 0, Math.PI * 2);
    ctx.ellipse(3, -27.5 - bob, 4.5, 2.8, 0.3, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = "#0f172a";
    if (vis.blinking) {
      ctx.fillRect(-5, -20.5 - bob, 3, 1);
      ctx.fillRect(2, -20.5 - bob, 3, 1);
    } else {
      ctx.beginPath();
      ctx.arc(-3.5, -20.5 - bob, 1.5, 0, Math.PI * 2);
      ctx.arc(3.5, -20.5 - bob, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rosy cheeks
    ctx.fillStyle = "rgba(244, 114, 182, 0.35)";
    ctx.beginPath();
    ctx.arc(-6, -18.5 - bob, 1.6, 0, Math.PI * 2);
    ctx.arc(6, -18.5 - bob, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Sickness badge above head (red cross pill)
    if (being.is_sick) {
      const sy = -36 - bob;
      ctx.fillStyle = "rgba(220, 38, 38, 0.92)";
      ctx.beginPath();
      ctx.arc(10, sy + 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(9, sy - 1.5, 2, 7);
      ctx.fillRect(6.5, sy + 1, 7, 2);
    }

    // AI Thinking indicator (pulsing dots above head) or live activity badge
    if (being.ai_thinking) {
      const ty = -37 - bob;
      ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
      roundRectPath(ctx, -12, ty - 6, 24, 11, 5.5);
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        const a = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 5 - i * 0.7));
        ctx.fillStyle = `rgba(196, 181, 253, ${a})`;
        ctx.beginPath();
        ctx.arc(-5 + i * 5, ty - 0.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (!being.is_sick) {
      const ACT_BADGE = {
        build: "🔨",
        craft: "⚒️",
        study: "📚",
        teach: "🎓",
        farm: "🌾",
        celebrate: "🎵",
        govern: "⚖️",
      };
      const badge = ACT_BADGE[being.current_action];
      if (badge) {
        const floatY = -36 - bob + Math.sin(this.time * 3.5 + x) * 1.4;
        ctx.font = "10.5px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(badge, 12, floatY);
      }
    }

    // Name tag beneath feet
    ctx.font = isSelected ? "700 11.5px Inter, system-ui, sans-serif" : "600 11px Inter, system-ui, sans-serif";
    const name = being.name || "Ser";
    const nw = ctx.measureText(name).width + 10;
    ctx.fillStyle = isSelected ? "rgba(14, 165, 233, 0.9)" : "rgba(15, 23, 42, 0.68)";
    roundRectPath(ctx, -nw / 2, 7, nw, 15, 7);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name, 0, 14.8);

    ctx.restore();
  }

  _drawBeingOverlay(ctx, being) {
    if (being.alive === false) return;
    const vis = this.beingVisuals.get(being.id);
    if (!vis) return;

    const hasSpeech = Boolean(being.speech && (being.speech_ttl === undefined || being.speech_ttl > 0));
    const isSelectedOrHovered = being.id === this.selectedId || being.id === this.hoveredId;

    if (hasSpeech) {
      this._drawBubble(ctx, vis.x, vis.y - 44, being.speech, "speech");
    } else if (isSelectedOrHovered && being.thought) {
      this._drawBubble(ctx, vis.x, vis.y - 42, `💭 ${being.thought}`, "thought");
    }
  }

  _drawBubble(ctx, x, y, rawText, mode) {
    const text = rawText.length > 56 ? rawText.slice(0, 53) + "…" : rawText;
    ctx.save();
    ctx.font = mode === "speech"
      ? "500 11.5px Inter, system-ui, sans-serif"
      : "italic 11px Inter, system-ui, sans-serif";

    const maxW = 210;
    const words = text.split(" ");
    const lines = [];
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxW - 18 && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    const displayLines = lines.slice(0, 2);

    const lineH = 14;
    const textW = Math.max(...displayLines.map((l) => ctx.measureText(l).width));
    const bw = Math.min(maxW, textW + 18);
    const bh = displayLines.length * lineH + 10;

    // Keep bubble inside world bounds
    const bx = clamp(x - bw / 2, 8, this.worldWidth - bw - 8);
    const by = clamp(y - bh, 8, this.worldHeight - bh - 8);

    if (mode === "speech") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
      ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
    } else {
      ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
    }

    ctx.lineWidth = 1.2;
    roundRectPath(ctx, bx, by, bw, bh, 9);
    ctx.fill();
    ctx.stroke();

    // Pointer triangle
    const tipX = clamp(x, bx + 10, bx + bw - 10);
    ctx.beginPath();
    ctx.moveTo(tipX - 5, by + bh);
    ctx.lineTo(tipX, by + bh + 6);
    ctx.lineTo(tipX + 5, by + bh);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = mode === "speech" ? "#0f172a" : "#e2e8f0";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    displayLines.forEach((line, idx) => {
      ctx.fillText(line, bx + bw / 2, by + 11 + idx * lineH);
    });

    ctx.restore();
  }

  _drawAmbientLighting(ctx, hour, nightFactor, zones) {
    ctx.save();

    // Dawn warm tint (5:00 - 7:30)
    if (hour >= 5 && hour < 7.8) {
      const dawnAlpha = Math.sin(((hour - 5) / 2.8) * Math.PI) * 0.22;
      ctx.fillStyle = `rgba(251, 146, 60, ${dawnAlpha})`;
      ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);
    }

    // Dusk amber tint (17:00 - 20:00)
    if (hour >= 17 && hour < 20.2) {
      const duskAlpha = Math.sin(((hour - 17) / 3.2) * Math.PI) * 0.26;
      ctx.fillStyle = `rgba(245, 130, 50, ${duskAlpha})`;
      ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);
    }

    // Night deep blue overlay
    if (nightFactor > 0.02) {
      ctx.fillStyle = `rgba(11, 20, 48, ${nightFactor * 0.52})`;
      ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);

      // Warm glowing pools around plaza lanterns & cozy buildings
      const lights = [
        { x: 514, y: 346, r: 75 },
        { x: 686, y: 346, r: 75 },
        { x: 514, y: 454, r: 75 },
        { x: 686, y: 454, r: 75 },
      ];
      for (const z of zones) {
        if (z.id === "homes" || z.id === "tavern" || z.id === "library" || z.id === "market") {
          lights.push({ x: z.x, y: z.y, r: 105 });
        }
      }

      ctx.globalCompositeOperation = "lighter";
      for (const l of lights) {
        const g = ctx.createRadialGradient(l.x, l.y, 4, l.x, l.y, l.r);
        g.addColorStop(0, `rgba(253, 224, 71, ${0.28 * nightFactor})`);
        g.addColorStop(0.5, `rgba(251, 191, 36, ${0.1 * nightFactor})`);
        g.addColorStop(1, "rgba(251, 191, 36, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  _drawWeather(ctx, dt, weatherKey, seasonKey = "spring") {
    ctx.save();

    // Gentle falling snowflakes in winter
    if (seasonKey === "winter") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
      for (const s of this.snowflakes) {
        s.y += s.speed * dt;
        s.x += Math.sin(this.time * 1.4 + s.phase) * 14 * dt;
        if (s.y > this.worldHeight + 8) {
          s.y = -8;
          s.x = Math.random() * this.worldWidth;
        }
        if (s.x < -8) s.x = this.worldWidth + 8;
        if (s.x > this.worldWidth + 8) s.x = -8;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (weatherKey === "rain" || weatherKey === "storm") {
      // Cool overcast tint
      ctx.fillStyle = weatherKey === "storm" ? "rgba(15, 23, 42, 0.24)" : "rgba(30, 58, 138, 0.12)";
      ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);

      // Animated rain streaks
      ctx.strokeStyle = weatherKey === "storm" ? "rgba(186, 230, 253, 0.65)" : "rgba(186, 230, 253, 0.45)";
      ctx.lineWidth = weatherKey === "storm" ? 1.5 : 1.1;
      ctx.beginPath();
      for (const drop of this.rainDrops) {
        drop.x -= drop.speed * 0.22 * dt;
        drop.y += drop.speed * dt;
        if (drop.y > this.worldHeight) {
          drop.y = -drop.len;
          drop.x = Math.random() * (this.worldWidth + 120);
        }
        if (drop.x < -20) drop.x = this.worldWidth + 20;

        ctx.moveTo(drop.x, drop.y);
        ctx.lineTo(drop.x - drop.len * 0.24, drop.y + drop.len);
      }
      ctx.stroke();

      // Occasional lightning flash during storm
      if (weatherKey === "storm") {
        this.nextLightning -= dt;
        if (this.nextLightning <= 0) {
          this.lightningAlpha = 0.55;
          this.nextLightning = 4 + Math.random() * 7;
        }
        if (this.lightningAlpha > 0) {
          ctx.fillStyle = `rgba(224, 242, 254, ${this.lightningAlpha})`;
          ctx.fillRect(0, 0, this.worldWidth, this.worldHeight);
          this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 2.6);
        }
      }
    } else if (weatherKey === "festival") {
      // Floating colorful confetti/sparkles
      for (const c of this.confetti) {
        c.y += c.vy * dt;
        c.x += (c.vx + Math.sin(this.time * 3 + c.phase) * 18) * dt;
        if (c.y > this.worldHeight + 10) {
          c.y = -10;
          c.x = Math.random() * this.worldWidth;
        }
        ctx.fillStyle = c.color;
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(this.time * 2 + c.phase);
        ctx.fillRect(-c.size / 2, -c.size / 2, c.size, c.size * 1.4);
        ctx.restore();
      }
    } else if (weatherKey === "abundance") {
      // Subtle golden sparkles
      for (let i = 0; i < 30; i++) {
        const c = this.confetti[i];
        c.y -= c.vy * 0.35 * dt;
        if (c.y < -10) {
          c.y = this.worldHeight + 10;
          c.x = Math.random() * this.worldWidth;
        }
        ctx.fillStyle = "rgba(253, 224, 71, 0.72)";
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  _drawWaterways(ctx, seasonKey) {
    const isWinter = seasonKey === "winter";
    const bankColor = isWinter ? "#cbd5e1" : "#cbb38a";
    const waterColor = isWinter ? "#93c5fd" : "#2b8cbe";
    const deepWater = isWinter ? "#60a5fa" : "#1d6fa5";
    const shimmerColor = isWinter ? "rgba(255, 255, 255, 0.55)" : "rgba(186, 230, 253, 0.48)";

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const strokeRiver = (buildPathFn, width) => {
      buildPathFn();
      ctx.strokeStyle = bankColor;
      ctx.lineWidth = width + 12;
      ctx.stroke();

      buildPathFn();
      ctx.strokeStyle = waterColor;
      ctx.lineWidth = width;
      ctx.stroke();

      buildPathFn();
      ctx.strokeStyle = shimmerColor;
      ctx.lineWidth = 3.5;
      ctx.setLineDash([18, 28]);
      ctx.lineDashOffset = -(this.time * 24);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    // Río 1: Principal horizontal (oeste -> este)
    strokeRiver(() => {
      ctx.beginPath();
      for (let rx = -20; rx <= this.worldWidth + 40; rx += 45) {
        const ry = 485 + Math.sin(rx * 0.0045) * 42;
        if (rx === -20) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
    }, 30);

    // Río 2: Afluente vertical Norte -> Sur (cruza el oeste/centro del mapa)
    strokeRiver(() => {
      ctx.beginPath();
      for (let ry = -20; ry <= this.worldHeight + 40; ry += 45) {
        const rx = 415 + Math.sin(ry * 0.006) * 38;
        if (ry === -20) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
    }, 24);

    // Río 3: Afluente oriental (serpentea en diagonal hacia la Gran Laguna)
    strokeRiver(() => {
      ctx.beginPath();
      const startX = Math.max(790, this.worldWidth * 0.62);
      for (let ry = -20; ry <= this.worldHeight - 80; ry += 45) {
        const t = Math.max(0, ry / Math.max(1, this.worldHeight));
        const rx = startX + t * (this.worldWidth - 190 - startX) + Math.sin(ry * 0.007) * 32;
        if (ry === -20) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
    }, 22);

    // Gran Laguna en la esquina sureste (escala con el mapa + pequeña isla verde)
    const glx = this.worldWidth - 185;
    const gly = this.worldHeight - 140;
    const glRx = 155;
    const glRy = 108;

    ctx.fillStyle = bankColor;
    ctx.beginPath();
    ctx.ellipse(glx, gly, glRx + 12, glRy + 10, -0.12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = waterColor;
    ctx.beginPath();
    ctx.ellipse(glx, gly, glRx, glRy, -0.12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = deepWater;
    ctx.beginPath();
    ctx.ellipse(glx + 12, gly + 8, glRx * 0.62, glRy * 0.56, -0.12, 0, Math.PI * 2);
    ctx.fill();

    // Pequeña isla natural dentro de la Gran Laguna
    ctx.fillStyle = isWinter ? "#e2e8f0" : "#5da856";
    ctx.beginPath();
    ctx.ellipse(glx - 32, gly - 14, 28, 18, 0.2, 0, Math.PI * 2);
    ctx.fill();
    this._drawTree(ctx, glx - 34, gly - 18, 0.72, isWinter ? "#475569" : "#1b4332", isWinter ? "#cbd5e1" : "#2d6a4f");

    // Reflejo animado en la Gran Laguna
    const glPulse = Math.sin(this.time * 2.0) * 5;
    ctx.strokeStyle = shimmerColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(glx + 18, gly + 14, 42 + glPulse, 22 + glPulse * 0.5, -0.12, 0, Math.PI * 2);
    ctx.stroke();

    // Lagunas secundarias naturales
    const lagoons = [{ x: 115, y: 425, rx: 56, ry: 34 }];
    for (let lx = 1380; lx < this.worldWidth - 360; lx += 900) {
      lagoons.push({ x: lx, y: 240 + ((lx * 37) % 220), rx: 64, ry: 38 });
    }
    for (const lg of lagoons) {
      ctx.fillStyle = bankColor;
      ctx.beginPath();
      ctx.ellipse(lg.x, lg.y, lg.rx + 7, lg.ry + 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = waterColor;
      ctx.beginPath();
      ctx.ellipse(lg.x, lg.y, lg.rx, lg.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Puentes de madera sobre el río horizontal y el río vertical
    const drawBridge = (bx, by, vertical = false) => {
      ctx.save();
      ctx.translate(bx, by);
      if (vertical) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "#78350f";
      roundRectPath(ctx, -18, -22, 36, 44, 4);
      ctx.fill();
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 2;
      for (let py = -16; py <= 16; py += 6) {
        ctx.beginPath();
        ctx.moveTo(-15, py);
        ctx.lineTo(15, py);
        ctx.stroke();
      }
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-18, -22); ctx.lineTo(-18, 22);
      ctx.moveTo(18, -22); ctx.lineTo(18, 22);
      ctx.stroke();
      ctx.restore();
    };

    const bridgeXs = [245, 600, 955];
    for (let bx = 1320; bx < this.worldWidth - 160; bx += 420) bridgeXs.push(bx);
    for (const bx of bridgeXs) drawBridge(bx, 485 + Math.sin(bx * 0.0045) * 42, false);

    // Puentes en el río vertical Norte-Sur
    for (const by of [215, 395, 620]) {
      if (by < this.worldHeight - 60) {
        drawBridge(415 + Math.sin(by * 0.006) * 38, by, true);
      }
    }

    ctx.restore();
  }

  _drawBeingTransport(ctx, transport, bob) {
    ctx.save();
    if (transport === "horse") {
      // Montura de caballo marrón debajo del muñequito
      ctx.fillStyle = "#78350f";
      roundRectPath(ctx, -14, -4 - bob * 0.4, 28, 10, 5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(13, -9 - bob * 0.4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-9, 5); ctx.lineTo(-10, 10 - bob * 0.6);
      ctx.moveTo(9, 5); ctx.lineTo(10, 10 - (2 - bob * 0.6));
      ctx.stroke();
    } else if (transport === "bicycle") {
      // Ruedas y cuadro de bicicleta / carro liviano
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-10, 5, 5.5, 0, Math.PI * 2);
      ctx.arc(10, 5, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#38bdf8";
      ctx.beginPath();
      ctx.moveTo(-10, 5); ctx.lineTo(0, -1); ctx.lineTo(10, 5);
      ctx.stroke();
    } else if (transport === "steam") {
      // Vehículo / vagón a vapor con humo blanco
      ctx.fillStyle = "#b45309";
      roundRectPath(ctx, -15, -3, 30, 11, 4);
      ctx.fill();
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(-9, 8, 4, 0, Math.PI * 2);
      ctx.arc(9, 8, 4, 0, Math.PI * 2);
      ctx.fill();
      // Humo de vapor
      ctx.fillStyle = "rgba(241, 245, 249, 0.72)";
      ctx.beginPath();
      ctx.arc(-16, -8 - (this.time * 12) % 8, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (transport === "airship") {
      // Globo / dirigible flotando suavemente sobre el personaje
      const floatOff = Math.sin(this.time * 4) * 2.5;
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-6, -16); ctx.lineTo(-10, -34 + floatOff);
      ctx.moveTo(6, -16); ctx.lineTo(10, -34 + floatOff);
      ctx.stroke();
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.ellipse(0, -42 + floatOff, 18, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fef3c7";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }
}
