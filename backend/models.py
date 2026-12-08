"""Modelos de datos, zonas del mundo y catálogo de circunstancias de nacimiento."""

from __future__ import annotations

import random
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

WORLD_WIDTH: int = 1200
WORLD_HEIGHT: int = 800


class Zone(BaseModel):
    id: str
    name: str
    x: float
    y: float
    w: float
    h: float
    type: str
    color: str = ""
    description: str = ""
    founded_by: str = ""
    is_custom: bool = False


ZONES: List[Zone] = [
    Zone(
        id="plaza",
        name="Plaza Central",
        x=600,
        y=400,
        w=220,
        h=170,
        type="social",
        color="#d4b483",
        description="El corazón del pueblo donde todos se cruzan, conversan y comparten noticias.",
    ),
    Zone(
        id="homes",
        name="Cabañas",
        x=220,
        y=210,
        w=240,
        h=180,
        type="rest",
        color="#8d6e63",
        description="Hogar cálido con techos de madera donde los habitantes descansan y se recuperan.",
    ),
    Zone(
        id="market",
        name="Mercado y Taller",
        x=960,
        y=220,
        w=230,
        h=180,
        type="work",
        color="#c98a5b",
        description="Puestos vibrantes, herramientas y talleres donde se reúnen materiales y oficios.",
    ),
    Zone(
        id="tavern",
        name="Café y Taberna",
        x=240,
        y=600,
        w=230,
        h=160,
        type="food",
        color="#b5655b",
        description="Aroma a pan recién horneado, sopas calientes, café y charlas nocturnas.",
    ),
    Zone(
        id="forest",
        name="Bosque y Lago",
        x=960,
        y=600,
        w=250,
        h=180,
        type="nature",
        color="#4a7c59",
        description="Senderos entre árboles antiguos, hierbas curativas y un lago sereno.",
    ),
    Zone(
        id="library",
        name="Biblioteca",
        x=600,
        y=140,
        w=200,
        h=130,
        type="knowledge",
        color="#5c7fa3",
        description="Estanterías llenas de crónicas, mapas y ciencia sobre el origen del mundo.",
    ),
    Zone(
        id="farm",
        name="Campos de Cultivo",
        x=600,
        y=650,
        w=230,
        h=150,
        type="farm",
        color="#7f9c4e",
        description="Tierras fértiles donde los habitantes siembran y cosechan el alimento común.",
    ),
]

ZONES_BY_ID: Dict[str, Zone] = {z.id: z for z in ZONES}

ACTION_LABELS: Dict[str, str] = {
    "eat": "Comiendo algo rico",
    "rest": "Descansando",
    "work": "Recolectando materiales",
    "socialize": "Conversando",
    "explore": "Explorando el entorno",
    "study": "Estudiando e investigando",
    "farm": "Cultivando los campos",
    "build": "Construyendo la civilización",
    "heal": "Curándose y reposando",
    "teach": "Enseñando y compartiendo saber",
    "craft": "Forjando herramientas y oficios",
    "celebrate": "Animando la vida cultural",
    "govern": "Deliberando en el consejo",
    "wander": "Paseando sin prisa",
}

ACTION_DEFAULT_ZONE: Dict[str, str] = {
    "eat": "tavern",
    "rest": "homes",
    "work": "market",
    "socialize": "plaza",
    "explore": "forest",
    "study": "library",
    "farm": "farm",
    "build": "plaza",
    "heal": "homes",
    "teach": "library",
    "craft": "market",
    "celebrate": "plaza",
    "govern": "plaza",
    "wander": "plaza",
}


class BirthCircumstances(BaseModel):
    origin: str
    birthplace: str
    personality: str
    ambition: str
    starting_story: str


class Needs(BaseModel):
    hunger: float = Field(default=80.0, ge=0.0, le=100.0)
    energy: float = Field(default=85.0, ge=0.0, le=100.0)
    mood: float = Field(default=75.0, ge=0.0, le=100.0)
    social: float = Field(default=65.0, ge=0.0, le=100.0)
    wealth: float = Field(default=40.0, ge=0.0, le=100.0)
    health: float = Field(default=100.0, ge=0.0, le=100.0)
    knowledge: float = Field(default=10.0, ge=0.0, le=100.0)


class MemoryItem(BaseModel):
    time: str
    text: str
    kind: str = "life"


class Relationship(BaseModel):
    name: str
    affinity: int = 0
    note: str = ""


class ChatMessage(BaseModel):
    role: str  # "user" | "being"
    text: str
    time: str


