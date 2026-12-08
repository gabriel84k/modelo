"""Servidor FastAPI para Vida IA 2D: REST API, WebSocket /ws y archivos estáticos del frontend."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict

from fastapi import Depends, FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from .ai_client import AIClient
from .auth import (
    clear_admin_cookie,
    create_session_token,
    is_admin_request,
    is_auth_enabled,
    require_admin,
    set_admin_cookie,
    verify_password,
)
from .error_log import error_journal
from .models import (
    AIConfigPublic,
    AIConfigUpdate,
    AITestRequest,
    Being,
    CivSettingsRequest,
    CivilizationState,
    CreateBeingRequest,
    EvolveStyleRequest,
    ExpandWorldRequest,
    LoginRequest,
    ProposalDecisionRequest,
    ResearchRequest,
    SimControlRequest,
    TalkRequest,
    TogglePluginRequest,
    VisitorAchievementRequest,
    VisitorBuildRequest,
    VisitorCollectRequest,
    VisitorCosmeticRequest,
    VisitorDailyBonusRequest,
    VisitorDonateRequest,
    VisitorEmoteRequest,
    VisitorInteractRequest,
    VisitorMountRequest,
    VisitorMoveRequest,
    VisitorNoteRequest,
    VisitorPresenceRequest,
    VisitorProfileUpdateRequest,
    VisitorRaceCheckpointRequest,
    VisitorRaceStartRequest,
    VisitorRelicClaimRequest,
    VisitorSocialCitizenRequest,
    VoteRequest,
    WorldEventRequest,
    WorldSnapshot,
)
from .simulation import WorldSimulation

PROJECT_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"

ai_client = AIClient()
simulation = WorldSimulation(ai_client)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    simulation.start()
    try:
        yield
    finally:
        simulation.save_state(silent=True)
        await simulation.stop()
        await ai_client.close()


app = FastAPI(
    title="Vida IA 2D",
    description="Simulador autónomo de vida 2D impulsado por IA local o en la nube.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ------------------------------------------------------------------
# Autenticación: Administrador vs. Invitados
# ------------------------------------------------------------------
@app.get("/api/auth/status")
async def auth_status(request: Request) -> Dict[str, Any]:
    return {
        "auth_enabled": is_auth_enabled(),
        "is_admin": is_admin_request(request),
    }


@app.post("/api/auth/login")
async def auth_login(req: LoginRequest, response: Response) -> Dict[str, Any]:
    if not verify_password(req.password):
        raise HTTPException(status_code=401, detail="Contraseña de administrador incorrecta.")
    token = create_session_token()
    set_admin_cookie(response, token)
    return {"ok": True, "is_admin": True, "auth_enabled": is_auth_enabled()}


@app.post("/api/auth/logout")
async def auth_logout(response: Response) -> Dict[str, Any]:
    clear_admin_cookie(response)
    return {"ok": True, "is_admin": not is_auth_enabled(), "auth_enabled": is_auth_enabled()}


def _sanitize_world_for_guest(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Oculta detalles de configuración de IA y código auto-generado para usuarios invitados."""
    if "ai_config" in payload and isinstance(payload["ai_config"], dict):
        connected = bool(payload["ai_config"].get("connected", False))
        payload["ai_config"] = {
            "provider": "protected",
            "base_url": "",
            "model": "",
            "has_api_key": False,
            "connected": connected,
            "status_message": "Protegido (solo Administrador)",
            "backup_base_url": "",
            "backup_model": "",
            "has_backup_api_key": False,
            "active_model": "",
        }
    if "civilization" in payload and isinstance(payload["civilization"], dict):
        payload["civilization"]["code_proposals"] = []
        payload["civilization"]["plugins"] = []
    return payload


# ------------------------------------------------------------------
# WebSocket optimizado (~3 Hz): estado completo al conectar/cambios + deltas livianos
# ------------------------------------------------------------------
@app.websocket("/ws")
async def world_websocket(websocket: WebSocket) -> None:
    await websocket.accept()
    from .auth import COOKIE_NAME, verify_session_token
    ws_is_admin = (not is_auth_enabled()) or verify_session_token(websocket.cookies.get(COOKIE_NAME))
    last_sig = None
    ticks_since_full = 0
    try:
        while True:
            sig = simulation.get_ws_signature()
            if last_sig is None or sig != last_sig or ticks_since_full >= 45:
                payload = simulation.get_snapshot().model_dump()
                payload["type"] = "full"
                if not ws_is_admin:
                    _sanitize_world_for_guest(payload)
                await websocket.send_json(payload)
                last_sig = sig
                ticks_since_full = 0
            else:
                await websocket.send_json(simulation.get_delta_snapshot())
                ticks_since_full += 1
            await asyncio.sleep(0.35)
    except WebSocketDisconnect:
        pass
    except Exception:
        try:
            await websocket.close()
        except Exception:
            pass


