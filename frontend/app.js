import { WorldRenderer } from "/static/renderer.js";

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
  renderer.render(dt);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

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
  state.snapshot = snap;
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
        `${b.id}:${b.alive}:${b.is_sick}:${b.role}:${b.action_label}:${b.zone}:${Math.round(b.needs?.health ?? 100)}:${Math.round(b.needs?.mood ?? 0)}:${b.ai_thinking}`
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
    const being = renderer.getBeingAt(t.clientX - rect.left, t.clientY - rect.top);
    if (being) {
      selectBeing(being.id);
      renderer.focusOn(being.x, being.y, 1.15);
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
  }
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

// --- Boot ---
fetchInitialWorld();
connectWebSocket();