class Being(BaseModel):
    id: str
    name: str
    age_days: float = 1.0
    life_stage: str = "Joven"
    color: str
    hair_color: str
    x: float
    y: float
    target_x: float
    target_y: float
    zone: str
    circumstances: BirthCircumstances
    needs: Needs
    alive: bool = True
    is_sick: bool = False
    illness: str = ""
    cause_of_death: str = ""
    role: str = "Habitante"
    personal_goal: str = ""
    faction: str = "Independiente"
    transport: str = "foot"  # "foot"|"horse"|"bicycle"|"steam"|"airship"
    inventory: Dict[str, int] = Field(
        default_factory=lambda: {"trigo": 0, "pan": 1, "madera": 1, "hierbas": 0, "herramientas": 0}
    )
    books_read: List[str] = Field(default_factory=list)
    current_action: str = "wander"
    action_label: str = "Observando el mundo"
    thought: str = ""
    speech: str = ""
    speech_ttl: float = 0.0
    ai_thinking: bool = False
    ai_source: str = "fallback"
    memories: List[MemoryItem] = Field(default_factory=list)
    relationships: Dict[str, Relationship] = Field(default_factory=dict)
    chat_history: List[ChatMessage] = Field(default_factory=list)


class Building(BaseModel):
    id: str
    name: str
    kind: str  # "granary"|"infirmary"|"school"|"houses"|"monument"|"farm_plot"
    x: float
    y: float
    progress: float = Field(default=0.0, ge=0.0, le=100.0)
    completed: bool = False
    built_by: str = ""


class WorldRules(BaseModel):
    food_yield_mult: float = 1.0
    heal_rate_mult: float = 1.0
    science_rate_mult: float = 1.0
    sickness_chance_mult: float = 1.0
    build_speed_mult: float = 1.0


class Invention(BaseModel):
    id: str
    name: str
    inventor: str
    description: str
    research_topic: str
    source_url: str = ""
    source_name: str = ""
    time: str


class AIReviewResult(BaseModel):
    approved: bool
    safe: bool
    correct: bool
    risk_level: str = "bajo"  # "bajo" | "medio" | "alto"
    reason: str


class CodeProposal(BaseModel):
    id: str
    author: str
    target_file: str
    title: str
    rationale: str
    proposed_change_type: str  # "world_rule" | "code_patch"
    rule_patch: Dict[str, float] = Field(default_factory=dict)
    code_snippet: str = ""
    status: str  # "approved_applied" | "approved_pending" | "rejected_by_ai" | "rejected_by_user"
    ai_review: AIReviewResult
    applied_at: str = ""
    time: str


class WorldPluginInfo(BaseModel):
    id: str
    name: str
    author: str
    description: str
    code: str
    status: str = "active"  # "active" | "disabled" | "rolled_back" | "rejected"
    ai_review: AIReviewResult
    last_error: str = ""
    runs: int = 0
    created_at: str


class CivGoal(BaseModel):
    id: str
    title: str
    description: str
    kind: str  # "build"|"science"|"food"|"materials"|"expand"|"invention"|"festival"|"population"|"plugin"
    target_value: float = 100.0
    progress: float = 0.0
    completed: bool = False
    proposed_by: str = ""
    created_at: str = ""
    completed_at: str = ""


class CivLaw(BaseModel):
    id: str
    title: str
    description: str
    effect_type: str  # "food_bonus"|"science_bonus"|"build_bonus"|"mood_bonus"|"health_bonus"|"materials_bonus"
    author: str = ""
    enacted_at: str = ""


class BookEntry(BaseModel):
    id: str
    title: str
    author: str
    author_role: str = ""
    faction: str = ""
    content: str
    written_at: str
    reads: int = 0


class FactionInfo(BaseModel):
    name: str
    motto: str
    color: str
    philosophy: str
    members: int = 0


class VoteRecord(BaseModel):
    id: str
    topic: str
    proposed_by: str
    faction: str = ""
    votes_for: int = 0
    votes_against: int = 0
    passed: bool = False
    summary: str = ""
    time: str


class WildlifeEntity(BaseModel):
    id: str
    kind: str  # "bird" | "deer" | "wolf" | "fish" | "horse" | "sheep" | "duck" | "fox" | "bear" | "rabbit"
    x: float
    y: float
    vx: float = 0.0
    vy: float = 0.0
    domesticated: bool = False
    owner_name: str = ""


class EcosystemState(BaseModel):
    trees: int = 24
    max_trees: int = 36
    firewood: float = 25.0
    winter_severity: float = 0.0
    wildlife: List[WildlifeEntity] = Field(default_factory=list)


class NewspaperIssue(BaseModel):
    day: int
    headline: str
    highlights: List[str] = Field(default_factory=list)
    population: int = 0
    era: str = "Asentamiento"
    season: str = "Primavera"
    top_visitor: str = ""
    created_at: str = ""