# ------------------------------------------------------------------
# Endpoints REST del Mundo y Simulación
# ------------------------------------------------------------------
@app.get("/api/world")
async def get_world(request: Request) -> Dict[str, Any]:
    payload = simulation.get_snapshot().model_dump()
    if not is_admin_request(request):
        _sanitize_world_for_guest(payload)
    return payload


@app.post("/api/sim/control", response_model=WorldSnapshot, dependencies=[Depends(require_admin)])
async def sim_control(req: SimControlRequest) -> WorldSnapshot:
    return simulation.set_control(paused=req.paused, speed=req.speed)


@app.post("/api/beings", response_model=Being, dependencies=[Depends(require_admin)])
async def create_being(req: CreateBeingRequest) -> Being:
    try:
        return simulation.spawn_being(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/beings/{being_id}/talk", dependencies=[Depends(require_admin)])
async def talk_to_being(being_id: str, req: TalkRequest) -> Dict[str, Any]:
    try:
        result = await simulation.talk_to_being(being_id, req.message.strip())
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")
    return {
        "reply": result["reply"],
        "thought": result["thought"],
        "being": result["being"].model_dump(),
        "ai_source": result["ai_source"],
    }


@app.post("/api/world/event", dependencies=[Depends(require_admin)])
async def trigger_world_event(req: WorldEventRequest) -> Dict[str, Any]:
    event_item = simulation.trigger_event(req.event_type, req.description)
    return {
        "ok": True,
        "event": event_item.model_dump(),
        "world": simulation.get_snapshot().model_dump(),
    }


@app.post("/api/world/reset", response_model=WorldSnapshot, dependencies=[Depends(require_admin)])
async def reset_world() -> WorldSnapshot:
    return simulation.reset_world()


@app.post("/api/world/save", dependencies=[Depends(require_admin)])
async def save_world() -> Dict[str, Any]:
    saved_path = simulation.save_state()
    return {
        "ok": True,
        "path": saved_path,
        "message": "Estado del mundo guardado en world_state.json.",
    }


# ------------------------------------------------------------------
# Endpoints de Investigación en Internet y "El Libro del Universo"
# ------------------------------------------------------------------
@app.post("/api/civilization/settings", response_model=CivilizationState, dependencies=[Depends(require_admin)])
async def update_civilization_settings(req: CivSettingsRequest) -> CivilizationState:
    return simulation.update_civ_settings(
        web_research_enabled=req.web_research_enabled,
        self_evolution_enabled=req.self_evolution_enabled,
    )


@app.post("/api/civilization/council", dependencies=[Depends(require_admin)])
async def convene_council_now() -> Dict[str, Any]:
    return await simulation.convene_autonomous_council()


@app.post("/api/civilization/vote", dependencies=[Depends(require_admin)])
async def hold_civilization_vote(req: VoteRequest = VoteRequest()) -> Dict[str, Any]:
    return await simulation.hold_faction_vote(topic=req.topic)


@app.get("/api/civilization/export-wisdom", dependencies=[Depends(require_admin)])
async def export_civilization_wisdom(format: str = "md"):
    """Exporta toda la sabiduría recolectada (descubrimientos, inventos, leyes, plugins, propuestas y memorias)."""
    snap = simulation.get_snapshot()
    civ = snap.civilization
    slug = "".join(c.lower() if c.isalnum() else "_" for c in civ.name).strip("_") or "civilizacion"
    filename_base = f"sabiduria_{slug}_dia_{snap.day}"

    if format.lower() == "json":
        payload = {
            "exported_at": snap.time_str,
            "day": snap.day,
            "civilization": {
                "name": civ.name,
                "era": civ.era,
                "science": civ.science,
                "discoveries": list(civ.discoveries),
                "inventions": [i.model_dump() for i in civ.inventions],
                "laws": [l.model_dump() for l in getattr(civ, "laws", [])],
                "world_rules": civ.world_rules.model_dump(),
                "code_proposals": [p.model_dump() for p in civ.code_proposals],
                "plugins": [p.model_dump() for p in civ.plugins],
                "buildings": [b.model_dump() for b in civ.buildings],
                "deceased": list(civ.deceased),
                "library_books": [bk.model_dump() for bk in civ.library_books],
                "factions": [f.model_dump() for f in civ.factions],
                "votes": [v.model_dump() for v in civ.votes],
                "ecosystem": civ.ecosystem.model_dump(),
            },
            "zones": [z.model_dump() for z in snap.zones],
            "beings_wisdom": [
                {
                    "name": b.name,
                    "role": b.role,
                    "age_days": b.age_days,
                    "alive": b.alive,
                    "knowledge": b.needs.knowledge,
                    "personal_goal": getattr(b, "personal_goal", ""),
                    "thought": b.thought,
                    "memories": [m.model_dump() for m in b.memories],
                }
                for b in snap.beings
            ],
        }
        return JSONResponse(
            content=payload,
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.json"'},
        )

    # Formato Markdown legible (Enciclopedia)
    lines = [
        f"# 📚 Enciclopedia y Sabiduría de {civ.name}",
        "",
        f"- **Fecha del mundo:** {snap.time_str}",
        f"- **Era:** {civ.era}",
        f"- **Ciencia acumulada:** {civ.science:.1f}",
        f"- **Territorio explorado:** {snap.world_width}×{snap.world_height} ({len(snap.zones)} zonas)",
        f"- **Habitantes vivos:** {sum(1 for b in snap.beings if b.alive)} · **Fallecidos:** {len(civ.deceased)}",
        "",
        "## 🔬 Descubrimientos Científicos",
    ]
    if civ.discoveries:
        for d in civ.discoveries:
            lines.append(f"- {d}")
    else:
        lines.append("- *(Aún sin descubrimientos registrados)*")

    lines.append("")
    lines.append("## 💡 Inventos e Investigaciones en Internet")
    if civ.inventions:
        for inv in civ.inventions:
            src = f" — [Fuente]({inv.source_url})" if inv.source_url else ""
            lines.append(f"- **{inv.name}** *(por {inv.inventor}, {inv.time})*: {inv.description} *(Tema: {inv.research_topic})*{src}")
    else:
        lines.append("- *(Aún sin inventos registrados)*")

    laws = getattr(civ, "laws", []) or []
    lines.append("")
    lines.append("## ⚖️ Leyes y Principios de la Civilización")
    if laws:
        for law in laws:
            lines.append(f"- **{law.title}** *(propuesta por {law.author or 'Consejo'}, {law.enacted_at})*: {law.description}")
    else:
        lines.append("- *(Aún sin leyes promulgadas)*")

    lines.append("")
    lines.append("## 🔌 Plugins de Código Escritos por los Habitantes")
    if civ.plugins:
        for pl in civ.plugins:
            lines.append(f"### {pl.name} (`{pl.status}` · ejecuciones: {pl.runs})")
            lines.append(f"- **Autor:** {pl.author} ({pl.created_at})")
            lines.append(f"- **Descripción:** {pl.description}")
            lines.append("```python")
            lines.append(pl.code)
            lines.append("```")
    else:
        lines.append("- *(Aún sin plugins creados)*")

    lines.append("")
    lines.append("## 🧬 Propuestas del Libro del Universo")
    if civ.code_proposals:
        for pr in civ.code_proposals:
            lines.append(f"- **{pr.title}** (`{pr.status}`) por *{pr.author}* sobre `{pr.target_file}`: {pr.rationale}")
    else:
        lines.append("- *(Aún sin propuestas de código)*")

    lines.append("")
    lines.append("## 📖 Biblioteca Viva (Libros de Legado)")
    if civ.library_books:
        for bk in civ.library_books:
            lines.append(f"- **«{bk.title}»** por *{bk.author}* ({bk.author_role}, {bk.faction} · {bk.written_at} · lecturas: {bk.reads}): {bk.content}")
    else:
        lines.append("- *(Aún sin libros de legado escritos)*")

    lines.append("")
    lines.append("## 🏛️ Facciones y Filosofías")
    for fac in civ.factions:
        lines.append(f"- **{fac.name}** ({fac.members} miembros) — *{fac.motto}*: {fac.philosophy}")

    lines.append("")
    lines.append("## 🗳️ Votaciones Democráticas")
    if civ.votes:
        for vt in civ.votes[:15]:
            verdict = "APROBADA" if vt.passed else "RECHAZADA"
            lines.append(f"- [{vt.time}] **{vt.topic}** ({vt.proposed_by}, {vt.faction}) — {vt.votes_for} a favor / {vt.votes_against} en contra ({verdict}). {vt.summary}")
    else:
        lines.append("- *(Aún sin votaciones registradas)*")

    lines.append("")
    lines.append("## 🌲 Ecosistema Vivo")
    eco = civ.ecosystem
    lines.append(f"- **Árboles en el bosque:** {eco.trees}/{eco.max_trees}")
    lines.append(f"- **Reservas de leña:** {eco.firewood:.1f}")
    lines.append(f"- **Severidad invernal:** {eco.winter_severity:.1f}")
    lines.append(f"- **Fauna activa:** {len(eco.wildlife)} criaturas")

    lines.append("")
    lines.append("## 🧠 Sabiduría y Recuerdos de los Habitantes")
    ranked_beings = sorted(snap.beings, key=lambda b: (b.needs.knowledge + b.age_days * 1.5), reverse=True)
    for b in ranked_beings:
        estado = "Vivo" if b.alive else f"Fallecido ({b.cause_of_death})"
        lines.append(f"### {b.name} — {b.role} ({b.age_days:.1f} días · Conocimiento: {b.needs.knowledge:.0f}% · {estado})")
        lines.append(f"- **Origen:** {b.circumstances.origin}")
        lines.append(f"- **Ambición:** {b.circumstances.ambition}")
        if getattr(b, "personal_goal", ""):
            lines.append(f"- **Objetivo actual:** {b.personal_goal}")
        lines.append(f"- **Último pensamiento:** «{b.thought}»")
        if b.memories:
            lines.append("- **Recuerdos clave:**")
            for m in b.memories[-8:]:
                lines.append(f"  - [{m.time}] {m.text}")
        lines.append("")

    md_text = "\n".join(lines)
    return PlainTextResponse(
        content=md_text,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename_base}.md"'},
    )


