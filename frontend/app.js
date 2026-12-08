import { WorldRenderer } from "/static/renderer.js";
import { AmbientAudioEngine } from "/static/ambient_audio.js";

const ambientAudio = new AmbientAudioEngine();

// --- AI Provider Presets ---
const AI_PRESETS = {
  lm_studio: {
    provider: "lm_studio",
    base_url: "http://localhost:1234/v1",
    modelPlaceholder: "Ej. local-model / llama-3.2-3b-instruct",
  },
  ollama: {
    provider: "ollama",
    base_url: "http://localhost:11434/v1",
    modelPlaceholder: "Ej. llama3.2, qwen2.5, mistral",
  },
  openai: {
    provider: "openai",
    base_url: "https://api.openai.com/v1",
    modelPlaceholder: "Ej. gpt-4o-mini",
  },
  groq: {
    provider: "groq",
    base_url: "https://api.groq.com/openai/v1",
    modelPlaceholder: "Ej. llama-3.3-70b-versatile",
  },
  gemini: {
    provider: "gemini",
    base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
    modelPlaceholder: "Ej. gemini-2.0-flash",
  },
  openrouter: {
    provider: "openrouter",
    base_url: "https://openrouter.ai/api/v1",
    modelPlaceholder: "Ej. meta-llama/llama-3.3-70b-instruct:free",
  },
  fallback: {
    provider: "fallback",
    base_url: "",
    modelPlaceholder: "Modo autónomo sin LLM",
  },
};

const WEATHER_DISPLAY = {
  soleado: "☀️ Soleado",
  sunny: "☀️ Soleado",
  lluvia: "🌧️ Lluvia",
  rain: "🌧️ Lluvia",
  tormenta: "⛈️ Tormenta",
  storm: "⛈️ Tormenta",
  festival: "🎉 Festival",
  abundancia: "🌾 Abundancia",
  abundance: "🌾 Abundancia",
};

// --- App State ---
const state = {
  snapshot: null,
  selectedId: null,
  activeTab: "chat",
  talkingToId: null,
  ws: null,
  wsRetryMs: 1000,
  lastFeedKey: "",
  lastChatKey: "",
  lastMemoriesKey: "",
  lastRelationsKey: "",
  lastListKey: "",
  lastProposalsKey: "",
  lastPluginsKey: "",
  lastCustomCss: null,
};

// --- DOM Elements ---
const $ = (id) => document.getElementById(id);

const els = {
  canvas: $("world-canvas"),
  canvasStage: $("canvas-stage"),
  tooltip: $("canvas-tooltip"),
  worldDay: $("world-day"),
  worldTime: $("world-time"),
  worldWeather: $("world-weather"),
  btnPlayPause: $("btn-play-pause"),
  playPauseIcon: $("play-pause-icon"),
  playPauseLabel: $("play-pause-label"),
  speedBtns: Array.from(document.querySelectorAll(".btn-speed")),
  btnOpenSpawn: $("btn-open-spawn"),
  btnEventsMenu: $("btn-events-menu"),
  eventsPopover: $("events-popover"),
  customEventForm: $("custom-event-form"),
  customEventInput: $("custom-event-input"),
  btnSave: $("btn-save"),
  btnReset: $("btn-reset"),
  btnOpenAi: $("btn-open-ai"),
  aiStatusDot: $("ai-status-dot"),
  wsDot: $("ws-dot"),
  wsLabel: $("ws-label"),
  popCount: $("pop-count"),
  journalPanel: $("journal-panel"),
  journalToggle: $("journal-toggle"),
  journalCount: $("journal-count"),
  journalFeed: $("journal-feed"),

  // Civilization HUD & Modal
  civEraBadge: $("civ-era-badge"),
  civSeasonBadge: $("civ-season-badge"),
  civGoalPill: $("civ-goal-pill"),
  civFood: $("civ-food"),
  civMaterials: $("civ-materials"),
  civScience: $("civ-science"),
  civCrops: $("civ-crops"),
  civTrees: $("civ-trees"),
  civFirewood: $("civ-firewood"),
  civAlive: $("civ-alive"),
  civDeceased: $("civ-deceased"),
  civBuildingsCount: $("civ-buildings-count"),
  btnExpandMap: $("btn-expand-map"),
  btnOpenCiv: $("btn-open-civ"),
  btnZoomIn: $("btn-zoom-in"),
  btnZoomOut: $("btn-zoom-out"),
  btnZoomReset: $("btn-zoom-reset"),
  modalCiv: $("modal-civ"),
  modalCivTitle: $("modal-civ-title"),
  modalCivSubtitle: $("modal-civ-subtitle"),
  civModalFood: $("civ-modal-food"),
  civModalMaterials: $("civ-modal-materials"),
  civModalScience: $("civ-modal-science"),
  civModalCrops: $("civ-modal-crops"),
  civTabBtns: Array.from(document.querySelectorAll(".civ-tab-btn")),
  civPanelBuildings: $("civ-panel-buildings"),
  civPanelCouncil: $("civ-panel-council"),
  civPanelFactions: $("civ-panel-factions"),
  civPanelLibrary: $("civ-panel-library"),
  civPanelDiscoveries: $("civ-panel-discoveries"),
  civPanelInventions: $("civ-panel-inventions"),
  civPanelUniverse: $("civ-panel-universe"),
  civPanelNewspaper: $("civ-panel-newspaper"),
  civPanelLineage: $("civ-panel-lineage"),
  civPanelMemorial: $("civ-panel-memorial"),
  civBuildingsList: $("civ-buildings-list"),
  civAutonomyMeta: $("civ-autonomy-meta"),
  btnConveneCouncil: $("btn-convene-council"),
  civActiveGoalCard: $("civ-active-goal-card"),
  civLawsCount: $("civ-laws-count"),
  civLawsList: $("civ-laws-list"),
  civGoalsDoneCount: $("civ-goals-done-count"),
  civCompletedGoalsList: $("civ-completed-goals-list"),
  civFactionsGrid: $("civ-factions-grid"),
  btnTriggerVote: $("btn-trigger-vote"),
  civVotesCount: $("civ-votes-count"),
  civVotesList: $("civ-votes-list"),
  civBooksCount: $("civ-books-count"),
  civBooksList: $("civ-books-list"),
  civDiscoveriesList: $("civ-discoveries-list"),
  civInventionsList: $("civ-inventions-list"),
  civPluginsCount: $("civ-plugins-count"),
  civPluginsList: $("civ-plugins-list"),
  civProposalsList: $("civ-proposals-list"),
  civNewspapersList: $("civ-newspapers-list"),
  civLineageList: $("civ-lineage-list"),
  civMemorialList: $("civ-memorial-list"),
  toggleWebResearch: $("toggle-web-research"),
  toggleSelfEvolution: $("toggle-self-evolution"),
  worldRulesBar: $("world-rules-bar"),
  livingWorldTheme: $("living-world-theme"),
  civThemeName: $("civ-theme-name"),
  civThemeAuthor: $("civ-theme-author"),
  civCustomCssPreview: $("civ-custom-css-preview"),
  btnEvolveStyle: $("btn-evolve-style"),
  btnResetStyle: $("btn-reset-style"),

  // Sidebar
  sidebarListView: $("sidebar-list-view"),
  sidebarInspectorView: $("sidebar-inspector-view"),
  beingsList: $("beings-list"),
  btnBackToList: $("btn-back-to-list"),
  inspectorAiBadge: $("inspector-ai-badge"),
  inspectorAvatar: $("inspector-avatar"),
  inspectorName: $("inspector-name"),
  inspectorStage: $("inspector-stage"),
  inspectorRole: $("inspector-role"),
  inspectorFaction: $("inspector-faction"),
  inspectorAge: $("inspector-age"),
  inspectorZone: $("inspector-zone"),
  inspectorSickBanner: $("inspector-sick-banner"),
  inspectorIllness: $("inspector-illness"),
  inspectorDeadBanner: $("inspector-dead-banner"),
  inspectorDeathCause: $("inspector-death-cause"),
  inspectorAction: $("inspector-action"),
  inspectorSpecialActions: $("inspector-special-actions"),
  btnBeingResearch: $("btn-being-research"),
  btnBeingInspectCode: $("btn-being-inspect-code"),
  btnBeingCreatePlugin: $("btn-being-create-plugin"),
  btnBeingWriteBook: $("btn-being-write-book"),
  inspectorInventory: $("inspector-inventory"),
  inspectorThinking: $("inspector-thinking"),
  inspectorThought: $("inspector-thought"),
  inspectorGoal: $("inspector-goal"),
  circOrigin: $("circ-origin"),
  circBirthplace: $("circ-birthplace"),
  circAmbition: $("circ-ambition"),
  circPersonality: $("circ-personality"),
  circStory: $("circ-story"),
  tabBtns: Array.from(document.querySelectorAll(".tab-btn")),
  tabChat: $("tab-chat"),
  tabMemories: $("tab-memories"),
  tabRelations: $("tab-relations"),
  chatMessages: $("chat-messages"),
  chatTyping: $("chat-typing"),
  chatTypingName: $("chat-typing-name"),
  chatForm: $("chat-form"),
  chatInput: $("chat-input"),
  chatSendBtn: $("chat-send-btn"),
  btnVoiceMic: $("btn-voice-mic"),
  btnVoiceTts: $("btn-voice-tts"),
  memoriesList: $("memories-list"),
  relationsList: $("relations-list"),

  // Spawn Modal
  modalSpawn: $("modal-spawn"),
  btnSpawnRandom: $("btn-spawn-random"),
  spawnForm: $("spawn-form"),
  spawnName: $("spawn-name"),
  spawnBirthplace: $("spawn-birthplace"),
  spawnOrigin: $("spawn-origin"),
  spawnPersonality: $("spawn-personality"),
  spawnAmbition: $("spawn-ambition"),
  spawnStory: $("spawn-story"),

  // AI Modal
  modalAi: $("modal-ai"),
  aiConfigForm: $("ai-config-form"),
  aiProvider: $("ai-provider"),
  aiBaseUrl: $("ai-base-url"),
  aiApiKey: $("ai-api-key"),
  btnToggleKey: $("btn-toggle-key"),
  aiModel: $("ai-model"),
  aiModelsDatalist: $("ai-models-datalist"),
  aiDetectedWrap: $("ai-detected-wrap"),
  aiModelSelect: $("ai-model-select"),
  aiTestResult: $("ai-test-result"),
  btnAiTest: $("btn-ai-test"),
  btnAiSave: $("btn-ai-save"),
  presetBtns: Array.from(document.querySelectorAll(".preset-btn")),

  toastContainer: $("toast-container"),
};

// --- Utilities ---
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s";
    setTimeout(() => toast.remove(), 260);
  }, 3200);
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    let detail = `Error ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || detail;
    } catch {
      // ignore
    }
    if (res.status === 403) {
      openModal($("modal-auth"));
    }
    throw new Error(detail);
  }
  return res.json();
}

function getZoneName(zoneId) {
  const zones = state.snapshot?.zones || [];
  if (Array.isArray(zones)) {
    const found = zones.find((z) => z.id === zoneId);
    if (found) return found.name;
  } else if (zones && zones[zoneId]) {
    return zones[zoneId].name || zoneId;
  }
  return zoneId || "Aldea";
}

function formatWeather(weather) {
  const key = String(weather || "soleado").toLowerCase();
  return WEATHER_DISPLAY[key] || `🌤️ ${weather}`;
}

function renderAvatarHtml(being, sizeClass = "being-avatar-sm") {
  const bg = escapeHtml(being.color || "#38bdf8");
  const hair = escapeHtml(being.hair_color || "#2c221e");
  return `
    <div class="${sizeClass}" style="background:${bg}">
      <div class="avatar-hair" style="background:${hair}"></div>
      <div class="avatar-eyes"><span></span><span></span></div>
    </div>
  `;
}

// --- Renderer & Animation Loop ---
const renderer = new WorldRenderer(els.canvas);

let lastFrameTs = performance.now();
function animate(now) {
  const dt = (now - lastFrameTs) / 1000;
  lastFrameTs = now;
  // Pause 2D canvas rendering completely while 3D WebGL is active (saves ~40-50% CPU/GPU!)
  if (!world3dInstance?.active) {
    renderer.render(dt);
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

// Silent background preload of 3D engine & Three.js so entering 3D is near-instant
setTimeout(() => {
  import("/static/world3d.js")
    .then((mod) => mod.preloadThree?.())
    .catch(() => {});
}, 1200);

const resizeObserver = new ResizeObserver(() => renderer.resize());
resizeObserver.observe(els.canvasStage);

// --- WebSocket & Snapshot Sync ---
function setWsStatus(status, label) {
  els.wsDot.className = `ws-dot ${status}`;
  els.wsLabel.textContent = label;
}

function connectWebSocket() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = `${proto}://${location.host}/ws`;
  setWsStatus("connecting", "Conectando...");

  const ws = new WebSocket(wsUrl);
  state.ws = ws;

  ws.onopen = () => {
    state.wsRetryMs = 1000;
    setWsStatus("online", "En vivo");
  };

  ws.onmessage = (event) => {
    try {
      const snap = JSON.parse(event.data);
      applySnapshot(snap);
    } catch (err) {
      console.error("Error parsing WS snapshot:", err);
    }
  };

  ws.onerror = () => {
    setWsStatus("offline", "Error de conexión");
  };

  ws.onclose = () => {
    setWsStatus("offline", "Reconectando...");
    setTimeout(() => {
      state.wsRetryMs = Math.min(state.wsRetryMs * 1.5, 8000);
      connectWebSocket();
    }, state.wsRetryMs);
  };
}

async function fetchInitialWorld() {
  try {
    const snap = await apiJson("/api/world");
    applySnapshot(snap);
  } catch (err) {
    console.warn("Initial /api/world fetch failed:", err);
  }
}

function applySnapshot(snap) {
  if (!snap) return;

  // Soporte de paquetes delta livianos de /ws (~3 Hz)
  if (snap.type === "delta" && state.snapshot) {
    const cur = state.snapshot;
    cur.day = snap.day ?? cur.day;
    cur.hour = snap.hour ?? cur.hour;
    cur.time_str = snap.time_str ?? cur.time_str;
    cur.weather = snap.weather ?? cur.weather;
    cur.paused = snap.paused ?? cur.paused;
    cur.speed = snap.speed ?? cur.speed;

    if (Array.isArray(snap.beings) && Array.isArray(cur.beings)) {
      const byId = new Map(snap.beings.map((b) => [b.id, b]));
      for (const b of cur.beings) {
        const d = byId.get(b.id);
        if (d) Object.assign(b, d);
      }
    }
    if (Array.isArray(snap.wildlife) && cur.civilization?.ecosystem) {
      cur.civilization.ecosystem.wildlife = snap.wildlife;
    }
    if (snap.visitor) {
      cur.visitor = snap.visitor;
      update3DHudFromVisitor(cur.visitor);
    }
    if (Array.isArray(snap.visitors)) {
      cur.visitors = snap.visitors;
    }
    if (Array.isArray(snap.collectibles)) {
      cur.collectibles = snap.collectibles;
    }
    if (Array.isArray(snap.missions)) {
      cur.missions = snap.missions;
    }
    if (Array.isArray(snap.leaderboard)) {
      cur.leaderboard = snap.leaderboard;
    }
    if (Array.isArray(snap.visitor_structures)) {
      cur.visitor_structures = snap.visitor_structures;
    }
    if (snap.active_epic_event !== undefined && cur.civilization) {
      cur.civilization.active_epic_event = snap.active_epic_event;
    }
    if (snap.civilization?.active_epic_event !== undefined && cur.civilization) {
      cur.civilization.active_epic_event = snap.civilization.active_epic_event;
    }
    if (snap.race) {
      cur.race = snap.race;
    }
    if (Array.isArray(snap.plaza_notes)) {
      cur.plaza_notes = snap.plaza_notes;
    }
    if (snap.community_goal) {
      cur.community_goal = snap.community_goal;
    }
    if (snap.daily_relic) {
      cur.daily_relic = snap.daily_relic;
    }
    update3DGameplayHud(cur);
    if (world3dInstance?.active) {
      world3dInstance.updateSnapshot(cur);
      return;
    }
    renderer.setSnapshot(cur);
    els.worldDay.textContent = `Día ${cur.day ?? 1}`;
    els.worldTime.textContent = cur.time_str || "08:00";
    els.worldWeather.textContent = formatWeather(cur.weather);
    return;
  }

  state.snapshot = snap;
  checkNewNewspaperEdition(snap);
  if (snap.visitor) update3DHudFromVisitor(snap.visitor);
  update3DGameplayHud(snap);
  if (world3dInstance?.active) {
    world3dInstance.updateSnapshot(snap);
    return;
  }
  renderer.setSnapshot(snap);

  // Top bar status
  els.worldDay.textContent = `Día ${snap.day ?? 1}`;
  els.worldTime.textContent = snap.time_str || "08:00";
  els.worldWeather.textContent = formatWeather(snap.weather);

  // Play / Pause
  const paused = Boolean(snap.paused);
  els.playPauseIcon.textContent = paused ? "▶" : "⏸";
  els.playPauseLabel.textContent = paused ? "Reanudar" : "Pausar";

  // Speed buttons
  const currentSpeed = Number(snap.speed || 1);
  els.speedBtns.forEach((btn) => {
    const s = Number(btn.dataset.speed);
    btn.classList.toggle("active", Math.abs(s - currentSpeed) < 0.05);
  });

  // Population & Civilization HUD
  const beings = snap.beings || [];
  const aliveCount = beings.filter((b) => b.alive !== false).length;
  els.popCount.textContent = String(aliveCount);
  renderCivilizationHud(snap.civilization, aliveCount, beings);

  // AI Status Dot
  updateAiStatusIndicator(snap.ai_config);

  // Journal Feed
  renderFeed(snap.feed || []);

  // Sidebar
  if (state.selectedId) {
    const selected = beings.find((b) => b.id === state.selectedId);
    if (selected) {
      renderInspector(selected);
    } else {
      selectBeing(null);
      renderBeingsList(beings);
    }
  } else {
    renderBeingsList(beings);
  }
}

function updateAiStatusIndicator(aiCfg) {
  if (!aiCfg) return;
  const connected = Boolean(aiCfg.connected) && aiCfg.provider !== "fallback";
  els.aiStatusDot.className = `status-dot ${connected ? "connected" : "fallback"}`;
  els.btnOpenAi.title = connected
    ? `IA Conectada (${aiCfg.provider}${aiCfg.model ? `: ${aiCfg.model}` : ""})`
    : `Modo autónomo / fallback (${aiCfg.status_message || "sin LLM conectado"})`;
}

// --- Civilization HUD & Modal ---
const BUILDING_ICONS = {
  granary: "🌾",
  infirmary: "🏥",
  school: "🏫",
  houses: "🏠",
  monument: "🗿",
  farm_plot: "🌱",
  windmill: "🌬️",
  aqueduct: "🌊",
  workshop: "⚒️",
  theater: "🎭",
  observatory: "🔭",
  clinic: "🩺",
  garden: "🌿",
  clocktower: "🕰️",
  academy: "🎓",
};

const SEASON_ICONS = {
  Primavera: "🌸",
  Verano: "☀️",
  Otoño: "🍂",
  Invierno: "❄️",
};