def default_factions() -> List[FactionInfo]:
    return [
        FactionInfo(
            name="Astrónomos",
            motto="Mirar más allá del cielo",
            color="#38bdf8",
            philosophy="Priorizan la ciencia, la biblioteca, las estrellas y la expansión del saber.",
            members=0,
        ),
        FactionInfo(
            name="Guardianes del Bosque",
            motto="La tierra vive si la cuidamos",
            color="#4ade80",
            philosophy="Defienden los árboles, la fauna, las hierbas curativas y el equilibrio natural.",
            members=0,
        ),
        FactionInfo(
            name="Arquitectos",
            motto="Piedra sobre piedra, era tras era",
            color="#f59e0b",
            philosophy="Impulsan grandes obras, talleres, comercio sólido y la expansión territorial.",
            members=0,
        ),
        FactionInfo(
            name="Rebeldes",
            motto="Libertad, arte y caminos propios",
            color="#f43f5e",
            philosophy="Cuestionan la rutina, defienden el espíritu libre, la música y los festivales.",
            members=0,
        ),
    ]


class CivilizationState(BaseModel):
    name: str = "Alba"
    era: str = "Asentamiento"  # Asentamiento -> Aldea -> Pueblo -> Ciudad -> Metrópoli -> República del Saber -> Civilización Estelar -> Era Trascendente
    season: str = "Primavera"  # Primavera -> Verano -> Otoño -> Invierno
    food: float = 40.0
    materials: float = 30.0
    science: float = 0.0
    crops_planted: int = 3
    discoveries: List[str] = Field(default_factory=list)
    buildings: List[Building] = Field(default_factory=list)
    deceased: List[Dict[str, Any]] = Field(default_factory=list)
    web_research_enabled: bool = True
    self_evolution_enabled: bool = True
    world_rules: WorldRules = Field(default_factory=WorldRules)
    inventions: List[Invention] = Field(default_factory=list)
    code_proposals: List[CodeProposal] = Field(default_factory=list)
    plugins: List[WorldPluginInfo] = Field(default_factory=list)
    active_goal: Optional[CivGoal] = None
    completed_goals: List[CivGoal] = Field(default_factory=list)
    laws: List[CivLaw] = Field(default_factory=list)
    council_count: int = 0
    autonomy_level: int = 1
    transport_tier: str = "A pie"
    library_books: List[BookEntry] = Field(default_factory=list)
    factions: List[FactionInfo] = Field(default_factory=default_factions)
    votes: List[VoteRecord] = Field(default_factory=list)
    ecosystem: EcosystemState = Field(default_factory=EcosystemState)
    custom_css: str = ""
    theme_name: str = "Estilo Original"
    theme_author: str = ""
    newspapers: List[NewspaperIssue] = Field(default_factory=list)
    active_epic_event: str = ""  # "" | "eclipse" | "meteor" | "merchant_ship"
    epic_event_ttl: float = 0.0


class FeedItem(BaseModel):
    id: str
    time: str
    text: str
    kind: str = "info"
    being_id: Optional[str] = None


class AIConfigPublic(BaseModel):
    provider: str = "lm_studio"
    base_url: str = "http://localhost:1234/v1"
    model: str = ""
    has_api_key: bool = False
    connected: bool = False
    status_message: str = "Sin probar"
    backup_base_url: str = ""
    backup_model: str = ""
    has_backup_api_key: bool = False
    active_model: str = ""


MAX_LIVING_BEINGS = 40


class AIConfigUpdate(BaseModel):
    provider: str = Field(..., max_length=32)
    base_url: str = Field(default="", max_length=200)
    api_key: Optional[str] = Field(default=None, max_length=256)
    model: str = Field(default="", max_length=120)
    backup_base_url: Optional[str] = Field(default=None, max_length=200)
    backup_api_key: Optional[str] = Field(default=None, max_length=256)
    backup_model: Optional[str] = Field(default=None, max_length=120)


class AITestRequest(BaseModel):
    base_url: Optional[str] = Field(default=None, max_length=200)
    api_key: Optional[str] = Field(default=None, max_length=256)
    model: Optional[str] = Field(default=None, max_length=120)


class CreateBeingRequest(BaseModel):
    name: Optional[str] = Field(default=None, max_length=40)
    origin: Optional[str] = Field(default=None, max_length=120)
    birthplace: Optional[str] = Field(default=None, max_length=60)
    personality: Optional[str] = Field(default=None, max_length=120)
    ambition: Optional[str] = Field(default=None, max_length=140)
    starting_story: Optional[str] = Field(default=None, max_length=280)


class TalkRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=400)


class WorldEventRequest(BaseModel):
    event_type: str = Field(..., max_length=32)  # "rain"|"sunny"|"festival"|"storm"|"abundance"|"custom"
    description: Optional[str] = Field(default=None, max_length=200)


class SimControlRequest(BaseModel):
    paused: Optional[bool] = None
    speed: Optional[float] = Field(default=None, ge=0.25, le=4.0)


