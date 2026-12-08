// Motor 3D en Primera Persona (Three.js) — Estética PBR Orgánica Estilizada a 60 FPS
// Preserva el API público exacto de World3DMode para Vida IA 2D

const THREE_CDNS = [
  "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
  "https://esm.sh/three@0.170.0",
  "https://unpkg.com/three@0.170.0/build/three.module.js",
];
const GLTF_LOADER_CDNS = [
  "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js",
  "https://esm.sh/three@0.170.0/examples/jsm/loaders/GLTFLoader.js",
  "https://unpkg.com/three@0.170.0/examples/jsm/loaders/GLTFLoader.js",
];

const WORLD_TO_3D = 0.25; // 4 px del mapa 2D = 1 metro en 3D (1200x800 -> 300x200 metros)
const EYE_HEIGHT = 2.6;
const WATER_Y = -0.25;

let THREE = null;

export async function preloadThree() {
  return loadThree();
}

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

// ---------- Deterministic Noise & Math Helpers ----------

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2D(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

function fbm2D(x, z) {
  let v = 0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < 3; i++) {
    v += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.48;
  }
  return v; // ~[0, 1]
}

function makeSeededRand(seedInit) {
  let seed = seedInit >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function normalizeWeather(weather) {
  const w = String(weather || "soleado").toLowerCase();
  if (w.includes("torment") || w.includes("storm")) return "storm";
  if (w.includes("lluv") || w.includes("rain")) return "rain";
  if (w.includes("niev") || w.includes("snow")) return "snow";
  return "clear";
}

// ---------- Procedural Textures & Sprites ----------

function makeLabelSprite(text, bgColor = "rgba(15,23,42,0.82)", textColor = "#f8fafc") {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(8, 10, 240, 44, 12);
  } else {
    ctx.rect(8, 10, 240, 44);
  }
  ctx.fill();
  ctx.strokeStyle = "rgba(226,232,240,0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.font = "bold 22px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(text || "").slice(0, 22), 128, 32);

  const tex = new THREE.CanvasTexture(canvas);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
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