function renderCivilizationHud(civ, aliveCount, beings) {
  const c = civ || {};
  const civName = c.name || "Alba";
  const era = c.era || "Asentamiento";
  const season = c.season || "Primavera";
  const food = Math.round(c.food ?? 0);
  const materials = Math.round(c.materials ?? 0);
  const science = Math.round(c.science ?? 0);
  const crops = Math.round(c.crops_planted ?? 0);
  const deceased = c.deceased || [];
  const deadCount = deceased.length || beings.filter((b) => b.alive === false).length;
  const buildings = c.buildings || [];

  els.civEraBadge.textContent = `🏛️ ${civName} · ${era}`;
  if (els.civSeasonBadge) {
    els.civSeasonBadge.textContent = `${SEASON_ICONS[season] || "🍃"} ${season}`;
  }
  if (els.civGoalPill) {
    const goal = c.active_goal;
    if (goal && !goal.completed) {
      const pct = Math.max(0, Math.min(100, Math.round(goal.progress ?? 0)));
      els.civGoalPill.textContent = `🎯 ${goal.title} (${pct}%)`;
      els.civGoalPill.classList.remove("hidden");
    } else {
      els.civGoalPill.classList.add("hidden");
    }
  }
  els.civFood.textContent = String(food);
  els.civMaterials.textContent = String(materials);
  els.civScience.textContent = String(science);
  els.civCrops.textContent = String(crops);
  const eco = c.ecosystem || {};
  if (els.civTrees) {
    els.civTrees.textContent = `${Math.round(eco.trees ?? 0)}/${Math.round(eco.max_trees ?? 25)}`;
  }
  if (els.civFirewood) {
    els.civFirewood.textContent = String(Math.round(eco.firewood ?? 0));
  }
  els.civAlive.textContent = String(aliveCount);
  els.civDeceased.textContent = String(deadCount);
  els.civBuildingsCount.textContent = String(buildings.length);

  // Live AI-Authored Aesthetic CSS Evolution
  const nextCss = c.custom_css || "";
  if (nextCss !== state.lastCustomCss) {
    state.lastCustomCss = nextCss;
    if (els.livingWorldTheme) {
      els.livingWorldTheme.textContent = nextCss;
    }
  }

  // If Civilization modal is open, keep it live-updated
  if (!els.modalCiv.classList.contains("hidden")) {
    renderCivilizationModal(c);
  }
}