class CivSettingsRequest(BaseModel):
    web_research_enabled: Optional[bool] = None
    self_evolution_enabled: Optional[bool] = None


class ResearchRequest(BaseModel):
    topic: Optional[str] = Field(default=None, max_length=120)


class ProposalDecisionRequest(BaseModel):
    action: str = Field(..., max_length=20)  # "approve" | "apply" | "reject"


class ExpandWorldRequest(BaseModel):
    being_id: Optional[str] = Field(default=None, max_length=32)
    name: Optional[str] = Field(default=None, max_length=60)


class TogglePluginRequest(BaseModel):
    enabled: bool


class VoteRequest(BaseModel):
    topic: Optional[str] = Field(default=None, max_length=160)


class EvolveStyleRequest(BaseModel):
    being_id: Optional[str] = Field(default=None, max_length=32)


class LoginRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)


FRONTIER_ZONE_POOL: List[Dict[str, str]] = [
    {
        "name": "Observatorio Estelar",
        "type": "knowledge",
        "color": "#5865a8",
        "description": "Cúpula elevada para cartografiar constelaciones y estudiar los ciclos del universo.",
    },
    {
        "name": "Mina de Piedra",
        "type": "work",
        "color": "#8c7a6b",
        "description": "Cantera fronteriza rica en piedra y minerales para levantar grandes obras.",
    },
    {
        "name": "Jardín Botánico",
        "type": "farm",
        "color": "#6da34d",
        "description": "Terrazas experimentales de cultivos, frutales y hierbas medicinales.",
    },
    {
        "name": "Puerto del Lago",
        "type": "nature",
        "color": "#45889e",
        "description": "Muelle sereno donde los habitantes pescan, meditan y contemplan el horizonte.",
    },
    {
        "name": "Universidad de Alba",
        "type": "knowledge",
        "color": "#4f7cac",
        "description": "Claustro de eruditos dedicado a la ciencia, las leyes y el Libro del Universo.",
    },
    {
        "name": "Barrio del Este",
        "type": "rest",
        "color": "#a47551",
        "description": "Nuevas viviendas acogedoras rodeadas de huertos y faroles cálidos.",
    },
    {
        "name": "Forja del Pueblo",
        "type": "work",
        "color": "#b86b4b",
        "description": "Talleres de herrería y carpintería avanzada para impulsar la civilización.",
    },
    {
        "name": "Anfiteatro",
        "type": "social",
        "color": "#c99b5b",
        "description": "Gradas abiertas al cielo para música, debates filosóficos y celebraciones.",
    },
    {
        "name": "Campos del Río",
        "type": "farm",
        "color": "#7f9c4e",
        "description": "Extensas parcelas irrigadas por el río con trigo, maíz y huertas comunitarias.",
    },
    {
        "name": "Comunidad del Valle",
        "type": "rest",
        "color": "#b5835a",
        "description": "Nueva comunidad autónoma con cabañas familiares, plaza y huertos vecinos.",
    },
    {
        "name": "Aldea de la Laguna",
        "type": "social",
        "color": "#4f8fa8",
        "description": "Poblado costero junto a la gran laguna dedicado al comercio, pesca y encuentros.",
    },
    {
        "name": "Huertos del Sur",
        "type": "farm",
        "color": "#6da34d",
        "description": "Tierras fértiles del sur cultivadas por nuevas generaciones de agricultores.",
    },
    {
        "name": "Colonia Agrícola",
        "type": "farm",
        "color": "#84a94c",
        "description": "Granja colectiva con graneros, molinos y surcos dorados de cosecha.",
    },
    {
        "name": "Barrio Artesanal",
        "type": "rest",
        "color": "#a8704c",
        "description": "Comunidad próspera de constructores, herreros y familias jóvenes.",
    },
]


class VisitorState(BaseModel):
    active: bool = False
    name: str = "El Viajero"
    x: float = 600.0
    y: float = 400.0
    health: float = 100.0
    karma: int = 0  # -100..+100
    wanted_level: int = 0  # 0..3
    status: str = "libre"  # "libre" | "perseguido" | "arrestado"
    jailed_seconds: float = 0.0


class VisitorMoveRequest(BaseModel):
    active: bool = True
    x: Optional[float] = None
    y: Optional[float] = None
    name: Optional[str] = Field(default=None, max_length=40)


class VisitorInteractRequest(BaseModel):
    target_id: str = Field(..., min_length=1, max_length=32)
    action: str = Field(..., max_length=20)  # "gift" | "heal" | "harm"