function createTerrainDetailTextures() {
  // Neutral painterly albedo detail (multiplies with vertexColors) + bump/roughness map
  const size = 128;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext("2d");

  cctx.fillStyle = "#ecebe6";
  cctx.fillRect(0, 0, size, size);
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  const rand = makeSeededRand(202505);
  for (let i = 0; i < 90; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 14;
    const bright = rand() > 0.5;
    cctx.fillStyle = bright ? "rgba(255,255,255,0.10)" : "rgba(95,90,78,0.10)";
    bctx.fillStyle = bright ? "rgba(210,210,210,0.16)" : "rgba(55,55,55,0.16)";
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
        cctx.beginPath();
        cctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        cctx.fill();
        bctx.beginPath();
        bctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1 + rand() * 2;
    const h = 2 + rand() * 4;
    const light = rand() > 0.5;
    cctx.fillStyle = light ? "rgba(255,255,255,0.12)" : "rgba(60,55,45,0.11)";
    bctx.fillStyle = light ? "rgba(235,235,235,0.25)" : "rgba(40,40,40,0.22)";
    cctx.fillRect(x, y, w, h);
    bctx.fillRect(x, y, w, h);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(34, 24);
  if (THREE.SRGBColorSpace) map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(34, 24);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

function createCobblestoneTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#8a857a";
  ctx.fillRect(0, 0, 256, 256);

  const rand = makeSeededRand(777);
  for (let row = 0; row < 12; row++) {
    const offset = (row % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const x = col * 32 + offset;
      const y = row * 22;
      const lum = 182 + Math.floor(rand() * 40);
      const warm = Math.floor(rand() * 14);
      ctx.fillStyle = `rgb(${lum + warm},${lum + Math.floor(warm * 0.6)},${lum - 6})`;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x + 2, y + 2, 28, 18, 5);
      } else {
        ctx.rect(x + 2, y + 2, 28, 18);
      }
      ctx.fill();
      ctx.strokeStyle = "rgba(68,64,60,0.42)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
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

// ---------- Custom GLSL Shaders (Sky Dome & Animated Water) ----------

function createSkyDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x2b7de9) },
      uHorizonColor: { value: new THREE.Color(0xbce7fd) },
      uBottomColor: { value: new THREE.Color(0x8bb89f) },
      uSunColor: { value: new THREE.Color(0xfff1c1) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
      uSunsetGlow: { value: 0.0 },
      uNightFactor: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uSunsetGlow;
      uniform float uNightFactor;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        float upT = pow(clamp(h, 0.0, 1.0), 0.58);
        vec3 col = mix(uHorizonColor, uZenithColor, upT);

        // Soft ground haze below horizon
        if (h < 0.0) {
          col = mix(uHorizonColor, uBottomColor, clamp(-h * 3.5, 0.0, 1.0));
        }

        // Warm Mie-like sun scatter near horizon & sun direction
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 6.0) * (0.35 + uSunsetGlow * 0.55) * (1.0 - uNightFactor * 0.85);
        float horizonBand = exp(-abs(h) * 5.5) * uSunsetGlow * 0.45;
        col += uSunColor * (sunHalo + horizonBand * (0.35 + 0.65 * pow(sunDot, 2.0)));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createWaterShaderMaterial(isWinter) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0.0 },
      uWinter: { value: isWinter ? 1.0 : 0.0 },
      uShallowColor: { value: new THREE.Color(isWinter ? 0xbfe3ff : 0x2ec4d6) },
      uDeepColor: { value: new THREE.Color(isWinter ? 0x6ba7e0 : 0x0b5ea8) },
      uSkyColor: { value: new THREE.Color(0x9bdaf9) },
      uSunColor: { value: new THREE.Color(0xfff7d6) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, -0.4).normalize() },
      uFogColor: { value: new THREE.Color(0x9bdaf9) },
      uFogDensity: { value: 0.0036 },
    },
    vertexShader: `
      attribute float aDepth;
      uniform float uTime;
      uniform float uWinter;
      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vWave;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float amp = mix(0.055, 0.008, uWinter) * smoothstep(-0.08, 0.35, aDepth);
        float w1 = sin(worldPos.x * 0.52 + uTime * 1.65 + worldPos.z * 0.34);
        float w2 = cos(worldPos.z * 0.68 - uTime * 1.35 + worldPos.x * 0.25);
        float wave = (w1 * 0.6 + w2 * 0.4) * amp;
        worldPos.y += wave;
        vWorldPos = worldPos.xyz;
        vDepth = aDepth;
        vWave = w1 * 0.5 + w2 * 0.5;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWinter;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying float vDepth;
      varying float vWave;

      void main() {
        if (vDepth < -0.16) discard;

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // Dual-layer animated ripple normal
        float t = uTime * mix(1.0, 0.12, uWinter);
        float nx = cos(vWorldPos.x * 1.35 + t * 2.1 + sin(vWorldPos.z * 0.7) * 0.8) * 0.12
                 + sin(vWorldPos.x * 2.4 - t * 1.6 + vWorldPos.z * 1.9) * 0.07;
        float nz = sin(vWorldPos.z * 1.45 - t * 1.85 + cos(vWorldPos.x * 0.65) * 0.8) * 0.12
                 + cos(vWorldPos.z * 2.2 + t * 1.4 - vWorldPos.x * 1.7) * 0.07;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        // Depth-based water color
        float depthT = smoothstep(0.05, 1.05, vDepth);
        vec3 waterCol = mix(uShallowColor, uDeepColor, depthT);

        // Fresnel sky reflection
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        waterCol = mix(waterCol, uSkyColor, clamp(fresnel * mix(0.68, 0.45, uWinter), 0.0, 0.78));

        // Sunlit specular shimmer
        vec3 H = normalize(L + V);
        float specPow = mix(54.0, 28.0, uWinter);
        float spec = pow(max(dot(N, H), 0.0), specPow) * mix(0.85, 0.55, uWinter);
        waterCol += uSunColor * spec;

        // Animated shoreline foam / winter ice frost edge
        float foamNoise = sin(vWorldPos.x * 2.3 + uTime * 1.8) * cos(vWorldPos.z * 2.1 - uTime * 1.5);
        float shoreBand = 1.0 - smoothstep(0.0, 0.28 + foamNoise * 0.06, vDepth);
        float foamStrength = shoreBand * mix(0.75, 0.88, uWinter);
        waterCol = mix(waterCol, vec3(0.95, 0.98, 1.0), clamp(foamStrength, 0.0, 0.9));

        // Subtle crystalline facets in Winter
        if (uWinter > 0.5) {
          float frost = 0.5 + 0.5 * sin(vWorldPos.x * 3.8 + vWorldPos.z * 3.1);
          waterCol += vec3(0.07, 0.10, 0.14) * frost * 0.6;
        }

        // Exponential squared fog matching scene.fog
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = mix(0.78, 0.93, depthT);
        alpha = max(alpha, shoreBand * 0.85);
        alpha = mix(alpha, 0.94, uWinter);
        alpha *= smoothstep(-0.14, 0.04, vDepth);

        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });
}

// ---------- Optional Non-Blocking .glb Model Override Hook ----------

async function tryLoadOptionalGLBOverrides() {
  const cache = new Map();
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 1600) : null;
    const resp = await fetch("/static/assets/models/manifest.json", {
      signal: ctrl?.signal,
      cache: "no-cache",
    });
    if (timer) clearTimeout(timer);
    if (!resp.ok) return cache;
    const manifest = await resp.json();
    const entries = Object.entries(manifest || {}).filter(([, url]) => typeof url === "string" && url.endsWith(".glb"));
    if (!entries.length) return cache;

    let GLTFLoader = null;
    for (const url of GLTF_LOADER_CDNS) {
      try {
        const mod = await import(url);
        GLTFLoader = mod.GLTFLoader;
        if (GLTFLoader) break;
      } catch (_) {
        // try next CDN
      }
    }
    if (!GLTFLoader) return cache;

    const loader = new GLTFLoader();
    await Promise.all(
      entries.map(async ([key, relPath]) => {
        try {
          const fullUrl = relPath.startsWith("/") ? relPath : `/static/assets/models/${relPath}`;
          const gltf = await loader.loadAsync(fullUrl);
          if (gltf?.scene) cache.set(key, gltf.scene);
        } catch (_) {
          // Non-fatal: sculpted PBR mesh remains active
        }
      })
    );
  } catch (_) {
    // No manifest or offline: silently skip
  }
  return cache;
}

// ---------- Main World3DMode Class ----------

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
    this.velX = 0;
    this.velY = 0;
    this.yaw = Math.PI; // looking north toward plaza & town hall
    this.pitch = -0.05;
    this._heightGrid = null;
    this._heightGridW = 0;
    this._heightGridH = 0;
    this._lastShadowAnchorX = -9999;
    this._lastShadowAnchorZ = -9999;
    this._lastShadowUpdateAt = 0;
    this.keys = new Set();
    this.pointerLocked = false;
    this.touchMove = { x: 0, y: 0 };
    this.lastSyncAt = 0;
    this.lastTime = 0;
    this.elapsed = 0;
    this.walkPhase = 0;
    this.bobAmount = 0;
    this._smoothEyeY = EYE_HEIGHT + 0.5;

    // Scene groups & caches
    this.staticGroup = null;
    this.skyGroup = null;
    this.skyDome = null;
    this.skyDomeMat = null;
    this.beingMeshes = new Map();
    this.wildlifeMeshes = new Map();
    this.visitorMeshes = new Map();
    this.collectibleMeshes = new Map();
    this.visitorStructureMeshes = new Map();
    this.playerMount = "none"; // "none" | "horse" | "boat"
    this._fpHorseView = null;
    this._fpBoatView = null;
    this.selfVisitorId = callbacks.selfVisitorId || "";
    this.staticSignature = "";
    this.nearestBeing = null;
    this.nearestCollectible = null;
    this.jailed = false;

    // Terrain & bridge metadata
    this._terrainMeta = null;
    this._bridges = [];
    this._staticDisposables = [];

    // Shared reusable geometries & materials (zero-stutter)
    this.sharedGeos = null;
    this.sharedMats = null;
    this.customModels = new Map();

    // Lighting & atmosphere
    this.sunLight = null;
    this.ambientLight = null;
    this.hemiLight = null;
    this._sunDir = null;
    this._sunDirX = 0.6;
    this._sunDirY = 0.8;
    this.groundMesh = null;
    this.groundDetailTex = null;
    this.groundBumpTex = null;
    this.cobbleTex = null;

    // Sky objects
    this.sunMesh = null;
    this.moonMesh = null;
    this.starsPoints = null;
    this.clouds = [];
    this.cloudMat = null;
    this.weatherPoints = null;
    this.weatherMode = "none";
    this.weatherData = [];
    this.lightningFlash = 0;
    this.activeEpicEvent = "";
    this._sunCoreMat = null;
    this._eclipseCorona = null;
    this._meteors = [];
    this._merchantShip = null;
    this._raceBeacon = null;
    this._raceBeaconRing = null;
    this._activeRaceCheckpoint = null;
    this._minimapCanvas = null;
    this._lastMinimapAt = 0;
    this._compassCanvas = null;
    this._lastCompassAt = 0;
    this._stamina = 1.0;
    this._sprinting = false;
    this._baseFov = 70;
    this._staminaBarEl = null;
    this._staminaFillEl = null;
    this._atmoPoints = null;
    this._atmoMat = null;
    this._fireworksPoints = null;
    this._fireworksMat = null;
    this._fireworkAge = -1;
    this._fireworkQueue = [];
    this._lanternOn = false;
    this._lanternLight = null;
    this._lanternGroup = null;
    this._fps = 60;
    this._fpsFrames = 0;
    this._fpsLastAt = 0;
    this._fpsBadgeEl = null;
    this._qualityLevel = "medium";
    this._playerPetKind = "none";
    this._playerPetGroup = null;
    this._relicMesh = null;
    this._relicOrb = null;
    this._relicRing = null;
    this._touchSprint = false;
    this._jumpOffset = 0;
    this._jumpVel = 0;
    this._thirdPerson = false;
    this._camDist = 0.0;
    this._localAvatar = null;
    this._localCosmetic = "none";
    this._windmillBlades = null;
    this._lighthouseBeam = null;

    // Dynamic world elements (animated each frame)
    this.waterShaderMats = [];
    this.nightWindowMats = [];
    this.nightLanternGlows = [];
    this.nightLanternLights = [];
    this.wavingFlags = [];
    this.windUniforms = [];
    this.fountainJets = [];
  }

  async start(initialSnapshot) {
    await loadThree();
    this.snapshot = initialSnapshot;
    const v = initialSnapshot?.visitor;
    this.px = v?.x || 600;
    this.py = v?.y || 445;
    this.active = true;

    this._initSharedResources();
    this._initScene();
    this._bindEvents();
    this.updateSnapshot(initialSnapshot);

    // Initialize smooth eye height cleanly to terrain
    this._smoothEyeY = this.getWalkableHeight(this.px, this.py) + EYE_HEIGHT;

    // Opt-in only .glb override check (avoids 10+ 404 requests slowing down 3D entry)
    if (window.ENABLE_GLB_MODELS === true) {
      tryLoadOptionalGLBOverrides().then((loaded) => {
        if (loaded && loaded.size > 0 && this.active) {
          this.customModels = loaded;
        }
      });
    }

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
    this._disposeStaticWorld();
    this._disposeSharedResources();

    if (this.groundDetailTex) {
      this.groundDetailTex.dispose();
      this.groundDetailTex = null;
    }
    if (this.groundBumpTex) {
      this.groundBumpTex.dispose();
      this.groundBumpTex = null;
    }
    if (this.cobbleTex) {
      this.cobbleTex.dispose();
      this.cobbleTex = null;
    }
    if (this.skyDomeMat) {
      this.skyDomeMat.dispose();
      this.skyDomeMat = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement?.remove();
      this.renderer = null;
    }
    this.beingMeshes.clear();
    this.wildlifeMeshes.clear();
    for (const mesh of this.visitorMeshes.values()) {
      const spr = mesh.userData.bubbleSprite;
      if (spr?.material?.map) spr.material.map.dispose();
      spr?.material?.dispose?.();
    }
    this.visitorMeshes.clear();
    this.collectibleMeshes.clear();
    for (const mesh of this.visitorStructureMeshes.values()) {
      const spr = mesh.userData.labelSprite;
      if (spr?.material?.map) spr.material.map.dispose();
      spr?.material?.dispose?.();
    }
    this.visitorStructureMeshes.clear();
    this.playerMount = "none";
    this._fpHorseView = null;
    this._fpBoatView = null;
    this.nearestBeing = null;
    this.nearestCollectible = null;
    this.clouds = [];
    this.weatherPoints = null;
    this.weatherData = [];
    this.activeEpicEvent = "";
    this._sunCoreMat = null;
    this._eclipseCorona = null;
    this._meteors = [];
    this._merchantShip = null;
    this._raceBeacon = null;
    this._raceBeaconRing = null;
    this._activeRaceCheckpoint = null;
    this._minimapCanvas = null;
    if (this._atmoPoints) {
      this._atmoPoints.geometry?.dispose?.();
      this._atmoPoints = null;
    }
    if (this._atmoMat) {
      this._atmoMat.dispose();
      this._atmoMat = null;
    }
    if (this._fireworksPoints) {
      this._fireworksPoints.geometry?.dispose?.();
      this._fireworksPoints = null;
    }
    if (this._fireworksMat) {
      this._fireworksMat.dispose();
      this._fireworksMat = null;
    }
    this._fireworkAge = -1;
    this._fireworkQueue = [];
    this._compassCanvas = null;
    this._staminaBarEl = null;
    this._staminaFillEl = null;
    this._lanternOn = false;
    this._lanternLight = null;
    this._lanternGroup = null;
    this._fpsBadgeEl = null;
    this._playerPetKind = "none";
    this._playerPetGroup = null;
    this._relicMesh = null;
    this._relicOrb = null;
    this._relicRing = null;
    this._touchSprint = false;
    this._jumpOffset = 0;
    this._jumpVel = 0;
    this._thirdPerson = false;
    this._camDist = 0.0;
    this._localAvatar = null;
    this.staticSignature = "";
    this._terrainMeta = null;
    this._bridges = [];
  }

  _getTargetPixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    if (this._qualityLevel === "turbo") return 0.75;
    if (this._qualityLevel === "medium") return 1.0;
    return Math.min(dpr, 1.5);
  }

  setQuality(level) {
    const q = level === "turbo" || level === "medium" ? level : "high";
    this._qualityLevel = q;
    if (!this.renderer) return;
    this.renderer.setPixelRatio(this._getTargetPixelRatio());
    const shadowsOn = q !== "turbo";
    this.renderer.shadowMap.enabled = shadowsOn;
    if (this.sunLight) this.sunLight.castShadow = shadowsOn;
    if (shadowsOn) this.renderer.shadowMap.needsUpdate = true;
  }

  setFpsElement(el) {
    this._fpsBadgeEl = el || null;
  }

  toggleLantern() {
    this._lanternOn = !this._lanternOn;
    if (this._lanternGroup) this._lanternGroup.visible = this._lanternOn;
    if (this._lanternLight) this._lanternLight.intensity = this._lanternOn ? 2.2 : 0;
    return this._lanternOn;
  }

  isLanternOn() {
    return this._lanternOn;
  }

  getNearestLivingBeing(maxDist = 65) {
    let best = null;
    let bestDist = maxDist;
    for (const mesh of this.beingMeshes.values()) {
      const b = mesh.userData.being;
      if (!b || b.alive === false) continue;
      const d = Math.hypot((b.x ?? 0) - this.px, (b.y ?? 0) - this.py);
      if (d < bestDist) {
        bestDist = d;
        best = { id: b.id, name: b.name, role: b.role || "Habitante", dist: d };
      }
    }
    return best;
  }

  _initSharedResources() {
    if (this.sharedGeos) return;
    this._sunDir = new THREE.Vector3(0.45, 0.78, -0.4).normalize();

    this.sharedGeos = {
      // Organic character & animal primitives
      capsuleTorso: new THREE.CapsuleGeometry(0.42, 0.62, 6, 12),
      capsuleLimb: new THREE.CapsuleGeometry(0.13, 0.68, 5, 8),
      capsuleLeg: new THREE.CapsuleGeometry(0.15, 0.68, 5, 8),
      headSphere: new THREE.SphereGeometry(0.46, 14, 12),
      eyeSphere: new THREE.SphereGeometry(0.062, 8, 6),
      eyeCatch: new THREE.SphereGeometry(0.022, 6, 6),
      cloakSkirt: new THREE.CylinderGeometry(0.42, 0.56, 0.62, 12),
      hairCap: new THREE.SphereGeometry(0.50, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      helmCap: new THREE.SphereGeometry(0.52, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.60),
      // Instanced environment geometries
      trunk: new THREE.CylinderGeometry(0.32, 0.62, 3.8, 7),
      foliageLobe: new THREE.IcosahedronGeometry(1.0, 1),
      pineTier: new THREE.ConeGeometry(1.0, 1.5, 7),
      rock: new THREE.DodecahedronGeometry(1.0, 1),
      grassBlade: new THREE.ConeGeometry(0.22, 0.95, 4),
      flowerHead: new THREE.SphereGeometry(0.16, 6, 5),
      fencePost: new THREE.CylinderGeometry(0.11, 0.13, 1.25, 6),
      cropStalk: new THREE.CylinderGeometry(0.05, 0.08, 1.45, 5),
      cropHead: new THREE.CapsuleGeometry(0.11, 0.28, 4, 6),
      // Common architectural & wildlife shapes
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      unitCyl: new THREE.CylinderGeometry(1, 1, 1, 12),
      unitSphere: new THREE.SphereGeometry(1, 12, 10),
      lowSphere: new THREE.SphereGeometry(1, 9, 8),
      capsuleBody: new THREE.CapsuleGeometry(0.45, 0.95, 6, 10),
      barrel: new THREE.CylinderGeometry(0.44, 0.42, 1.15, 10),
      dropSphere: new THREE.SphereGeometry(0.16, 6, 6),
      wheelTorus: new THREE.TorusGeometry(0.55, 0.08, 8, 16),
      // Collectibles & Visitor Cosmetics (shared, zero per-frame allocations)
      ringHalo: new THREE.TorusGeometry(0.95, 0.06, 8, 22),
      hatBrim: new THREE.CylinderGeometry(0.92, 0.96, 0.08, 16),
      hatCrown: new THREE.ConeGeometry(0.54, 0.62, 12),
      capePlane: new THREE.BoxGeometry(0.95, 1.45, 0.08),
      visitorBody: new THREE.CapsuleGeometry(0.62, 1.35, 6, 12),
      visitorHead: new THREE.SphereGeometry(0.55, 14, 12),
      adminCrown: new THREE.ConeGeometry(0.45, 0.55, 6),
    };

    // Shift grass & crop geometries so their origin sits at ground level (y = 0)
    this.sharedGeos.trunk.translate(0, 1.9, 0);
    this.sharedGeos.grassBlade.translate(0, 0.45, 0);
    this.sharedGeos.fencePost.translate(0, 0.62, 0);
    this.sharedGeos.cropStalk.translate(0, 0.72, 0);
    this.sharedGeos.cropHead.translate(0, 1.48, 0);

    // Reusable PBR materials
    this.sharedMats = {
      stone: new THREE.MeshStandardMaterial({ color: 0x7c8794, roughness: 0.92, metalness: 0.02 }),
      marble: new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.72, metalness: 0.04 }),
      stoneLight: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.84 }),
      plasterWarm: new THREE.MeshStandardMaterial({ color: 0xf3e8d6, roughness: 0.88 }),
      plasterWhite: new THREE.MeshStandardMaterial({ color: 0xfafaf9, roughness: 0.82 }),
      timber: new THREE.MeshStandardMaterial({ color: 0x5c361b, roughness: 0.90 }),
      woodDeck: new THREE.MeshStandardMaterial({ color: 0x8a5420, roughness: 0.86 }),
      woodDark: new THREE.MeshStandardMaterial({ color: 0x45220c, roughness: 0.90 }),
      brick: new THREE.MeshStandardMaterial({ color: 0x9b2c2c, roughness: 0.90 }),
      iron: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52, metalness: 0.68 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xf5b921, roughness: 0.30, metalness: 0.74 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xd98a1e, roughness: 0.35, metalness: 0.70 }),
      redCross: new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.48 }),
      skyRoof: new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.68 }),
      civicRoof: new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.66 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xfcd9a8, roughness: 0.76 }),
      pantsDark: new THREE.MeshStandardMaterial({ color: 0x2c384a, roughness: 0.86 }),
      pantsGuard: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82 }),
      eyeDark: new THREE.MeshBasicMaterial({ color: 0x0f172a }),
      eyeWhite: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      crestRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55 }),
      // Wildlife shared materials
      horseFur: new THREE.MeshStandardMaterial({ color: 0x8c441c, roughness: 0.82 }),
      horseMount: new THREE.MeshStandardMaterial({ color: 0x7a3416, roughness: 0.80 }),
      maneDark: new THREE.MeshStandardMaterial({ color: 0x2a180c, roughness: 0.92 }),
      woolWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.96 }),
      deerFur: new THREE.MeshStandardMaterial({ color: 0xb66224, roughness: 0.86 }),
      antler: new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.88 }),
      bearFur: new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.92 }),
      foxFur: new THREE.MeshStandardMaterial({ color: 0xe8611a, roughness: 0.84 }),
      wolfFur: new THREE.MeshStandardMaterial({ color: 0x6b7a8c, roughness: 0.86 }),
      rabbitFur: new THREE.MeshStandardMaterial({ color: 0xe8edf3, roughness: 0.90 }),
      duckBody: new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.72 }),
      duckHead: new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.65 }),
      beakOrange: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65 }),
      birdWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.70 }),
      fishOrange: new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.35, metalness: 0.15 }),
      bikeFrame: new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.5, roughness: 0.4 }),
      balloonCream: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.62 }),
      jetDrop: new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85 }),
      // Collectibles & Cosmetics shared materials
      herbGlow: new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.65, roughness: 0.48 }),
      herbRing: new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.72 }),
      fishGold: new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.45, metalness: 0.35, roughness: 0.35 }),
      waterRing: new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 }),
      chestWood: new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.72 }),
      goldGlow: new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.75, metalness: 0.72, roughness: 0.28 }),
      auraRing: new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 }),
      hatMat: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.82 }),
      hatBand: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.35 }),
      capeMat: new THREE.MeshStandardMaterial({ color: 0x7c3aed, emissive: 0x4c1d95, emissiveIntensity: 0.25, roughness: 0.68 }),
      adminCrownMat: new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xca8a04, emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.25 }),
      // Phase 2: Mounts & Visitor Structures shared materials
      flameOuter: new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.90 }),
      flameInner: new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 }),
      fireGlow: new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.35 }),
      cabinRoof: new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.82 }),
      cabinWin: new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 1.1, roughness: 0.3 }),
      boatWood: new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.80 }),
      boatTrim: new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72 }),
    };

    // Cache for dynamic per-color roof/tunic/hair materials so we never duplicate
    this._colorMatCache = new Map();
  }

  _getColorMat(prefix, colorVal, opts = {}) {
    const key = `${prefix}:${colorVal}`;
    let m = this._colorMatCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: colorVal,
        roughness: opts.roughness ?? 0.78,
        metalness: opts.metalness ?? 0.02,
      });
      this._colorMatCache.set(key, m);
    }
    return m;
  }

  _disposeSharedResources() {
    if (this.sharedGeos) {
      for (const g of Object.values(this.sharedGeos)) g.dispose?.();
      this.sharedGeos = null;
    }
    if (this.sharedMats) {
      for (const m of Object.values(this.sharedMats)) m.dispose?.();
      this.sharedMats = null;
    }
    if (this._colorMatCache) {
      for (const m of this._colorMatCache.values()) m.dispose?.();
      this._colorMatCache.clear();
    }
  }

  _clearStaticCaches() {
    this.waterShaderMats = [];
    this.nightWindowMats = [];
    this.nightLanternGlows = [];
    this.nightLanternLights = [];
    this.wavingFlags = [];
    this.windUniforms = [];
    this.fountainJets = [];
    this._bridges = [];
    this._windmillBlades = null;
    this._lighthouseBeam = null;
  }

  _disposeStaticWorld() {
    if (this.staticGroup) {
      while (this.staticGroup.children.length) {
        this.staticGroup.remove(this.staticGroup.children[0]);
      }
    }
    for (const d of this._staticDisposables) {
      d?.dispose?.();
    }
    this._staticDisposables = [];
    this._clearStaticCaches();
  }

  // ---------- Sculpted Organic Terrain Height Field ----------

  _buildTerrainMeta(w2d, h2d, zones, buildings) {
    const forestZone = zones.find((z) => z.id === "forest" || z.type === "nature");
    const secLagoons = [{ x: 115, y: 425, rx: 56, ry: 34 }];
    for (let lx = 1380; lx < w2d - 360; lx += 900) {
      secLagoons.push({ x: lx, y: 240 + ((lx * 37) % 220), rx: 64, ry: 38 });
    }
    const r3StartX = Math.max(790, w2d * 0.62);

    this._terrainMeta = {
      w2d,
      h2d,
      r3StartX,
      zones: zones.map((z) => ({
        id: z.id,
        type: z.type,
        x: z.x,
        y: z.y,
        hw: (z.w || 200) * 0.5,
        hh: (z.h || 150) * 0.5,
        isForest: z.id === "forest" || z.type === "nature",
        isCobble: z.id === "plaza" || z.type === "social" || z.id === "library" || z.type === "knowledge" || z.id === "market" || z.type === "work" || z.id === "tavern" || z.type === "food",
      })),
      buildings: buildings.map((b) => ({ x: b.x, y: b.y, kind: b.kind })),
      forestPond: forestZone ? { x: forestZone.x, y: forestZone.y, r: 44 } : null,
      grandLagoon: {
        x: w2d - 185,
        y: h2d - 140,
        rx: 155,
        ry: 108,
        cosA: Math.cos(0.12),
        sinA: Math.sin(0.12),
      },
      secLagoons,
    };
    this._buildHeightGrid();
  }

  _buildHeightGrid() {
    const m = this._terrainMeta;
    if (!m) return;
    const cols = 161;
    const rows = 109;
    const grid = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const wy2d = (r / (rows - 1)) * m.h2d;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const wx2d = (c / (cols - 1)) * m.w2d;
        grid[rowOff + c] = this._computeTerrainHeightRaw(wx2d, wy2d);
      }
    }
    this._heightGrid = grid;
    this._heightGridW = cols;
    this._heightGridH = rows;
  }

  getTerrainHeight(wx2d, wy2d) {
    const m = this._terrainMeta;
    const grid = this._heightGrid;
    if (!m) return 0.4;
    if (!grid) return this._computeTerrainHeightRaw(wx2d, wy2d);

    // O(1) bilinear interpolation into precomputed Float32Array heightmap
    const u = clamp(wx2d / m.w2d, 0, 1) * (this._heightGridW - 1);
    const v = clamp(wy2d / m.h2d, 0, 1) * (this._heightGridH - 1);
    const c0 = Math.floor(u);
    const r0 = Math.floor(v);
    const c1 = Math.min(this._heightGridW - 1, c0 + 1);
    const r1 = Math.min(this._heightGridH - 1, r0 + 1);
    const fx = u - c0;
    const fy = v - r0;

    const w = this._heightGridW;
    const h00 = grid[r0 * w + c0];
    const h10 = grid[r0 * w + c1];
    const h01 = grid[r1 * w + c0];
    const h11 = grid[r1 * w + c1];
    const hx0 = h00 + (h10 - h00) * fx;
    const hx1 = h01 + (h11 - h01) * fx;
    return hx0 + (hx1 - hx0) * fy;
  }

  _computeTerrainHeightRaw(wx2d, wy2d) {
    const m = this._terrainMeta;
    if (!m) return 0.4;

    const x3 = wx2d * WORLD_TO_3D;
    const z3 = wy2d * WORLD_TO_3D;

    // 1. Multi-octave rolling organic hills
    const n1 = fbm2D(x3 * 0.017 + 11.3, z3 * 0.017 + 7.1);
    const n2 = valueNoise2D(x3 * 0.048 - 3.7, z3 * 0.048 + 19.2);
    let h = 0.28 + n1 * 0.68 + (n2 - 0.5) * 0.22;

    // Rolling scenic hills around perimeter, forest outskirts & open frontier
    const edgeX = Math.min(wx2d, m.w2d - wx2d);
    const edgeY = Math.min(wy2d, m.h2d - wy2d);
    const edgeDist = Math.min(edgeX, edgeY);
    const perimeterHill = 1.0 - smoothstep(-10, 145, edgeDist);
    const frontierHill = smoothstep(1060, Math.max(1220, m.w2d - 40), wx2d) * 0.55;
    const hillAmp = Math.max(perimeterHill, frontierHill);
    if (hillAmp > 0.001) {
      const hillShape = 0.55 + fbm2D(x3 * 0.024 + 4.1, z3 * 0.024 + 2.8) * 1.1;
      h += hillAmp * hillShape * 4.2;
    }

    // Gentle forest knolls outside the pond
    if (m.forestPond) {
      const df = Math.hypot(wx2d - m.forestPond.x, wy2d - m.forestPond.y);
      const forestRing = smoothstep(55, 115, df) * (1.0 - smoothstep(140, 230, df));
      h += forestRing * (0.65 + n1 * 1.35);
    }

    // 2. Gently flatten plateaus around all zones (except forest pond) and buildings
    for (let i = 0; i < m.zones.length; i++) {
      const z = m.zones[i];
      if (z.isForest) continue;
      const dx = Math.abs(wx2d - z.x) / (z.hw + 22);
      const dy = Math.abs(wy2d - z.y) / (z.hh + 22);
      const d = Math.max(dx, dy);
      if (d < 1.45) {
        const flatT = 1.0 - smoothstep(0.82, 1.45, d);
        h = lerp(h, 0.48, flatT);
      }
    }

    for (let i = 0; i < m.buildings.length; i++) {
      const b = m.buildings[i];
      const d = Math.hypot(wx2d - b.x, wy2d - b.y);
      if (d < 68) {
        const flatT = 1.0 - smoothstep(32, 68, d);
        h = lerp(h, 0.52, flatT);
      }
    }

    // 3. Carve riverbeds, forest pond, secondary lagoons & Grand Lagoon
    let carveDepth = 0; // 0 = no water carve, >0 = target depth below 0

    // River 1: Main horizontal river (West -> East)
    const r1y = 485 + Math.sin(wx2d * 0.0045) * 42;
    const d1 = Math.abs(wy2d - r1y);
    if (d1 < 44) {
      const t = 1.0 - smoothstep(14, 44, d1);
      carveDepth = Math.max(carveDepth, t * 1.25);
    }

    // River 2: Vertical N-S tributary at x ≈ 415
    const r2x = 415 + Math.sin(wy2d * 0.006) * 38;
    const d2 = Math.abs(wx2d - r2x);
    if (d2 < 38) {
      const t = 1.0 - smoothstep(12, 38, d2);
      carveDepth = Math.max(carveDepth, t * 1.18);
    }

    // River 3: Eastern diagonal tributary winding toward Grand Lagoon
    if (wy2d <= m.h2d - 60) {
      const rt = clamp(wy2d / Math.max(1, m.h2d), 0, 1);
      const r3x = m.r3StartX + rt * (m.w2d - 190 - m.r3StartX) + Math.sin(wy2d * 0.007) * 32;
      const d3 = Math.abs(wx2d - r3x);
      if (d3 < 35) {
        const endFade = 1.0 - smoothstep(m.h2d - 140, m.h2d - 60, wy2d);
        const t = (1.0 - smoothstep(11, 35, d3)) * endFade;
        carveDepth = Math.max(carveDepth, t * 1.12);
      }
    }

    // Forest lake
    if (m.forestPond) {
      const df = Math.hypot(wx2d - m.forestPond.x, wy2d - m.forestPond.y);
      if (df < 70) {
        const t = 1.0 - smoothstep(34, 70, df);
        carveDepth = Math.max(carveDepth, t * 1.2);
      }
    }

    // Secondary lagoons
    for (let i = 0; i < m.secLagoons.length; i++) {
      const lg = m.secLagoons[i];
      const ed = Math.hypot((wx2d - lg.x) / lg.rx, (wy2d - lg.y) / lg.ry);
      if (ed < 1.45) {
        const t = 1.0 - smoothstep(0.75, 1.45, ed);
        carveDepth = Math.max(carveDepth, t * 1.18);
      }
    }

    // Grand Lagoon (SE) + natural island rising cleanly above water
    const gl = m.grandLagoon;
    const gdx = wx2d - gl.x;
    const gdy = wy2d - gl.y;
    const rlx = gdx * gl.cosA - gdy * gl.sinA;
    const rly = gdx * gl.sinA + gdy * gl.cosA;
    const glDist = Math.hypot(rlx / gl.rx, rly / gl.ry);
    if (glDist < 1.38) {
      const basinT = 1.0 - smoothstep(0.72, 1.38, glDist);
      // Natural island inside Grand Lagoon (offset -32, -14 in 2D units)
      const id = Math.hypot((rlx + 32) / 30, (rly + 14) / 21);
      const islandMask = 1.0 - smoothstep(0.55, 1.22, id);
      const effectiveBasin = basinT * (1.0 - islandMask);
      carveDepth = Math.max(carveDepth, effectiveBasin * 1.42);
      if (islandMask > 0.01) {
        h = lerp(h, 0.76 + (1.0 - clamp(id, 0, 1)) * 0.42, islandMask);
      }
    }

    if (carveDepth > 0.001) {
      const bedY = -carveDepth;
      const blendT = smoothstep(0.0, 0.72, carveDepth);
      h = lerp(h, bedY, blendT);
    }

    return h;
  }

  getBridgeHeightAt(wx2d, wy2d) {
    if (!this._bridges.length) return null;
    const x3 = wx2d * WORLD_TO_3D;
    const z3 = wy2d * WORLD_TO_3D;
    for (let i = 0; i < this._bridges.length; i++) {
      const b = this._bridges[i];
      const dx = x3 - b.x3;
      const dz = z3 - b.z3;
      const localW = b.rotated90 ? dz : dx;
      const localS = b.rotated90 ? dx : dz;
      if (Math.abs(localW) <= b.halfW && Math.abs(localS) <= b.halfSpan) {
        const t = localS / (b.halfSpan * 2); // -0.5 .. +0.5
        return b.baseY + 0.55 + Math.cos(t * Math.PI) * 0.95;
      }
    }
    return null;
  }

  getWalkableHeight(wx2d, wy2d) {
    const bridgeY = this.getBridgeHeightAt(wx2d, wy2d);
    if (bridgeY !== null) return bridgeY;
    const th = this.getTerrainHeight(wx2d, wy2d);
    return Math.max(WATER_Y + 0.08, th);
  }

  // ---------- Scene & Sky Initialization ----------

  _initScene() {
    this.container.innerHTML = "";
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87cefa);
    this.scene.fog = new THREE.FogExp2(0x9bdaf9, 0.0036);

    this.camera = new THREE.PerspectiveCamera(this._baseFov, w / h, 0.25, 340);
    this.scene.add(this.camera);
    this._initMountViewmodels();
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this._getTargetPixelRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    if (THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.container.appendChild(this.renderer.domElement);

    // Warm Hemisphere + soft Ambient fill
    this.hemiLight = new THREE.HemisphereLight(0xd4f1ff, 0x5c6b45, 0.80);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xfff7ed, 0.22);
    this.scene.add(this.ambientLight);

    // Crisp 1024x1024 shadow-casting DirectionalLight tracking player
    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.4);
    this.sunLight.position.set(150, 140, 100);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 768;
    this.sunLight.shadow.mapSize.height = 768;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 88;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.staticGroup = new THREE.Group();
    this.scene.add(this.staticGroup);

    this._initSkyAndWeather();
  }

  getPlayerPos() {
    return { x: this.px, y: this.py };
  }

  teleportTo(worldX, worldY) {
    const maxW = this.snapshot?.world_width || 1200;
    const maxH = this.snapshot?.world_height || 800;
    this.px = clamp(Number(worldX) || 600, 30, maxW - 30);
    this.py = clamp(Number(worldY) || 445, 30, maxH - 30);
    this.velX = 0;
    this.velY = 0;
    const extraEye = this.playerMount === "horse" ? 0.85 : 0;
    this._smoothEyeY = this.getWalkableHeight(this.px, this.py) + EYE_HEIGHT + extraEye;
    this._lastShadowAnchorX = -9999;
    this._lastShadowAnchorZ = -9999;
    if (this.camera) {
      this.camera.position.set(this.px * WORLD_TO_3D, this._smoothEyeY, this.py * WORLD_TO_3D);
    }
  }

  setMinimapCanvas(canvas) {
    this._minimapCanvas = canvas || null;
  }

  setCompassCanvas(canvas) {
    this._compassCanvas = canvas || null;
  }

  setStaminaElements(barEl, fillEl) {
    this._staminaBarEl = barEl || null;
    this._staminaFillEl = fillEl || null;
  }

  getStamina() {
    return this._stamina;
  }

  setTouchSprint(on) {
    this._touchSprint = Boolean(on);
  }

  triggerJump() {
    if (this._jumpOffset <= 0.01 && this._jumpVel <= 0) {
      this._jumpVel = 7.4;
    }
  }

  setPlayerPet(kind) {
    const k = kind === "fox" || kind === "owl" || kind === "wisp" ? kind : "none";
    this._playerPetKind = k;
    if (!this._playerPetGroup) return;
    const subs = this._playerPetGroup.userData.pets;
    if (subs) {
      subs.fox.visible = k === "fox";
      subs.owl.visible = k === "owl";
      subs.wisp.visible = k === "wisp";
    }
    this._playerPetGroup.visible = k !== "none";
  }

  _createPetMesh(kind) {
    const g = new THREE.Group();
    if (kind === "fox") {
      const body = new THREE.Mesh(this.sharedGeos.capsuleBody, this.sharedMats.foxFur);
      body.rotation.x = Math.PI / 2;
      body.scale.set(0.45, 0.55, 0.42);
      body.position.y = 0.42;
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.foxFur);
      head.scale.set(0.20, 0.18, 0.28);
      head.position.set(0, 0.62, 0.52);
      const snout = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.woolWhite);
      snout.scale.set(0.11, 0.09, 0.14);
      snout.position.set(0, 0.58, 0.72);
      const tail = new THREE.Mesh(this.sharedGeos.capsuleLimb, this.sharedMats.foxFur);
      tail.scale.set(0.8, 0.65, 0.8);
      tail.rotation.x = -1.1;
      tail.position.set(0, 0.48, -0.62);
      const tip = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.woolWhite);
      tip.scale.setScalar(0.11);
      tip.position.set(0, 0.58, -0.92);
      g.add(body, head, snout, tail, tip);
    } else if (kind === "owl") {
      const body = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.horseFur);
      body.scale.set(0.26, 0.34, 0.26);
      const belly = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.plasterWarm);
      belly.scale.set(0.18, 0.24, 0.16);
      belly.position.set(0, -0.02, 0.16);
      const beak = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.gold);
      beak.rotation.x = Math.PI / 2;
      beak.scale.set(0.06, 0.09, 0.06);
      beak.position.set(0, 0.14, 0.26);
      const wingL = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.horseFur);
      wingL.scale.set(0.36, 0.06, 0.18);
      wingL.position.set(-0.36, 0.04, 0);
      const wingR = wingL.clone();
      wingR.position.x = 0.36;
      g.add(body, belly, beak, wingL, wingR);
      g.userData.wings = [wingL, wingR];
    } else {
      // wisp: glowing golden-cyan floating crystal/orb
      const core = new THREE.Mesh(this.sharedGeos.foliageLobe, this.sharedMats.goldGlow);
      core.scale.setScalar(0.24);
      const halo = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.waterRing);
      halo.scale.setScalar(0.38);
      g.add(core, halo);
      g.userData.halo = halo;
    }
    return g;
  }

  triggerFireworks() {
    if (!this._fireworksPoints || !this._fireworksMat) return;
    const w3 = (this.snapshot?.world_width || 1200) * WORLD_TO_3D;
    const h3 = (this.snapshot?.world_height || 800) * WORLD_TO_3D;
    const cx = w3 * 0.5;
    const cz = h3 * 0.5;
    const baseY = this.getTerrainHeight((w3 * 0.5) / WORLD_TO_3D, (h3 * 0.5) / WORLD_TO_3D);
    // Queue 3 sequential festive bursts spaced 0.6s apart above Plaza Central
    const now = this.elapsed;
    this._fireworkQueue.push(
      { startAt: now, x: cx, y: baseY + 2, z: cz },
      { startAt: now + 0.6, x: cx - 10, y: baseY + 4, z: cz - 8 },
      { startAt: now + 1.2, x: cx + 11, y: baseY + 3, z: cz + 7 }
    );
  }

  drawCompass(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const midX = w * 0.5;
    const heading = -this.yaw; // 0 = North, +PI/2 = East, PI = South, -PI/2 = West
    const halfFov = Math.PI * 0.45; // ±81 deg visible

    const normAngle = (a) => {
      let r = a % (Math.PI * 2);
      if (r > Math.PI) r -= Math.PI * 2;
      if (r < -Math.PI) r += Math.PI * 2;
      return r;
    };

    ctx.clearRect(0, 0, w, h);

    // Cardinal & intercardinal markers
    const dirs = [
      ["N", 0, "#f87171"],
      ["NE", Math.PI * 0.25, "#94a3b8"],
      ["E", Math.PI * 0.5, "#e2e8f0"],
      ["SE", Math.PI * 0.75, "#94a3b8"],
      ["S", Math.PI, "#e2e8f0"],
      ["SO", -Math.PI * 0.75, "#94a3b8"],
      ["O", -Math.PI * 0.5, "#e2e8f0"],
      ["NO", -Math.PI * 0.25, "#94a3b8"],
    ];

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < dirs.length; i++) {
      const [label, ang, col] = dirs[i];
      const rel = normAngle(ang - heading);
      if (Math.abs(rel) > halfFov) continue;
      const x = midX + (rel / halfFov) * (midX - 10);
      ctx.fillStyle = col;
      ctx.font = label.length === 1 ? "bold 11px Inter, system-ui, sans-serif" : "600 9px Inter, system-ui, sans-serif";
      ctx.fillText(label, x, 11);
      ctx.fillStyle = "rgba(148,163,184,0.35)";
      ctx.fillRect(x - 0.5, 19, 1, 5);
    }

    // Landmark pips (Plaza Central, Gran Laguna, Active Race Checkpoint)
    const worldW = this.snapshot?.world_width || 1200;
    const worldH = this.snapshot?.world_height || 800;
    const drawPip = (wx, wy, icon, color) => {
      const bearing = Math.atan2(wx - this.px, -(wy - this.py));
      const rel = normAngle(bearing - heading);
      if (Math.abs(rel) > halfFov) return;
      const x = midX + (rel / halfFov) * (midX - 10);
      ctx.fillStyle = color;
      ctx.font = "11px sans-serif";
      ctx.fillText(icon, x, 14);
    };
    drawPip(worldW * 0.5, worldH * 0.5, "🏛️", "#e2e8f0");
    drawPip(worldW - 185, worldH - 140, "🏝️", "#38bdf8");
    if (this._activeRaceCheckpoint && this._activeRaceCheckpoint.x != null) {
      drawPip(this._activeRaceCheckpoint.x, this._activeRaceCheckpoint.y, "🏁", "#fde047");
    }

    // Center heading caret
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.moveTo(midX, 2);
    ctx.lineTo(midX - 4, 0);
    ctx.lineTo(midX + 4, 0);
    ctx.closePath();
    ctx.fill();
  }

  setRaceCheckpoint(checkpointOrNull) {
    this._activeRaceCheckpoint = checkpointOrNull || null;
    if (!this._raceBeacon) return;
    if (checkpointOrNull && checkpointOrNull.x != null && checkpointOrNull.y != null) {
      const cx = Number(checkpointOrNull.x);
      const cy = Number(checkpointOrNull.y);
      const baseY = this.getWalkableHeight(cx, cy);
      this._raceBeacon.position.set(cx * WORLD_TO_3D, baseY, cy * WORLD_TO_3D);
      this._raceBeacon.visible = true;
    } else {
      this._raceBeacon.visible = false;
    }
  }

  capturePhoto() {
    if (!this.renderer || !this.scene || !this.camera) return null;
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  drawMinimap(canvas, snapshot = this.snapshot, activeRaceCheckpoint = this._activeRaceCheckpoint) {
    if (!canvas || !snapshot) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const radius = Math.min(cx, cy) - 3;
    const range = 360;
    const scale = (radius - 6) / range;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const toRadar = (wx, wy) => {
      const dx = wx - this.px;
      const dy = wy - this.py;
      const fwd = dx * -sinY + dy * -cosY;
      const right = dx * cosY + dy * -sinY;
      return [cx + right * scale, cy - fwd * scale];
    };

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    // Radar background
    ctx.fillStyle = "rgba(10, 18, 36, 0.82)";
    ctx.fillRect(0, 0, w, h);

    // Subtle range ring
    ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // Translucent blue water bands (River 1, River 2 & SE Grand Lagoon)
    const worldW = snapshot.world_width || 1200;
    const worldH = snapshot.world_height || 800;
    ctx.strokeStyle = "rgba(56, 189, 248, 0.32)";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    for (let rx = 0; rx <= worldW; rx += 90) {
      const [sx, sy] = toRadar(rx, 485 + Math.sin(rx * 0.0045) * 42);
      if (rx === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    ctx.beginPath();
    for (let ry = 0; ry <= worldH; ry += 90) {
      const [sx, sy] = toRadar(415 + Math.sin(ry * 0.006) * 38, ry);
      if (ry === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    const [glX, glY] = toRadar(worldW - 185, worldH - 140);
    ctx.fillStyle = "rgba(14, 165, 233, 0.34)";
    ctx.beginPath();
    ctx.arc(glX, glY, 120 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Collectibles dots
    const colColors = { herbs: "#22c55e", fish: "#38bdf8", treasure: "#facc15", wood: "#d97706" };
    const cols = snapshot.collectibles || [];
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const [sx, sy] = toRadar(c.x ?? 600, c.y ?? 400);
      ctx.fillStyle = colColors[c.kind] || "#e2e8f0";
      ctx.beginPath();
      ctx.arc(sx, sy, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Other human visitors (magenta dots)
    const visitors = snapshot.visitors || [];
    ctx.fillStyle = "#f472b6";
    for (let i = 0; i < visitors.length; i++) {
      const v = visitors[i];
      if (!v?.id || v.id === this.selfVisitorId) continue;
      const [sx, sy] = toRadar(v.x ?? 600, v.y ?? 400);
      ctx.beginPath();
      ctx.arc(sx, sy, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active race checkpoint (pulsing cyan-gold ring, clamped to rim if far)
    if (activeRaceCheckpoint && activeRaceCheckpoint.x != null) {
      let [rx, ry] = toRadar(activeRaceCheckpoint.x, activeRaceCheckpoint.y);
      const d = Math.hypot(rx - cx, ry - cy);
      if (d > radius - 8) {
        rx = cx + ((rx - cx) / d) * (radius - 8);
        ry = cy + ((ry - cy) / d) * (radius - 8);
      }
      const pulse = 5.0 + Math.sin(this.elapsed * 6.0) * 1.6;
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(rx, ry, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(rx, ry, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player white directional chevron at center (always pointing up)
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 4.5, cy + 5);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx - 4.5, cy + 5);
    ctx.closePath();
    ctx.fill();

    // North 'N' compass marker on rim
    const nFwd = cosY;
    const nRight = sinY;
    const nx = cx + nRight * (radius - 9);
    const ny = cy - nFwd * (radius - 9);
    ctx.fillStyle = "#f87171";
    ctx.font = "bold 10px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny);

    ctx.restore();
  }

  isNearCampfire() {
    if (!this.visitorStructureMeshes.size) return false;
    const p3x = this.px * WORLD_TO_3D;
    const p3z = this.py * WORLD_TO_3D;
    for (const mesh of this.visitorStructureMeshes.values()) {
      if (mesh.userData.kind !== "campfire") continue;
      if (Math.hypot(mesh.position.x - p3x, mesh.position.z - p3z) < 20.0) {
        return true;
      }
    }
    return false;
  }

  setPlayerMount(mount) {
    const m = mount === "horse" || mount === "boat" ? mount : "none";
    this.playerMount = m;
    if (this._fpHorseView) this._fpHorseView.visible = m === "horse" && this._camDist <= 0.6;
    if (this._fpBoatView) this._fpBoatView.visible = m === "boat" && this._camDist <= 0.6;
    if (this._localAvatar) {
      this._syncVisitorCosmeticAndBubble(this._localAvatar, { cosmetic: this._localCosmetic, mount: m });
    }
  }

  toggleCameraView() {
    this._thirdPerson = !this._thirdPerson;
    return this._thirdPerson;
  }

  isThirdPerson() {
    return this._thirdPerson;
  }

  setLocalCosmetic(cosmetic) {
    this._localCosmetic = cosmetic || "none";
    if (this._localAvatar) {
      this._syncVisitorCosmeticAndBubble(this._localAvatar, {
        cosmetic: this._localCosmetic,
        mount: this.playerMount,
      });
    }
  }

  _initMountViewmodels() {
    if (!this.camera || !this.sharedGeos || !this.sharedMats) return;

    // 1. First-person Horse neck + head + ears viewmodel (bottom-center of camera)
    const horseView = new THREE.Group();
    horseView.position.set(0, -1.06, -1.55);
    const neck = new THREE.Mesh(this.sharedGeos.capsuleLimb, this.sharedMats.horseMount);
    neck.scale.set(1.75, 1.35, 1.75);
    neck.rotation.x = -0.35;
    neck.position.set(0, -0.05, 0.25);
    const head = new THREE.Mesh(this.sharedGeos.capsuleLimb, this.sharedMats.horseMount);
    head.scale.set(1.38, 1.0, 1.38);
    head.rotation.x = 1.15;
    head.position.set(0, 0.42, -0.18);
    const mane = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.maneDark);
    mane.scale.set(0.11, 0.72, 0.24);
    mane.rotation.x = -0.35;
    mane.position.set(0, 0.14, 0.36);
    for (const sx of [-0.16, 0.16]) {
      const ear = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.horseMount);
      ear.scale.set(0.08, 0.18, 0.08);
      ear.position.set(sx, 0.68, 0.05);
      ear.rotation.z = -sx * 0.9;
      horseView.add(ear);
    }
    horseView.add(neck, head, mane);
    horseView.visible = this.playerMount === "horse";
    this.camera.add(horseView);
    this._fpHorseView = horseView;

    // 2. First-person Wooden Canoe Bow viewmodel (bottom-center of camera)
    const boatView = new THREE.Group();
    boatView.position.set(0, -1.16, -1.85);
    const hull = new THREE.Mesh(this.sharedGeos.capsuleBody, this.sharedMats.boatWood);
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1.45, 1.65, 0.55);
    hull.position.set(0, -0.08, 0.2);
    const prow = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.boatTrim);
    prow.rotation.x = -Math.PI / 2;
    prow.scale.set(0.58, 0.95, 0.35);
    prow.position.set(0, 0.02, -0.78);
    for (const sx of [-0.52, 0.52]) {
      const rail = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.boatTrim);
      rail.scale.set(0.09, 0.10, 1.65);
      rail.position.set(sx, 0.16, 0.18);
      boatView.add(rail);
    }
    boatView.add(hull, prow);
    boatView.visible = this.playerMount === "boat";
    this.camera.add(boatView);
    this._fpBoatView = boatView;

    // 3. First-person Adventurer Brass Lantern (lower-left of camera, 0 shadow cost)
    const lanternLight = new THREE.PointLight(0xffb454, 0, 26, 1.5);
    lanternLight.castShadow = false;
    lanternLight.position.set(-0.55, -0.42, -0.85);
    this.camera.add(lanternLight);
    this._lanternLight = lanternLight;

    const lanternGrp = new THREE.Group();
    lanternGrp.position.set(-0.62, -0.58, -1.05);
    const lBase = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.brass);
    lBase.scale.set(0.11, 0.06, 0.11);
    lBase.position.y = -0.14;
    const lCore = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.cabinWin);
    lCore.scale.set(0.095, 0.13, 0.095);
    lCore.position.y = 0.0;
    const lCap = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.brass);
    lCap.scale.set(0.13, 0.09, 0.13);
    lCap.position.y = 0.15;
    lanternGrp.add(lBase, lCore, lCap);
    lanternGrp.visible = this._lanternOn;
    this.camera.add(lanternGrp);
    this._lanternGroup = lanternGrp;
  }

  _initSkyAndWeather() {
    this.skyGroup = new THREE.Group();
    this.scene.add(this.skyGroup);

    // Atmospheric Gradient Sky Dome
    this.skyDomeMat = createSkyDomeMaterial();
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(430, 32, 20), this.skyDomeMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.skyGroup.add(this.skyDome);

    // 3D Sun + Solar Eclipse Corona
    this.sunMesh = new THREE.Group();
    this._sunCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff5c0, fog: false });
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(9.5, 16, 14),
      this._sunCoreMat
    );
    const sunHalo = makeGlowSprite("rgba(253,224,71,0.78)", 128);
    sunHalo.scale.set(50, 50, 1);
    const corona = new THREE.Mesh(
      new THREE.TorusGeometry(11.2, 1.35, 10, 32),
      new THREE.MeshBasicMaterial({ color: 0xfde047, fog: false })
    );
    corona.visible = false;
    this._eclipseCorona = corona;
    this.sunMesh.add(sunCore, sunHalo, corona);
    this.skyGroup.add(this.sunMesh);

    // 4 Golden Shooting Stars (for "meteor" epic event, zero per-frame allocations)
    this._meteors = [];
    const meteorHeadGeo = new THREE.SphereGeometry(0.95, 8, 8);
    const meteorTailGeo = new THREE.ConeGeometry(0.75, 16.0, 6);
    meteorTailGeo.rotateX(Math.PI / 2);
    const meteorMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false });
    const meteorTailMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.78, fog: false });
    for (let i = 0; i < 4; i++) {
      const mGroup = new THREE.Group();
      const head = new THREE.Mesh(meteorHeadGeo, meteorMat);
      const tail = new THREE.Mesh(meteorTailGeo, meteorTailMat);
      tail.position.z = -8.2;
      mGroup.add(head, tail);
      mGroup.visible = false;
      mGroup.userData = {
        phase: i * 1.45,
        speed: 0.28 + i * 0.05,
        offsetX: (i - 1.5) * 62,
        offsetZ: (i % 2 === 0 ? -40 : 35),
      };
      this.skyGroup.add(mGroup);
      this._meteors.push(mGroup);
    }

    // Charming 3D Wooden Merchant Sailboat (for "merchant_ship" epic event in SE Grand Lagoon)
    const ship = new THREE.Group();
    const sHull = new THREE.Mesh(this.sharedGeos.capsuleBody, this.sharedMats.boatWood);
    sHull.rotation.x = Math.PI / 2;
    sHull.scale.set(3.4, 4.8, 1.5);
    sHull.position.y = 0.7;
    const sDeck = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDeck);
    sDeck.scale.set(2.9, 0.25, 6.2);
    sDeck.position.y = 1.35;
    const sMast = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.woodDark);
    sMast.scale.set(0.22, 8.2, 0.22);
    sMast.position.set(0, 5.4, 0.3);
    const sSail = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.plasterWhite);
    sSail.scale.set(4.6, 5.2, 0.16);
    sSail.position.set(0, 5.6, 0.75);
    const sFlag = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.goldGlow);
    sFlag.scale.set(1.6, 0.65, 0.08);
    sFlag.position.set(0.85, 9.2, 0.3);
    ship.add(sHull, sDeck, sMast, sSail, sFlag);
    ship.visible = false;
    this.scene.add(ship);
    this._merchantShip = ship;

    // Reusable 3D Glowing Race Checkpoint Beacon (created once, hidden when unused)
    const beacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.7, 36, 14, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    beam.position.y = 18;
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.35, 0.22, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    beaconRing.rotation.x = Math.PI / 2;
    beaconRing.position.y = 3.2;
    beacon.add(beam, beaconRing);
    beacon.visible = false;
    this.scene.add(beacon);
    this._raceBeacon = beacon;
    this._raceBeaconRing = beaconRing;

    // GPU-Driven Atmospheric Particle System (240 vertices, 1 draw call, 0 CPU updates)
    const pCount = 240;
    const atmoPos = new Float32Array(pCount * 3);
    const atmoPhase = new Float32Array(pCount);
    const atmoSpeed = new Float32Array(pCount);
    const pRand = makeSeededRand(55123);
    for (let i = 0; i < pCount; i++) {
      atmoPos[i * 3] = (pRand() - 0.5) * 72;
      atmoPos[i * 3 + 1] = pRand() * 26;
      atmoPos[i * 3 + 2] = (pRand() - 0.5) * 72;
      atmoPhase[i] = pRand() * Math.PI * 2;
      atmoSpeed[i] = 0.65 + pRand() * 0.85;
    }
    const atmoGeo = new THREE.BufferGeometry();
    atmoGeo.setAttribute("position", new THREE.BufferAttribute(atmoPos, 3));
    atmoGeo.setAttribute("aPhase", new THREE.BufferAttribute(atmoPhase, 1));
    atmoGeo.setAttribute("aSpeed", new THREE.BufferAttribute(atmoSpeed, 1));
    this._atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0.0 },
        uCenter: { value: new THREE.Vector3() },
        uMode: { value: 0.0 },
        uColor: { value: new THREE.Color(0xfef08a) },
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSpeed;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform float uMode;
        varying float vAlpha;

        void main() {
          vec3 box = vec3(72.0, 26.0, 72.0);
          vec3 halfBox = box * 0.5;
          vec3 p = position;

          if (uMode < 1.5) {
            // Mode 1: Golden night fireflies (gentle floating)
            p.x += sin(uTime * 0.65 * aSpeed + aPhase) * 2.4;
            p.y += cos(uTime * 0.85 * aSpeed + aPhase * 1.3) * 1.1;
            p.z += cos(uTime * 0.55 * aSpeed + aPhase * 0.7) * 2.4;
            vAlpha = 0.45 + 0.55 * sin(uTime * 2.6 * aSpeed + aPhase);
          } else if (uMode < 2.5) {
            // Mode 2: Winter snow (soft drifting fall)
            p.x += sin(uTime * 0.9 + aPhase) * 2.2;
            p.y -= uTime * 2.4 * aSpeed;
            p.z += cos(uTime * 0.7 + aPhase) * 1.8;
            vAlpha = 0.82;
          } else {
            // Mode 3: Rain / golden meteor stardust (brisk diagonal fall)
            p.x += uTime * 2.2 * aSpeed;
            p.y -= uTime * 11.5 * aSpeed;
            vAlpha = 0.72;
          }

          vec3 wrapped = mod(p - uCenter + halfBox, box) - halfBox + uCenter;
          vec4 mvPos = modelViewMatrix * vec4(wrapped, 1.0);
          float baseSize = (uMode < 1.5) ? 165.0 : (uMode < 2.5) ? 145.0 : 120.0;
          gl_PointSize = clamp(baseSize / max(1.0, -mvPos.z), 2.0, 14.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.08, d);
          gl_FragColor = vec4(uColor, glow * vAlpha);
        }
      `,
    });
    this._atmoPoints = new THREE.Points(atmoGeo, this._atmoMat);
    this._atmoPoints.frustumCulled = false;
    this._atmoPoints.visible = false;
    this.scene.add(this._atmoPoints);

    // Pre-allocated Reusable 3D GPU Fireworks Burst (120 particles, 0 per-frame allocations)
    const fwCount = 120;
    const fwPos = new Float32Array(fwCount * 3);
    const fwVel = new Float32Array(fwCount * 3);
    const fwCol = new Float32Array(fwCount * 3);
    const fwPalette = [
      [1.0, 0.88, 0.25], // Gold
      [0.22, 0.82, 1.0], // Cyan
      [1.0, 0.35, 0.72], // Magenta
      [0.32, 0.95, 0.58], // Emerald
      [1.0, 0.55, 0.22], // Coral
    ];
    const fRand = makeSeededRand(88421);
    for (let i = 0; i < fwCount; i++) {
      const theta = fRand() * Math.PI * 2;
      const phi = Math.acos(2 * fRand() - 1);
      const spd = 8.0 + fRand() * 14.0;
      fwVel[i * 3] = Math.sin(phi) * Math.cos(theta) * spd;
      fwVel[i * 3 + 1] = Math.cos(phi) * spd + 3.0;
      fwVel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;
      const c = fwPalette[i % fwPalette.length];
      fwCol[i * 3] = c[0];
      fwCol[i * 3 + 1] = c[1];
      fwCol[i * 3 + 2] = c[2];
    }
    const fwGeo = new THREE.BufferGeometry();
    fwGeo.setAttribute("position", new THREE.BufferAttribute(fwPos, 3));
    fwGeo.setAttribute("aVel", new THREE.BufferAttribute(fwVel, 3));
    fwGeo.setAttribute("aColor", new THREE.BufferAttribute(fwCol, 3));
    this._fireworksMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uAge: { value: 0.0 },
        uOrigin: { value: new THREE.Vector3(150, 2, 100) },
      },
      vertexShader: `
        attribute vec3 aVel;
        attribute vec3 aColor;
        uniform float uAge;
        uniform vec3 uOrigin;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec3 p = uOrigin;
          if (uAge < 0.45) {
            // Rising rocket phase
            float rt = uAge / 0.45;
            p.y += rt * 26.0;
            p += aVel * 0.03 * (1.0 - rt);
            vColor = vec3(1.0, 0.92, 0.55);
            vAlpha = 0.9;
          } else {
            // Radial explosion burst with gravity
            float bt = uAge - 0.45;
            p.y += 26.0;
            p += aVel * bt * 0.78;
            p.y -= 4.8 * bt * bt;
            vColor = aColor;
            vAlpha = clamp(1.0 - bt / 1.85, 0.0, 1.0);
          }
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(240.0 / max(1.0, -mvPos.z), 3.0, 16.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
    });
    this._fireworksPoints = new THREE.Points(fwGeo, this._fireworksMat);
    this._fireworksPoints.frustumCulled = false;
    this._fireworksPoints.visible = false;
    this.scene.add(this._fireworksPoints);

    // Pre-allocated Player Companion Pet Group (hidden when pet === "none")
    const playerPet = new THREE.Group();
    const pFox = this._createPetMesh("fox");
    const pOwl = this._createPetMesh("owl");
    const pWisp = this._createPetMesh("wisp");
    pFox.visible = false;
    pOwl.visible = false;
    pWisp.visible = false;
    playerPet.add(pFox, pOwl, pWisp);
    playerPet.userData.pets = { fox: pFox, owl: pOwl, wisp: pWisp };
    playerPet.visible = false;
    this.scene.add(playerPet);
    this._playerPetGroup = playerPet;

    // Pre-allocated Reusable Daily Hidden Relic Pedestal & Glowing Orb
    const relicGrp = new THREE.Group();
    const rPed = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.stoneLight);
    rPed.scale.set(0.75, 0.85, 0.75);
    rPed.position.y = 0.42;
    const rOrb = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.goldGlow);
    rOrb.scale.setScalar(0.46);
    rOrb.position.y = 1.55;
    const rRing = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.auraRing);
    rRing.rotation.x = Math.PI / 2;
    rRing.scale.setScalar(0.95);
    rRing.position.y = 1.55;
    relicGrp.add(rPed, rOrb, rRing);
    relicGrp.visible = false;
    this.scene.add(relicGrp);
    this._relicMesh = relicGrp;
    this._relicOrb = rOrb;
    this._relicRing = rRing;

    // Pre-allocated Reusable Local Player Avatar for 3rd-Person View (hidden in 1st person)
    const localAv = this._createVisitorAvatarMesh({
      name: "Tú",
      color: "#38bdf8",
      is_admin: false,
      cosmetic: this._localCosmetic,
      mount: this.playerMount,
    });
    const avBody = localAv.userData.avatarBody;
    if (avBody) {
      for (const ch of avBody.children) {
        if (ch.isSprite) ch.visible = false;
      }
    }
    localAv.visible = false;
    this.scene.add(localAv);
    this._localAvatar = localAv;

    // 3D Moon
    this.moonMesh = new THREE.Group();
    const moonCore = new THREE.Mesh(
      new THREE.SphereGeometry(6.8, 16, 14),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, fog: false })
    );
    const moonHalo = makeGlowSprite("rgba(186,230,253,0.48)", 128);
    moonHalo.scale.set(30, 30, 1);
    this.moonMesh.add(moonCore, moonHalo);
    this.skyGroup.add(this.moonMesh);

    // Twinkling Starfield
    const starCount = 460;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const rand = makeSeededRand(9911);
    for (let i = 0; i < starCount; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = rand() * Math.PI * 0.45;
      const rad = 330 + rand() * 35;
      starPositions[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
      starPositions[i * 3 + 1] = Math.cos(phi) * rad;
      starPositions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
      const tint = 0.8 + rand() * 0.2;
      starColors[i * 3] = tint;
      starColors[i * 3 + 1] = tint;
      starColors[i * 3 + 2] = Math.min(1, tint + 0.14);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 2.3,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.starsPoints = new THREE.Points(starGeo, starMat);
    this.skyGroup.add(this.starsPoints);

    // Soft Sculpted Drifting Clouds
    this.clouds = [];
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.9,
    });
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < 22; i++) {
      const cloud = new THREE.Group();
      const puffs = 4 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const m = new THREE.Mesh(puffGeo, this.cloudMat);
        const s = 4.2 + ((i * 7 + p * 3) % 5) * 1.35;
        m.scale.set(s * 1.45, s * 0.62, s * 1.08);
        m.position.set((p - (puffs - 1) / 2) * 4.8, (p % 2) * 1.15, ((p * 3) % 3 - 1) * 2.1);
        cloud.add(m);
      }
      cloud.position.set(rand() * 360 - 30, 56 + rand() * 24, rand() * 250 - 25);
      cloud.userData.speed = 1.1 + rand() * 1.5;
      this.scene.add(cloud);
      this.clouds.push(cloud);
    }

    // Weather particles (Rain / Snow around player)
    const maxParticles = 680;
    const pPos = new Float32Array(maxParticles * 3);
    this.weatherData = [];
    for (let i = 0; i < maxParticles; i++) {
      const rx = (rand() - 0.5) * 90;
      const ry = rand() * 44;
      const rz = (rand() - 0.5) * 90;
      pPos[i * 3] = rx;
      pPos[i * 3 + 1] = ry;
      pPos[i * 3 + 2] = rz;
      this.weatherData.push({
        x: rx,
        y: ry,
        z: rz,
        speed: 0.8 + rand() * 0.5,
        phase: rand() * Math.PI * 2,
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

  // ---------- Static World Builder (Sculpted Terrain + Water Shader + InstancedMesh) ----------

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

    this._disposeStaticWorld();

    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const w3 = w2d * WORLD_TO_3D;
    const h3 = h2d * WORLD_TO_3D;

    // Build terrain height metadata first so everything can sample getTerrainHeight()
    this._buildTerrainMeta(w2d, h2d, zones, buildings);

    if (!this.groundDetailTex || !this.groundBumpTex) {
      const det = createTerrainDetailTextures();
      this.groundDetailTex = det.map;
      this.groundBumpTex = det.bumpMap;
    }
    if (!this.cobbleTex) this.cobbleTex = createCobblestoneTexture();

    // 1. Continuous Displaced Sculpted Terrain (120 x 80 segments) with Vertex Colors
    this._buildSculptedTerrain(w3, h3, season);

    // 2. Custom Animated Water Shader Surface covering rivers, forest lake & lagoons
    const waterMat = createWaterShaderMaterial(isWinter);
    this.waterShaderMats.push(waterMat);
    this._staticDisposables.push(waterMat);
    this._buildWaterPlane(w3, h3, waterMat);

    // Instanced object collectors (built into InstancedMeshes at the end for 60 FPS!)
    const inst = {
      trunks: [],
      pineLobes: [],
      oakLobes: [],
      rocks: [],
      bushes: [],
      grass: [],
      flowers: [],
      fencePosts: [],
      cropStalks: [],
    };

    // 3. Arched Wooden River Bridges with Railings & Riverbed Piers
    const bridgeXs = [245, 600, 955];
    for (let bx = 1320; bx < w2d - 160; bx += 420) bridgeXs.push(bx);
    for (const bx of bridgeXs) {
      const by = 485 + Math.sin(bx * 0.0045) * 42;
      this._addWoodenBridge3D(bx, by, false);
    }
    for (const by of [215, 395, 620]) {
      if (by < h2d - 60) {
        const bx = 415 + Math.sin(by * 0.006) * 38;
        this._addWoodenBridge3D(bx, by, true);
      }
    }

    // 4. Grand Lagoon Natural Island props (tree + boulders + bushes)
    const gl = this._terrainMeta.grandLagoon;
    const islWorldX2d = gl.x - 32 * gl.cosA - 14 * gl.sinA;
    const islWorldY2d = gl.y + 32 * gl.sinA - 14 * gl.cosA;
    this._queueTree(inst, islWorldX2d * WORLD_TO_3D, islWorldY2d * WORLD_TO_3D, season, "oak", 1.05);
    this._queueRock(inst, (islWorldX2d + 16) * WORLD_TO_3D, (islWorldY2d + 8) * WORLD_TO_3D, 1.15);
    this._queueBush(inst, (islWorldX2d - 14) * WORLD_TO_3D, (islWorldY2d + 10) * WORLD_TO_3D, 0.95);

    // 5. Zones Landmarks
    for (const z of zones) {
      const zx = z.x * WORLD_TO_3D;
      const zz = z.y * WORLD_TO_3D;
      const zw = (z.w || 200) * WORLD_TO_3D;
      const zh = (z.h || 150) * WORLD_TO_3D;
      const baseY = this.getTerrainHeight(z.x, z.y);

      if (z.id === "plaza" || z.type === "social") {
        this._addPlaza3D(zx, zz, Math.min(zw, zh) * 0.5, waterMat);
      } else if (z.id === "forest" || z.type === "nature") {
        this._populateForestZone(inst, zx, zz, season);
      } else if (z.type === "farm") {
        this._addFarm3D(inst, zx, zz, zw * 0.86, zh * 0.84, season);
      } else if (z.id === "homes" || z.type === "rest") {
        this._addHouse3D(inst, zx - 11, zz - 7, 0xb45309, 8.5, 5.2, 7.0, true);
        this._addHouse3D(inst, zx + 11, zz - 5, 0x9a3412, 8.2, 5.0, 6.8, true);
        this._addHouse3D(inst, zx, zz + 9, 0xc2410c, 8.8, 5.4, 7.2, true);
        this._addStreetLantern3D(zx - 2, zz + 1, false);
      } else if (z.id === "library" || z.type === "knowledge") {
        this._addZonePad(zx, zz, zw * 0.72, zh * 0.72, 0xe2e8f0, true);
        this._addClassicalBuilding3D(zx, zz, 0x2563eb, 14, 7.8, 10);
      } else if (z.id === "market" || z.type === "work") {
        this._addZonePad(zx, zz, zw * 0.78, zh * 0.78, 0xe2d9c8, true);
        this._addHouse3D(inst, zx - 10, zz - 2, 0xd97706, 9, 5.5, 7, false);
        this._addMarketStall3D(zx + 7, zz - 4, 0xdc2626);
        this._addMarketStall3D(zx + 7, zz + 5, 0x0d9488);
        this._addStreetLantern3D(zx + 1, zz + 6, false);
      } else if (z.id === "tavern" || z.type === "food") {
        this._addZonePad(zx, zz, zw * 0.74, zh * 0.74, 0xd9cbb8, true);
        this._addHouse3D(inst, zx, zz, 0x92400e, 12.5, 6.5, 8.5, true);
        this._addBarrelCluster3D(zx + 7.5, zz + 3.5);
        this._addStreetLantern3D(zx - 6.5, zz + 5.5, false);
      } else {
        this._addHouse3D(inst, zx, zz, 0x6366f1, 10, 6, 8, false);
      }

      const lbl = makeLabelSprite(z.name, "rgba(15,23,42,0.78)", "#f1f5f9");
      lbl.position.set(zx, Math.max(0.5, baseY) + 12.2, zz);
      lbl.scale.set(9.5, 2.2, 1);
      this.staticGroup.add(lbl);
    }

    // 6. Constructed Civilization Buildings
    for (const b of buildings) {
      const bx = b.x * WORLD_TO_3D;
      const bz = b.y * WORLD_TO_3D;
      const by = this.getTerrainHeight(b.x, b.y);
      if (b.completed) {
        if (b.kind === "town_hall") {
          this._addTownHall3D(bx, bz);
        } else if (b.kind === "infirmary") {
          this._addInfirmary3D(bx, bz);
        } else if (b.kind === "school") {
          this._addClassicalBuilding3D(bx, bz, 0x1d4ed8, 12, 6.8, 9);
        } else if (b.kind === "granary") {
          this._addHouse3D(inst, bx, bz, 0xd97706, 10.5, 6.2, 8.0, false);
          this._addBarrelCluster3D(bx + 6.5, bz + 2.5);
        } else {
          this._addHouse3D(inst, bx, bz, 0x78350f, 9.2, 5.5, 7.2, true);
        }
      } else {
        const scafMat = new THREE.MeshStandardMaterial({ color: 0xb45309, wireframe: true });
        this._staticDisposables.push(scafMat);
        const scaf = new THREE.Mesh(this.sharedGeos.unitBox, scafMat);
        scaf.scale.set(8.5, 4.8, 7.2);
        scaf.position.set(bx, by + 2.4, bz);
        this.staticGroup.add(scaf);
      }
      const bLbl = makeLabelSprite(
        b.kind === "town_hall" ? "🏛️ Ayuntamiento" : b.name,
        "rgba(30,41,59,0.88)",
        "#fde68a"
      );
      bLbl.position.set(bx, by + (b.kind === "town_hall" ? 16.5 : 10.2), bz);
      bLbl.scale.set(8.4, 2.0, 1);
      this.staticGroup.add(bLbl);
    }

    // 7. Procedural Scenic Nature Scatter (Hills, Perimeter Trees, River Rocks, Meadow Grass & Wildflowers)
    this._populateScenicNature(inst, w2d, h2d, season);

    // 7b. Iconic Animated 3D Landmarks (Windmill & Grand Lagoon Lighthouse)
    this._buildLandmarks(w2d, h2d);

    // 8. Finalize ALL InstancedMeshes in a single batched pass
    this._commitInstancedEnvironment(inst, season);
  }

  _buildLandmarks(w2d, h2d) {
    // 1. Scenic Windmill near the farm fields
    const wmX2d = w2d * 0.24;
    const wmY2d = h2d * 0.62;
    const wmX = wmX2d * WORLD_TO_3D;
    const wmZ = wmY2d * WORLD_TO_3D;
    const wmY = Math.max(WATER_Y + 0.35, this.getTerrainHeight(wmX2d, wmY2d));

    const wmGroup = new THREE.Group();
    wmGroup.position.set(wmX, wmY, wmZ);

    const wmBase = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.stone);
    wmBase.scale.set(2.7, 2.2, 2.7);
    wmBase.position.y = 0.6;
    wmBase.receiveShadow = true;

    const wmTowerGeo = new THREE.CylinderGeometry(1.65, 2.5, 9.2, 10);
    const wmTower = new THREE.Mesh(wmTowerGeo, this.sharedMats.plasterWarm);
    wmTower.position.y = 5.6;
    wmTower.castShadow = true;
    wmTower.receiveShadow = true;

    const wmRoofGeo = new THREE.ConeGeometry(2.25, 2.8, 10);
    const wmRoof = new THREE.Mesh(wmRoofGeo, this.sharedMats.cabinRoof);
    wmRoof.position.y = 11.4;
    wmRoof.castShadow = true;
    this._staticDisposables.push(wmTowerGeo, wmRoofGeo);

    const hub = new THREE.Group();
    hub.position.set(0, 8.8, 2.05);
    const axle = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.woodDark);
    axle.rotation.x = Math.PI / 2;
    axle.scale.set(0.32, 0.9, 0.32);
    hub.add(axle);

    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDeck);
      spar.scale.set(0.22, 5.4, 0.16);
      spar.position.y = 2.7;
      const sail = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.plasterWhite);
      sail.scale.set(1.15, 4.1, 0.06);
      sail.position.set(0.65, 3.1, 0.05);
      arm.add(spar, sail);
      hub.add(arm);
    }
    wmGroup.add(wmBase, wmTower, wmRoof, hub);
    this.staticGroup.add(wmGroup);
    this._windmillBlades = hub;

    // 2. Grand Lagoon Lighthouse on the SE shore
    const lhX2d = w2d * 0.85;
    const lhY2d = h2d * 0.72;
    const lhX = lhX2d * WORLD_TO_3D;
    const lhZ = lhY2d * WORLD_TO_3D;
    const lhY = Math.max(WATER_Y + 0.25, this.getTerrainHeight(lhX2d, lhY2d));

    const lhGroup = new THREE.Group();
    lhGroup.position.set(lhX, lhY, lhZ);

    const lhBase = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.stone);
    lhBase.scale.set(2.8, 2.4, 2.8);
    lhBase.position.y = 0.7;

    for (let i = 0; i < 5; i++) {
      const r = 2.25 - i * 0.16;
      const seg = new THREE.Mesh(
        this.sharedGeos.unitCyl,
        i % 2 === 0 ? this.sharedMats.plasterWhite : this.sharedMats.redCross
      );
      seg.scale.set(r, 2.15, r);
      seg.position.y = 2.4 + i * 2.1;
      seg.castShadow = true;
      lhGroup.add(seg);
    }

    const gallery = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.iron);
    gallery.scale.set(2.05, 0.28, 2.05);
    gallery.position.y = 12.1;

    const glass = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.cabinWin);
    glass.scale.set(1.32, 1.75, 1.32);
    glass.position.y = 13.05;

    const cap = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.iron);
    cap.scale.set(1.85, 1.35, 1.85);
    cap.position.y = 14.55;

    // Two opposing translucent golden additive light cones (castShadow = false, depthWrite = false)
    const beamGrp = new THREE.Group();
    beamGrp.position.y = 13.05;
    const beamGeo = new THREE.ConeGeometry(3.8, 34, 14, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this._staticDisposables.push(beamGeo, beamMat);

    const coneL = new THREE.Mesh(beamGeo, beamMat);
    coneL.rotation.z = Math.PI / 2;
    coneL.position.x = -17.5;
    const coneR = new THREE.Mesh(beamGeo, beamMat);
    coneR.rotation.z = -Math.PI / 2;
    coneR.position.x = 17.5;
    beamGrp.add(coneL, coneR);
    beamGrp.visible = false;

    lhGroup.add(lhBase, gallery, glass, cap, beamGrp);
    this.staticGroup.add(lhGroup);
    this._lighthouseBeam = beamGrp;
  }

  _buildSculptedTerrain(w3, h3, season) {
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const padX = 120;
    const padZ = 120;
    const geo = new THREE.PlaneGeometry(w3 + padX, h3 + padZ, 84, 56);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const halfW = w3 * 0.5;
    const halfH = h3 * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) + halfW;
      const vz = pos.getZ(i) + halfH;
      const h = this.getTerrainHeight(vx / WORLD_TO_3D, vz / WORLD_TO_3D);
      pos.setY(i, h);
    }
    geo.computeVertexNormals();

    // Rich painterly vertex coloring
    const norms = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const cBed = new THREE.Color(isWinter ? 0x64748b : 0x5c4b37);
    const cSand = new THREE.Color(isWinter ? 0xcbd5e1 : 0xdcc08c);
    const cGrassA = new THREE.Color(isWinter ? 0xe5eef9 : isAutumn ? 0xa38544 : 0x56964c);
    const cGrassB = new THREE.Color(isWinter ? 0xf8fbff : isAutumn ? 0xbe7b38 : 0x73b25a);
    const cHill = new THREE.Color(isWinter ? 0xdbe7f5 : isAutumn ? 0x8f6b3a : 0x457d42);
    const cRock = new THREE.Color(isWinter ? 0x94a3b8 : 0x7a7e78);
    const cPath = new THREE.Color(isWinter ? 0xd5dee8 : 0xcbb68d);
    const tmp = new THREE.Color();

    const zones = this._terrainMeta.zones;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) + halfW;
      const vz = pos.getZ(i) + halfH;
      const vy = pos.getY(i);
      const ny = norms.getY(i);
      const wx2d = vx / WORLD_TO_3D;
      const wy2d = vz / WORLD_TO_3D;

      const patch = valueNoise2D(vx * 0.055 + 2.1, vz * 0.055 - 4.3);
      tmp.copy(cGrassA).lerp(cGrassB, patch);

      // Hillside richness
      if (vy > 1.2) {
        tmp.lerp(cHill, smoothstep(1.2, 3.8, vy) * 0.65);
      }

      // Rocky steep slopes
      const slope = 1.0 - ny;
      if (slope > 0.06) {
        tmp.lerp(cRock, smoothstep(0.06, 0.24, slope) * 0.78);
      }

      // Warm sandy riverbanks & dark submerged riverbeds
      if (vy < 0.22) {
        const sandT = 1.0 - smoothstep(-0.22, 0.22, vy);
        tmp.lerp(cSand, sandT * 0.92);
      }
      if (vy < -0.35) {
        const bedT = smoothstep(-0.35, -1.05, vy);
        tmp.lerp(cBed, bedT * 0.85);
      }

      // Soft dirt/cobble transition around social/market/tavern zones
      if (vy > 0.15) {
        for (let zi = 0; zi < zones.length; zi++) {
          const z = zones[zi];
          if (!z.isCobble) continue;
          const d = Math.hypot((wx2d - z.x) / (z.hw * 1.1), (wy2d - z.y) / (z.hh * 1.1));
          if (d < 1.15) {
            tmp.lerp(cPath, (1.0 - smoothstep(0.65, 1.15, d)) * 0.65);
          }
        }
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const groundMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.groundDetailTex,
      bumpMap: this.groundBumpTex,
      bumpScale: 0.12,
      roughness: isWinter ? 0.82 : 0.92,
      metalness: 0.0,
    });

    this.groundMesh = new THREE.Mesh(geo, groundMat);
    this.groundMesh.position.set(halfW, 0, halfH);
    this.groundMesh.receiveShadow = true;
    this.staticGroup.add(this.groundMesh);
    this._staticDisposables.push(geo, groundMat);
  }

  _buildWaterPlane(w3, h3, waterMat) {
    const geo = new THREE.PlaneGeometry(w3 + 96, h3 + 96, 48, 32);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const depths = new Float32Array(pos.count);
    const halfW = w3 * 0.5;
    const halfH = h3 * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) + halfW;
      const vz = pos.getZ(i) + halfH;
      const th = this.getTerrainHeight(vx / WORLD_TO_3D, vz / WORLD_TO_3D);
      depths[i] = WATER_Y - th;
    }
    geo.setAttribute("aDepth", new THREE.BufferAttribute(depths, 1));

    const waterMesh = new THREE.Mesh(geo, waterMat);
    waterMesh.position.set(halfW, WATER_Y, halfH);
    waterMesh.renderOrder = 2;
    this.staticGroup.add(waterMesh);
    this._staticDisposables.push(geo);
  }

  _addZonePad(x, z, w, d, colorHex, cobblestone = false) {
    const y = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const mat = cobblestone
      ? new THREE.MeshStandardMaterial({ map: this.cobbleTex, color: colorHex, roughness: 0.88 })
      : this._getColorMat("pad", colorHex, { roughness: 0.94 });
    if (cobblestone) this._staticDisposables.push(mat);

    const pad = new THREE.Mesh(this.sharedGeos.unitBox, mat);
    pad.scale.set(w, 0.36, d);
    pad.position.set(x, y - 0.1, z);
    pad.receiveShadow = true;
    this.staticGroup.add(pad);
  }

  _addWoodenBridge3D(bx2d, by2d, rotated90 = false) {
    const x = bx2d * WORLD_TO_3D;
    const z = by2d * WORLD_TO_3D;
    const group = new THREE.Group();
    const baseY = WATER_Y + 0.15;
    group.position.set(x, baseY, z);
    if (rotated90) group.rotation.y = Math.PI / 2;

    const bridgeW = 8.4;
    const span = 15.0;

    // Register bridge for smooth walkable elevation
    this._bridges.push({
      x3: x,
      z3: z,
      rotated90,
      halfW: bridgeW * 0.5,
      halfSpan: span * 0.5,
      baseY,
    });

    const deckMat = this.sharedMats.woodDeck;
    const railMat = this.sharedMats.woodDark;

    // 7 arched plank segments for a smooth organic arch over the riverbed
    const segs = 7;
    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs - 0.5;
      const segZ = t * span;
      const archY = 0.55 + Math.cos(t * Math.PI) * 0.95;
      const tilt = Math.sin(t * Math.PI) * 0.24;
      const plank = new THREE.Mesh(this.sharedGeos.unitBox, deckMat);
      plank.scale.set(bridgeW, 0.32, span / segs + 0.22);
      plank.position.set(0, archY, segZ);
      plank.rotation.x = tilt;
      plank.castShadow = true;
      plank.receiveShadow = true;
      group.add(plank);
    }

    // Timber support piers reaching down into the carved riverbed
    for (const sx of [-bridgeW * 0.42, bridgeW * 0.42]) {
      for (const sz of [-span * 0.32, 0, span * 0.32]) {
        const pier = new THREE.Mesh(this.sharedGeos.unitCyl, railMat);
        pier.scale.set(0.28, 3.2, 0.28);
        pier.position.set(sx, -0.4, sz);
        pier.castShadow = true;
        group.add(pier);
      }
    }

    // Side posts & curved segmented railings
    for (const side of [-1, 1]) {
      const rx = side * (bridgeW * 0.5 - 0.25);
      for (let i = 0; i <= 4; i++) {
        const t = i / 4 - 0.5;
        const pz = t * (span - 0.8);
        const py = 0.55 + Math.cos(t * Math.PI) * 0.95;
        const post = new THREE.Mesh(this.sharedGeos.unitCyl, railMat);
        post.scale.set(0.16, 1.55, 0.16);
        post.position.set(rx, py + 0.78, pz);
        post.castShadow = true;
        group.add(post);
      }
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.5) / 4 - 0.5;
        const pz = t * (span - 0.8);
        const py = 0.55 + Math.cos(t * Math.PI) * 0.95;
        const tilt = Math.sin(t * Math.PI) * 0.22;
        const rail = new THREE.Mesh(this.sharedGeos.unitBox, railMat);
        rail.scale.set(0.22, 0.18, (span - 0.6) / 4 + 0.2);
        rail.position.set(rx, py + 1.48, pz);
        rail.rotation.x = tilt;
        rail.castShadow = true;
        group.add(rail);
      }
    }

    this.staticGroup.add(group);
  }

  // ---------- Instanced Nature Helpers ----------

  _queueTree(inst, x, z, season, type = "pine", scale = 1.0) {
    const y = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    if (y < WATER_Y + 0.18) return; // Don't spawn trees underwater

    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const rand = makeSeededRand(Math.floor(x * 73 + z * 191));
    const rotY = rand() * Math.PI * 2;
    const tiltX = (rand() - 0.5) * 0.08;
    const tiltZ = (rand() - 0.5) * 0.08;

    inst.trunks.push({
      x,
      y: y - 0.25,
      z,
      sx: scale * (0.9 + rand() * 0.2),
      sy: scale * (type === "pine" ? 1.05 : 0.95),
      sz: scale * (0.9 + rand() * 0.2),
      ry: rotY,
      rx: tiltX,
      rz: tiltZ,
      color: isWinter ? 0x574234 : 0x6b4226,
    });

    if (type === "pine") {
      // Multi-lobe organic sculpted conifer clusters (NOT flat single cones!)
      const palette = isWinter
        ? [0x2d4a43, 0x3b5c54, 0xdbeafe]
        : isAutumn
          ? [0x2f5e3b, 0x3f6b3a, 0x5c7a38]
          : [0x1c5c36, 0x247342, 0x2d8a4e];
      const tiers = [
        { oy: 3.6, r: 2.35, sy: 1.15, lobes: 4, spread: 0.72, col: palette[0] },
        { oy: 5.3, r: 1.85, sy: 1.10, lobes: 3, spread: 0.52, col: palette[1] },
        { oy: 6.9, r: 1.30, sy: 1.25, lobes: 1, spread: 0.0, col: palette[2] },
      ];
      for (const tier of tiers) {
        for (let k = 0; k < tier.lobes; k++) {
          const a = rotY + (k / Math.max(1, tier.lobes)) * Math.PI * 2;
          const ox = Math.cos(a) * tier.spread * scale;
          const oz = Math.sin(a) * tier.spread * scale;
          inst.pineLobes.push({
            x: x + ox,
            y: y + tier.oy * scale,
            z: z + oz,
            sx: tier.r * scale * (0.88 + rand() * 0.22),
            sy: tier.r * tier.sy * scale * 0.72,
            sz: tier.r * scale * (0.88 + rand() * 0.22),
            ry: rand() * Math.PI * 2,
            rx: (rand() - 0.5) * 0.2,
            rz: (rand() - 0.5) * 0.2,
            color: tier.col,
          });
        }
      }
    } else {
      // Lush multi-lobe organic oak canopy (5 overlapping rounded puffs)
      const palette = isWinter
        ? [0xdbe7f5, 0xeef5fc, 0xbfcfe0]
        : isAutumn
          ? [0xd97706, 0xea580c, 0xc2410c, 0xeab308]
          : [0x2a8c46, 0x3ba351, 0x1f7339, 0x4cb55c];
      const lobes = [
        [0, 5.2, 0, 2.35],
        [1.45, 4.75, 0.85, 1.75],
        [-1.35, 4.85, -0.75, 1.72],
        [-0.75, 4.65, 1.25, 1.58],
        [0.45, 6.45, -0.35, 1.65],
      ];
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lz, lr] = lobes[i];
        const ca = Math.cos(rotY);
        const sa = Math.sin(rotY);
        const rx = lx * ca - lz * sa;
        const rz = lx * sa + lz * ca;
        inst.oakLobes.push({
          x: x + rx * scale,
          y: y + ly * scale,
          z: z + rz * scale,
          sx: lr * scale * (0.92 + rand() * 0.16),
          sy: lr * scale * (0.82 + rand() * 0.16),
          sz: lr * scale * (0.92 + rand() * 0.16),
          ry: rand() * Math.PI * 2,
          rx: (rand() - 0.5) * 0.25,
          rz: (rand() - 0.5) * 0.25,
          color: palette[Math.floor(rand() * palette.length)],
        });
      }
    }
  }

  _queueRock(inst, x, z, scale = 1.0) {
    const y = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const rand = makeSeededRand(Math.floor(x * 131 + z * 59));
    const shades = [0x6b7280, 0x78716c, 0x64748b, 0x808782];
    inst.rocks.push({
      x,
      y: y + scale * 0.28,
      z,
      sx: scale * (1.05 + rand() * 0.4),
      sy: scale * (0.58 + rand() * 0.26),
      sz: scale * (0.95 + rand() * 0.35),
      ry: rand() * Math.PI * 2,
      rx: (rand() - 0.5) * 0.35,
      rz: (rand() - 0.5) * 0.35,
      color: shades[Math.floor(rand() * shades.length)],
    });
  }

  _queueBush(inst, x, z, scale = 1.0, season = "primavera") {
    const y = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    if (y < WATER_Y + 0.15) return;
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const rand = makeSeededRand(Math.floor(x * 97 + z * 211));
    const col = isWinter ? 0xd5e3f0 : isAutumn ? 0xb45309 : rand() > 0.45 ? 0x26733e : 0x358c47;
    inst.bushes.push({
      x,
      y: y + scale * 0.55,
      z,
      sx: scale * (1.15 + rand() * 0.35),
      sy: scale * (0.72 + rand() * 0.2),
      sz: scale * (1.05 + rand() * 0.35),
      ry: rand() * Math.PI * 2,
      rx: 0,
      rz: 0,
      color: col,
    });
  }

  _populateForestZone(inst, zx, zz, season) {
    // Multi-layered pine & oak forest ring around the carved forest lake
    for (let i = 0; i < 34; i++) {
      const ang = (i / 34) * Math.PI * 2 + (i % 3) * 0.19;
      const rad = 14.5 + (i % 4) * 5.2;
      const tx = zx + Math.cos(ang) * rad;
      const tz = zz + Math.sin(ang) * rad * 0.80;
      this._queueTree(inst, tx, tz, season, i % 3 === 0 ? "oak" : "pine", 0.85 + (i % 4) * 0.14);
    }

    // Rocks & bushes nestled around the pond bank
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + 0.25;
      const rad = 12.2 + (i % 2) * 3.4;
      const rx = zx + Math.cos(ang) * rad;
      const rz = zz + Math.sin(ang) * rad * 0.82;
      if (i % 2 === 0) {
        this._queueRock(inst, rx, rz, 0.85 + (i % 3) * 0.32);
      } else {
        this._queueBush(inst, rx, rz, 1.05, season);
      }
    }
  }

  _populateScenicNature(inst, w2d, h2d, season) {
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const w3 = w2d * WORLD_TO_3D;
    const h3 = h2d * WORLD_TO_3D;
    const rand = makeSeededRand(42069);

    const zones = this._terrainMeta.zones;
    const buildings = this._terrainMeta.buildings;

    const isNearStructure = (wx2d, wy2d, pad = 28) => {
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (z.isForest) continue;
        if (Math.abs(wx2d - z.x) < z.hw + pad && Math.abs(wy2d - z.y) < z.hh + pad) return true;
      }
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (Math.hypot(wx2d - b.x, wy2d - b.y) < 48 + pad) return true;
      }
      return false;
    };

    // Scenic perimeter & hillside trees (using InstancedMesh — practically free!)
    for (let i = 0; i < 65; i++) {
      const wx2d = 24 + rand() * (w2d - 48);
      const wy2d = 24 + rand() * (h2d - 48);
      if (isNearStructure(wx2d, wy2d, 26)) continue;
      const h = this.getTerrainHeight(wx2d, wy2d);
      if (h < 0.35) continue;
      // Favor scenic hills & outskirts
      const edgeDist = Math.min(wx2d, w2d - wx2d, wy2d, h2d - wy2d);
      if (edgeDist > 180 && h < 1.0 && rand() > 0.22) continue;
      this._queueTree(inst, wx2d * WORLD_TO_3D, wy2d * WORLD_TO_3D, season, rand() > 0.45 ? "pine" : "oak", 0.85 + rand() * 0.42);
    }

    // Riverbank & hillside boulders
    for (let i = 0; i < 48; i++) {
      const wx2d = 25 + rand() * (w2d - 50);
      const wy2d = 25 + rand() * (h2d - 50);
      if (isNearStructure(wx2d, wy2d, 12)) continue;
      const h = this.getTerrainHeight(wx2d, wy2d);
      if ((h > -0.22 && h < 0.30) || h > 1.8) {
        this._queueRock(inst, wx2d * WORLD_TO_3D, wy2d * WORLD_TO_3D, 0.75 + rand() * 0.95);
      }
    }

    // Lush meadow grass tufts & wildflowers (InstancedMesh)
    const grassPalette = isWinter
      ? [0xdbeafe, 0xcbd5e1]
      : isAutumn
        ? [0xb5893a, 0xc99c47, 0x8c7a38]
        : [0x4ca346, 0x62b852, 0x3d8a3b, 0x7ac95e];
    const flowerPalette = isAutumn
      ? [0xf59e0b, 0xea580c, 0xfef08a]
      : [0xfef08a, 0xf472b6, 0xf8fafc, 0xc084fc, 0x60a5fa];

    const grassCount = 460;
    for (let i = 0; i < grassCount; i++) {
      const wx2d = 20 + rand() * (w2d - 40);
      const wy2d = 20 + rand() * (h2d - 40);
      if (isNearStructure(wx2d, wy2d, 4)) continue;
      const h = this.getTerrainHeight(wx2d, wy2d);
      if (h < 0.16) continue;
      const gx = wx2d * WORLD_TO_3D;
      const gz = wy2d * WORLD_TO_3D;
      const s = 0.65 + rand() * 0.7;
      inst.grass.push({
        x: gx,
        y: h - 0.05,
        z: gz,
        sx: s,
        sy: s * (0.75 + rand() * 0.55),
        sz: s,
        ry: rand() * Math.PI * 2,
        rx: (rand() - 0.5) * 0.25,
        rz: (rand() - 0.5) * 0.25,
        color: grassPalette[Math.floor(rand() * grassPalette.length)],
      });

      if (!isWinter && rand() < 0.26) {
        inst.flowers.push({
          x: gx + (rand() - 0.5) * 0.4,
          y: h + s * 0.72,
          z: gz + (rand() - 0.5) * 0.4,
          sx: 0.9 + rand() * 0.4,
          sy: 0.75 + rand() * 0.3,
          sz: 0.9 + rand() * 0.4,
          ry: rand() * Math.PI * 2,
          rx: 0,
          rz: 0,
          color: flowerPalette[Math.floor(rand() * flowerPalette.length)],
        });
      }
    }

    // Scattered natural bushes
    for (let i = 0; i < 36; i++) {
      const wx2d = 25 + rand() * (w2d - 50);
      const wy2d = 25 + rand() * (h2d - 50);
      if (isNearStructure(wx2d, wy2d, 16)) continue;
      const h = this.getTerrainHeight(wx2d, wy2d);
      if (h < 0.25) continue;
      this._queueBush(inst, wx2d * WORLD_TO_3D, wy2d * WORLD_TO_3D, 0.75 + rand() * 0.6, season);
    }
  }

  _buildInstancedLayer(geo, mat, items, castShadow = true, receiveShadow = true) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      dummy.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.setHex(it.color ?? 0xffffff);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.staticGroup.add(mesh);
    return mesh;
  }

  _makeWindSwayMaterial(baseOpts, swayAmp = 0.14, swaySpeed = 2.0) {
    const mat = new THREE.MeshStandardMaterial(baseOpts);
    const uTime = { value: 0 };
    this.windUniforms.push(uTime);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uTime;
      shader.vertexShader = `uniform float uWindTime;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float windMask = clamp(position.y, 0.0, 2.0);
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float wPhase = uWindTime * ${swaySpeed.toFixed(2)} + instOrigin.x * 0.35 + instOrigin.z * 0.28;
        transformed.x += sin(wPhase) * ${swayAmp.toFixed(3)} * windMask;
        transformed.z += cos(wPhase * 0.82) * ${(swayAmp * 0.65).toFixed(3)} * windMask;`
      );
    };
    this._staticDisposables.push(mat);
    return mat;
  }

  _commitInstancedEnvironment(inst, season) {
    const isWinter = season.includes("invierno");
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, flatShading: true });
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90 });
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });
    const grassMat = this._makeWindSwayMaterial(
      { color: 0xffffff, roughness: 0.88, flatShading: true },
      isWinter ? 0.04 : 0.11,
      1.9
    );
    const cropMat = this._makeWindSwayMaterial(
      { color: 0xffffff, roughness: 0.84 },
      isWinter ? 0.03 : 0.14,
      2.2
    );
    this._staticDisposables.push(trunkMat, foliageMat, rockMat, fenceMat, flowerMat);

    this._buildInstancedLayer(this.sharedGeos.trunk, trunkMat, inst.trunks, true, true);
    this._buildInstancedLayer(this.sharedGeos.foliageLobe, foliageMat, inst.pineLobes, true, true);
    this._buildInstancedLayer(this.sharedGeos.foliageLobe, foliageMat, inst.oakLobes, true, true);
    this._buildInstancedLayer(this.sharedGeos.foliageLobe, foliageMat, inst.bushes, true, true);
    this._buildInstancedLayer(this.sharedGeos.rock, rockMat, inst.rocks, true, true);
    this._buildInstancedLayer(this.sharedGeos.grassBlade, grassMat, inst.grass, false, true);
    this._buildInstancedLayer(this.sharedGeos.flowerHead, flowerMat, inst.flowers, false, false);
    this._buildInstancedLayer(this.sharedGeos.fencePost, fenceMat, inst.fencePosts, true, true);
    this._buildInstancedLayer(this.sharedGeos.cropStalk, cropMat, inst.cropStalks, false, true);
    this._buildInstancedLayer(this.sharedGeos.cropHead, cropMat, inst.cropStalks, false, true);
  }

  // ---------- Stylized PBR Buildings & Landmarks ----------

  _addPlaza3D(zx, zz, radius, waterMat) {
    const baseY = this.getTerrainHeight(zx / WORLD_TO_3D, zz / WORLD_TO_3D);
    const plazaMat = new THREE.MeshStandardMaterial({
      map: this.cobbleTex,
      color: 0xebe6dc,
      roughness: 0.86,
    });
    this._staticDisposables.push(plazaMat);

    const plazaPad = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius + 0.8, 0.45, 32), plazaMat);
    plazaPad.position.set(zx, baseY - 0.1, zz);
    plazaPad.receiveShadow = true;
    this.staticGroup.add(plazaPad);
    this._staticDisposables.push(plazaPad.geometry);

    // Multi-tier sculpted stone fountain
    const stoneMat = this.sharedMats.stone;
    const trimMat = this.sharedMats.stoneLight;

    const fGroup = new THREE.Group();
    fGroup.position.set(zx, baseY + 0.1, zz);

    const baseStep = new THREE.Mesh(this.sharedGeos.unitCyl, trimMat);
    baseStep.scale.set(6.8, 0.45, 6.8);
    baseStep.position.y = 0.22;
    baseStep.receiveShadow = true;
    fGroup.add(baseStep);

    const basin = new THREE.Mesh(this.sharedGeos.unitCyl, stoneMat);
    basin.scale.set(5.8, 1.25, 5.8);
    basin.position.y = 0.92;
    basin.castShadow = true;
    basin.receiveShadow = true;
    fGroup.add(basin);

    const fWaterMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.14,
      metalness: 0.2,
      transparent: true,
      opacity: 0.86,
    });
    this._staticDisposables.push(fWaterMat);

    const fWater = new THREE.Mesh(this.sharedGeos.unitCyl, fWaterMat);
    fWater.scale.set(5.05, 1.32, 5.05);
    fWater.position.y = 0.96;
    fGroup.add(fWater);

    const pillar = new THREE.Mesh(this.sharedGeos.unitCyl, trimMat);
    pillar.scale.set(0.95, 2.8, 0.95);
    pillar.position.y = 2.4;
    pillar.castShadow = true;
    fGroup.add(pillar);

    const upperBasin = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 1.45, 0.68, 18), stoneMat);
    upperBasin.position.y = 3.6;
    upperBasin.castShadow = true;
    fGroup.add(upperBasin);
    this._staticDisposables.push(upperBasin.geometry);

    const upperWater = new THREE.Mesh(this.sharedGeos.unitCyl, fWaterMat);
    upperWater.scale.set(2.05, 0.72, 2.05);
    upperWater.position.y = 3.62;
    fGroup.add(upperWater);

    const finial = new THREE.Mesh(this.sharedGeos.lowSphere, trimMat);
    finial.scale.setScalar(0.65);
    finial.position.y = 4.55;
    fGroup.add(finial);

    this.staticGroup.add(fGroup);

    // Animated sparkling fountain water jets
    for (let i = 0; i < 16; i++) {
      const drop = new THREE.Mesh(this.sharedGeos.dropSphere, this.sharedMats.jetDrop);
      drop.position.set(zx, baseY + 4.7, zz);
      this.staticGroup.add(drop);
      this.fountainJets.push({
        mesh: drop,
        cx: zx,
        cz: zz,
        groundY: baseY + 0.1,
        angle: (i / 16) * Math.PI * 2,
        phase: (i % 4) * 0.25,
        radius: i % 2 === 0 ? 3.5 : 1.7,
        baseY: i % 2 === 0 ? 4.7 : 3.9,
      });
    }

    // 4 Warm Street Lanterns + Cozy Benches around the plaza
    const lanternDist = Math.max(10.5, radius * 0.72);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const lx = zx + Math.cos(ang) * lanternDist;
      const lz = zz + Math.sin(ang) * lanternDist;
      this._addStreetLantern3D(lx, lz, i < 2);

      // Wooden bench facing the fountain
      const bAng = ang + Math.PI / 4;
      const bx = zx + Math.cos(bAng) * (radius * 0.56);
      const bz = zz + Math.sin(bAng) * (radius * 0.56);
      this._addBench3D(bx, bz, Math.atan2(zx - bx, zz - bz));
    }
  }

  _addBench3D(x, z, rotY) {
    const y = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const g = new THREE.Group();
    g.position.set(x, y + 0.1, z);
    g.rotation.y = rotY;

    const seat = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDeck);
    seat.scale.set(2.6, 0.16, 0.72);
    seat.position.y = 0.62;
    seat.castShadow = true;
    const back = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDeck);
    back.scale.set(2.6, 0.55, 0.14);
    back.position.set(0, 1.02, -0.32);
    back.rotation.x = -0.15;
    g.add(seat, back);

    for (const sx of [-1.05, 1.05]) {
      const leg = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.iron);
      leg.scale.set(0.14, 0.62, 0.65);
      leg.position.set(sx, 0.31, 0);
      g.add(leg);
    }
    this.staticGroup.add(g);
  }

  _addStreetLantern3D(x, z, withPointLight = false) {
    const y = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const ironMat = this.sharedMats.iron;
    const pole = new THREE.Mesh(this.sharedGeos.unitCyl, ironMat);
    pole.scale.set(0.16, 4.7, 0.16);
    pole.position.y = 2.3;
    pole.castShadow = true;
    group.add(pole);

    const arm = new THREE.Mesh(this.sharedGeos.unitBox, ironMat);
    arm.scale.set(0.85, 0.14, 0.14);
    arm.position.set(0.35, 4.55, 0);
    group.add(arm);

    const cap = new THREE.Mesh(this.sharedGeos.pineTier, ironMat);
    cap.scale.set(0.42, 0.24, 0.42);
    cap.position.set(0.68, 4.62, 0);
    group.add(cap);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    this._staticDisposables.push(bulbMat);
    this.nightWindowMats.push(bulbMat);

    const bulb = new THREE.Mesh(this.sharedGeos.lowSphere, bulbMat);
    bulb.scale.setScalar(0.28);
    bulb.position.set(0.68, 4.22, 0);
    group.add(bulb);

    const glow = makeGlowSprite("rgba(251,191,36,0.88)", 96);
    glow.position.set(0.68, 4.22, 0);
    glow.scale.set(4.0, 4.0, 1);
    glow.material.opacity = 0.15;
    group.add(glow);
    this.nightLanternGlows.push(glow);

    if (withPointLight) {
      const pt = new THREE.PointLight(0xffb74d, 0, 28, 1.5);
      pt.position.set(0.68, 4.15, 0);
      group.add(pt);
      this.nightLanternLights.push(pt);
    }

    this.staticGroup.add(group);
  }

  _addMullionedWindow(parent, x, y, z, w, h, d, winMat, rotY = 0) {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = rotY;

    const glass = new THREE.Mesh(this.sharedGeos.unitBox, winMat);
    glass.scale.set(w, h, d);
    wg.add(glass);

    // Timber outer frame & cross mullions
    const frameMat = this.sharedMats.timber;
    const barH = new THREE.Mesh(this.sharedGeos.unitBox, frameMat);
    barH.scale.set(w + 0.14, 0.10, d + 0.06);
    const barV = new THREE.Mesh(this.sharedGeos.unitBox, frameMat);
    barV.scale.set(0.10, h + 0.14, d + 0.06);
    const sill = new THREE.Mesh(this.sharedGeos.unitBox, frameMat);
    sill.scale.set(w + 0.26, 0.14, d + 0.2);
    sill.position.y = -h * 0.5 - 0.05;
    wg.add(barH, barV, sill);

    parent.add(wg);
  }

  _addHouse3D(inst, x, z, roofColor, w = 8.5, h = 5.2, d = 7.0, withFence = false) {
    const baseY = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    const stoneMat = this.sharedMats.stone;
    const wallMat = this.sharedMats.plasterWarm;
    const timberMat = this.sharedMats.timber;
    const roofMat = this._getColorMat("roof", roofColor, { roughness: 0.76 });
    const brickMat = this.sharedMats.brick;

    const winMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.12,
      roughness: 0.22,
    });
    this._staticDisposables.push(winMat);
    this.nightWindowMats.push(winMat);

    // Deep stone foundation plinth (extends -0.75 below ground so cottage never floats on slopes)
    const base = new THREE.Mesh(this.sharedGeos.unitBox, stoneMat);
    base.scale.set(w + 0.6, 1.35, d + 0.6);
    base.position.y = -0.12;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    // Main plaster wall body
    const wall = new THREE.Mesh(this.sharedGeos.unitBox, wallMat);
    wall.scale.set(w, h, d);
    wall.position.y = 0.55 + h * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    // Timber corner posts & horizontal beam
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(this.sharedGeos.unitBox, timberMat);
        post.scale.set(0.32, h + 0.1, 0.32);
        post.position.set(sx * (w * 0.5 + 0.02), 0.55 + h * 0.5, sz * (d * 0.5 + 0.02));
        group.add(post);
      }
    }
    const belt = new THREE.Mesh(this.sharedGeos.unitBox, timberMat);
    belt.scale.set(w + 0.2, 0.26, d + 0.2);
    belt.position.y = 0.55 + h * 0.56;
    group.add(belt);

    // Overhanging pitched timber roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.85, h * 0.74, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.55 + h + h * 0.34;
    roof.castShadow = true;
    roof.receiveShadow = true;
    group.add(roof);
    this._staticDisposables.push(roof.geometry);

    // Brick chimney with cap
    const chimney = new THREE.Mesh(this.sharedGeos.unitBox, brickMat);
    chimney.scale.set(1.1, h * 0.75, 1.1);
    chimney.position.set(w * 0.26, 0.55 + h + h * 0.32, -d * 0.18);
    chimney.castShadow = true;
    group.add(chimney);

    const chimCap = new THREE.Mesh(this.sharedGeos.unitBox, stoneMat);
    chimCap.scale.set(1.32, 0.22, 1.32);
    chimCap.position.set(w * 0.26, 0.55 + h + h * 0.70, -d * 0.18);
    group.add(chimCap);

    // Framed timber door & stone doorstep
    const door = new THREE.Mesh(this.sharedGeos.unitBox, timberMat);
    door.scale.set(1.65, 2.75, 0.24);
    door.position.set(0, 0.55 + 1.38, d * 0.5 + 0.08);
    group.add(door);

    const step = new THREE.Mesh(this.sharedGeos.unitBox, stoneMat);
    step.scale.set(2.4, 0.42, 1.2);
    step.position.set(0, 0.2, d * 0.5 + 0.62);
    step.receiveShadow = true;
    group.add(step);

    // Warm night-glowing mullioned windows
    this._addMullionedWindow(group, -w * 0.28, 0.55 + h * 0.52, d * 0.5 + 0.08, 1.35, 1.35, 0.16, winMat, 0);
    this._addMullionedWindow(group, w * 0.28, 0.55 + h * 0.52, d * 0.5 + 0.08, 1.35, 1.35, 0.16, winMat, 0);
    this._addMullionedWindow(group, -w * 0.5 - 0.08, 0.55 + h * 0.52, 0, 1.35, 1.35, 0.16, winMat, Math.PI / 2);
    this._addMullionedWindow(group, w * 0.5 + 0.08, 0.55 + h * 0.52, 0, 1.35, 1.35, 0.16, winMat, Math.PI / 2);

    // Cozy front picket fence (posts batched into InstancedMesh!)
    if (withFence && inst) {
      const fz = d * 0.5 + 2.4;
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(this.sharedGeos.unitBox, timberMat);
        rail.scale.set(w * 0.34, 0.14, 0.12);
        rail.position.set(side * (w * 0.32), 0.95, fz);
        group.add(rail);
        for (let k = 0; k < 3; k++) {
          const px = x + side * (w * 0.18 + k * 1.15);
          const pz = z + fz;
          const py = this.getTerrainHeight(px / WORLD_TO_3D, pz / WORLD_TO_3D);
          inst.fencePosts.push({ x: px, y: py, z: pz, sx: 1, sy: 1, sz: 1, ry: 0, color: 0x6b3e1b });
        }
      }
    }

    this.staticGroup.add(group);
  }

  _addTownHall3D(x, z) {
    const baseY = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    const stoneMat = this.sharedMats.stone;
    const wallMat = this.sharedMats.marble;
    const roofMat = this.sharedMats.civicRoof;
    const goldMat = this.sharedMats.gold;
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.16,
      roughness: 0.22,
    });
    this._staticDisposables.push(winMat);
    this.nightWindowMats.push(winMat);

    // Deep grand stone steps
    const step1 = new THREE.Mesh(this.sharedGeos.unitBox, stoneMat);
    step1.scale.set(17.8, 1.25, 13.8);
    step1.position.y = -0.15;
    step1.receiveShadow = true;
    group.add(step1);

    const step2 = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.stoneLight);
    step2.scale.set(16.2, 0.48, 12.2);
    step2.position.y = 0.72;
    step2.receiveShadow = true;
    group.add(step2);

    // 2-story civic hall body
    const body = new THREE.Mesh(this.sharedGeos.unitBox, wallMat);
    body.scale.set(14.8, 8.8, 10.6);
    body.position.y = 0.96 + 4.4;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Cornice belt
    const cornice = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.stoneLight);
    cornice.scale.set(15.4, 0.42, 11.2);
    cornice.position.y = 9.75;
    group.add(cornice);

    // Royal blue hipped roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(11.8, 4.7, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 9.8 + 2.35;
    roof.castShadow = true;
    group.add(roof);
    this._staticDisposables.push(roof.geometry);

    // Front classical portico columns + porch roof
    for (const cx of [-4.5, -1.8, 1.8, 4.5]) {
      const col = new THREE.Mesh(this.sharedGeos.unitCyl, wallMat);
      col.scale.set(0.40, 5.2, 0.40);
      col.position.set(cx, 3.55, 5.95);
      col.castShadow = true;
      group.add(col);
    }

    // Arched grand entrance doorway
    const door = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDark);
    door.scale.set(2.6, 3.2, 0.3);
    door.position.set(0, 2.55, 5.38);
    group.add(door);

    const doorArch = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.woodDark);
    doorArch.rotation.x = Math.PI / 2;
    doorArch.scale.set(1.3, 0.32, 1.3);
    doorArch.position.set(0, 4.15, 5.38);
    group.add(doorArch);

    // Golden clock with glowing face
    const clockRim = new THREE.Mesh(this.sharedGeos.unitCyl, goldMat);
    clockRim.rotation.x = Math.PI / 2;
    clockRim.scale.set(1.38, 0.25, 1.38);
    clockRim.position.set(0, 7.9, 5.42);
    group.add(clockRim);

    const clockFaceMat = new THREE.MeshStandardMaterial({
      color: 0xfefce8,
      emissive: 0xfde68a,
      emissiveIntensity: 0.35,
    });
    this._staticDisposables.push(clockFaceMat);
    const clockFace = new THREE.Mesh(this.sharedGeos.unitCyl, clockFaceMat);
    clockFace.rotation.x = Math.PI / 2;
    clockFace.scale.set(1.12, 0.28, 1.12);
    clockFace.position.set(0, 7.9, 5.46);
    group.add(clockFace);

    // 2-story mullioned windows
    for (const wy of [3.3, 6.9]) {
      for (const wx of [-5.2, -2.8, 2.8, 5.2]) {
        if (wy < 4 && Math.abs(wx) < 3.2) continue;
        this._addMullionedWindow(group, wx, wy, 5.36, 1.4, 1.85, 0.2, winMat, 0);
      }
    }

    // Golden flagpole & waving cloth flag
    const pole = new THREE.Mesh(this.sharedGeos.unitCyl, goldMat);
    pole.scale.set(0.11, 4.4, 0.11);
    pole.position.set(0, 14.4, 0);
    group.add(pole);

    const flagGeo = new THREE.PlaneGeometry(3.4, 1.85, 8, 2);
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      emissive: 0x1e40af,
      emissiveIntensity: 0.22,
      side: THREE.DoubleSide,
      roughness: 0.65,
    });
    this._staticDisposables.push(flagGeo, flagMat);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(1.75, 15.6, 0);
    group.add(flag);
    this.wavingFlags.push({ mesh: flag, basePositions: Float32Array.from(flagGeo.attributes.position.array) });

    this.staticGroup.add(group);

    // Flanking civic lanterns
    this._addStreetLantern3D(x - 6.8, z + 7.2, true);
    this._addStreetLantern3D(x + 6.8, z + 7.2, false);
  }

  _addClassicalBuilding3D(x, z, roofColor, w = 13, h = 7.2, d = 9.5) {
    const baseY = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    const marbleMat = this.sharedMats.marble;
    const stoneMat = this.sharedMats.stoneLight;
    const roofMat = this._getColorMat("roof", roofColor, { roughness: 0.68 });
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.14,
      roughness: 0.22,
    });
    this._staticDisposables.push(winMat);
    this.nightWindowMats.push(winMat);

    // Deep stone plinth & steps
    const steps = new THREE.Mesh(this.sharedGeos.unitBox, stoneMat);
    steps.scale.set(w + 2.2, 1.5, d + 2.5);
    steps.position.y = 0.05;
    steps.receiveShadow = true;
    group.add(steps);

    // Main body
    const body = new THREE.Mesh(this.sharedGeos.unitBox, marbleMat);
    body.scale.set(w, h, d - 1.5);
    body.position.set(0, 0.8 + h * 0.5, -0.7);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // 4 classical columns
    const colXs = [-w * 0.38, -w * 0.14, w * 0.14, w * 0.38];
    for (const cx of colXs) {
      const col = new THREE.Mesh(this.sharedGeos.unitCyl, marbleMat);
      col.scale.set(0.44, h, 0.44);
      col.position.set(cx, 0.8 + h * 0.5, d * 0.5 - 0.1);
      col.castShadow = true;
      group.add(col);
    }

    // Entablature & pediment roof
    const entab = new THREE.Mesh(this.sharedGeos.unitBox, stoneMat);
    entab.scale.set(w + 0.9, 0.72, d + 0.6);
    entab.position.y = 0.8 + h + 0.36;
    entab.castShadow = true;
    group.add(entab);

    const pediment = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.75, 3.3, 4), roofMat);
    pediment.rotation.y = Math.PI / 4;
    pediment.position.y = 0.8 + h + 2.35;
    pediment.castShadow = true;
    group.add(pediment);
    this._staticDisposables.push(pediment.geometry);

    for (const wx of [-w * 0.28, w * 0.28]) {
      this._addMullionedWindow(group, wx, 0.8 + h * 0.5, d * 0.5 - 1.4, 1.5, 2.8, 0.2, winMat, 0);
    }

    this.staticGroup.add(group);
  }

  _addInfirmary3D(x, z) {
    const baseY = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    const whiteMat = this.sharedMats.plasterWhite;
    const skyRoofMat = this.sharedMats.skyRoof;
    const redMat = this.sharedMats.redCross;
    const winMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0xfde68a,
      emissiveIntensity: 0.16,
      roughness: 0.22,
    });
    this._staticDisposables.push(winMat);
    this.nightWindowMats.push(winMat);

    const base = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.stone);
    base.scale.set(11.4, 1.25, 8.8);
    base.position.y = -0.05;
    base.receiveShadow = true;
    group.add(base);

    const body = new THREE.Mesh(this.sharedGeos.unitBox, whiteMat);
    body.scale.set(10.5, 5.8, 7.8);
    body.position.y = 0.58 + 2.9;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.9, 3.3, 4), skyRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 6.38 + 1.65;
    roof.castShadow = true;
    group.add(roof);
    this._staticDisposables.push(roof.geometry);

    // Bold 3D Red Cross
    const crossV = new THREE.Mesh(this.sharedGeos.unitBox, redMat);
    crossV.scale.set(0.66, 2.15, 0.26);
    crossV.position.set(0, 4.45, 4.02);
    const crossH = new THREE.Mesh(this.sharedGeos.unitBox, redMat);
    crossH.scale.set(2.15, 0.66, 0.26);
    crossH.position.set(0, 4.45, 4.02);
    group.add(crossV, crossH);

    const door = new THREE.Mesh(this.sharedGeos.unitBox, this._getColorMat("door", 0x0369a1, { roughness: 0.65 }));
    door.scale.set(1.7, 2.6, 0.22);
    door.position.set(0, 1.88, 3.96);
    group.add(door);

    for (const wx of [-3.3, 3.3]) {
      this._addMullionedWindow(group, wx, 3.45, 3.96, 1.6, 1.5, 0.2, winMat, 0);
    }

    this.staticGroup.add(group);
  }

  _addFarm3D(inst, zx, zz, w, d, season) {
    const isWinter = season.includes("invierno");
    const isAutumn = season.includes("oto");
    const baseY = this.getTerrainHeight(zx / WORLD_TO_3D, zz / WORLD_TO_3D);

    const soilMat = this._getColorMat("soil", isWinter ? 0x94a3b8 : 0x5c3d22, { roughness: 0.96 });
    const fenceMat = this.sharedMats.timber;
    const cropCol = isWinter ? 0xcbd5e1 : isAutumn ? 0xeab308 : 0x84cc16;

    const base = new THREE.Mesh(this.sharedGeos.unitBox, soilMat);
    base.scale.set(w, 0.36, d);
    base.position.set(zx, baseY - 0.08, zz);
    base.receiveShadow = true;
    this.staticGroup.add(base);

    // Raised soil rows + instanced swaying wheat/crop stalks
    const rows = 6;
    const rand = makeSeededRand(Math.floor(zx * 17 + zz * 31));
    for (let r = 0; r < rows; r++) {
      const rz = -d * 0.36 + (r / (rows - 1)) * (d * 0.72);
      const ridge = new THREE.Mesh(this.sharedGeos.unitBox, soilMat);
      ridge.scale.set(w * 0.62, 0.26, 1.35);
      ridge.position.set(zx - w * 0.1, baseY + 0.14, zz + rz);
      ridge.receiveShadow = true;
      this.staticGroup.add(ridge);

      for (let c = 0; c < 14; c++) {
        const cx = zx - w * 0.39 + (c / 13) * (w * 0.58) + (rand() - 0.5) * 0.4;
        const cz = zz + rz + (rand() - 0.5) * 0.5;
        const cy = this.getTerrainHeight(cx / WORLD_TO_3D, cz / WORLD_TO_3D);
        inst.cropStalks.push({
          x: cx,
          y: cy + 0.12,
          z: cz,
          sx: 0.85 + rand() * 0.35,
          sy: 0.8 + rand() * 0.45,
          sz: 0.85 + rand() * 0.35,
          ry: rand() * Math.PI * 2,
          color: cropCol,
        });
      }
    }

    // Wooden perimeter fence rails + instanced posts
    const hw = w * 0.49;
    const hd = d * 0.49;
    const rails = [
      [0, -hd, w, 0.14, 0.14],
      [0, hd, w, 0.14, 0.14],
      [-hw, 0, 0.14, 0.14, d],
      [hw, 0, 0.14, 0.14, d],
    ];
    for (const [rx, rz, rw, rh, rd] of rails) {
      const r1 = new THREE.Mesh(this.sharedGeos.unitBox, fenceMat);
      r1.scale.set(rw, rh, rd);
      r1.position.set(zx + rx, baseY + 0.95, zz + rz);
      const r2 = new THREE.Mesh(this.sharedGeos.unitBox, fenceMat);
      r2.scale.set(rw, rh, rd);
      r2.position.set(zx + rx, baseY + 0.52, zz + rz);
      this.staticGroup.add(r1, r2);
    }

    // Perimeter fence posts batched into InstancedMesh
    for (let px = -hw; px <= hw; px += 4.2) {
      for (const pz of [-hd, hd]) {
        const y = this.getTerrainHeight((zx + px) / WORLD_TO_3D, (zz + pz) / WORLD_TO_3D);
        inst.fencePosts.push({ x: zx + px, y, z: zz + pz, sx: 1, sy: 1, sz: 1, color: 0x6b3e1b });
      }
    }
    for (let pz = -hd + 4.2; pz < hd; pz += 4.2) {
      for (const px of [-hw, hw]) {
        const y = this.getTerrainHeight((zx + px) / WORLD_TO_3D, (zz + pz) / WORLD_TO_3D);
        inst.fencePosts.push({ x: zx + px, y, z: zz + pz, sx: 1, sy: 1, sz: 1, color: 0x6b3e1b });
      }
    }

    // Little farm barn & barrels
    this._addHouse3D(inst, zx + w * 0.3, zz - d * 0.12, 0xb91c1c, 6.2, 4.2, 5.4, false);
    this._addBarrelCluster3D(zx + w * 0.26, zz + d * 0.24);
  }

  _addMarketStall3D(x, z, canopyColor) {
    const baseY = this.getTerrainHeight(x / WORLD_TO_3D, z / WORLD_TO_3D);
    const group = new THREE.Group();
    group.position.set(x, baseY, z);
    const woodMat = this.sharedMats.timber;
    const canopyMat = this._getColorMat("canopy", canopyColor, { roughness: 0.78 });

    const counter = new THREE.Mesh(this.sharedGeos.unitBox, woodMat);
    counter.scale.set(4.4, 1.2, 2.0);
    counter.position.y = 0.6;
    counter.castShadow = true;
    group.add(counter);

    for (const sx of [-2.0, 2.0]) {
      const post = new THREE.Mesh(this.sharedGeos.unitCyl, woodMat);
      post.scale.set(0.11, 3.0, 0.11);
      post.position.set(sx, 1.5, -0.8);
      group.add(post);
    }
    const canopy = new THREE.Mesh(this.sharedGeos.unitBox, canopyMat);
    canopy.scale.set(4.8, 0.18, 2.8);
    canopy.position.set(0, 3.05, 0.1);
    canopy.rotation.x = 0.18;
    canopy.castShadow = true;
    group.add(canopy);
    this.staticGroup.add(group);
  }

  _addBarrelCluster3D(x, z) {
    const barrelMat = this.sharedMats.woodDeck;
    for (const [ox, oz] of [[0, 0], [1.1, 0.3], [0.4, 1.1]]) {
      const y = this.getTerrainHeight((x + ox) / WORLD_TO_3D, (z + oz) / WORLD_TO_3D);
      const b = new THREE.Mesh(this.sharedGeos.barrel, barrelMat);
      b.position.set(x + ox, y + 0.56, z + oz);
      b.castShadow = true;
      this.staticGroup.add(b);
    }
  }

  // ---------- Organic Non-Blocky Characters (Beings) & Transports ----------

  _createBeingMesh(being) {
    const group = new THREE.Group();
    const isGuard = being.role === "Guardia";
    const bodyHex = isGuard ? "#1d4ed8" : being.color || "#38bdf8";

    const charRoot = new THREE.Group();
    group.add(charRoot);

    const tunicMat = this._getColorMat("tunic", bodyHex, { roughness: 0.72 });
    const pantsMat = isGuard ? this.sharedMats.pantsGuard : this.sharedMats.pantsDark;
    const skinMat = this.sharedMats.skin;

    // Smooth Capsule Legs (hip pivots)
    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.24, 0.98, 0);
    const leftLeg = new THREE.Mesh(this.sharedGeos.capsuleLeg, pantsMat);
    leftLeg.position.y = -0.46;
    leftLeg.castShadow = true;
    leftLegPivot.add(leftLeg);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.24, 0.98, 0);
    const rightLeg = new THREE.Mesh(this.sharedGeos.capsuleLeg, pantsMat);
    rightLeg.position.y = -0.46;
    rightLeg.castShadow = true;
    rightLegPivot.add(rightLeg);
    charRoot.add(leftLegPivot, rightLegPivot);

    // Smooth Capsule Torso + Tapered Tunic Cloak
    const torso = new THREE.Group();
    torso.position.y = 1.66;
    const torsoCore = new THREE.Mesh(this.sharedGeos.capsuleTorso, tunicMat);
    torsoCore.castShadow = true;
    const cloak = new THREE.Mesh(this.sharedGeos.cloakSkirt, tunicMat);
    cloak.position.y = -0.34;
    cloak.castShadow = true;
    torso.add(torsoCore, cloak);
    charRoot.add(torso);

    // Smooth Capsule Arms (shoulder pivots)
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.56, 2.10, 0);
    const leftArm = new THREE.Mesh(this.sharedGeos.capsuleLimb, tunicMat);
    leftArm.position.y = -0.42;
    leftArm.castShadow = true;
    leftArmPivot.add(leftArm);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.56, 2.10, 0);
    const rightArm = new THREE.Mesh(this.sharedGeos.capsuleLimb, tunicMat);
    rightArm.position.y = -0.42;
    rightArm.castShadow = true;
    rightArmPivot.add(rightArm);
    charRoot.add(leftArmPivot, rightArmPivot);

    // Expressive Sculpted Head + Eyes with catchlights
    const head = new THREE.Group();
    head.position.y = 2.74;
    const headSphere = new THREE.Mesh(this.sharedGeos.headSphere, skinMat);
    headSphere.castShadow = true;
    head.add(headSphere);

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(this.sharedGeos.eyeSphere, this.sharedMats.eyeDark);
      eye.position.set(sx * 0.16, 0.05, 0.41);
      const catchL = new THREE.Mesh(this.sharedGeos.eyeCatch, this.sharedMats.eyeWhite);
      catchL.position.set(sx * 0.16 + 0.02, 0.075, 0.46);
      head.add(eye, catchL);
    }

    if (isGuard) {
      // Sculpted golden helmet + curved crimson crest + rounded shield
      const helm = new THREE.Mesh(this.sharedGeos.helmCap, this.sharedMats.gold);
      helm.position.y = 0.06;
      const crest = new THREE.Mesh(this.sharedGeos.capsuleBody, this.sharedMats.crestRed);
      crest.scale.set(0.22, 0.38, 0.65);
      crest.rotation.x = Math.PI / 2;
      crest.position.set(0, 0.56, -0.02);
      head.add(helm, crest);

      // Rounded kite shield on left arm
      const shield = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.gold);
      shield.scale.set(0.46, 0.12, 0.58);
      shield.rotation.z = Math.PI / 2;
      shield.position.set(-0.22, -0.45, 0.24);
      leftArmPivot.add(shield);
    } else {
      const hairMat = this._getColorMat("hair", being.hair_color || "#1e293b", { roughness: 0.85 });
      const hair = new THREE.Mesh(this.sharedGeos.hairCap, hairMat);
      hair.position.y = 0.06;
      const backBun = new THREE.Mesh(this.sharedGeos.lowSphere, hairMat);
      backBun.scale.set(0.26, 0.24, 0.24);
      backBun.position.set(0, 0.02, -0.42);
      head.add(hair, backBun);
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
      const mount = this._buildHorseModel(this.sharedMats.horseMount, 1.04);
      tg.add(mount);
      parts.charRoot.position.y = 1.38;
      parts.label.position.y = 5.65;
    } else if (tr === "bicycle") {
      const frameMat = this.sharedMats.bikeFrame;
      const wheelMat = this.sharedMats.iron;
      const wFront = new THREE.Mesh(this.sharedGeos.wheelTorus, wheelMat);
      wFront.rotation.y = Math.PI / 2;
      wFront.position.set(0, 0.58, 0.85);
      const wBack = new THREE.Mesh(this.sharedGeos.wheelTorus, wheelMat);
      wBack.rotation.y = Math.PI / 2;
      wBack.position.set(0, 0.58, -0.85);
      const bar = new THREE.Mesh(this.sharedGeos.unitCyl, frameMat);
      bar.rotation.x = Math.PI / 2;
      bar.scale.set(0.06, 1.7, 0.06);
      bar.position.set(0, 1.05, 0);
      const fork = new THREE.Mesh(this.sharedGeos.unitCyl, frameMat);
      fork.scale.set(0.055, 0.95, 0.055);
      fork.position.set(0, 1.02, 0.78);
      fork.rotation.x = -0.18;
      const handle = new THREE.Mesh(this.sharedGeos.unitCyl, frameMat);
      handle.rotation.z = Math.PI / 2;
      handle.scale.set(0.05, 0.95, 0.05);
      handle.position.set(0, 1.48, 0.72);
      tg.add(wFront, wBack, bar, fork, handle);
      parts.charRoot.position.y = 0.65;
      parts.label.position.y = 5.0;
    } else if (tr === "steam") {
      const ironMat = this.sharedMats.iron;
      const brassMat = this.sharedMats.brass;
      const chassis = new THREE.Mesh(this.sharedGeos.unitBox, ironMat);
      chassis.scale.set(1.75, 0.85, 2.7);
      chassis.position.y = 0.82;
      chassis.castShadow = true;
      const boiler = new THREE.Mesh(this.sharedGeos.unitCyl, brassMat);
      boiler.rotation.x = Math.PI / 2;
      boiler.scale.set(0.56, 1.7, 0.56);
      boiler.position.set(0, 1.42, 0.55);
      const dome = new THREE.Mesh(this.sharedGeos.lowSphere, brassMat);
      dome.scale.set(0.56, 0.56, 0.38);
      dome.position.set(0, 1.42, 1.4);
      const stack = new THREE.Mesh(this.sharedGeos.unitCyl, ironMat);
      stack.scale.set(0.18, 1.15, 0.18);
      stack.position.set(0, 2.22, 1.1);
      tg.add(chassis, boiler, dome, stack);
      for (const sx of [-0.95, 0.95]) {
        for (const sz of [-0.9, 0.9]) {
          const wh = new THREE.Mesh(this.sharedGeos.unitCyl, brassMat);
          wh.rotation.z = Math.PI / 2;
          wh.scale.set(0.46, 0.18, 0.46);
          wh.position.set(sx, 0.46, sz);
          tg.add(wh);
        }
      }
      parts.charRoot.position.y = 1.25;
      parts.label.position.y = 5.65;
    } else if (tr === "airship") {
      const balloon = new THREE.Mesh(this.sharedGeos.unitSphere, this.sharedMats.balloonCream);
      balloon.scale.set(1.45, 1.22, 3.1);
      balloon.position.set(0, 6.2, 0);
      balloon.castShadow = true;
      const band = new THREE.Mesh(this.sharedGeos.wheelTorus, this.sharedMats.crestRed);
      band.scale.set(2.55, 2.25, 2.2);
      band.position.set(0, 6.2, 0);
      const gondola = new THREE.Mesh(this.sharedGeos.capsuleBody, this.sharedMats.woodDeck);
      gondola.rotation.x = Math.PI / 2;
      gondola.scale.set(1.5, 1.3, 1.1);
      gondola.position.set(0, 2.0, 0);
      tg.add(balloon, band, gondola);
      parts.charRoot.position.y = 2.25;
      parts.label.position.y = 8.4;
    }
  }

  // ---------- Organic Non-Blocky Wildlife ----------

  _buildHorseModel(mat, scale = 1.0) {
    const g = new THREE.Group();
    const maneMat = this.sharedMats.maneDark;

    // Smooth capsule torso
    const body = new THREE.Mesh(this.sharedGeos.capsuleBody, mat);
    body.rotation.x = Math.PI / 2;
    body.scale.set(1.05 * scale, 1.15 * scale, 1.0 * scale);
    body.position.y = 1.28 * scale;
    body.castShadow = true;
    g.add(body);

    // Arched capsule neck
    const neck = new THREE.Mesh(this.sharedGeos.capsuleLimb, mat);
    neck.scale.set(1.65 * scale, 1.15 * scale, 1.65 * scale);
    neck.position.set(0, 1.88 * scale, 0.88 * scale);
    neck.rotation.x = 0.45;
    g.add(neck);

    // Sculpted head & snout
    const head = new THREE.Mesh(this.sharedGeos.capsuleLimb, mat);
    head.scale.set(1.35 * scale, 0.92 * scale, 1.35 * scale);
    head.position.set(0, 2.28 * scale, 1.30 * scale);
    head.rotation.x = 1.28;
    g.add(head);

    // Flowing tail
    const tail = new THREE.Mesh(this.sharedGeos.capsuleLimb, maneMat);
    tail.scale.set(0.75 * scale, 1.0 * scale, 0.75 * scale);
    tail.position.set(0, 1.12 * scale, -1.08 * scale);
    tail.rotation.x = -0.35;
    g.add(tail);

    const legs = [];
    for (const [lx, lz] of [[-0.30, 0.68], [0.30, 0.68], [-0.30, -0.68], [0.30, -0.68]]) {
      const leg = new THREE.Mesh(this.sharedGeos.capsuleLimb, mat);
      leg.scale.set(0.82 * scale, 1.12 * scale, 0.82 * scale);
      leg.position.set(lx * scale, 0.54 * scale, lz * scale);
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
      const horse = this._buildHorseModel(this.sharedMats.horseFur, 0.96);
      group.add(horse);
      group.userData.legs = horse.userData.legs;
    } else if (kind === "sheep") {
      const woolMat = this.sharedMats.woolWhite;
      const darkMat = this.sharedMats.iron;
      for (const [ox, oy, oz, r] of [
        [0, 0.85, 0, 0.56],
        [0, 0.88, 0.36, 0.44],
        [0, 0.88, -0.36, 0.44],
        [0.30, 0.82, 0, 0.40],
        [-0.30, 0.82, 0, 0.40],
      ]) {
        const puff = new THREE.Mesh(this.sharedGeos.lowSphere, woolMat);
        puff.scale.setScalar(r);
        puff.position.set(ox, oy, oz);
        puff.castShadow = true;
        group.add(puff);
      }
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, darkMat);
      head.scale.set(0.24, 0.24, 0.34);
      head.position.set(0, 0.96, 0.82);
      group.add(head);
      const legs = [];
      for (const [lx, lz] of [[-0.24, 0.34], [0.24, 0.34], [-0.24, -0.34], [0.24, -0.34]]) {
        const leg = new THREE.Mesh(this.sharedGeos.capsuleLimb, darkMat);
        leg.scale.set(0.55, 0.62, 0.55);
        leg.position.set(lx, 0.30, lz);
        group.add(leg);
        legs.push(leg);
      }
      group.userData.legs = legs;
    } else if (kind === "deer") {
      const furMat = this.sharedMats.deerFur;
      const antMat = this.sharedMats.antler;
      const body = new THREE.Mesh(this.sharedGeos.capsuleBody, furMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(0.75, 0.88, 0.72);
      body.position.y = 1.08;
      body.castShadow = true;
      const neck = new THREE.Mesh(this.sharedGeos.capsuleLimb, furMat);
      neck.scale.set(1.05, 0.95, 1.05);
      neck.position.set(0, 1.62, 0.62);
      neck.rotation.x = 0.28;
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, furMat);
      head.scale.set(0.20, 0.19, 0.36);
      head.position.set(0, 2.02, 0.86);
      group.add(body, neck, head);

      // Branching antlers
      for (const side of [-1, 1]) {
        const mainA = new THREE.Mesh(this.sharedGeos.unitCyl, antMat);
        mainA.scale.set(0.035, 0.68, 0.035);
        mainA.position.set(side * 0.18, 2.38, 0.80);
        mainA.rotation.z = -side * 0.42;
        const tine = new THREE.Mesh(this.sharedGeos.unitCyl, antMat);
        tine.scale.set(0.025, 0.32, 0.025);
        tine.position.set(side * 0.26, 2.52, 0.88);
        tine.rotation.z = side * 0.3;
        tine.rotation.x = 0.35;
        group.add(mainA, tine);
      }
      const legs = [];
      for (const [lx, lz] of [[-0.22, 0.52], [0.22, 0.52], [-0.22, -0.52], [0.22, -0.52]]) {
        const leg = new THREE.Mesh(this.sharedGeos.capsuleLimb, furMat);
        leg.scale.set(0.55, 1.02, 0.55);
        leg.position.set(lx, 0.48, lz);
        group.add(leg);
        legs.push(leg);
      }
      group.userData.legs = legs;
    } else if (kind === "bear") {
      const furMat = this.sharedMats.bearFur;
      const body = new THREE.Mesh(this.sharedGeos.capsuleBody, furMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(1.42, 1.15, 1.32);
      body.position.y = 1.04;
      body.castShadow = true;
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, furMat);
      head.scale.set(0.46, 0.42, 0.52);
      head.position.set(0, 1.36, 1.18);
      const earL = new THREE.Mesh(this.sharedGeos.lowSphere, furMat);
      earL.scale.setScalar(0.15);
      earL.position.set(-0.32, 1.72, 1.12);
      const earR = earL.clone();
      earR.position.x = 0.32;
      group.add(body, head, earL, earR);

      const legs = [];
      for (const [lx, lz] of [[-0.42, 0.62], [0.42, 0.62], [-0.42, -0.62], [0.42, -0.62]]) {
        const leg = new THREE.Mesh(this.sharedGeos.capsuleLimb, furMat);
        leg.scale.set(1.45, 0.78, 1.45);
        leg.position.set(lx, 0.38, lz);
        group.add(leg);
        legs.push(leg);
      }
      group.userData.legs = legs;
    } else if (kind === "fox" || kind === "wolf") {
      const isFox = kind === "fox";
      const furMat = isFox ? this.sharedMats.foxFur : this.sharedMats.wolfFur;
      const body = new THREE.Mesh(this.sharedGeos.capsuleBody, furMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(0.62, 0.72, 0.58);
      body.position.y = 0.66;
      body.castShadow = true;
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, furMat);
      head.scale.set(0.24, 0.22, 0.35);
      head.position.set(0, 0.90, 0.76);
      const tail = new THREE.Mesh(this.sharedGeos.capsuleLimb, furMat);
      tail.scale.set(1.15, 0.95, 1.15);
      tail.rotation.x = -1.2;
      tail.position.set(0, 0.72, -0.95);
      group.add(body, head, tail);
      if (isFox) {
        const tip = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.woolWhite);
        tip.scale.setScalar(0.15);
        tip.position.set(0, 0.85, -1.36);
        group.add(tip);
      }
      const legs = [];
      for (const [lx, lz] of [[-0.18, 0.42], [0.18, 0.42], [-0.18, -0.42], [0.18, -0.42]]) {
        const leg = new THREE.Mesh(this.sharedGeos.capsuleLimb, furMat);
        leg.scale.set(0.48, 0.58, 0.48);
        leg.position.set(lx, 0.28, lz);
        group.add(leg);
        legs.push(leg);
      }
      group.userData.legs = legs;
    } else if (kind === "rabbit") {
      const furMat = this.sharedMats.rabbitFur;
      const body = new THREE.Mesh(this.sharedGeos.lowSphere, furMat);
      body.scale.set(0.28, 0.26, 0.38);
      body.position.y = 0.28;
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, furMat);
      head.scale.setScalar(0.21);
      head.position.set(0, 0.50, 0.26);
      const earL = new THREE.Mesh(this.sharedGeos.capsuleLimb, furMat);
      earL.scale.set(0.32, 0.45, 0.32);
      earL.position.set(-0.09, 0.82, 0.22);
      const earR = earL.clone();
      earR.position.x = 0.09;
      group.add(body, head, earL, earR);
    } else if (kind === "duck") {
      const body = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.duckBody);
      body.scale.set(0.32, 0.25, 0.46);
      body.position.y = 0.22;
      const head = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.duckHead);
      head.scale.setScalar(0.21);
      head.position.set(0, 0.52, 0.34);
      const beak = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.beakOrange);
      beak.scale.set(0.11, 0.06, 0.18);
      beak.position.set(0, 0.48, 0.54);
      group.add(body, head, beak);
    } else if (kind === "bird") {
      const birdMat = this.sharedMats.birdWhite;
      const body = new THREE.Mesh(this.sharedGeos.capsuleLimb, birdMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(0.85, 0.65, 0.85);
      const wingL = new THREE.Mesh(this.sharedGeos.lowSphere, birdMat);
      wingL.scale.set(0.46, 0.04, 0.18);
      wingL.position.set(-0.36, 0, 0);
      const wingR = new THREE.Mesh(this.sharedGeos.lowSphere, birdMat);
      wingR.scale.set(0.46, 0.04, 0.18);
      wingR.position.set(0.36, 0, 0);
      const birdRoot = new THREE.Group();
      birdRoot.position.y = 11.0;
      birdRoot.add(body, wingL, wingR);
      group.add(birdRoot);
      group.userData.wings = [wingL, wingR];
      group.userData.birdRoot = birdRoot;
    } else {
      // fish
      const body = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.fishOrange);
      body.scale.set(0.14, 0.18, 0.44);
      body.position.y = 0.0;
      group.add(body);
    }

    return group;
  }

  // ---------- Dynamic Atmosphere & Sky Dome ----------

  _updateAtmosphere(snapshot) {
    const hour = Number(snapshot.hour ?? 12);
    const weatherKey = normalizeWeather(snapshot.weather);
    const season = String(snapshot.civilization?.season || "Primavera").toLowerCase();
    const isWinter = season.includes("invierno");
    const epic = String(snapshot.civilization?.active_epic_event || "");
    this.activeEpicEvent = epic;
    const isEclipse = epic === "eclipse";

    let nightFactor = 0;
    if (hour < 5.5 || hour >= 20.5) {
      nightFactor = 1;
    } else if (hour < 8.0) {
      nightFactor = 1 - smoothstep(5.5, 8.0, hour);
    } else if (hour >= 17.5) {
      nightFactor = smoothstep(17.5, 20.5, hour);
    }

    const dawnGlow = Math.exp(-Math.pow((hour - 6.8) / 1.35, 2));
    const duskGlow = Math.exp(-Math.pow((hour - 18.6) / 1.35, 2));
    const duskFactor = Math.min(1, dawnGlow + duskGlow);

    // Rich Sky Dome Zenith & Horizon colors
    const dayZenith = new THREE.Color(weatherKey === "storm" ? 0x263447 : weatherKey === "rain" ? 0x4b637c : 0x2878e0);
    const dayHorizon = new THREE.Color(weatherKey === "storm" ? 0x475569 : weatherKey === "rain" ? 0x8fa3b8 : 0xbce7fd);
    const duskZenith = new THREE.Color(0x4b3b75);
    const duskHorizon = new THREE.Color(0xf4976c);
    const nightZenith = new THREE.Color(0x050918);
    const nightHorizon = new THREE.Color(0x132042);

    const zenithCol = dayZenith.clone().lerp(duskZenith, duskFactor * 0.78).lerp(nightZenith, nightFactor);
    const horizonCol = dayHorizon.clone().lerp(duskHorizon, duskFactor * 0.82).lerp(nightHorizon, nightFactor);

    if (isEclipse) {
      zenithCol.lerp(new THREE.Color(0x0b0e24), 0.82);
      horizonCol.lerp(new THREE.Color(0x4a2545), 0.72);
    }

    if (this.lightningFlash > 0.05) {
      const flash = Math.min(0.65, this.lightningFlash);
      zenithCol.lerp(new THREE.Color(0xe0f2fe), flash);
      horizonCol.lerp(new THREE.Color(0xf0f9ff), flash);
    }

    this.scene.background.copy(horizonCol);
    this.scene.fog.color.copy(horizonCol);
    const fogDensity = weatherKey === "storm" ? 0.0064 : weatherKey === "rain" ? 0.0048 : 0.0032;
    this.scene.fog.density = fogDensity;

    // Sun & Moon orbital arc
    const sunAngle = ((hour - 6) / 12) * Math.PI;
    const centerX = (snapshot.world_width || 1200) * WORLD_TO_3D * 0.5;
    const centerZ = (snapshot.world_height || 800) * WORLD_TO_3D * 0.5;
    const skyRad = 260;

    const sunX = centerX + Math.cos(sunAngle) * skyRad;
    const sunY = Math.sin(sunAngle) * skyRad;
    const sunZ = centerZ - 80;

    if (this.sunMesh) {
      this.sunMesh.position.set(sunX, sunY, sunZ);
      this.sunMesh.visible = sunY > -18 || isEclipse;
      if (this._sunCoreMat) {
        this._sunCoreMat.color.setHex(isEclipse ? 0x05050a : 0xfff5c0);
      }
      if (this._eclipseCorona) {
        this._eclipseCorona.visible = isEclipse;
        if (isEclipse) this._eclipseCorona.lookAt(this.camera.position);
      }
    }

    if (this._merchantShip) {
      const showShip = epic === "merchant_ship";
      this._merchantShip.visible = showShip;
      if (showShip) {
        const w2d = snapshot.world_width || 1200;
        const h2d = snapshot.world_height || 800;
        this._merchantShip.position.set((w2d - 165) * WORLD_TO_3D, WATER_Y + 0.12, (h2d - 115) * WORLD_TO_3D);
      }
    }

    const moonAngle = sunAngle + Math.PI;
    const moonX = centerX + Math.cos(moonAngle) * skyRad;
    const moonY = Math.sin(moonAngle) * skyRad;
    const moonZ = centerZ - 70;
    if (this.moonMesh) {
      this.moonMesh.position.set(moonX, moonY, moonZ);
      this.moonMesh.visible = moonY > -15;
    }

    const activeDirX = nightFactor < 0.7 ? Math.cos(sunAngle) : Math.cos(moonAngle);
    const activeDirY = Math.max(0.28, nightFactor < 0.7 ? Math.sin(sunAngle) : Math.sin(moonAngle));
    this._sunDirX = activeDirX;
    this._sunDirY = activeDirY;
    this._sunDir.set(activeDirX, activeDirY, -0.45).normalize();

    const sunLightColor = new THREE.Color(0xfffbeb)
      .lerp(new THREE.Color(0xff9e64), duskFactor * 0.72)
      .lerp(new THREE.Color(0x93c5fd), nightFactor);
    this.sunLight.color.copy(sunLightColor);
    const weatherDim = weatherKey === "storm" ? 0.52 : weatherKey === "rain" ? 0.72 : 1.0;
    const eclipseDim = isEclipse ? 0.22 : 1.0;
    this.sunLight.intensity = lerp(1.45, 0.35, nightFactor) * weatherDim * eclipseDim + this.lightningFlash * 1.4;

    this.hemiLight.intensity = lerp(0.82, 0.30, nightFactor) * weatherDim * (isEclipse ? 0.45 : 1.0);
    this.hemiLight.color.setHex(nightFactor > 0.6 ? 0x1e3a8a : duskFactor > 0.4 ? 0xfdba74 : 0xcceeff);
    this.ambientLight.intensity = lerp(0.24, 0.14, nightFactor);

    // Update Sky Dome Shader uniforms
    if (this.skyDomeMat) {
      this.skyDomeMat.uniforms.uZenithColor.value.copy(zenithCol);
      this.skyDomeMat.uniforms.uHorizonColor.value.copy(horizonCol);
      this.skyDomeMat.uniforms.uBottomColor.value.copy(horizonCol).multiplyScalar(0.75);
      this.skyDomeMat.uniforms.uSunColor.value.copy(sunLightColor);
      this.skyDomeMat.uniforms.uSunDir.value.set(Math.cos(sunAngle), Math.sin(sunAngle), -0.35).normalize();
      this.skyDomeMat.uniforms.uSunsetGlow.value = duskFactor;
      this.skyDomeMat.uniforms.uNightFactor.value = nightFactor;
    }

    // Update Water Shader atmosphere uniforms
    for (const wm of this.waterShaderMats) {
      wm.uniforms.uSkyColor.value.copy(horizonCol);
      wm.uniforms.uSunColor.value.copy(sunLightColor);
      wm.uniforms.uSunDir.value.copy(this._sunDir);
      wm.uniforms.uFogColor.value.copy(horizonCol);
      wm.uniforms.uFogDensity.value = fogDensity;
    }

    // Tint clouds smoothly with sunset / night / storm
    if (this.cloudMat) {
      const cCol = new THREE.Color(weatherKey === "storm" ? 0x64748b : 0xffffff)
        .lerp(new THREE.Color(0xffd2b3), duskFactor * 0.65)
        .lerp(new THREE.Color(0x334155), nightFactor * 0.75);
      this.cloudMat.color.copy(cCol);
    }

    if (this.starsPoints) {
      this.starsPoints.material.opacity = Math.max(0, (nightFactor - 0.32) / 0.68) * 0.92;
    }

    // Warm night-glowing windows & street lanterns
    const lampGlow = smoothstep(0.20, 0.80, nightFactor);
    for (const mat of this.nightWindowMats) {
      mat.emissiveIntensity = lerp(0.08, 1.75, lampGlow);
    }
    for (const spr of this.nightLanternGlows) {
      spr.material.opacity = lerp(0.06, 0.88, lampGlow);
    }
    for (const pt of this.nightLanternLights) {
      pt.intensity = lampGlow * 14.5;
    }

    // Weather particles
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
        this.weatherPoints.material.size = 0.56;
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

  // ---------- Snapshot Synchronization ----------

  updateSnapshot(snapshot) {
    if (!snapshot) return;
    this.snapshot = snapshot;
    if (!this.active || !this.scene) return;

    this._rebuildStaticWorld();
    this._updateAtmosphere(snapshot);

    const v = snapshot.visitor;
    if (v?.status === "arrestado") {
      this.jailed = true;
      this.px = v.x ?? 495;
      this.py = v.y ?? 310;
    } else {
      this.jailed = false;
    }

    // Sync 3D beings (zero redundant allocations!)
    const seenBeings = new Set();
    for (const b of snapshot.beings || []) {
      if (b.alive === false) continue;
      seenBeings.add(b.id);
      let mesh = this.beingMeshes.get(b.id);
      const bx2d = b.x ?? 600;
      const by2d = b.y ?? 400;
      if (!mesh) {
        mesh = this._createBeingMesh(b);
        const y0 = this.getWalkableHeight(bx2d, by2d);
        mesh.position.set(bx2d * WORLD_TO_3D, y0, by2d * WORLD_TO_3D);
        this.scene.add(mesh);
        this.beingMeshes.set(b.id, mesh);
      } else {
        this._syncBeingTransport(mesh, b.transport || "foot");
      }
      mesh.userData.targetX = bx2d * WORLD_TO_3D;
      mesh.userData.targetZ = by2d * WORLD_TO_3D;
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
      const wx2d = w.x ?? 600;
      const wy2d = w.y ?? 400;
      if (!mesh) {
        mesh = this._createWildlifeMesh(w);
        const y0 = this.getWalkableHeight(wx2d, wy2d);
        mesh.position.set(wx2d * WORLD_TO_3D, y0, wy2d * WORLD_TO_3D);
        this.scene.add(mesh);
        this.wildlifeMeshes.set(w.id, mesh);
      }
      mesh.userData.targetX = wx2d * WORLD_TO_3D;
      mesh.userData.targetZ = wy2d * WORLD_TO_3D;
    }
    for (const [id, mesh] of this.wildlifeMeshes.entries()) {
      if (!seenWild.has(id)) {
        this.scene.remove(mesh);
        this.wildlifeMeshes.delete(id);
      }
    }

    // Sync other 3D human visitors (multiplayer presence + cosmetics + proximity chat/emote)
    const seenVisitors = new Set();
    for (const vis of snapshot.visitors || []) {
      if (!vis?.id || vis.id === this.selfVisitorId) continue;
      seenVisitors.add(vis.id);
      let mesh = this.visitorMeshes.get(vis.id);
      const vx2d = vis.x ?? 600;
      const vy2d = vis.y ?? 400;
      if (!mesh) {
        mesh = this._createVisitorAvatarMesh(vis);
        const y0 = this.getWalkableHeight(vx2d, vy2d);
        mesh.position.set(vx2d * WORLD_TO_3D, y0, vy2d * WORLD_TO_3D);
        this.scene.add(mesh);
        this.visitorMeshes.set(vis.id, mesh);
      }
      mesh.userData.targetX = vx2d * WORLD_TO_3D;
      mesh.userData.targetZ = vy2d * WORLD_TO_3D;
      mesh.userData.targetYaw = Number(vis.yaw ?? 0);
      this._syncVisitorCosmeticAndBubble(mesh, vis);
    }
    for (const [id, mesh] of this.visitorMeshes.entries()) {
      if (!seenVisitors.has(id)) {
        const spr = mesh.userData.bubbleSprite;
        if (spr?.material?.map) spr.material.map.dispose();
        spr?.material?.dispose?.();
        this.scene.remove(mesh);
        this.visitorMeshes.delete(id);
      }
    }

    // Sync 3D Collectibles (zero shadow cost, shared geometries & materials)
    const seenCollectibles = new Set();
    for (const col of snapshot.collectibles || []) {
      if (!col?.id) continue;
      seenCollectibles.add(col.id);
      let mesh = this.collectibleMeshes.get(col.id);
      if (!mesh) {
        mesh = this._createCollectibleMesh(col);
        this.scene.add(mesh);
        this.collectibleMeshes.set(col.id, mesh);
      }
      mesh.userData.collectible = col;
    }
    for (const [id, mesh] of this.collectibleMeshes.entries()) {
      if (!seenCollectibles.has(id)) {
        this.scene.remove(mesh);
        this.collectibleMeshes.delete(id);
      }
    }

    // Sync Visitor-Built 3D Structures (campfires, signs, cabins)
    const seenStructs = new Set();
    for (const st of snapshot.visitor_structures || []) {
      if (!st?.id) continue;
      seenStructs.add(st.id);
      if (!this.visitorStructureMeshes.has(st.id)) {
        const mesh = this._createVisitorStructureMesh(st);
        this.scene.add(mesh);
        this.visitorStructureMeshes.set(st.id, mesh);
      }
    }
    for (const [id, mesh] of this.visitorStructureMeshes.entries()) {
      if (!seenStructs.has(id)) {
        const spr = mesh.userData.labelSprite;
        if (spr?.material?.map) spr.material.map.dispose();
        spr?.material?.dispose?.();
        this.scene.remove(mesh);
        this.visitorStructureMeshes.delete(id);
      }
    }

    // Sync Daily Hidden Relic pedestal/orb
    if (this._relicMesh) {
      const rel = snapshot.daily_relic;
      const found = Array.isArray(rel?.found_by) && rel.found_by.includes(this.selfVisitorId);
      if (rel && rel.x != null && rel.y != null && !found) {
        const ry = this.getWalkableHeight(rel.x, rel.y);
        this._relicMesh.position.set(rel.x * WORLD_TO_3D, ry, rel.y * WORLD_TO_3D);
        this._relicMesh.visible = true;
      } else {
        this._relicMesh.visible = false;
      }
    }
  }

  _createVisitorStructureMesh(s) {
    const group = new THREE.Group();
    const kind = s.kind || "campfire";
    const sx2d = s.x ?? 600;
    const sy2d = s.y ?? 400;
    const baseY = this.getWalkableHeight(sx2d, sy2d);
    group.position.set(sx2d * WORLD_TO_3D, baseY, sy2d * WORLD_TO_3D);
    group.userData.kind = kind;
    group.userData.phase = Math.random() * Math.PI * 2;

    if (kind === "campfire") {
      // Ring of 7 river stones + crossed charred logs + flickering flames + subtle glow ring
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const st = new THREE.Mesh(this.sharedGeos.rock, this.sharedMats.stone);
        st.scale.set(0.28, 0.18, 0.25);
        st.position.set(Math.cos(a) * 0.82, 0.12, Math.sin(a) * 0.82);
        st.rotation.y = a;
        group.add(st);
      }
      for (let i = 0; i < 3; i++) {
        const log = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.woodDark);
        log.scale.set(0.12, 1.35, 0.12);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = (i / 3) * Math.PI;
        log.position.y = 0.22;
        group.add(log);
      }
      const outerFlame = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.flameOuter);
      outerFlame.scale.set(0.46, 0.85, 0.46);
      outerFlame.position.y = 0.72;
      const innerFlame = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.flameInner);
      innerFlame.scale.set(0.25, 0.56, 0.25);
      innerFlame.position.y = 0.60;
      const glowRing = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.fireGlow);
      glowRing.rotation.x = Math.PI / 2;
      glowRing.scale.setScalar(1.35);
      glowRing.position.y = 0.12;
      group.add(outerFlame, innerFlame, glowRing);
      group.userData.fireParts = { outerFlame, innerFlame, glowRing };
    } else if (kind === "sign") {
      // Wooden post + board + crisp readable label sprite
      const post = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.woodDark);
      post.scale.set(0.14, 2.3, 0.14);
      post.position.y = 1.15;
      const board = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDeck);
      board.scale.set(2.3, 1.05, 0.16);
      board.position.y = 2.05;
      group.add(post, board);

      const text = (s.text || s.owner_name || "Cartel").slice(0, 26);
      const lbl = makeLabelSprite(`🪧 ${text}`, "rgba(69,26,3,0.92)", "#fef3c7");
      lbl.position.y = 3.25;
      lbl.scale.set(6.2, 1.5, 1);
      group.add(lbl);
      group.userData.labelSprite = lbl;
    } else {
      // Cozy traveler cabin with pitched roof, glowing window & owner label
      const plinth = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.stone);
      plinth.scale.set(5.2, 1.0, 4.6);
      plinth.position.y = -0.15;
      const body = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDeck);
      body.scale.set(4.8, 3.1, 4.2);
      body.position.y = 1.85;
      const roof = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.cabinRoof);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(3.85, 1.55, 3.85);
      roof.position.y = 4.45;
      const door = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.woodDark);
      door.scale.set(1.05, 1.95, 0.16);
      door.position.set(0, 1.32, 2.12);
      const winL = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.cabinWin);
      winL.scale.set(0.85, 0.85, 0.14);
      winL.position.set(-1.35, 2.15, 2.12);
      const winR = winL.clone();
      winR.position.x = 1.35;
      group.add(plinth, body, roof, door, winL, winR);

      const lbl = makeLabelSprite(`🏠 ${s.owner_name || "Viajero"}`, "rgba(30,41,59,0.88)", "#fde68a");
      lbl.position.y = 6.35;
      lbl.scale.set(6.0, 1.45, 1);
      group.add(lbl);
      group.userData.labelSprite = lbl;
    }

    return group;
  }

  _createCollectibleMesh(c) {
    const group = new THREE.Group();
    const kind = c.kind || "herbs";
    const cx2d = c.x ?? 600;
    const cy2d = c.y ?? 400;
    const baseY = kind === "fish"
      ? Math.max(WATER_Y + 0.08, this.getTerrainHeight(cx2d, cy2d))
      : this.getWalkableHeight(cx2d, cy2d);

    group.position.set(cx2d * WORLD_TO_3D, baseY, cy2d * WORLD_TO_3D);

    const spinNode = new THREE.Group();
    group.add(spinNode);

    if (kind === "herbs") {
      // Glowing emerald herb cluster + soft sparkle ring
      const positions = [[0, 0.72, 0, 0.44], [-0.34, 0.56, 0.22, 0.32], [0.34, 0.58, -0.20, 0.30]];
      for (const [ox, oy, oz, r] of positions) {
        const leaf = new THREE.Mesh(this.sharedGeos.foliageLobe, this.sharedMats.herbGlow);
        leaf.scale.set(r, r * 1.15, r);
        leaf.position.set(ox, oy, oz);
        spinNode.add(leaf);
      }
      const ring = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.herbRing);
      ring.rotation.x = Math.PI / 2;
      ring.scale.setScalar(0.85);
      ring.position.y = 0.28;
      group.add(ring);
      group.userData.ringNode = ring;
    } else if (kind === "fish") {
      // Shimmering cyan water ring + leaping golden fish
      const ring = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.waterRing);
      ring.rotation.x = Math.PI / 2;
      ring.scale.setScalar(1.05);
      ring.position.y = 0.08;
      group.add(ring);
      group.userData.ringNode = ring;

      const fishBody = new THREE.Mesh(this.sharedGeos.lowSphere, this.sharedMats.fishGold);
      fishBody.scale.set(0.24, 0.34, 0.75);
      fishBody.position.set(0, 0.85, 0);
      const tail = new THREE.Mesh(this.sharedGeos.pineTier, this.sharedMats.fishGold);
      tail.scale.set(0.18, 0.26, 0.34);
      tail.rotation.x = -Math.PI / 2;
      tail.position.set(0, 0.85, -0.68);
      spinNode.add(fishBody, tail);
    } else if (kind === "treasure") {
      // Ornate wood & gold treasure chest + golden glow halo
      const chestBase = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.chestWood);
      chestBase.scale.set(1.25, 0.68, 0.86);
      chestBase.position.y = 0.55;
      const lid = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.chestWood);
      lid.rotation.z = Math.PI / 2;
      lid.scale.set(0.42, 1.25, 0.42);
      lid.position.y = 0.92;
      const trim = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.goldGlow);
      trim.scale.set(1.30, 0.14, 0.90);
      trim.position.y = 0.88;
      const clasp = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.goldGlow);
      clasp.scale.set(0.22, 0.26, 0.16);
      clasp.position.set(0, 0.82, 0.44);
      spinNode.add(chestBase, lid, trim, clasp);

      const halo = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.auraRing);
      halo.rotation.x = Math.PI / 2;
      halo.scale.setScalar(1.05);
      halo.position.y = 0.22;
      group.add(halo);
      group.userData.ringNode = halo;
    } else {
      // wood: tied bundle of timber logs
      const logOffsets = [[-0.24, 0.48], [0.24, 0.48], [0, 0.82]];
      for (const [ox, oy] of logOffsets) {
        const log = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.woodDeck);
        log.rotation.x = Math.PI / 2;
        log.scale.set(0.22, 1.45, 0.22);
        log.position.set(ox, oy, 0);
        spinNode.add(log);
      }
      const rope = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.goldGlow);
      rope.scale.set(0.48, 0.48, 0.7);
      rope.position.set(0, 0.60, 0);
      spinNode.add(rope);
    }

    group.userData.collectible = c;
    group.userData.kind = kind;
    group.userData.baseY = baseY;
    group.userData.spinNode = spinNode;
    group.userData.phase = Math.random() * Math.PI * 2;
    return group;
  }

  _createVisitorAvatarMesh(vis) {
    const group = new THREE.Group();
    const cloakColor = vis.is_admin ? "#f59e0b" : vis.color || "#38bdf8";
    const cloakMat = this._getColorMat("visitor", cloakColor, { roughness: 0.55, metalness: vis.is_admin ? 0.3 : 0.05 });

    const avatarBody = new THREE.Group();
    group.add(avatarBody);

    const body = new THREE.Mesh(this.sharedGeos.visitorBody, cloakMat);
    body.position.y = 1.45;
    body.castShadow = true;
    avatarBody.add(body);

    const head = new THREE.Mesh(this.sharedGeos.visitorHead, this.sharedMats.skin);
    head.position.y = 2.85;
    head.castShadow = true;
    avatarBody.add(head);

    if (vis.is_admin) {
      const crown = new THREE.Mesh(this.sharedGeos.adminCrown, this.sharedMats.adminCrownMat);
      crown.position.y = 3.55;
      avatarBody.add(crown);
    }

    // Cosmetic 1: Wide-brimmed Adventurer Hat
    const hatGroup = new THREE.Group();
    hatGroup.position.y = 3.26;
    const brim = new THREE.Mesh(this.sharedGeos.hatBrim, this.sharedMats.hatMat);
    const hatTop = new THREE.Mesh(this.sharedGeos.hatCrown, this.sharedMats.hatMat);
    hatTop.position.y = 0.32;
    const hatBand = new THREE.Mesh(this.sharedGeos.unitCyl, this.sharedMats.hatBand);
    hatBand.scale.set(0.55, 0.10, 0.55);
    hatBand.position.y = 0.08;
    hatGroup.add(brim, hatTop, hatBand);
    hatGroup.visible = false;
    avatarBody.add(hatGroup);

    // Cosmetic 2: Flowing Colored Cape behind torso
    const capeMesh = new THREE.Mesh(this.sharedGeos.capePlane, this.sharedMats.capeMat);
    capeMesh.position.set(0, 1.48, -0.68);
    capeMesh.rotation.x = 0.16;
    capeMesh.visible = false;
    avatarBody.add(capeMesh);

    // Cosmetic 3: Glowing Golden Aura Ring around base
    const auraRing = new THREE.Mesh(this.sharedGeos.ringHalo, this.sharedMats.auraRing);
    auraRing.rotation.x = Math.PI / 2;
    auraRing.scale.setScalar(1.25);
    auraRing.position.y = 0.28;
    auraRing.visible = false;
    group.add(auraRing);

    // Visitor 3D Mounts (horse & wooden boat, shared geometries/materials, toggled via .visible)
    const horseMount = this._buildHorseModel(this.sharedMats.horseMount, 0.98);
    horseMount.visible = false;
    group.add(horseMount);

    const boatMount = new THREE.Group();
    const bHull = new THREE.Mesh(this.sharedGeos.capsuleBody, this.sharedMats.boatWood);
    bHull.rotation.x = Math.PI / 2;
    bHull.scale.set(1.55, 1.85, 0.60);
    bHull.position.y = 0.35;
    const bTrimL = new THREE.Mesh(this.sharedGeos.unitBox, this.sharedMats.boatTrim);
    bTrimL.scale.set(0.10, 0.14, 2.5);
    bTrimL.position.set(-0.62, 0.58, 0);
    const bTrimR = bTrimL.clone();
    bTrimR.position.x = 0.62;
    boatMount.add(bHull, bTrimL, bTrimR);
    boatMount.visible = false;
    group.add(boatMount);

    const lbl = makeLabelSprite(
      vis.is_admin ? `👑 ${vis.name || "Admin"}` : `🕶️ ${vis.name || "Viajero"}`,
      vis.is_admin ? "rgba(180,83,9,0.9)" : "rgba(14,116,144,0.88)",
      "#f8fafc"
    );
    lbl.position.y = 4.55;
    avatarBody.add(lbl);

    group.userData.avatarBody = avatarBody;
    group.userData.mounts = { horseMount, boatMount };
    group.userData.cosmetics = { hatGroup, capeMesh, auraRing };

    // Companion Pets for other visitors (shared geometries/materials, toggled via .visible)
    const vPetRoot = new THREE.Group();
    vPetRoot.position.set(-1.35, 0, 0.55);
    const vFox = this._createPetMesh("fox");
    const vOwl = this._createPetMesh("owl");
    vOwl.position.y = 2.45;
    const vWisp = this._createPetMesh("wisp");
    vWisp.position.y = 2.15;
    vFox.visible = false;
    vOwl.visible = false;
    vWisp.visible = false;
    vPetRoot.add(vFox, vOwl, vWisp);
    group.add(vPetRoot);
    group.userData.pets = { root: vPetRoot, fox: vFox, owl: vOwl, wisp: vWisp };

    group.userData.bubbleSprite = null;
    group.userData.lastBubbleText = "";
    this._syncVisitorCosmeticAndBubble(group, vis);
    return group;
  }

  _syncVisitorCosmeticAndBubble(mesh, vis) {
    const cos = mesh.userData.cosmetics;
    if (cos) {
      const activeCos = vis.cosmetic || "none";
      cos.hatGroup.visible = activeCos === "hat";
      cos.capeMesh.visible = activeCos === "cape";
      cos.auraRing.visible = activeCos === "aura";
    }

    const pets = mesh.userData.pets;
    if (pets) {
      const p = vis.pet || "none";
      pets.fox.visible = p === "fox";
      pets.owl.visible = p === "owl";
      pets.wisp.visible = p === "wisp";
    }

    const mounts = mesh.userData.mounts;
    const avatarBody = mesh.userData.avatarBody;
    if (mounts && avatarBody) {
      const m = vis.mount || "none";
      mounts.horseMount.visible = m === "horse";
      mounts.boatMount.visible = m === "boat";
      avatarBody.position.y = m === "horse" ? 1.15 : m === "boat" ? 0.28 : 0;
    }

    const parts = [];
    if (vis.emote) parts.push(String(vis.emote).trim());
    if (vis.chat_text) parts.push(String(vis.chat_text).trim());
    const nextText = parts.join(" ").trim();

    if (nextText === (mesh.userData.lastBubbleText || "")) return;
    mesh.userData.lastBubbleText = nextText;

    const existing = mesh.userData.bubbleSprite;
    if (existing) {
      (avatarBody || mesh).remove(existing);
      if (existing.material?.map) existing.material.map.dispose();
      existing.material?.dispose?.();
      mesh.userData.bubbleSprite = null;
    }

    if (!nextText) return;
    const bubble = makeLabelSprite(nextText.slice(0, 26), "rgba(255,255,255,0.92)", "#0f172a");
    bubble.position.y = 5.75;
    bubble.scale.set(nextText.length <= 3 ? 2.4 : 6.0, 1.4, 1);
    (avatarBody || mesh).add(bubble);
    mesh.userData.bubbleSprite = bubble;
  }

  // ---------- Per-Frame Environment & Main Loop ----------

  _animateEnvironment(dt) {
    const t = this.elapsed;

    // 1. Drifting clouds
    const w3 = (this.snapshot?.world_width || 1200) * WORLD_TO_3D;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.position.x += c.userData.speed * dt;
      if (c.position.x > w3 + 50) c.position.x = -50;
    }

    // 2. Twinkling stars + Epic Meteors & Merchant Ship bobbing
    if (this.starsPoints && (this.starsPoints.material.opacity > 0.02 || this.activeEpicEvent === "eclipse")) {
      this.starsPoints.rotation.y = t * 0.006;
      this.starsPoints.material.size = 2.1 + Math.sin(t * 3.1) * 0.35;
      if (this.activeEpicEvent === "eclipse") {
        this.starsPoints.material.opacity = Math.max(this.starsPoints.material.opacity, 0.75);
      }
    }

    const showMeteors = this.activeEpicEvent === "meteor";
    for (let i = 0; i < this._meteors.length; i++) {
      const m = this._meteors[i];
      m.visible = showMeteors;
      if (!showMeteors) continue;
      const u = m.userData;
      const p = (t * u.speed + u.phase) % 1.0;
      const cx = (this.snapshot?.world_width || 1200) * WORLD_TO_3D * 0.5;
      const cz = (this.snapshot?.world_height || 800) * WORLD_TO_3D * 0.5;
      const x = cx + u.offsetX + (p - 0.5) * 280;
      const y = 165 - p * 85;
      const z = cz + u.offsetZ + (p - 0.5) * 140;
      m.position.set(x, y, z);
      m.lookAt(x + 28, y - 8.5, z + 14);
    }

    if (this._merchantShip && this._merchantShip.visible) {
      this._merchantShip.position.y = WATER_Y + 0.14 + Math.sin(t * 1.8) * 0.16;
      this._merchantShip.rotation.z = Math.sin(t * 1.4) * 0.06;
      this._merchantShip.rotation.y = 0.45 + Math.sin(t * 0.4) * 0.12;
    }

    // 3. Water Shader time uniform
    for (let i = 0; i < this.waterShaderMats.length; i++) {
      this.waterShaderMats[i].uniforms.uTime.value = t;
    }

    // 4. Instanced grass & farm wheat wind sway uniforms
    for (let i = 0; i < this.windUniforms.length; i++) {
      this.windUniforms[i].value = t;
    }

    // 5. Waving Ayuntamiento cloth flags
    for (let i = 0; i < this.wavingFlags.length; i++) {
      const f = this.wavingFlags[i];
      const pos = f.mesh.geometry.attributes.position;
      const base = f.basePositions;
      for (let k = 0; k < pos.count; k++) {
        const bx = base[k * 3];
        const wave = Math.sin(t * 5.4 - bx * 2.1) * 0.2 * ((bx + 1.7) / 3.4);
        pos.setZ(k, wave);
      }
      pos.needsUpdate = true;
    }

    // 6. Animated Plaza fountain water jets
    for (let i = 0; i < this.fountainJets.length; i++) {
      const jet = this.fountainJets[i];
      const p = (t * 0.95 + jet.phase) % 1;
      const r = p * jet.radius;
      const arcY = jet.groundY + jet.baseY + Math.sin(p * Math.PI) * 2.1 - p * 3.2;
      jet.mesh.position.set(
        jet.cx + Math.cos(jet.angle) * r,
        Math.max(jet.groundY + 1.2, arcY),
        jet.cz + Math.sin(jet.angle) * r
      );
    }

    // 7. Weather particles centered on player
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
        if (d.y < -0.5) {
          d.y = 38 + Math.random() * 8;
          d.x = (Math.random() - 0.5) * 90;
          d.z = (Math.random() - 0.5) * 90;
        }
        pos.setXYZ(i, p3x + d.x, d.y, p3z + d.z);
      }
      pos.needsUpdate = true;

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
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // 1. First-person movement with smooth velocity damping (eliminates walking stutter)
    const typing = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
    let targetVx = 0;
    let targetVy = 0;
    let sprint = 1.0;
    const nearCampfireNow = this.isNearCampfire();
    const stamRecov = nearCampfireNow ? 0.48 : 0.22;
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
        const wantsSprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this._touchSprint;
        if (wantsSprint && this._stamina > 0.05) {
          this._sprinting = true;
          sprint = 1.45;
          this._stamina = Math.max(0, this._stamina - 0.28 * dt);
        } else {
          this._sprinting = false;
          sprint = 1.0;
          this._stamina = Math.min(1.0, this._stamina + stamRecov * dt);
        }
        const mountMult = this.playerMount === "horse" ? 1.9 : this.playerMount === "boat" ? 1.75 : 1.0;
        const speed2d = 128 * sprint * mountMult;
        const len = Math.hypot(forward, strafe);
        const nf = forward / len;
        const ns = strafe / len;
        targetVx = (-Math.sin(this.yaw) * nf + Math.cos(this.yaw) * ns) * speed2d;
        targetVy = (-Math.cos(this.yaw) * nf - Math.sin(this.yaw) * ns) * speed2d;
      } else {
        this._sprinting = false;
        this._stamina = Math.min(1.0, this._stamina + stamRecov * dt);
      }
    } else {
      this._sprinting = false;
      this._stamina = Math.min(1.0, this._stamina + stamRecov * dt);
    }

    // Dynamic FOV lerp for Sprint + Stamina Bar update
    const targetFov = this._sprinting ? 76 : this._baseFov;
    const nextFov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 8));
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
    if (this._staminaBarEl && this._staminaFillEl) {
      const showStam = this._stamina < 0.99;
      this._staminaBarEl.classList.toggle("visible", showStam);
      if (showStam) {
        this._staminaFillEl.style.width = `${(this._stamina * 100).toFixed(1)}%`;
      }
    }
    const accel = 1.0 - Math.exp(-14.0 * dt);
    this.velX += (targetVx - this.velX) * accel;
    this.velY += (targetVy - this.velY) * accel;
    const speedMag = Math.hypot(this.velX, this.velY);
    const moving = speedMag > 4.0;
    if (speedMag > 0.2) {
      const maxW = this.snapshot?.world_width || 1200;
      const maxH = this.snapshot?.world_height || 800;
      this.px = clamp(this.px + this.velX * dt, 30, maxW - 30);
      this.py = clamp(this.py + this.velY * dt, 30, maxH - 30);
    }

    // Subtle Head-Bob / Horse Gallop Bob / Boat Water Bob
    if (moving) {
      this.walkPhase += dt * (this.playerMount === "horse" ? 10.5 : sprint > 1.2 ? 11.5 : 8.2);
      this.bobAmount = lerp(this.bobAmount, 1.0, Math.min(1, dt * 10));
    } else {
      this.bobAmount = lerp(this.bobAmount, 0.0, Math.min(1, dt * 8));
    }
    let headBobOffset = Math.sin(this.walkPhase) * 0.11 * this.bobAmount;
    if (this.playerMount === "horse") {
      headBobOffset = Math.abs(Math.sin(this.walkPhase * 1.15)) * 0.16 * this.bobAmount;
      if (this._fpHorseView) {
        this._fpHorseView.position.y = -1.06 + Math.sin(this.walkPhase * 1.15) * 0.055 * this.bobAmount;
      }
    } else if (this.playerMount === "boat") {
      headBobOffset = Math.sin(this.elapsed * 2.6) * 0.05;
      if (this._fpBoatView) {
        this._fpBoatView.position.y = -1.16 + Math.sin(this.elapsed * 2.6) * 0.035;
      }
    }

    // 2. Smoothly interpolate & animate articulated beings on sculpted terrain
    const beingLerp = Math.min(1, dt * 8);
    for (const mesh of this.beingMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      const prevX = mesh.position.x;
      const prevZ = mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * beingLerp;
      mesh.position.z += (tz - mesh.position.z) * beingLerp;

      const groundY = this.getWalkableHeight(mesh.position.x / WORLD_TO_3D, mesh.position.z / WORLD_TO_3D);
      mesh.position.y += (groundY - mesh.position.y) * Math.min(1, dt * 12);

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
          const swing = Math.sin(parts.walkCycle) * 0.60;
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
          const damp = Math.max(0, 1 - dt * 10);
          parts.leftLegPivot.rotation.x *= damp;
          parts.rightLegPivot.rotation.x *= damp;
          parts.leftArmPivot.rotation.x *= damp;
          parts.rightArmPivot.rotation.x *= damp;
          const breath = Math.sin(this.elapsed * 2.4 + parts.idlePhase) * 0.024;
          parts.torso.scale.y = 1.0 + breath;
          parts.head.position.y = 2.74 + breath * 1.4;
        }
      }
    }

    // 3. Smoothly interpolate & animate wildlife on sculpted terrain / water / sky
    const wildLerp = Math.min(1, dt * 6);
    for (const mesh of this.wildlifeMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      const prevX = mesh.position.x;
      const prevZ = mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * wildLerp;
      mesh.position.z += (tz - mesh.position.z) * wildLerp;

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
      const wx2d = mesh.position.x / WORLD_TO_3D;
      const wy2d = mesh.position.z / WORLD_TO_3D;
      const ph = this.elapsed * 6.0 + (mesh.userData.animPhase || 0);

      if (kind === "bird") {
        const groundY = Math.max(0, this.getTerrainHeight(wx2d, wy2d));
        mesh.position.y = groundY;
        if (mesh.userData.wings) {
          const flap = Math.sin(this.elapsed * 11.0 + mesh.userData.animPhase) * 0.65;
          mesh.userData.wings[0].rotation.z = flap;
          mesh.userData.wings[1].rotation.z = -flap;
        }
        if (mesh.userData.birdRoot) {
          mesh.userData.birdRoot.position.y = 11.0 + Math.sin(this.elapsed * 2.2 + mesh.userData.animPhase) * 0.85;
        }
      } else if (kind === "duck") {
        const surfaceY = Math.max(WATER_Y - 0.04, this.getTerrainHeight(wx2d, wy2d));
        mesh.position.y = surfaceY + Math.sin(this.elapsed * 3.0 + mesh.userData.animPhase) * 0.07;
      } else if (kind === "fish") {
        const bedY = this.getTerrainHeight(wx2d, wy2d);
        mesh.position.y = Math.max(bedY + 0.25, WATER_Y - 0.28);
      } else {
        const groundY = this.getWalkableHeight(wx2d, wy2d);
        const hop = kind === "rabbit" && speed > 0.15 ? Math.abs(Math.sin(ph * 1.4)) * 0.48 : 0;
        mesh.position.y += (groundY + hop - mesh.position.y) * Math.min(1, dt * 12);
        if (mesh.userData.legs && speed > 0.15) {
          const s = Math.sin(ph) * 0.45;
          mesh.userData.legs[0].rotation.x = s;
          mesh.userData.legs[1].rotation.x = -s;
          mesh.userData.legs[2].rotation.x = -s;
          mesh.userData.legs[3].rotation.x = s;
        }
      }
    }

    // 4. Animate sky, water, wind, flags, fountain, weather
    this._animateEnvironment(dt);

    // Keep shadow frustum & sky dome smoothly following player
    const player3X = this.px * WORLD_TO_3D;
    const player3Z = this.py * WORLD_TO_3D;
    let basePlayerY = this.getWalkableHeight(this.px, this.py);
    let extraEye = 0;
    if (this.playerMount === "horse") {
      extraEye = 0.85;
    } else if (this.playerMount === "boat") {
      const th = this.getTerrainHeight(this.px, this.py);
      if (th < WATER_Y + 0.25) basePlayerY = WATER_Y + 0.35;
    }
    const targetEyeY = basePlayerY + EYE_HEIGHT + extraEye;
    this._smoothEyeY += (targetEyeY - this._smoothEyeY) * Math.min(1, dt * 12);

    if (this.sunLight && this.snapshot && this.renderer.shadowMap.enabled) {
      const movedShadow = Math.hypot(player3X - this._lastShadowAnchorX, player3Z - this._lastShadowAnchorZ);
      if (movedShadow > 14.0 || now - this._lastShadowUpdateAt > 2500) {
        const snapX = Math.round(player3X / 4) * 4;
        const snapZ = Math.round(player3Z / 4) * 4;
        this.sunLight.position.set(snapX + this._sunDirX * 110, this._sunDirY * 130, snapZ - 55);
        this.sunLight.target.position.set(snapX, 0, snapZ);
        this.sunLight.target.updateMatrixWorld();
        this.renderer.shadowMap.needsUpdate = true;
        this._lastShadowAnchorX = snapX;
        this._lastShadowAnchorZ = snapZ;
        this._lastShadowUpdateAt = now;
      }
    }
    if (this.skyDome) {
      this.skyDome.position.set(player3X, this._smoothEyeY, player3Z);
    }

    // Lightweight jump arc physics
    if (this._jumpOffset > 0 || this._jumpVel > 0) {
      this._jumpOffset += this._jumpVel * dt;
      this._jumpVel -= 18.0 * dt;
      if (this._jumpOffset <= 0) {
        this._jumpOffset = 0;
        this._jumpVel = 0;
      }
    }

    // 5. Smooth 1st / 3rd Person Camera Positioning + Local Avatar sync
    const targetCamDist = this._thirdPerson ? 6.2 : 0.0;
    this._camDist += (targetCamDist - this._camDist) * Math.min(1, dt * 10);
    const inThirdPerson = this._camDist > 0.6;

    if (this._fpHorseView) this._fpHorseView.visible = !inThirdPerson && this.playerMount === "horse";
    if (this._fpBoatView) this._fpBoatView.visible = !inThirdPerson && this.playerMount === "boat";
    if (this._lanternGroup) this._lanternGroup.visible = !inThirdPerson && this._lanternOn;

    if (this._localAvatar) {
      this._localAvatar.visible = inThirdPerson;
      if (inThirdPerson) {
        this._localAvatar.position.set(player3X, basePlayerY + this._jumpOffset, player3Z);
        this._localAvatar.rotation.y = this.yaw + Math.PI;
        const avAura = this._localAvatar.userData.cosmetics?.auraRing;
        if (avAura && avAura.visible) {
          avAura.rotation.z = this.elapsed * 1.4;
          avAura.position.y = 0.28 + Math.sin(this.elapsed * 2.8) * 0.10;
        }
        const mountLegs = this._localAvatar.userData.mounts?.horseMount?.userData?.legs;
        if (mountLegs && this.playerMount === "horse") {
          const swing = moving ? Math.sin(this.walkPhase * 1.2) * 0.55 : 0;
          mountLegs[0].rotation.x = swing;
          mountLegs[1].rotation.x = -swing;
          mountLegs[2].rotation.x = -swing;
          mountLegs[3].rotation.x = swing;
        }
      }
    }

    let camX = player3X;
    let camZ = player3Z;
    let camY = this._smoothEyeY + headBobOffset + this._jumpOffset;
    if (this._camDist > 0.02) {
      const cosP = Math.cos(this.pitch);
      camX = player3X + Math.sin(this.yaw) * cosP * this._camDist;
      camZ = player3Z + Math.cos(this.yaw) * cosP * this._camDist;
      camY = this._smoothEyeY + this._jumpOffset - Math.sin(this.pitch) * this._camDist;
      const groundAtCam = this.getTerrainHeight(camX / WORLD_TO_3D, camZ / WORLD_TO_3D);
      if (camY < groundAtCam + 0.8) camY = groundAtCam + 0.8;
    }

    this.camera.position.set(camX, camY, camZ);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // 6. Nearest living being within interaction range (< 85 world units)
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

    // Smoothly interpolate other 3D visitors & animate aura
    for (const mesh of this.visitorMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * Math.min(1, dt * 8);
      mesh.position.z += (tz - mesh.position.z) * Math.min(1, dt * 8);
      mesh.position.y = this.getWalkableHeight(mesh.position.x / WORLD_TO_3D, mesh.position.z / WORLD_TO_3D);
      const tyaw = mesh.userData.targetYaw ?? mesh.rotation.y;
      mesh.rotation.y = tyaw;
      const aura = mesh.userData.cosmetics?.auraRing;
      if (aura && aura.visible) {
        aura.rotation.z = this.elapsed * 1.4;
        aura.position.y = 0.28 + Math.sin(this.elapsed * 2.8) * 0.10;
      }
      const vPets = mesh.userData.pets;
      if (vPets) {
        if (vPets.owl.visible) vPets.owl.position.y = 2.45 + Math.sin(this.elapsed * 3.4) * 0.22;
        if (vPets.wisp.visible) {
          vPets.wisp.position.y = 2.15 + Math.sin(this.elapsed * 4.0) * 0.25;
          vPets.wisp.rotation.y = this.elapsed * 2.2;
        }
      }
    }

    // Local Player Companion Pet following smoothly ahead-left
    if (this._playerPetGroup && this._playerPetGroup.visible) {
      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      const leftX = -Math.cos(this.yaw);
      const leftZ = Math.sin(this.yaw);
      const targetPX = player3X + fwdX * 2.4 + leftX * 1.9;
      const targetPZ = player3Z + fwdZ * 2.4 + leftZ * 1.9;
      this._playerPetGroup.position.x += (targetPX - this._playerPetGroup.position.x) * Math.min(1, dt * 6);
      this._playerPetGroup.position.z += (targetPZ - this._playerPetGroup.position.z) * Math.min(1, dt * 6);
      const petBaseY = this.getWalkableHeight(this._playerPetGroup.position.x / WORLD_TO_3D, this._playerPetGroup.position.z / WORLD_TO_3D);
      const pk = this._playerPetKind;
      if (pk === "fox") {
        const trot = moving ? Math.abs(Math.sin(this.walkPhase * 1.3)) * 0.18 : 0;
        this._playerPetGroup.position.y += (petBaseY + trot - this._playerPetGroup.position.y) * Math.min(1, dt * 12);
        this._playerPetGroup.rotation.y = this.yaw + Math.PI;
      } else if (pk === "owl") {
        const ty = petBaseY + 2.45 + Math.sin(this.elapsed * 3.6) * 0.25;
        this._playerPetGroup.position.y += (ty - this._playerPetGroup.position.y) * Math.min(1, dt * 8);
        this._playerPetGroup.rotation.y = this.yaw + Math.PI;
      } else if (pk === "wisp") {
        const orbit = this.elapsed * 1.8;
        this._playerPetGroup.position.x = player3X + Math.cos(orbit) * 2.1;
        this._playerPetGroup.position.z = player3Z + Math.sin(orbit) * 2.1;
        this._playerPetGroup.position.y = petBaseY + 2.1 + Math.sin(this.elapsed * 4.2) * 0.28;
        this._playerPetGroup.rotation.y = this.elapsed * 2.5;
      }
    }

    // Daily Hidden Relic orb gentle rotation & pulse
    if (this._relicMesh && this._relicMesh.visible) {
      if (this._relicOrb) {
        this._relicOrb.position.y = 1.55 + Math.sin(this.elapsed * 3.0) * 0.16;
        this._relicOrb.rotation.y = this.elapsed * 1.6;
      }
      if (this._relicRing) {
        this._relicRing.rotation.z = this.elapsed * 1.8;
        this._relicRing.scale.setScalar(0.95 + Math.sin(this.elapsed * 3.5) * 0.08);
      }
    }

    // 6b. Gently bob/rotate 3D collectibles & find nearest within 105 world units
    let bestCol = null;
    let bestColDist = 105;
    for (const mesh of this.collectibleMeshes.values()) {
      const c = mesh.userData.collectible;
      if (!c) continue;
      const ph = this.elapsed * 2.2 + (mesh.userData.phase || 0);
      const spin = mesh.userData.spinNode;
      if (spin) {
        spin.rotation.y = this.elapsed * 1.15 + (mesh.userData.phase || 0);
        if (mesh.userData.kind === "fish") {
          spin.position.y = Math.abs(Math.sin(ph * 1.1)) * 0.65;
        } else {
          spin.position.y = Math.sin(ph) * 0.18;
        }
      }
      if (mesh.userData.ringNode) {
        const sc = (mesh.userData.kind === "herbs" ? 0.85 : 1.05) + Math.sin(ph * 1.3) * 0.08;
        mesh.userData.ringNode.scale.setScalar(sc);
      }
      const d = Math.hypot((c.x ?? 0) - this.px, (c.y ?? 0) - this.py);
      if (d < bestColDist) {
        bestColDist = d;
        bestCol = c;
      }
    }
    if ((bestCol?.id || null) !== (this.nearestCollectible?.id || null)) {
      this.nearestCollectible = bestCol;
      this.callbacks.onNearestCollectibleChange?.(bestCol);
    }

    // 6c. Animate Visitor Campfires (flickering flame cones, zero allocations)
    for (const mesh of this.visitorStructureMeshes.values()) {
      const fp = mesh.userData.fireParts;
      if (!fp) continue;
      const ph = this.elapsed * 9.5 + (mesh.userData.phase || 0);
      const flick = 0.88 + Math.sin(ph) * 0.14 + Math.cos(ph * 1.7) * 0.08;
      fp.outerFlame.scale.set(0.46 * (0.94 + Math.sin(ph * 0.7) * 0.08), 0.85 * flick, 0.46);
      fp.outerFlame.rotation.y = this.elapsed * 1.2;
      fp.innerFlame.scale.set(0.25, 0.56 * (0.9 + Math.cos(ph * 1.4) * 0.16), 0.25);
      fp.glowRing.scale.setScalar(1.32 + Math.sin(ph * 0.8) * 0.10);
    }

    // 6d. Gently pulse/rotate active 3D Race Checkpoint Beacon
    if (this._raceBeacon && this._raceBeacon.visible && this._raceBeaconRing) {
      this._raceBeaconRing.rotation.z = this.elapsed * 2.2;
      this._raceBeaconRing.position.y = 3.2 + Math.sin(this.elapsed * 3.2) * 0.45;
      const sc = 1.0 + Math.sin(this.elapsed * 4.0) * 0.08;
      this._raceBeaconRing.scale.setScalar(sc);
    }

    // 6e. Throttled Circular Radar (~10 Hz) & Top Compass (~15 Hz)
    if (this._minimapCanvas && now - this._lastMinimapAt > 100) {
      this._lastMinimapAt = now;
      this.drawMinimap(this._minimapCanvas);
    }
    if (this._compassCanvas && now - this._lastCompassAt > 66) {
      this._lastCompassAt = now;
      this.drawCompass(this._compassCanvas);
    }

    // 6g. 3D GPU Fireworks Celebration Burst (uniforms only, 0 per-frame allocations)
    if (this._fireworksPoints && this._fireworksMat) {
      if (this._fireworkQueue.length && this.elapsed >= this._fireworkQueue[0].startAt) {
        const nextFw = this._fireworkQueue.shift();
        this._fireworksMat.uniforms.uOrigin.value.set(nextFw.x, nextFw.y, nextFw.z);
        this._fireworkAge = 0.0;
        this._fireworksPoints.visible = true;
      }
      if (this._fireworkAge >= 0) {
        this._fireworkAge += dt;
        this._fireworksMat.uniforms.uAge.value = this._fireworkAge;
        if (this._fireworkAge > 2.35) {
          this._fireworkAge = -1;
          this._fireworksPoints.visible = false;
        }
      }
    }

    // 6f. GPU-Driven Atmospheric Particles (uniforms only, 0 CPU vertex updates)
    if (this._atmoPoints && this._atmoMat && this.snapshot) {
      const seasonStr = String(this.snapshot.civilization?.season || "").toLowerCase();
      const weatherStr = String(this.snapshot.weather || "").toLowerCase();
      const dayProgress = ((Number(this.snapshot.hour ?? 12) % 24) + 24) % 24 / 24;
      let mode = 0.0;
      if (seasonStr.includes("invierno")) {
        mode = 2.0;
        this._atmoMat.uniforms.uColor.value.setHex(0xe0f2fe);
      } else if (this.activeEpicEvent === "meteor") {
        mode = 3.0;
        this._atmoMat.uniforms.uColor.value.setHex(0xfde047);
      } else if (weatherStr.includes("lluv") || weatherStr.includes("torment") || weatherStr.includes("rain") || weatherStr.includes("storm")) {
        mode = 3.0;
        this._atmoMat.uniforms.uColor.value.setHex(0xbae6fd);
      } else if (dayProgress > 0.72 || dayProgress < 0.22) {
        mode = 1.0;
        this._atmoMat.uniforms.uColor.value.setHex(0xfef08a);
      }
      this._atmoMat.uniforms.uMode.value = mode;
      this._atmoPoints.visible = mode > 0.5;
      if (mode > 0.5) {
        this._atmoMat.uniforms.uTime.value = this.elapsed;
        this._atmoMat.uniforms.uCenter.value.copy(this.camera.position);
      }
    }

    // 6h. 3D Adventurer Lantern flicker + rolling 500ms FPS average
    if (this._lanternOn && this._lanternLight) {
      this._lanternLight.intensity = 2.2 + Math.sin(this.elapsed * 9.0) * 0.15;
      if (this._lanternGroup) {
        this._lanternGroup.position.y = -0.58 + Math.sin(this.walkPhase) * 0.025 * this.bobAmount;
      }
    }
    this._fpsFrames++;
    if (!this._fpsLastAt) this._fpsLastAt = now;
    if (now - this._fpsLastAt >= 500) {
      this._fps = Math.round((this._fpsFrames * 1000) / Math.max(1, now - this._fpsLastAt));
      this._fpsFrames = 0;
      this._fpsLastAt = now;
      if (this._fpsBadgeEl) {
        this._fpsBadgeEl.textContent = `${this._fps} FPS`;
      }
    }

    // 6i. Animated 3D Monuments (Windmill blades & Grand Lagoon Lighthouse beam)
    if (this._windmillBlades) {
      this._windmillBlades.rotation.z -= dt * 0.65;
    }
    if (this._lighthouseBeam && this.snapshot) {
      const dp = (((Number(this.snapshot.hour ?? 12) % 24) + 24) % 24) / 24;
      const showBeam = dp > 0.68 || dp < 0.24 || this.activeEpicEvent === "eclipse";
      this._lighthouseBeam.visible = showBeam;
      if (showBeam) {
        this._lighthouseBeam.rotation.y += dt * 0.55;
      }
    }

    // 7. Sync visitor coordinates + yaw to backend every 450ms
    if (now - this.lastSyncAt > 450) {
      this.lastSyncAt = now;
      this.callbacks.onSyncPos?.(this.px, this.py, this.yaw);
    }

    this.renderer.render(this.scene, this.camera);
  }

  // ---------- Input & Resize Events ----------

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (!this.active) return;
      const typing = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
      if (typing) return;
      this.keys.add(e.code);
      if (e.code === "KeyE") {
        const nearCit = this.getNearestLivingBeing(65);
        if (nearCit && this.callbacks.onCitizenSocial) {
          this.callbacks.onCitizenSocial("greet", nearCit);
        } else if (this.nearestBeing) {
          if (document.pointerLockElement) document.exitPointerLock?.();
          this.callbacks.onInteract?.("talk", this.nearestBeing);
        }
      } else if (e.code === "KeyG") {
        const nearCit = this.getNearestLivingBeing(65);
        if (nearCit && this.callbacks.onCitizenSocial) {
          this.callbacks.onCitizenSocial("gift", nearCit);
        } else if (this.nearestBeing) {
          this.callbacks.onInteract?.("gift", this.nearestBeing);
        }
      } else if (e.code === "KeyF") {
        this.callbacks.onToggleLantern?.();
      } else if (e.code === "KeyM") {
        this.callbacks.onPlayLute?.();
      } else if (e.code === "KeyC" && this.nearestCollectible) {
        this.callbacks.onCollect?.(this.nearestCollectible);
      } else if (e.code === "KeyT") {
        e.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock?.();
        this.callbacks.onOpenVisitorChat?.();
      } else if (e.code === "KeyR") {
        if (this.callbacks.onClaimRelicOrToggleMount) {
          this.callbacks.onClaimRelicOrToggleMount();
        } else {
          this.callbacks.onToggleMount?.();
        }
      } else if (e.code === "Space") {
        this.triggerJump();
      } else if (e.code === "KeyV") {
        this.callbacks.onToggleCamera?.();
      } else if (e.key === "?") {
        e.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock?.();
        this.callbacks.onToggleHelp?.();
      }
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onMouseMove = (e) => {
      if (!this.active || !this.pointerLocked) return;
      this.yaw -= e.movementX * 0.0024;
      this.pitch = clamp(this.pitch - e.movementY * 0.0024, -1.1, 1.1);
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
      this.renderer.setPixelRatio(this._getTargetPixelRatio());
      this.renderer.setSize(w, h);
    };

    // Touch look on mobile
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
      this.pitch = clamp(this.pitch - dy * 0.0045, -1.0, 1.0);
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