function renderCivilizationModal(civ) {
  const c = civ || {};
  const civName = c.name || "Alba";
  const era = c.era || "Asentamiento";
  els.modalCivTitle.textContent = `🏛️ Civilización ${civName}`;
  els.modalCivSubtitle.textContent = `Era: ${era} · Estación: ${c.season || "Primavera"} · Autonomía Nv.${c.autonomy_level ?? 1}`;

  // Council tab: active goal, enacted laws, completed goals
  if (els.civAutonomyMeta) {
    els.civAutonomyMeta.textContent = `Autonomía Nv.${c.autonomy_level ?? 1} · ${c.council_count ?? 0} sesiones celebradas`;
  }
  if (els.civActiveGoalCard) {
    const g = c.active_goal;
    if (!g) {
      els.civActiveGoalCard.innerHTML = `<div class="empty-hint">El Consejo Autónomo deliberará pronto sobre la próxima meta colectiva.</div>`;
    } else {
      const pct = Math.max(0, Math.min(100, Math.round(g.progress ?? 0)));
      els.civActiveGoalCard.innerHTML = `
        <div class="civ-item-card">
          <div class="civ-item-top">
            <span>🎯 ${escapeHtml(g.title)}</span>
            <span class="civ-status-pill ${g.completed ? "done" : "wip"}">${g.completed ? "Cumplida" : `En curso · ${pct}%`}</span>
          </div>
          <div class="civ-item-sub">Propuesta por <strong>${escapeHtml(g.proposed_by || civName)}</strong> · ${escapeHtml(g.created_at || "")}</div>
          <div style="font-size:12px;color:#e2e8f0;line-height:1.4;margin-bottom:6px">${escapeHtml(g.description || "")}</div>
          <div class="need-track">
            <div class="need-fill ${g.completed ? "high" : "mid"}" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    }
  }
  const laws = c.laws || [];
  if (els.civLawsCount) els.civLawsCount.textContent = String(laws.length);
  if (els.civLawsList) {
    if (!laws.length) {
      els.civLawsList.innerHTML = `<div class="empty-hint">Aún no se han promulgado leyes comunitarias. El Consejo las crea automáticamente.</div>`;
    } else {
      els.civLawsList.innerHTML = laws
        .map(
          (law) => `
          <div class="civ-item-card">
            <div class="civ-item-top">
              <span>⚖️ ${escapeHtml(law.title)}</span>
              <span class="relation-score">${escapeHtml(law.enacted_at || "")}</span>
            </div>
            <div class="civ-item-sub">Autor: <strong>${escapeHtml(law.author || "Consejo")}</strong></div>
            <div style="font-size:12px;color:#e2e8f0;line-height:1.4">${escapeHtml(law.description || "")}</div>
          </div>
        `
        )
        .join("");
    }
  }
  const doneGoals = c.completed_goals || [];
  if (els.civGoalsDoneCount) els.civGoalsDoneCount.textContent = String(doneGoals.length);
  if (els.civCompletedGoalsList) {
    if (!doneGoals.length) {
      els.civCompletedGoalsList.innerHTML = `<div class="empty-hint">Las metas colectivas completadas aparecerán aquí como hitos históricos.</div>`;
    } else {
      els.civCompletedGoalsList.innerHTML = doneGoals
        .map(
          (g) => `
          <div class="civ-item-card">
            <div class="civ-item-top">
              <span>🏆 ${escapeHtml(g.title)}</span>
              <span class="relation-score">${escapeHtml(g.completed_at || "")}</span>
            </div>
            <div style="font-size:12px;color:#cbd5e1;line-height:1.4">${escapeHtml(g.description || "")}</div>
          </div>
        `
        )
        .join("");
    }
  }

  els.civModalFood.textContent = String(Math.round(c.food ?? 0));
  els.civModalMaterials.textContent = String(Math.round(c.materials ?? 0));
  els.civModalScience.textContent = String(Math.round(c.science ?? 0));
  els.civModalCrops.textContent = String(Math.round(c.crops_planted ?? 0));

  // Buildings
  const buildings = c.buildings || [];
  if (!buildings.length) {
    els.civBuildingsList.innerHTML = `<div class="empty-hint">Aún no se han iniciado construcciones. Los habitantes construirán cuando reúnan materiales.</div>`;
  } else {
    els.civBuildingsList.innerHTML = buildings
      .map((b) => {
        const icon = BUILDING_ICONS[b.kind] || "🏗️";
        const pct = Math.max(0, Math.min(100, Math.round(b.progress ?? (b.completed ? 100 : 0))));
        const statusHtml = b.completed
          ? `<span class="civ-status-pill done">Completado</span>`
          : `<span class="civ-status-pill wip">En obra · ${pct}%</span>`;
        const builder = b.built_by ? `Construido por ${escapeHtml(b.built_by)}` : `Tipo: ${escapeHtml(b.kind || "edificio")}`;
        return `
          <div class="civ-item-card">
            <div class="civ-item-top">
              <span>${icon} ${escapeHtml(b.name || b.kind)}</span>
              ${statusHtml}
            </div>
            <div class="civ-item-sub">${builder}</div>
            <div class="need-track">
              <div class="need-fill ${b.completed ? "high" : "mid"}" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Discoveries
  const discoveries = c.discoveries || [];
  if (!discoveries.length) {
    els.civDiscoveriesList.innerHTML = `<div class="empty-hint">Ningún descubrimiento desbloqueado todavía. Los eruditos investigan en la Biblioteca.</div>`;
  } else {
    els.civDiscoveriesList.innerHTML = discoveries
      .map((d) => `<div class="discovery-chip">📜 ${escapeHtml(d)}</div>`)
      .join("");
  }

  // Living Library Books
  const books = c.library_books || [];
  if (els.civBooksCount) els.civBooksCount.textContent = String(books.length);
  if (els.civBooksList) {
    if (!books.length) {
      els.civBooksList.innerHTML = `<div class="empty-hint">Aún no se han escrito libros. Selecciona un habitante y pulsa «📖 Escribir Libro».</div>`;
    } else {
      els.civBooksList.innerHTML = [...books]
        .reverse()
        .map(
          (bk) => `
          <div class="civ-item-card">
            <div class="civ-item-top">
              <span>📖 ${escapeHtml(bk.title || "Crónica sin título")}</span>
              <span class="relation-score">👁️ ${Number(bk.reads ?? 0)} lecturas</span>
            </div>
            <div class="civ-item-sub">
              Por <strong>${escapeHtml(bk.author || "Autor")}</strong>${bk.author_role ? ` (${escapeHtml(bk.author_role)})` : ""}${bk.faction ? ` · ${escapeHtml(bk.faction)}` : ""} · ${escapeHtml(bk.written_at || "")}
            </div>
            <div class="book-content">«${escapeHtml(bk.content || "")}»</div>
          </div>
        `
        )
        .join("");
    }
  }

  // Factions & Votes
  const factions = c.factions || [];
  if (els.civFactionsGrid) {
    if (!factions.length) {
      els.civFactionsGrid.innerHTML = `<div class="empty-hint">Aún no se han formado facciones.</div>`;
    } else {
      els.civFactionsGrid.innerHTML = factions
        .map((f) => {
          const membersCount = Array.isArray(f.members) ? f.members.length : Number(f.members ?? 0);
          return `
            <div class="faction-card">
              <div class="faction-head">
                <span class="faction-title">
                  <span class="faction-dot" style="background:${escapeHtml(f.color || "#38bdf8")}"></span>
                  ${escapeHtml(f.name)}
                </span>
                <span class="relation-score">👥 ${membersCount}</span>
              </div>
              <div class="faction-motto">«${escapeHtml(f.motto || f.philosophy || "")}»</div>
            </div>
          `;
        })
        .join("");
    }
  }

  const votes = c.votes || [];
  if (els.civVotesCount) els.civVotesCount.textContent = String(votes.length);
  if (els.civVotesList) {
    if (!votes.length) {
      els.civVotesList.innerHTML = `<div class="empty-hint">Todavía no se ha celebrado ninguna votación popular. Pulsa «🗳️ Convocar Votación».</div>`;
    } else {
      els.civVotesList.innerHTML = [...votes]
        .reverse()
        .map((v) => {
          const badge = v.passed
            ? `<span class="civ-status-pill done">Aprobada</span>`
            : `<span class="civ-status-pill rejected">Rechazada</span>`;
          return `
            <div class="civ-item-card">
              <div class="civ-item-top">
                <span>🗳️ ${escapeHtml(v.topic || "Propuesta")}</span>
                ${badge}
              </div>
              <div class="civ-item-sub">
                Propuesto por <strong>${escapeHtml(v.proposed_by || "Ciudadano")}</strong>${v.faction ? ` (${escapeHtml(v.faction)})` : ""} · 👍 ${Number(v.votes_for ?? 0)} vs 👎 ${Number(v.votes_against ?? 0)} · ${escapeHtml(v.time || "")}
              </div>
              ${v.summary ? `<div style="font-size:12px;color:#e2e8f0;line-height:1.4">${escapeHtml(v.summary)}</div>` : ""}
            </div>
          `;
        })
        .join("");
    }
  }

  // Inventions
  const inventions = c.inventions || [];
  if (!inventions.length) {
    els.civInventionsList.innerHTML = `<div class="empty-hint">Aún no hay inventos registrados. Selecciona un habitante y pulsa «🌐 Investigar en Internet» o espera a que investiguen por sí solos.</div>`;
  } else {
    els.civInventionsList.innerHTML = [...inventions]
      .reverse()
      .map((inv) => {
        const sourceLabel = inv.source_name ? `🔗 ${escapeHtml(inv.source_name)}` : "🔗 Fuente";
        const linkHtml = inv.source_url
          ? `<a class="invention-link" href="${escapeHtml(inv.source_url)}" target="_blank" rel="noopener noreferrer">${sourceLabel}</a>`
          : (inv.source_name ? `<span class="invention-link">📚 ${escapeHtml(inv.source_name)}</span>` : "");
        return `
          <div class="civ-item-card">
            <div class="civ-item-top">
              <span>💡 ${escapeHtml(inv.name || "Invento")}</span>
              <span class="relation-score">${escapeHtml(inv.time || "")}</span>
            </div>
            <div class="civ-item-sub">Por <strong>${escapeHtml(inv.inventor || "Habitante")}</strong>${inv.research_topic ? ` · Tema: ${escapeHtml(inv.research_topic)}` : ""}</div>
            <div style="font-size:12px;color:#e2e8f0;line-height:1.4">${escapeHtml(inv.description || "")}</div>
            ${linkHtml ? `<div class="invention-meta">${linkHtml}</div>` : ""}
          </div>
        `;
      })
      .join("");
  }

  // Libro del Universo: Settings, World Rules & Code Proposals
  els.toggleWebResearch.checked = Boolean(c.web_research_enabled);
  els.toggleSelfEvolution.checked = Boolean(c.self_evolution_enabled);

  const rules = c.world_rules || {};
  const ruleItems = [
    ["🌾 Cosecha", rules.food_yield_mult],
    ["❤️ Curación", rules.heal_rate_mult],
    ["📚 Ciencia", rules.science_rate_mult],
    ["🦠 Enfermedad", rules.sickness_chance_mult],
    ["🏗️ Construcción", rules.build_speed_mult],
  ];
  els.worldRulesBar.innerHTML = ruleItems
    .map(([label, val]) => `<span class="rule-chip">${label}<strong>${Number(val ?? 1).toFixed(2)}x</strong></span>`)
    .join("");

  // Aesthetic CSS Evolution card
  if (els.civThemeName) {
    els.civThemeName.textContent = c.theme_name || "Estilo Original";
  }
  if (els.civThemeAuthor) {
    els.civThemeAuthor.textContent = c.theme_author
      ? `Diseñado por ${c.theme_author}`
      : "Diseño base del terrario";
  }
  if (els.civCustomCssPreview) {
    els.civCustomCssPreview.textContent = c.custom_css?.trim()
      ? c.custom_css
      : "/* Sin estilos personalizados activos */";
  }

  // Sandboxed AI-Authored World Plugins
  const plugins = c.plugins || [];
  els.civPluginsCount.textContent = String(plugins.length);
  const pluginsKey = plugins
    .map((pl) => `${pl.id}:${pl.status}:${pl.runs ?? 0}:${pl.last_error || ""}`)
    .join("|");
  if (pluginsKey !== state.lastPluginsKey) {
    state.lastPluginsKey = pluginsKey;
    if (!plugins.length) {
      els.civPluginsList.innerHTML = `<div class="empty-hint">Aún no hay plugins auto-escritos. Selecciona un habitante vivo y pulsa «⚡ Crear Plugin del Mundo».</div>`;
    } else {
      const PLUGIN_STATUS = {
        active: { text: "Activo", cls: "done" },
        disabled: { text: "Desactivado", cls: "disabled" },
        rolled_back: { text: "Rollback", cls: "rejected" },
        rejected: { text: "Rechazado", cls: "wip" },
      };

      els.civPluginsList.innerHTML = [...plugins]
        .reverse()
        .map((pl) => {
          const st = PLUGIN_STATUS[pl.status] || { text: pl.status || "—", cls: "disabled" };
          const rev = pl.ai_review || {};
          const canToggle = pl.status !== "rejected";
          const nextEnabled = pl.status !== "active";
          const toggleLabel = pl.status === "active" ? "Desactivar" : "Activar";

          return `
            <div class="civ-item-card">
              <div class="civ-item-top">
                <span>🔌 ${escapeHtml(pl.name || "Plugin")}</span>
                <span class="civ-status-pill ${st.cls}">${st.text}</span>
              </div>
              <div class="civ-item-sub">
                Autor: <strong>${escapeHtml(pl.author || "Erudito")}</strong> · ${escapeHtml(pl.created_at || "")}
              </div>
              <div style="font-size:12px;color:#e2e8f0;line-height:1.4">${escapeHtml(pl.description || "")}</div>
              ${pl.last_error ? `<div class="plugin-error-box">⚠️ Error (rollback): ${escapeHtml(pl.last_error)}</div>` : ""}
              ${
                pl.code
                  ? `
                <details class="plugin-code-details">
                  <summary>Ver código Python</summary>
                  <pre class="code-preview">${escapeHtml(pl.code)}</pre>
                </details>
              `
                  : ""
              }
              <div class="guardian-box">
                <div class="guardian-top">
                  <strong>🛡️ Guardián IA</strong>
                  ${rev.risk_level ? `<span class="risk-pill">Riesgo: ${escapeHtml(rev.risk_level)}</span>` : ""}
                </div>
                <div class="guardian-reason">${escapeHtml(rev.reason || "Evaluado por el Guardián IA.")}</div>
              </div>
              <div class="plugin-footer">
                <span class="plugin-runs">▶ ${Number(pl.runs ?? 0)} ejecuciones</span>
                ${
                  canToggle
                    ? `<button type="button" class="btn btn-secondary btn-xs plugin-toggle-btn" data-plugin-id="${escapeHtml(pl.id)}" data-enabled="${nextEnabled}">${toggleLabel}</button>`
                    : ""
                }
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  const proposals = c.code_proposals || [];
  const proposalsKey = proposals.map((p) => `${p.id}:${p.status}`).join("|");
  if (proposalsKey !== state.lastProposalsKey) {
    state.lastProposalsKey = proposalsKey;
    if (!proposals.length) {
      els.civProposalsList.innerHTML = `<div class="empty-hint">Ningún habitante ha inspeccionado el Libro del Universo todavía. Usa «🧬 Leer Código del Mundo» en un habitante vivo.</div>`;
    } else {
      const STATUS_LABELS = {
        approved_applied: { text: "Aprobado y Aplicado", cls: "done" },
        approved_pending: { text: "Aprobado (Pendiente)", cls: "wip" },
        rejected_by_ai: { text: "Rechazado por IA", cls: "rejected" },
        rejected_by_user: { text: "Rechazado por Usuario", cls: "rejected" },
      };

      els.civProposalsList.innerHTML = proposals
        .map((p) => {
          const st = STATUS_LABELS[p.status] || { text: p.status || "Pendiente", cls: "wip" };
          const rev = p.ai_review || {};
          const previewParts = [];
          if (p.rule_patch && Object.keys(p.rule_patch).length > 0) {
            previewParts.push(`Reglas: ${JSON.stringify(p.rule_patch, null, 2)}`);
          }
          if (p.code_snippet) {
            previewParts.push(p.code_snippet);
          }
          const previewHtml = previewParts.length
            ? `<pre class="code-preview">${escapeHtml(previewParts.join("\n\n"))}</pre>`
            : "";

          const actionsHtml =
            p.status === "approved_pending"
              ? `
                <div class="proposal-actions">
                  <button type="button" class="btn btn-ghost btn-xs proposal-decision-btn" data-proposal-id="${escapeHtml(p.id)}" data-action="reject">✕ Rechazar</button>
                  <button type="button" class="btn btn-primary btn-xs proposal-decision-btn" data-proposal-id="${escapeHtml(p.id)}" data-action="apply">✅ Aplicar</button>
                </div>
              `
              : "";

          return `
            <div class="civ-item-card">
              <div class="civ-item-top">
                <span>🧬 ${escapeHtml(p.title || "Propuesta de evolución")}</span>
                <span class="civ-status-pill ${st.cls}">${st.text}</span>
              </div>
              <div class="civ-item-sub">
                Autor: <strong>${escapeHtml(p.author || "Erudito")}</strong> · Archivo: <code>${escapeHtml(p.target_file || "—")}</code> · ${escapeHtml(p.time || "")}
              </div>
              <div style="font-size:12px;color:#e2e8f0;line-height:1.4">${escapeHtml(p.rationale || "")}</div>
              ${previewHtml}
              <div class="guardian-box">
                <div class="guardian-top">
                  <strong>🛡️ Veredicto del Guardián IA</strong>
                  ${rev.risk_level ? `<span class="risk-pill">Riesgo: ${escapeHtml(rev.risk_level)}</span>` : ""}
                </div>
                <div class="guardian-reason">${escapeHtml(rev.reason || "Evaluado por el Guardián IA.")}</div>
              </div>
              ${actionsHtml}
            </div>
          `;
        })
        .join("");
    }
  }

  // El Eco de Alba (Daily Newspapers)
  if (els.civNewspapersList) {
    const papers = c.newspapers || [];
    if (!papers.length) {
      els.civNewspapersList.innerHTML = `<div class="empty-hint">Aún no se ha publicado ninguna edición de El Eco de Alba.</div>`;
    } else {
      els.civNewspapersList.innerHTML = [...papers]
        .reverse()
        .map((p) => {
          const highlights = (p.highlights || [])
            .map((h) => `<li>${escapeHtml(h)}</li>`)
            .join("");
          return `
            <article class="newspaper-card">
              <div class="newspaper-mast">
                <span>📰 El Eco de Alba</span>
                <span>Día ${Number(p.day || 1)} · ${escapeHtml(p.season || "")}</span>
              </div>
              <div class="newspaper-headline">${escapeHtml(p.headline || "Crónica del Día")}</div>
              ${highlights ? `<ul class="newspaper-highlights">${highlights}</ul>` : ""}
              <div class="newspaper-footer">
                <span>👥 Pob: ${Number(p.population || 0)}</span>
                <span>🏛️ ${escapeHtml(p.era || "")}</span>
                ${p.top_visitor ? `<span>🏆 Viajero destacado: ${escapeHtml(p.top_visitor)}</span>` : ""}
              </div>
            </article>
          `;
        })
        .join("");
    }
  }

  // Linajes (Family Lineage & Legacy)
  if (els.civLineageList) {
    const living = (state.snapshot?.beings || []).map((b) => ({
      name: b.name,
      origin: b.origin || "",
      role: b.role || "Habitante",
      faction: b.faction || "Independiente",
      alive: b.alive !== false,
    }));
    const dead = (c.deceased || []).map((d) => ({
      name: d.name,
      origin: d.origin || "",
      role: d.role || "Ancestro",
      faction: d.faction || "Independiente",
      alive: false,
    }));
    const allCitizens = [...living, ...dead];
    const booksByAuthor = new Map();
    for (const bk of c.books || []) {
      const a = bk.author || "";
      if (!a) continue;
      if (!booksByAuthor.has(a)) booksByAuthor.set(a, []);
      booksByAuthor.get(a).push(bk.title || "Libro");
    }

    if (!allCitizens.length) {
      els.civLineageList.innerHTML = `<div class="empty-hint">No hay linajes registrados aún.</div>`;
    } else {
      // Group children with parents ("Hijo/a de X y Y") first, then founders
      const sorted = [...allCitizens].sort((a, b) => {
        const aChild = /hijo\/?a?\s+de\s+/i.test(a.origin) ? 0 : 1;
        const bChild = /hijo\/?a?\s+de\s+/i.test(b.origin) ? 0 : 1;
        return aChild - bChild;
      });
      els.civLineageList.innerHTML = sorted
        .map((cit) => {
          const match = cit.origin.match(/hij[oa](?:\/a)?\s+de\s+(.+)/i);
          const parentLine = match ? `🌱 Descendiente de ${escapeHtml(match[1])}` : "🌟 Fundador / Linaje original";
          const authored = booksByAuthor.get(cit.name) || [];
          return `
            <div class="lineage-card">
              <div class="lineage-head">
                <strong>${cit.alive ? "🧑" : "🪦"} ${escapeHtml(cit.name)}</strong>
                <span class="lineage-meta">${escapeHtml(cit.role)} · ${escapeHtml(cit.faction)}</span>
              </div>
              <div class="lineage-parents">${parentLine}</div>
              ${authored.length ? `<div class="lineage-books">📚 Obras: ${authored.map((t) => `«${escapeHtml(t)}»`).join(", ")}</div>` : ""}
            </div>
          `;
        })
        .join("");
    }
  }

  // Memorial
  const deceased = c.deceased || [];
  if (!deceased.length) {
    els.civMemorialList.innerHTML = `<div class="empty-hint">Ningún habitante ha fallecido aún.</div>`;
  } else {
    els.civMemorialList.innerHTML = [...deceased]
      .reverse()
      .map(
        (d) => `
        <div class="civ-item-card">
          <div class="civ-item-top">
            <span>🪦 ${escapeHtml(d.name)}</span>
            <span class="relation-score">${Number(d.age_days ?? 0).toFixed(1)} días · ${escapeHtml(d.time || "")}</span>
          </div>
          <div class="civ-item-sub">Causa: ${escapeHtml(d.cause_of_death || "Causas naturales")}</div>
          ${d.origin ? `<div class="relation-note">Origen: ${escapeHtml(d.origin)}</div>` : ""}
        </div>
      `
      )
      .join("");
  }
}

// --- Journal Feed ---
function renderFeed(feed) {
  els.journalCount.textContent = String(feed.length);
  const key = feed.length > 0
    ? `${feed.length}|${feed[0]?.id || feed[0]?.text}|${feed[feed.length - 1]?.id || feed[feed.length - 1]?.text}`
    : "empty";
  if (key === state.lastFeedKey) return;
  state.lastFeedKey = key;

  if (!feed.length) {
    els.journalFeed.innerHTML = `<div class="empty-hint">Aún no hay entradas en el diario.</div>`;
    return;
  }

  // Show newest items at top
  const items = [...feed].reverse().slice(0, 60);
  els.journalFeed.innerHTML = items
    .map((item) => {
      const time = escapeHtml(item.time || "");
      const text = escapeHtml(item.text || String(item));
      const kind = escapeHtml(item.kind || "info");
      const beingAttr = item.being_id ? `data-being-id="${escapeHtml(item.being_id)}" style="cursor:pointer"` : "";
      return `
        <div class="feed-item" ${beingAttr}>
          <span class="feed-time">${time}</span>
          <span class="feed-badge ${kind}">${kind}</span>
          <span class="feed-text">${text}</span>
        </div>
      `;
    })
    .join("");
}

// --- Sidebar: Beings List ---
function renderBeingsList(beings) {
  const key = beings
    .map(
      (b) =>
        `${b.id}:${b.alive}:${b.is_sick}:${b.role}:${b.zone}:${b.action_label}`
    )
    .join("|");
  if (key === state.lastListKey) return;
  state.lastListKey = key;

  if (!beings.length) {
    els.beingsList.innerHTML = `<div class="empty-hint">No hay habitantes aún. Pulsa «+ Nacer Muñequito».</div>`;
    return;
  }

  // Living beings first, deceased at bottom
  const sorted = [...beings].sort((a, b) => Number(b.alive !== false) - Number(a.alive !== false));

  els.beingsList.innerHTML = sorted
    .map((b) => {
      const isDead = b.alive === false;
      const zoneName = escapeHtml(getZoneName(b.zone));
      const action = isDead
        ? `🪦 Falleció (${escapeHtml(b.cause_of_death || "causas naturales")})`
        : escapeHtml(b.action_label || b.current_action || "Paseando");
      const role = escapeHtml(b.role || "Habitante");
      const age = Number(b.age_days ?? 1).toFixed(1);
      const health = Math.round(b.needs?.health ?? 100);
      const mood = Math.round(b.needs?.mood ?? 70);
      const sickTag = !isDead && b.is_sick ? `<span class="being-sick-tag">🤒 ${escapeHtml(b.illness || "Enfermo")}</span>` : "";

      return `
        <button type="button" class="being-row ${isDead ? "deceased" : ""}" data-being-id="${escapeHtml(b.id)}">
          ${renderAvatarHtml(b, "being-avatar-sm")}
          <div class="being-row-info">
            <div class="being-row-top">
              <span class="being-row-name">${escapeHtml(b.name)}${sickTag}</span>
              <span class="being-row-stage">${role} · ${age}d</span>
            </div>
            <div class="being-row-action">${action}</div>
            <div class="being-row-meta">${isDead ? "Memorial" : `📍 ${zoneName} · ❤️ ${health}% · 💛 ${mood}%`}</div>
          </div>
        </button>
      `;
    })
    .join("");
}

// --- Sidebar: Inspector ---
function selectBeing(id) {
  state.selectedId = id;
  renderer.setSelected(id);
  state.lastChatKey = "";
  state.lastMemoriesKey = "";
  state.lastRelationsKey = "";
  state.lastListKey = "";

  if (!id) {
    els.sidebarInspectorView.classList.add("hidden");
    els.sidebarListView.classList.remove("hidden");
    renderBeingsList(state.snapshot?.beings || []);
    return;
  }

  els.sidebarListView.classList.add("hidden");
  els.sidebarInspectorView.classList.remove("hidden");

  const being = (state.snapshot?.beings || []).find((b) => b.id === id);
  if (being) {
    if (typeof being.x === "number" && typeof being.y === "number") {
      renderer.focusOn(being.x, being.y, 1.2);
    }
    renderInspector(being);
  }
}

function renderInspector(being) {
  els.inspectorAvatar.style.background = being.color || "#38bdf8";
  els.inspectorAvatar.innerHTML = `
    <div class="avatar-hair" style="background:${escapeHtml(being.hair_color || "#2c221e")}"></div>
    <div class="avatar-eyes"><span></span><span></span></div>
  `;

  els.inspectorName.textContent = being.name || "Habitante";
  els.inspectorStage.textContent = being.life_stage || "Joven";
  els.inspectorRole.textContent = being.role || "Habitante";
  if (els.inspectorFaction) {
    els.inspectorFaction.textContent = being.faction || "Independiente";
  }
  els.inspectorAge.textContent = `${Number(being.age_days ?? 1).toFixed(1)} días`;
  els.inspectorZone.textContent = getZoneName(being.zone);

  const isDead = being.alive === false;
  const isSick = !isDead && Boolean(being.is_sick);

  els.inspectorSickBanner.classList.toggle("hidden", !isSick);
  if (isSick) {
    els.inspectorIllness.textContent = being.illness || "Malestar";
  }

  els.inspectorDeadBanner.classList.toggle("hidden", !isDead);
  if (isDead) {
    els.inspectorDeathCause.textContent = being.cause_of_death || "Causas naturales";
  }

  // Show special actions only for living beings
  els.inspectorSpecialActions.classList.toggle("hidden", isDead);

  // Disable chat when deceased
  if (state.talkingToId !== being.id) {
    els.chatInput.disabled = isDead;
    els.chatSendBtn.disabled = isDead;
    els.chatInput.placeholder = isDead
      ? `${being.name} ha fallecido (${being.cause_of_death || "causas naturales"})`
      : "Háblale como observador...";
  }

  const isLlm = being.ai_source && being.ai_source !== "fallback";
  els.inspectorAiBadge.textContent = isDead ? "Fallecido" : isLlm ? `LLM · ${being.ai_source}` : "Autónomo";
  els.inspectorAiBadge.className = `mini-badge ${!isDead && isLlm ? "llm" : ""}`;

  els.inspectorAction.textContent = isDead
    ? "Descansa en paz"
    : being.action_label || being.current_action || "Observando";
  els.inspectorThinking.classList.toggle("hidden", isDead || !being.ai_thinking);
  els.inspectorThought.textContent = being.thought ? `«${being.thought}»` : "«En silencio, observando el día...»";
  if (els.inspectorGoal) {
    const hasGoal = !isDead && Boolean(being.personal_goal);
    els.inspectorGoal.classList.toggle("hidden", !hasGoal);
    if (hasGoal) {
      els.inspectorGoal.textContent = `🎯 Meta actual: ${being.personal_goal}`;
    }
  }

  // Birth Circumstances
  const c = being.circumstances || {};
  els.circOrigin.textContent = c.origin || "Origen desconocido";
  els.circBirthplace.textContent = c.birthplace || "La aldea";
  els.circAmbition.textContent = c.ambition || "Vivir en paz";
  els.circStory.textContent = c.starting_story || "";

  const traits = Array.isArray(c.personality)
    ? c.personality
    : String(c.personality || "")
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  els.circPersonality.innerHTML = traits
    .map((t) => `<span class="trait-tag">${escapeHtml(t)}</span>`)
    .join("");

  // 7 Needs
  const needs = being.needs || {};
  for (const key of ["health", "hunger", "energy", "mood", "social", "wealth", "knowledge"]) {
    const val = Math.max(0, Math.min(100, Math.round(needs[key] ?? 0)));
    const valEl = $(`need-val-${key}`);
    const barEl = $(`need-bar-${key}`);
    if (valEl) valEl.textContent = `${val}%`;
    if (barEl) {
      barEl.style.width = `${val}%`;
      barEl.className = `need-fill ${val >= 60 ? "high" : val >= 30 ? "mid" : "low"}`;
    }
  }

  // Compact Inventory Chips
  if (els.inspectorInventory) {
    const inv = being.inventory || {};
    const invItems = [
      ["🌾 Trigo", inv.trigo],
      ["🍞 Pan", inv.pan],
      ["🪵 Madera", inv.madera],
      ["🌿 Hierbas", inv.hierbas],
      ["⚒️ Herramientas", inv.herramientas],
    ];
    els.inspectorInventory.innerHTML = invItems
      .map(([label, qty]) => `<span class="inventory-chip">${label} <strong>${Math.round(qty ?? 0)}</strong></span>`)
      .join("");
  }

  // Tabs content
  renderChatHistory(being);
  renderMemories(being);
  renderRelationships(being);
}

function renderChatHistory(being) {
  const history = being.chat_history || [];
  const key = `${being.id}|${history.length}|${history[history.length - 1]?.text || ""}`;
  if (key === state.lastChatKey) return;
  state.lastChatKey = key;

  if (!history.length) {
    els.chatMessages.innerHTML = `<div class="empty-hint">Saluda a ${escapeHtml(being.name)} para iniciar una conversación directa.</div>`;
    return;
  }

  els.chatMessages.innerHTML = history
    .map((msg) => {
      const isUser = msg.role === "user" || msg.role === "observer";
      return `
        <div class="chat-bubble ${isUser ? "user" : "being"}">
          <div>${escapeHtml(msg.text)}</div>
          ${msg.time ? `<span class="chat-time">${escapeHtml(msg.time)}</span>` : ""}
        </div>
      `;
    })
    .join("");

  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function renderMemories(being) {
  const memories = being.memories || [];
  const key = `${being.id}|${memories.length}|${memories[memories.length - 1]?.text || ""}`;
  if (key === state.lastMemoriesKey) return;
  state.lastMemoriesKey = key;

  if (!memories.length) {
    els.memoriesList.innerHTML = `<div class="empty-hint">Todavía no ha formado recuerdos recientes.</div>`;
    return;
  }

  els.memoriesList.innerHTML = [...memories]
    .reverse()
    .map(
      (m) => `
      <div class="memory-item">
        <div class="memory-meta">
          <span class="memory-kind">${escapeHtml(m.kind || "vida")}</span>
          <span>${escapeHtml(m.time || "")}</span>
        </div>
        <div>${escapeHtml(m.text)}</div>
      </div>
    `
    )
    .join("");
}

function renderRelationships(being) {
  const rels = Object.entries(being.relationships || {});
  const key = `${being.id}|${rels.map(([id, r]) => `${id}:${r.affinity}:${r.note}`).join(",")}`;
  if (key === state.lastRelationsKey) return;
  state.lastRelationsKey = key;

  if (!rels.length) {
    els.relationsList.innerHTML = `<div class="empty-hint">Aún no ha estrechado lazos con otros habitantes.</div>`;
    return;
  }

  rels.sort((a, b) => (b[1].affinity ?? 0) - (a[1].affinity ?? 0));

  els.relationsList.innerHTML = rels
    .map(([otherId, r]) => {
      const aff = Number(r.affinity ?? 0);
      // Map -100..100 into 0..100% bar width
      const pct = Math.max(0, Math.min(100, Math.round((aff + 100) / 2)));
      const levelClass = aff >= 20 ? "high" : aff >= -20 ? "mid" : "low";
      const sign = aff > 0 ? `+${aff}` : String(aff);
      return `
        <div class="relation-item" data-being-id="${escapeHtml(otherId)}">
          <div class="relation-top">
            <span>${escapeHtml(r.name || otherId)}</span>
            <span class="relation-score">Afinidad ${sign}</span>
          </div>
          <div class="need-track">
            <div class="need-fill ${levelClass}" style="width:${pct}%"></div>
          </div>
          ${r.note ? `<div class="relation-note">${escapeHtml(r.note)}</div>` : ""}
        </div>
      `;
    })
    .join("");
}

// --- Canvas Interactions (Pan, Zoom & Click-to-Select) ---
const camDrag = {
  active: false,
  moved: false,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
};

els.canvas.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  camDrag.active = true;
  camDrag.moved = false;
  camDrag.startX = e.clientX;
  camDrag.startY = e.clientY;
  camDrag.lastX = e.clientX;
  camDrag.lastY = e.clientY;
});

window.addEventListener("mouseup", () => {
  if (camDrag.active) {
    camDrag.active = false;
    els.canvas.classList.remove("dragging");
  }
});

els.canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const rect = els.canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    renderer.zoomAt(factor, cx, cy);
  },
  { passive: false }
);

els.btnZoomIn.addEventListener("click", () => renderer.zoomIn());
els.btnZoomOut.addEventListener("click", () => renderer.zoomOut());
els.btnZoomReset.addEventListener("click", () => renderer.resetView());
$("btn-map-fullscreen")?.addEventListener("click", () => {
  document.body.classList.toggle("map-expanded");
  setTimeout(() => renderer.resize(), 60);
});

// --- Mobile Touch Gestures (1-finger Pan / Tap & 2-finger Pinch-to-Zoom) ---
const touchState = {
  mode: "none",
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  moved: false,
  lastPinchDist: 0,
};

els.canvas.addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length === 1) {
      const t = e.touches[0];
      touchState.mode = "pan";
      touchState.moved = false;
      touchState.startX = t.clientX;
      touchState.startY = t.clientY;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
    } else if (e.touches.length === 2) {
      e.preventDefault();
      touchState.mode = "pinch";
      touchState.moved = true;
      const [t1, t2] = e.touches;
      touchState.lastPinchDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    }
  },
  { passive: false }
);

els.canvas.addEventListener(
  "touchmove",
  (e) => {
    if (touchState.mode === "pan" && e.touches.length === 1) {
      e.preventDefault();
      const t = e.touches[0];
      const dx = t.clientX - touchState.lastX;
      const dy = t.clientY - touchState.lastY;
      touchState.lastX = t.clientX;
      touchState.lastY = t.clientY;
      if (!touchState.moved && Math.hypot(t.clientX - touchState.startX, t.clientY - touchState.startY) > 6) {
        touchState.moved = true;
      }
      if (touchState.moved) {
        renderer.panBy(dx, dy);
      }
    } else if (touchState.mode === "pinch" && e.touches.length === 2) {
      e.preventDefault();
      const [t1, t2] = e.touches;
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (touchState.lastPinchDist > 0 && dist > 0) {
        const rect = els.canvas.getBoundingClientRect();
        const midX = (t1.clientX + t2.clientX) / 2 - rect.left;
        const midY = (t1.clientY + t2.clientY) / 2 - rect.top;
        renderer.zoomAt(dist / touchState.lastPinchDist, midX, midY);
      }
      touchState.lastPinchDist = dist;
    }
  },
  { passive: false }
);

els.canvas.addEventListener("touchend", (e) => {
  if (touchState.mode === "pan" && !touchState.moved && e.changedTouches.length === 1) {
    const t = e.changedTouches[0];
    const rect = els.canvas.getBoundingClientRect();
    const cx = t.clientX - rect.left;
    const cy = t.clientY - rect.top;
    const being = renderer.getBeingAt(cx, cy);
    if (being) {
      selectBeing(being.id);
      renderer.focusOn(being.x, being.y, 1.15);
    } else {
      const struct = renderer.getStructureAt(cx, cy);
      if (struct) openStructurePopup(struct);
    }
  }
  if (e.touches.length === 0) {
    touchState.mode = "none";
    touchState.lastPinchDist = 0;
  }
});

els.canvas.addEventListener("mousemove", (e) => {
  if (camDrag.active) {
    const dx = e.clientX - camDrag.lastX;
    const dy = e.clientY - camDrag.lastY;
    camDrag.lastX = e.clientX;
    camDrag.lastY = e.clientY;

    if (!camDrag.moved && Math.hypot(e.clientX - camDrag.startX, e.clientY - camDrag.startY) > 5) {
      camDrag.moved = true;
      els.canvas.classList.add("dragging");
      els.tooltip.classList.add("hidden");
    }
    if (camDrag.moved) {
      renderer.panBy(dx, dy);
      return;
    }
  }

  const rect = els.canvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;
  const being = renderer.getBeingAt(cx, cy);

  renderer.setHovered(being ? being.id : null);
  els.canvas.classList.toggle("pointer", Boolean(being));

  if (being) {
    els.tooltip.classList.remove("hidden");
    els.tooltip.style.left = `${Math.min(cx + 14, rect.width - 230)}px`;
    els.tooltip.style.top = `${Math.max(44, Math.min(cy, rect.height - 44))}px`;
    const statusLine = being.alive === false
      ? `🪦 Falleció: ${escapeHtml(being.cause_of_death || "causas naturales")}`
      : being.is_sick
        ? `🤒 Enfermo: ${escapeHtml(being.illness || "Malestar")} · ${escapeHtml(being.action_label || "")}`
        : escapeHtml(being.action_label || being.current_action || "");
    els.tooltip.innerHTML = `
      <div class="tooltip-name">${escapeHtml(being.name)} <span style="opacity:.65;font-weight:400">(${escapeHtml(being.role || being.life_stage || "")})</span></div>
      <div class="tooltip-action">${statusLine}</div>
      ${being.alive !== false && being.thought ? `<div class="tooltip-thought">«${escapeHtml(being.thought)}»</div>` : ""}
    `;
  } else {
    els.tooltip.classList.add("hidden");
  }
});

els.canvas.addEventListener("mouseleave", () => {
  renderer.setHovered(null);
  els.canvas.classList.remove("pointer");
  els.tooltip.classList.add("hidden");
});

els.canvas.addEventListener("click", (e) => {
  if (camDrag.moved) {
    camDrag.moved = false;
    return;
  }
  const rect = els.canvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;
  const being = renderer.getBeingAt(cx, cy);
  if (being) {
    selectBeing(being.id);
    return;
  }
  const struct = renderer.getStructureAt(cx, cy);
  if (struct) {
    openStructurePopup(struct);
  }
});

// --- Structure / Building Info Popup with Custom 2D SVG Artwork ---
const STRUCTURE_INFO = {
  houses: {
    icon: "🏠",
    benefit: "Abrigo contra el frío, recuperación de energía y crecimiento familiar.",
    desc: "Viviendas cálidas construidas por los habitantes para descansar, protegerse de tormentas e inviernos y formar nuevas familias.",
  },
  rest: {
    icon: "🏡",
    benefit: "Recupera energía y salud rápidamente; refugio en noches e inviernos.",
    desc: "Zona residencial donde los muñequitos duermen, reponen fuerzas y comparten la vida hogareña.",
  },
  granary: {
    icon: "🌾",
    benefit: "+35% de rendimiento agrícola y reservas de alimento para el invierno.",
    desc: "Almacén comunitario de granos y cosechas que protege a la civilización contra hambrunas.",
  },
  infirmary: {
    icon: "🏥",
    benefit: "Acelera la curación de enfermedades y reduce la mortalidad.",
    desc: "Centro de cuidados y medicina herbal donde los habitantes enfermos recuperan su salud.",
  },
  school: {
    icon: "🏫",
    benefit: "+35% velocidad de investigación científica y formación de jóvenes.",
    desc: "Casa de estudios donde se transmiten conocimientos y se impulsan nuevos descubrimientos.",
  },
  knowledge: {
    icon: "📚",
    benefit: "Aumenta conocimiento, ciencia, lectura de libros ancestrales e investigación web.",
    desc: "Templo del saber donde los eruditos leen los testamentos de sus ancestros, investigan en internet y estudian el código del universo.",
  },
  monument: {
    icon: "🗿",
    benefit: "Eleva el ánimo colectivo y simboliza la evolución cultural de la era.",
    desc: "Obra monumental levantada en honor a la historia, los descubrimientos y los fundadores de la civilización.",
  },
  farm: {
    icon: "🌱",
    benefit: "Produce trigo y comida comunitaria (se detiene en invierno duro).",
    desc: "Tierras fértiles labradas por agricultores para sostener a toda la población.",
  },
  farm_plot: {
    icon: "🚜",
    benefit: "Expande la producción agrícola y el suministro de trigo.",
    desc: "Parcela de cultivo adicional construida para multiplicar las cosechas del pueblo.",
  },
  work: {
    icon: "⚒️",
    benefit: "Genera materiales de construcción, madera, herramientas y riqueza.",
    desc: "Centro productivo y comercial donde se reúnen materiales, se forjan herramientas y se intercambian bienes.",
  },
  food: {
    icon: "🍲",
    benefit: "Calma el hambre, hornea pan con trigo y eleva el ánimo social.",
    desc: "Punto de encuentro gastronómico donde se comparte comida caliente y buenas charlas.",
  },
  nature: {
    icon: "🌲",
    benefit: "Provee madera, leña, hierbas medicinales y alberga fauna silvestre.",
    desc: "Entorno natural de árboles, lago, ciervos, aves y peces que sostiene el ecosistema del mundo.",
  },
  social: {
    icon: "⛲",
    benefit: "Fomenta amistades, celebraciones, consejos y votaciones.",
    desc: "Corazón social de la civilización donde se reúnen los habitantes a debatir, votar y celebrar.",
  },
};

function buildStructureSvg(kind, accent = "#38bdf8", completed = true) {
  const k = (kind || "houses").toLowerCase();
  const sky = `<defs><linearGradient id="stSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e3a5f"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs><rect width="420" height="156" fill="url(#stSky)"/><circle cx="365" cy="34" r="16" fill="#fde68a" opacity="0.85"/><rect x="0" y="112" width="420" height="44" fill="#2d4f38"/>`;
  let art = "";
  if (!completed) {
    art = `<rect x="135" y="64" width="150" height="58" fill="#475569" stroke="#cbd5e1" stroke-dasharray="6 4" stroke-width="2" rx="4"/>
      <line x1="150" y1="50" x2="150" y2="122" stroke="#d97706" stroke-width="4"/>
      <line x1="270" y1="50" x2="270" y2="122" stroke="#d97706" stroke-width="4"/>
      <line x1="142" y1="74" x2="278" y2="74" stroke="#f59e0b" stroke-width="3"/>
      <line x1="142" y1="98" x2="278" y2="98" stroke="#f59e0b" stroke-width="3"/>
      <text x="210" y="92" fill="#fde68a" font-size="13" font-weight="700" text-anchor="middle">🏗️ EN CONSTRUCCIÓN</text>`;
  } else if (k === "houses" || k === "rest") {
    art = `<rect x="145" y="66" width="130" height="56" rx="4" fill="#e2d5c3" stroke="#78350f" stroke-width="2"/>
      <polygon points="132,68 210,24 288,68" fill="#b45309" stroke="#78350f" stroke-width="2"/>
      <rect x="242" y="32" width="16" height="26" fill="#7c2d12"/>
      <circle cx="252" cy="22" r="6" fill="#cbd5e1" opacity="0.65"/><circle cx="260" cy="13" r="8" fill="#cbd5e1" opacity="0.45"/>
      <rect x="196" y="88" width="28" height="34" rx="3" fill="#78350f"/>
      <rect x="160" y="80" width="22" height="20" rx="2" fill="#fde047" stroke="#78350f" stroke-width="1.5"/>
      <rect x="238" y="80" width="22" height="20" rx="2" fill="#fde047" stroke="#78350f" stroke-width="1.5"/>`;
  } else if (k === "infirmary") {
    art = `<rect x="140" y="58" width="140" height="64" rx="6" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>
      <polygon points="130,60 210,26 290,60" fill="#0ea5e9"/>
      <rect x="202" y="68" width="16" height="34" rx="2" fill="#ef4444"/>
      <rect x="193" y="77" width="34" height="16" rx="2" fill="#ef4444"/>`;
  } else if (k === "granary" || k === "farm" || k === "farm_plot") {
    art = `<rect x="148" y="64" width="124" height="58" rx="4" fill="#d97706" stroke="#78350f" stroke-width="2"/>
      <path d="M140 66 Q210 18 280 66 Z" fill="#92400e"/>
      <rect x="192" y="84" width="36" height="38" fill="#451a03"/>
      <line x1="60" y1="126" x2="360" y2="126" stroke="#facc15" stroke-width="4" stroke-dasharray="10 8"/>
      <line x1="75" y1="138" x2="345" y2="138" stroke="#eab308" stroke-width="4" stroke-dasharray="10 8"/>`;
  } else if (k === "school" || k === "knowledge") {
    art = `<rect x="132" y="62" width="156" height="60" fill="#cbd5e1" stroke="#475569" stroke-width="2"/>
      <polygon points="122,64 210,24 298,64" fill="#3b82f6"/>
      <rect x="148" y="68" width="12" height="52" fill="#f8fafc"/><rect x="180" y="68" width="12" height="52" fill="#f8fafc"/>
      <rect x="228" y="68" width="12" height="52" fill="#f8fafc"/><rect x="260" y="68" width="12" height="52" fill="#f8fafc"/>
      <rect x="198" y="86" width="24" height="36" fill="#1e293b"/>`;
  } else if (k === "nature") {
    art = `<ellipse cx="265" cy="128" rx="85" ry="18" fill="#38bdf8" opacity="0.8"/>
      <rect x="118" y="84" width="12" height="34" fill="#78350f"/><circle cx="124" cy="68" r="24" fill="#22c55e"/>
      <rect x="166" y="76" width="14" height="40" fill="#78350f"/><circle cx="173" cy="56" r="28" fill="#16a34a"/>
      <rect x="322" y="82" width="12" height="34" fill="#78350f"/><circle cx="328" cy="64" r="24" fill="#15803d"/>`;
  } else if (k === "social") {
    art = `<ellipse cx="210" cy="112" rx="76" ry="20" fill="#cbd5e1" stroke="#64748b" stroke-width="2"/>
      <ellipse cx="210" cy="110" rx="58" ry="13" fill="#38bdf8"/>
      <rect x="204" y="76" width="12" height="34" fill="#94a3b8"/>
      <path d="M210 76 Q192 54 182 88 M210 76 Q228 54 238 88" stroke="#bae6fd" stroke-width="3" fill="none"/>`;
  } else {
    art = `<rect x="145" y="64" width="130" height="58" rx="6" fill="${accent}" opacity="0.9" stroke="#f8fafc" stroke-width="2"/>
      <polygon points="134,66 210,28 286,66" fill="#334155" stroke="#94a3b8" stroke-width="2"/>
      <rect x="195" y="86" width="30" height="36" rx="3" fill="#0f172a"/>`;
  }
  return `<svg viewBox="0 0 420 156" xmlns="http://www.w3.org/2000/svg">${sky}${art}</svg>`;
}

function openStructurePopup(hit) {
  const modal = $("modal-structure");
  if (!modal || !hit?.data) return;
  const isBld = hit.category === "building";
  const d = hit.data;
  const kind = isBld ? d.kind : d.type;
  const info = STRUCTURE_INFO[kind] || STRUCTURE_INFO.houses;

  $("structure-title").textContent = `${info.icon} ${d.name || "Construcción"}`;
  $("structure-subtitle").textContent = isBld
    ? d.completed
      ? "Construcción completada por la civilización"
      : `Obra en progreso (${Math.round(d.progress || 0)}%)`
    : d.is_custom
      ? `Zona fronteriza fundada por ${d.founded_by || "los exploradores"}`
      : "Zona principal del mundo";

  $("structure-art").innerHTML = buildStructureSvg(kind, d.color || "#38bdf8", isBld ? Boolean(d.completed) : true);

  const badges = [];
  if (isBld) {
    badges.push(`<span class="stage-pill">${d.completed ? "✅ Completada" : "🏗️ En construcción"}</span>`);
    if (d.built_by) badges.push(`<span class="role-pill">👷 Constructor: ${escapeHtml(d.built_by)}</span>`);
  } else {
    badges.push(`<span class="stage-pill">🗺️ Tipo: ${escapeHtml(kind || "zona")}</span>`);
    if (d.founded_by) badges.push(`<span class="role-pill">🧭 Fundada por ${escapeHtml(d.founded_by)}</span>`);
  }
  $("structure-badges").innerHTML = badges.join("");
  $("structure-desc").textContent = (!isBld && d.description) ? d.description : info.desc;

  const progWrap = $("structure-progress-wrap");
  if (isBld && !d.completed) {
    const pct = Math.max(0, Math.min(100, Math.round(d.progress || 0)));
    progWrap.classList.remove("hidden");
    $("structure-progress-val").textContent = `${pct}%`;
    $("structure-progress-bar").style.width = `${pct}%`;
  } else {
    progWrap.classList.add("hidden");
  }

  $("structure-meta").innerHTML = `
    <div class="structure-meta-box"><span>✨ Beneficio</span><strong>${escapeHtml(info.benefit)}</strong></div>
    <div class="structure-meta-box"><span>📍 Coordenadas</span><strong>(${Math.round(d.x)}, ${Math.round(d.y)})</strong></div>
  `;

  // Habitantes actualmente en esta zona / cerca de esta construcción
  const beings = (state.snapshot?.beings || []).filter((b) => {
    if (b.alive === false) return false;
    if (!isBld && b.zone === d.id) return true;
    return Math.hypot((b.x || 0) - d.x, (b.y || 0) - d.y) <= (isBld ? 120 : Math.max(d.w, d.h) * 0.6);
  });

  const occEl = $("structure-occupants");
  if (!beings.length) {
    occEl.innerHTML = `<span class="empty-hint" style="padding:4px 0;">No hay habitantes aquí en este momento.</span>`;
  } else {
    occEl.innerHTML = beings
      .map(
        (b) =>
          `<button type="button" class="occupant-chip" data-occ-id="${escapeHtml(b.id)}">
            <span>${b.is_sick ? "🤒" : "🙂"}</span>
            <span>${escapeHtml(b.name)}</span>
          </button>`
      )
      .join("");
  }

  openModal(modal);
}

$("structure-occupants")?.addEventListener("click", (e) => {
  const chip = e.target.closest("[data-occ-id]");
  if (!chip) return;
  closeModal($("modal-structure"));
  selectBeing(chip.dataset.occId);
});

// --- UI Event Listeners ---
els.btnBackToList.addEventListener("click", () => selectBeing(null));

els.beingsList.addEventListener("click", (e) => {
  const row = e.target.closest("[data-being-id]");
  if (row) selectBeing(row.dataset.beingId);
});

els.relationsList.addEventListener("click", (e) => {
  const item = e.target.closest("[data-being-id]");
  if (item) selectBeing(item.dataset.beingId);
});

els.journalFeed.addEventListener("click", (e) => {
  const item = e.target.closest("[data-being-id]");
  if (item && item.dataset.beingId) selectBeing(item.dataset.beingId);
});

els.journalToggle.addEventListener("click", () => {
  els.journalPanel.classList.toggle("collapsed");
  setTimeout(() => renderer.resize(), 220);
});

// Tabs
els.tabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    state.activeTab = tab;
    els.tabBtns.forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    els.tabChat.classList.toggle("active", tab === "chat");
    els.tabMemories.classList.toggle("active", tab === "memories");
    els.tabRelations.classList.toggle("active", tab === "relations");
  });
});

// Play / Pause & Speed
els.btnPlayPause.addEventListener("click", async () => {
  const nextPaused = !Boolean(state.snapshot?.paused);
  try {
    await apiJson("/api/sim/control", {
      method: "POST",
      body: JSON.stringify({ paused: nextPaused }),
    });
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.speedBtns.forEach((btn) => {
  btn.addEventListener("click", async () => {
    const speed = Number(btn.dataset.speed);
    try {
      await apiJson("/api/sim/control", {
        method: "POST",
        body: JSON.stringify({ speed }),
      });
    } catch (err) {
      showToast(err.message, "error");
    }
  });
});

// Events Popover
els.btnEventsMenu.addEventListener("click", (e) => {
  e.stopPropagation();
  const isHidden = els.eventsPopover.classList.toggle("hidden");
  els.btnEventsMenu.setAttribute("aria-expanded", String(!isHidden));
});

document.addEventListener("click", (e) => {
  if (!els.eventsPopover.contains(e.target) && e.target !== els.btnEventsMenu) {
    els.eventsPopover.classList.add("hidden");
    els.btnEventsMenu.setAttribute("aria-expanded", "false");
  }
});

els.eventsPopover.addEventListener("click", async (e) => {
  const btn = e.target.closest(".event-btn");
  if (!btn) return;
  const eventType = btn.dataset.event;
  els.eventsPopover.classList.add("hidden");
  try {
    await apiJson("/api/world/event", {
      method: "POST",
      body: JSON.stringify({ event_type: eventType }),
    });
    showToast(`Evento activado: ${btn.textContent.trim()}`, "success");
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.customEventForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const desc = els.customEventInput.value.trim();
  if (!desc) return;
  els.eventsPopover.classList.add("hidden");
  try {
    await apiJson("/api/world/event", {
      method: "POST",
      body: JSON.stringify({ event_type: "custom", description: desc }),
    });
    els.customEventInput.value = "";
    showToast("Evento personalizado lanzado al mundo", "success");
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Save & Reset
els.btnSave.addEventListener("click", async () => {
  try {
    await apiJson("/api/world/save", { method: "POST" });
    showToast("Estado del mundo guardado", "success");
  } catch (err) {
    showToast(`No se pudo guardar: ${err.message}`, "error");
  }
});

els.btnReset.addEventListener("click", async () => {
  if (!confirm("¿Reiniciar el mundo con nuevos habitantes? Se perderá el progreso no guardado.")) return;
  try {
    await apiJson("/api/world/reset", { method: "POST" });
    selectBeing(null);
    showToast("El terrario ha renacido con nuevos habitantes", "success");
  } catch (err) {
    showToast(`No se pudo reiniciar: ${err.message}`, "error");
  }
});

// Direct Observer Chat
els.chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const beingId = state.selectedId;
  const text = els.chatInput.value.trim();
  if (!beingId || !text || state.talkingToId) return;

  const being = (state.snapshot?.beings || []).find((b) => b.id === beingId);
  state.talkingToId = beingId;
  els.chatInput.value = "";
  els.chatInput.disabled = true;
  els.chatSendBtn.disabled = true;
  els.chatTypingName.textContent = `${being?.name || "El muñequito"} está pensando...`;
  els.chatTyping.classList.remove("hidden");

  // Optimistically show user message
  const tempBubble = document.createElement("div");
  tempBubble.className = "chat-bubble user";
  tempBubble.textContent = text;
  els.chatMessages.appendChild(tempBubble);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;

  try {
    const res = await apiJson(`/api/beings/${encodeURIComponent(beingId)}/talk`, {
      method: "POST",
      body: JSON.stringify({ message: text }),
    });
    if (res?.being && state.selectedId === beingId) {
      state.lastChatKey = "";
      renderInspector(res.being);
    }
    if (res?.ai_source === "fallback") {
      showToast("⚠️ Respondió el motor automático (la IA no respondió; revisá 🪲 Errores o Configurar IA).", "info");
    }
    if (res?.reply) {
      speakBeingReply(res.reply, res.being || being);
    }
  } catch (err) {
    showToast(`Error al hablar: ${err.message}`, "error");
    tempBubble.remove();
  } finally {
    state.talkingToId = null;
    els.chatInput.disabled = false;
    els.chatSendBtn.disabled = false;
    els.chatTyping.classList.add("hidden");
    els.chatInput.focus();
  }
});

// --- Modals Helper ---
function openModal(modalEl) {
  modalEl.classList.remove("hidden");
}

function closeModal(modalEl) {
  modalEl.classList.add("hidden");
}

document.querySelectorAll(".modal-close").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = $(btn.dataset.close);
    if (target) closeModal(target);
  });
});

[els.modalSpawn, els.modalAi, els.modalCiv].forEach((backdrop) => {
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal(backdrop);
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeModal(els.modalSpawn);
    closeModal(els.modalAi);
    closeModal(els.modalCiv);
    els.eventsPopover.classList.add("hidden");
  }
});

// --- Expand Map & Civilization Modal ---
els.btnExpandMap.addEventListener("click", async () => {
  els.btnExpandMap.disabled = true;
  const prevText = els.btnExpandMap.textContent;
  els.btnExpandMap.textContent = "⏳ Explorando...";
  try {
    const selected = (state.snapshot?.beings || []).find(
      (b) => b.id === state.selectedId && b.alive !== false
    );
    const payload = selected ? { being_id: selected.id } : {};
    const res = await apiJson("/api/world/expand", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res && res.ok === false) {
      showToast(res.message || "El mapa ya alcanzó su límite de expansión.", "info");
    } else {
      const zoneName = res?.zone?.name || "Nueva zona fronteriza";
      const dims = res?.world_width && res?.world_height ? ` (${res.world_width}×${res.world_height})` : "";
      showToast(`🧭 ¡Mapa expandido! Nueva zona: ${zoneName}${dims}`, "success");
      renderer.resetView();
    }
  } catch (err) {
    showToast(`No se pudo expandir el mapa: ${err.message}`, "error");
  } finally {
    els.btnExpandMap.disabled = false;
    els.btnExpandMap.textContent = prevText;
  }
});

els.btnOpenCiv.addEventListener("click", () => {
  state.lastProposalsKey = "";
  state.lastPluginsKey = "";
  renderCivilizationModal(state.snapshot?.civilization);
  openModal(els.modalCiv);
});

function setCivTab(tab) {
  els.civTabBtns.forEach((b) => b.classList.toggle("active", b.dataset.civTab === tab));
  els.civPanelBuildings.classList.toggle("active", tab === "buildings");
  if (els.civPanelCouncil) els.civPanelCouncil.classList.toggle("active", tab === "council");
  if (els.civPanelFactions) els.civPanelFactions.classList.toggle("active", tab === "factions");
  if (els.civPanelLibrary) els.civPanelLibrary.classList.toggle("active", tab === "library");
  els.civPanelDiscoveries.classList.toggle("active", tab === "discoveries");
  els.civPanelInventions.classList.toggle("active", tab === "inventions");
  els.civPanelUniverse.classList.toggle("active", tab === "universe");
  if (els.civPanelNewspaper) els.civPanelNewspaper.classList.toggle("active", tab === "newspaper");
  if (els.civPanelLineage) els.civPanelLineage.classList.toggle("active", tab === "lineage");
  els.civPanelMemorial.classList.toggle("active", tab === "memorial");
}

els.civTabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    setCivTab(btn.dataset.civTab);
  });
});

if (els.civGoalPill) {
  els.civGoalPill.addEventListener("click", () => {
    renderCivilizationModal(state.snapshot?.civilization);
    setCivTab("council");
    openModal(els.modalCiv);
  });
}

if (els.btnConveneCouncil) {
  els.btnConveneCouncil.addEventListener("click", async () => {
    els.btnConveneCouncil.disabled = true;
    const prev = els.btnConveneCouncil.textContent;
    els.btnConveneCouncil.textContent = "⏳ Deliberando...";
    try {
      const res = await apiJson("/api/civilization/council", { method: "POST" });
      if (res?.goal?.title) {
        showToast(`🏛️ Nueva meta del Consejo: ${res.goal.title}`, "success");
      } else {
        showToast(res?.message || "Consejo celebrado", "info");
      }
    } catch (err) {
      showToast(`Error en el consejo: ${err.message}`, "error");
    } finally {
      els.btnConveneCouncil.disabled = false;
      els.btnConveneCouncil.textContent = prev;
    }
  });
}

// Civilization Settings Toggles
async function updateCivSettings(patch) {
  try {
    await apiJson("/api/civilization/settings", {
      method: "POST",
      body: JSON.stringify(patch),
    });
    showToast("Ajustes de civilización actualizados", "success");
  } catch (err) {
    showToast(`Error al actualizar ajustes: ${err.message}`, "error");
  }
}

els.toggleWebResearch.addEventListener("change", () => {
  updateCivSettings({ web_research_enabled: els.toggleWebResearch.checked });
});

els.toggleSelfEvolution.addEventListener("change", () => {
  updateCivSettings({ self_evolution_enabled: els.toggleSelfEvolution.checked });
});

// Live Aesthetic CSS Evolution Buttons
if (els.btnEvolveStyle) {
  els.btnEvolveStyle.addEventListener("click", async () => {
    els.btnEvolveStyle.disabled = true;
    const prev = els.btnEvolveStyle.textContent;
    els.btnEvolveStyle.textContent = "⏳ Diseñando...";
    try {
      const selected = (state.snapshot?.beings || []).find(
        (b) => b.id === state.selectedId && b.alive !== false
      );
      const payload = selected ? { being_id: selected.id } : {};
      const res = await apiJson("/api/world/evolve-style", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (typeof res?.custom_css === "string" && els.livingWorldTheme) {
        state.lastCustomCss = res.custom_css;
        els.livingWorldTheme.textContent = res.custom_css;
      }
      showToast(
        `🎨 Nueva estética «${res?.theme_name || "Evolución"}» por ${res?.theme_author || "un habitante"}`,
        "success"
      );
    } catch (err) {
      showToast(`Error al rediseñar estética: ${err.message}`, "error");
    } finally {
      els.btnEvolveStyle.disabled = false;
      els.btnEvolveStyle.textContent = prev;
    }
  });
}

if (els.btnResetStyle) {
  els.btnResetStyle.addEventListener("click", async () => {
    els.btnResetStyle.disabled = true;
    try {
      await apiJson("/api/world/reset-style", {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.lastCustomCss = "";
      if (els.livingWorldTheme) els.livingWorldTheme.textContent = "";
      showToast("↩ Estilo original restaurado", "info");
    } catch (err) {
      showToast(`Error al restaurar estilo: ${err.message}`, "error");
    } finally {
      els.btnResetStyle.disabled = false;
    }
  });
}

// Plugin Enable / Disable Toggle
els.civPluginsList.addEventListener("click", async (e) => {
  const btn = e.target.closest(".plugin-toggle-btn");
  if (!btn) return;
  const pluginId = btn.dataset.pluginId;
  const enabled = btn.dataset.enabled === "true";
  btn.disabled = true;
  try {
    await apiJson(`/api/plugins/${encodeURIComponent(pluginId)}/toggle`, {
      method: "POST",
      body: JSON.stringify({ enabled }),
    });
    state.lastPluginsKey = "";
    showToast(enabled ? "🔌 Plugin activado" : "Plugin desactivado", enabled ? "success" : "info");
  } catch (err) {
    showToast(`Error al cambiar plugin: ${err.message}`, "error");
    btn.disabled = false;
  }
});

// Proposal Apply / Reject Buttons
els.civProposalsList.addEventListener("click", async (e) => {
  const btn = e.target.closest(".proposal-decision-btn");
  if (!btn) return;
  const proposalId = btn.dataset.proposalId;
  const action = btn.dataset.action;
  btn.disabled = true;
  try {
    const res = await apiJson(`/api/proposals/${encodeURIComponent(proposalId)}/decision`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
    if (res && res.ok === false) {
      showToast(res.message || "No se pudo procesar la propuesta", "error");
      btn.disabled = false;
      return;
    }
    state.lastProposalsKey = "";
    showToast(
      action === "apply" ? "✅ Propuesta aplicada al mundo" : "Propuesta rechazada",
      action === "apply" ? "success" : "info"
    );
  } catch (err) {
    showToast(`Error: ${err.message}`, "error");
    btn.disabled = false;
  }
});

// Being Special Actions: Internet Research & Inspect World Code
els.btnBeingResearch.addEventListener("click", async () => {
  const beingId = state.selectedId;
  if (!beingId) return;
  els.btnBeingResearch.disabled = true;
  const prevText = els.btnBeingResearch.textContent;
  els.btnBeingResearch.textContent = "⏳ Investigando...";
  try {
    const res = await apiJson(`/api/beings/${encodeURIComponent(beingId)}/research`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const invName = res?.invention?.name ? ` · Invento: ${res.invention.name}` : "";
    showToast(`${res.message || "Investigación completada"}${invName}`, res.ok ? "success" : "info");
  } catch (err) {
    showToast(`Error al investigar: ${err.message}`, "error");
  } finally {
    els.btnBeingResearch.disabled = false;
    els.btnBeingResearch.textContent = prevText;
  }
});

els.btnBeingInspectCode.addEventListener("click", async () => {
  const beingId = state.selectedId;
  if (!beingId) return;
  els.btnBeingInspectCode.disabled = true;
  const prevText = els.btnBeingInspectCode.textContent;
  els.btnBeingInspectCode.textContent = "⏳ Leyendo código...";
  try {
    const res = await apiJson(`/api/beings/${encodeURIComponent(beingId)}/inspect-code`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const prop = res?.proposal;
    if (prop) {
      const verdict = prop.status === "approved_applied"
        ? "Aprobado y aplicado"
        : prop.status === "approved_pending"
          ? "Aprobado (pendiente en Civilización)"
          : "Rechazado por Guardián IA";
      showToast(`🧬 ${prop.title} — ${verdict}`, prop.status?.startsWith("approved") ? "success" : "info");
    } else {
      showToast(res.message || "Inspección del código completada", "info");
    }
  } catch (err) {
    showToast(`Error al leer código: ${err.message}`, "error");
  } finally {
    els.btnBeingInspectCode.disabled = false;
    els.btnBeingInspectCode.textContent = prevText;
  }
});

els.btnBeingCreatePlugin.addEventListener("click", async () => {
  const beingId = state.selectedId;
  if (!beingId) return;
  els.btnBeingCreatePlugin.disabled = true;
  const prevText = els.btnBeingCreatePlugin.textContent;
  els.btnBeingCreatePlugin.textContent = "⏳ Escribiendo plugin...";
  try {
    const res = await apiJson(`/api/beings/${encodeURIComponent(beingId)}/create-plugin`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const pl = res?.plugin;
    if (pl) {
      const verdict = pl.status === "active"
        ? "Aprobado y activo"
        : pl.status === "rejected"
          ? "Rechazado por Guardián IA"
          : pl.status;
      showToast(`⚡ Plugin «${pl.name}» — ${verdict}`, pl.status === "active" ? "success" : "info");
    } else {
      showToast(res.message || "Plugin procesado", "info");
    }
  } catch (err) {
    showToast(`Error al crear plugin: ${err.message}`, "error");
  } finally {
    els.btnBeingCreatePlugin.disabled = false;
    els.btnBeingCreatePlugin.textContent = prevText;
  }
});

// Write Book to Living Library
if (els.btnBeingWriteBook) {
  els.btnBeingWriteBook.addEventListener("click", async () => {
    const beingId = state.selectedId;
    if (!beingId) return;
    els.btnBeingWriteBook.disabled = true;
    const prevText = els.btnBeingWriteBook.textContent;
    els.btnBeingWriteBook.textContent = "⏳ Escribiendo...";
    try {
      const res = await apiJson(`/api/beings/${encodeURIComponent(beingId)}/write-book`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const bk = res?.book;
      if (bk?.title) {
        showToast(`📖 Nuevo libro en la Biblioteca Viva: «${bk.title}»`, "success");
      } else {
        showToast(res?.message || "Libro añadido a la Biblioteca Viva", "info");
      }
    } catch (err) {
      showToast(`Error al escribir libro: ${err.message}`, "error");
    } finally {
      els.btnBeingWriteBook.disabled = false;
      els.btnBeingWriteBook.textContent = prevText;
    }
  });
}

// Popular Vote
if (els.btnTriggerVote) {
  els.btnTriggerVote.addEventListener("click", async () => {
    els.btnTriggerVote.disabled = true;
    const prev = els.btnTriggerVote.textContent;
    els.btnTriggerVote.textContent = "⏳ Votando...";
    try {
      const res = await apiJson("/api/civilization/vote", {
        method: "POST",
        body: JSON.stringify({}),
      });
      const v = res?.vote;
      if (v) {
        showToast(
          `🗳️ ${v.topic}: ${v.passed ? "Aprobada" : "Rechazada"} (👍 ${v.votes_for} vs 👎 ${v.votes_against})`,
          v.passed ? "success" : "info"
        );
      } else {
        showToast(res?.message || "Votación celebrada", "info");
      }
    } catch (err) {
      showToast(`Error al convocar votación: ${err.message}`, "error");
    } finally {
      els.btnTriggerVote.disabled = false;
      els.btnTriggerVote.textContent = prev;
    }
  });
}

// --- Voice Chat (Web Speech API: SpeechRecognition + speechSynthesis) ---
let voiceTtsEnabled = false;
let speechRecognition = null;
let isListeningMic = false;

function speakBeingReply(text, being) {
  if (!voiceTtsEnabled || !("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const esVoice =
      voices.find((v) => v.lang?.toLowerCase().startsWith("es-ar")) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith("es-es")) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith("es"));
    if (esVoice) utter.voice = esVoice;
    utter.lang = esVoice?.lang || "es-ES";
    utter.rate = 1.03;

    // Slight deterministic pitch variation per character
    const seedStr = String(being?.name || being?.id || "ser");
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) {
      hash = (hash * 31 + seedStr.charCodeAt(i)) % 1000;
    }
    utter.pitch = 0.85 + (hash % 41) / 100; // 0.85 .. 1.25
    window.speechSynthesis.speak(utter);
  } catch (err) {
    console.warn("speechSynthesis error:", err);
  }
}

if (els.btnVoiceTts) {
  if (!("speechSynthesis" in window)) {
    els.btnVoiceTts.disabled = true;
    els.btnVoiceTts.title = "Tu navegador no soporta síntesis de voz";
  } else {
    els.btnVoiceTts.addEventListener("click", () => {
      voiceTtsEnabled = !voiceTtsEnabled;
      els.btnVoiceTts.textContent = voiceTtsEnabled ? "🔊" : "🔇";
      els.btnVoiceTts.classList.toggle("active", voiceTtsEnabled);
      els.btnVoiceTts.setAttribute("aria-pressed", String(voiceTtsEnabled));
      if (!voiceTtsEnabled) {
        window.speechSynthesis.cancel();
      }
      showToast(voiceTtsEnabled ? "🔊 Voz del muñequito activada" : "🔇 Voz silenciada", "info");
    });
  }
}

if (els.btnVoiceMic) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    els.btnVoiceMic.disabled = true;
    els.btnVoiceMic.title = "Tu navegador no soporta reconocimiento de voz (usa Chrome/Edge)";
  } else {
    els.btnVoiceMic.addEventListener("click", () => {
      if (!state.selectedId) return;
      const selected = (state.snapshot?.beings || []).find((b) => b.id === state.selectedId);
      if (selected?.alive === false) {
        showToast("No se puede hablar por voz con un habitante fallecido.", "info");
        return;
      }

      if (isListeningMic && speechRecognition) {
        speechRecognition.stop();
        return;
      }

      try {
        const rec = new SpeechRec();
        speechRecognition = rec;
        rec.lang = "es-AR";
        rec.interimResults = false;
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          isListeningMic = true;
          els.btnVoiceMic.classList.add("listening");
          els.chatInput.placeholder = "🎤 Escuchando... habla ahora";
        };

        rec.onresult = (ev) => {
          const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
          if (transcript) {
            els.chatInput.value = transcript;
            els.chatForm.requestSubmit();
          }
        };

        rec.onerror = (ev) => {
          const msg = ev.error === "not-allowed"
            ? "Permiso de micrófono denegado."
            : `No se pudo reconocer voz (${ev.error}).`;
          showToast(msg, "error");
        };

        rec.onend = () => {
          isListeningMic = false;
          els.btnVoiceMic.classList.remove("listening");
          els.chatInput.placeholder = "Háblale como observador...";
        };

        rec.start();
      } catch (err) {
        showToast(`Error de micrófono: ${err.message}`, "error");
      }
    });
  }
}

// --- Spawn Being Modal ---
els.btnOpenSpawn.addEventListener("click", () => openModal(els.modalSpawn));

els.btnSpawnRandom.addEventListener("click", async () => {
  els.btnSpawnRandom.disabled = true;
  try {
    const created = await apiJson("/api/beings", {
      method: "POST",
      body: JSON.stringify({}),
    });
    closeModal(els.modalSpawn);
    els.spawnForm.reset();
    const being = created.being || created;
    if (being?.id) {
      showToast(`✨ Ha nacido ${being.name}`, "success");
      setTimeout(() => selectBeing(being.id), 150);
    }
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    els.btnSpawnRandom.disabled = false;
  }
});

els.spawnForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {};
  const fields = {
    name: els.spawnName.value.trim(),
    birthplace: els.spawnBirthplace.value.trim(),
    origin: els.spawnOrigin.value.trim(),
    personality: els.spawnPersonality.value.trim(),
    ambition: els.spawnAmbition.value.trim(),
    starting_story: els.spawnStory.value.trim(),
  };
  for (const [k, v] of Object.entries(fields)) {
    if (v) payload[k] = v;
  }

  try {
    const created = await apiJson("/api/beings", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    closeModal(els.modalSpawn);
    els.spawnForm.reset();
    const being = created.being || created;
    if (being?.id) {
      showToast(`✨ Ha nacido ${being.name}`, "success");
      setTimeout(() => selectBeing(being.id), 150);
    }
  } catch (err) {
    showToast(err.message, "error");
  }
});

// --- AI Config Modal ---
function selectAiPreset(presetKey, overwriteUrl = true) {
  const preset = AI_PRESETS[presetKey] || AI_PRESETS.lm_studio;
  els.aiProvider.value = preset.provider;
  if (overwriteUrl) {
    els.aiBaseUrl.value = preset.base_url;
  }
  els.aiModel.placeholder = preset.modelPlaceholder;

  const isFallback = preset.provider === "fallback";
  els.aiBaseUrl.disabled = isFallback;
  els.aiApiKey.disabled = isFallback;
  els.aiModel.disabled = isFallback;
  els.btnAiTest.disabled = isFallback;

  els.presetBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === preset.provider);
  });
}

els.presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    selectAiPreset(btn.dataset.preset, true);
    els.aiTestResult.classList.add("hidden");
  });
});

els.btnToggleKey.addEventListener("click", () => {
  els.aiApiKey.type = els.aiApiKey.type === "password" ? "text" : "password";
});

els.aiModelSelect.addEventListener("change", () => {
  if (els.aiModelSelect.value) {
    els.aiModel.value = els.aiModelSelect.value;
  }
});

els.btnOpenAi.addEventListener("click", async () => {
  els.aiTestResult.classList.add("hidden");
  els.aiDetectedWrap.classList.add("hidden");
  els.aiApiKey.value = "";
  const backupKeyEl = $("ai-backup-key");
  if (backupKeyEl) backupKeyEl.value = "";
  openModal(els.modalAi);

  try {
    const cfg = await apiJson("/api/ai/config");
    const providerKey = AI_PRESETS[cfg.provider] ? cfg.provider : "lm_studio";
    selectAiPreset(providerKey, false);
    els.aiBaseUrl.value = cfg.base_url ?? "";
    els.aiModel.value = cfg.model ?? "";
    if (cfg.has_api_key) {
      els.aiApiKey.placeholder = "•••••••• (API key guardada — deja vacío para mantenerla)";
    } else {
      els.aiApiKey.placeholder = "sk-... (opcional para modelos locales)";
    }
    const backupUrlEl = $("ai-backup-url");
    const backupModelEl = $("ai-backup-model");
    if (backupUrlEl) backupUrlEl.value = cfg.backup_base_url ?? "";
    if (backupModelEl) backupModelEl.value = cfg.backup_model ?? "";
    if (backupKeyEl) {
      backupKeyEl.placeholder = cfg.has_backup_api_key
        ? "•••••••• (API key respaldo guardada)"
        : "AIza... (clave de Gemini / OpenRouter)";
    }
  } catch (err) {
    console.warn("Could not load /api/ai/config:", err);
  }
});

document.querySelectorAll(".backup-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const backupUrlEl = $("ai-backup-url");
    const backupModelEl = $("ai-backup-model");
    if (backupUrlEl) backupUrlEl.value = btn.dataset.burl || "";
    if (backupModelEl) backupModelEl.value = btn.dataset.bmodel || "";
  });
});

els.btnAiTest.addEventListener("click", async () => {
  els.btnAiTest.disabled = true;
  els.btnAiTest.textContent = "⏳ Probando conexión...";
  els.aiTestResult.classList.add("hidden");

  try {
    const payload = {
      base_url: els.aiBaseUrl.value.trim(),
      model: els.aiModel.value.trim() || undefined,
    };
    const keyVal = els.aiApiKey.value.trim();
    if (keyVal) payload.api_key = keyVal;

    const res = await apiJson("/api/ai/test", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    els.aiTestResult.className = `test-result ${res.ok ? "ok" : "error"}`;
    els.aiTestResult.textContent = res.message || (res.ok ? "Conexión exitosa" : "No se pudo conectar");
    els.aiTestResult.classList.remove("hidden");

    const models = res.models || [];
    if (models.length > 0) {
      els.aiModelsDatalist.innerHTML = models
        .map((m) => `<option value="${escapeHtml(m)}"></option>`)
        .join("");

      els.aiModelSelect.innerHTML = models
        .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
        .join("");
      els.aiDetectedWrap.classList.remove("hidden");

      if (!els.aiModel.value.trim()) {
        els.aiModel.value = models[0];
        els.aiModelSelect.value = models[0];
      } else if (models.includes(els.aiModel.value.trim())) {
        els.aiModelSelect.value = els.aiModel.value.trim();
      }
    }
  } catch (err) {
    els.aiTestResult.className = "test-result error";
    els.aiTestResult.textContent = `Error al probar: ${err.message}`;
    els.aiTestResult.classList.remove("hidden");
  } finally {
    els.btnAiTest.disabled = els.aiProvider.value === "fallback";
    els.btnAiTest.textContent = "🔍 Detectar Modelos / Probar Conexión";
  }
});

els.aiConfigForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.btnAiSave.disabled = true;

  const provider = els.aiProvider.value || "lm_studio";
  const payload = {
    provider,
    base_url: provider === "fallback" ? "" : els.aiBaseUrl.value.trim(),
    model: provider === "fallback" ? "" : els.aiModel.value.trim(),
    backup_base_url: $("ai-backup-url")?.value.trim() || "",
    backup_model: $("ai-backup-model")?.value.trim() || "",
  };
  const keyVal = els.aiApiKey.value.trim();
  if (keyVal) payload.api_key = keyVal;
  const backupKeyVal = $("ai-backup-key")?.value.trim() || "";
  if (backupKeyVal) payload.backup_api_key = backupKeyVal;

  try {
    let updated = await apiJson("/api/ai/config", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (provider !== "fallback" && payload.base_url) {
      try {
        const testRes = await apiJson("/api/ai/test", {
          method: "POST",
          body: JSON.stringify({
            base_url: payload.base_url,
            api_key: payload.api_key,
            model: payload.model || undefined,
          }),
        });
        updated = await apiJson("/api/ai/config");
        if (!testRes.ok) {
          showToast(`Guardado, pero sin conexión aún: ${testRes.message || "verifica el servidor"}`, "info");
        } else {
          showToast(`IA conectada: ${updated.model || updated.provider}`, "success");
        }
      } catch {
        showToast("Configuración guardada (modo fallback hasta conectar)", "info");
      }
    } else {
      showToast("Modo simulado (sin LLM) activado", "success");
    }

    updateAiStatusIndicator(updated);
    closeModal(els.modalAi);
  } catch (err) {
    showToast(`Error al guardar configuración IA: ${err.message}`, "error");
  } finally {
    els.btnAiSave.disabled = false;
  }
});

// --- Admin / Guest Authentication ---
const authState = { auth_enabled: false, is_admin: true };

function applyAuthUi() {
  const isGuest = authState.auth_enabled && !authState.is_admin;
  document.body.classList.toggle("guest-mode", isGuest);
  const btn = $("btn-auth-toggle");
  const lbl = $("auth-btn-label");
  if (btn) {
    btn.classList.toggle("hidden", !authState.auth_enabled);
    if (lbl) lbl.textContent = authState.is_admin ? "Admin (Salir)" : "Entrar Admin";
    btn.title = authState.is_admin
      ? "Sesión de Administrador activa (clic para cerrar sesión)"
      : "Modo Invitado (solo lectura) — clic para iniciar sesión como Administrador";
  }
}

async function refreshAuthStatus() {
  try {
    const st = await apiJson("/api/auth/status");
    authState.auth_enabled = Boolean(st.auth_enabled);
    authState.is_admin = Boolean(st.is_admin);
    applyAuthUi();
  } catch (_) {
    // mantener estado por defecto
  }
}

$("btn-auth-toggle")?.addEventListener("click", async () => {
  await refreshAuthStatus();
  if (!authState.auth_enabled) {
    showToast("ℹ️ Sin contraseña activa: agregá el secret ADMIN_PASSWORD en GitHub → Environments → .env para activar modo Admin/Invitado.", "info");
    return;
  }
  if (authState.is_admin) {
    try {
      await apiJson("/api/auth/logout", { method: "POST", body: "{}" });
      authState.is_admin = false;
      applyAuthUi();
      showToast("🔒 Sesión cerrada: ahora estás en modo Invitado.", "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  } else {
    const errEl = $("auth-error-msg");
    if (errEl) errEl.classList.add("hidden");
    const inp = $("auth-password-input");
    if (inp) inp.value = "";
    openModal($("modal-auth"));
    setTimeout(() => inp?.focus(), 60);
  }
});

$("auth-login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const inp = $("auth-password-input");
  const errEl = $("auth-error-msg");
  const btn = $("btn-auth-submit");
  if (!inp?.value.trim()) return;
  if (btn) btn.disabled = true;
  if (errEl) errEl.classList.add("hidden");
  try {
    const res = await apiJson("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password: inp.value.trim() }),
    });
    authState.is_admin = Boolean(res.is_admin);
    authState.auth_enabled = Boolean(res.auth_enabled);
    applyAuthUi();
    closeModal($("modal-auth"));
    inp.value = "";
    showToast("🔓 Bienvenido Administrador: control completo activado.", "success");
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || "Contraseña incorrecta";
      errEl.classList.remove("hidden");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
});

// --- Modo 3D Primera Persona (Three.js) + Karma / Guardias + Multi-Visitante ---
let world3dInstance = null;
let fpChatTarget = null;
const myVisitorId =
  sessionStorage.getItem("vida_visitor_id") ||
  (() => {
    const id = "v_" + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem("vida_visitor_id", id);
    return id;
  })();
let myVisitorName = localStorage.getItem("vidaia_visitor_name") || "";

function sendVisitorPresence(active, x = null, y = null, yaw = null) {
  const payload = { visitor_id: myVisitorId, active };
  if (myVisitorName) payload.name = myVisitorName;
  if (x !== null) payload.x = x;
  if (y !== null) payload.y = y;
  if (yaw !== null) payload.yaw = yaw;
  fetch("/api/visitor/presence", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function update3DHudFromVisitor(v) {
  if (!v) return;
  const karmaEl = $("fp-karma");
  const wantedEl = $("fp-wanted");
  const alertEl = $("fp-alert-banner");
  if (karmaEl) {
    const k = Number(v.karma || 0);
    karmaEl.textContent = k > 0 ? `+${k}` : String(k);
    karmaEl.style.color = k >= 10 ? "#4ade80" : k <= -10 ? "#f87171" : "#f8fafc";
  }
  if (wantedEl) {
    const wl = Number(v.wanted_level || 0);
    wantedEl.textContent = wl > 0 ? `Búsqueda ${"⭐".repeat(wl)}` : "Pacífico";
  }
  if (alertEl) {
    if (v.status === "arrestado") {
      alertEl.textContent = `⛓️ ARRESTADO EN EL AYUNTAMIENTO — Liberación en ${Math.ceil(v.jailed_seconds || 0)}s`;
      alertEl.classList.remove("hidden");
    } else if (v.status === "perseguido" && (v.wanted_level || 0) > 0) {
      alertEl.textContent = `🚔 ¡ALERTA! LA GUARDIA DEL AYUNTAMIENTO TE ESTÁ PERSIGUIENDO (${"⭐".repeat(v.wanted_level)})`;
      alertEl.classList.remove("hidden");
    } else {
      alertEl.classList.add("hidden");
    }
  }
}

async function handle3DInteract(action, being) {
  if (!being) return;
  if (action === "talk") {
    fpChatTarget = being;
    $("fp-chat-title").textContent = `💬 Hablando con ${being.name} (${being.role || "Habitante"})`;
    $("fp-chat-reply").textContent = being.speech || being.thought || "Te mira con curiosidad...";
    $("fp-chat-box").classList.remove("hidden");
    setTimeout(() => $("fp-chat-input")?.focus(), 40);
    return;
  }
  try {
    const res = await apiJson("/api/visitor/interact", {
      method: "POST",
      body: JSON.stringify({ target_id: being.id, action }),
    });
    if (res?.visitor) update3DHudFromVisitor(res.visitor);
    showToast(res?.message || "Acción realizada", action === "harm" ? "error" : "success");
  } catch (err) {
    showToast(err.message, "error");
  }
}

let lastSeenNewspaperDay = null;
function checkNewNewspaperEdition(snap) {
  const papers = snap?.civilization?.newspapers;
  if (!Array.isArray(papers) || !papers.length) return;
  let maxDay = 0;
  for (let i = 0; i < papers.length; i++) {
    const d = Number(papers[i]?.day || 0);
    if (d > maxDay) maxDay = d;
  }
  if (maxDay <= 0) return;
  if (lastSeenNewspaperDay !== null && maxDay > lastSeenNewspaperDay) {
    showToast(`📰 ¡Nueva edición de El Eco de Alba — Día ${maxDay}!`, "info");
  }
  lastSeenNewspaperDay = maxDay;
}

function getSelfVisitor(snap = state.snapshot) {
  const list = snap?.visitors || [];
  return list.find((v) => v?.id === myVisitorId) || snap?.visitor || null;
}

let lastGoalCompletedCount = null;
function triggerCommunityCelebration() {
  world3dInstance?.triggerFireworks?.();
  ambientAudio.playChime("fireworks");
  showToast("🎆 ¡META COMUNITARIA COMPLETADA! ¡Fuegos artificiales sobre Alba!", "success");
}

function update3DGameplayHud(snap = state.snapshot, selfOverride = null) {
  // Update live 3D explorers pill in main 2D topbar
  const liveCountEl = $("live-3d-count");
  if (liveCountEl) {
    const activeCount = Array.isArray(snap?.visitors) ? snap.visitors.length : 0;
    liveCountEl.textContent = `👥 ${activeCount} en 3D`;
  }

  // Community Goal HUD Pill & Fireworks trigger on completion
  const cg = snap?.community_goal;
  if (cg) {
    const prog = Number(cg.progress || 0);
    const target = Math.max(1, Number(cg.target || 6));
    const pct = Math.min(100, Math.round((prog / target) * 100));
    const pill = $("hud-3d-goal");
    const txt = $("hud-3d-goal-text");
    const fill = $("hud-3d-goal-fill");
    if (pill) pill.classList.remove("hidden");
    if (txt) txt.textContent = `${cg.title || "🔥 Meta Comunitaria"} · ${prog}/${target}`;
    if (fill) fill.style.width = `${pct}%`;

    const dTxt = $("fp-drawer-goal-text");
    const dCnt = $("fp-drawer-goal-count");
    if (dTxt) dTxt.textContent = cg.title || "🔥 Meta Comunitaria";
    if (dCnt) dCnt.textContent = `${prog}/${target}`;

    const doneCount = Number(cg.completed_count || 0);
    if (lastGoalCompletedCount !== null && doneCount > lastGoalCompletedCount && world3dInstance) {
      triggerCommunityCelebration();
    }
    lastGoalCompletedCount = doneCount;
  }

  // Highlight lantern button gently at night if off
  const lanternBtn = $("btn-3d-lantern");
  if (lanternBtn && world3dInstance) {
    const hr = Number(snap?.hour ?? 12);
    const isNight = hr >= 19 || hr < 6;
    lanternBtn.classList.toggle("night-suggest", isNight && !world3dInstance.isLanternOn());
  }

  const me = selfOverride || getSelfVisitor(snap);
  if (me) {
    const rankEl = $("fp-rank");
    const ptsEl = $("fp-points");
    const bpEl = $("fp-backpack");
    if (rankEl) rankEl.textContent = me.rank || "Viajero";
    if (ptsEl) ptsEl.textContent = String(Number(me.points || 0));
    if (bpEl) {
      const inv = me.inventory || {};
      bpEl.textContent = `🐟 ${inv.fish || 0} · 🌿 ${inv.herbs || 0} · 🪵 ${inv.wood || 0} · 💎 ${inv.treasures || 0}`;
    }
    const activeCos = me.cosmetic || "none";
    document.querySelectorAll(".fp-cosmetic-btn[data-cosmetic]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.cosmetic === activeCos);
    });
    world3dInstance?.setLocalCosmetic?.(activeCos);
    const activePet = me.pet || "none";
    document.querySelectorAll(".fp-pet-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.pet === activePet);
    });
    world3dInstance?.setPlayerPet?.(activePet);
    if (me.mount) {
      syncMountUiState(me.mount);
    }

    // Daily Bonus Streak Card
    const streakDays = Number(me.streak_days || 0);
    const streakEl = $("fp-streak-badge");
    if (streakEl) streakEl.textContent = `🔥 Racha: ${streakDays} ${streakDays === 1 ? "día" : "días"}`;
    const bonusBtn = $("btn-3d-daily-bonus");
    if (bonusBtn) {
      const lastTs = Number(me.last_daily_bonus_ts || 0);
      const claimed = lastTs > 0 && Date.now() / 1000 - lastTs < 20 * 3600;
      bonusBtn.disabled = claimed;
      bonusBtn.textContent = claimed ? "✅ Bonus reclamado hoy" : "🎁 Reclamar Bonus Diario";
    }
  }
  updateRelicRadarPill(snap);

  const drawer = $("fp-missions-drawer");
  if (!drawer || drawer.classList.contains("hidden")) return;

  const mList = $("fp-missions-list");
  if (mList) {
    const missions = snap?.missions || [];
    if (!missions.length) {
      mList.innerHTML = `<div class="fp-empty">No hay misiones activas</div>`;
    } else {
      mList.innerHTML = missions
        .map(
          (m) =>
            `<div class="fp-mission-item"><span>${escapeHtml(m.title || m.kind)}</span><span class="fp-mission-reward">+${Number(m.reward_points || 0)} pts</span></div>`
        )
        .join("");
    }
  }

  const lbList = $("fp-leaderboard-list");
  if (lbList) {
    const lb = snap?.leaderboard || [];
    if (!lb.length) {
      lbList.innerHTML = `<div class="fp-empty">Sin viajeros en el ranking aún</div>`;
    } else {
      lbList.innerHTML = lb
        .slice(0, 6)
        .map((row, idx) => {
          const st = Number(row.streak_days || 0);
          const streakTag = st >= 2 ? ` <span style="color:#fb923c;font-weight:700">🔥x${st}</span>` : "";
          return `<div class="fp-leader-item"><span>#${idx + 1} ${escapeHtml(row.name || "Viajero")}${streakTag} <small style="opacity:.7">(${escapeHtml(row.rank || "")})</small></span><span class="fp-mission-reward">${Number(row.points || 0)} pts</span></div>`;
        })
        .join("");
    }
  }

  // Carrera de Alba Top 5 Best Times
  const raceBestEl = $("fp-race-best-list");
  if (raceBestEl) {
    const bestTimes = snap?.race?.best_times || [];
    if (!bestTimes.length) {
      raceBestEl.innerHTML = `<div class="fp-empty">Sin tiempos registrados aún</div>`;
    } else {
      raceBestEl.innerHTML = bestTimes
        .slice(0, 5)
        .map(
          (r, idx) =>
            `<div class="fp-leader-item"><span>#${idx + 1} ${escapeHtml(r.name || "Viajero")}</span><span class="fp-mission-reward">${Number(r.seconds || 0).toFixed(1)}s</span></div>`
        )
        .join("");
    }
  }

  // Muro de la Plaza Notes (newest first)
  const notesEl = $("fp-plaza-notes-list");
  if (notesEl) {
    const notes = snap?.plaza_notes || [];
    if (!notes.length) {
      notesEl.innerHTML = `<div class="fp-empty">Sin notas en el muro aún</div>`;
    } else {
      notesEl.innerHTML = [...notes]
        .reverse()
        .slice(0, 8)
        .map(
          (n) =>
            `<div class="fp-note-item"><div class="fp-note-author">${escapeHtml(n.author || "Viajero")} · Día ${Number(n.day || 1)}</div><div>${escapeHtml(n.text || "")}</div></div>`
        )
        .join("");
    }
  }

  // Medal Showcase (4x2 grid)
  const medalsGrid = $("fp-medals-grid");
  const medalsCount = $("fp-medals-count");
  if (medalsGrid) {
    const unlockedSet = new Set(me?.achievements || []);
    if (medalsCount) medalsCount.textContent = `${unlockedSet.size}/${ALL_MEDALS.length}`;
    medalsGrid.innerHTML = ALL_MEDALS.map((m) => {
      const has = unlockedSet.has(m.id);
      return `<div class="fp-medal-slot${has ? " unlocked" : ""}" title="${escapeHtml(m.title)}${has ? " (Desbloqueada)" : " (Bloqueada)"}">${m.icon}</div>`;
    }).join("");
  }
}

// --- Phase 5: Achievements, Fishing Minigame & Fast Travel ---
const ALL_MEDALS = [
  { id: "explorer", icon: "🧭", title: "Explorador de Alba" },
  { id: "gatherer", icon: "🌿", title: "Recolector Experto" },
  { id: "angler", icon: "🐟", title: "Pescador Legendario" },
  { id: "rider", icon: "🐎", title: "Jinete de Alba" },
  { id: "architect", icon: "🏗️", title: "Arquitecto Viajero" },
  { id: "racer", icon: "🏁", title: "Corredor de Alba" },
  { id: "generous", icon: "🤝", title: "Corazón Generoso" },
  { id: "chronicler", icon: "📸", title: "Cronista Visual" },
];

let achievementToastTimer = null;
function showAchievementToasts(newAchievements) {
  if (!Array.isArray(newAchievements) || !newAchievements.length) return;
  const el = $("fp-achievement-toast");
  const summary = newAchievements.map((a) => `${a.icon || "🏆"} ${a.title || a.id}`).join(" · ");
  ambientAudio.playChime("mission");
  if (el) {
    el.textContent = `🏆 ¡Medalla desbloqueada! ${summary}`;
    el.classList.remove("hidden");
    if (achievementToastTimer) clearTimeout(achievementToastTimer);
    achievementToastTimer = setTimeout(() => el.classList.add("hidden"), 3800);
  } else {
    showToast(`🏆 ¡Medalla desbloqueada! ${summary}`, "success");
  }
}

const fishingState = {
  active: false,
  collectible: null,
  cursor: 0.5,
  dir: 1,
  rafId: null,
  lastTs: 0,
};

function stopFishingMinigame() {
  fishingState.active = false;
  fishingState.collectible = null;
  if (fishingState.rafId) {
    cancelAnimationFrame(fishingState.rafId);
    fishingState.rafId = null;
  }
  $("fp-fishing-bar")?.classList.add("hidden");
}

function startFishingMinigame(col) {
  if (fishingState.active) return;
  fishingState.active = true;
  fishingState.collectible = col;
  fishingState.cursor = 0.08;
  fishingState.dir = 1;
  fishingState.lastTs = performance.now();
  $("fp-fishing-bar")?.classList.remove("hidden");

  const tick = (now) => {
    if (!fishingState.active) return;
    const dt = Math.min(0.05, (now - fishingState.lastTs) / 1000);
    fishingState.lastTs = now;
    fishingState.cursor += fishingState.dir * dt * 1.35;
    if (fishingState.cursor >= 1.0) {
      fishingState.cursor = 1.0;
      fishingState.dir = -1;
    } else if (fishingState.cursor <= 0.0) {
      fishingState.cursor = 0.0;
      fishingState.dir = 1;
    }
    const curEl = $("fp-fish-cursor");
    if (curEl) curEl.style.left = `${(fishingState.cursor * 100).toFixed(1)}%`;
    fishingState.rafId = requestAnimationFrame(tick);
  };
  fishingState.rafId = requestAnimationFrame(tick);
}

function resolveFishingMinigame() {
  if (!fishingState.active) return;
  const col = fishingState.collectible;
  const pos = fishingState.cursor;
  stopFishingMinigame();
  if (!col) return;
  if (pos >= 0.44 && pos <= 0.56) {
    collectItem3D(col, "perfect");
  } else if (pos >= 0.30 && pos <= 0.70) {
    collectItem3D(col, "normal");
  } else {
    showToast("🐟 ¡Se escapó el pez! Probá de nuevo.", "info");
  }
}

// --- Carrera de Alba (3D Time Trial) ---
const raceState = {
  active: false,
  checkpoints: [],
  nextIndex: 0,
  startTime: 0,
  sendingCheckpoint: false,
  timerId: null,
};

function stopLocalRace() {
  raceState.active = false;
  raceState.checkpoints = [];
  raceState.nextIndex = 0;
  raceState.sendingCheckpoint = false;
  if (raceState.timerId) {
    clearInterval(raceState.timerId);
    raceState.timerId = null;
  }
  $("hud-3d-race")?.classList.add("hidden");
  world3dInstance?.setRaceCheckpoint?.(null);
}

function updateRaceHudAndCheck(px, py) {
  if (!raceState.active || !raceState.checkpoints.length) return;
  const cp = raceState.checkpoints[raceState.nextIndex];
  if (!cp) return;
  const sec = ((performance.now() - raceState.startTime) / 1000).toFixed(1);
  const pill = $("hud-3d-race");
  if (pill) {
    pill.textContent = `🏁 ${raceState.nextIndex + 1}/${raceState.checkpoints.length} · ${cp.label || "Meta"} · ${sec}s`;
    pill.classList.remove("hidden");
  }
  if (px != null && py != null && !raceState.sendingCheckpoint) {
    if (Math.hypot(px - cp.x, py - cp.y) <= 65) {
      raceState.sendingCheckpoint = true;
      apiJson("/api/visitor/race/checkpoint", {
        method: "POST",
        body: JSON.stringify({ visitor_id: myVisitorId, index: raceState.nextIndex }),
      })
        .then((res) => {
          if (!raceState.active) return;
          if (res?.best_times && state.snapshot?.race) {
            state.snapshot.race.best_times = res.best_times;
          }
          if (res?.finished) {
            const finalSec = Number(res.seconds ?? sec).toFixed(1);
            const pts = res.points_awarded ? ` (+${res.points_awarded} pts)` : "";
            stopLocalRace();
            world3dInstance?.triggerFireworks?.();
            ambientAudio.playChime("fireworks");
            showToast(`🏆 ¡Carrera completada en ${finalSec}s!${pts}`, "success");
            showAchievementToasts(res?.new_achievements);
            update3DGameplayHud(state.snapshot);
          } else {
            raceState.nextIndex = Number(res?.next_index ?? raceState.nextIndex + 1);
            raceState.sendingCheckpoint = false;
            const nextCp = raceState.checkpoints[raceState.nextIndex] || null;
            world3dInstance?.setRaceCheckpoint?.(nextCp);
            ambientAudio.playChime("collect");
            showAchievementToasts(res?.new_achievements);
            showToast(`🏁 Checkpoint ${raceState.nextIndex}/${raceState.checkpoints.length} alcanzado`, "info");
          }
        })
        .catch(() => {
          raceState.sendingCheckpoint = false;
        });
    }
  }
}

async function collectItem3D(col, bonusQuality = null) {
  if (!col?.id) return;
  if (col.kind === "fish" && !bonusQuality) {
    startFishingMinigame(col);
    return;
  }
  try {
    const res = await apiJson("/api/visitor/collect", {
      method: "POST",
      body: JSON.stringify({
        visitor_id: myVisitorId,
        collectible_id: col.id,
        bonus_quality: bonusQuality || "normal",
      }),
    });
    if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
    if (res?.legendary_catch) {
      ambientAudio.playChime("mission");
      showToast("🐟 ¡PEZ LEGENDARIO DE ALBA! (+30 pts)", "success");
    } else {
      ambientAudio.playChime(res?.mission_completed ? "mission" : "collect");
      showToast(res?.message || `✨ Recolectaste ${col.label || "un recurso"}`, "success");
    }
    if (res?.mission_completed) {
      showToast(`🏆 ¡Misión completada! ${res.mission_completed}`, "success");
    }
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
}

let activeMount3D = "none";

function syncMountUiState(mount) {
  activeMount3D = mount === "horse" || mount === "boat" ? mount : "none";
  $("fp-btn-mount-horse")?.classList.toggle("active", activeMount3D === "horse");
  $("fp-btn-mount-boat")?.classList.toggle("active", activeMount3D === "boat");
  world3dInstance?.setPlayerMount?.(activeMount3D);
}

async function toggleMount3D(targetMount) {
  const nextMount = targetMount === activeMount3D ? "none" : targetMount;
  try {
    const res = await apiJson("/api/visitor/mount", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, mount: nextMount }),
    });
    const finalMount = res?.mount ?? nextMount;
    syncMountUiState(finalMount);
    if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
    showAchievementToasts(res?.new_achievements);
    const msg =
      finalMount === "horse"
        ? "🐎 Montaste a caballo (1.9x velocidad)"
        : finalMount === "boat"
          ? "⛵ Subiste al bote (navegá por ríos y la Gran Laguna)"
          : "🚶 Bajaste a pie";
    showToast(msg, "info");
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function buildStructure3D(kind, text = "") {
  if (!world3dInstance) return;
  const pos = world3dInstance.getPlayerPos?.() || { x: 600, y: 445 };
  try {
    const res = await apiJson("/api/visitor/build", {
      method: "POST",
      body: JSON.stringify({
        visitor_id: myVisitorId,
        kind,
        text: text || undefined,
        x: Math.round(pos.x),
        y: Math.round(pos.y),
      }),
    });
    if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
    ambientAudio.playChime("build");
    $("fp-build-popover")?.classList.add("hidden");
    showToast(res?.message || "🏕️ ¡Estructura construida!", "success");
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
}

let quality3D = localStorage.getItem("vidaia_3d_quality") || "medium";
const QUALITY_LABELS = { high: "⚡ Alta", medium: "⚡ Media", turbo: "⚡ Turbo" };

function applyQuality3D(level) {
  quality3D = level === "turbo" || level === "medium" ? level : "high";
  localStorage.setItem("vidaia_3d_quality", quality3D);
  const btn = $("btn-3d-quality");
  if (btn) btn.textContent = QUALITY_LABELS[quality3D];
  world3dInstance?.setQuality?.(quality3D);
}

function toggleLantern3D() {
  if (!world3dInstance) return;
  const on = world3dInstance.toggleLantern();
  const btn = $("btn-3d-lantern");
  if (btn) {
    btn.classList.toggle("active", on);
    btn.classList.remove("night-suggest");
  }
  ambientAudio.playChime("collect");
}

function toggleCameraView3D() {
  if (!world3dInstance) return;
  const third = world3dInstance.toggleCameraView();
  const btn = $("btn-3d-camera");
  if (btn) btn.textContent = third ? "🎥 3ªP" : "🎥 1ªP";
  ambientAudio.playChime("collect");
}

function toggleHelpModal3D(forceState = null) {
  const modal = $("fp-help-modal");
  if (!modal) return;
  const show = forceState !== null ? Boolean(forceState) : modal.classList.contains("hidden");
  modal.classList.toggle("hidden", !show);
  if (show && document.pointerLockElement) {
    document.exitPointerLock?.();
  }
}

async function citizenSocial3D(action, being) {
  if (!being?.id) return;
  try {
    const res = await apiJson("/api/visitor/citizen-social", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, being_id: being.id, action }),
    });
    if (res?.profile) update3DGameplayHud(state.snapshot, res.profile);
    ambientAudio.playChime("collect");
    const pts = res?.points_awarded ? ` (+${res.points_awarded} pts)` : "";
    showToast(`💬 ${res?.being_name || being.name}: "${res?.reply || "¡Hola!"}"${pts}`, "success");
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function playLute3D() {
  ambientAudio.playLuteMelody();
  fetch("/api/visitor/emote", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visitor_id: myVisitorId, emote: "🎵" }),
  }).catch(() => {});
  const near = world3dInstance?.getNearestLivingBeing?.(65);
  if (near) {
    citizenSocial3D("music", near);
  } else {
    showToast("🎵 Tocás una melodía folk en tu laúd...", "info");
  }
}

