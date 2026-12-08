"""Motor de simulación 2D en tiempo real para Vida IA 2D: supervivencia, salud, cultivo, ciencia y civilización."""

from __future__ import annotations

import asyncio
import json
import math
import os
import random
import re
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from .ai_client import AIClient, sanitize_custom_css
from .error_log import error_journal
from .models import (
    ACTION_LABELS,
    AIReviewResult,
    BUILDING_BLUEPRINTS,
    Being,
    BirthCircumstances,
    BookEntry,
    Building,
    ChatMessage,
    CivGoal,
    CivLaw,
    CivilizationState,
    CodeProposal,
    CommunityGoal,
    CreateBeingRequest,
    DISCOVERY_MILESTONES,
    DailyRelic,
    EcosystemState,
    FRONTIER_ZONE_POOL,
    FactionInfo,
    FeedItem,
    HAIR_COLORS,
    Invention,
    LeaderboardEntry,
    MAX_LIVING_BEINGS,
    MemoryItem,
    NAME_POOL,
    Needs,
    NewspaperIssue,
    OUTFIT_COLORS,
    PlazaNote,
    RaceCheckpoint,
    RaceRecord,
    RaceState,
    Relationship,
    SEASONS,
    STARTER_PROFILES,
    VisitorMission,
    VisitorPresence,
    VisitorState,
    VisitorStructure,
    VoteRecord,
    WORLD_HEIGHT,
    WORLD_WIDTH,
    WildlifeEntity,
    WorldCollectible,
    WorldPluginInfo,
    WorldRules,
    WorldSnapshot,
    ZONES,
    ZONES_BY_ID,
    Zone,
    default_factions,
    initial_needs_for_origin,
    life_stage_for_age,
    random_circumstances,
)
from .plugin_engine import PluginEngine, validate_plugin_code
from .research import (
    RESEARCH_TOPIC_POOL,
    read_world_source_excerpt,
    save_proposal_file,
    web_research,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_STATE_FILE = Path(os.getenv("STATE_FILE", str(PROJECT_ROOT / "world_state.json")))

WEATHER_LABELS: Dict[str, str] = {
    "sunny": "Soleado",
    "rain": "Lluvia suave",
    "storm": "Tormenta eléctrica",
    "festival": "Día de Festival",
    "abundance": "Brisa de Abundancia",
    "plague": "Brote de enfermedad",
    "harvest": "Cosecha abundante",
}

ACTION_TO_ROLE: Dict[str, str] = {
    "farm": "Agricultor",
    "build": "Constructor",
    "study": "Erudito",
    "teach": "Mentor",
    "heal": "Curandero",
    "explore": "Explorador",
    "work": "Comerciante",
    "craft": "Artesano",
    "celebrate": "Artista",
    "govern": "Consejero",
}

ACHIEVEMENT_DEFS: Dict[str, Dict[str, str]] = {
    "explorer": {"id": "explorer", "icon": "🧭", "title": "Primeros Pasos"},
    "gatherer": {"id": "gatherer", "icon": "🌿", "title": "Recolector de Alba"},
    "angler": {"id": "angler", "icon": "🐟", "title": "Pescador Maestro"},
    "rider": {"id": "rider", "icon": "🐎", "title": "Jinete del Valle"},
    "architect": {"id": "architect", "icon": "🏗️", "title": "Arquitecto Viajero"},
    "racer": {"id": "racer", "icon": "🏁", "title": "Corredor Relámpago"},
    "generous": {"id": "generous", "icon": "🤝", "title": "Corazón Generoso"},
    "chronicler": {"id": "chronicler", "icon": "📸", "title": "Cronista Visual"},
}

COMMUNITY_GOAL_TEMPLATES: List[Dict[str, Any]] = [
    {"title": "🔥 Gran Fogata de Alba", "kind": "wood", "target": 6},
    {"title": "🍲 Banquete de la Cosecha", "kind": "food", "target": 6},
    {"title": "🏛️ Renovación de la Plaza", "kind": "any", "target": 8},
]


def _clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, val))


def _random_point_in_zone(zone_id: str, margin: float = 28.0) -> tuple[float, float]:
    z = ZONES_BY_ID.get(zone_id) or ZONES[0]
    half_w = max(12.0, z.w / 2.0 - margin)
    half_h = max(12.0, z.h / 2.0 - margin)
    x = _clamp(z.x + random.uniform(-half_w, half_w), 35.0, WORLD_WIDTH - 35.0)
    y = _clamp(z.y + random.uniform(-half_h, half_h), 35.0, WORLD_HEIGHT - 35.0)
    return round(x, 1), round(y, 1)


def _detect_zone(x: float, y: float) -> str:
    for z in ZONES:
        if abs(x - z.x) <= z.w / 2.0 and abs(y - z.y) <= z.h / 2.0:
            return z.id
    nearest = min(ZONES, key=lambda z: (x - z.x) ** 2 + (y - z.y) ** 2)
    return nearest.id


