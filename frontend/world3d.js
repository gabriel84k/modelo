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
  ctx.fillRect(8, 10, 240, 44);
  ctx.strokeStyle = "rgba(148,163,184,0.5)";
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 10, 240, 44);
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

    // Scene groups & caches
    this.staticGroup = null;
    this.beingMeshes = new Map();
    this.wildlifeMeshes = new Map();
    this.staticSignature = "";
    this.nearestBeing = null;
    this.jailed = false;
    this.sunLight = null;
    this.ambientLight = null;
    this.groundMesh = null;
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
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement?.remove();
      this.renderer = null;
    }
    this.beingMeshes.clear();
    this.wildlifeMeshes.clear();
    this.staticSignature = "";
  }

  _initScene() {
    this.container.innerHTML = "";
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7dd3fc);
    this.scene.fog = new THREE.Fog(0x7dd3fc, 90, 260);

    this.camera = new THREE.PerspectiveCamera(68, w / h, 0.2, 420);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.container.appendChild(this.renderer.domElement);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.05);
    this.sunLight.position.set(120, 180, 90);
    this.scene.add(this.sunLight);

    this.staticGroup = new THREE.Group();
    this.scene.add(this.staticGroup);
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

    const w3 = w2d * WORLD_TO_3D;
    const h3 = h2d * WORLD_TO_3D;

    // Ground plane (seasonal)
    const groundCol = season.includes("invierno")
      ? 0xdbeafe
      : season.includes("oto")
        ? 0xa1824a
        : 0x4f8a52;
    const groundGeo = new THREE.PlaneGeometry(w3 + 80, h3 + 80);
    const groundMat = new THREE.MeshLambertMaterial({ color: groundCol });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.set(w3 / 2, 0, h3 / 2);
    this.staticGroup.add(this.groundMesh);

    // Winding 3D River & Wooden Bridges
    const waterCol = season.includes("invierno") ? 0x93c5fd : 0x0284c7;
    const waterMat = new THREE.MeshLambertMaterial({ color: waterCol });
    const bridgeMat = new THREE.MeshLambertMaterial({ color: 0x78350f });
    for (let rx = 0; rx < w2d; rx += 28) {
      const ry = 485 + Math.sin(rx * 0.0045) * 42;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.16, 8.2), waterMat);
      seg.position.set(rx * WORLD_TO_3D, 0.04, ry * WORLD_TO_3D);
      this.staticGroup.add(seg);
    }
    const bridgeXs = [245, 600, 955];
    for (let bx = 1320; bx < w2d - 80; bx += 420) bridgeXs.push(bx);
    for (const bx of bridgeXs) {
      const by = 485 + Math.sin(bx * 0.0045) * 42;
      const br = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.55, 12.0), bridgeMat);
      br.position.set(bx * WORLD_TO_3D, 0.35, by * WORLD_TO_3D);
      this.staticGroup.add(br);
    }

    // Zones landmarks
    for (const z of zones) {
      const zx = z.x * WORLD_TO_3D;
      const zz = z.y * WORLD_TO_3D;
      const zw = (z.w || 200) * WORLD_TO_3D;
      const zh = (z.h || 150) * WORLD_TO_3D;

      const padMat = new THREE.MeshLambertMaterial({
        color: z.type === "farm" ? 0x6b4f2a : z.type === "social" ? 0xcbd5e1 : 0x6b7280,
      });
      const pad = new THREE.Mesh(new THREE.BoxGeometry(zw * 0.85, 0.12, zh * 0.85), padMat);
      pad.position.set(zx, 0.06, zz);
      this.staticGroup.add(pad);

      if (z.id === "forest" || z.type === "nature") {
        // Dense 3D Forest trees around the lake
        const lake = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 0.2, 20), waterMat);
        lake.position.set(zx, 0.08, zz);
        this.staticGroup.add(lake);
        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2 + (i % 3) * 0.18;
          const rad = 14 + (i % 4) * 5.2;
          this._addTree3D(zx + Math.cos(ang) * rad, zz + Math.sin(ang) * rad * 0.78, season);
        }
      } else if (z.id === "homes" || z.type === "rest") {
        this._addHouse3D(zx - 10, zz - 7, 0xb45309);
        this._addHouse3D(zx + 10, zz - 5, 0x9a3412);
        this._addHouse3D(zx, zz + 9, 0xc2410c);
      } else if (z.id === "library" || z.type === "knowledge") {
        this._addHouse3D(zx, zz, 0x2563eb, 13, 8, 9);
      } else if (z.id === "plaza" || z.type === "social") {
        // Central fountain
        const basin = new THREE.Mesh(
          new THREE.CylinderGeometry(5.5, 6.2, 1.3, 18),
          new THREE.MeshLambertMaterial({ color: 0x94a3b8 })
        );
        basin.position.set(zx, 0.65, zz);
        this.staticGroup.add(basin);
        const fWater = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 1.45, 16), waterMat);
        fWater.position.set(zx, 0.68, zz);
        this.staticGroup.add(fWater);
      } else if (z.id === "market" || z.type === "work") {
        this._addHouse3D(zx - 8, zz, 0xd97706, 9, 5.5, 7);
        this._addHouse3D(zx + 9, zz + 4, 0x0d9488, 8, 5, 6);
      } else if (z.id === "tavern" || z.type === "food") {
        this._addHouse3D(zx, zz, 0x92400e, 12, 6.5, 8);
      } else if (z.type !== "farm") {
        this._addHouse3D(zx, zz, 0x6366f1, 10, 6, 8);
      }

      const lbl = makeLabelSprite(z.name, "rgba(15,23,42,0.72)", "#e2e8f0");
      lbl.position.set(zx, 10.5, zz);
      lbl.scale.set(9.5, 2.2, 1);
      this.staticGroup.add(lbl);
    }

    // Constructed civilization buildings (including Ayuntamiento!)
    for (const b of buildings) {
      const bx = b.x * WORLD_TO_3D;
      const bz = b.y * WORLD_TO_3D;
      const roofCol =
        b.kind === "town_hall"
          ? 0x1d4ed8
          : b.kind === "infirmary"
            ? 0xef4444
            : b.kind === "granary"
              ? 0xd97706
              : b.kind === "school"
                ? 0x2563eb
                : 0x78350f;
      if (b.completed) {
        const isHall = b.kind === "town_hall";
        this._addHouse3D(bx, bz, roofCol, isHall ? 14 : 9, isHall ? 8.5 : 5.5, isHall ? 10 : 7);
      } else {
        const scaf = new THREE.Mesh(
          new THREE.BoxGeometry(8, 4.5, 7),
          new THREE.MeshLambertMaterial({ color: 0xb45309, wireframe: true })
        );
        scaf.position.set(bx, 2.25, bz);
        this.staticGroup.add(scaf);
      }
      const bLbl = makeLabelSprite(b.kind === "town_hall" ? "🏛️ Ayuntamiento" : b.name, "rgba(30,41,59,0.85)", "#fde68a");
      bLbl.position.set(bx, b.kind === "town_hall" ? 12.5 : 8.8, bz);
      bLbl.scale.set(8.0, 1.9, 1);
      this.staticGroup.add(bLbl);
    }
  }

  _addTree3D(x, z, season) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.75, 4.2, 7),
      new THREE.MeshLambertMaterial({ color: 0x78350f })
    );
    trunk.position.set(x, 2.1, z);
    this.staticGroup.add(trunk);

    const leafCol = season.includes("invierno") ? 0xcbd5e1 : season.includes("oto") ? 0xd97706 : 0x15803d;
    const crown = new THREE.Mesh(
      new THREE.ConeGeometry(3.2, 7.2, 7),
      new THREE.MeshLambertMaterial({ color: leafCol })
    );
    crown.position.set(x, 6.8, z);
    this.staticGroup.add(crown);
  }

  _addHouse3D(x, z, roofColor, w = 8.5, h = 5.2, d = 7.0) {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color: 0xe2d5c3 })
    );
    wall.position.set(x, h / 2, z);
    this.staticGroup.add(wall);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(w, d) * 0.76, h * 0.65, 4),
      new THREE.MeshLambertMaterial({ color: roofColor })
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.set(x, h + h * 0.32, z);
    this.staticGroup.add(roof);

    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 2.8, 0.3),
      new THREE.MeshLambertMaterial({ color: 0x451a03 })
    );
    door.position.set(x, 1.4, z + d / 2 + 0.08);
    this.staticGroup.add(door);
  }

  _createBeingMesh(being) {
    const group = new THREE.Group();
    const isGuard = being.role === "Guardia";
    const bodyCol = new THREE.Color(isGuard ? "#1d4ed8" : being.color || "#38bdf8");
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 2.2, 10),
      new THREE.MeshLambertMaterial({ color: bodyCol })
    );
    body.position.y = 1.2;
    group.add(body);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.68, 12, 10),
      new THREE.MeshLambertMaterial({ color: 0xfde68a })
    );
    head.position.y = 2.85;
    group.add(head);

    const hairCol = new THREE.Color(isGuard ? "#f59e0b" : being.hair_color || "#1e293b");
    const hat = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshLambertMaterial({ color: hairCol })
    );
    hat.position.y = 2.95;
    group.add(hat);

    const label = makeLabelSprite(
      isGuard ? `🛡️ ${being.name}` : being.name,
      isGuard ? "rgba(30,58,138,0.9)" : "rgba(15,23,42,0.82)",
      isGuard ? "#fde047" : "#f8fafc"
    );
    label.position.y = 4.6;
    group.add(label);
    return group;
  }

  _createWildlifeMesh(w) {
    const group = new THREE.Group();
    const colorMap = {
      horse: 0x92400e,
      sheep: 0xf8fafc,
      deer: 0xb45309,
      wolf: 0x64748b,
      bear: 0x5c3a21,
      fox: 0xea580c,
      rabbit: 0xe2e8f0,
      duck: 0xfef08a,
      bird: 0xf8fafc,
      fish: 0xfb923c,
    };
    const size = w.kind === "bear" ? 1.5 : w.kind === "horse" ? 1.3 : w.kind === "rabbit" || w.kind === "bird" ? 0.55 : 0.9;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size * 1.4, size, size * 0.85),
      new THREE.MeshLambertMaterial({ color: colorMap[w.kind] || 0xb45309 })
    );
    mesh.position.y = w.kind === "bird" ? 9.5 : size * 0.6;
    group.add(mesh);
    return group;
  }

  updateSnapshot(snapshot) {
    if (!snapshot) return;
    this.snapshot = snapshot;
    if (!this.active || !this.scene) return;

    this._rebuildStaticWorld();

    // Update Sky & Day/Night lighting
    const hour = Number(snapshot.hour ?? 12);
    const isNight = hour < 6 || hour >= 20;
    const isDusk = (hour >= 18 && hour < 20) || (hour >= 6 && hour < 8);
    const skyCol = isNight ? 0x0b132b : isDusk ? 0xd97757 : 0x7dd3fc;
    this.scene.background.setHex(skyCol);
    this.scene.fog.color.setHex(skyCol);
    this.ambientLight.intensity = isNight ? 0.35 : isDusk ? 0.55 : 0.78;
    this.sunLight.intensity = isNight ? 0.25 : 1.05;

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
        this.scene.add(mesh);
        this.beingMeshes.set(b.id, mesh);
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

  _loop(now) {
    if (!this.active) return;
    this.rafId = requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // 1. Move player in first-person if not jailed & not typing in an input
    const typing = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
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
        const sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 1.8 : 1.0;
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

    // 2. Smoothly interpolate beings & wildlife meshes
    for (const mesh of this.beingMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * Math.min(1, dt * 8);
      mesh.position.z += (tz - mesh.position.z) * Math.min(1, dt * 8);
    }
    for (const mesh of this.wildlifeMeshes.values()) {
      const tx = mesh.userData.targetX ?? mesh.position.x;
      const tz = mesh.userData.targetZ ?? mesh.position.z;
      mesh.position.x += (tx - mesh.position.x) * Math.min(1, dt * 6);
      mesh.position.z += (tz - mesh.position.z) * Math.min(1, dt * 6);
    }

    // 3. Position camera
    this.camera.position.set(this.px * WORLD_TO_3D, EYE_HEIGHT, this.py * WORLD_TO_3D);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // 4. Find nearest living being within interaction range (< 85 world units)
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

    // 5. Sync visitor coordinates to backend every 450ms so Guards & beings see you live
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