function isRelicClaimable(snap = state.snapshot) {
  const rel = snap?.daily_relic;
  if (!rel || rel.x == null || rel.y == null || !world3dInstance) return false;
  if (Array.isArray(rel.found_by) && rel.found_by.includes(myVisitorId)) return false;
  const pos = world3dInstance.getPlayerPos?.();
  if (!pos) return false;
  return Math.hypot(pos.x - rel.x, pos.y - rel.y) <= 65;
}

function updateRelicRadarPill(snap = state.snapshot) {
  const pill = $("hud-3d-relic");
  if (!pill) return;
  const rel = snap?.daily_relic;
  const found = Array.isArray(rel?.found_by) && rel.found_by.includes(myVisitorId);
  if (!rel || rel.x == null || found || !world3dInstance) {
    pill.classList.add("hidden");
    pill.classList.remove("ready");
    return;
  }
  const pos = world3dInstance.getPlayerPos?.() || { x: 600, y: 445 };
  const dist = Math.hypot(pos.x - rel.x, pos.y - rel.y);
  pill.classList.remove("hidden");
  if (dist <= 65) {
    pill.textContent = "🏺 ¡Reliquia aquí! (Tocá o presioná R)";
    pill.classList.add("ready");
  } else if (dist <= 140) {
    pill.textContent = "🏺 Reliquia: 🔥 Caliente";
    pill.classList.remove("ready");
  } else if (dist <= 260) {
    pill.textContent = "🏺 Reliquia: 🌤️ Tibio";
    pill.classList.remove("ready");
  } else {
    pill.textContent = "🏺 Reliquia: ❄️ Frío";
    pill.classList.remove("ready");
  }
}