class VisitorPresence(BaseModel):
    id: str
    name: str = "Viajero"
    x: float = 600.0
    y: float = 400.0
    yaw: float = 0.0
    is_admin: bool = False
    color: str = "#38bdf8"
    points: int = 0
    rank: str = "Forastero"
    cosmetic: str = "none"  # "none" | "hat" | "cape" | "aura"
    inventory: Dict[str, int] = Field(
        default_factory=lambda: {"fish": 0, "herbs": 0, "wood": 0, "treasures": 0}
    )
    chat_text: str = ""
    chat_ttl: float = 0.0
    emote: str = ""
    emote_ttl: float = 0.0
    mount: str = "none"  # "none" | "horse" | "boat"
    pet: str = "none"  # "none" | "fox" | "owl" | "wisp"
    achievements: List[str] = Field(default_factory=list)
    fish_caught: int = 0
    total_collected: int = 0
    streak_days: int = 0
    last_daily_bonus_ts: float = 0.0


class VisitorPresenceRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    active: bool = True
    x: Optional[float] = None
    y: Optional[float] = None
    yaw: Optional[float] = None
    name: Optional[str] = Field(default=None, max_length=28)


class WorldCollectible(BaseModel):
    id: str
    kind: str  # "herbs" | "fish" | "treasure" | "wood"
    label: str
    x: float
    y: float
    points: int = 10


class VisitorMission(BaseModel):
    id: str
    title: str
    kind: str  # "herbs" | "fish" | "treasure" | "wood" | "donate"
    target_count: int
    reward_points: int


class LeaderboardEntry(BaseModel):
    visitor_id: str
    name: str
    points: int
    rank: str
    cosmetic: str


class VisitorCollectRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    collectible_id: str = Field(..., min_length=1, max_length=32)
    bonus_quality: str = Field("normal", max_length=16)


class VisitorAchievementRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)
    achievement_id: str = Field(..., min_length=1, max_length=32)


class VisitorDonateRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    item: str = Field(..., min_length=1, max_length=20)  # "fish" | "herbs" | "wood" | "treasures"


class VisitorEmoteRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    emote: Optional[str] = Field(default=None, max_length=8)
    chat: Optional[str] = Field(default=None, max_length=90)


class VisitorCosmeticRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    cosmetic: Optional[str] = Field(default=None, max_length=16)  # "none" | "hat" | "cape" | "aura"
    pet: Optional[str] = Field(default=None, max_length=16)  # "none" | "fox" | "owl" | "wisp"


class DailyRelic(BaseModel):
    day: int = 1
    x: float = 0.0
    y: float = 0.0
    name: str = "Amuleto del Alba"
    found_by: List[str] = Field(default_factory=list)


class VisitorRelicClaimRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)


class VisitorDailyBonusRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)


class VisitorStructure(BaseModel):
    id: str
    kind: str  # "campfire" | "sign" | "cabin"
    owner_id: str
    owner_name: str
    text: str = ""
    x: float
    y: float
    created_at: str


class VisitorMountRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    mount: str = Field(..., min_length=1, max_length=12)  # "none" | "horse" | "boat"


class VisitorBuildRequest(BaseModel):
    visitor_id: str = Field(..., min_length=4, max_length=36)
    kind: str = Field(..., min_length=1, max_length=16)  # "campfire" | "sign" | "cabin"
    text: Optional[str] = Field(default="", max_length=60)
    x: float
    y: float


class RaceCheckpoint(BaseModel):
    x: float
    y: float
    label: str


class RaceRecord(BaseModel):
    visitor_id: str
    name: str
    seconds: float
    day: int


class RaceState(BaseModel):
    active: bool = False
    race_id: str = ""
    title: str = "Carrera de Alba"
    checkpoints: List[RaceCheckpoint] = Field(default_factory=list)
    best_times: List[RaceRecord] = Field(default_factory=list)


class PlazaNote(BaseModel):
    id: str
    author: str
    visitor_id: str
    text: str
    day: int
    created_at: float


class CommunityGoal(BaseModel):
    id: str
    title: str
    kind: str  # "wood" | "food" | "any"
    target: int = 8
    progress: int = 0
    contributors: List[str] = Field(default_factory=list)
    completed_count: int = 0
    last_completed_at: float = 0.0


class VisitorProfileUpdateRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=2, max_length=20)


class VisitorRaceStartRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field("Viajero", max_length=20)


class VisitorRaceCheckpointRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)
    index: int = Field(..., ge=0, le=10)


class VisitorNoteRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field("Viajero", max_length=20)
    text: str = Field(..., min_length=2, max_length=90)


class VisitorSocialCitizenRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1, max_length=64)
    being_id: str = Field(..., min_length=1, max_length=64)
    action: str = Field("greet", max_length=16)  # "greet" | "gift" | "music"


