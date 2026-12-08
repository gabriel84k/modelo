// Motor 3D en Primera Persona (Three.js) para entrar y recorrer Vida IA 2D como un habitante

const THREE_CDNS = [
  "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
  "https://esm.sh/three@0.170.0",
  "https://unpkg.com/three@0.170.0/build/three.module.js",
];
const WORLD_TO_3D = 0.25; // 4 px del mapa 2D = 1 metro en 3D (1200x800 -> 300x200 metros)
const EYE_HEIGHT = 2.6;

let THREE = null;

async function loadThree() {
  if (THREE) return THREE;
  let lastErr = null;
  for (const url of THREE_CDNS) {
    try {
      THREE = await import(url);
      return THREE;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`No se pudo cargar Three.js desde los CDNs (${lastErr?.message || "red"})`);
}

function makeLabelSprite(text, bgColor = "rgba(15,23,42,0.82)", textColor = "#f8fafc") {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(8, 10, 240, 44, 10);
  } else {
    ctx.rect(8, 10, 240, 44);
  }
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.font = "bold 22px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(text || "").slice(0, 22), 128, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.2, 1.3, 1);
  return sprite;
}

function makeGlowSprite(colorHex, size = 128) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.28, colorHex);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Sprite(mat);
}

function createProceduralGroundTexture(season) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  const isWinter = season.includes("invierno");
  const isAutumn = season.includes("oto");

  // Base fill
  ctx.fillStyle = isWinter ? "#dbeafe" : isAutumn ? "#9e7c44" : "#4a854d";
  ctx.fillRect(0, 0, 512, 512);

  // Soft organic blotches (seamless wrap-around)
  let seed = isWinter ? 1337 : isAutumn ? 4242 : 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 220; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 14 + rand() * 38;
    const shade = rand();
    if (isWinter) {
      ctx.fillStyle = shade > 0.5 ? "rgba(255,255,255,0.22)" : "rgba(191,219,254,0.24)";
    } else if (isAutumn) {
      ctx.fillStyle = shade > 0.6 ? "rgba(180,115,48,0.22)" : shade > 0.3 ? "rgba(120,108,58,0.20)" : "rgba(217,119,6,0.16)";
    } else {
      ctx.fillStyle = shade > 0.55 ? "rgba(96,158,82,0.22)" : shade > 0.25 ? "rgba(56,112,60,0.22)" : "rgba(134,186,98,0.16)";
    }
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) continue;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Fine blades / leaves / snow sparkles
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    if (isWinter) {
      ctx.fillStyle = rand() > 0.4 ? "rgba(255,255,255,0.55)" : "rgba(147,197,253,0.35)";
      ctx.fillRect(x, y, 2, 2);
    } else if (isAutumn) {
      ctx.fillStyle = rand() > 0.5 ? "rgba(217,119,6,0.45)" : "rgba(146,64,14,0.4)";
      ctx.fillRect(x, y, 3, 2);
    } else {
      ctx.fillStyle = rand() > 0.5 ? "rgba(134,205,105,0.36)" : "rgba(38,92,46,0.38)";
      ctx.fillRect(x, y, 2, 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(26, 20);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCobblestoneTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(0, 0, 256, 256);

  let seed = 777;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let row = 0; row < 12; row++) {
    const offset = (row % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const x = col * 32 + offset;
      const y = row * 22;
      const lum = 185 + Math.floor(rand() * 42);
      ctx.fillStyle = `rgb(${lum},${lum + 2},${lum + 8})`;
      ctx.fillRect(x + 2, y + 2, 28, 18);
      ctx.strokeStyle = "rgba(71,85,105,0.45)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 2, y + 2, 28, 18);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function normalizeWeather(weather) {
  const w = String(weather || "soleado").toLowerCase();
  if (w.includes("torment") || w.includes("storm")) return "storm";
  if (w.includes("lluv") || w.includes("rain")) return "rain";
  if (w.includes("niev") || w.includes("snow")) return "snow";
  return "clear";
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class World3DMode {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.callbacks = callbacks; // { onSyncPos, onNearestChange, onInteract, onExit }
    this.active = false;
    this.snapshot = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.rafId = null;

    // Player 1st-person state (in 2D world coordinates)
    this.px = 600;
    this.py = 445;
    this.yaw = Math.PI; // looking north toward plaza & town hall
    this.pitch = -0.05;
    this.keys = new Set();
    this.pointerLocked = false;
    this.touchMove = { x: 0, y: 0 };
    this.lastSyncAt = 0;
    this.lastTime = 0;
    this.elapsed = 0;
    this.walkPhase = 0;
    this.bobAmount = 0;

    // Scene groups & caches
    this.staticGroup = null;
    this.skyGroup = null;
    this.beingMeshes = new Map();
    this.wildlifeMeshes = new Map();
    this.staticSignature = "";
    this.nearestBeing = null;
    this.jailed = false;

    // Lighting & atmosphere
    this.sunLight = null;
    this.ambientLight = null;
    this.hemiLight = null;
    this._sunDirX = 0.6;
    this._sunDirY = 0.8;
    this.groundMesh = null;
    this.groundTex = null;
    this.cobbleTex = null;

    // Sky objects
    this.sunMesh = null;
    this.moonMesh = null;
    this.starsPoints = null;
    this.clouds = [];
    this.weatherPoints = null;
    this.weatherMode = "none";
    this.weatherData = [];
    this.lightningFlash = 0;

    // Dynamic world elements (animated each frame)
    this.waterMaterials = [];
    this.nightWindowMats = [];
    this.nightLanternGlows = [];
    this.nightLanternLights = [];
    this.wavingFlags = [];
    this.swayingCrops = [];
    this.fountainJets = [];
  }

  async start(initialSnapshot) {
    await loadThree();
    this.snapshot = initialSnapshot;
    const v = initialSnapshot?.visitor;
    this.px = v?.x || 600;
    this.py = v?.y || 445;
    this.active = true;

    this._initScene();
    this._bindEvents();
    this.updateSnapshot(initialSnapshot);

    this.lastTime = performance.now();
    this._loop(this.lastTime);
  }

  stop() {
    this.active = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this._unbindEvents();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this._clearStaticCaches();
    if (this.groundTex) {
      this.groundTex.dispose();
      this.groundTex = null;
    }
    if (this.cobbleTex) {
      this.cobbleTex.dispose();
      this.cobbleTex = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement?.remove();
      this.renderer = null;
    }
    this.beingMeshes.clear();
    this.wildlifeMeshes.clear();
    this.clouds = [];
    this.weatherPoints = null;
    this.weatherData = [];
    this.staticSignature = "";
  }

  _clearStaticCaches() {
    this.waterMaterials = [];
    this.nightWindowMats = [];
    this.nightLanternGlows = [];
    this.nightLanternLights = [];
    this.wavingFlags = [];
    this.swayingCrops = [];
    this.fountainJets = [];
  }

  _initScene() {
    this.container.innerHTML = "";
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7dd3fc);
    this.scene.fog = new THREE.FogExp2(0x7dd3fc, 0.0042);

    this.camera = new THREE.PerspectiveCamera(68, w / h, 0.2, 520);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    if (THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.container.appendChild(this.renderer.domElement);

    // Warm Hemisphere + Ambient fill
    this.hemiLight = new THREE.HemisphereLight(0xcceeff, 0x5c6b45, 0.75);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xfff7ed, 0.22);
    this.scene.add(this.ambientLight);

    // Shadow-casting Sun / Moon DirectionalLight
    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    this.sunLight.position.set(150, 140, 100);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 95;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.staticGroup = new THREE.Group();
    this.scene.add(this.staticGroup);

    this._initSkyAndWeather();
  }

  _initSkyAndWeather() {
    this.skyGroup = new THREE.Group();
    this.scene.add(this.skyGroup);

    // 3D Sun
    this.sunMesh = new THREE.Group();
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(9.5, 16, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false })
    );
    const sunHalo = makeGlowSprite("rgba(253,224,71,0.75)", 128);
    sunHalo.scale.set(46, 46, 1);
    this.sunMesh.add(sunCore, sunHalo);
    this.skyGroup.add(this.sunMesh);

    // 3D Moon
    this.moonMesh = new THREE.Group();
    const moonCore = new THREE.Mesh(
      new THREE.SphereGeometry(6.8, 16, 14),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, fog: false })
    );
    const moonHalo = makeGlowSprite("rgba(186,230,253,0.45)", 128);
    moonHalo.scale.set(28, 28, 1);
    this.moonMesh.add(moonCore, moonHalo);
    this.skyGroup.add(this.moonMesh);

    // Twinkling Starfield (hemisphere above world)
    const starCount = 420;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44; // upper sky dome
      const rad = 320 + Math.random() * 40;
      starPositions[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
      starPositions[i * 3 + 1] = Math.cos(phi) * rad;
      starPositions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
      const tint = 0.8 + Math.random() * 0.2;
      starColors[i * 3] = tint;
      starColors[i * 3 + 1] = tint;
      starColors[i * 3 + 2] = Math.min(1, tint + 0.12);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 2.2,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.starsPoints = new THREE.Points(starGeo, starMat);
    this.skyGroup.add(this.starsPoints);

    // Fluffy low-poly 3D Clouds
    this.clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.9,
      flatShading: true,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 20; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        const s = 4.5 + ((i * 7 + p * 3) % 5) * 1.4;
        m.scale.set(s * 1.4, s * 0.65, s * 1.05);
        m.position.set((p - (puffs - 1) / 2) * 5.2, (p % 2) * 1.2, ((p * 3) % 3 - 1) * 2.2);
        cloud.add(m);
      }
      cloud.position.set(
        Math.random() * 340 - 20,
        52 + Math.random() * 24,
        Math.random() * 240 - 20
      );
      cloud.userData.speed = 1.2 + Math.random() * 1.6;
      cloud.userData.mat = cloudMat;
      this.scene.add(cloud);
      this.clouds.push(cloud);
    }

    // Weather particles (Rain / Snow around player)
    const maxParticles = 700;
    const pPos = new Float32Array(maxParticles * 3);
    this.weatherData = [];
    for (let i = 0; i < maxParticles; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 44;
      const rz = (Math.random() - 0.5) * 90;
      pPos[i * 3] = rx;
      pPos[i * 3 + 1] = ry;
      pPos[i * 3 + 2] = rz;
      this.weatherData.push({
        x: rx,
        y: ry,
        z: rz,
        speed: 0.8 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    const wMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      size: 0.45,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(wGeo, wMat);
    this.weatherPoints.visible = false;
    this.weatherPoints.frustumCulled = false;
    this.scene.add(this.weatherPoints);
  }

  _rebuildStaticWorld() {
    if (!this.scene || !this.snapshot) return;
    const w2d = this.snapshot.world_width || 1200;
    const h2d = this.snapshot.world_height || 800;
    const zones = this.snapshot.zones || [];
    const buildings = this.snapshot.civilization?.buildings || [];
    const season = String(this.snapshot.civilization?.season || "Primavera").toLowerCase();

    const sig = `${w2d}x${h2d}|${zones.length}|${buildings.map((b) => `${b.id}:${b.completed}`).join(",")}|${season}`;
    if (sig === this.staticSignature) return;
    this.staticSignature = sig;

    while (this.staticGroup.children.length) {
      this.staticGroup.remove(this.staticGroup.children[0]);
    }
    this._clearStaticCaches();

    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const w3 = w2d * WORLD_TO_3D;
    const h3 = h2d * WORLD_TO_3D;

    // 1. Procedural Seasonal Ground Plane
    if (this.groundTex) this.groundTex.dispose();
    this.groundTex = createProceduralGroundTexture(season);
    if (!this.cobbleTex) this.cobbleTex = createCobblestoneTexture();

    const groundGeo = new THREE.PlaneGeometry(w3 + 120, h3 + 120);
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.groundTex,
      roughness: isWinter ? 0.85 : 0.94,
      metalness: 0.0,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.set(w3 / 2, 0, h3 / 2);
    this.groundMesh.receiveShadow = true;
    this.staticGroup.add(this.groundMesh);

    // Shared water & bank materials
    const waterCol = isWinter ? 0x93c5fd : 0x0284c7;
    const deepWaterCol = isWinter ? 0x60a5fa : 0x0369a1;
    const waterMat = new THREE.MeshStandardMaterial({
      color: waterCol,
      roughness: isWinter ? 0.25 : 0.14,
      metalness: isWinter ? 0.15 : 0.28,
      transparent: true,
      opacity: isWinter ? 0.92 : 0.84,
    });
    const deepWaterMat = new THREE.MeshStandardMaterial({
      color: deepWaterCol,
      roughness: 0.12,
      metalness: 0.3,
      transparent: true,
      opacity: 0.9,
    });
    this.waterMaterials.push(waterMat, deepWaterMat);

    const bankMat = new THREE.MeshStandardMaterial({
      color: isWinter ? 0xcbd5e1 : 0xd6b888,
      roughness: 0.95,
    });

    // 2. Three Winding Rivers + Sandy Banks
    // River 1: Main horizontal river (West -> East)
    const river1Pts = [];
    for (let rx = -20; rx <= w2d + 40; rx += 32) {
      river1Pts.push([rx, 485 + Math.sin(rx * 0.0045) * 42]);
    }
    this._addRiverRibbon(river1Pts, 7.6, waterMat, bankMat);

    // River 2: Vertical N-S tributary at x ≈ 415
    const river2Pts = [];
    for (let ry = -20; ry <= h2d + 40; ry += 32) {
      river2Pts.push([415 + Math.sin(ry * 0.006) * 38, ry]);
    }
    this._addRiverRibbon(river2Pts, 6.2, waterMat, bankMat);

    // River 3: Eastern diagonal tributary winding toward Grand Lagoon
    const river3Pts = [];
    const r3StartX = Math.max(790, w2d * 0.62);
    for (let ry = -20; ry <= h2d - 80; ry += 32) {
      const t = Math.max(0, ry / Math.max(1, h2d));
      const rx = r3StartX + t * (w2d - 190 - r3StartX) + Math.sin(ry * 0.007) * 32;
      river3Pts.push([rx, ry]);
    }
    this._addRiverRibbon(river3Pts, 5.6, waterMat, bankMat);

    // 3. Wooden Arched Bridges with Railings
    const bridgeXs = [245, 600, 955];
    for (let bx = 1320; bx < w2d - 160; bx += 420) bridgeXs.push(bx);
    for (const bx of bridgeXs) {
      const by = 485 + Math.sin(bx * 0.0045) * 42;
      this._addWoodenBridge3D(bx * WORLD_TO_3D, by * WORLD_TO_3D, false);
    }
    for (const by of [215, 395, 620]) {
      if (by < h2d - 60) {
        const bx = 415 + Math.sin(by * 0.006) * 38;
        this._addWoodenBridge3D(bx * WORLD_TO_3D, by * WORLD_TO_3D, true);
      }
    }

    // 4. Grand Lagoon in SE corner + Green Island with 3D Tree
    const glx = (w2d - 185) * WORLD_TO_3D;
    const glz = (h2d - 140) * WORLD_TO_3D;
    const glRx = 155 * WORLD_TO_3D;
    const glRz = 108 * WORLD_TO_3D;
    this._addLagoon3D(glx, glz, glRx, glRz, -0.12, waterMat, deepWaterMat, bankMat, true, season);

    // Secondary natural lagoons
    const secLagoons = [{ x: 115, y: 425, rx: 56, ry: 34 }];
    for (let lx = 1380; lx < w2d - 360; lx += 900) {
      secLagoons.push({ x: lx, y: 240 + ((lx * 37) % 220), rx: 64, ry: 38 });
    }
    for (const lg of secLagoons) {
      this._addLagoon3D(
        lg.x * WORLD_TO_3D,
        lg.y * WORLD_TO_3D,
        lg.rx * WORLD_TO_3D,
        lg.ry * WORLD_TO_3D,
        0,
        waterMat,
        deepWaterMat,
        bankMat,
        false,
        season
      );
    }

    // 5. Zones Landmarks
    for (const z of zones) {
      const zx = z.x * WORLD_TO_3D;
      const zz = z.y * WORLD_TO_3D;
      const zw = (z.w || 200) * WORLD_TO_3D;
      const zh = (z.h || 150) * WORLD_TO_3D;

      if (z.id === "plaza" || z.type === "social") {
        this._addPlaza3D(zx, zz, Math.min(zw, zh) * 0.5, waterMat);
      } else if (z.id === "forest" || z.type === "nature") {
        this._addForestZone3D(zx, zz, zw, zh, waterMat, bankMat, season);
      } else if (z.type === "farm") {
        this._addFarm3D(zx, zz, zw * 0.86, zh * 0.84, season);
      } else if (z.id === "homes" || z.type === "rest") {
        this._addZonePad(zx, zz, zw * 0.82, zh * 0.82, isWinter ? 0xdbeafe : 0x7a8a68);
        this._addHouse3D(zx - 11, zz - 7, 0xb45309, 8.5, 5.2, 7.0, true);
        this._addHouse3D(zx + 11, zz - 5, 0x9a3412, 8.2, 5.0, 6.8, true);
        this._addHouse3D(zx, zz + 9, 0xc2410c, 8.8, 5.4, 7.2, true);
        this._addStreetLantern3D(zx - 2, zz + 1, false);
      } else if (z.id === "library" || z.type === "knowledge") {
        this._addZonePad(zx, zz, zw * 0.78, zh * 0.78, 0x94a3b8, true);
        this._addClassicalBuilding3D(zx, zz, 0x2563eb, 14, 7.8, 10);
      } else if (z.id === "market" || z.type === "work") {
        this._addZonePad(zx, zz, zw * 0.85, zh * 0.85, 0xa89f91, true);
        this._addHouse3D(zx - 10, zz - 2, 0xd97706, 9, 5.5, 7, false);
        this._addMarketStall3D(zx + 7, zz - 4, 0xdc2626);
        this._addMarketStall3D(zx + 7, zz + 5, 0x0d9488);
        this._addStreetLantern3D(zx + 1, zz + 6, false);
      } else if (z.id === "tavern" || z.type === "food") {
        this._addZonePad(zx, zz, zw * 0.78, zh * 0.78, 0x8b7e6d, true);
        this._addHouse3D(zx, zz, 0x92400e, 12.5, 6.5, 8.5, true);
        this._addBarrelCluster3D(zx + 7.5, zz + 3.5);
        this._addStreetLantern3D(zx - 6.5, zz + 5.5, false);
      } else {
        this._addZonePad(zx, zz, zw * 0.8, zh * 0.8, 0x808791);
        this._addHouse3D(zx, zz, 0x6366f1, 10, 6, 8, false);
      }

      const lbl = makeLabelSprite(z.name, "rgba(15,23,42,0.75)", "#e2e8f0");
      lbl.position.set(zx, 12.0, zz);
      lbl.scale.set(9.5, 2.2, 1);
      this.staticGroup.add(lbl);
    }

    // 6. Constructed Civilization Buildings (Ayuntamiento, Infirmary, School, Granary, etc.)
    for (const b of buildings) {
      const bx = b.x * WORLD_TO_3D;
      const bz = b.y * WORLD_TO_3D;
      if (b.completed) {
        if (b.kind === "town_hall") {
          this._addTownHall3D(bx, bz);
        } else if (b.kind === "infirmary") {
          this._addInfirmary3D(bx, bz);
        } else if (b.kind === "school") {
          this._addClassicalBuilding3D(bx, bz, 0x1d4ed8, 12, 6.8, 9);
        } else if (b.kind === "granary") {
          this._addHouse3D(bx, bz, 0xd97706, 10.5, 6.2, 8.0, false);
          this._addBarrelCluster3D(bx + 6.5, bz + 2.5);
        } else {
          this._addHouse3D(bx, bz, 0x78350f, 9.2, 5.5, 7.2, true);
        }
      } else {
        const scaf = new THREE.Mesh(
          new THREE.BoxGeometry(8.5, 4.8, 7.2),
          new THREE.MeshStandardMaterial({ color: 0xb45309, wireframe: true })
        );
        scaf.position.set(bx, 2.4, bz);
        this.staticGroup.add(scaf);
      }
      const bLbl = makeLabelSprite(
        b.kind === "town_hall" ? "🏛️ Ayuntamiento" : b.name,
        "rgba(30,41,59,0.86)",
        "#fde68a"
      );
      bLbl.position.set(bx, b.kind === "town_hall" ? 15.8 : 9.8, bz);
      bLbl.scale.set(8.4, 2.0, 1);
      this.staticGroup.add(bLbl);
    }

    // Scatter a few ambient trees & rocks around the perimeter for natural depth
    const edgeTrees = [
      [16, 18], [32, 14], [14, 42], [280, 22], [268, 38],
      [22, 178], [46, 184], [138, 182], [180, 18], [215, 16],
    ];
    for (let i = 0; i < edgeTrees.length; i++) {
      const [tx, tz] = edgeTrees[i];
      if (tx < w3 - 10 && tz < h3 - 10) {
        this._addTree3D(tx, tz, season, i % 2 === 0 ? "pine" : "oak", 0.9 + (i % 3) * 0.15);
      }
    }
  }

  _addZonePad(x, z, w, d, colorHex, cobblestone = false) {
    const mat = cobblestone
      ? new THREE.MeshStandardMaterial({ map: this.cobbleTex, color: 0xe2e8f0, roughness: 0.9 })
      : new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.95 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), mat);
    pad.position.set(x, 0.07, z);
    pad.receiveShadow = true;
    this.staticGroup.add(pad);
  }

  _addRiverRibbon(pts2d, width3d, waterMat, bankMat) {
    for (let i = 0; i < pts2d.length - 1; i++) {
      const [x1, y1] = pts2d[i];
      const [x2, y2] = pts2d[i + 1];
      const ax = x1 * WORLD_TO_3D;
      const az = y1 * WORLD_TO_3D;
      const bx = x2 * WORLD_TO_3D;
      const bz = y2 * WORLD_TO_3D;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      const angle = Math.atan2(dx, dz);
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;

      // Sandy bank underneath
      const bank = new THREE.Mesh(new THREE.BoxGeometry(width3d + 2.4, 0.1, len + 1.4), bankMat);
      bank.position.set(mx, 0.04, mz);
      bank.rotation.y = angle;
      bank.receiveShadow = true;
      this.staticGroup.add(bank);

      // Shimmering water surface
      const seg = new THREE.Mesh(new THREE.BoxGeometry(width3d, 0.14, len + 1.2), waterMat);
      seg.position.set(mx, 0.09, mz);
      seg.rotation.y = angle;
      seg.receiveShadow = true;
      this.staticGroup.add(seg);
    }
  }

  _addLagoon3D(x, z, rx, rz, rotY, waterMat, deepWaterMat, bankMat, withIsland, season) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = -rotY;

    // Sandy rim
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.1, 28), bankMat);
    rim.scale.set(rx + 2.8, 1, rz + 2.4);
    rim.position.y = 0.04;
    rim.receiveShadow = true;
    group.add(rim);

    // Main water
    const water = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.15, 28), waterMat);
    water.scale.set(rx, 1, rz);
    water.position.y = 0.09;
    water.receiveShadow = true;
    group.add(water);

    // Deeper center
    const deep = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.17, 24), deepWaterMat);
    deep.scale.set(rx * 0.62, 1, rz * 0.56);
    deep.position.set(3.0, 0.1, 2.0);
    deep.receiveShadow = true;
    group.add(deep);

    if (withIsland) {
      const isWinter = season.includes("invierno");
      const islMat = new THREE.MeshStandardMaterial({
        color: isWinter ? 0xe2e8f0 : 0x5da856,
        roughness: 0.9,
      });
      const island = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.6, 0.55, 18), islMat);
      island.scale.set(1.05, 1, 0.68);
      island.position.set(-8.0, 0.28, -3.5);
      island.receiveShadow = true;
      island.castShadow = true;
      group.add(island);

      // Local tree + rock on the island
      const treeGrp = this._buildTreeGroup(season, "oak", 0.92);
      treeGrp.position.set(-8.5, 0.5, -4.0);
      group.add(treeGrp);

      const rock = this._buildRockMesh(1.1);
      rock.position.set(-4.5, 0.55, -2.5);
      group.add(rock);
    }

    this.staticGroup.add(group);
  }

  _addWoodenBridge3D(x, z, rotated90 = false) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    if (rotated90) group.rotation.y = Math.PI / 2;

    const deckMat = new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.88 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });
    const bridgeW = 8.4;
    const span = 12.4;

    // Arched plank segments (5 segments forming a smooth low arch)
    const segs = 5;
    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs - 0.5; // -0.4 .. +0.4
      const segZ = t * span;
      const archY = 0.45 + Math.cos(t * Math.PI) * 0.72;
      const tilt = Math.sin(t * Math.PI) * 0.22;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(bridgeW, 0.35, span / segs + 0.25), deckMat);
      plank.position.set(0, archY, segZ);
      plank.rotation.x = tilt;
      plank.castShadow = true;
      plank.receiveShadow = true;
      group.add(plank);
    }

    // Side posts & railings
    for (const side of [-1, 1]) {
      const rx = side * (bridgeW * 0.5 - 0.25);
      for (let i = 0; i <= 4; i++) {
        const t = i / 4 - 0.5;
        const pz = t * (span - 0.8);
        const py = 0.45 + Math.cos(t * Math.PI) * 0.72;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.55, 0.32), railMat);
        post.position.set(rx, py + 0.75, pz);
        post.castShadow = true;
        group.add(post);
      }
      // Top horizontal rail
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, span - 0.4), railMat);
      rail.position.set(rx, 2.05, 0);
      rail.castShadow = true;
      group.add(rail);
    }

    this.staticGroup.add(group);
  }

  _buildTreeGroup(season, type = "pine", scale = 1.0) {
    const group = new THREE.Group();
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b3e1b, roughness: 0.95 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * scale, 0.72 * scale, 4.0 * scale, 7), trunkMat);
    trunk.position.y = 2.0 * scale;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    if (type === "pine") {
      const greens = isWinter
        ? [0x334155, 0x475569, 0xe2e8f0]
        : isAutumn
          ? [0x9a3412, 0xc2410c, 0xd97706]
          : [0x14532d, 0x166534, 0x15803d];
      const layers = [
        { y: 4.5, r: 3.1, h: 4.2, c: greens[0] },
        { y: 6.7, r: 2.4, h: 3.8, c: greens[1] },
        { y: 8.7, r: 1.6, h: 3.2, c: greens[2] },
      ];
      for (const l of layers) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(l.r * scale, l.h * scale, 7),
          new THREE.MeshStandardMaterial({ color: l.c, roughness: 0.9, flatShading: true })
        );
        cone.position.y = l.y * scale;
        cone.castShadow = true;
        cone.receiveShadow = true;
        group.add(cone);
      }
    } else {
      const oakCols = isWinter
        ? [0xcbd5e1, 0xe2e8f0, 0x94a3b8]
        : isAutumn
          ? [0xd97706, 0xea580c, 0xb45309]
          : [0x15803d, 0x22c55e, 0x166534];
      const puffs = [
        [0, 5.6, 0, 2.6, oakCols[0]],
        [1.5, 5.0, 0.9, 1.9, oakCols[1]],
        [-1.4, 5.1, -0.8, 1.85, oakCols[2]],
        [0.2, 6.8, -0.4, 1.75, oakCols[1]],
      ];
      for (const [px, py, pz, pr, col] of puffs) {
        const puff = new THREE.Mesh(
          new THREE.IcosahedronGeometry(pr * scale, 1),
          new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, flatShading: true })
        );
        puff.position.set(px * scale, py * scale, pz * scale);
        puff.castShadow = true;
        puff.receiveShadow = true;
        group.add(puff);
      }
    }
    return group;
  }

  _addTree3D(x, z, season, type = "pine", scale = 1.0) {
    const tree = this._buildTreeGroup(season, type, scale);
    tree.position.set(x, 0, z);
    this.staticGroup.add(tree);
  }

  _buildRockMesh(scale = 1.0) {
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(scale, 0),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.95, flatShading: true })
    );
    rock.scale.set(1.2, 0.72, 1.0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    return rock;
  }

  _addForestZone3D(zx, zz, zw, zh, waterMat, bankMat, season) {
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");

    // Forest pond with sandy rim
    const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 12.6, 0.12, 22), bankMat);
    pondRim.position.set(zx, 0.05, zz);
    pondRim.receiveShadow = true;
    this.staticGroup.add(pondRim);

    const lake = new THREE.Mesh(new THREE.CylinderGeometry(11.0, 11.0, 0.18, 22), waterMat);
    lake.position.set(zx, 0.09, zz);
    lake.receiveShadow = true;
    this.staticGroup.add(lake);

    // Multi-layered pine & oak trees
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + (i % 3) * 0.21;
      const rad = 14.5 + (i % 4) * 5.0;
      const tx = zx + Math.cos(ang) * rad;
      const tz = zz + Math.sin(ang) * rad * 0.78;
      this._addTree3D(tx, tz, season, i % 3 === 0 ? "oak" : "pine", 0.82 + (i % 4) * 0.14);
    }

    // Rocks & bushes around the pond
    const bushCol = isWinter ? 0xcbd5e1 : isAutumn ? 0xb45309 : 0x166534;
    const bushMat = new THREE.MeshStandardMaterial({ color: bushCol, roughness: 0.92, flatShading: true });
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + 0.3;
      const rad = 12.5 + (i % 2) * 3.5;
      const rx = zx + Math.cos(ang) * rad;
      const rz = zz + Math.sin(ang) * rad * 0.82;
      if (i % 2 === 0) {
        const rock = this._buildRockMesh(0.9 + (i % 3) * 0.35);
        rock.position.set(rx, 0.45, rz);
        this.staticGroup.add(rock);
      } else {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 1), bushMat);
        bush.scale.set(1.2, 0.78, 1.1);
        bush.position.set(rx, 0.75, rz);
        bush.castShadow = true;
        this.staticGroup.add(bush);
      }
    }
  }

  _addPlaza3D(zx, zz, radius, waterMat) {
    // Stone-tiled circular plaza
    const plazaMat = new THREE.MeshStandardMaterial({
      map: this.cobbleTex,
      color: 0xe2e8f0,
      roughness: 0.88,
    });
    const plazaPad = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius + 0.6, 0.18, 32), plazaMat);
    plazaPad.position.set(zx, 0.09, zz);
    plazaPad.receiveShadow = true;
    this.staticGroup.add(plazaPad);

    // Multi-tier stone fountain
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.75 });

    const baseStep = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.45, 22), trimMat);
    baseStep.position.set(zx, 0.25, zz);
    baseStep.receiveShadow = true;
    this.staticGroup.add(baseStep);

    const basin = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.1, 1.25, 22), stoneMat);
    basin.position.set(zx, 0.95, zz);
    basin.castShadow = true;
    basin.receiveShadow = true;
    this.staticGroup.add(basin);

    const fWater = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 4.9, 1.32, 20), waterMat);
    fWater.position.set(zx, 0.98, zz);
    this.staticGroup.add(fWater);

    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.15, 2.8, 14), trimMat);
    pillar.position.set(zx, 2.4, zz);
    pillar.castShadow = true;
    this.staticGroup.add(pillar);

    const upperBasin = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 1.5, 0.65, 18), stoneMat);
    upperBasin.position.set(zx, 3.6, zz);
    upperBasin.castShadow = true;
    this.staticGroup.add(upperBasin);

    const upperWater = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.7, 16), waterMat);
    upperWater.position.set(zx, 3.62, zz);
    this.staticGroup.add(upperWater);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.65, 12, 10), trimMat);
    finial.position.set(zx, 4.55, zz);
    this.staticGroup.add(finial);

    // Animated sparkling water jet droplets
    const jetMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85 });
    const dropGeo = new THREE.SphereGeometry(0.18, 6, 6);
    for (let i = 0; i < 16; i++) {
      const drop = new THREE.Mesh(dropGeo, jetMat);
      drop.position.set(zx, 4.6, zz);
      this.staticGroup.add(drop);
      this.fountainJets.push({
        mesh: drop,
        cx: zx,
        cz: zz,
        angle: (i / 16) * Math.PI * 2,
        phase: (i % 4) * 0.25,
        radius: i % 2 === 0 ? 3.5 : 1.7,
        baseY: i % 2 === 0 ? 4.7 : 3.9,
      });
    }

    // 4 Warm Street Lanterns + Benches around the plaza
    const lanternDist = Math.max(10.5, radius * 0.72);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const lx = zx + Math.cos(ang) * lanternDist;
      const lz = zz + Math.sin(ang) * lanternDist;
      this._addStreetLantern3D(lx, lz, i < 2); // 2 real PointLights + 4 glowing halos for 60 FPS!
    }
  }

  _addStreetLantern3D(x, z, withPointLight = false) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.65 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 4.6, 8), ironMat);
    pole.position.y = 2.3;
    pole.castShadow = true;
    group.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.14, 0.14), ironMat);
    arm.position.set(0.35, 4.5, 0);
    group.add(arm);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.35, 6), ironMat);
    cap.position.set(0.68, 4.58, 0);
    group.add(cap);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), bulbMat);
    bulb.position.set(0.68, 4.2, 0);
    group.add(bulb);
    this.nightWindowMats.push(bulbMat);

    const glow = makeGlowSprite("rgba(251,191,36,0.85)", 96);
    glow.position.set(0.68, 4.2, 0);
    glow.scale.set(3.8, 3.8, 1);
    glow.material.opacity = 0.15;
    group.add(glow);
    this.nightLanternGlows.push(glow);

    if (withPointLight) {
      const pt = new THREE.PointLight(0xffb74d, 0, 26, 1.6);
      pt.position.set(0.68, 4.1, 0);
      group.add(pt);
      this.nightLanternLights.push(pt);
    }

    this.staticGroup.add(group);
  }

  _addHouse3D(x, z, roofColor, w = 8.5, h = 5.2, d = 7.0, withFence = false) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xefe5d6, roughness: 0.88 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c3416, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.78 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.9 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.1,
      roughness: 0.25,
    });
    this.nightWindowMats.push(winMat);

    // Stone foundation plinth
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.55, d + 0.5), stoneMat);
    base.position.y = 0.275;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    // Main wall body
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    wall.position.y = 0.5 + h / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Timber corner posts & horizontal belt
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, h + 0.08, 0.32), timberMat);
        post.position.set(sx * (w / 2 + 0.02), 0.5 + h / 2, sz * (d / 2 + 0.02));
        group.add(post);
      }
    }
    const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.28, d + 0.16), timberMat);
    belt.position.y = 0.5 + h * 0.55;
    group.add(belt);

    // Pitched roof with eaves overhang
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.82, h * 0.72, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.5 + h + h * 0.34;
    roof.castShadow = true;
    roof.receiveShadow = true;
    group.add(roof);

    // Brick chimney
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.1, h * 0.7, 1.1), brickMat);
    chimney.position.set(w * 0.26, 0.5 + h + h * 0.3, -d * 0.18);
    chimney.castShadow = true;
    group.add(chimney);

    // Door & stone doorstep
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.75, 0.25), timberMat);
    door.position.set(0, 0.5 + 1.38, d / 2 + 0.08);
    group.add(door);

    const step = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.32, 1.1), stoneMat);
    step.position.set(0, 0.16, d / 2 + 0.6);
    step.receiveShadow = true;
    group.add(step);

    // Glowing emissive windows (front & sides)
    const winPositions = [
      [-w * 0.28, 0.5 + h * 0.52, d / 2 + 0.08, 1.35, 1.35, 0.18],
      [w * 0.28, 0.5 + h * 0.52, d / 2 + 0.08, 1.35, 1.35, 0.18],
      [-w / 2 - 0.08, 0.5 + h * 0.52, 0, 0.18, 1.35, 1.35],
      [w / 2 + 0.08, 0.5 + h * 0.52, 0, 0.18, 1.35, 1.35],
    ];
    for (const [wx, wy, wz, ww, wh, wd] of winPositions) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), winMat);
      win.position.set(wx, wy, wz);
      group.add(win);
    }

    if (withFence) {
      const fz = d / 2 + 2.4;
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.14, 0.12), timberMat);
        rail.position.set(side * (w * 0.32), 0.95, fz);
        group.add(rail);
        for (let k = 0; k < 3; k++) {
          const p = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.2, 0.18), timberMat);
          p.position.set(side * (w * 0.18 + k * 1.15), 0.6, fz);
          p.castShadow = true;
          group.add(p);
        }
      }
    }

    this.staticGroup.add(group);
  }

  _addTownHall3D(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.68 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.72 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });
    this.nightWindowMats.push(winMat);

    // Wide stone steps & grand base
    const step1 = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.45, 13.5), stoneMat);
    step1.position.y = 0.22;
    step1.receiveShadow = true;
    group.add(step1);

    const step2 = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.45, 12.2), stoneMat);
    step2.position.y = 0.68;
    step2.receiveShadow = true;
    group.add(step2);

    // 2-story civic hall body
    const body = new THREE.Mesh(new THREE.BoxGeometry(14.8, 8.6, 10.6), wallMat);
    body.position.y = 0.9 + 4.3;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Blue gabled / hipped roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(11.6, 4.6, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 9.5 + 2.3;
    roof.castShadow = true;
    group.add(roof);

    // Front portico columns
    for (const cx of [-4.5, -1.8, 1.8, 4.5]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 5.2, 10), wallMat);
      col.position.set(cx, 3.5, 5.9);
      col.castShadow = true;
      group.add(col);
    }

    // Grand entrance door
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 3.8, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.85 })
    );
    door.position.set(0, 2.8, 5.38);
    group.add(door);

    // Golden clock / civic emblem
    const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.25, 18), goldMat);
    clockRim.rotation.x = Math.PI / 2;
    clockRim.position.set(0, 7.8, 5.42);
    group.add(clockRim);

    const clockFace = new THREE.Mesh(
      new THREE.CylinderGeometry(1.08, 1.08, 0.28, 16),
      new THREE.MeshStandardMaterial({ color: 0xfefce8, emissive: 0xfde68a, emissiveIntensity: 0.3 })
    );
    clockFace.rotation.x = Math.PI / 2;
    clockFace.position.set(0, 7.8, 5.45);
    group.add(clockFace);

    // 2-story windows
    for (const wy of [3.2, 6.8]) {
      for (const wx of [-5.2, -2.8, 2.8, 5.2]) {
        if (wy < 4 && Math.abs(wx) < 3.2) continue;
        const wMesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.8, 0.2), winMat);
        wMesh.position.set(wx, wy, 5.36);
        group.add(wMesh);
      }
    }

    // Flagpole & animated waving flag on roof
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 4.2, 8), goldMat);
    pole.position.set(0, 14.2, 0);
    group.add(pole);

    const flagGeo = new THREE.PlaneGeometry(3.2, 1.8, 6, 2);
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x1e40af,
      emissiveIntensity: 0.2,
      side: THREE.DoubleSide,
      roughness: 0.7,
    });
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(1.65, 15.3, 0);
    group.add(flag);
    this.wavingFlags.push({ mesh: flag, basePositions: Float32Array.from(flagGeo.attributes.position.array) });

    this.staticGroup.add(group);

    // Flanking civic lanterns
    this._addStreetLantern3D(x - 6.8, z + 7.2, true);
    this._addStreetLantern3D(x + 6.8, z + 7.2, false);
  }

  _addClassicalBuilding3D(x, z, roofColor, w = 13, h = 7.2, d = 9.5) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.7 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.12,
    });
    this.nightWindowMats.push(winMat);

    // Wide stone steps
    const steps = new THREE.Mesh(new THREE.BoxGeometry(w + 2.0, 0.8, d + 2.4), stoneMat);
    steps.position.y = 0.4;
    steps.receiveShadow = true;
    group.add(steps);

    // Main body
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d - 1.5), marbleMat);
    body.position.set(0, 0.8 + h / 2, -0.7);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // 4 white classical columns across facade
    const colXs = [-w * 0.38, -w * 0.14, w * 0.14, w * 0.38];
    for (const cx of colXs) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, h, 12), marbleMat);
      col.position.set(cx, 0.8 + h / 2, d / 2 - 0.1);
      col.castShadow = true;
      group.add(col);
    }

    // Entablature & pediment roof
    const entab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.7, d + 0.6), stoneMat);
    entab.position.y = 0.8 + h + 0.35;
    entab.castShadow = true;
    group.add(entab);

    const pediment = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.74, 3.2, 4), roofMat);
    pediment.rotation.y = Math.PI / 4;
    pediment.position.y = 0.8 + h + 2.3;
    pediment.castShadow = true;
    group.add(pediment);

    // Tall glowing windows
    for (const wx of [-w * 0.28, w * 0.28]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.8, 0.2), winMat);
      win.position.set(wx, 0.8 + h * 0.5, d / 2 - 1.4);
      group.add(win);
    }

    this.staticGroup.add(group);
  }

  _addInfirmary3D(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    const skyRoofMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.7 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0xfde68a,
      emissiveIntensity: 0.15,
    });
    this.nightWindowMats.push(winMat);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(11.2, 0.55, 8.6),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 })
    );
    base.position.y = 0.28;
    base.receiveShadow = true;
    group.add(base);

    const body = new THREE.Mesh(new THREE.BoxGeometry(10.5, 5.8, 7.8), whiteMat);
    body.position.y = 0.55 + 2.9;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.8, 3.2, 4), skyRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 6.35 + 1.6;
    roof.castShadow = true;
    group.add(roof);

    // Bold 3D Red Cross on front facade
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.1, 0.25), redMat);
    crossV.position.set(0, 4.4, 4.02);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 0.25), redMat);
    crossH.position.set(0, 4.4, 4.02);
    group.add(crossV, crossH);

    // Door & windows
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 2.6, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x0369a1 })
    );
    door.position.set(0, 1.85, 3.96);
    group.add(door);

    for (const wx of [-3.3, 3.3]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.5, 0.2), winMat);
      win.position.set(wx, 3.4, 3.96);
      group.add(win);
    }

    this.staticGroup.add(group);
  }

  _addFarm3D(zx, zz, w, d, season) {
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");

    const soilMat = new THREE.MeshStandardMaterial({ color: isWinter ? 0x94a3b8 : 0x5c3d22, roughness: 0.96 });
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const cropCol = isWinter ? 0xcbd5e1 : isAutumn ? 0xeab308 : 0x65a30d;
    const cropMat = new THREE.MeshStandardMaterial({ color: cropCol, roughness: 0.85, flatShading: true });

    // Base soil plot
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), soilMat);
    base.position.set(zx, 0.07, zz);
    base.receiveShadow = true;
    this.staticGroup.add(base);

    // Raised soil rows + swaying crop stalks
    const rows = 5;
    const cropGroup = new THREE.Group();
    cropGroup.position.set(zx, 0, zz);
    for (let r = 0; r < rows; r++) {
      const rz = -d * 0.34 + (r / (rows - 1)) * (d * 0.68);
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.28, 1.4), soilMat);
      ridge.position.set(zx - w * 0.1, 0.18, zz + rz);
      ridge.receiveShadow = true;
      this.staticGroup.add(ridge);

      // Crop stalks along the row
      for (let c = 0; c < 8; c++) {
        const cx = -w * 0.38 + (c / 7) * (w * 0.56);
        const stalk = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.65, 5), cropMat);
        stalk.position.set(cx, 1.0, rz);
        stalk.castShadow = true;
        cropGroup.add(stalk);
      }
    }
    this.staticGroup.add(cropGroup);
    this.swayingCrops.push(cropGroup);

    // Wooden perimeter fence
    const hw = w * 0.49;
    const hd = d * 0.49;
    const rails = [
      [0, -hd, w, 0.16, 0.16],
      [0, hd, w, 0.16, 0.16],
      [-hw, 0, 0.16, 0.16, d],
      [hw, 0, 0.16, 0.16, d],
    ];
    for (const [rx, rz, rw, rh, rd] of rails) {
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), fenceMat);
      r1.position.set(zx + rx, 0.95, zz + rz);
      const r2 = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), fenceMat);
      r2.position.set(zx + rx, 0.52, zz + rz);
      this.staticGroup.add(r1, r2);
    }

    // Little farm barn & barrels in corner
    this._addHouse3D(zx + w * 0.3, zz - d * 0.12, 0xb91c1c, 6.2, 4.2, 5.4, false);
    this._addBarrelCluster3D(zx + w * 0.26, zz + d * 0.24);
  }

  _addMarketStall3D(x, z, canopyColor) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: canopyColor, roughness: 0.8 });

    const counter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 2.0), woodMat);
    counter.position.y = 0.6;
    counter.castShadow = true;
    group.add(counter);

    for (const sx of [-2.0, 2.0]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.0, 0.18), woodMat);
      post.position.set(sx, 1.5, -0.8);
      group.add(post);
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.18, 2.8), canopyMat);
    canopy.position.set(0, 3.05, 0.1);
    canopy.rotation.x = 0.18;
    canopy.castShadow = true;
    group.add(canopy);
    this.staticGroup.add(group);
  }

  _addBarrelCluster3D(x, z) {
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
    for (const [ox, oz] of [[0, 0], [1.1, 0.3], [0.4, 1.1]]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.15, 10), barrelMat);
      b.position.set(x + ox, 0.58, z + oz);
      b.castShadow = true;
      this.staticGroup.add(b);
    }
  }

  _createBeingMesh(being) {
    const group = new THREE.Group();
    const isGuard = being.role === "Guardia";
    const bodyCol = new THREE.Color(isGuard ? "#1d4ed8" : being.color || "#38bdf8");
    const skinCol = 0xfde68a;

    const charRoot = new THREE.Group();
    group.add(charRoot);

    const tunicMat = new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.72 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: isGuard ? 0x1e293b : 0x334155, roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.75 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });

    // Legs (with hip pivots for smooth walking swing)
    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.28, 1.0, 0);
    const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 1.0, 8), pantsMat);
    leftLeg.position.y = -0.5;
    leftLeg.castShadow = true;
    leftLegPivot.add(leftLeg);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.28, 1.0, 0);
    const rightLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 1.0, 8), pantsMat);
    rightLeg.position.y = -0.5;
    rightLeg.castShadow = true;
    rightLegPivot.add(rightLeg);
    charRoot.add(leftLegPivot, rightLegPivot);

    // Torso tunic
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 1.35, 10), tunicMat);
    torso.position.y = 1.65;
    torso.castShadow = true;
    charRoot.add(torso);

    // Arms (with shoulder pivots)
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.62, 2.15, 0);
    const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 1.05, 8), tunicMat);
    leftArm.position.y = -0.48;
    leftArm.castShadow = true;
    leftArmPivot.add(leftArm);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.62, 2.15, 0);
    const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 1.05, 8), tunicMat);
    rightArm.position.y = -0.48;
    rightArm.castShadow = true;
    rightArmPivot.add(rightArm);
    charRoot.add(leftArmPivot, rightArmPivot);

    // Head + Eyes
    const head = new THREE.Group();
    head.position.y = 2.78;
    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 10), skinMat);
    headSphere.castShadow = true;
    head.add(headSphere);

    const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), eyeMat);
    leftEye.position.set(-0.17, 0.06, 0.43);
    const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), eyeMat);
    rightEye.position.set(0.17, 0.06, 0.43);
    head.add(leftEye, rightEye);

    if (isGuard) {
      // Gold crested helmet + shield
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.72 });
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.53, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), goldMat);
      helm.position.y = 0.06;
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.35, 0.72), new THREE.MeshStandardMaterial({ color: 0xdc2626 }));
      crest.position.set(0, 0.56, 0);
      head.add(helm, crest);

      // 3D Kite Shield on left arm
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.7), goldMat);
      shield.position.set(-0.22, -0.5, 0.25);
      leftArmPivot.add(shield);
    } else {
      const hairCol = new THREE.Color(being.hair_color || "#1e293b");
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.52, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: hairCol, roughness: 0.85 })
      );
      hair.position.y = 0.06;
      head.add(hair);
    }
    charRoot.add(head);

    // Transport container (horse / bicycle / steam / airship)
    const transportGroup = new THREE.Group();
    group.add(transportGroup);

    const label = makeLabelSprite(
      isGuard ? `🛡️ ${being.name}` : being.name,
      isGuard ? "rgba(30,58,138,0.9)" : "rgba(15,23,42,0.82)",
      isGuard ? "#fde047" : "#f8fafc"
    );
    label.position.y = 4.4;
    group.add(label);

    group.userData.parts = {
      charRoot,
      torso,
      head,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      transportGroup,
      label,
      currentTransport: "foot",
      walkCycle: Math.random() * Math.PI * 2,
      idlePhase: Math.random() * Math.PI * 2,
    };
    this._syncBeingTransport(group, being.transport || "foot");
    return group;
  }

  _syncBeingTransport(group, transport) {
    const parts = group.userData.parts;
    if (!parts) return;
    const tr = transport || "foot";
    if (parts.currentTransport === tr) return;
    parts.currentTransport = tr;

    const tg = parts.transportGroup;
    while (tg.children.length) tg.remove(tg.children[0]);
    parts.charRoot.position.y = 0;
    parts.label.position.y = 4.4;

    if (tr === "horse") {
      const mount = this._buildHorseModel(0x7c2d12, 1.05);
      tg.add(mount);
      parts.charRoot.position.y = 1.35;
      parts.label.position.y = 5.6;
    } else if (tr === "bicycle") {
      const frameMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.5, roughness: 0.4 });
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
      const wGeo = new THREE.TorusGeometry(0.55, 0.08, 8, 16);
      const wFront = new THREE.Mesh(wGeo, wheelMat);
      wFront.rotation.y = Math.PI / 2;
      wFront.position.set(0, 0.58, 0.85);
      const wBack = new THREE.Mesh(wGeo, wheelMat);
      wBack.rotation.y = Math.PI / 2;
      wBack.position.set(0, 0.58, -0.85);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 1.75), frameMat);
      bar.position.set(0, 1.05, 0);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.1, 0.1), frameMat);
      handle.position.set(0, 1.48, 0.72);
      tg.add(wFront, wBack, bar, handle);
      parts.charRoot.position.y = 0.65;
      parts.label.position.y = 5.0;
    } else if (tr === "steam") {
      const ironMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.4 });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.7, roughness: 0.35 });
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 2.8), ironMat);
      chassis.position.y = 0.85;
      chassis.castShadow = true;
      const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.6, 12), brassMat);
      boiler.rotation.x = Math.PI / 2;
      boiler.position.set(0, 1.4, 0.6);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.1, 8), ironMat);
      stack.position.set(0, 2.2, 1.1);
      tg.add(chassis, boiler, stack);
      for (const sx of [-0.95, 0.95]) {
        for (const sz of [-0.9, 0.9]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.18, 10), brassMat);
          wh.rotation.z = Math.PI / 2;
          wh.position.set(sx, 0.45, sz);
          tg.add(wh);
        }
      }
      parts.charRoot.position.y = 1.25;
      parts.label.position.y = 5.6;
    } else if (tr === "airship") {
      const balloonMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
      const accentMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
      const balloon = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 12), balloonMat);
      balloon.scale.set(1.0, 0.85, 2.1);
      balloon.position.set(0, 6.2, 0);
      balloon.castShadow = true;
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.14, 8, 18), accentMat);
      band.position.set(0, 6.2, 0);
      const gondola = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 2.2), woodMat);
      gondola.position.set(0, 2.0, 0);
      tg.add(balloon, band, gondola);
      parts.charRoot.position.y = 2.2;
      parts.label.position.y = 8.4;
    }
  }

  _buildHorseModel(colorHex = 0x92400e, scale = 1.0) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.82 });
    const maneMat = new THREE.MeshStandardMaterial({ color: 0x29170b, roughness: 0.9 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95 * scale, 0.9 * scale, 2.1 * scale), mat);
    body.position.y = 1.25 * scale;
    body.castShadow = true;
    g.add(body);

    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.45 * scale, 1.05 * scale, 0.5 * scale), mat);
    neck.position.set(0, 1.85 * scale, 0.95 * scale);
    neck.rotation.x = 0.45;
    g.add(neck);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42 * scale, 0.44 * scale, 0.9 * scale), mat);
    head.position.set(0, 2.25 * scale, 1.38 * scale);
    head.rotation.x = 0.25;
    g.add(head);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18 * scale, 0.95 * scale, 0.18 * scale), maneMat);
    tail.position.set(0, 1.1 * scale, -1.15 * scale);
    tail.rotation.x = -0.35;
    g.add(tail);

    const legs = [];
    for (const [lx, lz] of [[-0.32, 0.72], [0.32, 0.72], [-0.32, -0.72], [0.32, -0.72]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * scale, 0.1 * scale, 1.05 * scale, 6), mat);
      leg.position.set(lx * scale, 0.52 * scale, lz * scale);
      leg.castShadow = true;
      g.add(leg);
      legs.push(leg);
    }
    g.userData.legs = legs;
    return g;
  }

  _createWildlifeMesh(w) {
    const group = new THREE.Group();
    const kind = w.kind || "deer";
    group.userData.kind = kind;
    group.userData.animPhase = Math.random() * Math.PI * 2;

    if (kind === "horse") {
      const horse = this._buildHorseModel(0x92400e, 0.95);
      group.add(horse);
      group.userData.legs = horse.userData.legs;
    } else if (kind === "sheep") {
      const woolMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.95, flatShading: true });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
      for (const [ox, oy, oz, r] of [[0, 0.85, 0, 0.58], [0, 0.88, 0.38, 0.46], [0, 0.88, -0.38, 0.46], [0.32, 0.82, 0, 0.42], [-0.32, 0.82, 0, 0.42]]) {
        const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), woolMat);
        puff.position.set(ox, oy, oz);
        puff.castShadow = true;
        group.add(puff);
      }
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.48), darkMat);
      head.position.set(0, 0.98, 0.85);
      group.add(head);
      for (const [lx, lz] of [[-0.25, 0.35], [0.25, 0.35], [-0.25, -0.35], [0.25, -0.35]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.55, 6), darkMat);
        leg.position.set(lx, 0.28, lz);
        group.add(leg);
      }
    } else if (kind === "deer") {
      const furMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 });
      const antlerMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 1.55), furMat);
      body.position.y = 1.1;
      body.castShadow = true;
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.85, 0.32), furMat);
      neck.position.set(0, 1.65, 0.65);
      neck.rotation.x = 0.3;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.58), furMat);
      head.position.set(0, 2.05, 0.9);
      group.add(body, neck, head);
      // Branching antlers
      for (const side of [-1, 1]) {
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.65, 5), antlerMat);
        ant.position.set(side * 0.2, 2.42, 0.82);
        ant.rotation.z = -side * 0.42;
        group.add(ant);
      }
      for (const [lx, lz] of [[-0.22, 0.55], [0.22, 0.55], [-0.22, -0.55], [0.22, -0.55]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.95, 6), furMat);
        leg.position.set(lx, 0.48, lz);
        group.add(leg);
      }
    } else if (kind === "bear") {
      const furMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.15, 2.05), furMat);
      body.position.y = 1.05;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.76, 0.88), furMat);
      head.position.set(0, 1.38, 1.28);
      const earL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), furMat);
      earL.position.set(-0.34, 1.82, 1.2);
      const earR = earL.clone();
      earR.position.x = 0.34;
      group.add(body, head, earL, earR);
      for (const [lx, lz] of [[-0.45, 0.65], [0.45, 0.65], [-0.45, -0.65], [0.45, -0.65]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.65, 0.36), furMat);
        leg.position.set(lx, 0.33, lz);
        group.add(leg);
      }
    } else if (kind === "fox" || kind === "wolf") {
      const isFox = kind === "fox";
      const furMat = new THREE.MeshStandardMaterial({ color: isFox ? 0xea580c : 0x64748b, roughness: 0.85 });
      const tipMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.52, 1.28), furMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.55), furMat);
      head.position.set(0, 0.92, 0.82);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 6), furMat);
      tail.rotation.x = -1.25;
      tail.position.set(0, 0.72, -1.0);
      group.add(body, head, tail);
      if (isFox) {
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), tipMat);
        tip.position.set(0, 0.84, -1.42);
        group.add(tip);
      }
      for (const [lx, lz] of [[-0.2, 0.45], [0.2, 0.45], [-0.2, -0.45], [0.2, -0.45]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.5, 6), furMat);
        leg.position.set(lx, 0.25, lz);
        group.add(leg);
      }
    } else if (kind === "rabbit") {
      const furMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), furMat);
      body.scale.set(0.9, 0.85, 1.25);
      body.position.y = 0.3;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), furMat);
      head.position.set(0, 0.52, 0.28);
      const earL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.1), furMat);
      earL.position.set(-0.1, 0.84, 0.24);
      const earR = earL.clone();
      earR.position.x = 0.1;
      group.add(body, head, earL, earR);
    } else if (kind === "duck") {
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.75 });
      const beakMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.7 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), bodyMat);
      body.scale.set(0.9, 0.72, 1.35);
      body.position.y = 0.26;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), bodyMat);
      head.position.set(0, 0.58, 0.36);
      const beak = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.24), beakMat);
      beak.position.set(0, 0.54, 0.58);
      group.add(body, head, beak);
    } else if (kind === "bird") {
      const birdMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.75, 6), birdMat);
      body.rotation.x = Math.PI / 2;
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.28), birdMat);
      wingL.position.set(-0.38, 0, 0);
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.28), birdMat);
      wingR.position.set(0.38, 0, 0);
      const birdRoot = new THREE.Group();
      birdRoot.position.y = 10.5;
      birdRoot.add(body, wingL, wingR);
      group.add(birdRoot);
      group.userData.wings = [wingL, wingR];
      group.userData.birdRoot = birdRoot;
    } else {
      // fish or fallback
      const fishMat = new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.4 });
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.75, 6), fishMat);
      body.rotation.x = Math.PI / 2;
      body.position.y = 0.18;
      group.add(body);
    }

    return group;
  }

  _updateAtmosphere(snapshot) {
    const hour = Number(snapshot.hour ?? 12);
    const weatherKey = normalizeWeather(snapshot.weather);
    const season = String(snapshot.civilization?.season || "Primavera").toLowerCase();
    const isWinter = season.includes("invierno");

    // Continuous day/night factor: 0 = full day, 1 = full night
    let nightFactor = 0;
    if (hour < 5.5 || hour >= 20.5) {
      nightFactor = 1;
    } else if (hour < 8.0) {
      nightFactor = 1 - smoothstep(5.5, 8.0, hour);
    } else if (hour >= 17.5) {
      nightFactor = smoothstep(17.5, 20.5, hour);
    }

    // Golden-hour dusk/dawn warmth peak
    const dawnGlow = Math.exp(-Math.pow((hour - 6.8) / 1.3, 2));
    const duskGlow = Math.exp(-Math.pow((hour - 18.6) / 1.3, 2));
    const duskFactor = Math.min(1, dawnGlow + duskGlow);

    const daySky = new THREE.Color(weatherKey === "storm" ? 0x334155 : weatherKey === "rain" ? 0x64748b : 0x7dd3fc);
    const duskSky = new THREE.Color(0xe07a5f);
    const nightSky = new THREE.Color(0x091026);

    const skyCol = daySky.clone().lerp(duskSky, duskFactor * 0.72).lerp(nightSky, nightFactor);
    if (this.lightningFlash > 0.05) {
      skyCol.lerp(new THREE.Color(0xe0f2fe), Math.min(0.65, this.lightningFlash));
    }

    this.scene.background.copy(skyCol);
    this.scene.fog.color.copy(skyCol);
    this.scene.fog.density = weatherKey === "storm" ? 0.0072 : weatherKey === "rain" ? 0.0056 : 0.0036;

    // Sun & Moon smooth orbital arc
    const sunAngle = ((hour - 6) / 12) * Math.PI; // 0 at 6am, PI/2 at noon, PI at 6pm
    const centerX = (snapshot.world_width || 1200) * WORLD_TO_3D * 0.5;
    const centerZ = (snapshot.world_height || 800) * WORLD_TO_3D * 0.5;
    const skyRad = 240;

    const sunX = centerX + Math.cos(sunAngle) * skyRad;
    const sunY = Math.sin(sunAngle) * skyRad;
    const sunZ = centerZ - 75;

    if (this.sunMesh) {
      this.sunMesh.position.set(sunX, sunY, sunZ);
      this.sunMesh.visible = sunY > -18;
    }

    const moonAngle = sunAngle + Math.PI;
    const moonX = centerX + Math.cos(moonAngle) * skyRad;
    const moonY = Math.sin(moonAngle) * skyRad;
    const moonZ = centerZ - 65;
    if (this.moonMesh) {
      this.moonMesh.position.set(moonX, moonY, moonZ);
      this.moonMesh.visible = moonY > -15;
    }

    // Directional light follows sun by day, moon by night (anchored around player for crisp shadows)
    const activeDirX = nightFactor < 0.7 ? Math.cos(sunAngle) : Math.cos(moonAngle);
    const activeDirY = Math.max(0.28, nightFactor < 0.7 ? Math.sin(sunAngle) : Math.sin(moonAngle));
    this._sunDirX = activeDirX;
    this._sunDirY = activeDirY;
    const player3X = this.px * WORLD_TO_3D;
    const player3Z = this.py * WORLD_TO_3D;

    this.sunLight.position.set(player3X + activeDirX * 110, activeDirY * 130, player3Z - 55);
    this.sunLight.target.position.set(player3X, 0, player3Z);
    this.sunLight.target.updateMatrixWorld();

    const sunLightColor = new THREE.Color(0xfffbeb)
      .lerp(new THREE.Color(0xff9e64), duskFactor * 0.7)
      .lerp(new THREE.Color(0x93c5fd), nightFactor);
    this.sunLight.color.copy(sunLightColor);
    const weatherDim = weatherKey === "storm" ? 0.52 : weatherKey === "rain" ? 0.72 : 1.0;
    this.sunLight.intensity = lerp(1.42, 0.34, nightFactor) * weatherDim + this.lightningFlash * 1.4;

    this.hemiLight.intensity = lerp(0.78, 0.28, nightFactor) * weatherDim;
    this.hemiLight.color.setHex(nightFactor > 0.6 ? 0x1e3a8a : duskFactor > 0.4 ? 0xfdba74 : 0xbae6fd);
    this.ambientLight.intensity = lerp(0.24, 0.14, nightFactor);

    // Stars visibility
    if (this.starsPoints) {
      this.starsPoints.material.opacity = Math.max(0, (nightFactor - 0.35) / 0.65) * 0.9;
    }

    // Emissive house windows & street lanterns at night
    const lampGlow = smoothstep(0.22, 0.82, nightFactor);
    for (const mat of this.nightWindowMats) {
      mat.emissiveIntensity = lerp(0.08, 1.65, lampGlow);
    }
    for (const spr of this.nightLanternGlows) {
      spr.material.opacity = lerp(0.06, 0.85, lampGlow);
    }
    for (const pt of this.nightLanternLights) {
      pt.intensity = lampGlow * 14.0;
    }

    // Weather mode (rain/storm or winter snow)
    if (weatherKey === "storm") {
      this.weatherMode = "storm";
    } else if (weatherKey === "rain") {
      this.weatherMode = "rain";
    } else if (isWinter || weatherKey === "snow") {
      this.weatherMode = "snow";
    } else {
      this.weatherMode = "none";
    }

    if (this.weatherPoints) {
      this.weatherPoints.visible = this.weatherMode !== "none";
      if (this.weatherMode === "snow") {
        this.weatherPoints.material.color.setHex(0xffffff);
        this.weatherPoints.material.size = 0.58;
        this.weatherPoints.material.opacity = 0.85;
      } else if (this.weatherMode === "storm") {
        this.weatherPoints.material.color.setHex(0xbae6fd);
        this.weatherPoints.material.size = 0.42;
        this.weatherPoints.material.opacity = 0.78;
      } else if (this.weatherMode === "rain") {
        this.weatherPoints.material.color.setHex(0xe0f2fe);
        this.weatherPoints.material.size = 0.34;
        this.weatherPoints.material.opacity = 0.62;
      }
    }
  }

  updateSnapshot(snapshot) {
    if (!snapshot) return;
    this.snapshot = snapshot;
    if (!this.active || !this.scene) return;

    this._rebuildStaticWorld();
    this._updateAtmosphere(snapshot);

    // Sync jailed / arrested state from server
    const v = snapshot.visitor;
    if (v?.status === "arrestado") {
      this.jailed = true;
      this.px = v.x ?? 495;
      this.py = v.y ?? 310;
    } else {
      this.jailed = false;
    }

    // Sync 3D beings
    const seenBeings = new Set();
    for (const b of snapshot.beings || []) {
      if (b.alive === false) continue;
      seenBeings.add(b.id);
      let mesh = this.beingMeshes.get(b.id);
      if (!mesh) {
        mesh = this._createBeingMesh(b);
        mesh.position.set((b.x ?? 600) * WORLD_TO_3D, 0, (b.y ?? 400) * WORLD_TO_3D);
        this.scene.add(mesh);
        this.beingMeshes.set(b.id, mesh);
      } else {
        this._syncBeingTransport(mesh, b.transport || "foot");
      }
      mesh.userData.targetX = (b.x ?? 600) * WORLD_TO_3D;
      mesh.userData.targetZ = (b.y ?? 400) * WORLD_TO_3D;
      mesh.userData.being = b;
    }
    for (const [id, mesh] of this.beingMeshes.entries()) {
      if (!seenBeings.has(id)) {
        this.scene.remove(mesh);
        this.beingMeshes.delete(id);
      }
    }

    // Sync 3D wildlife
    const seenWild = new Set();
    for (const w of snapshot.civilization?.ecosystem?.wildlife || []) {
      seenWild.add(w.id);
      let mesh = this.wildlifeMeshes.get(w.id);
      if (!mesh) {
        mesh = this._createWildlifeMesh(w);
        mesh.position.set((w.x ?? 600) * WORLD_TO_3D, 0, (w.y ?? 400) * WORLD_TO_3D);
        this.scene.add(mesh);
        this.wildlifeMeshes.set(w.id, mesh);
      }
      mesh.userData.targetX = (w.x ?? 600) * WORLD_TO_3D;
      mesh.userData.targetZ = (w.y ?? 400) * WORLD_TO_3D;
    }
    for (const [id, mesh] of this.wildlifeMeshes.entries()) {
      if (!seenWild.has(id)) {
        this.scene.remove(mesh);
        this.wildlifeMeshes.delete(id);
      }
    }
  }

  _animateEnvironment(dt) {
    const t = this.elapsed;

    // 1. Drifting 3D clouds
    const w3 = (this.snapshot?.world_width || 1200) * WORLD_TO_3D;
    for (const c of this.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > w3 + 45) c.position.x = -45;
    }

    // 2. Twinkling stars subtle rotation
    if (this.starsPoints && this.starsPoints.material.opacity > 0.02) {
      this.starsPoints.rotation.y = t * 0.008;
      this.starsPoints.material.size = 2.0 + Math.sin(t * 3.1) * 0.35;
    }

    // 3. Shimmering water roughness pulse
    for (const wm of this.waterMaterials) {
      wm.roughness = 0.14 + Math.sin(t * 2.2) * 0.04;
    }

    // 4. Waving Ayuntamiento flags
    for (const f of this.wavingFlags) {
      const pos = f.mesh.geometry.attributes.position;
      const base = f.basePositions;
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3];
        const wave = Math.sin(t * 5.2 - bx * 2.0) * 0.18 * ((bx + 1.6) / 3.2);
        pos.setZ(i, wave);
      }
      pos.needsUpdate = true;
    }

    // 5. Gentle crop breeze sway
    for (const cg of this.swayingCrops) {
      cg.rotation.z = Math.sin(t * 1.9) * 0.035;
    }

    // 6. Animated Plaza fountain water jets
    for (const jet of this.fountainJets) {
      const p = (t * 0.95 + jet.phase) % 1;
      const r = p * jet.radius;
      const arcY = jet.baseY + Math.sin(p * Math.PI) * 2.1 - p * 3.2;
      jet.mesh.position.set(
        jet.cx + Math.cos(jet.angle) * r,
        Math.max(1.2, arcY),
        jet.cz + Math.sin(jet.angle) * r
      );
    }

    // 7. Weather particles (Rain / Storm / Snow centered on player)
    if (this.weatherPoints && this.weatherPoints.visible) {
      const p3x = this.px * WORLD_TO_3D;
      const p3z = this.py * WORLD_TO_3D;
      const pos = this.weatherPoints.geometry.attributes.position;
      const isSnow = this.weatherMode === "snow";
      const fallSpeed = this.weatherMode === "storm" ? 36 : this.weatherMode === "rain" ? 26 : 3.8;

      for (let i = 0; i < this.weatherData.length; i++) {
        const d = this.weatherData[i];
        d.y -= fallSpeed * d.speed * dt;
        if (isSnow) {
          d.x += Math.sin(t * 1.5 + d.phase) * 1.8 * dt;
          d.z += Math.cos(t * 1.2 + d.phase) * 1.4 * dt;
        } else if (this.weatherMode === "storm") {
          d.x += 5.0 * dt;
        }
        if (d.y < 0.2) {
          d.y = 38 + Math.random() * 8;
          d.x = (Math.random() - 0.5) * 90;
          d.z = (Math.random() - 0.5) * 90;
        }
        pos.setXYZ(i, p3x + d.x, d.y, p3z + d.z);
      }
      pos.needsUpdate = true;

      // Occasional storm lightning flash
      if (this.weatherMode === "storm") {
        if (this.lightningFlash > 0) {
          this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.2);
        } else if (Math.random() < dt * 0.14) {
          this.lightningFlash = 1.0;
        }
      } else {
        this.lightningFlash = 0;
      }
    }
  }

  _loop(now) {
    if (!this.active) return;
    this.rafId = requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    // 1. Move player in first-person if not jailed & not typing in an input
    const typing = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
    let moving = false;
    let sprint = 1.0;
    if (!this.jailed && !typing) {
      let forward = 0;
      let strafe = 0;
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) forward += 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) forward -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) strafe += 1;
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) strafe -= 1;
      forward += this.touchMove.y;
      strafe += this.touchMove.x;

      if (forward !== 0 || strafe !== 0) {
        moving = true;
        sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 1.8 : 1.0;
        const speed2d = 120 * sprint; // 2D world units/sec
        const len = Math.hypot(forward, strafe);
        const nf = forward / len;
        const ns = strafe / len;
        const dx = (-Math.sin(this.yaw) * nf + Math.cos(this.yaw) * ns) * speed2d * dt;
        const dy = (-Math.cos(this.yaw) * nf - Math.sin(this.yaw) * ns) * speed2d * dt;
        const maxW = this.snapshot?.world_width || 1200;
        const maxH = this.snapshot?.world_height || 800;
        this.px = Math.max(30, Math.min(maxW - 30, this.px + dx));
        this.py = Math.max(30, Math.min(maxH - 30, this.py + dy));
      }
    }

    // Subtle First-Person Head-Bob
    if (moving) {
      this.walkPhase += dt * (sprint > 1.2 ? 11.5 : 8.2);
      this.bobAmount = lerp(this.bobAmount, 1.0, Math.min(1, dt * 10));
    } else {
      this.bobAmount = lerp(this.bobAmount, 0.0, Math.min(1, dt * 8));
    }
    const headBobOffset = Math.sin(this.walkPhase) * 0.12 * this.bobAmount;

    // 2. Smoothly interpolate & animate articulated beings
    for (const mesh of this.beingMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      const prevX = mesh.position.x;
      const prevZ = mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * Math.min(1, dt * 8);
      mesh.position.z += (tz - mesh.position.z) * Math.min(1, dt * 8);

      const vx = (mesh.position.x - prevX) / Math.max(0.001, dt);
      const vz = (mesh.position.z - prevZ) / Math.max(0.001, dt);
      const speed = Math.hypot(vx, vz);
      const parts = mesh.userData.parts;

      if (parts) {
        if (speed > 0.25) {
          const targetRot = Math.atan2(vx, vz);
          let diff = targetRot - mesh.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          mesh.rotation.y += diff * Math.min(1, dt * 9);

          parts.walkCycle += dt * Math.min(14, 5.5 + speed * 0.9);
          const swing = Math.sin(parts.walkCycle) * 0.62;
          parts.leftLegPivot.rotation.x = swing;
          parts.rightLegPivot.rotation.x = -swing;
          parts.leftArmPivot.rotation.x = -swing * 0.85;
          parts.rightArmPivot.rotation.x = swing * 0.85;
          const mountLegs = parts.transportGroup.children[0]?.userData?.legs;
          if (mountLegs) {
            mountLegs[0].rotation.x = swing * 0.8;
            mountLegs[1].rotation.x = -swing * 0.8;
            mountLegs[2].rotation.x = -swing * 0.8;
            mountLegs[3].rotation.x = swing * 0.8;
          }
        } else {
          parts.leftLegPivot.rotation.x *= Math.max(0, 1 - dt * 10);
          parts.rightLegPivot.rotation.x *= Math.max(0, 1 - dt * 10);
          parts.leftArmPivot.rotation.x *= Math.max(0, 1 - dt * 10);
          parts.rightArmPivot.rotation.x *= Math.max(0, 1 - dt * 10);
          // Subtle idle breathing
          const breath = Math.sin(this.elapsed * 2.4 + parts.idlePhase) * 0.025;
          parts.torso.scale.y = 1.0 + breath;
          parts.head.position.y = 2.78 + breath * 1.4;
        }
      }
    }

    // 3. Smoothly interpolate & animate wildlife
    for (const mesh of this.wildlifeMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      const prevX = mesh.position.x;
      const prevZ = mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * Math.min(1, dt * 6);
      mesh.position.z += (tz - mesh.position.z) * Math.min(1, dt * 6);

      const vx = (mesh.position.x - prevX) / Math.max(0.001, dt);
      const vz = (mesh.position.z - prevZ) / Math.max(0.001, dt);
      const speed = Math.hypot(vx, vz);
      if (speed > 0.15) {
        const targetRot = Math.atan2(vx, vz);
        let diff = targetRot - mesh.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        mesh.rotation.y += diff * Math.min(1, dt * 7);
      }

      const kind = mesh.userData.kind;
      const ph = this.elapsed * 6.0 + (mesh.userData.animPhase || 0);
      if (kind === "bird" && mesh.userData.wings) {
        const flap = Math.sin(this.elapsed * 11.0 + mesh.userData.animPhase) * 0.65;
        mesh.userData.wings[0].rotation.z = flap;
        mesh.userData.wings[1].rotation.z = -flap;
        if (mesh.userData.birdRoot) {
          mesh.userData.birdRoot.position.y = 10.5 + Math.sin(this.elapsed * 2.2 + mesh.userData.animPhase) * 0.8;
        }
      } else if (kind === "rabbit" && speed > 0.15) {
        mesh.position.y = Math.abs(Math.sin(ph * 1.4)) * 0.48;
      } else if (kind === "duck") {
        mesh.position.y = Math.sin(this.elapsed * 3.0 + mesh.userData.animPhase) * 0.08;
      } else if (mesh.userData.legs && speed > 0.15) {
        const s = Math.sin(ph) * 0.45;
        mesh.userData.legs[0].rotation.x = s;
        mesh.userData.legs[1].rotation.x = -s;
        mesh.userData.legs[2].rotation.x = -s;
        mesh.userData.legs[3].rotation.x = s;
      }
    }

    // 4. Animate sky, water, flags, crops, fountain, weather
    this._animateEnvironment(dt);

    // Keep shadow frustum smoothly following the player
    if (this.sunLight && this.snapshot) {
      const player3X = this.px * WORLD_TO_3D;
      const player3Z = this.py * WORLD_TO_3D;
      this.sunLight.position.set(player3X + this._sunDirX * 110, this._sunDirY * 130, player3Z - 55);
      this.sunLight.target.position.set(player3X, 0, player3Z);
      this.sunLight.target.updateMatrixWorld();
    }

    // 5. Position camera with subtle head-bob
    this.camera.position.set(this.px * WORLD_TO_3D, EYE_HEIGHT + headBobOffset, this.py * WORLD_TO_3D);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // 6. Find nearest living being within interaction range (< 85 world units)
    let best = null;
    let bestDist = 85;
    for (const mesh of this.beingMeshes.values()) {
      const b = mesh.userData.being;
      if (!b || b.alive === false) continue;
      const d = Math.hypot((b.x ?? 0) - this.px, (b.y ?? 0) - this.py);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if ((best?.id || null) !== (this.nearestBeing?.id || null)) {
      this.nearestBeing = best;
      this.callbacks.onNearestChange?.(best);
    }

    // 7. Sync visitor coordinates to backend every 450ms so Guards & beings see you live
    if (now - this.lastSyncAt > 450) {
      this.lastSyncAt = now;
      this.callbacks.onSyncPos?.(this.px, this.py);
    }

    this.renderer.render(this.scene, this.camera);
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (!this.active) return;
      const typing = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
      if (typing) return;
      this.keys.add(e.code);
      if (e.code === "KeyE" && this.nearestBeing) {
        if (document.pointerLockElement) document.exitPointerLock?.();
        this.callbacks.onInteract?.("talk", this.nearestBeing);
      } else if (e.code === "KeyG" && this.nearestBeing) {
        this.callbacks.onInteract?.("gift", this.nearestBeing);
      } else if (e.code === "KeyF" && this.nearestBeing) {
        this.callbacks.onInteract?.("harm", this.nearestBeing);
      }
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onMouseMove = (e) => {
      if (!this.active || !this.pointerLocked) return;
      this.yaw -= e.movementX * 0.0024;
      this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch - e.movementY * 0.0024));
    };
    this._onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer?.domElement;
    };
    this._onCanvasClick = () => {
      if (this.active && !this.pointerLocked && this.renderer?.domElement?.requestPointerLock) {
        this.renderer.domElement.requestPointerLock();
      }
    };
    this._onResize = () => {
      if (!this.active || !this.renderer || !this.camera) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    // Touch look on mobile (drag right side of screen)
    this._touchLook = { active: false, x: 0, y: 0 };
    this._onTouchStart = (e) => {
      if (e.touches.length === 1) {
        this._touchLook = { active: true, x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    };
    this._onTouchMove = (e) => {
      if (!this._touchLook.active || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - this._touchLook.x;
      const dy = e.touches[0].clientY - this._touchLook.y;
      this._touchLook.x = e.touches[0].clientX;
      this._touchLook.y = e.touches[0].clientY;
      this.yaw -= dx * 0.0055;
      this.pitch = Math.max(-1.0, Math.min(1.0, this.pitch - dy * 0.0045));
    };
    this._onTouchEnd = () => {
      this._touchLook.active = false;
    };

    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("mousemove", this._onMouseMove);
    window.addEventListener("resize", this._onResize);
    document.addEventListener("pointerlockchange", this._onPointerLockChange);
    this.renderer.domElement.addEventListener("click", this._onCanvasClick);
    this.renderer.domElement.addEventListener("touchstart", this._onTouchStart, { passive: true });
    this.renderer.domElement.addEventListener("touchmove", this._onTouchMove, { passive: true });
    this.renderer.domElement.addEventListener("touchend", this._onTouchEnd);
  }

  _unbindEvents() {
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    window.removeEventListener("mousemove", this._onMouseMove);
    window.removeEventListener("resize", this._onResize);
    document.removeEventListener("pointerlockchange", this._onPointerLockChange);
    this.renderer?.domElement?.removeEventListener("click", this._onCanvasClick);
    this.renderer?.domElement?.removeEventListener("touchstart", this._onTouchStart);
    this.renderer?.domElement?.removeEventListener("touchmove", this._onTouchMove);
    this.renderer?.domElement?.removeEventListener("touchend", this._onTouchEnd);
  }
}