async function claimDailyRelic3D() {
  if (!isRelicClaimable()) return;
  try {
    const res = await apiJson("/api/visitor/relic/claim", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId }),
    });
    if (res?.daily_relic && state.snapshot) {
      state.snapshot.daily_relic = res.daily_relic;
    }
    if (res?.profile) update3DGameplayHud(state.snapshot, res.profile);
    updateRelicRadarPill(state.snapshot);
    world3dInstance?.updateSnapshot?.(state.snapshot);
    world3dInstance?.triggerFireworks?.();
    ambientAudio.playChime("fireworks");
    showToast(`🏺 ¡Encontraste ${res?.relic_name || "la Reliquia Diaria"}! (+${res?.points_awarded || 50} pts)`, "success");
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
}

function openVisitorChat3D() {
  const box = $("fp-visitor-chat-box");
  if (!box) return;
  box.classList.remove("hidden");
  setTimeout(() => $("fp-visitor-chat-input")?.focus(), 40);
}

$("btn-enter-3d")?.addEventListener("click", async () => {
  const overlay = $("world-3d-overlay");
  const host = $("world-3d-canvas-host");
  if (!overlay || !host) return;
  showToast("⏳ Cargando mundo 3D en primera persona...", "info");
  try {
    const mod = await import("/static/world3d.js");
    overlay.classList.remove("hidden");
    sendVisitorPresence(true);
    world3dInstance = new mod.World3DMode(host, {
      selfVisitorId: myVisitorId,
      onSyncPos: (x, y, yaw) => {
        sendVisitorPresence(true, x, y, yaw);
        updateRaceHudAndCheck(x, y);
        updateRelicRadarPill(state.snapshot);
        const nearFire = Boolean(world3dInstance?.isNearCampfire?.());
        $("hud-3d-campfire")?.classList.toggle("hidden", !nearFire);
        ambientAudio.update(
          x,
          y,
          state.snapshot?.world_width || 1200,
          state.snapshot?.world_height || 800,
          nearFire
        );
      },
      onNearestChange: (being) => {
        const bar = $("fp-interact-bar");
        const citPrompt = $("fp-citizen-prompt");
        if (bar) {
          if (being) {
            $("fp-target-name").textContent = being.name;
            $("fp-target-meta").textContent = `${being.role || "Habitante"} · ❤️ ${Math.round(being.needs?.health ?? 100)}%`;
            bar.classList.remove("hidden");
          } else {
            bar.classList.add("hidden");
          }
        }
        if (citPrompt) {
          const near65 = world3dInstance?.getNearestLivingBeing?.(65);
          if (near65) {
            const cn = $("fp-citizen-name");
            if (cn) cn.textContent = near65.name;
            citPrompt.classList.remove("hidden");
          } else {
            citPrompt.classList.add("hidden");
          }
        }
      },
      onCitizenSocial: (action, being) => citizenSocial3D(action, being),
      onToggleLantern: () => toggleLantern3D(),
      onPlayLute: () => playLute3D(),
      onToggleCamera: () => toggleCameraView3D(),
      onToggleHelp: () => toggleHelpModal3D(),
      onNearestCollectibleChange: (col) => {
        const bar = $("fp-collect-bar");
        if (!bar) return;
        if (col) {
          const lbl = $("fp-collect-label");
          if (lbl) lbl.textContent = col.label || col.kind || "Recurso";
          bar.classList.remove("hidden");
        } else {
          bar.classList.add("hidden");
        }
      },
      onCollect: (col) => collectItem3D(col),
      onOpenVisitorChat: () => openVisitorChat3D(),
      onToggleMount: () => {
        const next = activeMount3D === "none" ? "horse" : activeMount3D === "horse" ? "boat" : "none";
        toggleMount3D(next);
      },
      onClaimRelicOrToggleMount: () => {
        if (isRelicClaimable()) {
          claimDailyRelic3D();
        } else {
          const next = activeMount3D === "none" ? "horse" : activeMount3D === "horse" ? "boat" : "none";
          toggleMount3D(next);
        }
      },
      onInteract: (action, being) => handle3DInteract(action, being),
    });
    await world3dInstance.start(state.snapshot);
    world3dInstance.setMinimapCanvas($("minimap-3d"));
    world3dInstance.setCompassCanvas($("compass-3d"));
    world3dInstance.setStaminaElements($("fp-stamina-bar"), $("fp-stamina-fill"));
    world3dInstance.setFpsElement($("fp-fps-badge"));
    applyQuality3D(quality3D);
    const nameInp = $("fp-profile-name");
    if (nameInp && myVisitorName) nameInp.value = myVisitorName;
    if (state.snapshot?.visitor) update3DHudFromVisitor(state.snapshot.visitor);
    update3DGameplayHud(state.snapshot);
    showToast("🕶️ Entraste al mundo en 3D (WASD para caminar, clic para girar cámara).", "success");
  } catch (err) {
    overlay.classList.add("hidden");
    showToast(`No se pudo iniciar el modo 3D: ${err.message}`, "error");
  }
});

