"""Motor de plugins sandboxed escritos por habitantes IA con validación AST y auto-rollback."""

from __future__ import annotations

import ast
import re
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from .error_log import error_journal
from .models import WorldPluginInfo

FORBIDDEN_NAMES = {
    "exec",
    "eval",
    "open",
    "__import__",
    "compile",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "input",
    "breakpoint",
    "os",
    "sys",
    "subprocess",
    "shutil",
    "socket",
    "pathlib",
    "ctypes",
    "importlib",
    "builtins",
    "__builtins__",
    "type",
    "object",
    "dir",
    "help",
}

SAFE_BUILTINS: Dict[str, Any] = {
    "min": min,
    "max": max,
    "abs": abs,
    "round": round,
    "len": len,
    "int": int,
    "float": float,
    "str": str,
    "bool": bool,
    "range": range,
}


def validate_plugin_code(code: str) -> Tuple[bool, str]:
    """Validador AST estricto: impide imports, bucles while, dunders y llamadas peligrosas."""
    src = (code or "").strip()
    if not src:
        return False, "El código del plugin está vacío."
    if len(src) > 3500:
        return False, "El código del plugin excede el límite seguro de 3500 caracteres."

    try:
        tree = ast.parse(src, mode="exec")
    except SyntaxError as exc:
        return False, f"Error de sintaxis Python en línea {exc.lineno}: {exc.msg}"

    has_on_tick = False
    for stmt in tree.body:
        if isinstance(stmt, ast.FunctionDef) and stmt.name == "on_tick":
            if len(stmt.args.args) >= 2:
                has_on_tick = True

    if not has_on_tick:
        return False, "El plugin debe definir una función de nivel superior `def on_tick(api, sim_hours):`."

    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            return False, "No se permiten sentencias `import` dentro de plugins del mundo."
        if isinstance(node, ast.While):
            return False, "No se permiten bucles `while` para evitar bloqueos infinitos."
        if isinstance(node, ast.Name):
            if node.id in FORBIDDEN_NAMES:
                return False, f"Identificador prohibido por seguridad: `{node.id}`."
            if node.id.startswith("__") or node.id.endswith("__"):
                return False, f"Acceso a identificador dunder prohibido: `{node.id}`."
        if isinstance(node, ast.Attribute):
            if node.attr.startswith("__") or node.attr.endswith("__"):
                return False, f"Acceso a atributo dunder prohibido: `.{node.attr}`."
            if node.attr in FORBIDDEN_NAMES:
                return False, f"Atributo prohibido por seguridad: `.{node.attr}`."

    return True, "Validación AST superada: código seguro y acotado."


class WorldPluginAPI:
    """Fachada segura y acotada que los plugins pueden invocar para influir en la civilización."""

    def __init__(self, sim: Any, plugin: WorldPluginInfo, last_announce_map: Dict[str, float], now: float) -> None:
        self._sim = sim
        self._plugin = plugin
        self._last_announce_map = last_announce_map
        self._now = now

    def get_stats(self) -> Dict[str, Any]:
        living = [b for b in self._sim.beings.values() if b.alive]
        sick = sum(1 for b in living if b.is_sick)
        civ = self._sim.civilization
        return {
            "day": int(self._sim.day),
            "hour": round(float(self._sim.hour), 2),
            "weather": str(self._sim.weather),
            "food": round(float(civ.food), 2),
            "materials": round(float(civ.materials), 2),
            "science": round(float(civ.science), 2),
            "population": len(living),
            "sick_count": sick,
            "era": str(civ.era),
            "zones_count": len(self._sim.zones),
        }

    def add_food(self, amount: float) -> None:
        delta = max(-2.0, min(5.0, float(amount)))
        civ = self._sim.civilization
        civ.food = round(max(0.0, min(500.0, civ.food + delta)), 2)

    def add_materials(self, amount: float) -> None:
        delta = max(-2.0, min(5.0, float(amount)))
        civ = self._sim.civilization
        civ.materials = round(max(0.0, min(500.0, civ.materials + delta)), 2)

    def add_science(self, amount: float) -> None:
        delta = max(0.0, min(5.0, float(amount)))
        civ = self._sim.civilization
        civ.science = round(civ.science + delta, 2)

    def heal_all(self, amount: float) -> None:
        delta = max(0.0, min(4.0, float(amount)))
        for b in self._sim.beings.values():
            if b.alive:
                b.needs.health = round(min(100.0, b.needs.health + delta), 1)

    def boost_mood(self, amount: float) -> None:
        delta = max(-2.0, min(4.0, float(amount)))
        for b in self._sim.beings.values():
            if b.alive:
                b.needs.mood = round(max(0.0, min(100.0, b.needs.mood + delta)), 1)

    def boost_knowledge(self, amount: float) -> None:
        delta = max(0.0, min(3.0, float(amount)))
        for b in self._sim.beings.values():
            if b.alive:
                b.needs.knowledge = round(min(100.0, b.needs.knowledge + delta), 1)

    def boost_energy(self, amount: float) -> None:
        delta = max(0.0, min(4.0, float(amount)))
        for b in self._sim.beings.values():
            if b.alive:
                b.needs.energy = round(min(100.0, b.needs.energy + delta), 1)

    def advance_building(self, amount: float) -> None:
        delta = max(0.0, min(3.5, float(amount)))
        active = self._sim._active_building()
        if active and self._sim.civilization.materials >= 1.0:
            self._sim.civilization.materials = round(max(0.0, self._sim.civilization.materials - 0.5), 2)
            active.progress = round(min(100.0, active.progress + delta), 1)
            if active.progress >= 100.0 and not active.completed:
                self._sim._complete_building(active, f"Plugin {self._plugin.name}", None)

    def plant_crop(self) -> None:
        civ = self._sim.civilization
        if civ.crops_planted < 60:
            civ.crops_planted = min(60, civ.crops_planted + 1)

    def announce(self, text: str) -> None:
        last_ts = self._last_announce_map.get(self._plugin.id, 0.0)
        if (self._now - last_ts) < 45.0:
            return
        msg = str(text or "").strip()[:140]
        if not msg:
            return
        self._last_announce_map[self._plugin.id] = self._now
        self._sim._add_feed(f"🧩 [{self._plugin.name}] {msg}", kind="world")