@app.post("/api/beings/{being_id}/research", dependencies=[Depends(require_admin)])
async def research_for_being(being_id: str, req: ResearchRequest = ResearchRequest()) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_research(being_id, req.topic)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/beings/{being_id}/inspect-code", dependencies=[Depends(require_admin)])
async def inspect_code_for_being(being_id: str) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_code_inspection(being_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/beings/{being_id}/write-book", dependencies=[Depends(require_admin)])
async def write_legacy_book_for_being(being_id: str) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_write_book(being_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/proposals/{proposal_id}/decision", dependencies=[Depends(require_admin)])
async def decide_proposal(proposal_id: str, req: ProposalDecisionRequest) -> Dict[str, Any]:
    try:
        return simulation.apply_or_reject_proposal(proposal_id, req.action)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró la propuesta '{proposal_id}'.")


@app.post("/api/world/expand", dependencies=[Depends(require_admin)])
async def expand_world_map(req: ExpandWorldRequest = ExpandWorldRequest()) -> Dict[str, Any]:
    return await simulation.expand_map_with_new_zone(being_id=req.being_id, custom_name=req.name)


@app.post("/api/world/evolve-style", dependencies=[Depends(require_admin)])
async def evolve_world_style(req: EvolveStyleRequest = EvolveStyleRequest()) -> Dict[str, Any]:
    return await simulation.evolve_world_style(being_id=req.being_id)


@app.post("/api/world/reset-style", dependencies=[Depends(require_admin)])
async def reset_world_style() -> Dict[str, Any]:
    return simulation.reset_world_style()


@app.post("/api/visitor/presence")
async def update_visitor_presence(req: VisitorPresenceRequest, request: Request) -> Dict[str, Any]:
    is_admin = is_admin_request(request)
    visitors = simulation.update_visitor_presence(
        visitor_id=req.visitor_id,
        active=req.active,
        x=req.x,
        y=req.y,
        yaw=req.yaw,
        name=req.name,
        is_admin=is_admin,
    )
    return {"ok": True, "count": len(visitors)}


@app.get("/api/visitor/board")
async def get_visitor_board() -> Dict[str, Any]:
    return {
        "missions": [m.model_dump() for m in simulation.missions],
        "collectibles": [c.model_dump() for c in simulation.collectibles.values()],
        "leaderboard": [e.model_dump() for e in simulation.get_leaderboard()],
    }


@app.post("/api/visitor/collect")
async def collect_world_item(req: VisitorCollectRequest) -> Dict[str, Any]:
    return simulation.visitor_collect(req.visitor_id, req.collectible_id, req.bonus_quality)


@app.post("/api/visitor/donate")
async def donate_visitor_item(req: VisitorDonateRequest) -> Dict[str, Any]:
    return simulation.visitor_donate(req.visitor_id, req.item)


@app.post("/api/visitor/emote")
async def send_visitor_emote(req: VisitorEmoteRequest) -> Dict[str, Any]:
    return simulation.visitor_emote_or_chat(req.visitor_id, req.emote, req.chat)


@app.post("/api/visitor/cosmetic")
async def equip_visitor_cosmetic(req: VisitorCosmeticRequest) -> Dict[str, Any]:
    try:
        return simulation.visitor_set_cosmetic(req.visitor_id, req.cosmetic, req.pet)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/mount")
async def set_visitor_mount(req: VisitorMountRequest) -> Dict[str, Any]:
    return simulation.visitor_set_mount(req.visitor_id, req.mount)


@app.post("/api/visitor/build")
async def build_visitor_structure(req: VisitorBuildRequest) -> Dict[str, Any]:
    return simulation.visitor_place_structure(
        visitor_id=req.visitor_id,
        kind=req.kind,
        text=req.text or "",
        x=req.x,
        y=req.y,
    )


@app.post("/api/visitor/profile")
async def update_visitor_profile_endpoint(req: VisitorProfileUpdateRequest) -> Dict[str, Any]:
    try:
        return simulation.update_visitor_profile(req.visitor_id, req.name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/race/start")
async def start_visitor_race_endpoint(req: VisitorRaceStartRequest) -> Dict[str, Any]:
    try:
        return simulation.start_visitor_race(req.visitor_id, req.name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/race/checkpoint")
async def hit_race_checkpoint_endpoint(req: VisitorRaceCheckpointRequest) -> Dict[str, Any]:
    try:
        return simulation.hit_race_checkpoint(req.visitor_id, req.index)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/note")
async def add_plaza_note_endpoint(req: VisitorNoteRequest) -> Dict[str, Any]:
    try:
        return simulation.add_plaza_note(req.visitor_id, req.name, req.text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/achievement")
async def unlock_visitor_achievement_endpoint(req: VisitorAchievementRequest) -> Dict[str, Any]:
    try:
        return simulation.unlock_client_achievement(req.visitor_id, req.achievement_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/citizen-social")
async def visitor_social_citizen_endpoint(req: VisitorSocialCitizenRequest) -> Dict[str, Any]:
    try:
        return simulation.visitor_socialize_citizen(req.visitor_id, req.being_id, req.action)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/relic/claim")
async def claim_daily_relic_endpoint(req: VisitorRelicClaimRequest) -> Dict[str, Any]:
    try:
        return simulation.claim_daily_relic(req.visitor_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/daily-bonus")
async def claim_daily_bonus_endpoint(req: VisitorDailyBonusRequest) -> Dict[str, Any]:
    try:
        return simulation.claim_daily_bonus(req.visitor_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/visitor/state", dependencies=[Depends(require_admin)])
async def update_visitor(req: VisitorMoveRequest) -> Dict[str, Any]:
    v = simulation.update_visitor_state(active=req.active, x=req.x, y=req.y, name=req.name)
    return {"ok": True, "visitor": v.model_dump()}


@app.post("/api/visitor/interact", dependencies=[Depends(require_admin)])
async def interact_as_visitor(req: VisitorInteractRequest) -> Dict[str, Any]:
    try:
        return simulation.visitor_interact(req.target_id, req.action)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{req.target_id}'.")


@app.post("/api/beings/{being_id}/create-plugin", dependencies=[Depends(require_admin)])
async def create_plugin_for_being(being_id: str) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_create_plugin(being_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/plugins/{plugin_id}/toggle", dependencies=[Depends(require_admin)])
async def toggle_world_plugin(plugin_id: str, req: TogglePluginRequest) -> Dict[str, Any]:
    try:
        return simulation.toggle_plugin(plugin_id, req.enabled)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el plugin '{plugin_id}'.")


# ------------------------------------------------------------------
# Endpoints REST de Configuración de IA (SOLO ADMINISTRADOR)
# ------------------------------------------------------------------
@app.get("/api/ai/config", response_model=AIConfigPublic, dependencies=[Depends(require_admin)])
async def get_ai_config() -> AIConfigPublic:
    return ai_client.get_public_config()


@app.post("/api/ai/config", response_model=AIConfigPublic, dependencies=[Depends(require_admin)])
async def update_ai_config(req: AIConfigUpdate) -> AIConfigPublic:
    return ai_client.update_config(req)


@app.post("/api/ai/test", dependencies=[Depends(require_admin)])
async def test_ai_connection(req: AITestRequest) -> Dict[str, Any]:
    return await ai_client.test_connection(
        base_url=req.base_url,
        api_key=req.api_key,
        model=req.model,
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    error_journal.record(
        source="api",
        message=f"Error no controlado en {request.method} {request.url.path}: {exc}",
        exc=exc,
        level="error",
    )
    return JSONResponse(status_code=500, content={"detail": "Error interno del servidor registrado en la bitácora."})


class ClientErrorReport(BaseModel):
    source: str = Field(default="frontend", max_length=40)
    message: str = Field(..., min_length=1, max_length=300)
    details: str = Field(default="", max_length=1500)
    level: str = Field(default="error", max_length=16)


@app.get("/api/errors", dependencies=[Depends(require_admin)])
async def list_errors(only_unresolved: bool = False) -> Dict[str, Any]:
    return error_journal.list_entries(only_unresolved=only_unresolved)


@app.post("/api/errors/client")
async def report_client_error(req: ClientErrorReport) -> Dict[str, Any]:
    entry = error_journal.record(
        source=req.source or "frontend",
        message=req.message,
        details=req.details,
        level=req.level,
    )
    return {"ok": True, "entry": entry}


@app.post("/api/errors/{error_id}/resolve", dependencies=[Depends(require_admin)])
async def resolve_error(error_id: str) -> Dict[str, Any]:
    entry = error_journal.resolve(error_id, resolved=True)
    if not entry:
        raise HTTPException(status_code=404, detail="Error no encontrado")
    return {"ok": True, "entry": entry}


@app.post("/api/errors/clear", dependencies=[Depends(require_admin)])
async def clear_errors(only_resolved: bool = False) -> Dict[str, Any]:
    removed = error_journal.clear(only_resolved=only_resolved)
    return {"ok": True, "removed": removed}


# ------------------------------------------------------------------
# Archivos estáticos del frontend (soporta /, /static/* y /*)
# ------------------------------------------------------------------
def _resolve_frontend_file(relative_path: str) -> Path | None:
    if not FRONTEND_DIR.exists():
        return None
    base = FRONTEND_DIR.resolve()
    target = (base / relative_path).resolve()
    try:
        target.relative_to(base)
    except ValueError:
        return None
    if target.is_file():
        return target
    return None


@app.get("/")
async def serve_index():
    index_file = _resolve_frontend_file("index.html")
    if index_file:
        return FileResponse(index_file)
    return JSONResponse(
        {"status": "ok", "message": "Vida IA 2D backend activo. Coloca frontend/index.html para ver el terrario."}
    )


@app.get("/static/{asset_path:path}")
async def serve_static_prefixed(asset_path: str):
    file_path = _resolve_frontend_file(asset_path)
    if file_path:
        return FileResponse(file_path)
    raise HTTPException(status_code=404, detail="Archivo no encontrado")


@app.get("/{asset_path:path}")
async def serve_root_asset(asset_path: str):
    if asset_path.startswith("api/") or asset_path == "ws":
        raise HTTPException(status_code=404, detail="Ruta no encontrada")
    file_path = _resolve_frontend_file(asset_path)
    if file_path:
        return FileResponse(file_path)
    raise HTTPException(status_code=404, detail="Archivo no encontrado")