$("btn-exit-3d")?.addEventListener("click", async () => {
  $("world-3d-overlay")?.classList.add("hidden");
  $("fp-chat-box")?.classList.add("hidden");
  $("fp-interact-bar")?.classList.add("hidden");
  $("fp-citizen-prompt")?.classList.add("hidden");
  $("fp-collect-bar")?.classList.add("hidden");
  $("btn-3d-lantern")?.classList.remove("active", "night-suggest");
  $("fp-missions-drawer")?.classList.add("hidden");
  $("fp-visitor-chat-box")?.classList.add("hidden");
  $("fp-build-popover")?.classList.add("hidden");
  $("fp-help-modal")?.classList.add("hidden");
  $("hud-3d-campfire")?.classList.add("hidden");
  const camBtn = $("btn-3d-camera");
  if (camBtn) camBtn.textContent = "🎥 1ªP";
  stopLocalRace();
  stopFishingMinigame();
  ambientAudio.setEnabled(false);
  const audioBtn = $("btn-3d-audio");
  if (audioBtn) audioBtn.textContent = "🔇 Ambiente";
  syncMountUiState("none");
  world3dInstance?.stop();
  world3dInstance = null;
  fpChatTarget = null;
  sendVisitorPresence(false);
  if (state.snapshot) {
    applySnapshot(state.snapshot);
  }
});