class WorldSnapshot(BaseModel):
    day: int
    hour: float
    time_str: str
    weather: str
    paused: bool
    speed: float
    world_width: int = WORLD_WIDTH
    world_height: int = WORLD_HEIGHT
    zones: List[Zone] = Field(default_factory=lambda: list(ZONES))
    beings: List[Being]
    feed: List[FeedItem]
    ai_config: AIConfigPublic
    civilization: CivilizationState = Field(default_factory=CivilizationState)
    visitor: VisitorState = Field(default_factory=VisitorState)
    visitors: List[VisitorPresence] = Field(default_factory=list)
    collectibles: List[WorldCollectible] = Field(default_factory=list)
    missions: List[VisitorMission] = Field(default_factory=list)
    leaderboard: List[LeaderboardEntry] = Field(default_factory=list)
    visitor_structures: List[VisitorStructure] = Field(default_factory=list)
    race: RaceState = Field(default_factory=RaceState)
    plaza_notes: List[PlazaNote] = Field(default_factory=list)
    community_goal: CommunityGoal = Field(
        default_factory=lambda: CommunityGoal(
            id="goal-1",
            title="🔥 Gran Fogata de Alba",
            kind="wood",
            target=6,
        )
    )
    daily_relic: DailyRelic = Field(default_factory=DailyRelic)


DISCOVERY_MILESTONES: List[tuple[float, str]] = [
    (25.0, "Agricultura organizada"),
    (60.0, "Medicina herbal"),
    (110.0, "Arquitectura en piedra"),
    (170.0, "Escritura y leyes"),
    (250.0, "Astronomía"),
    (360.0, "Ingeniería hidráulica"),
    (490.0, "Imprenta comunitaria"),
    (640.0, "Energía eólica y mecánica"),
    (820.0, "Filosofía cívica y ecología"),
    (1020.0, "Cartografía celeste avanzada"),
]

SEASONS: List[str] = ["Primavera", "Verano", "Otoño", "Invierno"]

BUILDING_BLUEPRINTS: List[Dict[str, Any]] = [
    {"id": "bld_granary", "name": "Granero Comunitario", "kind": "granary", "x": 430.0, "y": 640.0},
    {"id": "bld_infirmary", "name": "Enfermería Herbal", "kind": "infirmary", "x": 405.0, "y": 245.0},
    {"id": "bld_school", "name": "Escuela de Alba", "kind": "school", "x": 765.0, "y": 170.0},
    {"id": "bld_houses", "name": "Casas de Piedra", "kind": "houses", "x": 165.0, "y": 355.0},
    {"id": "bld_farm_plot", "name": "Parcela de Riego", "kind": "farm_plot", "x": 765.0, "y": 660.0},
    {"id": "bld_monument", "name": "Monumento de Alba", "kind": "monument", "x": 600.0, "y": 295.0},
]

ADVANCED_BUILDING_CATALOG: List[Dict[str, str]] = [
    {"name": "Molino de Viento", "kind": "windmill", "desc": "Muele grano y multiplica la producción de alimento."},
    {"name": "Acueducto del Valle", "kind": "aqueduct", "desc": "Lleva agua limpia a los cultivos y hogares."},
    {"name": "Forja de Maestros", "kind": "workshop", "desc": "Acelera la producción de herramientas y materiales."},
    {"name": "Teatro Comunitario", "kind": "theater", "desc": "Espacio de música, relatos y unión cultural."},
    {"name": "Observatorio Astronómico", "kind": "observatory", "desc": "Impulsa la ciencia y el estudio del cosmos."},
    {"name": "Clínica Botánica", "kind": "clinic", "desc": "Refuerza la salud y previene epidemias."},
    {"name": "Viviendas del Horizonte", "kind": "houses", "desc": "Nuevos hogares luminosos para familias crecientes."},
    {"name": "Jardín de Invernadero", "kind": "garden", "desc": "Cultivos protegidos todo el año, incluso en invierno."},
    {"name": "Torre del Reloj", "kind": "clocktower", "desc": "Coordina el ritmo y la eficiencia de toda la ciudad."},
    {"name": "Academia de Artes y Ciencias", "kind": "academy", "desc": "Centro superior de inventores, mentores y eruditos."},
    {"name": "Mercado Cubierto", "kind": "workshop", "desc": "Amplía el intercambio artesanal y los recursos comunes."},
    {"name": "Faro de Alba", "kind": "monument", "desc": "Símbolo luminoso que guía a viajeros y eleva el ánimo."},
]


# --- Catálogo rico en español para nacimientos aleatorios ---

NAME_POOL: List[str] = [
    "Mateo", "Valentina", "Lukas", "Sofía", "Elena", "Tomás", "Nora", "Bastián",
    "Clara", "Ícaro", "Alma", "Gael", "Mía", "Dante", "Vera", "Julián",
    "Aitana", "Bruno", "Camila", "Leo", "Inés", "Rafael", "Olivia", "Nicolás",
    "Lucía", "Samuel", "Freya", "Hugo", "Celia", "Emilio",
]