class PluginEngine:
    """Compila, persiste y ejecuta plugins sandboxed con auto-rollback ante cualquier fallo."""

    def __init__(self, project_root: Path) -> None:
        self.project_root = project_root.resolve()
        self.plugins_dir = self.project_root / "world_plugins"
        self._compiled: Dict[str, Callable[[WorldPluginAPI, float], None]] = {}
        self._last_run_at: float = 0.0
        self._last_announce_at: Dict[str, float] = {}

    def save_plugin_file(self, plugin: WorldPluginInfo) -> Path:
        self.plugins_dir.mkdir(parents=True, exist_ok=True)
        safe_id = re.sub(r"[^a-zA-Z0-9_-]", "", plugin.id) or "plugin"
        target = self.plugins_dir / f"{safe_id}.py"
        header = (
            f'"""Plugin de Vida IA 2D: {plugin.name}\n'
            f"Autor: {plugin.author} | Creado: {plugin.created_at} | Estado: {plugin.status}\n"
            f"Descripción: {plugin.description}\n"
            '"""\n\n'
        )
        target.write_text(header + plugin.code.strip() + "\n", encoding="utf-8")
        return target

    def compile_plugin(self, plugin: WorldPluginInfo) -> Tuple[bool, str]:
        ok, msg = validate_plugin_code(plugin.code)
        if not ok:
            return False, msg
        try:
            restricted_globals: Dict[str, Any] = {"__builtins__": dict(SAFE_BUILTINS)}
            compiled = compile(plugin.code, f"<world_plugin:{plugin.id}>", "exec")
            exec(compiled, restricted_globals, restricted_globals)
            fn = restricted_globals.get("on_tick")
            if not callable(fn):
                return False, "No se encontró la función invocable `on_tick(api, sim_hours)`."
            self._compiled[plugin.id] = fn
            return True, "Compilado correctamente en sandbox."
        except Exception as exc:
            return False, f"Error al compilar el plugin: {exc}"

    def unregister(self, plugin_id: str) -> None:
        self._compiled.pop(plugin_id, None)

    def reload_from_list(self, plugins: List[WorldPluginInfo]) -> None:
        self._compiled.clear()
        for p in plugins:
            if p.status == "active":
                ok, reason = self.compile_plugin(p)
                if not ok:
                    p.status = "rolled_back"
                    p.last_error = reason
                    error_journal.record(
                        source="plugin_engine",
                        message=f"Auto-rollback al cargar plugin '{p.name}': {reason}",
                        level="warning",
                    )

    def run_active_plugins(self, sim: Any, sim_hours: float, now: float) -> None:
        if (now - self._last_run_at) < 3.0:
            return
        self._last_run_at = now

        for p in sim.civilization.plugins:
            if p.status != "active":
                continue
            fn = self._compiled.get(p.id)
            if fn is None:
                ok, reason = self.compile_plugin(p)
                if not ok:
                    self._rollback_plugin(sim, p, reason)
                    continue
                fn = self._compiled[p.id]

            api = WorldPluginAPI(sim, p, self._last_announce_at, now)
            try:
                fn(api, round(sim_hours * 45.0, 4))
                p.runs += 1
            except Exception as exc:
                self._rollback_plugin(sim, p, f"{type(exc).__name__}: {exc}", exc=exc)

    def _rollback_plugin(
        self,
        sim: Any,
        plugin: WorldPluginInfo,
        reason: str,
        exc: Optional[BaseException] = None,
    ) -> None:
        plugin.status = "rolled_back"
        plugin.last_error = str(reason)[:240]
        self._compiled.pop(plugin.id, None)
        error_journal.record(
            source="plugin_engine",
            message=f"Auto-rollback del plugin '{plugin.name}' ({plugin.id}): {reason}",
            exc=exc,
            level="error",
        )
        sim._add_feed(
            f"🛡️↩️ Auto-rollback del plugin «{plugin.name}» por error en ejecución: {plugin.last_error}",
            kind="event",
        )
        try:
            self.save_plugin_file(plugin)
        except Exception:
            pass