$("btn-3d-quality")?.addEventListener("click", () => {
  const next = quality3D === "high" ? "medium" : quality3D === "medium" ? "turbo" : "high";
  applyQuality3D(next);
  showToast(`⚡ Calidad 3D: ${QUALITY_LABELS[next]}`, "info");
});

$("btn-3d-lantern")?.addEventListener("click", () => toggleLantern3D());
$("btn-3d-camera")?.addEventListener("click", () => toggleCameraView3D());
$("btn-3d-help")?.addEventListener("click", () => toggleHelpModal3D());

// --- Pantalla Completa (F11) para 2D y 3D (con fallback para iOS/Safari) ---
function isFullscreenActive() {
  return Boolean(
    document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.body.classList.contains("pseudo-fullscreen")
  );
}

function syncFullscreenButtons() {
  const active = isFullscreenActive();
  const btn2d = $("btn-fullscreen");
  if (btn2d) {
    btn2d.innerHTML = active
      ? `🗗 <span class="hide-sm">Salir</span>`
      : `⛶ <span class="hide-sm">Pantalla</span>`;
  }
  const btn3d = $("btn-3d-fullscreen");
  if (btn3d) {
    btn3d.textContent = active ? "🗗" : "⛶";
    btn3d.title = active ? "Salir de pantalla completa" : "Pantalla completa (F11)";
  }
  // Recalcular dimensiones del canvas 2D y 3D limpiamente
  setTimeout(() => {
    renderer.resize();
    window.dispatchEvent(new Event("resize"));
  }, 80);
}

