"""Servidor FastAPI para Vida IA 2D: REST API, WebSocket /ws y archivos estáticos del frontend."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from .ai_client import AIClient
from .error_log import error_journal
from .models import (
    AIConfigPublic,
    AIConfigUpdate,
    AITestRequest,
    Being,
    CivSettingsRequest,
    CivilizationState,
    CreateBeingRequest,
    ExpandWorldRequest,
    ProposalDecisionRequest,
    ResearchRequest,
    SimControlRequest,
    TalkRequest,
    TogglePluginRequest,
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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ------------------------------------------------------------------
# WebSocket en tiempo real (~8 Hz)
# ------------------------------------------------------------------
@app.websocket("/ws")
async def world_websocket(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            snapshot = simulation.get_snapshot()
            await websocket.send_json(snapshot.model_dump())
            await asyncio.sleep(0.125)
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
@app.get("/api/world", response_model=WorldSnapshot)
async def get_world() -> WorldSnapshot:
    return simulation.get_snapshot()


@app.post("/api/sim/control", response_model=WorldSnapshot)
async def sim_control(req: SimControlRequest) -> WorldSnapshot:
    return simulation.set_control(paused=req.paused, speed=req.speed)


@app.post("/api/beings", response_model=Being)
async def create_being(req: CreateBeingRequest) -> Being:
    return simulation.spawn_being(req)


@app.post("/api/beings/{being_id}/talk")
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


@app.post("/api/world/event")
async def trigger_world_event(req: WorldEventRequest) -> Dict[str, Any]:
    event_item = simulation.trigger_event(req.event_type, req.description)
    return {
        "ok": True,
        "event": event_item.model_dump(),
        "world": simulation.get_snapshot().model_dump(),
    }


@app.post("/api/world/reset", response_model=WorldSnapshot)
async def reset_world() -> WorldSnapshot:
    return simulation.reset_world()


@app.post("/api/world/save")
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
@app.post("/api/civilization/settings", response_model=CivilizationState)
async def update_civilization_settings(req: CivSettingsRequest) -> CivilizationState:
    return simulation.update_civ_settings(
        web_research_enabled=req.web_research_enabled,
        self_evolution_enabled=req.self_evolution_enabled,
    )


@app.post("/api/civilization/council")
async def convene_council_now() -> Dict[str, Any]:
    return await simulation.convene_autonomous_council()


@app.post("/api/beings/{being_id}/research")
async def research_for_being(being_id: str, req: ResearchRequest = ResearchRequest()) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_research(being_id, req.topic)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/beings/{being_id}/inspect-code")
async def inspect_code_for_being(being_id: str) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_code_inspection(being_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/proposals/{proposal_id}/decision")
async def decide_proposal(proposal_id: str, req: ProposalDecisionRequest) -> Dict[str, Any]:
    try:
        return simulation.apply_or_reject_proposal(proposal_id, req.action)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró la propuesta '{proposal_id}'.")


@app.post("/api/world/expand")
async def expand_world_map(req: ExpandWorldRequest = ExpandWorldRequest()) -> Dict[str, Any]:
    return await simulation.expand_map_with_new_zone(being_id=req.being_id, custom_name=req.name)


@app.post("/api/beings/{being_id}/create-plugin")
async def create_plugin_for_being(being_id: str) -> Dict[str, Any]:
    try:
        return await simulation.trigger_being_create_plugin(being_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el habitante '{being_id}'.")


@app.post("/api/plugins/{plugin_id}/toggle")
async def toggle_world_plugin(plugin_id: str, req: TogglePluginRequest) -> Dict[str, Any]:
    try:
        return simulation.toggle_plugin(plugin_id, req.enabled)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"No se encontró el plugin '{plugin_id}'.")


# ------------------------------------------------------------------
# Endpoints REST de Configuración de IA (LM Studio / Ollama / Internet)
# ------------------------------------------------------------------
@app.get("/api/ai/config", response_model=AIConfigPublic)
async def get_ai_config() -> AIConfigPublic:
    return ai_client.get_public_config()


@app.post("/api/ai/config", response_model=AIConfigPublic)
async def update_ai_config(req: AIConfigUpdate) -> AIConfigPublic:
    return ai_client.update_config(req)


@app.post("/api/ai/test")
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
    source: str = "frontend"
    message: str
    details: str = ""
    level: str = "error"


@app.get("/api/errors")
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


@app.post("/api/errors/{error_id}/resolve")
async def resolve_error(error_id: str) -> Dict[str, Any]:
    entry = error_journal.resolve(error_id, resolved=True)
    if not entry:
        raise HTTPException(status_code=404, detail="Error no encontrado")
    return {"ok": True, "entry": entry}


@app.post("/api/errors/clear")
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