class WorldSimulation:
    """Gestiona el mundo vivo, sus habitantes, el bucle de ticks y la evolución de la civilización."""

    def __init__(self, ai_client: AIClient) -> None:
        self.ai = ai_client
        self.day: int = 1
        self.hour: float = 8.5
        self.weather: str = "sunny"
        self.paused: bool = False
        self.speed: float = 1.0
        self.world_width: int = WORLD_WIDTH
        self.world_height: int = WORLD_HEIGHT
        self.zones: List[Zone] = [z.model_copy() for z in ZONES]
        self.beings: Dict[str, Being] = {}
        self.feed: List[FeedItem] = []
        self.civilization: CivilizationState = self._initial_civilization()
        self.visitor: VisitorState = VisitorState()
        self.visitors: Dict[str, VisitorPresence] = {}
        self._visitor_last_seen: Dict[str, float] = {}
        self._visitor_seq: int = 0
        self.collectibles: Dict[str, WorldCollectible] = {}
        self.missions: List[VisitorMission] = []
        self._visitor_profiles: Dict[str, Dict[str, Any]] = {}
        self.visitor_structures: List[VisitorStructure] = []
        self.race: RaceState = RaceState()
        self.plaza_notes: List[PlazaNote] = []
        self.community_goal: CommunityGoal = CommunityGoal(
            id="goal-1",
            title=COMMUNITY_GOAL_TEMPLATES[0]["title"],
            kind=COMMUNITY_GOAL_TEMPLATES[0]["kind"],
            target=int(COMMUNITY_GOAL_TEMPLATES[0]["target"]),
        )
        self.daily_relic: DailyRelic = DailyRelic()
        self._race_runs: Dict[str, Dict[str, Any]] = {}
        self._note_cooldowns: Dict[str, float] = {}
        self._citizen_social_cooldowns: Dict[str, float] = {}
        self._last_collectible_spawn_at: float = 0.0
        self.plugin_engine: PluginEngine = PluginEngine(PROJECT_ROOT)

        self._running: bool = False
        self._loop_task: Optional[asyncio.Task] = None
        self._bg_tasks: Set[asyncio.Task] = set()
        self._next_decision_at: Dict[str, float] = {}
        self._next_wander_at: Dict[str, float] = {}
        self._action_counts: Dict[str, Dict[str, int]] = {}
        self._last_dialogue_at: float = 0.0
        self._last_natural_birth_at: float = 0.0
        self._last_auto_research_at: float = time.monotonic() - 35.0
        self._last_auto_inspect_at: float = time.monotonic() - 40.0
        self._last_auto_plugin_at: float = time.monotonic() - 60.0
        self._last_auto_style_at: float = time.monotonic() - 20.0
        self._last_auto_expand_at: float = time.monotonic() - 45.0
        self._last_council_at: float = time.monotonic() - 75.0
        self._last_world_cycle_at: float = time.monotonic() - 30.0
        self._last_building_plan_at: float = 0.0
        self._last_vote_at: float = time.monotonic() - 90.0
        self._last_trade_at: float = 0.0
        self._last_book_read_at: Dict[str, float] = {}
        self._testament_written: Set[str] = set()
        self._thinking_since: Dict[str, float] = {}
        self._planning_building: bool = False
        self._running_council: bool = False
        self._discovering_breakthrough: bool = False
        self._generation: int = 0

        if not self.load_state_if_exists():
            self._init_starter_world()
        self._ensure_collectibles_and_missions(force=True)
        if self.daily_relic.x == 0.0 and self.daily_relic.y == 0.0:
            self._spawn_daily_relic(self.day)
        if not self.civilization.newspapers:
            self._publish_daily_newspaper(self.day, inaugural=True)

    def _initial_civilization(self) -> CivilizationState:
        first_two = [
            Building(
                id=BUILDING_BLUEPRINTS[0]["id"],
                name=BUILDING_BLUEPRINTS[0]["name"],
                kind=BUILDING_BLUEPRINTS[0]["kind"],
                x=BUILDING_BLUEPRINTS[0]["x"],
                y=BUILDING_BLUEPRINTS[0]["y"],
                progress=25.0,
                completed=False,
                built_by="",
            ),
            Building(
                id=BUILDING_BLUEPRINTS[1]["id"],
                name=BUILDING_BLUEPRINTS[1]["name"],
                kind=BUILDING_BLUEPRINTS[1]["kind"],
                x=BUILDING_BLUEPRINTS[1]["x"],
                y=BUILDING_BLUEPRINTS[1]["y"],
                progress=0.0,
                completed=False,
                built_by="",
            ),
        ]
        return CivilizationState(
            name="Alba",
            era="Asentamiento",
            food=40.0,
            materials=30.0,
            science=0.0,
            crops_planted=3,
            discoveries=[],
            buildings=first_two,
            deceased=[],
            factions=default_factions(),
            ecosystem=EcosystemState(
                trees=24,
                max_trees=36,
                firewood=25.0,
                winter_severity=0.0,
                wildlife=self._init_wildlife(),
            ),
        )

    def _init_wildlife(self) -> List[WildlifeEntity]:
        entities: List[WildlifeEntity] = []
        # 4 aves volando por todo el cielo del mapa
        for i in range(4):
            angle = random.uniform(0, math.tau)
            speed = random.uniform(28.0, 44.0)
            entities.append(
                WildlifeEntity(
                    id=f"bird_{i + 1}",
                    kind="bird",
                    x=round(random.uniform(80.0, self.world_width - 80.0), 1),
                    y=round(random.uniform(70.0, self.world_height - 70.0), 1),
                    vx=round(math.cos(angle) * speed, 2),
                    vy=round(math.sin(angle) * speed, 2),
                )
            )
        # 3 ciervos pastando cerca del bosque (960, 600)
        for i in range(3):
            entities.append(
                WildlifeEntity(
                    id=f"deer_{i + 1}",
                    kind="deer",
                    x=round(960.0 + random.uniform(-110.0, 110.0), 1),
                    y=round(600.0 + random.uniform(-85.0, 85.0), 1),
                    vx=round(random.uniform(-14.0, 14.0), 2),
                    vy=round(random.uniform(-14.0, 14.0), 2),
                )
            )
        # 2 lobos merodeando el borde del bosque
        for i in range(2):
            entities.append(
                WildlifeEntity(
                    id=f"wolf_{i + 1}",
                    kind="wolf",
                    x=round(1040.0 + random.uniform(-70.0, 70.0), 1),
                    y=round(640.0 + random.uniform(-60.0, 60.0), 1),
                    vx=round(random.uniform(-18.0, 18.0), 2),
                    vy=round(random.uniform(-18.0, 18.0), 2),
                )
            )
        # 3 peces nadando en el lago del bosque (960, 600)
        for i in range(3):
            entities.append(
                WildlifeEntity(
                    id=f"fish_{i + 1}",
                    kind="fish",
                    x=round(960.0 + random.uniform(-40.0, 40.0), 1),
                    y=round(600.0 + random.uniform(-32.0, 32.0), 1),
                    vx=round(random.uniform(-12.0, 12.0), 2),
                    vy=round(random.uniform(-12.0, 12.0), 2),
                )
            )
        # 4 caballos corriendo por las praderas (domestican monturas para viajar más rápido)
        for i in range(4):
            entities.append(
                WildlifeEntity(
                    id=f"horse_{i + 1}",
                    kind="horse",
                    x=round(random.uniform(140.0, max(1080.0, self.world_width - 120.0)), 1),
                    y=round(random.uniform(160.0, max(680.0, self.world_height - 120.0)), 1),
                    vx=round(random.uniform(-26.0, 26.0), 2),
                    vy=round(random.uniform(-18.0, 18.0), 2),
                )
            )
        # 4 ovejas pastando cerca de los campos y praderas
        for i in range(4):
            entities.append(
                WildlifeEntity(
                    id=f"sheep_{i + 1}",
                    kind="sheep",
                    x=round(600.0 + random.uniform(-180.0, 180.0), 1),
                    y=round(650.0 + random.uniform(-90.0, 90.0), 1),
                    vx=round(random.uniform(-10.0, 10.0), 2),
                    vy=round(random.uniform(-10.0, 10.0), 2),
                )
            )
        # 4 patos nadando a lo largo del río y lagunas
        for i in range(4):
            rx = round(random.uniform(120.0, max(1080.0, self.world_width - 120.0)), 1)
            ry = round(485.0 + math.sin(rx * 0.0045) * 42.0, 1)
            entities.append(
                WildlifeEntity(
                    id=f"duck_{i + 1}",
                    kind="duck",
                    x=rx,
                    y=ry,
                    vx=round(random.choice([-14.0, 14.0]), 2),
                    vy=0.0,
                )
            )
        # Fauna salvaje del Gran Bosque: zorros, osos y conejos
        for i in range(3):
            entities.append(
                WildlifeEntity(
                    id=f"fox_{i + 1}",
                    kind="fox",
                    x=round(960.0 + random.uniform(-125.0, 125.0), 1),
                    y=round(600.0 + random.uniform(-90.0, 90.0), 1),
                    vx=round(random.uniform(-18.0, 18.0), 2),
                    vy=round(random.uniform(-16.0, 16.0), 2),
                )
            )
        for i in range(2):
            entities.append(
                WildlifeEntity(
                    id=f"bear_{i + 1}",
                    kind="bear",
                    x=round(1010.0 + random.uniform(-95.0, 95.0), 1),
                    y=round(625.0 + random.uniform(-75.0, 75.0), 1),
                    vx=round(random.uniform(-10.0, 10.0), 2),
                    vy=round(random.uniform(-10.0, 10.0), 2),
                )
            )
        for i in range(4):
            entities.append(
                WildlifeEntity(
                    id=f"rabbit_{i + 1}",
                    kind="rabbit",
                    x=round(930.0 + random.uniform(-130.0, 130.0), 1),
                    y=round(590.0 + random.uniform(-95.0, 95.0), 1),
                    vx=round(random.uniform(-16.0, 16.0), 2),
                    vy=round(random.uniform(-14.0, 14.0), 2),
                )
            )
        return entities

    def _compute_transport_for_being(self, being: Being, dist: float) -> tuple[str, float]:
        """Determina el medio de transporte desarrollado por la civilización y su multiplicador de velocidad."""
        civ = self.civilization
        sci = civ.science
        era = civ.era
        has_tools = int(being.inventory.get("herramientas", 0)) > 0

        if sci >= 220 or era in ("República del Saber", "Civilización Estelar", "Era Trascendente"):
            civ.transport_tier = "Dirigibles"
            if dist > 130.0:
                return "airship", 3.8
            if dist > 70.0:
                return "bicycle", 2.3
            return "foot", 1.0
        if sci >= 110 or era in ("Ciudad", "Metrópoli"):
            civ.transport_tier = "Transporte a Vapor"
            if dist > 115.0:
                return "steam", 3.1
            if dist > 65.0:
                return "bicycle", 2.3
            return "foot", 1.0
        if sci >= 45 or has_tools:
            civ.transport_tier = "Carros y Bicicletas"
            if dist > 90.0:
                return "bicycle", 2.3
            return "foot", 1.0
        if sci >= 15 or self.day >= 2 or any(w.kind == "horse" for w in civ.ecosystem.wildlife):
            civ.transport_tier = "Caballos"
            if dist > 80.0:
                return "horse", 1.85
            return "foot", 1.0
        civ.transport_tier = "A pie"
        return "foot", 1.0

    # ------------------------------------------------------------------
    # Ciclo de vida del bucle
    # ------------------------------------------------------------------
    def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._loop_task = asyncio.create_task(self._tick_loop())

    async def stop(self) -> None:
        self._running = False
        if self._loop_task:
            self._loop_task.cancel()
            try:
                await self._loop_task
            except asyncio.CancelledError:
                pass
            self._loop_task = None
        for task in list(self._bg_tasks):
            task.cancel()
        self._bg_tasks.clear()

    def _spawn_bg_task(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._bg_tasks.add(task)
        task.add_done_callback(self._bg_tasks.discard)

    # ------------------------------------------------------------------
    # Utilidades de civilización y tiempo
    # ------------------------------------------------------------------
    def format_time(self) -> str:
        h = int(self.hour) % 24
        m = int((self.hour - int(self.hour)) * 60) % 60
        return f"Día {self.day} · {h:02d}:{m:02d}"

    def _clock_str(self) -> str:
        h = int(self.hour) % 24
        m = int((self.hour - int(self.hour)) * 60) % 60
        return f"{h:02d}:{m:02d}"

    def _living_beings(self) -> List[Being]:
        return [b for b in self.beings.values() if b.alive]

    def _zone_by_id(self, zone_id: str) -> Zone:
        for z in self.zones:
            if z.id == zone_id:
                return z
        return self.zones[0]

    def _random_point_in_zone(self, zone_id: str, margin: float = 28.0) -> tuple[float, float]:
        z = self._zone_by_id(zone_id)
        half_w = max(12.0, z.w / 2.0 - margin)
        half_h = max(12.0, z.h / 2.0 - margin)
        x = _clamp(z.x + random.uniform(-half_w, half_w), 35.0, self.world_width - 35.0)
        y = _clamp(z.y + random.uniform(-half_h, half_h), 35.0, self.world_height - 35.0)
        return round(x, 1), round(y, 1)

    def _detect_zone(self, x: float, y: float) -> str:
        for z in self.zones:
            if abs(x - z.x) <= z.w / 2.0 and abs(y - z.y) <= z.h / 2.0:
                return z.id
        nearest = min(self.zones, key=lambda z: (x - z.x) ** 2 + (y - z.y) ** 2)
        return nearest.id

    def _has_building(self, kind: str) -> bool:
        return any(b.kind == kind and b.completed for b in self.civilization.buildings)

    def _count_buildings(self, *kinds: str) -> int:
        kind_set = set(kinds)
        return sum(1 for b in self.civilization.buildings if b.completed and b.kind in kind_set)

    def _law_mult(self, effect_type: str, per_law: float = 0.16) -> float:
        count = sum(1 for law in self.civilization.laws if law.effect_type == effect_type)
        return 1.0 + min(0.8, count * per_law)

    def _active_building(self) -> Optional[Building]:
        for b in self.civilization.buildings:
            if not b.completed:
                return b
        return None

    def _find_free_building_spot(self) -> tuple[float, float]:
        """Encuentra una ubicación despejada en el mapa (incluyendo zonas expandidas) para una nueva obra."""
        for _ in range(40):
            anchor = random.choice(self.zones)
            angle = random.uniform(0.0, math.tau)
            dist = random.uniform(75.0, 155.0)
            cx = round(_clamp(anchor.x + math.cos(angle) * dist, 75.0, self.world_width - 75.0), 1)
            cy = round(_clamp(anchor.y + math.sin(angle) * dist, 75.0, self.world_height - 75.0), 1)
            too_close_bld = any(math.hypot(cx - b.x, cy - b.y) < 72.0 for b in self.civilization.buildings)
            too_close_center = any(math.hypot(cx - z.x, cy - z.y) < 58.0 for z in self.zones)
            if not too_close_bld and not too_close_center:
                return cx, cy
        return (
            round(random.uniform(90.0, self.world_width - 90.0), 1),
            round(random.uniform(90.0, self.world_height - 90.0), 1),
        )

    def _complete_building(self, bld: Building, builder_name: str, builder: Optional[Being]) -> None:
        if bld.completed:
            return
        civ = self.civilization
        bld.completed = True
        bld.progress = 100.0
        bld.built_by = builder_name
        self._add_feed(
            f"🏗️ ¡{builder_name} completó la obra «{bld.name}» para {civ.name}!",
            kind="world",
            being_id=builder.id if builder else None,
        )
        if builder:
            self._add_memory(builder, f"Ayudó a terminar la construcción de {bld.name}.", kind="life")
        living = self._living_beings()
        for o in living:
            o.needs.mood = round(_clamp(o.needs.mood + 6.0), 1)
            if o.current_action == "build":
                self._next_decision_at[o.id] = min(self._next_decision_at.get(o.id, time.monotonic()), time.monotonic() + 1.0)
        if civ.active_goal and not civ.active_goal.completed and civ.active_goal.kind == "build":
            civ.active_goal.progress = 100.0
        self._ensure_next_building_planned()

    def _ensure_next_building_planned(self) -> None:
        if self._active_building() is not None:
            return
        existing_ids = {b.id for b in self.civilization.buildings}
        for bp in BUILDING_BLUEPRINTS:
            if bp["id"] not in existing_ids:
                new_b = Building(
                    id=bp["id"],
                    name=bp["name"],
                    kind=bp["kind"],
                    x=bp["x"],
                    y=bp["y"],
                    progress=0.0,
                    completed=False,
                    built_by="",
                )
                self.civilization.buildings.append(new_b)
                self._add_feed(f"📐 La civilización planifica construir: {new_b.name}.", kind="world")
                return

        # Más allá de los 6 planos iniciales: diseñar infinitas obras nuevas de forma autónoma
        now = time.monotonic()
        if (
            not self._planning_building
            and len(self.civilization.buildings) < 40
            and (now - self._last_building_plan_at) >= 12.0
        ):
            self._planning_building = True
            self._last_building_plan_at = now
            self._spawn_bg_task(self._plan_autonomous_building(self._generation))

    async def _plan_autonomous_building(self, gen: int) -> None:
        try:
            living = self._living_beings()
            preferred = [b for b in living if b.role in ("Constructor", "Artesano", "Consejero")]
            architect = random.choice(preferred) if preferred else (random.choice(living) if living else None)
            plan = await self.ai.propose_next_building(self.civilization, architect)
            if gen != self._generation or self._active_building() is not None:
                return
            bx, by = self._find_free_building_spot()
            new_b = Building(
                id=f"bld_{uuid.uuid4().hex[:8]}",
                name=plan["name"],
                kind=plan["kind"],
                x=bx,
                y=by,
                progress=0.0,
                completed=False,
                built_by="",
            )
            self.civilization.buildings.append(new_b)
            who = architect.name if architect else self.civilization.name
            self._add_feed(
                f"📐 {who} diseñó una nueva obra para {self.civilization.name}: «{new_b.name}» — {plan['reason']}",
                kind="world",
                being_id=architect.id if architect else None,
            )
            if architect and architect.alive:
                architect.thought = f"¡Comenzaremos a levantar {new_b.name}!"[:120]
                architect.speech = f"¡Nuevo proyecto: {new_b.name}!"
                architect.speech_ttl = 6.0
                self._add_memory(architect, f"Diseñó el plano de {new_b.name}.", kind="life")
        except Exception as exc:
            error_journal.record(source="simulation", message=f"Error planificando nueva obra autónoma: {exc}", exc=exc, level="warning")
        finally:
            self._planning_building = False

    def _world_summary(self) -> str:
        h = int(self.hour) % 24
        if 6 <= h < 12:
            period = "mañana"
        elif 12 <= h < 19:
            period = "tarde"
        elif 19 <= h < 22:
            period = "atardecer"
        else:
            period = "noche"
        weather_label = WEATHER_LABELS.get(self.weather, self.weather)
        alive_count = len(self._living_beings())
        return (
            f"Día {self.day}, {self._clock_str()} ({period}), estación: {self.civilization.season}, "
            f"clima: {weather_label}, habitantes vivos: {alive_count}, era: {self.civilization.era}"
        )

    def _add_feed(self, text: str, kind: str = "info", being_id: Optional[str] = None) -> FeedItem:
        item = FeedItem(
            id=uuid.uuid4().hex[:10],
            time=self.format_time(),
            text=text,
            kind=kind,
            being_id=being_id,
        )
        self.feed.insert(0, item)
        if len(self.feed) > 60:
            self.feed = self.feed[:60]
        return item

    def _add_memory(self, being: Being, text: str, kind: str = "life") -> None:
        being.memories.append(MemoryItem(time=self.format_time(), text=text, kind=kind))
        if len(being.memories) > 25:
            being.memories = being.memories[-25:]

    def _record_role_experience(self, being: Being, action: str) -> None:
        if being.role == "Guardia" or being.circumstances.origin == "Guardia del Ayuntamiento":
            being.role = "Guardia"
            return
        if action not in ACTION_TO_ROLE:
            return
        counts = self._action_counts.setdefault(being.id, {})
        counts[action] = counts.get(action, 0) + 1
        top_action = max(counts, key=counts.get)  # type: ignore[arg-type]
        if counts[top_action] >= 2:
            being.role = ACTION_TO_ROLE[top_action]

    # ------------------------------------------------------------------
    # Inicialización y creación de seres
    # ------------------------------------------------------------------
    def _init_starter_world(self) -> None:
        self.day = 1
        self.hour = 8.5
        self.weather = "sunny"
        self.paused = False
        self.speed = 1.0
        self.world_width = WORLD_WIDTH
        self.world_height = WORLD_HEIGHT
        self.zones = [z.model_copy() for z in ZONES]
        self.beings.clear()
        self.feed.clear()
        self.civilization = self._initial_civilization()
        self.plugin_engine.reload_from_list([])
        self._next_decision_at.clear()
        self._next_wander_at.clear()
        self._action_counts.clear()
        now = time.monotonic()
        self._last_natural_birth_at = now
        self._last_auto_expand_at = now - 45.0
        self._last_council_at = now - 75.0
        self._last_auto_research_at = now - 35.0
        self._last_auto_inspect_at = now - 40.0
        self._last_auto_plugin_at = now - 60.0
        self._last_world_cycle_at = now - 30.0
        self._thinking_since.clear()
        self._planning_building = False
        self._running_council = False
        self._discovering_breakthrough = False

        starter_roles = ["Erudito", "Comerciante", "Explorador", "Agricultor", "Constructor"]

        for idx, prof in enumerate(STARTER_PROFILES):
            zone_id = str(prof["zone"])
            x, y = self._random_point_in_zone(zone_id)
            tx, ty = self._random_point_in_zone(zone_id)
            bid = uuid.uuid4().hex[:8]
            needs_dict = dict(prof["needs"])  # type: ignore[arg-type]
            needs_dict.setdefault("health", 100.0)
            needs_dict.setdefault("knowledge", round(random.uniform(8.0, 22.0), 1))
            circ = BirthCircumstances(
                origin=str(prof["origin"]),
                birthplace=str(prof["birthplace"]),
                personality=str(prof["personality"]),
                ambition=str(prof["ambition"]),
                starting_story=str(prof["starting_story"]),
            )
            being = Being(
                id=bid,
                name=str(prof["name"]),
                age_days=round(random.uniform(3.0, 9.5), 1),
                life_stage="Joven",
                color=str(prof["color"]),
                hair_color=str(prof["hair_color"]),
                x=x,
                y=y,
                target_x=tx,
                target_y=ty,
                zone=zone_id,
                circumstances=circ,
                needs=Needs(**needs_dict),
                alive=True,
                is_sick=False,
                illness="",
                cause_of_death="",
                role=starter_roles[idx % len(starter_roles)],
                current_action="wander",
                action_label="Comenzando un nuevo día",
                thought=circ.starting_story[:115],
                speech="",
                speech_ttl=0.0,
                ai_thinking=False,
                ai_source="fallback",
            )
            being.life_stage = life_stage_for_age(being.age_days)
            self._add_memory(
                being,
                f"Nació en {circ.birthplace} ({circ.origin}). {circ.starting_story}",
                kind="birth",
            )
            self.beings[bid] = being
            self._next_decision_at[bid] = now + 1.5 + idx * 1.4
            self._next_wander_at[bid] = now + random.uniform(1.5, 3.5)

        self._add_feed(
            f"🌅 Nace el asentamiento {self.civilization.name}. Cinco habitantes inician su historia para sobrevivir y construir una civilización.",
            kind="world",
        )

    def spawn_being(self, req: CreateBeingRequest) -> Being:
        if len(self._living_beings()) >= MAX_LIVING_BEINGS:
            raise ValueError(f"Se alcanzó el máximo de {MAX_LIVING_BEINGS} habitantes vivos.")
        existing_names = {b.name.lower() for b in self.beings.values()}
        name = (req.name or "").strip()
        if not name:
            available = [n for n in NAME_POOL if n.lower() not in existing_names]
            name = random.choice(available) if available else f"Viajero {len(self.beings) + 1}"

        circ, zone_id = random_circumstances(
            origin=req.origin,
            birthplace=req.birthplace,
            personality=req.personality,
            ambition=req.ambition,
            starting_story=req.starting_story,
        )
        x, y = self._random_point_in_zone(zone_id)
        tx, ty = self._random_point_in_zone(zone_id)
        bid = uuid.uuid4().hex[:8]
        needs = initial_needs_for_origin(circ.origin)

        being = Being(
            id=bid,
            name=name,
            age_days=1.0,
            life_stage=life_stage_for_age(1.0),
            color=random.choice(OUTFIT_COLORS),
            hair_color=random.choice(HAIR_COLORS),
            x=x,
            y=y,
            target_x=tx,
            target_y=ty,
            zone=zone_id,
            circumstances=circ,
            needs=needs,
            alive=True,
            is_sick=False,
            illness="",
            cause_of_death="",
            role="Habitante",
            current_action="wander",
            action_label="Descubriendo el mundo",
            thought=f"Acabo de llegar a {circ.birthplace}. ¿Cómo ayudaré a crecer a {self.civilization.name}?",
            speech=f"¡Hola mundo! Soy {name}.",
            speech_ttl=6.0,
            ai_thinking=False,
            ai_source="fallback",
        )
        self._add_memory(
            being,
            f"Llegó a la vida en {circ.birthplace} ({circ.origin}). Meta: {circ.ambition}.",
            kind="birth",
        )
        self.beings[bid] = being
        now = time.monotonic()
        self._next_decision_at[bid] = now + random.uniform(1.5, 4.0)
        self._next_wander_at[bid] = now + random.uniform(1.5, 3.5)

        self._add_feed(
            f"✨ Nació {being.name} en {circ.birthplace} — {circ.origin}.",
            kind="birth",
            being_id=bid,
        )
        return being

    # ------------------------------------------------------------------
    # Bucle de simulación en tiempo real (~15 ticks/s)
    # ------------------------------------------------------------------
    async def _tick_loop(self) -> None:
        tick_interval = 1.0 / 15.0
        last_ts = time.monotonic()
        last_autosave_ts = last_ts

        while self._running:
            now = time.monotonic()
            dt = min(0.2, max(0.01, now - last_ts))
            last_ts = now

            try:
                self._step(dt, now)
                if now - last_autosave_ts >= 60.0:
                    last_autosave_ts = now
                    self.save_state(silent=True)
            except Exception as exc:
                print(f"[Vida IA 2D] Error en tick: {exc}")
                error_journal.record(source="simulation", message=f"Error en tick de simulación: {exc}", exc=exc)

            elapsed = time.monotonic() - now
            sleep_for = max(0.005, tick_interval - elapsed)
            await asyncio.sleep(sleep_for)

    def _step(self, dt: float, now: float) -> None:
        for being in self.beings.values():
            if being.speech_ttl > 0:
                being.speech_ttl = max(0.0, being.speech_ttl - dt)
                if being.speech_ttl == 0.0:
                    being.speech = ""

        self._prune_stale_visitors(now)
        for v in self.visitors.values():
            if v.chat_ttl > 0:
                v.chat_ttl = max(0.0, v.chat_ttl - dt)
                if v.chat_ttl == 0.0:
                    v.chat_text = ""
            if v.emote_ttl > 0:
                v.emote_ttl = max(0.0, v.emote_ttl - dt)
                if v.emote_ttl == 0.0:
                    v.emote = ""

        if (now - self._last_collectible_spawn_at) >= 20.0:
            self._ensure_collectibles_and_missions()

        if self.civilization.epic_event_ttl > 0.0:
            self.civilization.epic_event_ttl = max(0.0, round(self.civilization.epic_event_ttl - dt, 2))
            if self.civilization.epic_event_ttl == 0.0:
                self.civilization.active_epic_event = ""

        if self.paused:
            return

        sim_hours = (dt / 20.0) * self.speed
        self.hour += sim_hours
        if self.hour >= 24.0:
            finished_day = self.day
            self.hour -= 24.0
            self.day += 1
            self._publish_daily_newspaper(finished_day)
            self._spawn_daily_relic(self.day)
            new_season = SEASONS[((self.day - 1) // 3) % len(SEASONS)]
            if new_season != self.civilization.season:
                self.civilization.season = new_season
                self._add_feed(
                    f"🍃 Cambia la estación en {self.civilization.name}: comienza {new_season}.",
                    kind="world",
                )
            self._add_feed(f"🌅 Comienza el Día {self.day} ({self.civilization.season}) en {self.civilization.name}.", kind="world")
            if self.day % 5 == 0 and not self.civilization.active_epic_event:
                self.trigger_event(random.choice(["eclipse", "meteor", "merchant_ship"]))

        living = self._living_beings()
        # Asegurar que siempre haya una obra en marcha cuando existan materiales
        if living and self._active_building() is None and self.civilization.materials >= 15.0:
            self._ensure_next_building_planned()

        move_speed = 86.0 * max(0.5, min(3.2, self.speed))

        for b in living:
            # Watchdog: evitar que ningún habitante quede atascado en ai_thinking
            if b.ai_thinking:
                started = self._thinking_since.get(b.id)
                if started is None:
                    self._thinking_since[b.id] = now
                elif (now - started) >= 45.0:
                    b.ai_thinking = False
                    self._thinking_since.pop(b.id, None)
            else:
                self._thinking_since.pop(b.id, None)

            b.age_days = round(b.age_days + sim_hours / 24.0, 3)
            b.life_stage = life_stage_for_age(b.age_days)

            # Movimiento suave hacia (target_x, target_y) con movilidad evolutiva para distancias grandes
            dx = b.target_x - b.x
            dy = b.target_y - b.y
            dist = math.hypot(dx, dy)
            transport_kind, transport_mult = self._compute_transport_for_being(b, dist)
            b.transport = transport_kind
            map_scale = max(1.0, min(2.4, self.world_width / 1200.0))
            speed_factor = (0.65 if b.is_sick else 1.0) * transport_mult * map_scale
            if dist > 2.5:
                step_dist = min(dist, move_speed * speed_factor * dt)
                b.x = round(_clamp(b.x + (dx / dist) * step_dist, 30.0, self.world_width - 30.0), 1)
                b.y = round(_clamp(b.y + (dy / dist) * step_dist, 30.0, self.world_height - 30.0), 1)
            else:
                b.transport = "foot"
                if now >= self._next_wander_at.get(b.id, 0.0):
                    if b.current_action == "build" and self._active_building():
                        bld = self._active_building()
                        assert bld is not None
                        b.target_x = round(_clamp(bld.x + random.uniform(-24, 24), 35.0, self.world_width - 35.0), 1)
                        b.target_y = round(_clamp(bld.y + random.uniform(-24, 24), 35.0, self.world_height - 35.0), 1)
                    else:
                        wx, wy = self._random_point_in_zone(b.zone, margin=28.0)
                        b.target_x = wx
                        b.target_y = wy
                    self._next_wander_at[b.id] = now + random.uniform(1.6, 3.8) / max(0.75, min(2.0, self.speed))

            b.zone = self._detect_zone(b.x, b.y)

            # Necesidades, supervivencia, enfermedad, cultivo, ciencia, oficios y construcción
            self._update_needs_and_civ(b, sim_hours, living)

            # Verificar muerte por salud o vejez avanzada
            if b.alive:
                # Testamento generacional automático a partir de los 72 días
                if (
                    b.age_days >= 72.0
                    and not b.ai_thinking
                    and b.id not in self._testament_written
                    and not any(bk.author == b.name for bk in self.civilization.library_books)
                ):
                    self._testament_written.add(b.id)
                    self._spawn_bg_task(self.trigger_being_write_book(b.id))

                if b.needs.health <= 0.0:
                    cause = b.illness or ("Desnutrición" if b.needs.hunger < 12 else "Fallo de salud")
                    self._handle_death(b, cause)
                    continue
                elif b.age_days >= 85.0:
                    self._handle_death(b, "Vejez serena")
                    continue

            # Re-planificación inmediata cuando concluye su tarea actual (para que nunca se queden parados)
            if b.alive and not b.ai_thinking:
                finished_task = (
                    (b.current_action == "eat" and b.needs.hunger >= 90.0)
                    or (b.current_action == "rest" and b.needs.energy >= 92.0)
                    or (b.current_action == "heal" and not b.is_sick and b.needs.health >= 92.0)
                    or (b.current_action == "build" and self._active_building() is None)
                )
                if finished_task:
                    self._next_decision_at[b.id] = min(self._next_decision_at.get(b.id, now), now + 0.6)

            # Disparo escalonado y ágil de decisiones IA
            if b.alive and not b.ai_thinking and now >= self._next_decision_at.get(b.id, 0.0):
                using_llm = self.ai.provider != "fallback" and bool(self.ai.base_url) and self.ai.connected
                base_lo, base_hi = (16.0, 26.0) if using_llm else (8.5, 15.5)
                interval = random.uniform(base_lo, base_hi) / max(0.75, min(2.5, self.speed))
                self._next_decision_at[b.id] = now + interval
                self._spawn_bg_task(self._run_ai_decision(b.id, self._generation))

        # Contagio leve entre seres vivos muy cercanos
        living = self._living_beings()
        self._check_contagion(living, sim_hours)

        # Descubrimientos científicos (incluye avances infinitos) y evolución de era
        self._check_discoveries_and_era(living)

        # Seguimiento de Meta Colectiva y Consejo Autónomo
        self._update_active_goal_progress(living, now)
        self._maybe_convene_council(living, now)

        # Ciclo autónomo de clima, festivales ciudadanos y viajeros
        self._maybe_natural_world_cycle(living, now)

        # Nacimientos naturales si hay estabilidad + pareja con afinidad
        self._maybe_natural_birth(living, now)

        # Diálogos espontáneos entre dos muñequitos vivos cercanos
        dialogue_cd = 22.0 / max(0.75, min(2.2, self.speed))
        if len(living) >= 2 and (now - self._last_dialogue_at) >= dialogue_cd:
            self._maybe_trigger_dialogue(living, now)

        # Investigación web, lectura del Libro del Universo y creación autónoma de plugins
        self._maybe_trigger_autonomous_research_and_evolution(living, now)

        # Ejecutar plugins sandboxed activos (~cada 3s) con auto-rollback ante fallos
        self.plugin_engine.run_active_plugins(self, sim_hours, now)

        # Ecosistema vivo: fauna, estaciones, leña invernal y reforestación
        self._update_ecosystem_and_wildlife(dt, sim_hours, living)
        self._update_visitor_and_guards(dt, living)

        # Facciones, comercio/caridad autónoma y votaciones democráticas
        self._assign_and_sync_factions(living)
        self._maybe_trade_and_charity(living, now)
        vote_cd = 160.0 / max(0.75, min(2.2, self.speed))
        if len(living) >= 3 and (now - self._last_vote_at) >= vote_cd:
            self._last_vote_at = now
            self._spawn_bg_task(self.hold_faction_vote())

        # Expansión autónoma de fronteras del mapa cuando hay abundancia de materiales
        expand_cd = 95.0 / max(0.75, min(2.0, self.speed))
        if (
            living
            and self.civilization.materials >= 32.0
            and len(self.zones) < 60
            and (now - self._last_auto_expand_at) >= expand_cd
        ):
            self._last_auto_expand_at = now
            self._spawn_bg_task(self.expand_map_with_new_zone())

    def _update_needs_and_civ(self, b: Being, sim_hours: float, living: List[Being]) -> None:
        n = b.needs
        civ = self.civilization

        # Decaimiento base
        n.hunger -= 1.30 * sim_hours
        n.energy -= (1.15 if (self.hour >= 22 or self.hour < 6) else 0.85) * sim_hours
        n.social -= 0.65 * sim_hours

        # Efectos del clima
        if self.weather == "storm":
            n.mood -= 0.7 * sim_hours
        elif self.weather == "festival":
            n.mood += 1.2 * sim_hours
            n.social += 0.6 * sim_hours
        elif self.weather == "abundance":
            n.wealth += 0.7 * sim_hours

        # --- Acciones y zonas (incluye zonas fronterizas personalizadas por tipo) ---
        cur_zone = self._zone_by_id(b.zone)
        ztype = cur_zone.type

        # 1. Taberna / Comer (hornea trigo -> pan; consume pan personal primero, luego comida común)
        if ztype == "food":
            if b.inventory.get("trigo", 0) >= 1 and random.random() < 0.25 * sim_hours:
                b.inventory["trigo"] = max(0, b.inventory.get("trigo", 0) - 1)
                b.inventory["pan"] = min(15, b.inventory.get("pan", 0) + 1)
            if b.current_action == "eat" or n.hunger < 55:
                if b.inventory.get("pan", 0) >= 1 and n.hunger < 70:
                    b.inventory["pan"] = max(0, b.inventory.get("pan", 0) - 1)
                    n.hunger += 24.0
                    n.mood += 3.0
                elif civ.food > 0.2:
                    consumed = min(civ.food, 3.0 * sim_hours)
                    civ.food = round(max(0.0, civ.food - consumed), 2)
                    n.hunger += 16.0 * sim_hours
                    n.mood += 1.5 * sim_hours
                    n.wealth -= 0.8 * sim_hours
                else:
                    # No hay comida en la reserva común
                    n.mood -= 1.0 * sim_hours
            else:
                n.mood += 0.8 * sim_hours

        # 2. Campos de Cultivo / Cultivar comida y cosechar trigo
        elif ztype == "farm":
            farm_bonus = 1.0
            if self._has_building("granary"):
                farm_bonus += 0.35
            if self._has_building("farm_plot"):
                farm_bonus += 0.30
            farm_bonus += 0.25 * self._count_buildings("windmill", "aqueduct", "garden")
            if "Agricultura organizada" in civ.discoveries:
                farm_bonus += 0.25
            if b.inventory.get("herramientas", 0) >= 1:
                farm_bonus += 0.20
            if civ.season == "Primavera":
                farm_bonus *= 1.30
            elif civ.season == "Otoño":
                farm_bonus *= 1.15
            elif civ.season == "Invierno":
                farm_bonus *= 0.25 if self._has_building("garden") else 0.05
            farm_bonus *= civ.world_rules.food_yield_mult * self._law_mult("food_bonus")
            rate = (7.8 if b.current_action == "farm" else 3.2) * farm_bonus
            civ.food = round(min(500.0, civ.food + rate * sim_hours), 2)
            n.energy -= 0.85 * sim_hours
            n.wealth += 1.6 * sim_hours
            if b.current_action == "farm" and civ.season != "Invierno":
                if random.random() < 0.09 * sim_hours:
                    civ.crops_planted = min(60, civ.crops_planted + 1)
                if random.random() < 0.16 * sim_hours:
                    b.inventory["trigo"] = min(15, b.inventory.get("trigo", 0) + 1)

        # 3. Cabañas / Descanso y curación
        elif ztype == "rest":
            rate = 16.5 if b.current_action in ("rest", "heal") else 6.8
            n.energy += rate * sim_hours
            n.mood += 0.9 * sim_hours
            heal_mult = (
                (1.8 if self._has_building("infirmary") else 1.0)
                + 0.35 * self._count_buildings("clinic")
            ) * civ.world_rules.heal_rate_mult * self._law_mult("health_bonus")
            if "Medicina herbal" in civ.discoveries:
                heal_mult += 0.5
            n.health += (6.8 if b.current_action == "heal" else 2.6) * heal_mult * sim_hours

        # 4. Mercado y Taller / Recolectar materiales, forjar herramientas y riqueza
        elif ztype == "work":
            mat_mult = (1.0 + 0.25 * self._count_buildings("workshop", "clocktower")) * self._law_mult("materials_bonus")
            is_working = b.current_action in ("work", "craft")
            mat_rate = (7.2 if b.current_action == "craft" else (6.5 if b.current_action == "work" else 2.2)) * mat_mult
            civ.materials = round(min(500.0, civ.materials + mat_rate * sim_hours), 2)
            n.wealth += (12.0 if b.current_action == "craft" else (10.0 if b.current_action == "work" else 3.5)) * sim_hours
            if b.current_action == "craft":
                n.knowledge += 2.2 * sim_hours
                civ.science = round(civ.science + 1.4 * sim_hours, 2)
                if b.inventory.get("madera", 0) >= 1 and random.random() < 0.20 * sim_hours:
                    b.inventory["madera"] = max(0, b.inventory.get("madera", 0) - 1)
                    b.inventory["herramientas"] = min(6, b.inventory.get("herramientas", 0) + 1)
            elif b.current_action == "work" and random.random() < 0.15 * sim_hours:
                b.inventory["madera"] = min(15, b.inventory.get("madera", 0) + 1)
                civ.ecosystem.firewood = round(min(120.0, civ.ecosystem.firewood + 1.2), 2)
            if is_working:
                n.energy -= 1.15 * sim_hours

        # 5. Plaza Central / Socializar, Cultura y Gobierno
        elif ztype == "social":
            others = sum(1 for o in living if o.id != b.id and o.zone == b.zone)
            mood_mult = (1.0 + 0.22 * self._count_buildings("theater", "monument")) * self._law_mult("mood_bonus")
            rate = (11.0 if b.current_action in ("socialize", "celebrate") else 4.8) + others * 2.0
            n.social += rate * sim_hours
            n.mood += (3.8 if b.current_action == "celebrate" else 1.6) * mood_mult * sim_hours

        # 6. Bosque y Lago / Explorar, hierbas curativas, madera y reforestación
        elif ztype == "nature":
            n.mood += (10.5 if b.current_action == "explore" else 4.5) * sim_hours
            n.energy += 1.0 * sim_hours
            if b.current_action == "heal" or b.is_sick:
                herb_mult = (1.6 if "Medicina herbal" in civ.discoveries else 1.0) * civ.world_rules.heal_rate_mult * self._law_mult("health_bonus")
                n.health += 5.5 * herb_mult * sim_hours
                if random.random() < 0.18 * sim_hours:
                    b.inventory["hierbas"] = min(10, b.inventory.get("hierbas", 0) + 1)
            if b.current_action in ("work", "explore"):
                civ.materials = round(min(500.0, civ.materials + (5.2 if b.current_action == "work" else 1.8) * sim_hours), 2)
                if b.current_action == "work" and random.random() < 0.16 * sim_hours:
                    b.inventory["madera"] = min(15, b.inventory.get("madera", 0) + 1)
                    firewood_gain = 2.4 if civ.season == "Otoño" else 1.6
                    civ.ecosystem.firewood = round(min(120.0, civ.ecosystem.firewood + firewood_gain), 2)
                    if civ.ecosystem.trees > 2 and random.random() < 0.45:
                        civ.ecosystem.trees -= 1
                elif b.current_action == "explore" and random.random() < 0.12 * sim_hours:
                    b.inventory["hierbas"] = min(10, b.inventory.get("hierbas", 0) + 1)
            # Reforestación activa por Guardianes del Bosque o exploradores
            if civ.ecosystem.trees < civ.ecosystem.max_trees:
                reforest_chance = 0.08 if b.faction == "Guardianes del Bosque" else 0.025
                if random.random() < reforest_chance * sim_hours:
                    civ.ecosystem.trees = min(civ.ecosystem.max_trees, civ.ecosystem.trees + 1)

        # 7. Biblioteca y Zonas de Conocimiento / Estudiar, Enseñar, Ciencia y Libros Ancestrales
        elif ztype == "knowledge":
            sci_mult = (
                (1.45 if self._has_building("school") else 1.0)
                + 0.30 * self._count_buildings("observatory", "academy")
            ) * civ.world_rules.science_rate_mult * self._law_mult("science_bonus")
            if "Escritura y leyes" in civ.discoveries:
                sci_mult += 0.25
            know_rate = (9.5 if b.current_action in ("study", "teach") else 3.2) * sci_mult
            n.knowledge += know_rate * sim_hours
            civ.science = round(civ.science + (6.0 if b.current_action in ("study", "teach") else 1.6) * sci_mult * sim_hours, 2)
            n.mood += 4.2 * sim_hours
            if b.current_action in ("study", "teach") and civ.library_books:
                self._maybe_read_ancestral_book(b)

        # --- Acciones autónomas colaborativas (enseñar, celebrar, gobernar) ---
        if b.current_action == "teach":
            sci_mult = civ.world_rules.science_rate_mult * self._law_mult("science_bonus")
            civ.science = round(civ.science + 2.8 * sci_mult * sim_hours, 2)
            n.social += 4.0 * sim_hours
            for other in living:
                if other.id != b.id and math.hypot(other.x - b.x, other.y - b.y) < 130.0:
                    other.needs.knowledge = round(_clamp(other.needs.knowledge + 6.5 * sim_hours), 1)
                    other.needs.mood = round(_clamp(other.needs.mood + 1.5 * sim_hours), 1)
        elif b.current_action == "celebrate":
            for other in living:
                if other.zone == b.zone:
                    other.needs.mood = round(_clamp(other.needs.mood + 3.2 * sim_hours), 1)
                    other.needs.social = round(_clamp(other.needs.social + 2.4 * sim_hours), 1)
        elif b.current_action == "govern":
            n.social += 3.5 * sim_hours
            civ.science = round(civ.science + 1.5 * sim_hours, 2)
            active_for_gov = self._active_building()
            if active_for_gov and civ.materials > 1.0:
                active_for_gov.progress = round(min(100.0, active_for_gov.progress + 2.2 * sim_hours), 1)
                if active_for_gov.progress >= 100.0 and not active_for_gov.completed:
                    self._complete_building(active_for_gov, b.name, b)

        # --- Construcción de estructuras activas ---
        active_bld = self._active_building()
        if b.current_action == "build" and active_bld and civ.materials > 0.3:
            dist_to_bld = math.hypot(b.x - active_bld.x, b.y - active_bld.y)
            if dist_to_bld < 165.0 or ztype in ("social", "work"):
                build_mult = (
                    (1.35 if "Arquitectura en piedra" in civ.discoveries else 1.0)
                    + 0.2 * self._count_buildings("clocktower", "workshop")
                    + (0.20 if b.inventory.get("herramientas", 0) >= 1 else 0.0)
                ) * civ.world_rules.build_speed_mult * self._law_mult("build_bonus")
                mat_cost = min(civ.materials, 3.0 * sim_hours)
                civ.materials = round(max(0.0, civ.materials - mat_cost), 2)
                active_bld.progress = round(min(100.0, active_bld.progress + 12.5 * build_mult * sim_hours), 1)
                n.energy -= 0.95 * sim_hours
                n.mood += 1.4 * sim_hours
                if active_bld.progress >= 100.0 and not active_bld.completed:
                    self._complete_building(active_bld, b.name, b)

        # --- Salud, Desnutrición, Enfermedad y Curación ---
        sick_chance_mult = civ.world_rules.sickness_chance_mult
        if n.hunger < 15.0:
            starvation_drain = 4.8 if civ.food <= 0.1 else 2.4
            n.health -= starvation_drain * sim_hours
            if not b.is_sick and random.random() < 0.08 * sick_chance_mult * sim_hours:
                self._infect_being(b, "Desnutrición")

        if n.energy < 15.0 and not b.is_sick and random.random() < 0.07 * sick_chance_mult * sim_hours:
            self._infect_being(b, "Agotamiento")

        if self.weather in ("storm", "rain") and b.zone not in ("homes", "tavern", "library"):
            if not b.is_sick and random.random() < (0.045 if self.weather == "storm" else 0.015) * sick_chance_mult * sim_hours:
                self._infect_being(b, random.choice(["Resfrío", "Fiebre"]))

        if b.is_sick:
            # Usar hierbas del inventario propio para acelerar la recuperación
            if b.inventory.get("hierbas", 0) >= 1 and n.health < 85.0:
                b.inventory["hierbas"] -= 1
                n.health = min(100.0, n.health + 12.0)
            sick_drain = 3.2
            if self._has_building("infirmary"):
                sick_drain *= 0.6
            if "Medicina herbal" in civ.discoveries:
                sick_drain *= 0.75
            n.health -= sick_drain * sim_hours
            n.mood -= 1.2 * sim_hours

            # Curación si descansa/se cura y recupera salud
            if b.zone in ("homes", "forest") or b.current_action == "heal":
                cure_chance = (
                    0.14
                    * sim_hours
                    * (1.7 if self._has_building("infirmary") else 1.0)
                    * civ.world_rules.heal_rate_mult
                )
                if n.health >= 80.0 and random.random() < cure_chance:
                    old_ill = b.illness
                    b.is_sick = False
                    b.illness = ""
                    self._add_memory(b, f"Logró recuperarse de {old_ill.lower()}.", kind="life")
                    self._add_feed(f"💚 {b.name} se recuperó de {old_ill.lower()}.", kind="info", being_id=b.id)
        else:
            # Regeneración suave si está bien alimentado y descansado
            if n.hunger > 55 and n.energy > 50:
                n.health += 1.4 * sim_hours

        # Penalización al ánimo por necesidades críticas
        if n.hunger < 20 or n.energy < 20 or n.health < 40:
            n.mood -= 2.2 * sim_hours
        elif n.hunger > 65 and n.energy > 65 and n.social > 55 and not b.is_sick:
            n.mood += 0.6 * sim_hours

        n.hunger = round(_clamp(n.hunger), 1)
        n.energy = round(_clamp(n.energy), 1)
        n.mood = round(_clamp(n.mood), 1)
        n.social = round(_clamp(n.social), 1)
        n.wealth = round(_clamp(n.wealth), 1)
        n.health = round(_clamp(n.health), 1)
        n.knowledge = round(_clamp(n.knowledge), 1)

    def _infect_being(self, b: Being, illness: str) -> None:
        if not b.alive or b.is_sick:
            return
        b.is_sick = True
        b.illness = illness
        b.speech = f"Uf… creo que tengo {illness.lower()}."
        b.speech_ttl = 5.5
        self._add_memory(b, f"Enfermó de {illness.lower()}.", kind="event")
        self._add_feed(f"🤒 {b.name} ha contraído {illness.lower()}.", kind="event", being_id=b.id)

    def _check_contagion(self, living: List[Being], sim_hours: float) -> None:
        sick_beings = [b for b in living if b.is_sick and b.illness in ("Resfrío", "Fiebre")]
        if not sick_beings:
            return
        mult = self.civilization.world_rules.sickness_chance_mult
        for s in sick_beings:
            for other in living:
                if other.id == s.id or other.is_sick:
                    continue
                if math.hypot(s.x - other.x, s.y - other.y) < 55.0:
                    if random.random() < 0.03 * mult * sim_hours:
                        self._infect_being(other, s.illness)

    def _handle_death(self, b: Being, cause: str) -> None:
        b.alive = False
        b.is_sick = False
        b.needs.health = 0.0
        b.cause_of_death = cause
        b.ai_thinking = False
        b.current_action = "rest"
        b.action_label = f"Fallecido ({cause})"
        b.thought = f"Su historia llegó a su fin ({cause})."
        b.speech = ""
        b.speech_ttl = 0.0

        self.civilization.deceased.append(
            {
                "name": b.name,
                "age_days": round(b.age_days, 1),
                "cause_of_death": cause,
                "time": self.format_time(),
                "origin": b.circumstances.origin,
            }
        )
        self._add_feed(
            f"🕯️ {b.name} falleció a los {b.age_days:.1f} días ({cause}). El pueblo guarda silencio en su memoria.",
            kind="event",
            being_id=b.id,
        )

        # Duelo en los habitantes vivos que lo conocían
        for other in self._living_beings():
            rel = other.relationships.get(b.id)
            if rel and rel.affinity > 0:
                other.needs.mood = round(_clamp(other.needs.mood - 15.0), 1)
                self._add_memory(other, f"Lloró la partida de su amigo {b.name} ({cause}).", kind="event")
            else:
                other.needs.mood = round(_clamp(other.needs.mood - 6.0), 1)
                self._add_memory(other, f"Sintió tristeza por la muerte de {b.name} ({cause}).", kind="event")

    def _check_discoveries_and_era(self, living: List[Being]) -> None:
        civ = self.civilization
        for threshold, name in DISCOVERY_MILESTONES:
            if civ.science >= threshold and name not in civ.discoveries:
                civ.discoveries.append(name)
                self._add_feed(
                    f"🔬 ¡Gran descubrimiento en {civ.name}: «{name}»!",
                    kind="world",
                )
                for b in living:
                    b.needs.mood = round(_clamp(b.needs.mood + 7.0), 1)
                    self._add_memory(b, f"Celebró el descubrimiento de {name}.", kind="event")
                if civ.active_goal and not civ.active_goal.completed and civ.active_goal.kind == "science":
                    civ.active_goal.progress = 100.0

        # Descubrimientos abiertos infinitos más allá de los hitos iniciales (cada +180 de ciencia)
        base_milestone_count = len(DISCOVERY_MILESTONES)
        extra_done = max(0, len(civ.discoveries) - base_milestone_count)
        next_open_threshold = 1200.0 + extra_done * 180.0
        if (
            living
            and len(civ.discoveries) >= base_milestone_count
            and civ.science >= next_open_threshold
            and not self._discovering_breakthrough
        ):
            self._discovering_breakthrough = True
            self._spawn_bg_task(self._run_open_breakthrough(self._generation))

        completed_count = sum(1 for b in civ.buildings if b.completed)
        disc_count = len(civ.discoveries)
        zones_count = len(self.zones)
        laws_count = len(civ.laws)

        new_era = "Asentamiento"
        if completed_count >= 14 and disc_count >= 11 and zones_count >= 12:
            new_era = "Era Trascendente"
        elif completed_count >= 11 and disc_count >= 9 and zones_count >= 10:
            new_era = "Civilización Estelar"
        elif completed_count >= 9 and disc_count >= 7 and laws_count >= 3:
            new_era = "República del Saber"
        elif completed_count >= 7 and disc_count >= 5:
            new_era = "Metrópoli"
        elif completed_count >= 5 and disc_count >= 4:
            new_era = "Ciudad"
        elif completed_count >= 3 and disc_count >= 2:
            new_era = "Pueblo"
        elif completed_count >= 1 or disc_count >= 1:
            new_era = "Aldea"

        if new_era != civ.era:
            civ.era = new_era
            civ.autonomy_level = max(civ.autonomy_level, 1 + len(civ.completed_goals) // 2)
            self._add_feed(
                f"🏛️ ¡{civ.name} ha evolucionado a la era de «{new_era}»!",
                kind="world",
            )
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 10.0), 1)
                self._add_memory(b, f"Presenció cómo {civ.name} alcanzó la era de {new_era}.", kind="event")

    async def _run_open_breakthrough(self, gen: int) -> None:
        try:
            living = self._living_beings()
            scholar = max(living, key=lambda b: b.needs.knowledge) if living else None
            disc_name = await self.ai.invent_scientific_breakthrough(scholar, self.civilization)
            if gen != self._generation or not disc_name:
                return
            if disc_name not in self.civilization.discoveries:
                self.civilization.discoveries.append(disc_name)
                who = scholar.name if scholar else self.civilization.name
                self._add_feed(
                    f"🌌 ¡Avance histórico de {who}: «{disc_name}»!",
                    kind="world",
                    being_id=scholar.id if scholar else None,
                )
                if scholar and scholar.alive:
                    scholar.speech = f"¡Descubrimos {disc_name}!"
                    scholar.speech_ttl = 7.0
                for b in living:
                    b.needs.mood = round(_clamp(b.needs.mood + 8.0), 1)
                    self._add_memory(b, f"Celebró el avance científico «{disc_name}».", kind="event")
                if self.civilization.active_goal and not self.civilization.active_goal.completed and self.civilization.active_goal.kind == "science":
                    self.civilization.active_goal.progress = 100.0
        except Exception as exc:
            error_journal.record(source="simulation", message=f"Error generando descubrimiento abierto: {exc}", exc=exc, level="warning")
        finally:
            self._discovering_breakthrough = False

    # ------------------------------------------------------------------
    # Consejo Autónomo, Metas Colectivas, Leyes y Ciclo Dinámico del Mundo
    # ------------------------------------------------------------------
    def _update_active_goal_progress(self, living: List[Being], now: float) -> None:
        civ = self.civilization
        goal = civ.active_goal
        if not goal or goal.completed:
            return

        if goal.kind == "build":
            active_bld = self._active_building()
            if active_bld:
                goal.progress = max(goal.progress, round(active_bld.progress, 1))
        elif goal.kind == "food":
            goal.progress = round(_clamp((civ.food / max(1.0, goal.target_value)) * 100.0), 1)
        elif goal.kind == "materials":
            goal.progress = round(_clamp((civ.materials / max(1.0, goal.target_value)) * 100.0), 1)
        elif goal.kind == "science":
            goal.progress = round(_clamp((civ.science / max(1.0, goal.target_value)) * 100.0), 1)
        elif goal.kind == "expand":
            goal.progress = round(_clamp((len(self.zones) / max(1.0, goal.target_value)) * 100.0), 1)
        elif goal.kind == "invention":
            goal.progress = round(_clamp((len(civ.inventions) / max(1.0, goal.target_value)) * 100.0), 1)
        elif goal.kind == "plugin":
            goal.progress = round(_clamp((len(civ.plugins) / max(1.0, goal.target_value)) * 100.0), 1)
        elif goal.kind == "festival":
            avg_mood = sum(b.needs.mood for b in living) / max(1, len(living))
            if self.weather == "festival" or avg_mood >= 82.0:
                goal.progress = min(100.0, round(goal.progress + 1.4, 1))
            else:
                goal.progress = max(goal.progress, round(_clamp((avg_mood / 82.0) * 85.0), 1))

        if goal.progress >= 100.0 and not goal.completed:
            goal.completed = True
            goal.progress = 100.0
            goal.completed_at = self.format_time()
            civ.completed_goals.insert(0, goal.model_copy())
            if len(civ.completed_goals) > 20:
                civ.completed_goals = civ.completed_goals[:20]
            civ.autonomy_level = 1 + len(civ.completed_goals)
            self._add_feed(
                f"🏆 ¡Meta colectiva cumplida en {civ.name}: «{goal.title}»! (Autonomía Nv.{civ.autonomy_level})",
                kind="world",
            )
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 9.0), 1)
                self._add_memory(b, f"Celebró haber completado la meta colectiva «{goal.title}».", kind="event")
            # Preparar próximo consejo pronto para que nunca pierdan impulso
            self._last_council_at = min(self._last_council_at, now - 75.0)

    def _maybe_convene_council(self, living: List[Being], now: float) -> None:
        if not living or self._running_council:
            return
        need_new_goal = self.civilization.active_goal is None or self.civilization.active_goal.completed
        council_cd = (25.0 if need_new_goal else 130.0) / max(0.75, min(2.2, self.speed))
        if (now - self._last_council_at) < council_cd:
            return
        self._last_council_at = now
        self._running_council = True
        self._spawn_bg_task(self.convene_autonomous_council(self._generation))

    async def convene_autonomous_council(self, gen: Optional[int] = None) -> Dict[str, Any]:
        target_gen = self._generation if gen is None else gen
        try:
            living = self._living_beings()
            if not living or target_gen != self._generation:
                return {"ok": False, "message": "No hay habitantes vivos para el consejo."}

            leaders = sorted(living, key=lambda b: b.needs.knowledge + b.age_days * 2.5, reverse=True)[:4]
            outcome = await self.ai.hold_council_session(leaders, self.civilization, self.zones)
            if target_gen != self._generation:
                return {"ok": False, "message": "Generación reiniciada."}

            civ = self.civilization
            civ.council_count += 1
            gkind = outcome["goal_kind"]

            if gkind == "food":
                target_val = round(min(480.0, max(85.0, civ.food + 35.0)), 1)
            elif gkind == "materials":
                target_val = round(min(480.0, max(70.0, civ.materials + 35.0)), 1)
            elif gkind == "science":
                target_val = round(civ.science + 45.0, 1)
            elif gkind == "expand":
                target_val = float(min(22, len(self.zones) + 1))
            elif gkind == "invention":
                target_val = float(len(civ.inventions) + 1)
            elif gkind == "plugin":
                target_val = float(len(civ.plugins) + 1)
            else:
                target_val = 100.0

            spokesperson = leaders[0]
            new_goal = CivGoal(
                id=f"goal_{uuid.uuid4().hex[:8]}",
                title=outcome["goal_title"],
                description=outcome["goal_description"],
                kind=gkind,
                target_value=target_val,
                progress=0.0,
                completed=False,
                proposed_by=spokesperson.name,
                created_at=self.format_time(),
            )
            civ.active_goal = new_goal

            if gkind == "build" and self._active_building() is None:
                self._ensure_next_building_planned()
            elif gkind == "festival":
                self.trigger_event("festival", f"🎉 ¡{spokesperson.name} y el Consejo convocan un Festival comunitario en {civ.name}!")
            elif gkind == "expand" and self.civilization.materials >= 20.0 and len(self.zones) < 60:
                self._spawn_bg_task(self.expand_map_with_new_zone(being_id=spokesperson.id))
            elif gkind == "invention" and civ.web_research_enabled and not spokesperson.ai_thinking:
                self._spawn_bg_task(self.trigger_being_research(spokesperson.id, None))
            elif gkind == "plugin" and civ.self_evolution_enabled and not spokesperson.ai_thinking:
                self._spawn_bg_task(self.trigger_being_create_plugin(spokesperson.id))

            enacted_law: Optional[CivLaw] = None
            if outcome.get("enact_law") and outcome.get("law_title"):
                enacted_law = CivLaw(
                    id=f"law_{uuid.uuid4().hex[:8]}",
                    title=outcome["law_title"],
                    description=outcome["law_description"],
                    effect_type=outcome["law_effect"],
                    author=spokesperson.name,
                    enacted_at=self.format_time(),
                )
                civ.laws.insert(0, enacted_law)
                if len(civ.laws) > 12:
                    civ.laws = civ.laws[:12]
                self._add_feed(
                    f"⚖️ Nueva ley autónoma en {civ.name}: «{enacted_law.title}» — {enacted_law.description}",
                    kind="world",
                    being_id=spokesperson.id,
                )

            spokesperson.speech = outcome["decree"][:90]
            spokesperson.speech_ttl = 7.5
            spokesperson.thought = f"Nuestro nuevo rumbo colectivo: {new_goal.title}."[:120]
            self._add_feed(
                f"🏛️ Consejo #{civ.council_count} ({spokesperson.name}): «{new_goal.title}» — {new_goal.description}",
                kind="world",
                being_id=spokesperson.id,
            )
            for leader in leaders:
                self._add_memory(leader, f"Participó en el Consejo #{civ.council_count} y acordó «{new_goal.title}».", kind="life")
                # Motivar a los ciudadanos a re-evaluar acciones alineadas con la nueva meta
                self._next_decision_at[leader.id] = min(self._next_decision_at.get(leader.id, time.monotonic()), time.monotonic() + 2.5)

            return {
                "ok": True,
                "goal": new_goal.model_dump(),
                "law": enacted_law.model_dump() if enacted_law else None,
            }
        except Exception as exc:
            error_journal.record(source="simulation", message=f"Error en consejo autónomo: {exc}", exc=exc, level="warning")
            return {"ok": False, "message": str(exc)}
        finally:
            self._running_council = False

    def _maybe_natural_world_cycle(self, living: List[Being], now: float) -> None:
        if not living:
            return
        cycle_cd = 105.0 / max(0.75, min(2.2, self.speed))
        if (now - self._last_world_cycle_at) < cycle_cd:
            return
        self._last_world_cycle_at = now

        # Si hay pocos habitantes vivos, un viajero curioso puede llegar por su cuenta al asentamiento
        if len(living) < 6 and self.civilization.food >= 28.0 and random.random() < 0.45:
            newcomer = self.spawn_being(CreateBeingRequest())
            newcomer.speech = f"¡Escuché hablar de {self.civilization.name} y vine a sumar!"
            newcomer.speech_ttl = 7.0
            self._add_feed(
                f"🧭 Un viajero autónomo ({newcomer.name}) llegó atraído por la reputación de {self.civilization.name}.",
                kind="birth",
                being_id=newcomer.id,
            )
            return

        # Transiciones climáticas y celebraciones espontáneas según la estación
        season = self.civilization.season
        roll = random.random()
        if self.weather in ("storm", "plague"):
            self.trigger_event("sunny", f"☀️ El cielo vuelve a despejarse sobre {self.civilization.name}.")
        elif self.weather == "festival":
            self.trigger_event("sunny", f"🌤️ Tras la fiesta, {self.civilization.name} retoma sus proyectos con entusiasmo.")
        elif season == "Primavera":
            if roll < 0.35:
                self.trigger_event("rain", "🌧️ Lluvia primaveral suave riega los campos de cultivo.")
            elif roll < 0.62 and self.civilization.food >= 45.0:
                self.trigger_event("harvest", "🌱 ¡Brote primaveral! Los cultivos florecen con fuerza.")
            else:
                self.trigger_event("sunny")
        elif season == "Verano":
            if roll < 0.35 and self.civilization.food >= 50.0:
                self.trigger_event("festival", f"🎉 Los habitantes organizan un festival de verano en {self.civilization.name}!")
            elif roll < 0.55:
                self.trigger_event("abundance", "🌟 Un día radiante de verano trae abundancia al taller y al granero.")
            elif roll < 0.72:
                self.trigger_event("storm", "⛈️ Breve tormenta de verano refresca el valle.")
            else:
                self.trigger_event("sunny")
        elif season == "Otoño":
            if roll < 0.48:
                self.trigger_event("harvest", "🌾 ¡Gran cosecha de otoño! Los agricultores celebran el fruto del año.")
            elif roll < 0.78:
                self.trigger_event("rain", "🌧️ Brisa y llovizna otoñal sobre los tejados.")
            else:
                self.trigger_event("sunny")
        else:  # Invierno
            if roll < 0.32:
                self.trigger_event("storm", "❄️ Viento frío y tormenta invernal invitan a reunirse bajo techo.")
            elif roll < 0.60:
                self.trigger_event("abundance", "🔥 Solidaridad invernal: el pueblo comparte leña y provisiones.")
            else:
                self.trigger_event("sunny", "☀️ Sol despejado de invierno ilumina el valle.")

    def _maybe_natural_birth(self, living: List[Being], now: float) -> None:
        houses_done = self._count_buildings("houses")
        custom_zones = sum(1 for z in self.zones if z.is_custom)
        max_pop = min(26, 10 + houses_done * 3 + custom_zones)
        if len(living) >= max_pop or len(living) < 2:
            return
        birth_cd = 95.0 / max(0.75, min(2.2, self.speed))
        if (now - self._last_natural_birth_at) < birth_cd:
            return
        min_food = 32.0 if self._has_building("houses") else 45.0
        if self.civilization.food < min_food:
            return

        # Buscar una pareja con vínculo positivo y buena salud que pueda decidir si tener un hijo
        candidates: List[tuple[Being, Being, int]] = []
        for i in range(len(living)):
            a = living[i]
            if a.is_sick or a.needs.health < 60 or a.age_days < 3.0:
                continue
            for j in range(i + 1, len(living)):
                b = living[j]
                if b.is_sick or b.needs.health < 60 or b.age_days < 3.0:
                    continue
                rel = a.relationships.get(b.id)
                aff = rel.affinity if rel else 0
                if aff >= 14:
                    candidates.append((a, b, aff))

        if not candidates:
            return

        candidates.sort(key=lambda item: item[2], reverse=True)
        parent_a, parent_b, _ = candidates[0]
        self._last_natural_birth_at = now
        self._spawn_bg_task(self._run_family_birth_decision(parent_a.id, parent_b.id, self._generation))

    async def _run_family_birth_decision(self, id_a: str, id_b: str, gen: int) -> None:
        a = self.beings.get(id_a)
        b = self.beings.get(id_b)
        if not a or not b or not a.alive or not b.alive or gen != self._generation:
            return

        decision = await self.ai.decide_family_birth(a, b, self.civilization)
        if gen != self._generation or not a.alive or not b.alive:
            return

        reason = decision.get("reason", "")
        if not decision.get("want_child"):
            if reason:
                a.thought = reason[:130]
                b.thought = reason[:130]
                self._add_feed(
                    f"💭 {a.name} y {b.name} conversaron sobre tener hijos: «{reason}»",
                    kind="thought",
                    being_id=a.id,
                )
            return

        # ¡Decidieron tener un hijo!
        child_name = (decision.get("child_name") or "").strip()
        wish = (decision.get("wish") or "").strip() or (
            f"Nació por decisión de {a.name} y {b.name} en {self.civilization.name}."
        )
        new_b = self.spawn_being(
            CreateBeingRequest(
                name=child_name or None,
                origin=f"Hijo/a de {a.name} y {b.name}",
                birthplace="Cabañas",
                starting_story=wish,
            )
        )
        new_b.age_days = 0.0
        new_b.life_stage = life_stage_for_age(0.0)
        new_b.x, new_b.y = self._random_point_in_zone("homes")
        new_b.target_x, new_b.target_y = new_b.x, new_b.y

        # Vínculos familiares iniciales fuertes
        for parent in (a, b):
            parent.relationships[new_b.id] = Relationship(
                name=new_b.name,
                affinity=60,
                note=f"Mi hijo/a recién nacido/a ({self.format_time()})",
            )
            new_b.relationships[parent.id] = Relationship(
                name=parent.name,
                affinity=60,
                note=f"Mi madre/padre ({parent.role})",
            )
            parent.needs.mood = round(_clamp(parent.needs.mood + 15.0), 1)
            self._add_memory(parent, f"Decidió junto a {b.name if parent.id == a.id else a.name} traer al mundo a {new_b.name}.", kind="birth")

        self.civilization.food = round(max(0.0, self.civilization.food - 8.0), 1)
        self._add_feed(
            f"👶 ¡{a.name} y {b.name} decidieron formar familia! Nació {new_b.name}. «{reason}»",
            kind="birth",
            being_id=new_b.id,
        )

    # ------------------------------------------------------------------
    # Decisiones IA y diálogos autónomos
    # ------------------------------------------------------------------
    def _elder_wise_ids(self, top_n: int = 4) -> Set[str]:
        """Devuelve los IDs de los habitantes vivos más viejos y sabios que usan el LLM en segundo plano."""
        living = self._living_beings()
        if len(living) <= top_n:
            return {b.id for b in living}
        ranked = sorted(
            living,
            key=lambda b: (b.needs.knowledge + b.age_days * 1.5),
            reverse=True,
        )
        return {b.id for b in ranked[:top_n]}

    async def _run_ai_decision(self, being_id: str, gen: int) -> None:
        being = self.beings.get(being_id)
        if not being or not being.alive or gen != self._generation or being.ai_thinking:
            return

        being.ai_thinking = True
        self._thinking_since[being_id] = time.monotonic()
        try:
            nearby = [
                o.name
                for o in self._living_beings()
                if o.id != being.id and math.hypot(o.x - being.x, o.y - being.y) < 170
            ]
            use_llm = being.id in self._elder_wise_ids(top_n=4)
            if use_llm:
                result = await self.ai.decide_action(
                    being,
                    self._world_summary(),
                    nearby,
                    self.civilization,
                    zones=self.zones,
                )
            else:
                result = self.ai._fallback_decide_action(
                    being,
                    self._world_summary(),
                    nearby,
                    self.civilization,
                    zones=self.zones,
                )
            if gen != self._generation or being_id not in self.beings or not self.beings[being_id].alive:
                return

            action = result["action"]
            target_zone = result["target_zone"]
            thought = result["thought"]
            speech = result["speech"]
            personal_goal = result.get("personal_goal") or ""
            ai_source = result.get("ai_source", "fallback")

            being.current_action = action
            being.action_label = result.get("action_label") or ACTION_LABELS.get(action, "Viviendo a su manera")
            being.thought = thought
            if personal_goal:
                being.personal_goal = personal_goal
            being.ai_source = ai_source
            self._record_role_experience(being, action)

            if result.get("desire_expand") and (time.monotonic() - self._last_auto_expand_at) >= 45.0:
                self._last_auto_expand_at = time.monotonic()
                self._spawn_bg_task(self.expand_map_with_new_zone(being_id=being.id))

            if speech:
                being.speech = speech
                being.speech_ttl = 6.5

            active_bld = self._active_building()
            if action == "build" and active_bld:
                being.target_x = round(_clamp(active_bld.x + random.uniform(-22, 22), 35.0, self.world_width - 35.0), 1)
                being.target_y = round(_clamp(active_bld.y + random.uniform(-22, 22), 35.0, self.world_height - 35.0), 1)
            else:
                tx, ty = self._random_point_in_zone(target_zone)
                being.target_x = tx
                being.target_y = ty

            zone_obj = self._zone_by_id(target_zone)
            zone_name = zone_obj.name if zone_obj else target_zone
            self._add_memory(being, f"Decidió {being.action_label.lower()} en {zone_name}.", kind="action")
            if speech:
                self._add_feed(f"💬 {being.name}: «{speech}»", kind="speech", being_id=being.id)
        except Exception as exc:
            print(f"[Vida IA 2D] Error en decisión IA de {being_id}: {exc}")
        finally:
            if being_id in self.beings:
                self.beings[being_id].ai_thinking = False
            self._thinking_since.pop(being_id, None)

    def _maybe_trigger_dialogue(self, living: List[Being], now: float) -> None:
        candidates: List[tuple[Being, Being]] = []
        for i in range(len(living)):
            a = living[i]
            if a.ai_thinking:
                continue
            for j in range(i + 1, len(living)):
                b = living[j]
                if b.ai_thinking or a.zone != b.zone:
                    continue
                if math.hypot(a.x - b.x, a.y - b.y) < 105:
                    candidates.append((a, b))

        if not candidates:
            return

        being_a, being_b = random.choice(candidates)
        self._last_dialogue_at = now
        self._spawn_bg_task(self._run_dialogue(being_a.id, being_b.id, self._generation))

    async def _run_dialogue(self, id_a: str, id_b: str, gen: int) -> None:
        a = self.beings.get(id_a)
        b = self.beings.get(id_b)
        if not a or not b or not a.alive or not b.alive or gen != self._generation or a.ai_thinking or b.ai_thinking:
            return

        a.ai_thinking = True
        b.ai_thinking = True
        try:
            res = await self.ai.converse_beings(a, b, self._world_summary())
            if gen != self._generation or id_a not in self.beings or id_b not in self.beings:
                return
            if not a.alive or not b.alive:
                return

            a.speech = res["line_a"]
            a.speech_ttl = 7.0
            b.speech = res["line_b"]
            b.speech_ttl = 7.5
            a.ai_source = res.get("ai_source", a.ai_source)
            b.ai_source = res.get("ai_source", b.ai_source)

            delta = int(res.get("affinity_delta", 4))
            rel_ab = a.relationships.get(b.id) or Relationship(name=b.name, affinity=0, note="")
            rel_ab.affinity = max(-100, min(100, rel_ab.affinity + delta))
            rel_ab.note = res["memory_summary"]
            a.relationships[b.id] = rel_ab

            rel_ba = b.relationships.get(a.id) or Relationship(name=a.name, affinity=0, note="")
            rel_ba.affinity = max(-100, min(100, rel_ba.affinity + delta))
            rel_ba.note = res["memory_summary"].replace(b.name, a.name)
            b.relationships[a.id] = rel_ba

            a.needs.social = round(_clamp(a.needs.social + 9.0), 1)
            b.needs.social = round(_clamp(b.needs.social + 9.0), 1)
            if delta > 0:
                a.needs.mood = round(_clamp(a.needs.mood + 3.5), 1)
                b.needs.mood = round(_clamp(b.needs.mood + 3.5), 1)

            self._add_memory(a, f"Conversó con {b.name}: «{res['line_b']}»", kind="social")
            self._add_memory(b, f"Conversó con {a.name}: «{res['line_a']}»", kind="social")
            self._add_feed(
                f"🗣️ {a.name} y {b.name} charlaron: «{res['line_a']}» — «{res['line_b']}»",
                kind="social",
                being_id=a.id,
            )
        except Exception as exc:
            print(f"[Vida IA 2D] Error en diálogo entre {id_a} y {id_b}: {exc}")
        finally:
            if id_a in self.beings:
                self.beings[id_a].ai_thinking = False
            if id_b in self.beings:
                self.beings[id_b].ai_thinking = False

    # ------------------------------------------------------------------
    # Interacción del usuario
    # ------------------------------------------------------------------
    async def talk_to_being(self, being_id: str, message: str) -> Dict[str, Any]:
        being = self.beings.get(being_id)
        if not being:
            raise KeyError(f"Habitante '{being_id}' no encontrado.")

        if not being.alive:
            reply = (
                f"{being.name} descansa en paz ({being.cause_of_death or 'fallecido'}). "
                f"Su recuerdo vive en la historia de {self.civilization.name}."
            )
            return {
                "reply": reply,
                "thought": "Solo queda el silencio respetuoso de su memoria.",
                "being": being,
                "ai_source": "memorial",
            }

        now_str = self.format_time()
        being.chat_history.append(ChatMessage(role="user", text=message, time=now_str))
        if len(being.chat_history) > 30:
            being.chat_history = being.chat_history[-30:]

        being.ai_thinking = True
        try:
            res = await self.ai.talk_with_user(being, message, self._world_summary(), self.civilization)
        finally:
            being.ai_thinking = False

        reply = res["reply"]
        thought = res["thought"]
        mood_delta = float(res.get("mood_delta", 4.0))
        ai_source = res.get("ai_source", "fallback")

        being.chat_history.append(ChatMessage(role="being", text=reply, time=self.format_time()))
        if len(being.chat_history) > 30:
            being.chat_history = being.chat_history[-30:]

        being.thought = thought
        being.speech = reply if len(reply) <= 95 else reply[:92].rstrip() + "…"
        being.speech_ttl = 8.0
        being.ai_source = ai_source
        being.needs.mood = round(_clamp(being.needs.mood + mood_delta), 1)
        being.needs.social = round(_clamp(being.needs.social + 6.0), 1)

        self._add_memory(being, f"El Observador le dijo: «{message[:80]}». Respondió con sinceridad.", kind="user")
        self._add_feed(f"🗨️ Hablaste con {being.name}: «{being.speech}»", kind="user", being_id=being.id)

        return {
            "reply": reply,
            "thought": thought,
            "being": being,
            "ai_source": ai_source,
        }

    def trigger_event(self, event_type: str, description: Optional[str] = None) -> FeedItem:
        ev = (event_type or "custom").strip().lower()
        custom_desc = (description or "").strip()
        living = self._living_beings()

        if ev == "rain":
            self.weather = "rain"
            text = custom_desc or "🌧️ Comienza a caer una lluvia serena sobre los campos y tejados."
            self.civilization.food = round(min(500.0, self.civilization.food + 6.0), 2)
            for b in living:
                self._add_memory(b, "Escuchó la lluvia caer y regar los cultivos.", kind="event")
        elif ev == "sunny":
            self.weather = "sunny"
            text = custom_desc or "☀️ El cielo se despeja y un sol cálido ilumina toda la civilización."
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 6.0), 1)
                self._add_memory(b, "Disfrutó de un cielo soleado y radiante.", kind="event")
        elif ev == "festival":
            self.weather = "festival"
            text = custom_desc or "🎉 ¡Estalla un festival espontáneo en la Plaza Central con música y luces!"
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 14.0), 1)
                b.needs.social = round(_clamp(b.needs.social + 10.0), 1)
                tx, ty = self._random_point_in_zone("plaza")
                b.target_x, b.target_y = tx, ty
                b.current_action = "socialize"
                b.action_label = "Celebrando el festival"
                b.speech = "¡Viva el festival en la plaza!"
                b.speech_ttl = 6.0
                self._add_memory(b, "Participó en un alegre festival en la Plaza Central.", kind="event")
        elif ev == "storm":
            self.weather = "storm"
            text = custom_desc or "⛈️ Una tormenta intensa sacude el cielo y empuja a todos a buscar refugio."
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood - 6.0), 1)
                shelter = "homes" if random.random() < 0.6 else "tavern"
                tx, ty = self._random_point_in_zone(shelter)
                b.target_x, b.target_y = tx, ty
                b.speech = "¡Qué tormenta! Mejor buscar refugio."
                b.speech_ttl = 5.5
                self._add_memory(b, "Vivió una tormenta repentina y buscó refugio.", kind="event")
        elif ev == "abundance":
            self.weather = "abundance"
            text = custom_desc or "🌾 Una racha de abundancia llena el granero y el taller de recursos."
            self.civilization.food = round(min(500.0, self.civilization.food + 25.0), 2)
            self.civilization.materials = round(min(500.0, self.civilization.materials + 20.0), 2)
            for b in living:
                b.needs.wealth = round(_clamp(b.needs.wealth + 15.0), 1)
                b.needs.hunger = round(_clamp(b.needs.hunger + 12.0), 1)
                b.needs.mood = round(_clamp(b.needs.mood + 8.0), 1)
                self._add_memory(b, "Recibió los frutos de un día de gran abundancia.", kind="event")
        elif ev == "plague":
            self.weather = "plague"
            text = custom_desc or "🦠 Un brote repentino de fiebre recorre el asentamiento."
            healthy = [b for b in living if not b.is_sick]
            targets = random.sample(healthy, k=min(2, len(healthy))) if healthy else living[:1]
            for b in targets:
                ill = random.choice(["Fiebre", "Resfrío"])
                b.needs.health = round(_clamp(b.needs.health - 15.0), 1)
                self._infect_being(b, ill)
            for b in living:
                if b not in targets:
                    b.needs.mood = round(_clamp(b.needs.mood - 4.0), 1)
                    self._add_memory(b, "Temió el brote de enfermedad en el pueblo.", kind="event")
        elif ev == "harvest":
            self.weather = "sunny"
            text = custom_desc or "🌻 ¡Cosecha extraordinaria! Los campos desbordan de alimento para todos."
            self.civilization.food = round(min(500.0, self.civilization.food + 35.0), 2)
            self.civilization.crops_planted = min(50, self.civilization.crops_planted + 2)
            for b in living:
                b.needs.hunger = round(_clamp(b.needs.hunger + 14.0), 1)
                b.needs.mood = round(_clamp(b.needs.mood + 10.0), 1)
                b.speech = "¡Qué gran cosecha tuvimos!"
                b.speech_ttl = 5.5
                self._add_memory(b, "Celebró una gran cosecha en los campos.", kind="event")
        elif ev == "eclipse":
            self.civilization.active_epic_event = "eclipse"
            self.civilization.epic_event_ttl = 45.0
            self.civilization.science = round(self.civilization.science + 18.0, 2)
            text = custom_desc or "🌑 ¡ECLIPSE SOLAR sobre Alba! El cielo se tiñe de misterio y los Astrónomos registran +18 ciencia."
            for b in living:
                if b.faction == "Astrónomos":
                    b.needs.mood = round(_clamp(b.needs.mood + 12.0), 1)
                    b.needs.knowledge = round(_clamp(b.needs.knowledge + 12.0), 1)
                    b.speech = "¡Un eclipse perfecto para estudiar el cosmos!"
                    b.speech_ttl = 6.5
                else:
                    b.needs.mood = round(_clamp(b.needs.mood + 4.0), 1)
                self._add_memory(b, "Presenció un inolvidable eclipse solar sobre el pueblo.", kind="event")
        elif ev == "meteor":
            self.civilization.active_epic_event = "meteor"
            self.civilization.epic_event_ttl = 35.0
            for i in range(2):
                cid = f"col_met_{uuid.uuid4().hex[:6]}"
                mx = round(random.uniform(110.0, self.world_width - 110.0), 1)
                my = round(random.uniform(110.0, self.world_height - 110.0), 1)
                self.collectibles[cid] = WorldCollectible(
                    id=cid,
                    kind="treasure",
                    label="☄️ Fragmento de Meteorito",
                    x=mx,
                    y=my,
                    points=40,
                )
            text = custom_desc or "☄️ ¡LLUVIA DE METEORITOS! Dos fragmentos brillantes (+40 pts) cayeron en el mapa: ¡a buscarlos!"
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 6.0), 1)
                self._add_memory(b, "Vio cruzar meteoritos luminosos por el cielo de Alba.", kind="event")
        elif ev == "merchant_ship":
            self.civilization.active_epic_event = "merchant_ship"
            self.civilization.epic_event_ttl = 60.0
            self.civilization.food = round(min(500.0, self.civilization.food + 25.0), 2)
            self.civilization.materials = round(min(500.0, self.civilization.materials + 20.0), 2)
            text = custom_desc or "⛵ ¡BARCO MERCANTE EN LA GRAN LAGUNA! Trae +25 comida y +20 materiales para toda la civilización."
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 8.0), 1)
                b.needs.wealth = round(_clamp(b.needs.wealth + 6.0), 1)
                self._add_memory(b, "Recibió al barco mercante en la Gran Laguna con grandes provisiones.", kind="event")
        else:
            text = f"✨ Evento en el mundo: {custom_desc or 'Algo misterioso recorre el aire del pueblo.'}"
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 4.0), 1)
                self._add_memory(b, custom_desc or "Presenció un acontecimiento inesperado en el pueblo.", kind="event")
                b.thought = f"¿Sentiste eso? {custom_desc or 'Algo cambió en el pueblo.'}"[:120]

        return self._add_feed(text, kind="event")

    def set_control(self, paused: Optional[bool] = None, speed: Optional[float] = None) -> WorldSnapshot:
        if paused is not None:
            self.paused = bool(paused)
        if speed is not None:
            self.speed = max(0.25, min(5.0, float(speed)))
        return self.get_snapshot()

    # ------------------------------------------------------------------
    # Investigación en Internet y "El Libro del Universo" (Auto-evolución)
    # ------------------------------------------------------------------
    def _maybe_trigger_autonomous_research_and_evolution(self, living: List[Being], now: float) -> None:
        scholars = [
            b
            for b in living
            if (self._zone_by_id(b.zone).type == "knowledge" or b.role in ("Erudito", "Mentor"))
            and b.needs.knowledge >= 22.0
            and not b.ai_thinking
        ]
        if not scholars:
            return

        speed_scale = max(0.75, min(2.2, self.speed))
        if self.civilization.web_research_enabled and (now - self._last_auto_research_at) >= (65.0 / speed_scale):
            self._last_auto_research_at = now
            chosen = random.choice(scholars)
            self._spawn_bg_task(self.trigger_being_research(chosen.id, None))
            return

        if self.civilization.self_evolution_enabled and (now - self._last_auto_inspect_at) >= (75.0 / speed_scale):
            self._last_auto_inspect_at = now
            pending_count = sum(
                1 for p in self.civilization.code_proposals if p.status == "approved_pending"
            )
            if pending_count < 4:
                chosen = random.choice(scholars)
                self._spawn_bg_task(self.trigger_being_code_inspection(chosen.id, autonomous=True))
                return

        # Evolución estética autónoma (CSS seguro diseñado por habitantes creativos)
        if (
            self.civilization.self_evolution_enabled
            and living
            and (now - self._last_auto_style_at) >= (75.0 / speed_scale)
        ):
            self._last_auto_style_at = now
            self._spawn_bg_task(self.evolve_world_style())
            return

        # Creación autónoma de plugins sandboxed por eruditos con alto conocimiento
        active_plugins = sum(1 for p in self.civilization.plugins if p.status == "active")
        if (
            self.civilization.self_evolution_enabled
            and active_plugins < 8
            and (now - self._last_auto_plugin_at) >= (115.0 / speed_scale)
        ):
            senior_scholars = [b for b in scholars if b.needs.knowledge >= 30.0]
            if senior_scholars:
                self._last_auto_plugin_at = now
                chosen = random.choice(senior_scholars)
                self._spawn_bg_task(self.trigger_being_create_plugin(chosen.id))

    async def trigger_being_research(
        self,
        being_id: str,
        topic: Optional[str] = None,
    ) -> Dict[str, Any]:
        being = self.beings.get(being_id)
        if not being:
            raise KeyError(f"Habitante '{being_id}' no encontrado.")
        if not being.alive:
            return {"ok": False, "message": f"{being.name} ha fallecido y no puede investigar.", "invention": None}
        if not self.civilization.web_research_enabled:
            return {"ok": False, "message": "La investigación en Internet está desactivada.", "invention": None}

        chosen_topic = (topic or "").strip()
        recent_urls = [inv.source_url for inv in self.civilization.inventions[:8] if inv.source_url]
        being.ai_thinking = True
        self._thinking_since[being.id] = time.monotonic()
        try:
            if not chosen_topic:
                chosen_topic = await self.ai.generate_research_topic(being, self.civilization)
            ai_source_plan = await self.ai.suggest_research_source(
                being,
                chosen_topic,
                self.civilization,
                recent_urls=recent_urls,
            )
            preferred_urls = ai_source_plan.get("urls", []) if ai_source_plan else []
            preferred_source = ai_source_plan.get("source_name", "") if ai_source_plan else ""
            alt_query = ai_source_plan.get("search_query", "") if ai_source_plan else ""

            res = await web_research(
                chosen_topic,
                preferred_urls=preferred_urls,
                preferred_source_name=preferred_source,
                search_query=alt_query,
            )
            synth = await self.ai.synthesize_invention(being, chosen_topic, res, self.civilization)
        finally:
            being.ai_thinking = False

        inv = Invention(
            id=f"inv_{uuid.uuid4().hex[:8]}",
            name=synth["name"],
            inventor=being.name,
            description=synth["description"],
            research_topic=res.get("title") or chosen_topic,
            source_url=res.get("url") or "",
            source_name=res.get("source_name") or "",
            time=self.format_time(),
        )
        self.civilization.inventions.insert(0, inv)
        if len(self.civilization.inventions) > 30:
            self.civilization.inventions = self.civilization.inventions[:30]

        sci_gain = round(10.0 * self.civilization.world_rules.science_rate_mult, 2)
        being.needs.knowledge = round(_clamp(being.needs.knowledge + 8.0), 1)
        being.needs.mood = round(_clamp(being.needs.mood + 5.0), 1)
        self.civilization.science = round(self.civilization.science + sci_gain, 2)
        being.thought = synth["thought"]
        being.speech = synth["speech"]
        being.speech_ttl = 7.0
        being.ai_source = synth.get("ai_source", being.ai_source)
        self._record_role_experience(being, "study")

        source_tag = f" ({inv.source_name})" if inv.source_name else ""
        self._add_memory(
            being,
            f"Investigó «{inv.research_topic}»{source_tag} e ideó «{inv.name}».",
            kind="life",
        )
        self._add_feed(
            f"🌐 {being.name} investigó «{inv.research_topic}»{source_tag} y creó la invención: «{inv.name}».",
            kind="world",
            being_id=being.id,
        )
        self._check_discoveries_and_era(self._living_beings())

        return {
            "ok": True,
            "message": f"{being.name} investigó «{inv.research_topic}» y propuso «{inv.name}».",
            "invention": inv.model_dump(),
        }

    @staticmethod
    def _norm_proposal_text(text: str) -> str:
        return " ".join(str(text or "").strip().lower().split())

    def _is_duplicate_or_noop_proposal(self, prop_dict: Dict[str, Any]) -> Optional[str]:
        ctype = str(prop_dict.get("proposed_change_type", "world_rule")).strip().lower()
        norm_title = self._norm_proposal_text(prop_dict.get("title", ""))
        norm_snippet = self._norm_proposal_text(prop_dict.get("code_snippet", ""))
        rule_patch = prop_dict.get("rule_patch") or {}

        if ctype == "world_rule":
            if isinstance(rule_patch, dict) and rule_patch:
                wr = self.civilization.world_rules
                has_effective_change = False
                normalized_patch: Dict[str, float] = {}
                for k, v in rule_patch.items():
                    if hasattr(wr, k):
                        try:
                            clamped = round(max(0.5, min(2.5, float(v))), 2)
                        except Exception:
                            continue
                        normalized_patch[k] = clamped
                        current = float(getattr(wr, k))
                        if abs(clamped - current) >= 0.01:
                            has_effective_change = True
                if normalized_patch and not has_effective_change:
                    return "Las leyes propuestas ya coinciden con los valores actuales del universo."
                if normalized_patch:
                    patch_sig = tuple(sorted(normalized_patch.items()))
                    for existing in self.civilization.code_proposals:
                        if existing.proposed_change_type != "world_rule":
                            continue
                        if existing.status not in ("approved_pending", "rejected_by_user"):
                            continue
                        ex_sig = tuple(
                            sorted(
                                (k, round(float(v), 2))
                                for k, v in (existing.rule_patch or {}).items()
                            )
                        )
                        if ex_sig == patch_sig:
                            return "Ya existe una propuesta equivalente para estas leyes del mundo."
        else:
            for existing in self.civilization.code_proposals:
                ex_title = self._norm_proposal_text(existing.title)
                ex_snippet = self._norm_proposal_text(existing.code_snippet)
                if norm_title and ex_title == norm_title:
                    return f"La propuesta «{existing.title}» ya fue registrada anteriormente."
                if (
                    existing.proposed_change_type == "code_patch"
                    and norm_snippet
                    and ex_snippet == norm_snippet
                ):
                    return f"Ese parche de código ya fue propuesto en «{existing.title}»."

        return None

    def _deduplicate_existing_proposals(self) -> int:
        proposals = self.civilization.code_proposals
        if len(proposals) <= 1:
            return 0

        def group_key(p: CodeProposal) -> tuple:
            norm_title = self._norm_proposal_text(p.title)
            if p.proposed_change_type == "code_patch":
                norm_snippet = self._norm_proposal_text(p.code_snippet)
                return ("code_patch", norm_title or norm_snippet)
            patch_sig = tuple(
                sorted((k, round(float(v), 2)) for k, v in (p.rule_patch or {}).items())
            )
            return ("world_rule", norm_title, patch_sig)

        best_index_for_key: Dict[tuple, int] = {}
        for idx, p in enumerate(proposals):
            key = group_key(p)
            if key not in best_index_for_key:
                best_index_for_key[key] = idx
            else:
                prev_idx = best_index_for_key[key]
                prev = proposals[prev_idx]
                # Preferir una propuesta ya decidida (aplicada/rechazada) sobre clones pendientes
                if prev.status == "approved_pending" and p.status != "approved_pending":
                    best_index_for_key[key] = idx

        keep_indices = set(best_index_for_key.values())
        removed = len(proposals) - len(keep_indices)
        if removed > 0:
            self.civilization.code_proposals = [
                p for idx, p in enumerate(proposals) if idx in keep_indices
            ]
        return removed

    def _apply_rule_patch(self, rule_patch: Dict[str, float]) -> None:
        wr = self.civilization.world_rules
        for k, v in rule_patch.items():
            if hasattr(wr, k):
                clamped = round(max(0.5, min(2.5, float(v))), 2)
                setattr(wr, k, clamped)

    async def trigger_being_code_inspection(
        self,
        being_id: str,
        autonomous: bool = False,
    ) -> Dict[str, Any]:
        being = self.beings.get(being_id)
        if not being:
            raise KeyError(f"Habitante '{being_id}' no encontrado.")
        if not being.alive:
            return {"ok": False, "message": f"{being.name} ha fallecido.", "proposal": None}
        if not self.civilization.self_evolution_enabled:
            return {"ok": False, "message": "La lectura del Libro del Universo está desactivada.", "proposal": None}

        being.ai_thinking = True
        try:
            target_file, excerpt = read_world_source_excerpt(PROJECT_ROOT)
            prop_dict = await self.ai.propose_world_improvement(being, target_file, excerpt, self.civilization)
            if not prop_dict:
                if not autonomous:
                    being.thought = "Revisé el Libro del Universo; todas las mejoras conocidas ya fueron propuestas."[:120]
                return {
                    "ok": True,
                    "skipped": True,
                    "message": "No hay nuevas propuestas de evolución disponibles por ahora.",
                    "proposal": None,
                    "world_rules": self.civilization.world_rules.model_dump(),
                }

            dup_reason = self._is_duplicate_or_noop_proposal(prop_dict)
            if dup_reason:
                if not autonomous:
                    being.thought = f"Estudié {target_file}, pero esa mejora ya había sido planteada."[:120]
                return {
                    "ok": True,
                    "skipped": True,
                    "message": dup_reason,
                    "proposal": None,
                    "world_rules": self.civilization.world_rules.model_dump(),
                }

            review = await self.ai.review_world_proposal(prop_dict, target_file)
        finally:
            being.ai_thinking = False

        ctype = prop_dict["proposed_change_type"]
        rule_patch = prop_dict.get("rule_patch") or {}
        now_str = self.format_time()
        applied_at = ""

        if review.approved and review.safe and review.correct:
            if ctype == "world_rule" and rule_patch:
                self._apply_rule_patch(rule_patch)
                status = "approved_applied"
                applied_at = now_str
            else:
                status = "approved_pending"
        else:
            status = "rejected_by_ai"

        proposal = CodeProposal(
            id=f"prop_{uuid.uuid4().hex[:8]}",
            author=being.name,
            target_file=target_file,
            title=prop_dict["title"],
            rationale=prop_dict["rationale"],
            proposed_change_type=ctype,
            rule_patch=rule_patch,
            code_snippet=prop_dict.get("code_snippet", ""),
            status=status,
            ai_review=review,
            applied_at=applied_at,
            time=now_str,
        )

        self.civilization.code_proposals.insert(0, proposal)
        if len(self.civilization.code_proposals) > 25:
            self.civilization.code_proposals = self.civilization.code_proposals[:25]

        try:
            save_proposal_file(PROJECT_ROOT, proposal)
        except Exception as exc:
            print(f"[Vida IA 2D] Error guardando propuesta {proposal.id}: {exc}")

        being.needs.knowledge = round(_clamp(being.needs.knowledge + 6.0), 1)
        being.ai_source = prop_dict.get("ai_source", being.ai_source)
        self._record_role_experience(being, "study")

        if status == "approved_applied":
            being.thought = f"¡El Guardián IA aprobó mi mejora «{proposal.title}» y el universo evolucionó!"[:120]
            being.speech = "¡Descifré una ley del universo!"
            being.speech_ttl = 7.0
            self._add_memory(being, f"Leyó {target_file} y aplicó la mejora «{proposal.title}».", kind="life")
            self._add_feed(
                f"📜✨ {being.name} leyó {target_file} y el Guardián IA aprobó y aplicó: «{proposal.title}».",
                kind="world",
                being_id=being.id,
            )
        elif status == "approved_pending":
            being.thought = f"Mi parche «{proposal.title}» pasó el filtro del Guardián IA; espera al Observador."[:120]
            being.speech = "Propuse una mejora en el Libro del Universo."
            being.speech_ttl = 6.5
            self._add_memory(being, f"Propuso el parche «{proposal.title}» sobre {target_file}.", kind="life")
            self._add_feed(
                f"📜✅ {being.name} propuso «{proposal.title}» (aprobada por Guardián IA, pendiente de tu decisión).",
                kind="world",
                being_id=being.id,
            )
        else:
            being.thought = f"El Guardián IA rechazó mi propuesta ({review.reason}). Aprenderé de esto."[:120]
            self._add_memory(being, f"Su propuesta «{proposal.title}» fue rechazada por el Guardián IA.", kind="event")
            self._add_feed(
                f"🛡️❌ Guardián IA rechazó la propuesta de {being.name} («{proposal.title}»): {review.reason}",
                kind="event",
                being_id=being.id,
            )

        return {
            "ok": True,
            "proposal": proposal.model_dump(),
            "world_rules": self.civilization.world_rules.model_dump(),
        }

    def apply_or_reject_proposal(self, proposal_id: str, action: str) -> Dict[str, Any]:
        proposal = next((p for p in self.civilization.code_proposals if p.id == proposal_id), None)
        if not proposal:
            raise KeyError(f"Propuesta '{proposal_id}' no encontrada.")

        act = (action or "").strip().lower()
        if act in ("approve", "apply"):
            if not proposal.ai_review.safe:
                return {
                    "ok": False,
                    "message": "No se puede aplicar una propuesta marcada como insegura por el Guardián IA.",
                    "proposal": proposal.model_dump(),
                }
            if proposal.rule_patch:
                self._apply_rule_patch(proposal.rule_patch)
            proposal.status = "approved_applied"
            proposal.applied_at = self.format_time()
            try:
                save_proposal_file(PROJECT_ROOT, proposal)
            except Exception:
                pass
            self._add_feed(
                f"✅ Aplicaste la propuesta «{proposal.title}» de {proposal.author}.",
                kind="world",
            )
        else:
            proposal.status = "rejected_by_user"
            try:
                save_proposal_file(PROJECT_ROOT, proposal)
            except Exception:
                pass
            self._add_feed(
                f"🚫 Rechazaste la propuesta «{proposal.title}» de {proposal.author}.",
                kind="event",
            )

        # Eliminar clones pendientes duplicados de esta misma propuesta
        target_title = self._norm_proposal_text(proposal.title)
        target_snippet = self._norm_proposal_text(proposal.code_snippet)
        target_patch = tuple(
            sorted((k, round(float(v), 2)) for k, v in (proposal.rule_patch or {}).items())
        )
        cleaned: List[CodeProposal] = []
        for p in self.civilization.code_proposals:
            if p.id == proposal.id or p.status != "approved_pending":
                cleaned.append(p)
                continue
            same_title = bool(target_title) and self._norm_proposal_text(p.title) == target_title
            same_snippet = (
                proposal.proposed_change_type == "code_patch"
                and p.proposed_change_type == "code_patch"
                and bool(target_snippet)
                and self._norm_proposal_text(p.code_snippet) == target_snippet
            )
            same_rule_patch = (
                proposal.proposed_change_type == "world_rule"
                and p.proposed_change_type == "world_rule"
                and bool(target_patch)
                and tuple(sorted((k, round(float(v), 2)) for k, v in (p.rule_patch or {}).items()))
                == target_patch
            )
            if same_title or same_snippet or same_rule_patch:
                continue
            cleaned.append(p)
        self.civilization.code_proposals = cleaned

        return {
            "ok": True,
            "proposal": proposal.model_dump(),
            "world_rules": self.civilization.world_rules.model_dump(),
        }

    def update_civ_settings(
        self,
        web_research_enabled: Optional[bool] = None,
        self_evolution_enabled: Optional[bool] = None,
    ) -> CivilizationState:
        if web_research_enabled is not None:
            self.civilization.web_research_enabled = bool(web_research_enabled)
        if self_evolution_enabled is not None:
            self.civilization.self_evolution_enabled = bool(self_evolution_enabled)
        return self.civilization

    # ------------------------------------------------------------------
    # Expansión Dinámica del Mapa y Zonas Fronterizas
    # ------------------------------------------------------------------
    def _overlaps_any_zone(self, cx: float, cy: float, w: float, h: float, pad: float = 28.0) -> bool:
        for z in self.zones:
            if abs(cx - z.x) < (w / 2.0 + z.w / 2.0 + pad) and abs(cy - z.y) < (h / 2.0 + z.h / 2.0 + pad):
                return True
        return False

    async def expand_map_with_new_zone(
        self,
        being_id: Optional[str] = None,
        custom_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        living = self._living_beings()
        founder: Optional[Being] = None
        if being_id:
            founder = self.beings.get(being_id)
        if founder is None and living:
            preferred = [b for b in living if b.role in ("Explorador", "Constructor")]
            founder = random.choice(preferred) if preferred else random.choice(living)
        founder_name = founder.name if founder else self.civilization.name

        existing_names = {z.name.lower() for z in self.zones}
        unused_pool = [p for p in FRONTIER_ZONE_POOL if p["name"].lower() not in existing_names]
        if unused_pool:
            template = unused_pool[0]
        else:
            ai_zone = await self.ai.name_frontier_zone(founder, self.civilization, self.zones)
            template = ai_zone or random.choice(FRONTIER_ZONE_POOL)
        zone_name = (custom_name or "").strip() or template["name"]
        if zone_name.lower() in existing_names:
            zone_name = f"{zone_name} {len(self.zones) + 1}"

        new_w, new_h = 210.0, 150.0
        # Expansión libre sin tope artificial: alterna hacia el Este o hacia el Sur manteniendo proporción 3:2
        expand_east = (self.world_width / 3.0) <= (self.world_height / 2.0)

        cx, cy = 0.0, 0.0
        placed = False

        if expand_east:
            old_w = self.world_width
            self.world_width = self.world_width + 280
            cand_x = old_w + (self.world_width - old_w) / 2.0
            for _ in range(16):
                cand_y = round(random.uniform(130.0, self.world_height - 130.0), 1)
                if not self._overlaps_any_zone(cand_x, cand_y, new_w, new_h):
                    cx, cy = round(cand_x, 1), cand_y
                    placed = True
                    break
            if not placed:
                cx, cy = round(cand_x, 1), round(self.world_height / 2.0, 1)
                placed = True
        else:
            old_h = self.world_height
            self.world_height = self.world_height + 280
            cand_y = old_h + (self.world_height - old_h) / 2.0
            for _ in range(16):
                cand_x = round(random.uniform(150.0, self.world_width - 150.0), 1)
                if not self._overlaps_any_zone(cand_x, cand_y, new_w, new_h):
                    cx, cy = cand_x, round(cand_y, 1)
                    placed = True
                    break
            if not placed:
                cx, cy = round(self.world_width / 2.0, 1), round(cand_y, 1)
                placed = True

        zid = f"zone_{uuid.uuid4().hex[:6]}"
        new_zone = Zone(
            id=zid,
            name=zone_name,
            x=cx,
            y=cy,
            w=new_w,
            h=new_h,
            type=template["type"],
            color=template["color"],
            description=template["description"],
            founded_by=founder_name,
            is_custom=True,
        )
        self.zones.append(new_zone)

        if self.civilization.materials >= 20.0:
            self.civilization.materials = round(max(0.0, self.civilization.materials - 15.0), 2)

        if founder and founder.alive:
            founder.target_x, founder.target_y = cx, cy
            founder.current_action = "explore"
            founder.action_label = f"Poblando {zone_name}"
            founder.speech = f"¡Fundamos {zone_name} en la frontera!"
            founder.speech_ttl = 7.0
            founder.needs.mood = round(_clamp(founder.needs.mood + 10.0), 1)
            self._add_memory(founder, f"Expandió el mapa y fundó la nueva zona «{zone_name}».", kind="life")

        # Enviar a un compañero explorador/constructor para dar vida inmediata a la nueva zona
        companions = [b for b in living if founder is None or b.id != founder.id]
        if companions:
            comp = random.choice(companions)
            comp.target_x = round(_clamp(cx + random.uniform(-35.0, 35.0), 35.0, self.world_width - 35.0), 1)
            comp.target_y = round(_clamp(cy + random.uniform(-25.0, 25.0), 35.0, self.world_height - 35.0), 1)
            comp.current_action = "explore"
            comp.action_label = f"Explorando {zone_name}"
            comp.thought = f"Acompaño a conocer el nuevo distrito {zone_name}."[:120]

        self._add_feed(
            f"🗺️ ¡{founder_name} expandió el horizonte ({self.world_width}×{self.world_height}) y fundó «{zone_name}»!",
            kind="world",
            being_id=founder.id if founder else None,
        )
        return {
            "ok": True,
            "zone": new_zone.model_dump(),
            "world_width": self.world_width,
            "world_height": self.world_height,
        }

    # ------------------------------------------------------------------
    # Plugins Sandboxed escritos por habitantes IA
    # ------------------------------------------------------------------
    async def trigger_being_create_plugin(self, being_id: Optional[str] = None) -> Dict[str, Any]:
        living = self._living_beings()
        being: Optional[Being] = self.beings.get(being_id) if being_id else None
        if being is None and living:
            being = max(living, key=lambda b: b.needs.knowledge)
        if not being:
            raise KeyError(f"Habitante '{being_id}' no encontrado.")
        if not being.alive:
            return {"ok": False, "message": f"{being.name} ha fallecido.", "plugin": None}

        being.ai_thinking = True
        try:
            draft = await self.ai.author_world_plugin(being, self.civilization, self.civilization.plugins)
            code = draft["code"]
            ast_ok, ast_msg = validate_plugin_code(code)
            if not ast_ok:
                review = AIReviewResult(
                    approved=False,
                    safe=False,
                    correct=False,
                    risk_level="alto",
                    reason=f"Bloqueado por validador AST: {ast_msg}",
                )
            else:
                review = await self.ai.review_world_proposal(
                    {
                        "title": draft["name"],
                        "rationale": draft["description"],
                        "proposed_change_type": "code_patch",
                        "code_snippet": code,
                    },
                    target_file="backend/simulation.py",
                )
        finally:
            being.ai_thinking = False

        pid = f"plg_{uuid.uuid4().hex[:8]}"
        status = "active" if (ast_ok and review.approved and review.safe and review.correct) else "rejected"
        last_error = "" if status == "active" else review.reason

        plugin = WorldPluginInfo(
            id=pid,
            name=draft["name"],
            author=being.name,
            description=draft["description"],
            code=code,
            status=status,
            ai_review=review,
            last_error=last_error,
            runs=0,
            created_at=self.format_time(),
        )

        if status == "active":
            comp_ok, comp_msg = self.plugin_engine.compile_plugin(plugin)
            if not comp_ok:
                plugin.status = "rejected"
                plugin.last_error = comp_msg
            else:
                try:
                    self.plugin_engine.save_plugin_file(plugin)
                except Exception as exc:
                    error_journal.record(source="plugin_engine", message=f"Error guardando plugin {pid}: {exc}", exc=exc)

        self.civilization.plugins.insert(0, plugin)
        if len(self.civilization.plugins) > 20:
            self.civilization.plugins = self.civilization.plugins[:20]

        being.needs.knowledge = round(_clamp(being.needs.knowledge + 7.0), 1)
        if plugin.status == "active":
            being.thought = f"¡Mi plugin «{plugin.name}» ya está vivo en el universo!"[:120]
            being.speech = f"¡Creé el plugin «{plugin.name}»!"
            being.speech_ttl = 7.0
            self._add_memory(being, f"Programó y activó el plugin «{plugin.name}».", kind="life")
            self._add_feed(
                f"🧩✨ {being.name} creó y activó el plugin sandboxed «{plugin.name}» ({plugin.description}).",
                kind="world",
                being_id=being.id,
            )
        else:
            self._add_feed(
                f"🛡️❌ Plugin «{plugin.name}» de {being.name} rechazado: {plugin.last_error}",
                kind="event",
                being_id=being.id,
            )

        return {"ok": plugin.status == "active", "plugin": plugin.model_dump()}

    def toggle_plugin(self, plugin_id: str, enabled: bool) -> Dict[str, Any]:
        plugin = next((p for p in self.civilization.plugins if p.id == plugin_id), None)
        if not plugin:
            raise KeyError(f"Plugin '{plugin_id}' no encontrado.")

        if enabled:
            if not plugin.ai_review.safe:
                return {
                    "ok": False,
                    "message": "No se puede activar un plugin marcado como inseguro.",
                    "plugin": plugin.model_dump(),
                }
            ok, msg = self.plugin_engine.compile_plugin(plugin)
            if not ok:
                plugin.status = "rolled_back"
                plugin.last_error = msg
                return {"ok": False, "message": msg, "plugin": plugin.model_dump()}
            plugin.status = "active"
            plugin.last_error = ""
            self._add_feed(f"🧩✅ Plugin «{plugin.name}» activado.", kind="world")
        else:
            plugin.status = "disabled"
            self.plugin_engine.unregister(plugin.id)
            self._add_feed(f"🧩⏸️ Plugin «{plugin.name}» desactivado.", kind="info")

        try:
            self.plugin_engine.save_plugin_file(plugin)
        except Exception:
            pass
        return {"ok": True, "plugin": plugin.model_dump()}

    # ------------------------------------------------------------------
    # Ecosistema Vivo, Fauna y Estaciones Reales
    # ------------------------------------------------------------------
    def _update_ecosystem_and_wildlife(self, dt: float, sim_hours: float, living: List[Being]) -> None:
        eco = self.civilization.ecosystem
        season = self.civilization.season

        if not eco.wildlife:
            eco.wildlife = self._init_wildlife()
        else:
            # Completar nuevos animales salvajes/domesticables si se cargó un mundo anterior
            existing_kinds = {w.kind for w in eco.wildlife}
            needed_kinds = {"horse", "sheep", "duck", "fox", "bear", "rabbit"}
            if not needed_kinds.issubset(existing_kinds):
                for extra in self._init_wildlife():
                    if extra.kind in needed_kinds and extra.kind not in existing_kinds:
                        eco.wildlife.append(extra)

        # Movimiento instintivo (sin IA) + domesticación natural
        speed_scale = max(0.5, min(2.5, self.speed))
        predators = [p for p in eco.wildlife if p.kind in ("wolf", "bear")]
        for w in eco.wildlife:
            if random.random() < 0.04:
                jitter = 10.0 if w.kind in ("bird", "horse", "rabbit") else 6.0
                w.vx = round(w.vx + random.uniform(-jitter, jitter), 2)
                w.vy = round(w.vy + random.uniform(-jitter, jitter), 2)

            # Instinto de huida para presas salvajes (conejos y ciervos) ante depredadores o humanos cercanos
            if not w.domesticated and w.kind in ("rabbit", "deer"):
                for threat in predators:
                    tdx, tdy = w.x - threat.x, w.y - threat.y
                    td = math.hypot(tdx, tdy)
                    if 1.0 < td < 75.0:
                        w.vx = round((tdx / td) * 28.0, 2)
                        w.vy = round((tdy / td) * 28.0, 2)
                        break

            # Domesticación natural de caballos y ovejas salvajes cuando un habitante se acerca
            if not w.domesticated and w.kind in ("horse", "sheep") and living:
                for b in living:
                    if math.hypot(b.x - w.x, b.y - w.y) < 42.0 and random.random() < 0.025:
                        w.domesticated = True
                        w.owner_name = b.name
                        animal_label = "un caballo salvaje" if w.kind == "horse" else "una oveja"
                        self._add_feed(
                            f"🐾 {b.name} logró domesticar {animal_label} para la comunidad.",
                            kind="info",
                            being_id=b.id,
                        )
                        self._add_memory(b, f"Domesticó {animal_label} cerca del campo.", kind="life")
                        break

            # Beneficio suave de ovejas domesticadas (lana/leche -> comida comunitaria)
            if w.domesticated and w.kind == "sheep" and random.random() < 0.004 * sim_hours:
                self.civilization.food = round(min(500.0, self.civilization.food + 0.6), 1)

            max_spd = {
                "bird": 52.0,
                "horse": 38.0 if not w.domesticated else 18.0,
                "deer": 24.0,
                "wolf": 26.0,
                "fox": 24.0,
                "bear": 13.0,
                "rabbit": 28.0,
                "sheep": 11.0,
                "duck": 15.0,
                "fish": 16.0,
            }.get(w.kind, 20.0)
            spd = math.hypot(w.vx, w.vy)
            if spd > max_spd and spd > 0:
                w.vx = round((w.vx / spd) * max_spd, 2)
                w.vy = round((w.vy / spd) * max_spd, 2)

            w.x = round(w.x + w.vx * dt * speed_scale, 1)
            w.y = round(w.y + w.vy * dt * speed_scale, 1)

            if w.domesticated and w.kind in ("horse", "sheep"):
                # Los animales domesticados pastan cerca de las Cabañas / Campos de Cultivo
                home_x, home_y = (230.0, 240.0) if w.kind == "horse" else (600.0, 650.0)
                if abs(w.x - home_x) > 165.0:
                    w.vx = -w.vx
                    w.x = round(_clamp(w.x, home_x - 165.0, home_x + 165.0), 1)
                if abs(w.y - home_y) > 115.0:
                    w.vy = -w.vy
                    w.y = round(_clamp(w.y, home_y - 115.0, home_y + 115.0), 1)
            elif w.kind in ("bird", "horse"):
                if w.x < 35.0 or w.x > self.world_width - 35.0:
                    w.vx = -w.vx
                    w.x = round(_clamp(w.x, 35.0, self.world_width - 35.0), 1)
                if w.y < 35.0 or w.y > self.world_height - 35.0:
                    w.vy = -w.vy
                    w.y = round(_clamp(w.y, 35.0, self.world_height - 35.0), 1)
            elif w.kind == "duck":
                if w.x < 40.0 or w.x > self.world_width - 40.0:
                    w.vx = -w.vx
                    w.x = round(_clamp(w.x, 40.0, self.world_width - 40.0), 1)
                if abs(w.vx) < 5.0:
                    w.vx = 12.0 if random.random() < 0.5 else -12.0
                w.y = round(485.0 + math.sin(w.x * 0.0045) * 42.0, 1)
                w.vy = 0.0
            elif w.kind == "sheep":
                if w.x < 80.0 or w.x > self.world_width - 80.0:
                    w.vx = -w.vx
                    w.x = round(_clamp(w.x, 80.0, self.world_width - 80.0), 1)
                if w.y < 120.0 or w.y > self.world_height - 80.0:
                    w.vy = -w.vy
                    w.y = round(_clamp(w.y, 120.0, self.world_height - 80.0), 1)
            elif w.kind == "fish":
                if abs(w.x - 960.0) > 52.0:
                    w.vx = -w.vx
                    w.x = round(_clamp(w.x, 908.0, 1012.0), 1)
                if abs(w.y - 600.0) > 40.0:
                    w.vy = -w.vy
                    w.y = round(_clamp(w.y, 560.0, 640.0), 1)
            else:
                # Fauna salvaje del Gran Bosque (ciervos, lobos, zorros, osos, conejos)
                min_fx, max_fx = 795.0, min(self.world_width - 35.0, 1175.0)
                min_fy, max_fy = 475.0, min(self.world_height - 35.0, 765.0)
                if w.x < min_fx or w.x > max_fx:
                    w.vx = -w.vx
                    w.x = round(_clamp(w.x, min_fx, max_fx), 1)
                if w.y < min_fy or w.y > max_fy:
                    w.vy = -w.vy
                    w.y = round(_clamp(w.y, min_fy, max_fy), 1)

        # Estaciones reales: Primavera (rebrote de árboles), Invierno (leña y frío)
        if season == "Primavera":
            eco.winter_severity = 0.0
            if eco.trees < eco.max_trees and random.random() < 0.04 * sim_hours:
                eco.trees = min(eco.max_trees, eco.trees + 1)
        elif season == "Invierno":
            eco.winter_severity = 1.0
            burn = (0.35 + 0.08 * len(living)) * sim_hours
            if eco.firewood > 0.0:
                eco.firewood = round(max(0.0, eco.firewood - burn), 2)
            else:
                # Sin leña en invierno: frío severo sobre energía, salud y riesgo de resfrío
                for b in living:
                    b.needs.energy = round(_clamp(b.needs.energy - 1.4 * sim_hours), 1)
                    b.needs.health = round(_clamp(b.needs.health - 1.5 * sim_hours), 1)
                    if not b.is_sick and random.random() < 0.05 * self.civilization.world_rules.sickness_chance_mult * sim_hours:
                        self._infect_being(b, "Resfrío")
        else:
            eco.winter_severity = 0.0

    # ------------------------------------------------------------------
    # Biblioteca Viva: Libros de Legado y Lectura Ancestral
    # ------------------------------------------------------------------
    def _maybe_read_ancestral_book(self, b: Being) -> None:
        now = time.monotonic()
        if (now - self._last_book_read_at.get(b.id, 0.0)) < 35.0:
            return
        unread = [
            bk
            for bk in self.civilization.library_books
            if bk.id not in b.books_read and bk.author != b.name
        ]
        if not unread:
            return
        book = random.choice(unread)
        self._last_book_read_at[b.id] = now
        book.reads += 1
        b.books_read.append(book.id)
        b.needs.knowledge = round(_clamp(b.needs.knowledge + 8.0), 1)
        b.needs.mood = round(_clamp(b.needs.mood + 3.0), 1)
        excerpt = book.content[:95].rstrip()
        self._add_memory(
            b,
            f"Leyó el libro ancestral «{book.title}» de {book.author}: {excerpt}",
            kind="life",
        )
        b.thought = f"Lo que escribió {book.author} en «{book.title}» me ilumina el camino."[:120]
        self._add_feed(
            f"📚 {b.name} leyó el libro ancestral «{book.title}» de {book.author} (+8 conocimiento).",
            kind="info",
            being_id=b.id,
        )

    async def trigger_being_write_book(self, being_id: str) -> Dict[str, Any]:
        being = self.beings.get(being_id)
        if not being:
            raise KeyError(f"Habitante '{being_id}' no encontrado.")
        if not being.alive:
            return {"ok": False, "message": f"{being.name} ya ha fallecido.", "book": None}

        being.ai_thinking = True
        try:
            authored = await self.ai.author_legacy_book(being, self.civilization)
        finally:
            being.ai_thinking = False

        book = BookEntry(
            id=f"book_{uuid.uuid4().hex[:8]}",
            title=authored["title"],
            author=being.name,
            author_role=being.role,
            faction=being.faction,
            content=authored["content"],
            written_at=self.format_time(),
            reads=0,
        )
        self.civilization.library_books.insert(0, book)
        if len(self.civilization.library_books) > 40:
            self.civilization.library_books = self.civilization.library_books[:40]
        self._testament_written.add(being.id)

        being.needs.mood = round(_clamp(being.needs.mood + 8.0), 1)
        being.thought = f"Dejé mi sabiduría escrita en «{book.title}» para quienes vengan después."[:120]
        being.speech = f"Escribí «{book.title}» para la biblioteca."
        being.speech_ttl = 7.0
        self._add_memory(being, f"Escribió el libro de legado «{book.title}» para la Biblioteca Viva.", kind="life")
        self._add_feed(
            f"📖 {being.name} escribió su testamento «{book.title}» para las futuras generaciones.",
            kind="world",
            being_id=being.id,
        )
        return {"ok": True, "book": book.model_dump()}

    # ------------------------------------------------------------------
    # Facciones Filosóficas y Votaciones Democráticas Reales
    # ------------------------------------------------------------------
    def _choose_faction_for_being(self, b: Being) -> str:
        role = (b.role or "").lower()
        pers = (b.circumstances.personality or "").lower()
        amb = (b.circumstances.ambition or "").lower()

        if role in ("erudito", "mentor") or any(k in pers or k in amb for k in ("curios", "filosóf", "sab", "estrell", "bibliot")):
            return "Astrónomos"
        if role in ("agricultor", "curandero", "explorador") or any(k in pers or k in amb for k in ("bosque", "lago", "natur", "soñador", "empát")):
            return "Guardianes del Bosque"
        if role in ("constructor", "comerciante", "artesano", "consejero") or any(k in pers or k in amb for k in ("comerc", "fortun", "constru", "ambicios", "pragmát")):
            return "Arquitectos"
        if role in ("artista",) or any(k in pers or k in amb for k in ("libertad", "alegr", "inquiet", "irónic", "músic", "aventur")):
            return "Rebeldes"
        return random.choice(["Astrónomos", "Guardianes del Bosque", "Arquitectos", "Rebeldes"])

    def _assign_and_sync_factions(self, living: List[Being]) -> None:
        if not self.civilization.factions:
            self.civilization.factions = default_factions()

        counts: Dict[str, int] = {f.name: 0 for f in self.civilization.factions}
        for b in living:
            if not b.faction or b.faction == "Independiente" or b.faction not in counts:
                b.faction = self._choose_faction_for_being(b)
            counts[b.faction] = counts.get(b.faction, 0) + 1

        for f in self.civilization.factions:
            f.members = counts.get(f.name, 0)

    async def hold_faction_vote(self, topic: Optional[str] = None) -> Dict[str, Any]:
        living = self._living_beings()
        if not living:
            return {"ok": False, "message": "No hay habitantes vivos para votar.", "vote": None}

        self._assign_and_sync_factions(living)
        proposer = random.choice(living)
        civ = self.civilization

        proposal_catalog = [
            {
                "topic": "Expandir la civilización hacia nuevas tierras fronterizas",
                "effect": "expand",
                "favored": {"Arquitectos", "Astrónomos"},
                "opposed": {"Guardianes del Bosque"},
            },
            {
                "topic": "Gran jornada de reforestación y protección del bosque",
                "effect": "reforest",
                "favored": {"Guardianes del Bosque", "Rebeldes"},
                "opposed": {"Arquitectos"},
            },
            {
                "topic": "Invertir recursos en becas científicas y la Biblioteca Viva",
                "effect": "school_science",
                "favored": {"Astrónomos", "Arquitectos"},
                "opposed": {"Rebeldes"},
            },
            {
                "topic": "Priorizar cosechas de emergencia y reservas de leña para el invierno",
                "effect": "winter_harvest",
                "favored": {"Guardianes del Bosque", "Arquitectos"},
                "opposed": set(),
            },
            {
                "topic": "Declarar una jornada de libertad artística, música y festival abierto",
                "effect": "festival_art",
                "favored": {"Rebeldes", "Guardianes del Bosque"},
                "opposed": {"Arquitectos"},
            },
            {
                "topic": "Abrir comercio libre y talleres cooperativos sin impuestos",
                "effect": "free_trade",
                "favored": {"Arquitectos", "Rebeldes"},
                "opposed": {"Astrónomos"},
            },
        ]

        custom_t = (topic or "").strip()
        if custom_t:
            tl = custom_t.lower()
            if any(w in tl for w in ("bosque", "árbol", "arbol", "reforest", "natur")):
                chosen = dict(proposal_catalog[1], topic=custom_t)
            elif any(w in tl for w in ("expand", "mapa", "fronter", "tierra")):
                chosen = dict(proposal_catalog[0], topic=custom_t)
            elif any(w in tl for w in ("ciencia", "escuela", "bibliot", "estud")):
                chosen = dict(proposal_catalog[2], topic=custom_t)
            elif any(w in tl for w in ("invierno", "comida", "cosech", "leña")):
                chosen = dict(proposal_catalog[3], topic=custom_t)
            elif any(w in tl for w in ("arte", "músic", "festiv", "libert")):
                chosen = dict(proposal_catalog[4], topic=custom_t)
            else:
                chosen = dict(proposal_catalog[5], topic=custom_t)
        else:
            chosen = random.choice(proposal_catalog)

        votes_for = 0
        votes_against = 0
        for b in living:
            score = 0.0
            if b.id == proposer.id:
                score += 2.0
            if b.faction in chosen["favored"]:
                score += 1.2
            elif b.faction in chosen["opposed"]:
                score -= 1.0
            # Necesidades reales y ánimo influyen en el voto
            if chosen["effect"] == "winter_harvest" and (civ.food < 45 or civ.ecosystem.firewood < 20):
                score += 1.4
            if chosen["effect"] == "festival_art" and b.needs.mood < 65:
                score += 0.9
            score += random.uniform(-0.7, 0.7)

            if score >= 0:
                votes_for += 1
            else:
                votes_against += 1

        passed = votes_for > votes_against
        effect_summary = "Rechazada por mayoría; el debate continuará en futuras asambleas."

        if passed:
            eff = chosen["effect"]
            if eff == "expand" and len(self.zones) < 15:
                exp = await self.expand_map_with_new_zone(being_id=proposer.id)
                zname = exp["zone"]["name"] if exp.get("zone") else "la frontera"
                effect_summary = f"Aprobada: se autorizó la expansión hacia «{zname}»."
            elif eff == "reforest":
                eco = civ.ecosystem
                eco.trees = min(eco.max_trees, eco.trees + 6)
                for b in living:
                    b.needs.mood = round(_clamp(b.needs.mood + 5.0), 1)
                effect_summary = f"Aprobada: se plantaron 6 árboles nuevos (bosque: {eco.trees}/{eco.max_trees})."
            elif eff == "school_science":
                civ.science = round(civ.science + 15.0, 2)
                for b in living:
                    b.needs.knowledge = round(_clamp(b.needs.knowledge + 4.0), 1)
                effect_summary = "Aprobada: +15 ciencia y estímulo educativo para todos los habitantes."
            elif eff == "winter_harvest":
                civ.food = round(min(500.0, civ.food + 22.0), 2)
                civ.ecosystem.firewood = round(min(120.0, civ.ecosystem.firewood + 14.0), 2)
                effect_summary = "Aprobada: +22 comida y +14 leña almacenadas para resistir el invierno."
            elif eff == "festival_art":
                self.weather = "festival"
                for b in living:
                    b.needs.mood = round(_clamp(b.needs.mood + 12.0), 1)
                    b.needs.social = round(_clamp(b.needs.social + 8.0), 1)
                effect_summary = "Aprobada: ¡se celebra un festival de libertad artística en todo el pueblo!"
            else:
                civ.materials = round(min(500.0, civ.materials + 18.0), 2)
                for b in living:
                    b.needs.wealth = round(_clamp(b.needs.wealth + 8.0), 1)
                effect_summary = "Aprobada: +18 materiales comunes y prosperidad comercial."

        record = VoteRecord(
            id=f"vote_{uuid.uuid4().hex[:8]}",
            topic=str(chosen["topic"]),
            proposed_by=proposer.name,
            faction=proposer.faction,
            votes_for=votes_for,
            votes_against=votes_against,
            passed=passed,
            summary=effect_summary,
            time=self.format_time(),
        )
        civ.votes.insert(0, record)
        if len(civ.votes) > 25:
            civ.votes = civ.votes[:25]

        verdict_tag = "✅ APROBADA" if passed else "❌ RECHAZADA"
        self._add_feed(
            f"🗳️ Votación ({proposer.faction}): «{record.topic}» — A favor: {votes_for} · En contra: {votes_against} [{verdict_tag}]. {effect_summary}",
            kind="world",
            being_id=proposer.id,
        )
        for b in living:
            self._add_memory(
                b,
                f"Participó en la votación «{record.topic[:65]}» ({'aprobada' if passed else 'rechazada'} {votes_for}-{votes_against}).",
                kind="event",
            )
        return {"ok": True, "vote": record.model_dump()}

    # ------------------------------------------------------------------
    # Economía Real: Trueque y Caridad Autónoma entre Habitantes
    # ------------------------------------------------------------------
    def _maybe_trade_and_charity(self, living: List[Being], now: float) -> None:
        if len(living) < 2 or (now - self._last_trade_at) < 14.0:
            return

        for i in range(len(living)):
            a = living[i]
            for j in range(i + 1, len(living)):
                b = living[j]
                if math.hypot(a.x - b.x, a.y - b.y) > 95.0:
                    continue

                # 1. Caridad médica: donar hierbas a un vecino enfermo
                for donor, receiver in ((a, b), (b, a)):
                    if receiver.is_sick and donor.inventory.get("hierbas", 0) >= 1:
                        donor.inventory["hierbas"] -= 1
                        receiver.needs.health = round(_clamp(receiver.needs.health + 12.0), 1)
                        self._bump_affinity(donor, receiver, 10, f"Donó hierbas medicinales a {receiver.name}.")
                        self._add_memory(donor, f"Donó hierbas medicinales a {receiver.name} cuando estaba enfermo.", kind="social")
                        self._add_memory(receiver, f"Recibió hierbas curativas de {donor.name} (+12 salud).", kind="social")
                        self._add_feed(
                            f"🌿💚 {donor.name} donó hierbas medicinales a {receiver.name} (+12 salud).",
                            kind="social",
                            being_id=donor.id,
                        )
                        self._last_trade_at = now
                        return

                # 2. Compartir o intercambiar comida con un vecino hambriento
                for donor, receiver in ((a, b), (b, a)):
                    if receiver.needs.hunger < 38.0 and (
                        donor.inventory.get("pan", 0) >= 2 or donor.inventory.get("trigo", 0) >= 2
                    ):
                        item = "pan" if donor.inventory.get("pan", 0) >= 2 else "trigo"
                        donor.inventory[item] -= 1
                        if item == "pan":
                            receiver.needs.hunger = round(_clamp(receiver.needs.hunger + 22.0), 1)
                        else:
                            receiver.inventory["trigo"] = min(15, receiver.inventory.get("trigo", 0) + 1)
                        if receiver.needs.wealth >= 6.0:
                            receiver.needs.wealth = round(_clamp(receiver.needs.wealth - 4.0), 1)
                            donor.needs.wealth = round(_clamp(donor.needs.wealth + 4.0), 1)
                        self._bump_affinity(donor, receiver, 8, f"Compartió {item} con {receiver.name}.")
                        self._add_memory(donor, f"Compartió {item} con {receiver.name} cuando tenía hambre.", kind="social")
                        self._add_memory(receiver, f"Recibió {item} de {donor.name} en un momento difícil.", kind="social")
                        self._add_feed(
                            f"🍞🤝 {donor.name} compartió {item} con {receiver.name}.",
                            kind="social",
                            being_id=donor.id,
                        )
                        self._last_trade_at = now
                        return

                # 3. Trueque ocasional de madera por pan o herramientas
                for trader_a, trader_b in ((a, b), (b, a)):
                    if trader_b.inventory.get("madera", 0) >= 2 and (
                        trader_a.inventory.get("pan", 0) >= 2 or trader_a.inventory.get("herramientas", 0) >= 2
                    ):
                        give_item = "herramientas" if trader_a.inventory.get("herramientas", 0) >= 2 else "pan"
                        trader_a.inventory[give_item] -= 1
                        trader_b.inventory[give_item] = min(15, trader_b.inventory.get(give_item, 0) + 1)
                        trader_b.inventory["madera"] -= 1
                        trader_a.inventory["madera"] = min(15, trader_a.inventory.get("madera", 0) + 1)
                        self._bump_affinity(trader_a, trader_b, 4, f"Trueque de {give_item} por madera.")
                        self._add_feed(
                            f"⚖️ {trader_a.name} y {trader_b.name} hicieron trueque: {give_item} ↔ madera.",
                            kind="social",
                            being_id=trader_a.id,
                        )
                        self._last_trade_at = now
                        return

    def _bump_affinity(self, a: Being, b: Being, delta: int, note: str) -> None:
        rel_ab = a.relationships.get(b.id) or Relationship(name=b.name, affinity=0, note="")
        rel_ab.affinity = max(-100, min(100, rel_ab.affinity + delta))
        rel_ab.note = note
        a.relationships[b.id] = rel_ab

        rel_ba = b.relationships.get(a.id) or Relationship(name=a.name, affinity=0, note="")
        rel_ba.affinity = max(-100, min(100, rel_ba.affinity + delta))
        rel_ba.note = note.replace(b.name, a.name)
        b.relationships[a.id] = rel_ba

    # ------------------------------------------------------------------
    # Evolución Estética Viva (CSS generado por habitantes IA)
    # ------------------------------------------------------------------
    async def evolve_world_style(self, being_id: Optional[str] = None) -> Dict[str, Any]:
        living = self._living_beings()
        being: Optional[Being] = self.beings.get(being_id) if being_id else None
        if being is None and living:
            creative = [
                b for b in living if b.role in ("Artista", "Artesano", "Erudito", "Constructor") or b.faction == "Rebeldes"
            ]
            being = random.choice(creative) if creative else random.choice(living)
        if not being:
            return {"ok": False, "message": "No hay habitantes vivos para diseñar un estilo."}
        if not being.alive:
            return {"ok": False, "message": f"{being.name} ha fallecido."}

        being.ai_thinking = True
        try:
            authored = await self.ai.author_aesthetic_css(being, self.civilization)
        finally:
            being.ai_thinking = False

        css = authored["css"]
        theme_name = authored["theme_name"]
        ok, reason = sanitize_custom_css(css)
        if not ok:
            self._add_feed(
                f"🛡️❌ Estilo «{theme_name}» de {being.name} bloqueado por seguridad CSS: {reason}",
                kind="event",
                being_id=being.id,
            )
            return {"ok": False, "message": reason, "theme_name": theme_name}

        self.civilization.custom_css = css
        self.civilization.theme_name = theme_name
        self.civilization.theme_author = being.name

        try:
            theme_dir = PROJECT_ROOT / "world_plugins"
            theme_dir.mkdir(parents=True, exist_ok=True)
            header = f"/* Tema: {theme_name} | Autor: {being.name} | {self.format_time()} */\n"
            (theme_dir / "world_theme.css").write_text(header + css + "\n", encoding="utf-8")
        except Exception as exc:
            error_journal.record(source="simulation", message=f"No se pudo guardar world_theme.css: {exc}", exc=exc, level="warning")

        being.needs.mood = round(_clamp(being.needs.mood + 6.0), 1)
        being.thought = f"Rediseñé la atmósfera del universo con el estilo «{theme_name}»."[:120]
        being.speech = f"¡Nuevo estilo del universo: «{theme_name}»!"
        being.speech_ttl = 6.5
        self._add_memory(being, f"Rediseñó la estética del universo: «{theme_name}».", kind="life")
        self._add_feed(
            f"🎨 {being.name} rediseñó la estética del universo: «{theme_name}».",
            kind="world",
            being_id=being.id,
        )
        return {
            "ok": True,
            "theme_name": theme_name,
            "theme_author": being.name,
            "custom_css": css,
            "rationale": authored.get("rationale", ""),
        }

    def reset_world_style(self) -> Dict[str, Any]:
        self.civilization.custom_css = ""
        self.civilization.theme_name = "Estilo Original"
        self.civilization.theme_author = ""
        self._add_feed("🎨 Estética del universo restaurada al Estilo Original.", kind="info")
        return {
            "ok": True,
            "theme_name": self.civilization.theme_name,
            "theme_author": "",
            "custom_css": "",
        }

    def reset_world(self) -> WorldSnapshot:
        self._generation += 1
        for task in list(self._bg_tasks):
            task.cancel()
        self._bg_tasks.clear()
        self._testament_written.clear()
        self._last_book_read_at.clear()
        self._init_starter_world()
        return self.get_snapshot()

    # ------------------------------------------------------------------
    # Snapshot y Persistencia
    # ------------------------------------------------------------------
    def get_snapshot(self) -> WorldSnapshot:
        return WorldSnapshot(
            day=self.day,
            hour=round(self.hour, 2),
            time_str=self.format_time(),
            weather=self.weather,
            paused=self.paused,
            speed=self.speed,
            world_width=self.world_width,
            world_height=self.world_height,
            zones=list(self.zones),
            beings=list(self.beings.values()),
            feed=list(self.feed[:35]),
            ai_config=self.ai.get_public_config(),
            civilization=self.civilization,
            visitor=self.visitor,
            visitors=list(self.visitors.values()),
            collectibles=list(self.collectibles.values()),
            missions=list(self.missions),
            leaderboard=self.get_leaderboard(),
            visitor_structures=list(self.visitor_structures),
            race=self.race,
            plaza_notes=list(self.plaza_notes),
            community_goal=self.community_goal,
            daily_relic=self.daily_relic,
        )

    def get_ws_signature(self) -> tuple:
        """Firma ligera para detectar cambios estructurales y evitar mandar el estado completo en cada tick."""
        civ = self.civilization
        return (
            len(self.beings),
            self.world_width,
            self.world_height,
            len(self.zones),
            self.feed[0].id if self.feed else "",
            civ.era,
            civ.season,
            civ.theme_name,
            len(civ.buildings),
            sum(1 for b in civ.buildings if b.completed),
            len(civ.inventions),
            len(civ.plugins),
            len(civ.code_proposals),
            len(civ.library_books),
            len(civ.votes),
            len(civ.deceased),
            sum(len(b.chat_history) for b in self.beings.values()),
            len(self.visitors),
            len(self.collectibles),
            len(self.visitor_structures),
            len(civ.newspapers),
            civ.active_epic_event,
            self.race.active,
            len(self.race.best_times),
            len(self.plaza_notes),
            self.plaza_notes[-1].id if self.plaza_notes else "",
            self.community_goal.id,
            self.community_goal.progress,
            self.community_goal.completed_count,
            self.daily_relic.day,
            len(self.daily_relic.found_by),
        )

    def get_delta_snapshot(self) -> Dict[str, Any]:
        """Paquete liviano (~10x menor) para ticks intermedios de /ws: posiciones, acciones y fauna."""
        return {
            "type": "delta",
            "day": self.day,
            "hour": round(self.hour, 2),
            "time_str": self.format_time(),
            "weather": self.weather,
            "paused": self.paused,
            "speed": self.speed,
            "beings": [
                {
                    "id": b.id,
                    "x": b.x,
                    "y": b.y,
                    "target_x": b.target_x,
                    "target_y": b.target_y,
                    "zone": b.zone,
                    "transport": b.transport,
                    "speech": b.speech,
                    "speech_ttl": b.speech_ttl,
                    "ai_thinking": b.ai_thinking,
                    "alive": b.alive,
                    "is_sick": b.is_sick,
                    "current_action": b.current_action,
                    "action_label": b.action_label,
                    "thought": b.thought,
                }
                for b in self.beings.values()
            ],
            "wildlife": [w.model_dump() for w in self.civilization.ecosystem.wildlife],
            "visitor": self.visitor.model_dump(),
            "visitors": [v.model_dump() for v in self.visitors.values()],
            "collectibles": [c.model_dump() for c in self.collectibles.values()],
            "active_epic_event": self.civilization.active_epic_event,
            "race": self.race.model_dump(),
            "plaza_notes": [n.model_dump() for n in self.plaza_notes],
            "community_goal": self.community_goal.model_dump(),
            "daily_relic": self.daily_relic.model_dump(),
        }

    # ------------------------------------------------------------------
    # Periódico Diario Automático de la Civilización (0 tokens IA)
    # ------------------------------------------------------------------
    def _publish_daily_newspaper(self, finished_day: int, inaugural: bool = False) -> NewspaperIssue:
        civ = self.civilization
        day_prefix = f"Día {finished_day} "
        priority_tokens = ("🌑", "☄️", "⛵", "🏛️", "🔬", "🏗️", "👶", "🕯️", "🗳️", "🌐", "🎁", "📖", "🗺️", "🎨")

        day_items = [f.text for f in self.feed if f.time.startswith(day_prefix)]
        if not day_items:
            day_items = [f.text for f in self.feed[:8]]

        prioritized = [t for t in day_items if any(tok in t for tok in priority_tokens)]
        others = [t for t in day_items if t not in prioritized]
        highlights = (prioritized + others)[:5]

        if inaugural and not highlights:
            highlights = [
                f"El asentamiento {civ.name} abre sus puertas en {civ.season}.",
                "Los primeros habitantes exploran el valle y planifican sus obras.",
            ]

        headline = f"Día {finished_day}: {civ.name} avanza en la era de {civ.era}"
        if inaugural:
            headline = f"Edición Inaugural · Día {finished_day}: Nace el Diario de {civ.name}"
        elif prioritized:
            top = prioritized[0]
            if "🌑" in top:
                headline = f"Día {finished_day}: Un eclipse solar deslumbra a {civ.name}"
            elif "☄️" in top:
                headline = f"Día {finished_day}: ¡Meteoritos luminosos caen sobre el valle!"
            elif "⛵" in top:
                headline = f"Día {finished_day}: Un barco mercante atraca en la Gran Laguna"
            elif "🏛️" in top:
                headline = f"Día {finished_day}: ¡{civ.name} alcanza la era de {civ.era}!"
            elif "👶" in top or "✨ Nació" in top:
                headline = f"Día {finished_day}: Nueva vida alegra el futuro de {civ.name}"
            elif "🌐" in top or "🔬" in top:
                headline = f"Día {finished_day}: Nuevos inventos y ciencia iluminan {civ.name}"
            elif "🕯️" in top:
                headline = f"Día {finished_day}: {civ.name} honra la memoria de sus mayores"

        lb = self.get_leaderboard(limit=1)
        top_visitor = f"{lb[0].name} ({lb[0].points} pts)" if lb else ""

        issue = NewspaperIssue(
            day=finished_day,
            headline=headline,
            highlights=highlights,
            population=len(self._living_beings()),
            era=civ.era,
            season=civ.season,
            top_visitor=top_visitor,
            created_at=self.format_time(),
        )
        civ.newspapers.insert(0, issue)
        if len(civ.newspapers) > 15:
            civ.newspapers = civ.newspapers[:15]
        return issue

    # ------------------------------------------------------------------
    # Presencia Multi-Visitante 3D (Admin + Invitados en tiempo real)
    # ------------------------------------------------------------------
    def _prune_stale_visitors(self, now: float) -> None:
        if not self._visitor_last_seen:
            return
        stale = [vid for vid, ts in self._visitor_last_seen.items() if (now - ts) > 12.0]
        for vid in stale:
            self._visitor_last_seen.pop(vid, None)
            self.visitors.pop(vid, None)

    def update_visitor_presence(
        self,
        visitor_id: str,
        active: bool = True,
        x: Optional[float] = None,
        y: Optional[float] = None,
        yaw: Optional[float] = None,
        name: Optional[str] = None,
        is_admin: bool = False,
    ) -> List[VisitorPresence]:
        vid = (visitor_id or "").strip()[:36]
        if not vid:
            return list(self.visitors.values())

        if not active:
            self.visitors.pop(vid, None)
            self._visitor_last_seen.pop(vid, None)
            if is_admin:
                self.visitor.active = False
            return list(self.visitors.values())

        now = time.monotonic()
        self._prune_stale_visitors(now)

        palette = ("#38bdf8", "#a78bfa", "#f472b6", "#34d399", "#fb923c", "#facc15", "#22d3ee")
        existing = self.visitors.get(vid)

        if existing is None:
            if len(self.visitors) >= 50:
                return list(self.visitors.values())
            self._visitor_seq += 1
            clean_name = (name or "").strip()[:28] or ("Admin" if is_admin else f"Viajero {self._visitor_seq}")
            color = "#f59e0b" if is_admin else palette[(self._visitor_seq - 1) % len(palette)]
            prof = self._get_or_create_visitor_profile(vid, clean_name)
            self._unlock_achievement(prof, "explorer")
            existing = VisitorPresence(
                id=vid,
                name=clean_name,
                x=600.0,
                y=400.0,
                yaw=0.0,
                is_admin=is_admin,
                color=color,
                points=int(prof["points"]),
                rank=str(prof["rank"]),
                cosmetic=str(prof["cosmetic"]),
                mount=str(prof.get("mount", "none")),
                pet=str(prof.get("pet", "none")),
                inventory=dict(prof["inventory"]),
                achievements=list(prof["achievements"]),
                fish_caught=int(prof["fish_caught"]),
                total_collected=int(prof["total_collected"]),
                streak_days=int(prof.get("streak_days", 0)),
                last_daily_bonus_ts=float(prof.get("last_daily_bonus_ts", 0.0)),
            )
            self.visitors[vid] = existing
            if x is not None:
                existing.x = round(_clamp(float(x), 30.0, self.world_width - 30.0), 1)
            if y is not None:
                existing.y = round(_clamp(float(y), 30.0, self.world_height - 30.0), 1)
        else:
            existing.is_admin = is_admin
            if is_admin:
                existing.color = "#f59e0b"
            prof = self._get_or_create_visitor_profile(vid, existing.name)
            self._unlock_achievement(prof, "explorer")
            if name is not None and name.strip():
                existing.name = name.strip()[:28]
                prof["name"] = existing.name

            new_x = round(_clamp(float(x), 30.0, self.world_width - 30.0), 1) if x is not None else existing.x
            new_y = round(_clamp(float(y), 30.0, self.world_height - 30.0), 1) if y is not None else existing.y
            # Anti-cheat de teletransporte/fast-travel durante carrera activa
            if vid in self._race_runs and math.hypot(new_x - existing.x, new_y - existing.y) > 260.0:
                self._race_runs.pop(vid, None)
            existing.x = new_x
            existing.y = new_y
            self._sync_profile_to_presence(vid)

        if yaw is not None:
            existing.yaw = round(float(yaw), 3)

        self._visitor_last_seen[vid] = now

        if is_admin:
            self.visitor.active = True
            self.visitor.x = existing.x
            self.visitor.y = existing.y
            if name is not None and name.strip():
                self.visitor.name = existing.name

        return list(self.visitors.values())

    # ------------------------------------------------------------------
    # Gameplay de Visitantes 3D: Coleccionables, Misiones, Donaciones, Emotes y Cosméticos (0 tokens IA)
    # ------------------------------------------------------------------
    @staticmethod
    def _rank_for_points(points: int) -> str:
        if points >= 160:
            return "Héroe de Alba"
        if points >= 80:
            return "Guardián"
        if points >= 30:
            return "Explorador"
        return "Forastero"

    def _get_or_create_visitor_profile(self, visitor_id: str, default_name: str = "Viajero") -> Dict[str, Any]:
        prof = self._visitor_profiles.get(visitor_id)
        if prof is None:
            prof = {
                "visitor_id": visitor_id,
                "name": default_name[:28],
                "points": 0,
                "rank": "Forastero",
                "cosmetic": "none",
                "mount": "none",
                "pet": "none",
                "inventory": {"fish": 0, "herbs": 0, "wood": 0, "treasures": 0},
                "mission_progress": {"herbs": 0, "fish": 0, "treasure": 0, "wood": 0, "donate": 0},
                "achievements": [],
                "fish_caught": 0,
                "total_collected": 0,
                "streak_days": 0,
                "last_daily_bonus_ts": 0.0,
                "last_emote_at": 0.0,
            }
            self._visitor_profiles[visitor_id] = prof
        return prof

    def _unlock_achievement(self, prof: Dict[str, Any], ach_id: str) -> List[Dict[str, str]]:
        if ach_id not in ACHIEVEMENT_DEFS:
            return []
        achs = prof.setdefault("achievements", [])
        if ach_id in achs:
            return []
        achs.append(ach_id)
        self._sync_profile_to_presence(str(prof["visitor_id"]))
        return [dict(ACHIEVEMENT_DEFS[ach_id])]

    def _sync_profile_to_presence(self, visitor_id: str) -> None:
        prof = self._visitor_profiles.get(visitor_id)
        vis = self.visitors.get(visitor_id)
        if prof and vis:
            vis.points = int(prof["points"])
            vis.rank = str(prof["rank"])
            vis.cosmetic = str(prof["cosmetic"])
            vis.mount = str(prof.get("mount", "none"))
            vis.pet = str(prof.get("pet", "none"))
            vis.inventory = dict(prof["inventory"])
            vis.achievements = list(prof.get("achievements", []))
            vis.fish_caught = int(prof.get("fish_caught", 0))
            vis.total_collected = int(prof.get("total_collected", 0))
            vis.streak_days = int(prof.get("streak_days", 0))
            vis.last_daily_bonus_ts = float(prof.get("last_daily_bonus_ts", 0.0))

    def _ensure_collectibles_and_missions(self, force: bool = False) -> None:
        self._last_collectible_spawn_at = time.monotonic()

        if not self.missions:
            self.missions = [
                VisitorMission(
                    id="m_herbs",
                    title="Juntá 3 hierbas en el Gran Bosque",
                    kind="herbs",
                    target_count=3,
                    reward_points=35,
                ),
                VisitorMission(
                    id="m_fish",
                    title="Pescá 2 peces en los ríos o la Gran Laguna",
                    kind="fish",
                    target_count=2,
                    reward_points=30,
                ),
                VisitorMission(
                    id="m_treasure",
                    title="Encontrá 1 cofre del tesoro oculto",
                    kind="treasure",
                    target_count=1,
                    reward_points=45,
                ),
                VisitorMission(
                    id="m_donate",
                    title="Doná 2 recursos para ayudar al pueblo",
                    kind="donate",
                    target_count=2,
                    reward_points=40,
                ),
            ]

        if not force and len(self.collectibles) >= 13:
            return

        counts = {"herbs": 0, "fish": 0, "treasure": 0, "wood": 0}
        for c in self.collectibles.values():
            if c.kind in counts:
                counts[c.kind] += 1

        # 4 hierbas en el Gran Bosque (x: 840..1120, y: 510..710)
        while counts["herbs"] < 4:
            cid = f"col_h_{uuid.uuid4().hex[:6]}"
            self.collectibles[cid] = WorldCollectible(
                id=cid,
                kind="herbs",
                label="Hierbas Medicinales",
                x=round(random.uniform(840.0, min(self.world_width - 45.0, 1120.0)), 1),
                y=round(random.uniform(510.0, min(self.world_height - 45.0, 710.0)), 1),
                points=10,
            )
            counts["herbs"] += 1

        # 4 peces en el río principal (y ≈ 485 + sin(x*0.0045)*42) y Gran Laguna SE
        while counts["fish"] < 4:
            cid = f"col_f_{uuid.uuid4().hex[:6]}"
            if counts["fish"] == 3:
                fx = round(_clamp(self.world_width - 185.0 + random.uniform(-45.0, 45.0), 60.0, self.world_width - 45.0), 1)
                fy = round(_clamp(self.world_height - 140.0 + random.uniform(-38.0, 38.0), 60.0, self.world_height - 45.0), 1)
            else:
                fx = round(random.uniform(140.0, self.world_width - 160.0), 1)
                fy = round(_clamp(485.0 + math.sin(fx * 0.0045) * 42.0 + random.uniform(-14.0, 14.0), 60.0, self.world_height - 50.0), 1)
            self.collectibles[cid] = WorldCollectible(
                id=cid,
                kind="fish",
                label="Pez de Río",
                x=fx,
                y=fy,
                points=12,
            )
            counts["fish"] += 1

        # 3 cofres del tesoro (1 en la isla de la Gran Laguna, 2 en esquinas/frontera)
        treasure_spots = [
            (round(max(60.0, self.world_width - 217.0), 1), round(max(60.0, self.world_height - 154.0), 1)),
            (round(random.uniform(70.0, 175.0), 1), round(random.uniform(660.0, self.world_height - 50.0), 1)),
            (round(random.uniform(self.world_width - 180.0, self.world_width - 55.0), 1), round(random.uniform(70.0, 180.0), 1)),
        ]
        while counts["treasure"] < 3:
            cid = f"col_t_{uuid.uuid4().hex[:6]}"
            tx, ty = treasure_spots[counts["treasure"] % len(treasure_spots)]
            self.collectibles[cid] = WorldCollectible(
                id=cid,
                kind="treasure",
                label="Cofre del Tesoro",
                x=tx,
                y=ty,
                points=25,
            )
            counts["treasure"] += 1

        # 4 pilas de madera cerca del borde del bosque / frontera
        while counts["wood"] < 4:
            cid = f"col_w_{uuid.uuid4().hex[:6]}"
            self.collectibles[cid] = WorldCollectible(
                id=cid,
                kind="wood",
                label="Leña y Troncos",
                x=round(random.uniform(760.0, self.world_width - 55.0), 1),
                y=round(random.uniform(360.0, min(self.world_height - 45.0, 720.0)), 1),
                points=10,
            )
            counts["wood"] += 1

    def get_leaderboard(self, limit: int = 10) -> List[LeaderboardEntry]:
        ranked = sorted(
            self._visitor_profiles.values(),
            key=lambda p: (int(p.get("points", 0)), p.get("name", "")),
            reverse=True,
        )
        entries: List[LeaderboardEntry] = []
        for p in ranked:
            if int(p.get("points", 0)) <= 0 and p["visitor_id"] not in self.visitors:
                continue
            entries.append(
                LeaderboardEntry(
                    visitor_id=str(p["visitor_id"]),
                    name=str(p["name"]),
                    points=int(p["points"]),
                    rank=str(p["rank"]),
                    cosmetic=str(p["cosmetic"]),
                )
            )
            if len(entries) >= limit:
                break
        return entries

    def _advance_visitor_mission(self, prof: Dict[str, Any], kind: str) -> Optional[Dict[str, Any]]:
        prog = prof["mission_progress"]
        prog[kind] = int(prog.get(kind, 0)) + 1
        for m in self.missions:
            if m.kind == kind and prog[kind] >= m.target_count:
                prog[kind] = 0
                prof["points"] = int(prof["points"]) + m.reward_points
                prof["rank"] = self._rank_for_points(int(prof["points"]))
                return {"id": m.id, "title": m.title, "reward_points": m.reward_points}
        return None

    def visitor_collect(
        self,
        visitor_id: str,
        collectible_id: str,
        bonus_quality: str = "normal",
    ) -> Dict[str, Any]:
        col = self.collectibles.get(collectible_id)
        if not col:
            return {"ok": False, "message": "Ese recurso ya fue recogido por otro viajero."}

        vis = self.visitors.get(visitor_id)
        if vis is not None:
            dist = math.hypot(vis.x - col.x, vis.y - col.y)
            if dist > 135.0:
                return {"ok": False, "message": "Acercate un poco más para recoger ese recurso."}

        self.collectibles.pop(collectible_id, None)
        prof = self._get_or_create_visitor_profile(visitor_id, vis.name if vis else "Viajero")
        inv_key = "treasures" if col.kind == "treasure" else col.kind
        prof["inventory"][inv_key] = int(prof["inventory"].get(inv_key, 0)) + 1
        prof["total_collected"] = int(prof.get("total_collected", 0)) + 1

        newly: List[Dict[str, str]] = []
        legendary_catch = False
        base_points = int(col.points)

        if col.kind == "fish":
            prof["fish_caught"] = int(prof.get("fish_caught", 0)) + 1
            if (bonus_quality or "").strip().lower() == "perfect":
                base_points = 30
                legendary_catch = True
                self._add_feed(f"🐟 ¡{prof['name']} pescó un Pez Legendario de Alba! (+30 pts)", kind="world")
                newly.extend(self._unlock_achievement(prof, "angler"))
            if prof["fish_caught"] >= 3:
                newly.extend(self._unlock_achievement(prof, "angler"))

        if prof["total_collected"] >= 5:
            newly.extend(self._unlock_achievement(prof, "gatherer"))

        old_rank = str(prof["rank"])
        prof["points"] = int(prof["points"]) + base_points
        prof["rank"] = self._rank_for_points(int(prof["points"]))

        completed_mission = self._advance_visitor_mission(prof, col.kind)
        rank_up = str(prof["rank"]) if str(prof["rank"]) != old_rank else ""
        self._sync_profile_to_presence(visitor_id)

        if len(self.collectibles) < 12:
            self._ensure_collectibles_and_missions(force=True)

        if completed_mission:
            self._add_feed(
                f"🏅 {prof['name']} completó la misión «{completed_mission['title']}» (+{completed_mission['reward_points']} pts)!",
                kind="world",
            )
        if rank_up:
            self._add_feed(f"⭐ ¡{prof['name']} ascendió al rango de {rank_up}!", kind="world")

        return {
            "ok": True,
            "collected": col.model_dump(),
            "points_gained": base_points + (completed_mission["reward_points"] if completed_mission else 0),
            "legendary_catch": legendary_catch,
            "new_achievements": newly,
            "mission_completed": completed_mission,
            "rank_up": rank_up,
            "points": prof["points"],
            "rank": prof["rank"],
            "inventory": dict(prof["inventory"]),
            "leaderboard": [e.model_dump() for e in self.get_leaderboard()],
        }

    def visitor_donate(self, visitor_id: str, item: str) -> Dict[str, Any]:
        clean_item = (item or "").strip().lower()
        if clean_item not in ("fish", "herbs", "wood", "treasures"):
            return {"ok": False, "message": "Recurso inválido. Usa: fish, herbs, wood o treasures."}

        vis = self.visitors.get(visitor_id)
        prof = self._get_or_create_visitor_profile(visitor_id, vis.name if vis else "Viajero")
        if int(prof["inventory"].get(clean_item, 0)) < 1:
            return {"ok": False, "message": f"No tenés '{clean_item}' en tu mochila para donar."}

        prof["inventory"][clean_item] -= 1
        civ = self.civilization
        living = self._living_beings()
        effect_msg = ""

        if clean_item == "fish":
            civ.food = round(min(500.0, civ.food + 12.0), 2)
            effect_msg = "+12 comida para el pueblo"
        elif clean_item == "herbs":
            sick = [b for b in living if b.is_sick]
            if sick:
                target = sick[0]
                target.is_sick = False
                target.illness = ""
                target.needs.health = round(_clamp(target.needs.health + 18.0), 1)
                effect_msg = f"curó a {target.name} (+18 salud)"
            elif living:
                target = min(living, key=lambda b: b.needs.health)
                target.needs.health = round(_clamp(target.needs.health + 8.0), 1)
                effect_msg = f"+8 salud para {target.name}"
            else:
                effect_msg = "hierbas guardadas en la enfermería"
        elif clean_item == "wood":
            civ.materials = round(min(500.0, civ.materials + 10.0), 2)
            civ.ecosystem.firewood = round(min(120.0, civ.ecosystem.firewood + 8.0), 2)
            effect_msg = "+10 materiales y +8 leña"
        else:  # treasures
            civ.science = round(civ.science + 20.0, 2)
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 15.0), 1)
            effect_msg = "+20 ciencia y +15 ánimo general"

        old_rank = str(prof["rank"])
        prof["points"] = int(prof["points"]) + 20
        prof["rank"] = self._rank_for_points(int(prof["points"]))
        completed_mission = self._advance_visitor_mission(prof, "donate")
        newly = self._unlock_achievement(prof, "generous")

        # Contribución a la Meta Comunitaria Cooperativa
        cg = self.community_goal
        contributes = (
            (cg.kind == "wood" and clean_item == "wood")
            or (cg.kind == "food" and clean_item in ("herbs", "fish"))
            or (cg.kind == "any")
        )
        goal_completed = False
        if contributes:
            cg.progress += 1
            donor_name = str(prof["name"])
            if donor_name not in cg.contributors and len(cg.contributors) < 12:
                cg.contributors.append(donor_name)

            if cg.progress >= cg.target:
                goal_completed = True
                completed_title = cg.title
                if cg.kind == "wood":
                    civ.ecosystem.firewood = round(min(120.0, civ.ecosystem.firewood + 25.0), 2)
                    for b in living:
                        b.needs.mood = round(_clamp(b.needs.mood + 10.0), 1)
                elif cg.kind == "food":
                    civ.food = round(min(500.0, civ.food + 30.0), 2)
                    for b in living:
                        b.needs.energy = round(_clamp(b.needs.energy + 10.0), 1)
                        b.needs.health = round(_clamp(b.needs.health + 10.0), 1)
                else:
                    civ.materials = round(min(500.0, civ.materials + 20.0), 2)
                    civ.food = round(min(500.0, civ.food + 20.0), 2)
                    for b in living:
                        b.needs.mood = round(_clamp(b.needs.mood + 10.0), 1)

                prof["points"] = int(prof["points"]) + 25
                prof["rank"] = self._rank_for_points(int(prof["points"]))
                self._add_feed(
                    f"🎆 ¡META COMUNITARIA COMPLETADA! {completed_title} — ¡Fuegos artificiales sobre Alba! (+25 pts)",
                    kind="world",
                )
                new_completed = cg.completed_count + 1
                nxt = COMMUNITY_GOAL_TEMPLATES[new_completed % len(COMMUNITY_GOAL_TEMPLATES)]
                self.community_goal = CommunityGoal(
                    id=f"goal-{new_completed + 1}",
                    title=str(nxt["title"]),
                    kind=str(nxt["kind"]),
                    target=int(nxt["target"]),
                    progress=0,
                    contributors=[],
                    completed_count=new_completed,
                    last_completed_at=time.time(),
                )

        rank_up = str(prof["rank"]) if str(prof["rank"]) != old_rank else ""
        self._sync_profile_to_presence(visitor_id)

        self._add_feed(f"🎁 {prof['name']} donó {clean_item} a {civ.name}: {effect_msg} (+20 pts).", kind="world")
        if completed_mission:
            self._add_feed(
                f"🏅 {prof['name']} completó «{completed_mission['title']}» (+{completed_mission['reward_points']} pts)!",
                kind="world",
            )
        if rank_up:
            self._add_feed(f"⭐ ¡{prof['name']} ascendió al rango de {rank_up}!", kind="world")

        return {
            "ok": True,
            "effect": effect_msg,
            "points": prof["points"],
            "rank": prof["rank"],
            "rank_up": rank_up,
            "mission_completed": completed_mission,
            "new_achievements": newly,
            "goal_completed": goal_completed,
            "community_goal": self.community_goal.model_dump(),
            "inventory": dict(prof["inventory"]),
            "leaderboard": [e.model_dump() for e in self.get_leaderboard()],
        }

    def visitor_emote_or_chat(
        self,
        visitor_id: str,
        emote: Optional[str] = None,
        chat: Optional[str] = None,
    ) -> Dict[str, Any]:
        vis = self.visitors.get(visitor_id)
        if vis is None:
            return {"ok": False, "message": "Entrá en modo 3D primero para enviar gestos o mensajes."}

        prof = self._get_or_create_visitor_profile(visitor_id, vis.name)
        now = time.monotonic()
        if (now - float(prof.get("last_emote_at", 0.0))) < 1.5:
            return {"ok": False, "message": "Esperá un instante antes de enviar otro mensaje o gesto."}

        clean_emote = (emote or "").strip()[:8]
        raw_chat = (chat or "").replace("\r", " ").replace("\n", " ").replace("<", "").replace(">", "").strip()
        clean_chat = raw_chat[:90]

        if not clean_emote and not clean_chat:
            return {"ok": False, "message": "Enviá un gesto o un mensaje corto."}

        prof["last_emote_at"] = now
        if clean_emote:
            vis.emote = clean_emote
            vis.emote_ttl = 4.5
        if clean_chat:
            vis.chat_text = clean_chat
            vis.chat_ttl = 6.5

        return {"ok": True, "emote": vis.emote, "chat_text": vis.chat_text}

    def visitor_set_cosmetic(
        self,
        visitor_id: str,
        cosmetic: Optional[str] = None,
        pet: Optional[str] = None,
    ) -> Dict[str, Any]:
        thresholds = {"none": 0, "hat": 30, "cape": 80, "aura": 160}
        pet_rules = {
            "none": (0, 0),
            "fox": (40, 2),
            "owl": (90, 4),
            "wisp": (150, 6),
        }

        vis = self.visitors.get(visitor_id)
        prof = self._get_or_create_visitor_profile(visitor_id, vis.name if vis else "Viajero")
        pts = int(prof["points"])
        ach_count = len(prof.get("achievements", []))

        if cosmetic is not None:
            clean_c = cosmetic.strip().lower()
            if clean_c not in thresholds:
                return {"ok": False, "message": "Cosmético inválido. Opciones: none, hat, cape, aura."}
            req_pts = thresholds[clean_c]
            if pts < req_pts:
                return {
                    "ok": False,
                    "message": f"Necesitás {req_pts} puntos para desbloquear '{clean_c}' (tenés {pts}).",
                }
            prof["cosmetic"] = clean_c

        if pet is not None:
            clean_p = pet.strip().lower()
            if clean_p not in pet_rules:
                raise ValueError("Mascota inválida. Opciones: none, fox, owl, wisp.")
            req_p_pts, req_achs = pet_rules[clean_p]
            if clean_p != "none" and not (pts >= req_p_pts or ach_count >= req_achs):
                raise ValueError(
                    f"Para desbloquear la mascota '{clean_p}' necesitás {req_p_pts} puntos o {req_achs} medallas (tenés {pts} pts y {ach_count} medallas)."
                )
            prof["pet"] = clean_p

        self._sync_profile_to_presence(visitor_id)
        return {
            "ok": True,
            "cosmetic": str(prof["cosmetic"]),
            "pet": str(prof.get("pet", "none")),
            "points": pts,
            "rank": prof["rank"],
        }

    # ------------------------------------------------------------------
    # Fase 8: Reliquia Oculta Diaria (0 tokens IA)
    # ------------------------------------------------------------------
    def _spawn_daily_relic(self, day: int) -> DailyRelic:
        relic_names = (
            "Amuleto del Alba",
            "Brújula de los Ancestros",
            "Cristal de la Gran Laguna",
            "Corona de Roble",
            "Estrella de Barro",
        )
        rx = round(random.uniform(self.world_width * 0.15, self.world_width * 0.85), 1)
        ry = round(random.uniform(self.world_height * 0.15, self.world_height * 0.85), 1)
        name = relic_names[(max(1, int(day)) - 1) % len(relic_names)]
        self.daily_relic = DailyRelic(day=int(day), x=rx, y=ry, name=name, found_by=[])
        return self.daily_relic

    def claim_daily_relic(self, visitor_id: str) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        if self.daily_relic.x == 0.0 and self.daily_relic.y == 0.0:
            self._spawn_daily_relic(self.day)

        if vid in self.daily_relic.found_by:
            raise ValueError("Ya encontraste la reliquia de hoy.")

        vis = self.visitors.get(vid)
        if vis is None:
            raise ValueError("Acercate más para desenterrar la reliquia.")
        dist = math.hypot(vis.x - self.daily_relic.x, vis.y - self.daily_relic.y)
        if dist > 75.0:
            raise ValueError("Acercate más para desenterrar la reliquia.")

        if len(self.daily_relic.found_by) < 100:
            self.daily_relic.found_by.append(vid)

        prof = self._get_or_create_visitor_profile(vid, vis.name)
        prof["points"] = int(prof["points"]) + 50
        prof["rank"] = self._rank_for_points(int(prof["points"]))
        self._sync_profile_to_presence(vid)

        self._add_feed(
            f"🏺 ¡{prof['name']} descubrió la Reliquia del Día: {self.daily_relic.name}! (+50 pts)",
            kind="world",
        )
        public_profile = {
            "visitor_id": prof["visitor_id"],
            "name": prof["name"],
            "points": prof["points"],
            "rank": prof["rank"],
            "cosmetic": prof["cosmetic"],
            "mount": prof.get("mount", "none"),
            "pet": prof.get("pet", "none"),
            "inventory": dict(prof["inventory"]),
            "achievements": list(prof.get("achievements", [])),
        }
        return {
            "ok": True,
            "relic_name": self.daily_relic.name,
            "points_awarded": 50,
            "profile": public_profile,
            "daily_relic": self.daily_relic.model_dump(),
        }

    # ------------------------------------------------------------------
    # Fase 10: Bonus Diario de Racha de Visitantes (0 tokens IA)
    # ------------------------------------------------------------------
    def claim_daily_bonus(self, visitor_id: str) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        vis = self.visitors.get(vid)
        prof = self._get_or_create_visitor_profile(vid, vis.name if vis else "Viajero")

        now = time.time()
        last_ts = float(prof.get("last_daily_bonus_ts", 0.0))
        elapsed = now - last_ts

        if last_ts > 0.0 and elapsed < 20 * 3600:
            raise ValueError("Ya reclamaste tu bonus diario hoy. ¡Volvé mañana!")

        if last_ts > 0.0 and elapsed <= 48 * 3600:
            prof["streak_days"] = int(prof.get("streak_days", 0)) + 1
        else:
            prof["streak_days"] = 1

        prof["last_daily_bonus_ts"] = now
        streak = int(prof["streak_days"])
        inv = prof["inventory"]

        if streak == 1:
            pts = 15
            inv["wood"] = int(inv.get("wood", 0)) + 2
            reward_text = "+15 pts y +2 madera"
        elif streak == 2:
            pts = 25
            inv["wood"] = int(inv.get("wood", 0)) + 2
            inv["herbs"] = int(inv.get("herbs", 0)) + 2
            reward_text = "+25 pts, +2 madera y +2 hierbas"
        else:
            pts = 40
            inv["wood"] = int(inv.get("wood", 0)) + 2
            inv["herbs"] = int(inv.get("herbs", 0)) + 2
            inv["fish"] = int(inv.get("fish", 0)) + 2
            reward_text = "+40 pts, +2 madera, +2 hierbas y +2 peces"

        prof["points"] = int(prof["points"]) + pts
        prof["rank"] = self._rank_for_points(int(prof["points"]))
        self._sync_profile_to_presence(vid)

        public_profile = {
            "visitor_id": prof["visitor_id"],
            "name": prof["name"],
            "points": prof["points"],
            "rank": prof["rank"],
            "cosmetic": prof["cosmetic"],
            "mount": prof.get("mount", "none"),
            "pet": prof.get("pet", "none"),
            "streak_days": streak,
            "last_daily_bonus_ts": prof["last_daily_bonus_ts"],
            "inventory": dict(prof["inventory"]),
            "achievements": list(prof.get("achievements", [])),
        }
        return {
            "ok": True,
            "streak_days": streak,
            "points_awarded": pts,
            "reward_text": reward_text,
            "profile": public_profile,
        }

    def visitor_set_mount(self, visitor_id: str, mount: str) -> Dict[str, Any]:
        clean_m = (mount or "none").strip().lower()
        if clean_m not in ("none", "horse", "boat"):
            return {"ok": False, "message": "Montura inválida. Opciones: none, horse, boat."}

        vis = self.visitors.get(visitor_id)
        prof = self._get_or_create_visitor_profile(visitor_id, vis.name if vis else "Viajero")
        prof["mount"] = clean_m
        newly = self._unlock_achievement(prof, "rider") if clean_m in ("horse", "boat") else []
        self._sync_profile_to_presence(visitor_id)
        return {
            "ok": True,
            "mount": clean_m,
            "new_achievements": newly,
            "visitor": vis.model_dump() if vis else None,
        }

    def visitor_place_structure(
        self,
        visitor_id: str,
        kind: str,
        text: str,
        x: float,
        y: float,
    ) -> Dict[str, Any]:
        clean_k = (kind or "").strip().lower()
        costs = {"campfire": 1, "sign": 1, "cabin": 3}
        labels = {"campfire": "Fogata", "sign": "Cartel", "cabin": "Cabaña de Viajero"}
        rewards = {"campfire": 25, "sign": 25, "cabin": 40}

        if clean_k not in costs:
            return {"ok": False, "message": "Tipo de estructura inválido. Usa: campfire, sign o cabin."}

        if len(self.visitor_structures) >= 25:
            return {"ok": False, "message": "El mundo alcanzó el máximo de 25 estructuras de viajeros."}

        owned_count = sum(1 for s in self.visitor_structures if s.owner_id == visitor_id)
        if owned_count >= 3:
            return {"ok": False, "message": "Ya alcanzaste el máximo de 3 estructuras personales en el mundo."}

        cx = round(_clamp(float(x), 40.0, self.world_width - 40.0), 1)
        cy = round(_clamp(float(y), 40.0, self.world_height - 40.0), 1)
        for existing in self.visitor_structures:
            if math.hypot(existing.x - cx, existing.y - cy) < 32.0:
                return {"ok": False, "message": "Hay otra estructura demasiado cerca; elegí un espacio libre."}

        vis = self.visitors.get(visitor_id)
        prof = self._get_or_create_visitor_profile(visitor_id, vis.name if vis else "Viajero")
        wood_cost = costs[clean_k]
        if int(prof["inventory"].get("wood", 0)) < wood_cost:
            return {
                "ok": False,
                "message": f"Necesitás {wood_cost} de madera (juntá madera en el bosque o frontera).",
            }

        clean_text = (text or "").replace("\r", " ").replace("\n", " ").replace("<", "").replace(">", "").strip()[:60]
        prof["inventory"]["wood"] -= wood_cost

        struct = VisitorStructure(
            id=f"vs_{uuid.uuid4().hex[:8]}",
            kind=clean_k,
            owner_id=visitor_id,
            owner_name=str(prof["name"]),
            text=clean_text,
            x=cx,
            y=cy,
            created_at=self.format_time(),
        )
        self.visitor_structures.append(struct)

        old_rank = str(prof["rank"])
        pts_gain = rewards[clean_k]
        prof["points"] = int(prof["points"]) + pts_gain
        prof["rank"] = self._rank_for_points(int(prof["points"]))
        rank_up = str(prof["rank"]) if str(prof["rank"]) != old_rank else ""
        newly = self._unlock_achievement(prof, "architect")
        self._sync_profile_to_presence(visitor_id)

        label = labels[clean_k]
        note = f" («{clean_text}»)" if clean_text else ""
        self._add_feed(f"🏕️ {prof['name']} construyó un/a {label}{note} (+{pts_gain} pts).", kind="world")
        if rank_up:
            self._add_feed(f"⭐ ¡{prof['name']} ascendió al rango de {rank_up}!", kind="world")

        return {
            "ok": True,
            "message": f"¡Construiste {label} (+{pts_gain} pts)!",
            "structure": struct.model_dump(),
            "visitor": vis.model_dump() if vis else None,
            "new_achievements": newly,
            "points": prof["points"],
            "rank": prof["rank"],
            "inventory": dict(prof["inventory"]),
        }

    # ------------------------------------------------------------------
    # Fase 4: Perfil de Visitante, Carrera de Alba y Mural de la Plaza (0 tokens IA)
    # ------------------------------------------------------------------
    @staticmethod
    def _sanitize_short_text(text: str, max_len: int) -> str:
        s = re.sub(r"<[^>]*>", "", str(text or ""))
        s = s.replace("<", "").replace(">", "")
        s = re.sub(r"[\x00-\x1f\x7f]", " ", s)
        s = re.sub(r"\s+", " ", s).strip()
        return s[:max_len].strip()

    def update_visitor_profile(self, visitor_id: str, name: str) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        clean_name = self._sanitize_short_text(name, 20)
        if len(clean_name) < 2:
            raise ValueError("El nombre debe tener al menos 2 caracteres válidos.")
        prof = self._get_or_create_visitor_profile(vid, clean_name)
        prof["name"] = clean_name
        vis = self.visitors.get(vid)
        if vis is not None:
            vis.name = clean_name
        return {"ok": True, "name": clean_name}

    def start_visitor_race(self, visitor_id: str, name: str = "Viajero") -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        clean_name = self._sanitize_short_text(name, 20) or "Viajero"
        prof = self._get_or_create_visitor_profile(vid, clean_name)
        if clean_name != "Viajero":
            prof["name"] = clean_name
            if vid in self.visitors:
                self.visitors[vid].name = clean_name

        self.race.checkpoints = [
            RaceCheckpoint(x=round(self.world_width * 0.50, 1), y=round(self.world_height * 0.50, 1), label="Plaza Central"),
            RaceCheckpoint(x=round(self.world_width * 0.30, 1), y=round(self.world_height * 0.25, 1), label="Puente Norte"),
            RaceCheckpoint(x=round(self.world_width * 0.72, 1), y=round(self.world_height * 0.30, 1), label="Gran Bosque"),
            RaceCheckpoint(x=round(self.world_width * 0.80, 1), y=round(self.world_height * 0.78, 1), label="Isla de la Gran Laguna"),
        ]
        self.race.active = True
        self.race.race_id = self.race.race_id or "alba-circuit-1"

        self._race_runs[vid] = {
            "race_id": self.race.race_id,
            "started_at": time.time(),
            "next_index": 0,
            "name": str(prof["name"]),
        }
        return {"ok": True, "race": self.race.model_dump(), "next_index": 0}

    def hit_race_checkpoint(self, visitor_id: str, index: int) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        run = self._race_runs.get(vid)
        if not run:
            raise ValueError("No tenés una carrera activa. Iniciá la Carrera de Alba primero.")
        if index != run["next_index"]:
            raise ValueError(f"Punto de control fuera de orden (esperado: {run['next_index']}).")
        if index < 0 or index >= len(self.race.checkpoints):
            raise ValueError("Índice de punto de control inválido.")

        cp = self.race.checkpoints[index]
        vis = self.visitors.get(vid)
        if vis is not None:
            dist = math.hypot(vis.x - cp.x, vis.y - cp.y)
            if dist > 85.0:
                raise ValueError(f"Acercate más a {cp.label} para marcar el punto de control.")

        run["next_index"] += 1
        if run["next_index"] >= len(self.race.checkpoints):
            elapsed = round(max(1.0, time.time() - float(run["started_at"])), 2)
            runner_name = str(run.get("name") or (vis.name if vis else "Viajero"))
            self._race_runs.pop(vid, None)

            prof = self._get_or_create_visitor_profile(vid, runner_name)
            prof["points"] = int(prof["points"]) + 35
            prof["rank"] = self._rank_for_points(int(prof["points"]))
            newly = self._unlock_achievement(prof, "racer")
            self._sync_profile_to_presence(vid)

            new_rec = RaceRecord(visitor_id=vid, name=str(prof["name"]), seconds=elapsed, day=self.day)
            by_visitor: Dict[str, RaceRecord] = {r.visitor_id: r for r in self.race.best_times}
            prev = by_visitor.get(vid)
            if prev is None or new_rec.seconds < prev.seconds:
                by_visitor[vid] = new_rec
            self.race.best_times = sorted(by_visitor.values(), key=lambda r: r.seconds)[:5]

            self._add_feed(
                f"🏁 {prof['name']} completó la Carrera de Alba en {elapsed}s (+35 pts).",
                kind="world",
            )
            return {
                "ok": True,
                "finished": True,
                "seconds": elapsed,
                "points_awarded": 35,
                "new_achievements": newly,
                "best_times": [r.model_dump() for r in self.race.best_times],
            }

        return {"ok": True, "finished": False, "next_index": run["next_index"]}

    def add_plaza_note(self, visitor_id: str, name: str, text: str) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        now = time.monotonic()
        last_ts = self._note_cooldowns.get(vid, 0.0)
        if last_ts > 0.0 and (now - last_ts) < 30.0:
            raise ValueError("Esperá unos segundos antes de dejar otro mensaje.")

        clean_name = self._sanitize_short_text(name, 20) or "Viajero"
        clean_text = self._sanitize_short_text(text, 90)
        if len(clean_text) < 2:
            raise ValueError("El mensaje no puede estar vacío.")

        self._note_cooldowns[vid] = now
        note = PlazaNote(
            id=f"note_{uuid.uuid4().hex[:8]}",
            author=clean_name,
            visitor_id=vid,
            text=clean_text,
            day=self.day,
            created_at=time.time(),
        )
        self.plaza_notes.append(note)
        if len(self.plaza_notes) > 12:
            self.plaza_notes = self.plaza_notes[-12:]

        self._add_feed(f"📌 {clean_name} dejó una nota en la Plaza: «{clean_text}»", kind="info")
        prof = self._get_or_create_visitor_profile(vid, clean_name)
        newly = self._unlock_achievement(prof, "chronicler")
        return {
            "ok": True,
            "note": note.model_dump(),
            "new_achievements": newly,
            "plaza_notes": [n.model_dump() for n in self.plaza_notes],
        }

    def unlock_client_achievement(self, visitor_id: str, achievement_id: str) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        ach = (achievement_id or "").strip().lower()
        if ach != "chronicler":
            raise ValueError("Solo el logro 'chronicler' (Modo Foto) puede registrarse desde el cliente.")
        vis = self.visitors.get(vid)
        prof = self._get_or_create_visitor_profile(vid, vis.name if vis else "Viajero")
        newly = self._unlock_achievement(prof, ach)
        return {
            "ok": True,
            "new_achievements": newly,
            "achievements": list(prof["achievements"]),
        }

    # ------------------------------------------------------------------
    # Fase 7: Interacción Social 3D Visitante -> Habitante (0 tokens IA)
    # ------------------------------------------------------------------
    def visitor_socialize_citizen(
        self,
        visitor_id: str,
        being_id: str,
        action: str = "greet",
    ) -> Dict[str, Any]:
        vid = (visitor_id or "").strip()[:64]
        bid = (being_id or "").strip()[:64]
        act = (action or "greet").strip().lower()
        if act not in ("greet", "gift", "music"):
            raise ValueError("Acción inválida. Usa: greet, gift o music.")

        being = self.beings.get(bid)
        if not being or not being.alive:
            raise ValueError("Habitante no encontrado.")

        now = time.monotonic()
        cd_key = f"{vid}:{bid}"
        last_ts = self._citizen_social_cooldowns.get(cd_key, 0.0)
        if last_ts > 0.0 and (now - last_ts) < 20.0:
            raise ValueError("Esperá unos segundos antes de volver a interactuar con este habitante.")

        vis = self.visitors.get(vid)
        prof = self._get_or_create_visitor_profile(vid, vis.name if vis else "Viajero")
        vname = str(prof["name"])
        season = self.civilization.season
        role_l = (being.role or "habitante").lower()

        if act == "greet":
            being.needs.mood = round(_clamp(being.needs.mood + 6.0), 1)
            pts = 5
            if being.needs.mood >= 75:
                replies = [
                    f"¡Hola, {vname}! Qué linda {season.lower()} tenemos hoy en {self.civilization.name}.",
                    f"¡Saludos, {vname}! Como {role_l}, siempre me alegra ver viajeros amigables.",
                    f"¡Qué buena energía traés, {vname}! Bienvenido a nuestro rincón.",
                ]
            else:
                replies = [
                    f"Gracias por saludar, {vname}… necesitaba una palabra amable hoy.",
                    f"Hola, {vname}. Esta {season.lower()} cuesta un poco, pero tu visita anima.",
                ]
            reply = random.choice(replies)
            being.speech = reply
            being.speech_ttl = 5.0
        elif act == "gift":
            inv = prof["inventory"]
            chosen_item = ""
            for key in ("herbs", "fish", "wood", "treasures"):
                if int(inv.get(key, 0)) >= 1:
                    chosen_item = key
                    break
            if not chosen_item:
                raise ValueError("No tenés recursos en tu mochila para regalar (juntá hierbas, peces o madera).")
            inv[chosen_item] -= 1
            item_labels = {
                "herbs": "hierbas frescas",
                "fish": "un pez recién pescado",
                "wood": "madera del bosque",
                "treasures": "un tesoro brillante",
            }
            being.needs.mood = round(_clamp(being.needs.mood + 14.0), 1)
            being.needs.energy = round(_clamp(being.needs.energy + 10.0), 1)
            pts = 12
            reply = f"¡Oh, {item_labels[chosen_item]}! Muchísimas gracias, {vname}; me viene genial como {role_l}."
            being.speech = reply
            being.speech_ttl = 6.0
        else:  # music
            being.needs.mood = round(_clamp(being.needs.mood + 8.0), 1)
            nearby_boosted = 0
            for other in self._living_beings():
                if other.id != being.id and math.hypot(other.x - being.x, other.y - being.y) <= 120.0:
                    other.needs.mood = round(_clamp(other.needs.mood + 5.0), 1)
                    nearby_boosted += 1
                    if nearby_boosted >= 3:
                        break
            pts = 4
            replies = [
                f"🎶 ¡Qué melodía tan hermosa, {vname}! Todo el pueblo sonríe con tu música.",
                f"🎵 ¡Bravo, {vname}! Esa canción alegra esta {season.lower()} en {self.civilization.name}.",
                f"🎶 Me encanta escucharte tocar, {vname}; hasta se me olvida el cansancio.",
            ]
            reply = random.choice(replies)
            being.speech = reply
            being.speech_ttl = 5.0

        self._citizen_social_cooldowns[cd_key] = now
        prof["points"] = int(prof["points"]) + pts
        prof["rank"] = self._rank_for_points(int(prof["points"]))
        self._sync_profile_to_presence(vid)

        public_profile = {
            "visitor_id": prof["visitor_id"],
            "name": prof["name"],
            "points": prof["points"],
            "rank": prof["rank"],
            "cosmetic": prof["cosmetic"],
            "mount": prof.get("mount", "none"),
            "inventory": dict(prof["inventory"]),
            "achievements": list(prof.get("achievements", [])),
        }
        return {
            "ok": True,
            "action": act,
            "being_id": being.id,
            "being_name": being.name,
            "reply": reply,
            "points_awarded": pts,
            "profile": public_profile,
        }

    # ------------------------------------------------------------------
    # Viajero 3D, Karma, Ayuntamiento y Guardia del Pueblo
    # ------------------------------------------------------------------
    def _ensure_town_hall_and_guards(self, living: List[Being]) -> List[Being]:
        """Garantiza que exista el Ayuntamiento y exactamente 2 Guardias protegiendo la aldea."""
        if not any(b.id == "town_hall" for b in self.civilization.buildings):
            self.civilization.buildings.append(
                Building(
                    id="town_hall",
                    name="Ayuntamiento y Cuartel",
                    kind="town_hall",
                    x=495.0,
                    y=310.0,
                    progress=100.0,
                    completed=True,
                    built_by="Consejo Fundador",
                )
            )
        # Restaurar rol Guardia si alguno tenía origen Guardia del Ayuntamiento
        guards: List[Being] = []
        for b in living:
            if b.role == "Guardia" or b.circumstances.origin == "Guardia del Ayuntamiento":
                b.role = "Guardia"
                guards.append(b)

        # Limpiar guardias duplicados sobrantes (si un bug previo generó más de 2)
        if len(guards) > 2:
            for extra_g in guards[2:]:
                self.beings.pop(extra_g.id, None)
            guards = guards[:2]

        if len(guards) < 2 and len(living) < MAX_LIVING_BEINGS:
            needed = 2 - len(guards)
            guard_names = ["Capitán Vargas", "Guardia Sofía", "Centinela Cruz", "Guardia Bruno"]
            existing = {b.name.lower() for b in self.beings.values()}
            for _ in range(needed):
                gname = next((n for n in guard_names if n.lower() not in existing), f"Guardia {len(self.beings)+1}")
                existing.add(gname.lower())
                gx, gy = self._random_point_in_zone("plaza")
                gid = uuid.uuid4().hex[:8]
                g = Being(
                    id=gid,
                    name=gname,
                    age_days=14.0,
                    life_stage="Adulto",
                    color="#1d4ed8",
                    hair_color="#0f172a",
                    x=gx,
                    y=gy,
                    target_x=495.0,
                    target_y=325.0,
                    zone="plaza",
                    circumstances=BirthCircumstances(
                        origin="Guardia del Ayuntamiento",
                        birthplace="Plaza Central",
                        personality="vigilante, justo, valiente",
                        ambition="Proteger a los ciudadanos de cualquier amenaza",
                        starting_story="Juró cuidar la paz del pueblo y hacer cumplir las leyes del Ayuntamiento.",
                    ),
                    needs=Needs(health=100.0, hunger=85.0, energy=90.0, mood=78.0, social=70.0, wealth=45.0, knowledge=35.0),
                    role="Guardia",
                    faction="Arquitectos",
                    current_action="wander",
                    action_label="Patrullando el pueblo",
                    thought="Mantengo vigilada la plaza para proteger a todos.",
                )
                self.beings[gid] = g
                self._next_decision_at[gid] = time.monotonic() + 25.0
                self._next_wander_at[gid] = time.monotonic() + 4.0
                guards.append(g)
        return guards

    def _update_visitor_and_guards(self, dt: float, living: List[Being]) -> None:
        guards = self._ensure_town_hall_and_guards(living)
        v = self.visitor

        if v.status == "arrestado":
            v.jailed_seconds = round(max(0.0, v.jailed_seconds - dt), 1)
            v.x, v.y = 495.0, 310.0
            if v.jailed_seconds <= 0.0:
                v.status = "libre"
                v.wanted_level = 0
                self._add_feed(
                    f"⚖️ {v.name} cumplió su condena en el Ayuntamiento y fue liberado bajo vigilancia.",
                    kind="event",
                )
            return

        if v.active and v.wanted_level > 0:
            v.status = "perseguido"
            chase_speed = (128.0 + v.wanted_level * 22.0) * max(0.8, min(2.0, self.speed))
            for g in guards:
                g.current_action = "guard_chase"
                g.action_label = f"🚔 Persiguiendo a {v.name}!"
                g.target_x = v.x
                g.target_y = v.y
                dx = v.x - g.x
                dy = v.y - g.y
                dist = math.hypot(dx, dy)
                if dist > 2.0:
                    step = min(dist, chase_speed * dt)
                    g.x = round(_clamp(g.x + (dx / dist) * step, 30.0, self.world_width - 30.0), 1)
                    g.y = round(_clamp(g.y + (dy / dist) * step, 30.0, self.world_height - 30.0), 1)
                if dist < 34.0:
                    v.status = "arrestado"
                    v.jailed_seconds = 15.0
                    v.x, v.y = 495.0, 310.0
                    g.speech = "¡Quedas arrestado en nombre del Ayuntamiento!"
                    g.speech_ttl = 6.0
                    self._add_feed(
                        f"🚔 {g.name} capturó y arrestó a {v.name} en el calabozo del Ayuntamiento (15s).",
                        kind="event",
                        being_id=g.id,
                    )
                    self._add_memory(g, f"Capturó y arrestó al extranjero {v.name} por crímenes en el pueblo.", kind="event")
                    break
        else:
            if v.status == "perseguido":
                v.status = "libre"

    def update_visitor_state(
        self,
        active: bool,
        x: Optional[float] = None,
        y: Optional[float] = None,
        name: Optional[str] = None,
    ) -> VisitorState:
        was_active = self.visitor.active
        self.visitor.active = bool(active)
        if name and name.strip():
            self.visitor.name = name.strip()[:40]
        if self.visitor.status != "arrestado":
            if x is not None:
                self.visitor.x = round(_clamp(float(x), 30.0, self.world_width - 30.0), 1)
            if y is not None:
                self.visitor.y = round(_clamp(float(y), 30.0, self.world_height - 30.0), 1)
        if active and not was_active:
            self._add_feed(f"🕶️ {self.visitor.name} ingresó físicamente al mundo en 3D.", kind="world")
        elif not active and was_active:
            self._add_feed(f"🗺️ {self.visitor.name} regresó a la vista de observador.", kind="info")
        return self.visitor

    def visitor_interact(self, target_id: str, action: str) -> Dict[str, Any]:
        if self.visitor.status == "arrestado":
            return {
                "ok": False,
                "message": f"Estás arrestado en el Ayuntamiento ({int(self.visitor.jailed_seconds)}s restantes).",
                "visitor": self.visitor.model_dump(),
            }
        target = self.beings.get(target_id)
        if not target:
            raise KeyError(target_id)
        if not target.alive:
            return {
                "ok": False,
                "message": f"{target.name} ya falleció.",
                "visitor": self.visitor.model_dump(),
            }

        act = (action or "").strip().lower()
        v = self.visitor

        if act in ("gift", "heal"):
            if act == "heal" or target.is_sick:
                target.needs.health = round(_clamp(target.needs.health + 28.0), 1)
                if target.is_sick:
                    target.is_sick = False
                    target.illness = ""
                target.needs.mood = round(_clamp(target.needs.mood + 14.0), 1)
                v.karma = int(_clamp(v.karma + 15, -100, 100))
                if v.wanted_level > 0 and v.karma >= 0:
                    v.wanted_level = max(0, v.wanted_level - 1)
                target.speech = "¡Gracias Viajero! Me salvaste la salud."
                target.speech_ttl = 6.0
                msg = f"💚 Ayudaste y curaste a {target.name} (+15 Karma)."
                self._add_memory(target, f"El extranjero {v.name} me ayudó y curó generosamente.", kind="life")
                self._add_feed(f"💚 {v.name} curó y ayudó a {target.name}.", kind="info", being_id=target.id)
            else:
                target.needs.hunger = round(_clamp(target.needs.hunger + 22.0), 1)
                target.needs.mood = round(_clamp(target.needs.mood + 15.0), 1)
                target.inventory["pan"] = int(target.inventory.get("pan", 0)) + 1
                v.karma = int(_clamp(v.karma + 10, -100, 100))
                if v.wanted_level > 0 and v.karma >= 10:
                    v.wanted_level = max(0, v.wanted_level - 1)
                target.speech = "¡Qué gesto tan noble! Muchas gracias."
                target.speech_ttl = 6.0
                msg = f"🎁 Le regalaste provisiones a {target.name} (+10 Karma)."
                self._add_memory(target, f"El extranjero {v.name} me regaló pan y amabilidad.", kind="life")
                self._add_feed(f"🎁 {v.name} le regaló provisiones a {target.name}.", kind="info", being_id=target.id)
            return {"ok": True, "message": msg, "target": target.model_dump(), "visitor": v.model_dump()}

        if act == "harm":
            dmg = 42.0
            target.needs.health = round(_clamp(target.needs.health - dmg), 1)
            target.needs.mood = round(_clamp(target.needs.mood - 28.0), 1)
            v.karma = int(_clamp(v.karma - 25, -100, 100))
            v.wanted_level = min(3, max(1, v.wanted_level + 1))
            v.status = "perseguido"

            for other in self._living_beings():
                if other.id == target.id or other.role == "Guardia":
                    continue
                if math.hypot(other.x - target.x, other.y - target.y) < 220.0:
                    other.needs.mood = round(_clamp(other.needs.mood - 15.0), 1)
                    other.speech = "¡Guardias! ¡El extranjero está atacando!"
                    other.speech_ttl = 5.5
                    other.target_x = round(_clamp(other.x + (other.x - v.x) * 1.4, 40.0, self.world_width - 40.0), 1)
                    other.target_y = round(_clamp(other.y + (other.y - v.y) * 1.4, 40.0, self.world_height - 40.0), 1)
                    self._add_memory(other, f"Presenció cómo {v.name} atacó a {target.name} y pidió ayuda a la Guardia.", kind="event")

            if target.needs.health <= 0.0:
                v.karma = int(_clamp(v.karma - 35, -100, 100))
                v.wanted_level = 3
                self._handle_death(target, f"Asesinado por {v.name}")
                msg = f"💀 Mataste a {target.name}. ¡Nivel de búsqueda MÁXIMO (⭐⭐⭐)! La Guardia te persigue."
            else:
                target.speech = "¡Auxilio! ¡Guardias del Ayuntamiento!"
                target.speech_ttl = 6.0
                self._add_memory(target, f"Fui atacado por el extranjero {v.name}.", kind="event")
                self._add_feed(
                    f"⚔️ ¡ALERTA! {v.name} atacó a {target.name} (salud {target.needs.health:.0f}%). ¡La Guardia sale a buscarlo!",
                    kind="event",
                    being_id=target.id,
                )
                msg = f"⚔️ Lastimaste a {target.name} (Salud: {target.needs.health:.0f}%). ¡La Guardia te persigue ({'⭐' * v.wanted_level})!"

            return {"ok": True, "message": msg, "target": target.model_dump(), "visitor": v.model_dump()}

        return {"ok": False, "message": "Acción no reconocida.", "visitor": v.model_dump()}

    def save_state(self, path: Optional[Path] = None, silent: bool = False) -> str:
        target = path or DEFAULT_STATE_FILE
        target.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "day": self.day,
            "hour": self.hour,
            "weather": self.weather,
            "paused": self.paused,
            "speed": self.speed,
            "world_width": self.world_width,
            "world_height": self.world_height,
            "zones": [z.model_dump() for z in self.zones],
            "civilization": self.civilization.model_dump(),
            "beings": [b.model_dump() for b in self.beings.values()],
            "feed": [f.model_dump() for f in self.feed[:40]],
            "visitor_structures": [s.model_dump() for s in self.visitor_structures],
            "race": self.race.model_dump(),
            "plaza_notes": [n.model_dump() for n in self.plaza_notes],
            "community_goal": self.community_goal.model_dump(),
            "daily_relic": self.daily_relic.model_dump(),
        }
        target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        if not silent:
            self._add_feed("💾 Estado del mundo y la civilización guardado correctamente.", kind="world")
        return str(target)

    def load_state_if_exists(self, path: Optional[Path] = None) -> bool:
        target = path or DEFAULT_STATE_FILE
        if not target.exists():
            return False
        try:
            raw = json.loads(target.read_text(encoding="utf-8"))
            self.day = int(raw.get("day", 1))
            self.hour = float(raw.get("hour", 8.5))
            self.weather = str(raw.get("weather", "sunny"))
            self.paused = bool(raw.get("paused", False))
            self.speed = float(raw.get("speed", 1.0))
            self.world_width = int(raw.get("world_width", WORLD_WIDTH))
            self.world_height = int(raw.get("world_height", WORLD_HEIGHT))

            if "zones" in raw and isinstance(raw["zones"], list) and raw["zones"]:
                self.zones = [Zone.model_validate(z) for z in raw["zones"]]
            else:
                self.zones = [z.model_copy() for z in ZONES]

            if "civilization" in raw:
                self.civilization = CivilizationState.model_validate(raw["civilization"])
                self._deduplicate_existing_proposals()
            else:
                self.civilization = self._initial_civilization()

            # Garantizar defaults seguros al cargar estados previos sin facciones o fauna
            if not self.civilization.factions:
                self.civilization.factions = default_factions()
            if not self.civilization.ecosystem.wildlife:
                self.civilization.ecosystem.wildlife = self._init_wildlife()

            self.plugin_engine.reload_from_list(self.civilization.plugins)

            self.beings.clear()
            now = time.monotonic()
            for idx, b_data in enumerate(raw.get("beings", [])):
                being = Being.model_validate(b_data)
                being.ai_thinking = False
                self.beings[being.id] = being
                self._next_decision_at[being.id] = now + 1.5 + idx * 1.2
                self._next_wander_at[being.id] = now + random.uniform(1.2, 3.2)

            self._last_council_at = now - 75.0
            self._last_auto_expand_at = now - 45.0
            self._last_auto_research_at = now - 35.0
            self._last_auto_plugin_at = now - 60.0
            self._last_world_cycle_at = now - 35.0

            self.feed = [FeedItem.model_validate(f) for f in raw.get("feed", [])]
            self.visitor_structures = [
                VisitorStructure.model_validate(s) for s in raw.get("visitor_structures", [])
            ]
            if "race" in raw and isinstance(raw["race"], dict):
                self.race = RaceState.model_validate(raw["race"])
            else:
                self.race = RaceState()
            self.plaza_notes = [
                PlazaNote.model_validate(n) for n in raw.get("plaza_notes", [])
            ][-12:]
            if "community_goal" in raw and isinstance(raw["community_goal"], dict):
                self.community_goal = CommunityGoal.model_validate(raw["community_goal"])
            else:
                self.community_goal = CommunityGoal(
                    id="goal-1",
                    title=COMMUNITY_GOAL_TEMPLATES[0]["title"],
                    kind=COMMUNITY_GOAL_TEMPLATES[0]["kind"],
                    target=int(COMMUNITY_GOAL_TEMPLATES[0]["target"]),
                )
            if "daily_relic" in raw and isinstance(raw["daily_relic"], dict):
                self.daily_relic = DailyRelic.model_validate(raw["daily_relic"])
            else:
                self._spawn_daily_relic(self.day)
            if not self.beings:
                return False
            self._add_feed("📂 Mundo restaurado desde el último guardado.", kind="world")
            return True
        except Exception as exc:
            print(f"[Vida IA 2D] No se pudo cargar {target}: {exc}")
            error_journal.record(source="simulation", message=f"No se pudo cargar estado {target}: {exc}", exc=exc, level="warning")
            return False