async function toggleFullscreen() {
  const el = document.documentElement;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (document.webkitFullscreenElement) {
      document.webkitExitFullscreen?.();
    } else if (document.body.classList.contains("pseudo-fullscreen")) {
      document.body.classList.remove("pseudo-fullscreen");
    } else if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    } else {
      document.body.classList.add("pseudo-fullscreen");
    }
  } catch (_) {
    document.body.classList.toggle("pseudo-fullscreen");
  }
  syncFullscreenButtons();
}

$("btn-fullscreen")?.addEventListener("click", () => toggleFullscreen());
$("btn-3d-fullscreen")?.addEventListener("click", () => toggleFullscreen());
document.addEventListener("fullscreenchange", syncFullscreenButtons);
document.addEventListener("webkitfullscreenchange", syncFullscreenButtons);
$("fp-help-close")?.addEventListener("click", () => toggleHelpModal3D(false));
$("fp-help-modal")?.addEventListener("click", (e) => {
  if (e.target === $("fp-help-modal")) toggleHelpModal3D(false);
});
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && !$("fp-help-modal")?.classList.contains("hidden")) {
    toggleHelpModal3D(false);
  }
});
$("btn-3d-lute")?.addEventListener("click", () => playLute3D());
$("fp-btn-citizen-greet")?.addEventListener("click", () => {
  const near = world3dInstance?.getNearestLivingBeing?.(65);
  if (near) citizenSocial3D("greet", near);
});
$("fp-btn-citizen-gift")?.addEventListener("click", () => {
  const near = world3dInstance?.getNearestLivingBeing?.(65);
  if (near) citizenSocial3D("gift", near);
});

$("btn-3d-photo")?.addEventListener("click", () => {
  if (!world3dInstance) return;
  const dataUrl = world3dInstance.capturePhoto?.();
  if (!dataUrl) return;
  const flash = $("fp-shutter-flash");
  if (flash) {
    flash.classList.add("flash");
    setTimeout(() => flash.classList.remove("flash"), 150);
  }
  ambientAudio.playChime("collect");
  const day = state.snapshot?.day ?? 1;
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `alba_3d_dia_${day}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast(`📸 Postal guardada: alba_3d_dia_${day}.png`, "success");
  apiJson("/api/visitor/achievement", {
    method: "POST",
    body: JSON.stringify({ visitor_id: myVisitorId, achievement_id: "chronicler" }),
  })
    .then((res) => {
      if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
      showAchievementToasts(res?.new_achievements);
    })
    .catch(() => {});
});

$("fp-profile-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const inp = $("fp-profile-name");
  const name = inp?.value.trim() || "";
  if (!name) return;
  try {
    const res = await apiJson("/api/visitor/profile", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, name }),
    });
    myVisitorName = res?.name || name;
    localStorage.setItem("vidaia_visitor_name", myVisitorName);
    showToast(`🪪 Nombre guardado: ${myVisitorName}`, "success");
  } catch (err) {
    showToast(err.message, "error");
  }
});

$("fp-btn-race-start")?.addEventListener("click", async () => {
  if (!world3dInstance) return;
  try {
    const res = await apiJson("/api/visitor/race/start", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, name: myVisitorName || undefined }),
    });
    const cps = res?.race?.checkpoints || state.snapshot?.race?.checkpoints || [];
    if (!cps.length) {
      showToast("No hay checkpoints configurados para la carrera.", "error");
      return;
    }
    stopLocalRace();
    raceState.active = true;
    raceState.checkpoints = cps;
    raceState.nextIndex = Number(res?.next_index ?? 0);
    raceState.startTime = performance.now();
    world3dInstance.setRaceCheckpoint(cps[raceState.nextIndex]);
    $("fp-missions-drawer")?.classList.add("hidden");
    ambientAudio.playChime("collect");
    showToast(`🏁 ¡Comenzó ${res?.race?.title || "la Carrera de Alba"}!`, "success");
    raceState.timerId = setInterval(() => {
      if (!world3dInstance || !raceState.active) return;
      const pos = world3dInstance.getPlayerPos();
      updateRaceHudAndCheck(pos.x, pos.y);
    }, 150);
  } catch (err) {
    showToast(err.message, "error");
  }
});

$("fp-plaza-note-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const inp = $("fp-plaza-note-input");
  const text = inp?.value.trim() || "";
  if (!text) return;
  inp.value = "";
  try {
    const res = await apiJson("/api/visitor/note", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, name: myVisitorName || undefined, text }),
    });
    if (Array.isArray(res?.plaza_notes) && state.snapshot) {
      state.snapshot.plaza_notes = res.plaza_notes;
    }
    update3DGameplayHud(state.snapshot);
    ambientAudio.playChime("build");
    showToast("📌 Nota pegada en el Muro de la Plaza", "success");
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
});

$("btn-3d-audio")?.addEventListener("click", () => {
  const on = ambientAudio.toggle();
  const btn = $("btn-3d-audio");
  if (btn) btn.textContent = on ? "🔊 Ambiente" : "🔇 Ambiente";
  if (on && world3dInstance) {
    const pos = world3dInstance.getPlayerPos?.() || { x: 600, y: 445 };
    ambientAudio.update(
      pos.x,
      pos.y,
      state.snapshot?.world_width || 1200,
      state.snapshot?.world_height || 800,
      Boolean(world3dInstance.isNearCampfire?.())
    );
  }
});

$("fp-btn-fish-pull")?.addEventListener("click", () => resolveFishingMinigame());

window.addEventListener(
  "keydown",
  (e) => {
    if (!fishingState.active) return;
    if (e.code === "Space" || e.code === "KeyC") {
      e.preventDefault();
      e.stopImmediatePropagation();
      resolveFishingMinigame();
    } else if (e.code === "Escape") {
      stopFishingMinigame();
    }
  },
  true
);

document.querySelectorAll(".fp-fast-travel-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!world3dInstance) return;
    if (raceState.active) {
      showToast("🏁 Terminá la carrera antes de viajar rápido", "info");
      return;
    }
    const fx = Number(btn.dataset.fx || 0.5);
    const fy = Number(btn.dataset.fy || 0.5);
    const label = btn.dataset.label || "Destino";
    const worldW = state.snapshot?.world_width || 1200;
    const worldH = state.snapshot?.world_height || 800;
    const tx = worldW * fx;
    const ty = worldH * fy;
    world3dInstance.teleportTo(tx, ty);
    sendVisitorPresence(true, tx, ty);
    ambientAudio.playChime("collect");
    $("fp-missions-drawer")?.classList.add("hidden");
    showToast(`🗺️ Viajaste a ${label}`, "success");
  });
});

$("fp-btn-collect")?.addEventListener("click", () => collectItem3D(world3dInstance?.nearestCollectible));

$("fp-btn-missions")?.addEventListener("click", () => {
  const drawer = $("fp-missions-drawer");
  if (!drawer) return;
  const opening = drawer.classList.contains("hidden");
  drawer.classList.toggle("hidden");
  if (opening) {
    if (document.pointerLockElement) document.exitPointerLock?.();
    update3DGameplayHud(state.snapshot);
  }
});

$("fp-missions-close")?.addEventListener("click", () => {
  $("fp-missions-drawer")?.classList.add("hidden");
});

$("fp-btn-donate")?.addEventListener("click", async () => {
  const me = getSelfVisitor(state.snapshot);
  const inv = me?.inventory || {};
  const item = ["fish", "herbs", "wood", "treasures"].find((k) => Number(inv[k] || 0) > 0);
  if (!item) {
    showToast("🎒 Tu mochila está vacía. ¡Recolectá recursos en el mundo 3D primero!", "info");
    return;
  }
  try {
    const res = await apiJson("/api/visitor/donate", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, item }),
    });
    if (res?.community_goal && state.snapshot) {
      state.snapshot.community_goal = res.community_goal;
    }
    if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
    if (res?.goal_completed) {
      lastGoalCompletedCount = Number(res.community_goal?.completed_count ?? (lastGoalCompletedCount || 0) + 1);
      triggerCommunityCelebration();
    } else {
      ambientAudio.playChime("donate");
      showToast(res?.message || "💝 ¡Gracias por donar a la aldea!", "success");
    }
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
});

document.querySelectorAll(".fp-cosmetic-btn[data-cosmetic]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const cosmetic = btn.dataset.cosmetic || "none";
    try {
      const res = await apiJson("/api/visitor/cosmetic", {
        method: "POST",
        body: JSON.stringify({ visitor_id: myVisitorId, cosmetic }),
      });
      if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
      showToast(res?.message || "✨ Cosmético actualizado", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  });
});

document.querySelectorAll(".fp-pet-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const pet = btn.dataset.pet || "none";
    try {
      const res = await apiJson("/api/visitor/cosmetic", {
        method: "POST",
        body: JSON.stringify({ visitor_id: myVisitorId, pet }),
      });
      world3dInstance?.setPlayerPet?.(pet);
      if (res?.visitor) update3DGameplayHud(state.snapshot, res.visitor);
      ambientAudio.playChime("collect");
      showToast(res?.message || "🐾 Mascota 3D actualizada", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  });
});

$("live-3d-count")?.addEventListener("click", () => {
  $("btn-enter-3d")?.click();
});

$("btn-3d-daily-bonus")?.addEventListener("click", async () => {
  try {
    const res = await apiJson("/api/visitor/daily-bonus", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId }),
    });
    if (res?.profile) update3DGameplayHud(state.snapshot, res.profile);
    ambientAudio.playChime("fireworks");
    world3dInstance?.triggerFireworks?.();
    const pts = res?.points_awarded ? ` (+${res.points_awarded} pts)` : "";
    showToast(`🎁 ${res?.reward_text || "¡Bonus diario reclamado!"}${pts}`, "success");
    showAchievementToasts(res?.new_achievements);
  } catch (err) {
    showToast(err.message, "error");
  }
});

$("hud-3d-relic")?.addEventListener("click", () => {
  if (isRelicClaimable()) {
    claimDailyRelic3D();
  } else {
    showToast("🏺 Seguí buscando la Reliquia Diaria usando el indicador Frío/Tibio/Caliente", "info");
  }
});

document.querySelectorAll(".fp-emote-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const emote = btn.dataset.emote || "👋";
    try {
      await apiJson("/api/visitor/emote", {
        method: "POST",
        body: JSON.stringify({ visitor_id: myVisitorId, emote }),
      });
      showToast(`${emote} Emote enviado`, "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  });
});

$("fp-btn-visitor-chat")?.addEventListener("click", () => {
  if (document.pointerLockElement) document.exitPointerLock?.();
  $("fp-build-popover")?.classList.add("hidden");
  openVisitorChat3D();
});

$("fp-btn-mount-horse")?.addEventListener("click", () => toggleMount3D("horse"));
$("fp-btn-mount-boat")?.addEventListener("click", () => toggleMount3D("boat"));

$("fp-btn-build")?.addEventListener("click", () => {
  const pop = $("fp-build-popover");
  if (!pop) return;
  const opening = pop.classList.contains("hidden");
  pop.classList.toggle("hidden");
  if (opening) {
    $("fp-visitor-chat-box")?.classList.add("hidden");
    if (document.pointerLockElement) document.exitPointerLock?.();
  }
});
$("fp-build-close")?.addEventListener("click", () => {
  $("fp-build-popover")?.classList.add("hidden");
});
$("fp-build-campfire")?.addEventListener("click", () => buildStructure3D("campfire"));
$("fp-build-cabin")?.addEventListener("click", () => buildStructure3D("cabin"));
$("fp-build-sign-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const inp = $("fp-sign-text");
  const text = inp?.value.trim() || "";
  if (inp) inp.value = "";
  buildStructure3D("sign", text);
});

$("fp-visitor-chat-close")?.addEventListener("click", () => {
  $("fp-visitor-chat-box")?.classList.add("hidden");
});

$("fp-visitor-chat-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const inp = $("fp-visitor-chat-input");
  const text = inp?.value.trim();
  if (!text) return;
  inp.value = "";
  try {
    await apiJson("/api/visitor/emote", {
      method: "POST",
      body: JSON.stringify({ visitor_id: myVisitorId, chat: text }),
    });
    $("fp-visitor-chat-box")?.classList.add("hidden");
    showToast(`💬 "${text}"`, "info");
  } catch (err) {
    showToast(err.message, "error");
  }
});

$("fp-btn-talk")?.addEventListener("click", () => handle3DInteract("talk", world3dInstance?.nearestBeing));
$("fp-btn-gift")?.addEventListener("click", () => handle3DInteract("gift", world3dInstance?.nearestBeing));
$("fp-btn-harm")?.addEventListener("click", () => handle3DInteract("harm", world3dInstance?.nearestBeing));
$("fp-chat-close")?.addEventListener("click", () => {
  $("fp-chat-box")?.classList.add("hidden");
  fpChatTarget = null;
});

$("fp-chat-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!fpChatTarget) return;
  const inp = $("fp-chat-input");
  const btn = $("fp-chat-send");
  const text = inp?.value.trim();
  if (!text) return;
  inp.value = "";
  if (btn) btn.disabled = true;
  $("fp-chat-reply").textContent = `⏳ ${fpChatTarget.name} está pensando...`;
  try {
    const res = await apiJson(`/api/beings/${encodeURIComponent(fpChatTarget.id)}/talk`, {
      method: "POST",
      body: JSON.stringify({ message: text }),
    });
    $("fp-chat-reply").textContent = res.reply || "...";
    if (res.reply) speakBeingReply(res.reply, res.being || fpChatTarget);
  } catch (err) {
    $("fp-chat-reply").textContent = `Error: ${err.message}`;
  } finally {
    if (btn) btn.disabled = false;
  }
});

// Controles Táctiles Pro Móvil (Joystick Virtual + Sprint + Saltar)
$("world-3d-overlay")?.addEventListener(
  "touchstart",
  () => $("world-3d-overlay")?.classList.add("touch-active"),
  { passive: true, once: true }
);

(() => {
  const base = $("fp-joy-base");
  const knob = $("fp-joy-knob");
  if (!base || !knob) return;
  let joyTouchId = null;
  const maxR = 36;

  const updateJoy = (clientX, clientY) => {
    const rect = base.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width * 0.5);
    const dy = clientY - (rect.top + rect.height * 0.5);
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const nx = dist > 0.01 ? (dx / dist) * (clamped / maxR) : 0;
    const ny = dist > 0.01 ? (dy / dist) * (clamped / maxR) : 0;
    knob.style.transform = `translate(${(nx * maxR).toFixed(1)}px, ${(ny * maxR).toFixed(1)}px)`;
    if (world3dInstance) {
      world3dInstance.touchMove.x = nx;
      world3dInstance.touchMove.y = -ny;
    }
  };

  const resetJoy = () => {
    joyTouchId = null;
    knob.style.transform = "translate(0px, 0px)";
    if (world3dInstance) {
      world3dInstance.touchMove.x = 0;
      world3dInstance.touchMove.y = 0;
    }
  };

  base.addEventListener(
    "touchstart",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      const t = e.changedTouches[0];
      if (!t) return;
      joyTouchId = t.identifier;
      updateJoy(t.clientX, t.clientY);
    },
    { passive: false }
  );
  base.addEventListener(
    "touchmove",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) {
          updateJoy(t.clientX, t.clientY);
          break;
        }
      }
    },
    { passive: false }
  );
  base.addEventListener("touchend", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) resetJoy();
    }
  });
  base.addEventListener("touchcancel", resetJoy);

  const sprintBtn = $("fp-touch-sprint");
  if (sprintBtn) {
    sprintBtn.addEventListener("touchstart", (e) => { e.preventDefault(); e.stopPropagation(); world3dInstance?.setTouchSprint?.(true); }, { passive: false });
    sprintBtn.addEventListener("touchend", () => world3dInstance?.setTouchSprint?.(false));
    sprintBtn.addEventListener("touchcancel", () => world3dInstance?.setTouchSprint?.(false));
  }
  const jumpBtn = $("fp-touch-jump");
  if (jumpBtn) {
    jumpBtn.addEventListener("touchstart", (e) => { e.preventDefault(); e.stopPropagation(); world3dInstance?.triggerJump?.(); }, { passive: false });
  }
})();

// --- Boot ---
refreshAuthStatus();
fetchInitialWorld();
connectWebSocket();