OUTFIT_COLORS: List[str] = [
    "#e06c75", "#61afef", "#98c379", "#e5c07b", "#c678dd",
    "#56b6c2", "#f08c55", "#ec729c", "#74b9ff", "#55efc4",
    "#a29bfe", "#fdcb6e", "#ff7675", "#00b894",
]

HAIR_COLORS: List[str] = [
    "#2c221e", "#4a3222", "#8d5524", "#d4a359", "#b5482e",
    "#1c1c24", "#6e5a4f", "#c9c4be", "#3b2314", "#a86b32",
]

ORIGIN_POOL: List[str] = [
    "Familia humilde de agricultores",
    "Familia próspera de comerciantes",
    "Huérfano viajero criado en los caminos",
    "Hijo de eruditos y bibliotecarios",
    "Nacido durante una tormenta inolvidable",
    "Aprendiz de artesano solitario",
    "Descendiente de músicos ambulantes",
    "Crecido junto al lago entre pescadores",
    "Exiliado de un valle lejano",
    "Criado en la trastienda de una taberna acogedora",
]

BIRTHPLACE_POOL: List[str] = [
    "homes",
    "market",
    "tavern",
    "forest",
    "library",
    "plaza",
    "farm",
]

BIRTHPLACE_LABELS: Dict[str, str] = {
    "homes": "Cabañas del Norte",
    "market": "Mercado y Taller",
    "tavern": "Café y Taberna",
    "forest": "Bosque y Lago",
    "library": "Biblioteca Antigua",
    "plaza": "Plaza Central",
    "farm": "Campos de Cultivo",
}

PERSONALITY_POOL: List[str] = [
    "Curioso, reflexivo y ligeramente melancólico",
    "Alegre, hablador y optimista incluso en días grises",
    "Pragmático, trabajador y desconfiado al principio",
    "Soñador, poético y amante del silencio del bosque",
    "Ambicioso, astuto y siempre atento a oportunidades",
    "Empático, protector y buen oyente",
    "Inquieto, aventurero e impulsivo",
    "Sereno, metódico y fascinado por los libros",
    "Irónico, ingenioso y de corazón noble",
    "Tímido, observador y sorprendentemente valiente",
]

AMBITION_POOL: List[str] = [
    "Descubrir el sentido oculto de este pequeño mundo",
    "Construir una fortuna honesta en el mercado",
    "Hacer amistades verdaderas que duren toda la vida",
    "Escribir la crónica completa de todos los habitantes",
    "Encontrar paz interior junto al lago y los árboles",
    "Abrir el café más querido del pueblo",
    "Superar su origen difícil y demostrar de qué es capaz",
    "Aprender todos los secretos guardados en la biblioteca",
    "Unir al pueblo con celebraciones e historias",
    "Vivir cada día con libertad, sin ataduras ni miedo",
]

STARTING_STORY_TEMPLATES: List[str] = [
    "Llegó al mundo con apenas una mochila ligera y una pregunta constante: ¿qué destino le espera aquí?",
    "Desde pequeño aprendió que cada decisión deja huella, por pequeña que parezca.",
    "Creció escuchando historias sobre viajeros y estrellas, jurando escribir la suya propia.",
    "Sus primeros recuerdos mezclan el olor a lluvia sobre la tierra y la promesa de un nuevo comienzo.",
    "Aunque sus inicios no fueron sencillos, conserva una chispa terca que lo impulsa hacia adelante.",
    "Nació rodeado de voces y murmullos, y desde entonces observa a los demás con profunda fascinación.",
]


