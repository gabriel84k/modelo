"""Motor de simulación 2D en tiempo real para Vida IA 2D: supervivencia, salud, cultivo, ciencia y civilización."""

from __future__ import annotations

import asyncio
import json
import math
import os
import random
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from .ai_client import AIClient
from .error_log import error_journal
from .models import (
    ACTION_LABELS,
    AIReviewResult,
    BUILDING_BLUEPRINTS,
    Being,
    BirthCircumstances,
    Building,
    ChatMessage,
    CivilizationState,
    CodeProposal,
    CreateBeingRequest,
    DISCOVERY_MILESTONES,
    FRONTIER_ZONE_POOL,
    FeedItem,
    HAIR_COLORS,
    Invention,
    MemoryItem,
    NAME_POOL,
    Needs,
    OUTFIT_COLORS,
    Relationship,
    STARTER_PROFILES,
    WORLD_HEIGHT,
    WORLD_WIDTH,
    WorldPluginInfo,
    WorldRules,
    WorldSnapshot,
    ZONES,
    ZONES_BY_ID,
    Zone,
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
    "heal": "Curandero",
    "explore": "Explorador",
    "work": "Comerciante",
}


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
        self.plugin_engine: PluginEngine = PluginEngine(PROJECT_ROOT)

        self._running: bool = False
        self._loop_task: Optional[asyncio.Task] = None
        self._bg_tasks: Set[asyncio.Task] = set()
        self._next_decision_at: Dict[str, float] = {}
        self._next_wander_at: Dict[str, float] = {}
        self._action_counts: Dict[str, Dict[str, int]] = {}
        self._last_dialogue_at: float = 0.0
        self._last_natural_birth_at: float = 0.0
        self._last_auto_research_at: float = time.monotonic()
        self._last_auto_inspect_at: float = time.monotonic()
        self._last_auto_expand_at: float = time.monotonic()
        self._generation: int = 0

        if not self.load_state_if_exists():
            self._init_starter_world()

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
        )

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

    def _active_building(self) -> Optional[Building]:
        for b in self.civilization.buildings:
            if not b.completed:
                return b
        return None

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
            f"Día {self.day}, {self._clock_str()} ({period}), clima: {weather_label}, "
            f"habitantes vivos: {alive_count}, era: {self.civilization.era}"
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
        self._last_auto_expand_at = now

        starter_roles = ["Erudito", "Comerciante", "Explorador", "Agricultor", "Constructor"]

        for idx, prof in enumerate(STARTER_PROFILES):
            zone_id = str(prof["zone"])
            x, y = _random_point_in_zone(zone_id)
            tx, ty = _random_point_in_zone(zone_id)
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
            self._next_decision_at[bid] = now + 3.0 + idx * 3.5
            self._next_wander_at[bid] = now + random.uniform(3.0, 7.0)

        self._add_feed(
            f"🌅 Nace el asentamiento {self.civilization.name}. Cinco habitantes inician su historia para sobrevivir y construir una civilización.",
            kind="world",
        )

    def spawn_being(self, req: CreateBeingRequest) -> Being:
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
        x, y = _random_point_in_zone(zone_id)
        tx, ty = _random_point_in_zone(zone_id)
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
        self._next_decision_at[bid] = now + random.uniform(4.0, 9.0)
        self._next_wander_at[bid] = now + random.uniform(3.0, 6.0)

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

        if self.paused:
            return

        sim_hours = (dt / 20.0) * self.speed
        self.hour += sim_hours
        if self.hour >= 24.0:
            self.hour -= 24.0
            self.day += 1
            self._add_feed(f"🌅 Comienza el Día {self.day} en {self.civilization.name}.", kind="world")

        living = self._living_beings()
        move_speed = 78.0 * max(0.5, min(3.0, self.speed))

        for b in living:
            b.age_days = round(b.age_days + sim_hours / 24.0, 3)
            b.life_stage = life_stage_for_age(b.age_days)

            # Movimiento suave hacia (target_x, target_y)
            speed_factor = 0.65 if b.is_sick else 1.0
            dx = b.target_x - b.x
            dy = b.target_y - b.y
            dist = math.hypot(dx, dy)
            if dist > 2.5:
                step_dist = min(dist, move_speed * speed_factor * dt)
                b.x = round(_clamp(b.x + (dx / dist) * step_dist, 30.0, self.world_width - 30.0), 1)
                b.y = round(_clamp(b.y + (dy / dist) * step_dist, 30.0, self.world_height - 30.0), 1)
            else:
                if now >= self._next_wander_at.get(b.id, 0.0):
                    if b.current_action == "build" and self._active_building():
                        bld = self._active_building()
                        assert bld is not None
                        b.target_x = round(_clamp(bld.x + random.uniform(-24, 24), 35.0, self.world_width - 35.0), 1)
                        b.target_y = round(_clamp(bld.y + random.uniform(-24, 24), 35.0, self.world_height - 35.0), 1)
                    else:
                        wx, wy = self._random_point_in_zone(b.zone, margin=32.0)
                        b.target_x = wx
                        b.target_y = wy
                    self._next_wander_at[b.id] = now + random.uniform(4.5, 9.5)

            b.zone = self._detect_zone(b.x, b.y)

            # Necesidades, supervivencia, enfermedad, cultivo, ciencia y construcción
            self._update_needs_and_civ(b, sim_hours, living)

            # Verificar muerte por salud o vejez avanzada
            if b.alive:
                if b.needs.health <= 0.0:
                    cause = b.illness or ("Desnutrición" if b.needs.hunger < 12 else "Fallo de salud")
                    self._handle_death(b, cause)
                    continue
                elif b.age_days >= 85.0:
                    self._handle_death(b, "Vejez serena")
                    continue

            # Disparo escalonado de decisiones IA (ritmo amigable con límites gratuitos de tokens/min)
            if b.alive and not b.ai_thinking and now >= self._next_decision_at.get(b.id, 0.0):
                interval = random.uniform(24.0, 40.0) / max(0.75, min(2.0, self.speed))
                self._next_decision_at[b.id] = now + interval
                self._spawn_bg_task(self._run_ai_decision(b.id, self._generation))

        # Contagio leve entre seres vivos muy cercanos
        living = self._living_beings()
        self._check_contagion(living, sim_hours)

        # Descubrimientos científicos y evolución de era
        self._check_discoveries_and_era(living)

        # Nacimientos naturales si hay Casas de Piedra + abundancia + buen ánimo
        self._maybe_natural_birth(living, now)

        # Diálogos espontáneos entre dos muñequitos vivos cercanos
        if len(living) >= 2 and (now - self._last_dialogue_at) >= 32.0:
            self._maybe_trigger_dialogue(living, now)

        # Investigación web y lectura autónoma del Libro del Universo por eruditos en biblioteca
        self._maybe_trigger_autonomous_research_and_evolution(living, now)

        # Ejecutar plugins sandboxed activos (~cada 3s) con auto-rollback ante fallos
        self.plugin_engine.run_active_plugins(self, sim_hours, now)

        # Expansión autónoma de fronteras del mapa cuando hay abundancia de materiales
        if (
            living
            and self.civilization.materials >= 35.0
            and len(self.zones) < 15
            and (now - self._last_auto_expand_at) >= 120.0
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

        # 1. Taberna / Comer (consume comida de la civilización)
        if ztype == "food":
            if b.current_action == "eat" or n.hunger < 55:
                if civ.food > 0.2:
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

        # 2. Campos de Cultivo / Cultivar comida
        elif ztype == "farm":
            farm_bonus = 1.0
            if self._has_building("granary"):
                farm_bonus += 0.35
            if self._has_building("farm_plot"):
                farm_bonus += 0.30
            if "Agricultura organizada" in civ.discoveries:
                farm_bonus += 0.25
            farm_bonus *= civ.world_rules.food_yield_mult
            rate = (7.5 if b.current_action == "farm" else 3.0) * farm_bonus
            civ.food = round(min(500.0, civ.food + rate * sim_hours), 2)
            n.energy -= 0.9 * sim_hours
            n.wealth += 1.5 * sim_hours
            if b.current_action == "farm" and random.random() < 0.08 * sim_hours:
                civ.crops_planted = min(50, civ.crops_planted + 1)

        # 3. Cabañas / Descanso y curación
        elif ztype == "rest":
            rate = 16.0 if b.current_action in ("rest", "heal") else 6.5
            n.energy += rate * sim_hours
            n.mood += 0.8 * sim_hours
            heal_mult = (1.8 if self._has_building("infirmary") else 1.0) * civ.world_rules.heal_rate_mult
            if "Medicina herbal" in civ.discoveries:
                heal_mult += 0.5
            n.health += (6.5 if b.current_action == "heal" else 2.5) * heal_mult * sim_hours

        # 4. Mercado y Taller / Recolectar materiales y riqueza
        elif ztype == "work":
            mat_rate = 6.5 if b.current_action == "work" else 2.0
            civ.materials = round(min(500.0, civ.materials + mat_rate * sim_hours), 2)
            n.wealth += (10.0 if b.current_action == "work" else 3.5) * sim_hours
            if b.current_action == "work":
                n.energy -= 1.2 * sim_hours

        # 5. Plaza Central / Socializar
        elif ztype == "social":
            others = sum(1 for o in living if o.id != b.id and o.zone == b.zone)
            rate = (10.0 if b.current_action == "socialize" else 4.5) + others * 2.0
            n.social += rate * sim_hours
            n.mood += 1.5 * sim_hours

        # 6. Bosque y Lago / Explorar, hierbas curativas y madera
        elif ztype == "nature":
            n.mood += (10.5 if b.current_action == "explore" else 4.5) * sim_hours
            n.energy += 1.0 * sim_hours
            if b.current_action == "heal" or b.is_sick:
                herb_mult = (1.6 if "Medicina herbal" in civ.discoveries else 1.0) * civ.world_rules.heal_rate_mult
                n.health += 5.5 * herb_mult * sim_hours
            if b.current_action == "work":
                civ.materials = round(min(500.0, civ.materials + 5.0 * sim_hours), 2)

        # 7. Biblioteca / Estudiar y Ciencia
        elif ztype == "knowledge":
            sci_mult = (1.45 if self._has_building("school") else 1.0) * civ.world_rules.science_rate_mult
            if "Escritura y leyes" in civ.discoveries:
                sci_mult += 0.25
            know_rate = (9.0 if b.current_action == "study" else 3.0) * sci_mult
            n.knowledge += know_rate * sim_hours
            civ.science = round(civ.science + (5.5 if b.current_action == "study" else 1.5) * sci_mult * sim_hours, 2)
            n.mood += 4.0 * sim_hours

        # --- Construcción de estructuras activas ---
        active_bld = self._active_building()
        if b.current_action == "build" and active_bld and civ.materials > 0.3:
            dist_to_bld = math.hypot(b.x - active_bld.x, b.y - active_bld.y)
            if dist_to_bld < 140.0 or b.zone in ("plaza", "market"):
                build_mult = (1.35 if "Arquitectura en piedra" in civ.discoveries else 1.0) * civ.world_rules.build_speed_mult
                mat_cost = min(civ.materials, 3.2 * sim_hours)
                civ.materials = round(max(0.0, civ.materials - mat_cost), 2)
                active_bld.progress = round(min(100.0, active_bld.progress + 11.0 * build_mult * sim_hours), 1)
                n.energy -= 1.0 * sim_hours
                n.mood += 1.2 * sim_hours
                if active_bld.progress >= 100.0 and not active_bld.completed:
                    active_bld.completed = True
                    active_bld.progress = 100.0
                    active_bld.built_by = b.name
                    self._add_feed(
                        f"🏗️ ¡{b.name} completó la obra «{active_bld.name}» para {civ.name}!",
                        kind="world",
                        being_id=b.id,
                    )
                    self._add_memory(b, f"Ayudó a terminar la construcción de {active_bld.name}.", kind="life")
                    for o in living:
                        o.needs.mood = round(_clamp(o.needs.mood + 6.0), 1)
                    self._ensure_next_building_planned()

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

        completed_count = sum(1 for b in civ.buildings if b.completed)
        disc_count = len(civ.discoveries)
        new_era = "Asentamiento"
        if completed_count >= 5 and disc_count >= 4:
            new_era = "Ciudad"
        elif completed_count >= 3 and disc_count >= 2:
            new_era = "Pueblo"
        elif completed_count >= 1 or disc_count >= 1:
            new_era = "Aldea"

        if new_era != civ.era:
            civ.era = new_era
            self._add_feed(
                f"🏛️ ¡{civ.name} ha evolucionado a la era de «{new_era}»!",
                kind="world",
            )
            for b in living:
                b.needs.mood = round(_clamp(b.needs.mood + 10.0), 1)
                self._add_memory(b, f"Presenció cómo {civ.name} alcanzó la era de {new_era}.", kind="event")

    def _maybe_natural_birth(self, living: List[Being], now: float) -> None:
        if len(living) >= 12 or len(living) < 2:
            return
        if (now - self._last_natural_birth_at) < 110.0:
            return
        min_food = 35.0 if self._has_building("houses") else 48.0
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
        new_b.x, new_b.y = _random_point_in_zone("homes", zones=self.zones, world_width=self.world_width, world_height=self.world_height)
        new_b.target_x, new_b.target_y = new_b.x, new_b.y

        # Vínculos familiares iniciales fuertes
        for parent in (a, b):
            parent.relationships[new_b.id] = Relationship(
                target_id=new_b.id,
                name=new_b.name,
                affinity=60,
                note=f"Mi hijo/a recién nacido/a ({self.format_time()})",
            )
            new_b.relationships[parent.id] = Relationship(
                target_id=parent.id,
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
    async def _run_ai_decision(self, being_id: str, gen: int) -> None:
        being = self.beings.get(being_id)
        if not being or not being.alive or gen != self._generation or being.ai_thinking:
            return

        being.ai_thinking = True
        try:
            nearby = [
                o.name
                for o in self._living_beings()
                if o.id != being.id and math.hypot(o.x - being.x, o.y - being.y) < 170
            ]
            result = await self.ai.decide_action(being, self._world_summary(), nearby, self.civilization)
            if gen != self._generation or being_id not in self.beings or not self.beings[being_id].alive:
                return

            action = result["action"]
            target_zone = result["target_zone"]
            thought = result["thought"]
            speech = result["speech"]
            ai_source = result.get("ai_source", "fallback")

            being.current_action = action
            being.action_label = ACTION_LABELS.get(action, "Viviendo su día")
            being.thought = thought
            being.ai_source = ai_source
            self._record_role_experience(being, action)

            if speech:
                being.speech = speech
                being.speech_ttl = 6.5

            active_bld = self._active_building()
            if action == "build" and active_bld:
                being.target_x = round(_clamp(active_bld.x + random.uniform(-22, 22), 35.0, WORLD_WIDTH - 35.0), 1)
                being.target_y = round(_clamp(active_bld.y + random.uniform(-22, 22), 35.0, WORLD_HEIGHT - 35.0), 1)
            else:
                tx, ty = _random_point_in_zone(target_zone)
                being.target_x = tx
                being.target_y = ty

            zone_name = ZONES_BY_ID.get(target_zone).name if target_zone in ZONES_BY_ID else target_zone
            self._add_memory(being, f"Decidió {being.action_label.lower()} en {zone_name}.", kind="action")
            if speech:
                self._add_feed(f"💬 {being.name}: «{speech}»", kind="speech", being_id=being.id)
        except Exception as exc:
            print(f"[Vida IA 2D] Error en decisión IA de {being_id}: {exc}")
        finally:
            if being_id in self.beings:
                self.beings[being_id].ai_thinking = False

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
                tx, ty = _random_point_in_zone("plaza")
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
                tx, ty = _random_point_in_zone(shelter)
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
            if b.zone == "library" and b.needs.knowledge >= 25.0 and not b.ai_thinking
        ]
        if not scholars:
            return

        if self.civilization.web_research_enabled and (now - self._last_auto_research_at) >= 75.0:
            self._last_auto_research_at = now
            chosen = random.choice(scholars)
            self._spawn_bg_task(self.trigger_being_research(chosen.id, None))
            return

        if self.civilization.self_evolution_enabled and (now - self._last_auto_inspect_at) >= 115.0:
            self._last_auto_inspect_at = now
            chosen = random.choice(scholars)
            self._spawn_bg_task(self.trigger_being_code_inspection(chosen.id))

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

        chosen_topic = (topic or "").strip() or random.choice(RESEARCH_TOPIC_POOL)
        being.ai_thinking = True
        try:
            res = await web_research(chosen_topic)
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

        self._add_memory(
            being,
            f"Investigó «{inv.research_topic}» en Internet e ideó «{inv.name}».",
            kind="life",
        )
        self._add_feed(
            f"🌐 {being.name} investigó «{inv.research_topic}» y creó la invención: «{inv.name}».",
            kind="world",
            being_id=being.id,
        )
        self._check_discoveries_and_era(self._living_beings())

        return {
            "ok": True,
            "message": f"{being.name} investigó «{inv.research_topic}» y propuso «{inv.name}».",
            "invention": inv.model_dump(),
        }

    def _apply_rule_patch(self, rule_patch: Dict[str, float]) -> None:
        wr = self.civilization.world_rules
        for k, v in rule_patch.items():
            if hasattr(wr, k):
                clamped = round(max(0.5, min(2.5, float(v))), 2)
                setattr(wr, k, clamped)

    async def trigger_being_code_inspection(self, being_id: str) -> Dict[str, Any]:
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
        if len(self.zones) >= 15:
            return {
                "ok": False,
                "message": "El mapa alcanzó el máximo de 15 zonas exploradas.",
                "zone": None,
                "world_width": self.world_width,
                "world_height": self.world_height,
            }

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
        template = unused_pool[0] if unused_pool else random.choice(FRONTIER_ZONE_POOL)
        zone_name = (custom_name or "").strip() or template["name"]
        if zone_name.lower() in existing_names:
            zone_name = f"{zone_name} II"

        new_w, new_h = 210.0, 150.0
        # Alternar expansión hacia el Este o hacia el Sur respetando el tope 2400 x 1600
        expand_east = (self.world_width < 2400) and (
            self.world_width / 2400.0 <= self.world_height / 1600.0 or self.world_height >= 1600
        )

        cx, cy = 0.0, 0.0
        placed = False

        if expand_east and self.world_width < 2400:
            old_w = self.world_width
            self.world_width = min(2400, self.world_width + 260)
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
        elif self.world_height < 1600:
            old_h = self.world_height
            self.world_height = min(1600, self.world_height + 260)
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
        else:
            # Mapa al máximo: buscar espacio libre dentro de 2400 x 1600
            for _ in range(40):
                cand_x = round(random.uniform(150.0, self.world_width - 150.0), 1)
                cand_y = round(random.uniform(130.0, self.world_height - 130.0), 1)
                if not self._overlaps_any_zone(cand_x, cand_y, new_w, new_h, pad=18.0):
                    cx, cy = cand_x, cand_y
                    placed = True
                    break
            if not placed:
                cx, cy = round(self.world_width - 160.0, 1), round(self.world_height - 130.0, 1)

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
            founder.speech = f"¡Fundamos {zone_name} en la frontera!"
            founder.speech_ttl = 7.0
            founder.needs.mood = round(_clamp(founder.needs.mood + 10.0), 1)
            self._add_memory(founder, f"Expandió el mapa y fundó la nueva zona «{zone_name}».", kind="life")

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

    def reset_world(self) -> WorldSnapshot:
        self._generation += 1
        for task in list(self._bg_tasks):
            task.cancel()
        self._bg_tasks.clear()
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
        )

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
            else:
                self.civilization = self._initial_civilization()

            self.plugin_engine.reload_from_list(self.civilization.plugins)

            self.beings.clear()
            now = time.monotonic()
            for idx, b_data in enumerate(raw.get("beings", [])):
                being = Being.model_validate(b_data)
                being.ai_thinking = False
                self.beings[being.id] = being
                self._next_decision_at[being.id] = now + 4.0 + idx * 3.0
                self._next_wander_at[being.id] = now + random.uniform(3.0, 7.0)

            self.feed = [FeedItem.model_validate(f) for f in raw.get("feed", [])]
            if not self.beings:
                return False
            self._add_feed("📂 Mundo restaurado desde el último guardado.", kind="world")
            return True
        except Exception as exc:
            print(f"[Vida IA 2D] No se pudo cargar {target}: {exc}")
            error_journal.record(source="simulation", message=f"No se pudo cargar estado {target}: {exc}", exc=exc, level="warning")
            return False