# 5 arquetipos iniciales bien diferenciados para arrancar el mundo con vida rica
STARTER_PROFILES: List[Dict[str, object]] = [
    {
        "name": "Elena",
        "color": "#61afef",
        "hair_color": "#3b2314",
        "zone": "library",
        "origin": "Hija de eruditos y bibliotecarios",
        "birthplace": "Biblioteca Antigua",
        "personality": "Curiosa, serena y profundamente filosófica",
        "ambition": "Comprender por qué existen ella y los demás en este mundo",
        "starting_story": "Creció entre pergaminos y mapas incompletos; sospecha que alguien observa el pueblo desde más allá del cielo.",
        "needs": {"hunger": 78, "energy": 84, "mood": 80, "social": 58, "wealth": 48},
    },
    {
        "name": "Mateo",
        "color": "#e5c07b",
        "hair_color": "#2c221e",
        "zone": "market",
        "origin": "Familia próspera de comerciantes",
        "birthplace": "Mercado y Taller",
        "personality": "Ambicioso, carismático y práctico",
        "ambition": "Convertir el mercado en el motor próspero de todo el pueblo",
        "starting_story": "Heredó el ingenio para los tratos, pero teme medir su vida solo en monedas y olvidar a las personas.",
        "needs": {"hunger": 74, "energy": 88, "mood": 76, "social": 72, "wealth": 76},
    },
    {
        "name": "Nora",
        "color": "#98c379",
        "hair_color": "#b5482e",
        "zone": "forest",
        "origin": "Nacida durante una tormenta inolvidable",
        "birthplace": "Bosque y Lago",
        "personality": "Soñadora, intuitiva y amante de la naturaleza",
        "ambition": "Encontrar armonía entre el bosque salvaje y la vida en comunidad",
        "starting_story": "Llegó al mundo bajo truenos en una cabaña al borde del bosque; siente que el clima refleja su ánimo.",
        "needs": {"hunger": 70, "energy": 80, "mood": 82, "social": 48, "wealth": 32},
    },
    {
        "name": "Tomás",
        "color": "#e06c75",
        "hair_color": "#4a3222",
        "zone": "tavern",
        "origin": "Huérfano viajero criado en los caminos",
        "birthplace": "Café y Taberna",
        "personality": "Ingenioso, resiliente y de corazón leal",
        "ambition": "Dejar de ser un forastero y echar raíces en un lugar al que llamar hogar",
        "starting_story": "Llegó sin nada en los bolsillos tras años errando, pero el calor de la taberna le devolvió la esperanza.",
        "needs": {"hunger": 62, "energy": 74, "mood": 70, "social": 76, "wealth": 20},
    },
    {
        "name": "Clara",
        "color": "#c678dd",
        "hair_color": "#d4a359",
        "zone": "plaza",
        "origin": "Familia humilde de artesanos",
        "birthplace": "Plaza Central",
        "personality": "Empática, alegre y llena de energía creativa",
        "ambition": "Unir a todos los habitantes con historias, música y amistad",
        "starting_story": "Aprendió de sus padres a crear belleza con poco; sueña con que nadie en el pueblo se sienta solo.",
        "needs": {"hunger": 82, "energy": 86, "mood": 88, "social": 85, "wealth": 35},
    },
]


def random_circumstances(
    origin: Optional[str] = None,
    birthplace: Optional[str] = None,
    personality: Optional[str] = None,
    ambition: Optional[str] = None,
    starting_story: Optional[str] = None,
) -> tuple[BirthCircumstances, str]:
    """Genera circunstancias de nacimiento combinando valores del usuario con presets ricos."""
    chosen_zone = random.choice(BIRTHPLACE_POOL)
    resolved_origin = (origin or "").strip() or random.choice(ORIGIN_POOL)
    resolved_birthplace = (birthplace or "").strip() or BIRTHPLACE_LABELS[chosen_zone]
    resolved_personality = (personality or "").strip() or random.choice(PERSONALITY_POOL)
    resolved_ambition = (ambition or "").strip() or random.choice(AMBITION_POOL)
    resolved_story = (starting_story or "").strip() or random.choice(STARTING_STORY_TEMPLATES)

    # Si el usuario escribió un lugar de nacimiento que coincide con alguna zona, úsala
    bp_lower = resolved_birthplace.lower()
    for z in ZONES:
        if z.id in bp_lower or z.name.lower() in bp_lower:
            chosen_zone = z.id
            break

    circ = BirthCircumstances(
        origin=resolved_origin,
        birthplace=resolved_birthplace,
        personality=resolved_personality,
        ambition=resolved_ambition,
        starting_story=resolved_story,
    )
    return circ, chosen_zone


def initial_needs_for_origin(origin: str) -> Needs:
    """Ajusta ligeramente las necesidades iniciales según las circunstancias de nacimiento."""
    o = origin.lower()
    wealth = random.uniform(28, 52)
    mood = random.uniform(68, 84)
    social = random.uniform(52, 78)
    hunger = random.uniform(66, 86)
    energy = random.uniform(72, 92)

    if any(k in o for k in ("comerciante", "próspera", "noble", "rica")):
        wealth = random.uniform(68, 88)
    elif any(k in o for k in ("humilde", "huérfano", "exiliado", "pobre")):
        wealth = random.uniform(14, 30)
    if any(k in o for k in ("solitario", "tormenta", "bosque")):
        social = random.uniform(38, 58)
    if any(k in o for k in ("músico", "taberna", "plaza")):
        social = random.uniform(72, 90)

    return Needs(
        hunger=round(hunger, 1),
        energy=round(energy, 1),
        mood=round(mood, 1),
        social=round(social, 1),
        wealth=round(wealth, 1),
    )


def life_stage_for_age(age_days: float) -> str:
    if age_days < 3:
        return "Recién llegado"
    if age_days < 12:
        return "Joven"
    if age_days < 30:
        return "Adulto"
    if age_days < 60:
        return "Experimentado"
    return "Sabio"
