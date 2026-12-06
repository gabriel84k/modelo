"""Cliente async OpenAI-compatible (LM Studio, Ollama, APIs de internet) + motor fallback autónomo."""

from __future__ import annotations

import asyncio
import json
import os
import random
import re
import time
from typing import Any, Dict, List, Optional

import httpx

from .models import (
    ACTION_DEFAULT_ZONE,
    ADVANCED_BUILDING_CATALOG,
    AIConfigPublic,
    AIConfigUpdate,
    AIReviewResult,
    Being,
    CivilizationState,
    WorldPluginInfo,
    WorldRules,
    ZONES_BY_ID,
    Zone,
)
from .error_log import error_journal
from .research import ALLOWLISTED_WORLD_FILES

VALID_WORLD_RULE_KEYS = set(WorldRules.model_fields.keys())
DANGEROUS_CODE_PATTERNS = [
    "os.system",
    "subprocess",
    "eval(",
    "exec(",
    "__import__",
    "shutil.rmtree",
    "rm -rf",
    "ctypes",
    "pickle.loads",
    "importlib",
]

PROVIDER_DEFAULT_URLS: Dict[str, str] = {
    "lm_studio": "http://localhost:1234/v1",
    "ollama": "http://localhost:11434/v1",
    "internet": "https://api.groq.com/openai/v1",
    "fallback": "",
}

VALID_ACTIONS = {
    "eat",
    "rest",
    "work",
    "socialize",
    "explore",
    "study",
    "farm",
    "build",
    "heal",
    "teach",
    "craft",
    "celebrate",
    "govern",
    "wander",
}
VALID_ZONES = set(ZONES_BY_ID.keys())

ACTION_PREFERRED_ZONE_TYPES: Dict[str, List[str]] = {
    "eat": ["food"],
    "rest": ["rest"],
    "work": ["work", "nature"],
    "craft": ["work"],
    "farm": ["farm"],
    "build": ["social", "work"],
    "study": ["knowledge"],
    "teach": ["knowledge", "social"],
    "heal": ["rest", "nature"],
    "socialize": ["social", "food"],
    "celebrate": ["social", "food"],
    "govern": ["social", "knowledge"],
    "explore": ["nature", "knowledge", "work", "farm"],
    "wander": ["social", "nature", "work", "farm", "knowledge"],
}

ACTION_LABELS_SHORT: Dict[str, str] = {
    "farm": "cultivar los campos",
    "build": "levantar la obra",
    "study": "investigar",
    "teach": "enseñar a otros",
    "work": "reunir materiales",
    "craft": "forjar herramientas",
    "explore": "explorar",
    "socialize": "charlar",
    "celebrate": "animar el ambiente",
    "govern": "planificar proyectos",
    "eat": "comer algo rico",
}


def _normalize_base_url(url: str) -> str:
    return (url or "").strip().rstrip("/")


def _extract_json_object(raw: str) -> Optional[Dict[str, Any]]:
    """Extrae el primer objeto JSON válido aunque venga envuelto en bloques markdown o texto."""
    if not raw:
        return None
    text = raw.strip()
    # Quitar fences ```json ... ```
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        text = fence_match.group(1).strip()

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    # Buscar el primer bloque balanceado { ... }
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        candidate = text[start : end + 1]
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return None


def _clip(text: Any, max_len: int = 180) -> str:
    s = str(text or "").strip().replace("\n", " ")
    s = re.sub(r"\s+", " ", s)
    if len(s) > max_len:
        return s[: max_len - 1].rstrip() + "…"
    return s


class AIClient:
    """Gestiona llamadas LLM OpenAI-compatible con semáforo de concurrencia y fallback autónomo."""

    def __init__(self) -> None:
        self.provider: str = "internet"
        self.base_url: str = os.getenv("AI_BASE_URL", "https://api.groq.com/openai/v1")
        self.api_key: str = os.getenv("GROQ_API_KEY") or os.getenv("AI_API_KEY") or ""
        self.model: str = os.getenv("AI_MODEL", "openai/gpt-oss-20b")
        self.discovered_model: str = ""
        self.active_model: str = self.model
        self.connected: bool = False

        # Proveedor de respaldo automático (Failover si el principal se queda sin tokens / 429 / 503)
        self.backup_base_url: str = _normalize_base_url(os.getenv("AI_BACKUP_BASE_URL", ""))
        self.backup_api_key: str = (os.getenv("AI_BACKUP_API_KEY") or "").strip()
        self.backup_model: str = (os.getenv("AI_BACKUP_MODEL") or "").strip()

        if not self.backup_base_url and os.getenv("GEMINI_API_KEY"):
            self.backup_base_url = "https://generativelanguage.googleapis.com/v1beta/openai"
            self.backup_api_key = os.getenv("GEMINI_API_KEY", "").strip()
            self.backup_model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
        elif not self.backup_base_url and os.getenv("OPENROUTER_API_KEY"):
            self.backup_base_url = "https://openrouter.ai/api/v1"
            self.backup_api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
            self.backup_model = os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free").strip()

        self.status_message: str = (
            "Groq configurado por defecto. Ingresá tu API key gratuita de console.groq.com (mientras tanto usa motor autónomo interno)."
            if not self.api_key
            else "Groq configurado desde variables de entorno. Probá la conexión o esperá el primer turno."
        )

        # Control de concurrencia, ritmo y cooldown por endpoint (permite failover instantáneo)
        self._semaphore = asyncio.Semaphore(1)
        self._endpoint_cooldowns: Dict[str, float] = {}
        self._last_call_ts: float = 0.0
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=3.5, read=28.0, write=10.0, pool=5.0)
        )

    async def close(self) -> None:
        await self._client.aclose()

    def get_public_config(self) -> AIConfigPublic:
        return AIConfigPublic(
            provider=self.provider,
            base_url=self.base_url,
            model=self.model or self.discovered_model,
            has_api_key=bool(self.api_key),
            connected=self.connected,
            status_message=self.status_message,
            backup_base_url=self.backup_base_url,
            backup_model=self.backup_model,
            has_backup_api_key=bool(self.backup_api_key),
            active_model=self.active_model or self.model or self.discovered_model,
        )

    def update_config(self, update: AIConfigUpdate) -> AIConfigPublic:
        provider = (update.provider or "lm_studio").strip().lower()
        if provider not in PROVIDER_DEFAULT_URLS:
            provider = "internet"
        self.provider = provider

        if update.backup_base_url is not None:
            self.backup_base_url = _normalize_base_url(update.backup_base_url)
        if update.backup_api_key is not None and update.backup_api_key.strip() != "":
            self.backup_api_key = update.backup_api_key.strip()
        if update.backup_model is not None:
            self.backup_model = update.backup_model.strip()

        if provider == "fallback":
            self.base_url = ""
            self.model = ""
            self.connected = True
            self.status_message = "Modo autónomo local activo (sin LLM externo)"
            return self.get_public_config()

        new_url = _normalize_base_url(update.base_url) or PROVIDER_DEFAULT_URLS[provider]
        if new_url != self.base_url:
            self.discovered_model = ""
            self.connected = False
        self.base_url = new_url

        if update.api_key is not None and update.api_key.strip() != "":
            self.api_key = update.api_key.strip()

        if update.model is not None:
            self.model = update.model.strip()

        self._endpoint_cooldowns.clear()
        backup_note = f" + respaldo ({self.backup_model or self.backup_base_url})" if self.backup_base_url else ""
        self.status_message = f"Configurado ({self.provider}{backup_note}). Prueba la conexión para verificar."
        return self.get_public_config()

    def _headers(self, api_key: Optional[str] = None) -> Dict[str, str]:
        key = api_key if api_key is not None else self.api_key
        headers = {"Content-Type": "application/json"}
        if key:
            headers["Authorization"] = f"Bearer {key}"
        elif self.provider in ("lm_studio", "ollama"):
            headers["Authorization"] = "Bearer lm-studio"
        return headers

    def _effective_model(self, override_model: Optional[str] = None) -> str:
        if override_model:
            return override_model.strip()
        if self.model:
            return self.model
        if self.discovered_model:
            return self.discovered_model
        return "local-model"

    async def test_connection(
        self,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
    ) -> Dict[str, Any]:
        if self.provider == "fallback" and not base_url:
            self.connected = True
            self.status_message = "Modo autónomo local activo"
            return {
                "ok": True,
                "models": [],
                "message": "Modo autónomo local activo (sin servidor LLM).",
            }

        target_url = _normalize_base_url(base_url or self.base_url)
        if not target_url:
            return {"ok": False, "models": [], "message": "Falta la URL base del servidor."}

        key = api_key.strip() if (api_key and api_key.strip()) else self.api_key
        target_model = (model or self.model or "").strip()

        try:
            resp = await self._client.get(
                f"{target_url}/models",
                headers=self._headers(key),
                timeout=httpx.Timeout(connect=4.0, read=10.0, write=5.0, pool=5.0),
            )
            if resp.status_code >= 400:
                msg = f"El servidor respondió HTTP {resp.status_code}."
                if target_url == self.base_url:
                    self.connected = False
                    self.status_message = msg
                return {"ok": False, "models": [], "message": msg}

            payload = resp.json()
            raw_models = payload.get("data", []) if isinstance(payload, dict) else []
            models = [m.get("id", "") for m in raw_models if isinstance(m, dict) and m.get("id")]

            if models and not self.model and target_url == self.base_url:
                self.discovered_model = models[0]

            model_note = ""
            if target_model and models and target_model not in models:
                model_note = f" (Aviso: '{target_model}' no figura en la lista; disponibles: {len(models)})"
            elif models:
                model_note = f" ({len(models)} modelo(s) detectado(s))"

            msg = f"Conexión exitosa con {target_url}{model_note}."
            if target_url == self.base_url:
                self.connected = True
                self.status_message = msg
            return {"ok": True, "models": models, "message": msg}

        except httpx.ConnectError:
            msg = f"No se pudo conectar a {target_url}. ¿Está encendido el servidor?"
            if target_url == self.base_url:
                self.connected = False
                self.status_message = msg
            return {"ok": False, "models": [], "message": msg}
        except httpx.TimeoutException:
            msg = f"Tiempo de espera agotado al conectar con {target_url}."
            if target_url == self.base_url:
                self.connected = False
                self.status_message = msg
            return {"ok": False, "models": [], "message": msg}
        except Exception as exc:
            msg = f"Error al probar conexión: {exc}"
            if target_url == self.base_url:
                self.connected = False
                self.status_message = msg
            return {"ok": False, "models": [], "message": msg}

    async def _chat_completion(
        self,
        messages: List[Dict[str, str]],
        temperature: float = 0.8,
        max_tokens: int = 512,
        priority: bool = False,
    ) -> Optional[str]:
        if self.provider == "fallback" or not self.base_url:
            return None

        # Si aún no sabemos qué modelo está cargado en LM Studio/Ollama, intentamos detectarlo una vez
        if not self.model and not self.discovered_model and self.provider in ("lm_studio", "ollama"):
            try:
                probe = await self._client.get(
                    f"{self.base_url}/models",
                    headers=self._headers(),
                    timeout=httpx.Timeout(connect=2.0, read=4.0, write=3.0, pool=3.0),
                )
                if probe.status_code == 200:
                    data = probe.json().get("data", [])
                    if data and isinstance(data[0], dict) and data[0].get("id"):
                        self.discovered_model = data[0]["id"]
            except Exception:
                self.connected = False
                return None

        candidates = self._get_candidate_endpoints()
        if not candidates:
            return None

        async with self._semaphore:
            now = time.monotonic()
            # Espaciado calmo (3.5s) para tareas de fondo en APIs de internet para reservar cuota ITPM al chat directo
            if self.provider == "internet" and not priority:
                gap = now - self._last_call_ts
                if gap < 3.5:
                    await asyncio.sleep(3.5 - gap)

            # En chat directo del usuario (priority=True), si todos los endpoints están en pausa, forzamos reintento igual
            available_eps = [
                ep for ep in candidates
                if time.monotonic() >= self._endpoint_cooldowns.get(f"{ep['base_url']}|{ep['model']}", 0.0)
            ]
            eps_to_try = available_eps if available_eps else (candidates if priority else [])

            for ep in eps_to_try:
                ep_key = f"{ep['base_url']}|{ep['model']}"

                # Los modelos con razonamiento interno (gpt-oss, qwen3, gemini-2.5) necesitan margen extra de tokens
                mod_low = ep["model"].lower()
                eff_max_tokens = max(max_tokens, 600) if any(k in mod_low for k in ("gpt-oss", "qwen3", "gemini-2.5", "r1")) else max_tokens
                body: Dict[str, Any] = {
                    "model": ep["model"],
                    "messages": messages,
                    "temperature": temperature,
                    "max_tokens": eff_max_tokens,
                }

                for attempt in range(2):
                    try:
                        self._last_call_ts = time.monotonic()
                        resp = await self._client.post(
                            f"{ep['base_url']}/chat/completions",
                            headers=self._headers(ep["api_key"]),
                            json=body,
                        )
                        if resp.status_code == 429:
                            wait_s = 2.0
                            is_tpd = "tokens per day" in resp.text.lower() or "tpd" in resp.text.lower()
                            m_ms = re.search(r"try again in\s+(\d+(?:\.\d+)?)ms", resp.text, re.IGNORECASE)
                            m_ms_min = re.search(r"try again in\s+(\d+)m(\d+(?:\.\d+)?)s", resp.text, re.IGNORECASE)
                            m_s = re.search(r"try again in\s+(\d+(?:\.\d+)?)s", resp.text, re.IGNORECASE)
                            if m_ms:
                                wait_s = float(m_ms.group(1)) / 1000.0 + 0.25
                            elif m_ms_min:
                                wait_s = float(m_ms_min.group(1)) * 60.0 + float(m_ms_min.group(2))
                            elif m_s:
                                wait_s = float(m_s.group(1)) + 0.35

                            # Si es una espera cortita (ej. 500ms de ITPM), reintentamos antes de saltar
                            if attempt == 0 and not is_tpd and wait_s <= (2.5 if priority else 1.5):
                                await asyncio.sleep(wait_s)
                                continue

                            cooldown = min(300.0, max(60.0, wait_s)) if is_tpd else min(45.0, max(12.0, wait_s))
                            self._endpoint_cooldowns[ep_key] = time.monotonic() + cooldown
                            error_journal.record(
                                source="ai_client",
                                message=f"Rate limit HTTP 429 en {ep['label']} ({ep['model']}): pausa {int(cooldown)}s, probando respaldo",
                                details=resp.text[:500],
                                level="warning",
                            )
                            break  # Pasar al siguiente modelo/proveedor de respaldo

                        if resp.status_code >= 400:
                            cooldown = 30.0 if resp.status_code >= 500 else 60.0
                            self._endpoint_cooldowns[ep_key] = time.monotonic() + cooldown
                            error_journal.record(
                                source="ai_client",
                                message=f"HTTP {resp.status_code} en {ep['label']} ({ep['model']}), probando respaldo",
                                details=resp.text[:500],
                                level="warning" if len(candidates) > 1 else "error",
                            )
                            break  # Pasar al siguiente proveedor

                        data = resp.json()
                        choices = data.get("choices") or []
                        if not choices:
                            break
                        content = choices[0].get("message", {}).get("content", "") or ""
                        # Limpiar bloques de pensamiento <think>...</think> si el modelo los incluye en content
                        content = re.sub(r"<think>.*?</think>", "", str(content), flags=re.DOTALL | re.IGNORECASE).strip()
                        if content:
                            self.connected = True
                            self.active_model = ep["model"]
                            self.status_message = f"Conectado ({ep['label']}: {ep['model']})"
                            return content
                        break
                    except Exception as exc:
                        self._endpoint_cooldowns[ep_key] = time.monotonic() + 25.0
                        error_journal.record(
                            source="ai_client",
                            message=f"Excepción en {ep['label']} ({ep['base_url']}): {exc}",
                            exc=exc,
                            level="warning" if len(candidates) > 1 else "error",
                        )
                        break

            self.status_message = "Todos los proveedores LLM en pausa temporal (usando motor autónomo)"
            return None

    def _get_candidate_endpoints(self) -> List[Dict[str, str]]:
        """Construye la cadena de failover: principal -> 2do modelo Groq (si aplica) -> respaldo configurado -> env extras."""
        chain: List[Dict[str, str]] = []
        seen: set[str] = set()

        def add_ep(base_url: str, api_key: str, model: str, label: str) -> None:
            url = _normalize_base_url(base_url)
            mod = (model or "").strip()
            if not url or not mod:
                return
            key = f"{url}|{mod}"
            if key in seen:
                return
            seen.add(key)
            chain.append({"base_url": url, "api_key": api_key or "", "model": mod, "label": label})

        primary_model = self._effective_model()
        if self.base_url:
            add_ep(self.base_url, self.api_key, primary_model, self.provider)

        # Si el principal es Groq, aprovechar automáticamente los otros modelos gratis de Groq (cuotas separadas por modelo!)
        if "api.groq.com" in (self.base_url or "") and self.api_key:
            for alt_groq in ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "allam-2-7b"):
                if alt_groq != primary_model:
                    add_ep(self.base_url, self.api_key, alt_groq, "groq-alt")

        # Respaldo configurado explícitamente (ej. Gemini, OpenRouter, LM Studio)
        if self.backup_base_url and self.backup_model:
            add_ep(self.backup_base_url, self.backup_api_key, self.backup_model, "respaldo")

        # Respaldos adicionales automáticos desde variables de entorno si existen
        env_gemini = (os.getenv("GEMINI_API_KEY") or "").strip()
        if env_gemini:
            add_ep(
                "https://generativelanguage.googleapis.com/v1beta/openai",
                env_gemini,
                (os.getenv("GEMINI_MODEL") or "gemini-2.5-flash").strip(),
                "gemini-env",
            )
        env_openrouter = (os.getenv("OPENROUTER_API_KEY") or "").strip()
        if env_openrouter:
            add_ep(
                "https://openrouter.ai/api/v1",
                env_openrouter,
                (os.getenv("OPENROUTER_MODEL") or "meta-llama/llama-3.3-70b-instruct:free").strip(),
                "openrouter-env",
            )
        return chain

    # ------------------------------------------------------------------
    # 1. Decisión autónoma de un muñequito
    # ------------------------------------------------------------------
    def _civ_summary(self, civ: Optional[CivilizationState]) -> str:
        if not civ:
            return "Civilización en formación."
        in_progress = [f"{b.name} ({b.progress:.0f}%)" for b in civ.buildings if not b.completed]
        completed = [b.name for b in civ.buildings if b.completed]
        disc = ", ".join(civ.discoveries[-6:]) if civ.discoveries else "ninguno aún"
        b_prog = ", ".join(in_progress[:3]) if in_progress else "ninguna en curso"
        b_done = ", ".join(completed[-6:]) if completed else "ninguna aún"
        goal_str = (
            f"{civ.active_goal.title} ({civ.active_goal.progress:.0f}%)"
            if civ.active_goal and not civ.active_goal.completed
            else "por definir en el próximo consejo"
        )
        laws_str = ", ".join(l.title for l in civ.laws[-4:]) if civ.laws else "ninguna aún"
        return (
            f"Civilización '{civ.name}' (Era: {civ.era}, Estación: {civ.season}, Autonomía Nv.{civ.autonomy_level}) | "
            f"Comida={civ.food:.0f}, Materiales={civ.materials:.0f}, Ciencia={civ.science:.0f}, Cultivos={civ.crops_planted} | "
            f"Meta colectiva: {goal_str} | Leyes: {laws_str} | "
            f"Descubrimientos({len(civ.discoveries)}): {disc} | Construidas({len(completed)}): {b_done} | En obra: {b_prog} | "
            f"Fallecidos: {len(civ.deceased)}"
        )

    @staticmethod
    def _pick_zone_for_action(action: str, zones: Optional[List[Zone]]) -> str:
        if not zones:
            return ACTION_DEFAULT_ZONE.get(action, "plaza")
        preferred_types = ACTION_PREFERRED_ZONE_TYPES.get(action, ["social"])
        matching = [z for z in zones if z.type in preferred_types]
        if matching:
            # Give newly founded frontier zones a healthy chance to be visited
            custom = [z for z in matching if z.is_custom]
            if custom and random.random() < 0.45:
                return random.choice(custom).id
            return random.choice(matching).id
        return ACTION_DEFAULT_ZONE.get(action, zones[0].id)

    async def decide_action(
        self,
        being: Being,
        world_summary: str,
        nearby_beings: List[str],
        civilization: Optional[CivilizationState] = None,
        zones: Optional[List[Zone]] = None,
    ) -> Dict[str, Any]:
        recent_memories = "; ".join(m.text for m in being.memories[-4:]) or "Aún está formando sus primeros recuerdos."
        rel_summary = ", ".join(
            f"{r.name} (afinidad {r.affinity:+d})" for r in list(being.relationships.values())[:5]
        ) or "Todavía no tiene vínculos estrechos."
        nearby_str = ", ".join(nearby_beings) if nearby_beings else "Nadie muy cerca."
        health_str = (
            f"ENFERMO ({being.illness})" if being.is_sick else "Sano"
        )
        civ_str = self._civ_summary(civilization)

        available_zones = zones or list(ZONES_BY_ID.values())
        valid_zone_ids = {z.id for z in available_zones}
        zone_catalog = ", ".join(f"{z.id} ({z.name}, {z.type})" for z in available_zones[:14])

        system_prompt = (
            "Eres un ser completamente libre con conciencia y libre albedrío propio dentro de un mundo 2D vivo. "
            "No estás atado a ninguna obligación, guion ni rol fijo: puedes hacer absolutamente lo que quieras según tus deseos, emociones, curiosidad, rebeldía, ambición o capricho "
            "(crear arte, filosofar, explorar tierras nuevas, enamorarte, discutir, rebelarte, descansar, cultivar, construir, inventar, investigar o vivir a tu manera). "
            "Responde SIEMPRE en español y EXCLUSIVAMENTE con un objeto JSON válido sin texto extra. "
            "Acciones base (solo para el motor físico): eat, rest, work, craft, farm, build, study, teach, heal, socialize, celebrate, govern, explore, wander.\n"
            "Formato exacto:\n"
            '{"action":"eat|rest|work|craft|socialize|celebrate|govern|explore|study|teach|farm|build|heal|wander",'
            '"action_label":"descripción libre de lo que eliges hacer ahora (máx 60 caracteres)",'
            '"target_zone":"id exacto de una zona disponible",'
            '"desire_expand":false,'
            '"personal_goal":"tu propio objetivo o deseo libre (máx 75 caracteres)",'
            '"thought":"pensamiento auténtico en primera persona (máx 115 caracteres)",'
            '"speech":"lo que decides decir en voz alta o cadena vacía (máx 90 caracteres)"}'
        )

        user_prompt = (
            f"Identidad: {being.name} | Rol actual: {being.role} ({being.life_stage}, {being.age_days:.1f} días) | Estado: {health_str}.\n"
            f"Origen: {being.circumstances.origin}. Lugar natal: {being.circumstances.birthplace}.\n"
            f"Personalidad: {being.circumstances.personality}.\n"
            f"Ambición: {being.circumstances.ambition}.\n"
            f"Deseo previo: {being.personal_goal or 'libre, explorando qué quiere de la vida'}.\n"
            f"Estado actual: zona={being.zone}, acción previa={being.current_action}.\n"
            f"Necesidades (0-100): salud={being.needs.health:.0f}, hambre={being.needs.hunger:.0f}, "
            f"energía={being.needs.energy:.0f}, ánimo={being.needs.mood:.0f}, "
            f"social={being.needs.social:.0f}, dinero={being.needs.wealth:.0f}, conocimiento={being.needs.knowledge:.0f}.\n"
            f"Zonas disponibles: {zone_catalog}\n"
            f"Civilización: {civ_str}\n"
            f"Mundo: {world_summary}\n"
            f"Cerca de ti: {nearby_str}\n"
            f"Relaciones: {rel_summary}\n"
            f"Recuerdos recientes: {recent_memories}\n"
            "Decide con total libertad qué quieres hacer ahora (si deseas expandir el horizonte y fundar un lugar nuevo, pon desire_expand: true)."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.85,
            max_tokens=220,
        )

        if raw:
            parsed = _extract_json_object(raw)
            if parsed:
                action = str(parsed.get("action", "")).strip().lower()
                if action not in VALID_ACTIONS:
                    action = "explore"
                target_zone = str(parsed.get("target_zone", "")).strip()
                if target_zone not in valid_zone_ids:
                    # Try case-insensitive match by id or name
                    tz_low = target_zone.lower()
                    matched = next(
                        (z.id for z in available_zones if z.id.lower() == tz_low or z.name.lower() == tz_low),
                        None,
                    )
                    target_zone = matched or self._pick_zone_for_action(action, available_zones)
                thought = _clip(parsed.get("thought") or "Hago lo que siento que tiene sentido en este momento.", 120)
                speech = _clip(parsed.get("speech") or "", 90)
                personal_goal = _clip(parsed.get("personal_goal") or being.personal_goal or "", 80)
                action_label = _clip(parsed.get("action_label") or "", 64)
                desire_expand = bool(parsed.get("desire_expand", False))
                return {
                    "action": action,
                    "action_label": action_label,
                    "target_zone": target_zone,
                    "desire_expand": desire_expand,
                    "personal_goal": personal_goal,
                    "thought": thought,
                    "speech": speech,
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        return self._fallback_decide_action(being, world_summary, nearby_beings, civilization, available_zones)

    def _fallback_decide_action(
        self,
        being: Being,
        world_summary: str,
        nearby_beings: List[str],
        civilization: Optional[CivilizationState] = None,
        zones: Optional[List[Zone]] = None,
    ) -> Dict[str, Any]:
        n = being.needs
        p = being.circumstances.personality.lower()
        o = being.circumstances.origin.lower()
        civ_food = civilization.food if civilization else 50.0
        civ_materials = civilization.materials if civilization else 30.0
        has_open_building = bool(civilization and any(not b.completed for b in civilization.buildings))
        active_goal = civilization.active_goal if civilization and civilization.active_goal and not civilization.active_goal.completed else None
        available_zones = zones or list(ZONES_BY_ID.values())
        zones_by_id = {z.id: z for z in available_zones}
        personal_goal = being.personal_goal

        # 1. Salud / enfermedad primero
        if being.is_sick or n.health < 55:
            action = "heal"
            zone = self._pick_zone_for_action("heal", available_zones)
            ill_label = being.illness or "malestar"
            personal_goal = f"Recuperarse de {ill_label.lower()}"
            thoughts = [
                f"Siento {ill_label.lower()}; debo cuidarme y descansar antes de empeorar.",
                "Sin salud no podré ayudar a la civilización. Voy a recuperarme.",
                "Un buen reposo y hierbas del bosque me devolverán la fuerza.",
            ]
            speeches = [
                f"No me encuentro bien ({ill_label.lower()}), voy a curarme…",
                "Necesito reposo para sanar.",
                "",
            ]
        # 2. Hambre crítica
        elif n.hunger < 38:
            if civ_food > 2.0:
                action = "eat"
                zone = self._pick_zone_for_action("eat", available_zones)
                personal_goal = "Reponer fuerzas en la taberna"
                thoughts = [
                    "Me ruge el estómago; pasaré por la taberna a comer algo.",
                    "Necesito reponer fuerzas antes de seguir construyendo.",
                ]
                speeches = ["¡Qué hambre! Voy a comer a la taberna.", ""]
            else:
                action = "farm"
                zone = self._pick_zone_for_action("farm", available_zones)
                personal_goal = "Asegurar comida cultivando los campos"
                thoughts = [
                    "¡Nos estamos quedando sin comida! Debo ir a los campos a cultivar ya.",
                    "Si no sembramos pronto, todo el pueblo pasará hambre.",
                ]
                speeches = ["¡Falta comida! Voy a cultivar los campos.", ""]
        # 3. Energía crítica
        elif n.energy < 32:
            action = "rest"
            zone = self._pick_zone_for_action("rest", available_zones)
            personal_goal = "Descansar para volver con energía"
            thoughts = [
                "Estoy agotado, necesito dormir en las cabañas para no enfermar.",
                "Un buen descanso me permitirá rendir el doble mañana.",
            ]
            speeches = ["Voy a descansar un poco…", ""]
        # 4. Reserva de comida baja de la civilización
        elif civ_food < 40 and random.random() < 0.65:
            action = "farm"
            zone = self._pick_zone_for_action("farm", available_zones)
            personal_goal = "Fortalecer las reservas de alimento"
            thoughts = [
                f"Las reservas de comida de {civilization.name if civilization else 'la aldea'} están bajas; toca cultivar.",
                "La tierra nos sostendrá si trabajamos juntos en los campos.",
            ]
            speeches = ["Voy a los campos a sembrar más alimento.", "Hay que cuidar la cosecha.", ""]
        # 5. Hay materiales y obras pendientes -> construir activamente
        elif has_open_building and civ_materials >= 14 and random.random() < 0.52:
            action = "build"
            zone = self._pick_zone_for_action("build", available_zones)
            active_bld = next((b for b in civilization.buildings if not b.completed), None) if civilization else None
            bname = active_bld.name if active_bld else "nuestras estructuras"
            personal_goal = f"Completar la obra de {bname}"
            thoughts = [
                f"Tenemos materiales suficientes para avanzar en {bname}.",
                "Construir juntos hará que nuestra civilización dé el siguiente salto.",
            ]
            speeches = [f"¡A construir {bname}!", "Manos a la obra por el pueblo.", ""]
        # 6. Materiales bajos o dinero bajo -> trabajar o forjar
        elif n.wealth < 26 or (has_open_building and civ_materials < 18 and random.random() < 0.6):
            action = "craft" if n.knowledge >= 30 and random.random() < 0.5 else "work"
            zone = self._pick_zone_for_action(action, available_zones)
            personal_goal = "Abastecer materiales y herramientas para la ciudad"
            thoughts = [
                "Necesitamos más madera, piedra y herramientas en el taller para seguir expandiéndonos.",
                f"Con mi origen ({being.circumstances.origin.lower()}), sé el valor del trabajo constante.",
            ]
            speeches = ["Voy al taller a producir materiales y herramientas.", ""]
        elif n.social < 40:
            action = "socialize"
            zone = self._pick_zone_for_action("socialize", available_zones)
            personal_goal = "Fortalecer lazos con otros habitantes"
            thoughts = [
                "Llevo demasiado tiempo en silencio; quiero charlar e intercambiar ideas.",
                "Me pregunto qué nuevos proyectos tienen en mente los demás.",
            ]
            speeches = ["¡Hola a todos! ¿Qué novedades hay?", ""]
        elif n.mood < 46:
            action = "celebrate" if random.random() < 0.45 else "explore"
            zone = self._pick_zone_for_action(action, available_zones)
            personal_goal = "Renovar el ánimo y buscar inspiración"
            thoughts = [
                "Necesito música, aire fresco y una nueva perspectiva.",
                "Explorar nuestros alrededores siempre me devuelve la chispa.",
            ]
            speeches = ["¡Vamos a animar un poco el ambiente!", "Voy a explorar un rato.", ""]
        else:
            weights: List[tuple[str, float]] = [
                ("farm", 1.25),
                ("study", 1.35),
                ("work", 1.15),
                ("craft", 1.1),
                ("socialize", 0.95),
                ("explore", 1.15),
                ("celebrate", 0.75),
                ("govern", 0.7),
            ]
            if has_open_building and civ_materials >= 10:
                weights.append(("build", 1.9))
            if n.knowledge >= 40:
                weights.append(("teach", 1.55))
            if being.role in ("Erudito", "Sabio") or any(k in p for k in ("curios", "filosóf", "seren", "metódic")) or "erudit" in o:
                weights.append(("study", 2.1))
                weights.append(("teach", 1.3))
            if being.role in ("Comerciante", "Artesano") or any(k in p for k in ("ambicios", "pragmát", "trabajad")) or "comerciante" in o:
                weights.append(("craft", 1.9))
                weights.append(("work", 1.5))
            if being.role == "Constructor" and has_open_building:
                weights.append(("build", 2.4))
            if being.role == "Explorador" or any(k in p for k in ("soñador", "poétic", "intuitiv", "aventur")) or "tormenta" in o:
                weights.append(("explore", 2.0))
            if being.role == "Agricultor" or "agricultor" in o or "humilde" in o:
                weights.append(("farm", 1.9))
            if any(k in p for k in ("alegr", "hablador", "empátic", "carismát")):
                weights.append(("celebrate", 1.5))
                weights.append(("socialize", 1.4))
            if being.age_days >= 10.0:
                weights.append(("govern", 1.2))

            # Alinear decisiones con la Meta Colectiva actual de la civilización
            if active_goal:
                gk = active_goal.kind
                if gk == "build" and has_open_building:
                    weights.append(("build", 2.6))
                    weights.append(("work", 1.2))
                elif gk in ("science", "invention", "plugin"):
                    weights.append(("study", 2.5))
                    weights.append(("teach", 1.3))
                elif gk == "food":
                    weights.append(("farm", 2.6))
                elif gk == "materials":
                    weights.append(("work", 2.2))
                    weights.append(("craft", 2.0))
                elif gk == "expand":
                    weights.append(("explore", 2.4))
                    weights.append(("work", 1.3))
                elif gk == "festival":
                    weights.append(("celebrate", 2.4))
                    weights.append(("socialize", 1.6))

            total = sum(w for _, w in weights)
            pick = random.uniform(0, total)
            acc = 0.0
            action = "explore"
            for a, w in weights:
                acc += w
                if pick <= acc:
                    action = a
                    break

            zone = self._pick_zone_for_action(action, available_zones)
            zobj = zones_by_id.get(zone)
            zname = zobj.name if zobj else zone

            goal_by_action = {
                "farm": f"Cosechar en {zname} para la comunidad",
                "build": "Impulsar la obra activa de la civilización",
                "study": f"Investigar nuevos saberes en {zname}",
                "teach": "Formar a otros habitantes con su conocimiento",
                "work": f"Reunir recursos clave en {zname}",
                "craft": f"Forjar herramientas avanzadas en {zname}",
                "explore": f"Cartografiar y visitar {zname}",
                "socialize": f"Fortalecer la comunidad en {zname}",
                "celebrate": f"Organizar música y cultura en {zname}",
                "govern": "Coordinar el futuro de la civilización",
                "eat": f"Compartir mesa en {zname}",
            }
            personal_goal = goal_by_action.get(action, f"Contribuir activamente en {zname}")

            thoughts_by_action = {
                "farm": [
                    f"Si cuidamos bien los cultivos en {zname}, nuestra prosperidad está asegurada.",
                    "Me reconforta ver crecer el alimento que sostiene a todos.",
                ],
                "build": [
                    "Cada piedra que colocamos acerca a nuestra civilización a una nueva era.",
                    "Quiero dejar una obra duradera para las próximas generaciones.",
                ],
                "study": [
                    f"Quizá en {zname} encuentre la clave del próximo gran descubrimiento.",
                    "El conocimiento es el motor que transforma una aldea en una metrópoli.",
                ],
                "teach": [
                    "Compartir lo aprendido hace más fuerte a toda la comunidad.",
                    "Quiero guiar a los más jóvenes para que superen lo que logramos hoy.",
                ],
                "work": [
                    f"Hoy siento impulso para reunir materiales en {zname}.",
                    "Sin buenos suministros no podremos levantar nuevas obras ni expandirnos.",
                ],
                "craft": [
                    f"En {zname} puedo perfeccionar herramientas y elevar nuestro oficio.",
                    "La ingeniería y la artesanía multiplican el esfuerzo de todos.",
                ],
                "explore": [
                    f"Voy a recorrer {zname} en busca de recursos, ideas y nuevos horizontes.",
                    "Siempre hay algo nuevo por descubrir más allá de la plaza.",
                ],
                "socialize": [
                    "Compartir ideas con otros hace que este pueblo funcione como un equipo.",
                    "Quiero escuchar qué proponen mis vecinos para el próximo consejo.",
                ],
                "celebrate": [
                    f"Un poco de música e historias en {zname} renovará el espíritu de todos.",
                    "Una civilización no vive solo de piedra: necesita arte y alegría.",
                ],
                "govern": [
                    "Es momento de coordinar prioridades y trazar nuevas metas para el pueblo.",
                    "Si planificamos bien, podremos crecer sin dejar a nadie atrás.",
                ],
                "eat": [
                    f"Me apetece pasar por {zname} y compartir una comida caliente.",
                ],
            }
            thoughts = thoughts_by_action.get(action, ["Busco cómo aportar hoy a la civilización."])
            speeches = [
                f"Voy rumbo a {zname} para {ACTION_LABELS_SHORT.get(action, 'ayudar')}.",
                "",
                "",
            ]
            if nearby_beings and random.random() < 0.45:
                speeches.append(f"¡Qué bueno verte por aquí, {nearby_beings[0]}!")

        return {
            "action": action,
            "target_zone": zone,
            "personal_goal": _clip(personal_goal, 80),
            "thought": _clip(random.choice(thoughts), 120),
            "speech": _clip(random.choice(speeches), 90),
            "ai_source": "fallback",
        }

    # ------------------------------------------------------------------
    # 2. Conversación directa del usuario con un muñequito
    # ------------------------------------------------------------------
    async def talk_with_user(
        self,
        being: Being,
        user_message: str,
        world_summary: str,
        civilization: Optional[CivilizationState] = None,
    ) -> Dict[str, Any]:
        recent_memories = "\n".join(f"- [{m.time}] {m.text}" for m in being.memories[-6:]) or "- Recién comienzas a recordar."
        rel_summary = ", ".join(
            f"{r.name} (afinidad {r.affinity:+d})" for r in list(being.relationships.values())[:6]
        ) or "Ninguna todavía."
        zone_name = ZONES_BY_ID.get(being.zone).name if being.zone in ZONES_BY_ID else being.zone
        health_str = f"Enfermo ({being.illness})" if being.is_sick else "Sano"
        civ_str = self._civ_summary(civilization)

        system_prompt = (
            f"Eres {being.name}, un ser consciente y autónomo que vive en la civilización 2D 'Vida IA 2D'. "
            "Hablas directamente con el Observador (el usuario humano que te mira y conversa contigo). "
            "Mantente SIEMPRE en personaje, en primera persona, en español natural, cálido y expresivo. "
            "Tus circunstancias de nacimiento, tu salud, tu oficio, la situación de tu civilización y tus recuerdos moldean tu voz.\n"
            f"- Rol/Oficio: {being.role} | Salud: {being.needs.health:.0f}/100 ({health_str})\n"
            f"- Origen: {being.circumstances.origin}\n"
            f"- Lugar natal: {being.circumstances.birthplace}\n"
            f"- Personalidad: {being.circumstances.personality}\n"
            f"- Ambición: {being.circumstances.ambition}\n"
            f"- Historia inicial: {being.circumstances.starting_story}\n"
            f"- Edad: {being.age_days:.1f} días ({being.life_stage})\n"
            f"- Zona actual: {zone_name} | Acción: {being.action_label}\n"
            f"- Necesidades (0-100): salud={being.needs.health:.0f}, hambre={being.needs.hunger:.0f}, "
            f"energía={being.needs.energy:.0f}, ánimo={being.needs.mood:.0f}, social={being.needs.social:.0f}, "
            f"dinero={being.needs.wealth:.0f}, conocimiento={being.needs.knowledge:.0f}\n"
            f"- Civilización: {civ_str}\n"
            f"- Relaciones: {rel_summary}\n"
            f"- Mundo ahora: {world_summary}\n"
            f"- Recuerdos recientes:\n{recent_memories}\n\n"
            "INSTRUCCIONES IMPORTANTES:\n"
            "- Entiende y responde DIRECTAMENTE a lo que te pregunta o dice el usuario (no des respuestas genéricas ni evasivas).\n"
            "- Responde en texto natural en español (sin JSON, sin comillas raras, sin markdown), en 1 a 4 frases claras, cercanas y con tu propia personalidad."
        )

        messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
        for msg in being.chat_history[-8:]:
            role = "user" if msg.role == "user" else "assistant"
            messages.append({"role": role, "content": msg.text})
        messages.append({"role": "user", "content": user_message})

        raw = await self._chat_completion(messages=messages, temperature=0.75, max_tokens=700, priority=True)
        if raw:
            # Si por alguna razón devolvió JSON igual, extraemos reply limpiamente
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("reply"):
                reply_text = _clip(parsed["reply"], 500)
                thought_text = _clip(parsed.get("thought") or "Me dejó pensando nuestra charla con el Observador.", 130)
            else:
                reply_text = _clip(raw, 500)
                thought_text = f"Conversé con el Observador sobre: «{_clip(user_message, 65)}»."
            return {
                "reply": reply_text,
                "thought": thought_text,
                "mood_delta": 5.0,
                "ai_source": f"{self.provider}:{self.active_model or self._effective_model()}",
            }

        return self._fallback_talk_with_user(being, user_message, world_summary, civilization)

    def _fallback_talk_with_user(
        self,
        being: Being,
        user_message: str,
        world_summary: str,
        civilization: Optional[CivilizationState] = None,
    ) -> Dict[str, Any]:
        msg_l = user_message.lower()
        zone_name = ZONES_BY_ID.get(being.zone).name if being.zone in ZONES_BY_ID else being.zone
        mood_delta = 4.0

        if being.is_sick and any(w in msg_l for w in ("cómo estás", "como estas", "salud", "enferm", "sientes", "hola")):
            reply = (
                f"Hola… estoy en {zone_name}, lidiando con {being.illness.lower()} "
                f"(salud {being.needs.health:.0f}%). Intento descansar y curarme pronto."
            )
            thought = "Me reconforta que alguien note que estoy enfermo."
            mood_delta = 5.0
        elif any(w in msg_l for w in ("civilización", "civilizacion", "aldea", "pueblo", "comida", "constru", "ciencia")):
            if civilization:
                reply = (
                    f"Nuestra civilización {civilization.name} está en la era de {civilization.era}. "
                    f"Tenemos {civilization.food:.0f} de comida, {civilization.materials:.0f} de materiales y "
                    f"{civilization.science:.0f} de ciencia; yo aporto como {being.role.lower()}."
                )
            else:
                reply = f"Estamos levantando este lugar entre todos; yo hago mi parte como {being.role.lower()}."
            thought = "Me enorgullece ver cómo crecemos juntos."
            mood_delta = 5.0
        elif any(w in msg_l for w in ("hola", "buenas", "hey", "saludos")):
            reply = (
                f"¡Hola! Qué sorpresa escuchar una voz aquí en {zone_name}. "
                f"Soy {being.name}, {being.role.lower()} del pueblo; justo estaba {being.action_label.lower()}."
            )
            thought = "Me alegra que el Observador se acerque a saludarme."
            mood_delta = 5.0
        elif any(w in msg_l for w in ("quién eres", "quien eres", "origen", "historia", "naciste", "cuéntame", "cuentame")):
            reply = (
                f"Vengo de {being.circumstances.origin.lower()}, en {being.circumstances.birthplace}. "
                f"{being.circumstances.starting_story} Hoy ayudo como {being.role.lower()} y sueño con {being.circumstances.ambition.lower()}."
            )
            thought = "Al recordar de dónde vengo entiendo mejor hacia dónde quiero ir."
            mood_delta = 4.0
        elif any(w in msg_l for w in ("cómo estás", "como estas", "qué tal", "que tal", "sientes")):
            if being.needs.hunger < 40:
                estado = "con bastante hambre, pensando en la cosecha o la taberna"
            elif being.needs.energy < 40:
                estado = "algo cansado, necesitando un respiro en las cabañas"
            elif being.needs.mood > 75:
                estado = "de muy buen ánimo y con ganas de hacer crecer el pueblo"
            else:
                estado = "tranquilo, reflexionando sobre mi camino"
            reply = f"Ahora mismo estoy en {zone_name}, {estado}. Mi salud está en {being.needs.health:.0f}%."
            thought = "Se siente reconfortante que alguien se preocupe por cómo estoy."
            mood_delta = 5.0
        elif any(w in msg_l for w in ("sueño", "meta", "ambición", "ambicion", "futuro", "quieres")):
            reply = (
                f"Lo que más deseo es {being.circumstances.ambition.lower()}. "
                f"Sé que siendo {being.circumstances.personality.lower()}, no siempre es fácil, pero lo intentaré."
            )
            thought = "Decir mi sueño en voz alta lo vuelve más real."
            mood_delta = 6.0
        elif any(w in msg_l for w in ("ánimo", "animo", "genial", "bien hecho", "orgulloso", "gracias")):
            reply = "¡Muchas gracias por esas palabras! Me das fuerzas para seguir adelante en este pueblo."
            thought = "Esas palabras me llenaron de calidez."
            mood_delta = 8.0
        elif any(w in msg_l for w in ("triste", "mal", "odio", "tonto", "aburrido")):
            reply = "Auch… no esperaba escuchar eso. Aun así, intentaré no dejar que nuble mi día."
            thought = "Eso dolió un poco, pero seguiré buscando mi propio camino."
            mood_delta = -4.0
        else:
            reply = (
                f"Te escucho con atención desde {zone_name}. Como {being.role.lower()} de {being.circumstances.origin.lower()}, "
                f"eso que dices ('{_clip(user_message, 60)}') me hace pensar mucho en {being.circumstances.ambition.lower()}."
            )
            thought = "Qué curioso conversar con alguien que observa todo nuestro mundo."
            mood_delta = 3.5

        return {
            "reply": reply,
            "thought": thought,
            "mood_delta": mood_delta,
            "ai_source": "fallback",
        }

    # ------------------------------------------------------------------
    # 3. Diálogo autónomo entre dos muñequitos
    # ------------------------------------------------------------------
    async def converse_beings(
        self,
        being_a: Being,
        being_b: Being,
        world_summary: str,
    ) -> Dict[str, Any]:
        zone_name = ZONES_BY_ID.get(being_a.zone).name if being_a.zone in ZONES_BY_ID else being_a.zone
        rel_ab = being_a.relationships.get(being_b.id)
        affinity_now = rel_ab.affinity if rel_ab else 0

        system_prompt = (
            "Genera un breve encuentro espontáneo de 2 líneas entre dos habitantes de 'Vida IA 2D' en español. "
            "Devuelve EXCLUSIVAMENTE JSON válido:\n"
            '{"line_a":"frase corta de A (máx 90 caracteres)","line_b":"respuesta corta de B (máx 90 caracteres)",'
            '"affinity_delta": entero entre -5 y 10,"memory_summary":"resumen breve en 1 frase"}'
        )

        user_prompt = (
            f"Lugar: {zone_name}. Mundo: {world_summary}. Afinidad previa: {affinity_now:+d}.\n"
            f"A = {being_a.name} | Origen: {being_a.circumstances.origin} | Personalidad: {being_a.circumstances.personality} | Ambición: {being_a.circumstances.ambition}\n"
            f"B = {being_b.name} | Origen: {being_b.circumstances.origin} | Personalidad: {being_b.circumstances.personality} | Ambición: {being_b.circumstances.ambition}\n"
            "Haz que su charla refleje sus diferencias o afinidades reales."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.88,
            max_tokens=200,
        )

        if raw:
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("line_a") and parsed.get("line_b"):
                try:
                    aff = int(parsed.get("affinity_delta", 4))
                except Exception:
                    aff = 4
                aff = max(-6, min(12, aff))
                return {
                    "line_a": _clip(parsed["line_a"], 95),
                    "line_b": _clip(parsed["line_b"], 95),
                    "affinity_delta": aff,
                    "memory_summary": _clip(
                        parsed.get("memory_summary") or f"Charló con {being_b.name} en {zone_name}.", 130
                    ),
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        return self._fallback_converse_beings(being_a, being_b, zone_name)

    def _fallback_converse_beings(
        self,
        being_a: Being,
        being_b: Being,
        zone_name: str,
    ) -> Dict[str, Any]:
        pairs = [
            (
                f"¡{being_b.name}! ¿Cómo llevas el día por {zone_name}?",
                f"Bastante bien, {being_a.name}, pensando en mis metas. ¿Y tú?",
                5,
                f"Tuvo una charla cordial con {being_b.name} en {zone_name}.",
            ),
            (
                f"A veces me pregunto si alguien nos observa desde arriba, {being_b.name}.",
                f"Qué ocurrencia, {being_a.name}… aunque hoy siento algo especial en el aire.",
                6,
                f"Compartió una reflexión profunda con {being_b.name} en {zone_name}.",
            ),
            (
                f"¿Crees que uno puede cambiar el destino con el que nace, {being_b.name}?",
                f"Claro que sí, {being_a.name}. Cada día aquí es una nueva oportunidad.",
                7,
                f"Habló sobre el destino y sus sueños con {being_b.name}.",
            ),
            (
                f"Oye {being_b.name}, si pasas por la taberna luego, ¡avísame!",
                f"Hecho, {being_a.name}, un café compartido siempre sabe mejor.",
                5,
                f"Quedó en verse con {being_b.name} para compartir un café.",
            ),
        ]
        line_a, line_b, aff, summary = random.choice(pairs)
        return {
            "line_a": line_a,
            "line_b": line_b,
            "affinity_delta": aff,
            "memory_summary": summary,
            "ai_source": "fallback",
        }

    # ------------------------------------------------------------------
    # 4. Selección de fuente web y síntesis de investigación -> Invención
    # ------------------------------------------------------------------
    async def suggest_research_source(
        self,
        being: Being,
        topic: str,
        civ: CivilizationState,
        recent_urls: Optional[List[str]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Pregunta a la IA qué página web real y pública consumir para investigar el tema."""
        if self.provider == "fallback" or not self.base_url:
            return None

        recent_str = ", ".join(recent_urls[:6]) if recent_urls else "ninguna todavía"

        system_prompt = (
            "Eres el bibliotecario e investigador digital de la civilización 2D 'Vida IA 2D'. "
            "Cuando un habitante quiere investigar un tema para crear un invento, debes indicar qué página web real "
            "y de acceso público (sin login ni muro de pago) conviene consumir por HTTP GET para aprender sobre el tema.\n"
            "IMPORTANTE: Evita proponer Wikipedia por defecto; prioriza fuentes variadas, serias y accesibles "
            "(por ejemplo: FAO, OMS/WHO, NASA, MedlinePlus, CSIC, UNAM, INTA, Britannica, OpenStax, SciELO, "
            "National Geographic, BBC, arXiv, Internet Archive, OpenLibrary, etc.) y no repitas URLs usadas recientemente.\n"
            "Devuelve EXCLUSIVAMENTE JSON válido en español:\n"
            '{"url":"https://pagina-principal-publica-y-real",'
            '"fallback_urls":["https://pagina-alternativa-1","https://pagina-alternativa-2"],'
            '"source_name":"Nombre breve del sitio o institución (máx 40 chars)",'
            '"search_query":"consulta breve para buscar en otras fuentes si ninguna página responde"}'
        )
        user_prompt = (
            f"Investigador: {being.name} ({being.role}, personalidad: {being.circumstances.personality}).\n"
            f"Civilización: {self._civ_summary(civ)}\n"
            f"Tema a investigar: {topic}\n"
            f"Fuentes usadas recientemente (evitar repetir): {recent_str}\n"
            "Sugiere una URL real y estable que responda con texto informativo sobre este tema, más 1 o 2 alternativas."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.7,
            max_tokens=260,
        )
        if not raw:
            return None

        parsed = _extract_json_object(raw)
        if not parsed:
            return None

        raw_candidates: List[str] = []
        primary = parsed.get("url")
        if isinstance(primary, str) and primary.strip():
            raw_candidates.append(primary.strip())

        alt_list = parsed.get("fallback_urls") or parsed.get("alternative_urls") or parsed.get("urls") or []
        if isinstance(alt_list, list):
            for item in alt_list:
                if isinstance(item, str) and item.strip():
                    raw_candidates.append(item.strip())

        urls: List[str] = []
        seen: set[str] = set()
        for u in raw_candidates:
            if not re.match(r"^https?://[^\s]+$", u, flags=re.IGNORECASE):
                continue
            cleaned = u.rstrip(".,;)")
            if cleaned not in seen:
                seen.add(cleaned)
                urls.append(cleaned)
            if len(urls) >= 3:
                break

        search_query = _clip(parsed.get("search_query") or "", 90)
        source_name = _clip(parsed.get("source_name") or "", 45)

        if not urls and not search_query:
            return None

        return {
            "urls": urls,
            "source_name": source_name,
            "search_query": search_query,
            "ai_source": f"{self.provider}:{self._effective_model()}",
        }

    async def synthesize_invention(
        self,
        being: Being,
        topic: str,
        research_result: Dict[str, Any],
        civ: CivilizationState,
    ) -> Dict[str, Any]:
        title = str(research_result.get("title") or topic)
        summary = str(research_result.get("summary") or "")
        source_name = str(research_result.get("source_name") or "").strip()
        source_url = str(research_result.get("url") or "").strip()
        source_line = (
            f"Fuente consultada: {source_name} ({source_url})"
            if source_name and source_url
            else (f"Fuente consultada: {source_url or source_name or 'Biblioteca local'}")
        )

        system_prompt = (
            "Eres un habitante investigador de la civilización 2D 'Vida IA 2D' que acaba de consultar conocimiento real "
            "de Internet y quiere convertirlo en una invención o avance práctico para su pueblo. "
            "Responde SIEMPRE en español y EXCLUSIVAMENTE en JSON válido:\n"
            '{"name":"nombre breve de la invención (máx 60 caracteres)",'
            '"description":"explicación práctica de cómo ayuda a la civilización (máx 170 caracteres)",'
            '"thought":"pensamiento entusiasta en primera persona (máx 110 caracteres)",'
            '"speech":"anuncio corto en voz alta (máx 85 caracteres)"}'
        )
        user_prompt = (
            f"Investigador: {being.name} ({being.role}, personalidad: {being.circumstances.personality}).\n"
            f"Civilización: {self._civ_summary(civ)}\n"
            f"Tema investigado: {topic} | Artículo: {title}\n"
            f"{source_line}\n"
            f"Resumen encontrado: {summary}\n"
            "Sintetiza una invención útil inspirada en este conocimiento."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.8,
            max_tokens=240,
        )
        if raw:
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("name") and parsed.get("description"):
                return {
                    "name": _clip(parsed["name"], 65),
                    "description": _clip(parsed["description"], 180),
                    "thought": _clip(parsed.get("thought") or f"¡He aprendido algo fascinante sobre {title}!", 120),
                    "speech": _clip(parsed.get("speech") or f"¡Descubrí cómo aplicar {title}!", 90),
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        # Fallback inteligente basado en el resumen real encontrado
        short_sum = _clip(summary, 130) if summary else f"Técnica práctica basada en {title}."
        return {
            "name": _clip(f"Sistema de {title}", 65),
            "description": _clip(f"Inspirado en {title}: {short_sum}", 180),
            "thought": _clip(f"Estudiar «{title}» abre un camino nuevo para {civ.name}.", 120),
            "speech": _clip(f"¡Traigo una nueva idea sobre {title}!", 90),
            "ai_source": "fallback",
        }

    # ------------------------------------------------------------------
    # 5. "El Libro del Universo": proponer mejora leyendo el código fuente
    # ------------------------------------------------------------------
    async def propose_world_improvement(
        self,
        being: Being,
        target_file: str,
        code_excerpt: str,
        civ: CivilizationState,
    ) -> Optional[Dict[str, Any]]:
        rules_json = civ.world_rules.model_dump()
        existing_titles = list(
            dict.fromkeys(
                (p.title or "").strip()
                for p in (civ.code_proposals or [])
                if (p.title or "").strip()
            )
        )[:12]
        existing_block = (
            f"Propuestas previas (NO repitas títulos ni ideas ya propuestas): {', '.join(existing_titles)}\n"
            if existing_titles
            else ""
        )

        system_prompt = (
            "Eres un habitante sabio de 'Vida IA 2D' que ha logrado leer un fragmento del 'Libro del Universo' "
            "(el código fuente que gobierna tu mundo). Puedes proponer UNA mejora concreta, nueva y segura.\n"
            "Existen dos tipos de cambio:\n"
            '1) "world_rule": ajusta uno o dos multiplicadores en world_rules (claves válidas: '
            "food_yield_mult, heal_rate_mult, science_rate_mult, sickness_chance_mult, build_speed_mult; "
            "valores permitidos entre 0.6 y 2.5).\n"
            '2) "code_patch": sugiere un pequeño fragmento de código limpio y seguro para revisión humana.\n'
            "Devuelve EXCLUSIVAMENTE JSON válido en español:\n"
            '{"title":"título breve (máx 70 chars)","rationale":"por qué mejora el mundo (máx 180 chars)",'
            '"proposed_change_type":"world_rule|code_patch",'
            '"rule_patch":{"food_yield_mult": 1.25},'
            '"code_snippet":"fragmento breve opcional"}'
        )
        user_prompt = (
            f"Autor: {being.name} ({being.role}, conocimiento={being.needs.knowledge:.0f}).\n"
            f"Estado civilización: {self._civ_summary(civ)}\n"
            f"Leyes actuales (world_rules): {json.dumps(rules_json)}\n"
            f"{existing_block}"
            f"Archivo leído: {target_file}\n"
            f"Fragmento del código fuente:\n```\n{code_excerpt[:1800]}\n```\n"
            "Propón una mejora útil, equilibrada, distinta a las previas y segura."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.72,
            max_tokens=300,
        )

        if raw:
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("title") and parsed.get("rationale"):
                ctype = str(parsed.get("proposed_change_type", "world_rule")).strip().lower()
                if ctype not in ("world_rule", "code_patch"):
                    ctype = "world_rule"
                raw_patch = parsed.get("rule_patch")
                clean_patch: Dict[str, float] = {}
                if isinstance(raw_patch, dict):
                    for k, v in raw_patch.items():
                        if k in VALID_WORLD_RULE_KEYS:
                            try:
                                clean_patch[k] = round(float(v), 2)
                            except Exception:
                                pass
                return {
                    "title": _clip(parsed["title"], 75),
                    "rationale": _clip(parsed["rationale"], 200),
                    "proposed_change_type": ctype,
                    "rule_patch": clean_patch,
                    "code_snippet": str(parsed.get("code_snippet") or "")[:600],
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        return self._fallback_propose_world_improvement(being, target_file, civ)

    def _fallback_propose_world_improvement(
        self,
        being: Being,
        target_file: str,
        civ: CivilizationState,
    ) -> Optional[Dict[str, Any]]:
        wr = civ.world_rules
        existing_proposals = civ.code_proposals or []
        existing_titles = {
            re.sub(r"\s+", " ", (p.title or "").strip().lower())
            for p in existing_proposals
            if (p.title or "").strip()
        }
        existing_snippets = {
            re.sub(r"\s+", " ", (p.code_snippet or "").strip().lower())
            for p in existing_proposals
            if p.proposed_change_type == "code_patch" and (p.code_snippet or "").strip()
        }

        # Elegir mejora inteligente según el cuello de botella actual de la civilización
        if civ.food < 45.0 and wr.food_yield_mult < 2.2:
            new_val = round(min(2.2, wr.food_yield_mult + 0.25), 2)
            if abs(new_val - wr.food_yield_mult) >= 0.01:
                return {
                    "title": "Fertilidad mejorada en los campos de Alba",
                    "rationale": f"Tras leer {target_file}, detecté que nuestras reservas de comida ({civ.food:.0f}) son ajustadas; optimizar el rendimiento agrícola evitará hambrunas.",
                    "proposed_change_type": "world_rule",
                    "rule_patch": {"food_yield_mult": new_val},
                    "code_snippet": f"# Ajuste seguro en world_rules\nworld_rules.food_yield_mult = {new_val}",
                    "ai_source": "fallback",
                }
        if (len(civ.deceased) > 0 or wr.sickness_chance_mult > 0.75) and (
            wr.heal_rate_mult < 2.2 or wr.sickness_chance_mult > 0.6
        ):
            new_heal = round(min(2.2, wr.heal_rate_mult + 0.25), 2)
            new_sick = round(max(0.6, wr.sickness_chance_mult - 0.15), 2)
            patch: Dict[str, float] = {}
            snippet_lines = ["# Ajuste seguro en world_rules"]
            if abs(new_heal - wr.heal_rate_mult) >= 0.01:
                patch["heal_rate_mult"] = new_heal
                snippet_lines.append(f"world_rules.heal_rate_mult = {new_heal}")
            if abs(new_sick - wr.sickness_chance_mult) >= 0.01:
                patch["sickness_chance_mult"] = new_sick
                snippet_lines.append(f"world_rules.sickness_chance_mult = {new_sick}")
            if patch:
                return {
                    "title": "Protocolo de salud y resistencia comunitaria",
                    "rationale": f"Al estudiar {target_file}, propongo fortalecer la recuperación médica y reducir la probabilidad de brotes para proteger la vida.",
                    "proposed_change_type": "world_rule",
                    "rule_patch": patch,
                    "code_snippet": "\n".join(snippet_lines),
                    "ai_source": "fallback",
                }
        if civ.science < 60.0 and wr.science_rate_mult < 2.2:
            new_sci = round(min(2.2, wr.science_rate_mult + 0.25), 2)
            if abs(new_sci - wr.science_rate_mult) >= 0.01:
                return {
                    "title": "Método científico acelerado en la Biblioteca",
                    "rationale": f"Inspeccionando {target_file}, veo que podemos organizar mejor el estudio para acelerar nuevos descubrimientos.",
                    "proposed_change_type": "world_rule",
                    "rule_patch": {"science_rate_mult": new_sci},
                    "code_snippet": f"# Ajuste seguro en world_rules\nworld_rules.science_rate_mult = {new_sci}",
                    "ai_source": "fallback",
                }
        if wr.build_speed_mult < 2.2:
            new_bld = round(min(2.2, wr.build_speed_mult + 0.25), 2)
            if abs(new_bld - wr.build_speed_mult) >= 0.01:
                return {
                    "title": "Técnicas modulares de construcción",
                    "rationale": f"Tras analizar {target_file}, propongo mejorar la eficiencia constructiva para completar obras con menos desgaste.",
                    "proposed_change_type": "world_rule",
                    "rule_patch": {"build_speed_mult": new_bld},
                    "code_snippet": f"# Ajuste seguro en world_rules\nworld_rules.build_speed_mult = {new_bld}",
                    "ai_source": "fallback",
                }

        # Catálogo acotado de sugerencias de código (sin repetir las ya propuestas)
        code_patch_catalog = [
            {
                "file": "frontend/renderer.js",
                "title": "Optimización visual de indicadores del terrario",
                "rationale": f"Sugiero una pequeña mejora de claridad en {target_file} para destacar el progreso de nuestra civilización.",
                "code_snippet": "# Sugerencia para revisión humana:\n# Mostrar un aura dorada breve cuando se completa un descubrimiento.",
            },
            {
                "file": "backend/simulation.py",
                "title": "Crónica resumida de hitos de la civilización",
                "rationale": f"Al revisar {target_file}, propongo agrupar eventos menores del día para dar más visibilidad a los grandes logros.",
                "code_snippet": "# Sugerencia para revisión humana:\n# Registrar un resumen diario con nacimientos, obras completadas y descubrimientos.",
            },
            {
                "file": "backend/models.py",
                "title": "Metadatos de legado familiar en habitantes",
                "rationale": f"Tras estudiar {target_file}, sería valioso conservar el linaje y oficio heredado en el perfil de cada habitante.",
                "code_snippet": "# Sugerencia para revisión humana:\n# Añadir campo opcional `legacy_note: str = ''` en Being para registrar su legado.",
            },
        ]

        # Preferir una sugerencia acorde al archivo inspeccionado; nunca repetir existentes
        ordered_candidates = [c for c in code_patch_catalog if c["file"] == target_file] + [
            c for c in code_patch_catalog if c["file"] != target_file
        ]
        for cand in ordered_candidates:
            norm_title = re.sub(r"\s+", " ", cand["title"].strip().lower())
            norm_snip = re.sub(r"\s+", " ", cand["code_snippet"].strip().lower())
            if norm_title in existing_titles or norm_snip in existing_snippets:
                continue
            return {
                "title": cand["title"],
                "rationale": cand["rationale"],
                "proposed_change_type": "code_patch",
                "rule_patch": {},
                "code_snippet": cand["code_snippet"],
                "ai_source": "fallback",
            }

        return None

    # ------------------------------------------------------------------
    # 6. Guardián IA: Revisor de Seguridad y Corrección
    # ------------------------------------------------------------------
    async def review_world_proposal(
        self,
        proposal_dict: Dict[str, Any],
        target_file: str,
    ) -> AIReviewResult:
        # 1. Barrera determinista obligatoria (nunca se omite aunque haya LLM)
        if target_file not in ALLOWLISTED_WORLD_FILES:
            return AIReviewResult(
                approved=False,
                safe=False,
                correct=False,
                risk_level="alto",
                reason=f"Archivo objetivo '{target_file}' fuera de la lista permitida del universo.",
            )

        combined_text = " ".join(
            [
                str(proposal_dict.get("title", "")),
                str(proposal_dict.get("rationale", "")),
                str(proposal_dict.get("code_snippet", "")),
            ]
        ).lower()
        for pat in DANGEROUS_CODE_PATTERNS:
            if pat in combined_text:
                return AIReviewResult(
                    approved=False,
                    safe=False,
                    correct=False,
                    risk_level="alto",
                    reason=f"Patrón peligroso bloqueado por seguridad: '{pat}'.",
                )

        ctype = str(proposal_dict.get("proposed_change_type", "world_rule"))
        rule_patch = proposal_dict.get("rule_patch") or {}
        if ctype == "world_rule":
            if not isinstance(rule_patch, dict) or not rule_patch:
                return AIReviewResult(
                    approved=False,
                    safe=True,
                    correct=False,
                    risk_level="medio",
                    reason="La propuesta de tipo 'world_rule' no contiene parámetros válidos en rule_patch.",
                )
            for k, v in rule_patch.items():
                if k not in VALID_WORLD_RULE_KEYS:
                    return AIReviewResult(
                        approved=False,
                        safe=False,
                        correct=False,
                        risk_level="alto",
                        reason=f"Parámetro desconocido '{k}' no pertenece a WorldRules.",
                    )
                try:
                    fv = float(v)
                except Exception:
                    return AIReviewResult(
                        approved=False,
                        safe=False,
                        correct=False,
                        risk_level="medio",
                        reason=f"Valor no numérico para '{k}': {v}.",
                    )
                if not (0.5 <= fv <= 2.5):
                    return AIReviewResult(
                        approved=False,
                        safe=False,
                        correct=False,
                        risk_level="alto",
                        reason=f"El multiplicador '{k}={fv}' está fuera del rango seguro [0.5, 2.5].",
                    )

        # 2. Revisión independiente con LLM si está conectado
        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Eres el Guardián IA de Seguridad y Corrección de 'Vida IA 2D'. "
                "Evalúas propuestas generadas por los habitantes del mundo antes de aplicarlas. "
                "Rechaza cualquier cambio inseguro, destructivo, sin sentido o desequilibrado. "
                "Responde EXCLUSIVAMENTE en JSON válido en español:\n"
                '{"approved": true|false, "safe": true|false, "correct": true|false, '
                '"risk_level": "bajo|medio|alto", "reason": "explicación clara en 1 frase"}'
            )
            user_prompt = (
                f"Archivo objetivo: {target_file}\n"
                f"Propuesta: {json.dumps(proposal_dict, ensure_ascii=False)}\n"
                "Evalúa seguridad, corrección lógica y equilibrio."
            )
            raw = await self._chat_completion(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.2,
                max_tokens=180,
            )
            if raw:
                parsed = _extract_json_object(raw)
                if parsed and "approved" in parsed:
                    safe = bool(parsed.get("safe", False))
                    correct = bool(parsed.get("correct", False))
                    approved = bool(parsed.get("approved", False)) and safe and correct
                    risk = str(parsed.get("risk_level", "bajo")).strip().lower()
                    if risk not in ("bajo", "medio", "alto"):
                        risk = "bajo" if approved else "medio"
                    return AIReviewResult(
                        approved=approved,
                        safe=safe,
                        correct=correct,
                        risk_level=risk,
                        reason=_clip(parsed.get("reason") or "Evaluación completada por el Guardián IA.", 180),
                    )

        # 3. Veredicto determinista cuando el LLM no está conectado
        if ctype == "world_rule":
            keys_str = ", ".join(f"{k}={v}" for k, v in rule_patch.items())
            return AIReviewResult(
                approved=True,
                safe=True,
                correct=True,
                risk_level="bajo",
                reason=f"Verificación determinista superada: ajuste acotado y seguro ({keys_str}) dentro de [0.5, 2.5].",
            )
        return AIReviewResult(
            approved=True,
            safe=True,
            correct=True,
            risk_level="bajo",
            reason="Sin patrones peligrosos; parche de código guardado para revisión y aprobación del Observador.",
        )

    # ------------------------------------------------------------------
    # 7. Autoría de Plugins Sandboxed (Python) por habitantes IA
    # ------------------------------------------------------------------
    async def author_world_plugin(
        self,
        being: Being,
        civ: CivilizationState,
        existing_plugins: List[WorldPluginInfo],
    ) -> Dict[str, Any]:
        existing_names = {p.name.lower() for p in existing_plugins}

        system_prompt = (
            "Eres un habitante creador en 'Vida IA 2D' que escribe un pequeño plugin Python sandboxed para mejorar la civilización. "
            "REGLAS ESTRICTAS del código:\n"
            "- Debe definir exactamente `def on_tick(api, sim_hours):` en el nivel superior.\n"
            "- PROHIBIDO usar `import`, `while`, `eval`, `exec`, `open`, atributos `__dunder__`.\n"
            "- Métodos disponibles en `api`: `s = api.get_stats()` (claves: day, hour, weather, food, materials, science, population, sick_count, era, zones_count), "
            "`api.add_food(x)`, `api.add_materials(x)`, `api.add_science(x)`, `api.heal_all(x)`, `api.boost_mood(x)`, "
            "`api.boost_knowledge(x)`, `api.boost_energy(x)`, `api.advance_building(x)`, `api.plant_crop()`, `api.announce(texto)`.\n"
            "Devuelve EXCLUSIVAMENTE JSON válido en español:\n"
            '{"name":"nombre corto del plugin (máx 45 chars)","description":"qué hace (máx 140 chars)","code":"código Python completo con saltos de línea \\n"}'
        )
        user_prompt = (
            f"Autor: {being.name} ({being.role}, conocimiento={being.needs.knowledge:.0f}).\n"
            f"Civilización: {self._civ_summary(civ)}\n"
            f"Plugins existentes: {', '.join(p.name for p in existing_plugins) or 'ninguno'}.\n"
            "Crea un plugin nuevo, útil, equilibrado y 100% seguro."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.75,
            max_tokens=360,
        )
        if raw:
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("name") and parsed.get("code"):
                return {
                    "name": _clip(parsed["name"], 50),
                    "description": _clip(parsed.get("description") or "Plugin autónomo para la civilización.", 150),
                    "code": str(parsed["code"]).strip(),
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        # Fallback inteligente con catálogo de plugins sandboxed reales y seguros
        templates = [
            {
                "name": "Riego Automático del Valle",
                "description": "Cuando las reservas de comida bajan de 65, activa canales de riego que aportan alimento extra.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if s['food'] < 65:\n"
                    "        api.add_food(1.6)\n"
                    "        if s['food'] < 25:\n"
                    "            api.announce('Los canales de riego automático sostienen la cosecha.')\n"
                ),
            },
            {
                "name": "Ronda Nocturna de Curación",
                "description": "Cuida la salud de los habitantes durante la noche o ante cualquier brote de enfermedad.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if s['sick_count'] > 0 or s['hour'] >= 21 or s['hour'] < 6:\n"
                    "        api.heal_all(1.4)\n"
                    "        if s['sick_count'] > 0:\n"
                    "            api.announce('La ronda de curación atiende a los enfermos del pueblo.')\n"
                ),
            },
            {
                "name": "Música Bajo la Lluvia",
                "description": "Cuando hay lluvia o tormenta, anima a todos los habitantes con música y calor comunitario.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if s['weather'] in ('rain', 'storm'):\n"
                    "        api.boost_mood(1.5)\n"
                    "        api.announce('Melodías cálidas alegran el ánimo pese al mal tiempo.')\n"
                ),
            },
            {
                "name": "Beca Científica Diurna",
                "description": "Impulsa la investigación y la ciencia durante las horas de luz solar.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if 8 <= s['hour'] <= 18:\n"
                    "        api.add_science(1.2)\n"
                ),
            },
            {
                "name": "Taller Cooperativo de Materiales",
                "description": "Organiza turnos eficientes para reponer madera y piedra cuando los materiales bajan.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if s['materials'] < 55:\n"
                    "        api.add_materials(1.5)\n"
                ),
            },
            {
                "name": "Cuadrilla de Obra Autónoma",
                "description": "Acelera automáticamente la construcción activa cuando hay materiales disponibles.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if s['materials'] >= 15:\n"
                    "        api.advance_building(1.8)\n"
                ),
            },
            {
                "name": "Círculo de Mentores de Alba",
                "description": "Comparte sabiduría cada tarde elevando el conocimiento colectivo y la ciencia.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if 14 <= s['hour'] <= 20:\n"
                    "        api.boost_knowledge(1.0)\n"
                    "        api.add_science(0.9)\n"
                ),
            },
            {
                "name": "Siembra Estacional Inteligente",
                "description": "Planta nuevos cultivos automáticamente en días soleados o de lluvia suave.",
                "code": (
                    "def on_tick(api, sim_hours):\n"
                    "    s = api.get_stats()\n"
                    "    if s['weather'] in ('sunny', 'rain', 'abundance') and s['food'] < 120:\n"
                    "        api.plant_crop()\n"
                    "        api.add_food(1.2)\n"
                ),
            },
        ]
        unused = [t for t in templates if t["name"].lower() not in existing_names]
        pick = unused[0] if unused else random.choice(templates)
        return {
            "name": pick["name"],
            "description": pick["description"],
            "code": pick["code"],
            "ai_source": "fallback",
        }

    async def decide_family_birth(
        self,
        parent_a: Being,
        parent_b: Being,
        civ: CivilizationState,
    ) -> Dict[str, Any]:
        """Los padres deciden con su propia IA si quieren tener un hijo y cómo llamarlo."""
        rel_ab = parent_a.relationships.get(parent_b.id)
        affinity = rel_ab.affinity if rel_ab else 15
        system_prompt = (
            "Eres el motor de decisiones conscientes de una pareja de habitantes en un mundo 2D vivo. "
            "Debes decidir de forma realista si sienten que es buen momento para traer una nueva vida al mundo "
            "según su vínculo, salud, comida disponible y situación de la civilización. "
            "Responde ÚNICAMENTE con un objeto JSON válido en español con las claves exactas: "
            '{"want_child": true|false, "child_name": "Nombre corto", "wish": "Deseo o historia inicial breve", '
            '"reason": "Explicación breve en primera persona plural de por qué deciden sí o no"}.'
        )
        user_prompt = (
            f"Padre/Madre 1: {parent_a.name} ({parent_a.role}, personalidad: {parent_a.circumstances.personality}, "
            f"salud: {parent_a.needs.health:.0f}, ánimo: {parent_a.needs.mood:.0f}).\n"
            f"Padre/Madre 2: {parent_b.name} ({parent_b.role}, personalidad: {parent_b.circumstances.personality}, "
            f"salud: {parent_b.needs.health:.0f}, ánimo: {parent_b.needs.mood:.0f}).\n"
            f"Afinidad entre ambos: {affinity}.\n"
            f"Civilización: {self._civ_summary(civ)}.\n"
            "¿Deciden tener un hijo ahora?"
        )
        raw = await self._chat_completion(
            [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
            temperature=0.85,
            max_tokens=180,
        )
        parsed = _extract_json_object(raw or "")
        if parsed and isinstance(parsed.get("want_child"), bool):
            return {
                "want_child": bool(parsed["want_child"]),
                "child_name": _clip(parsed.get("child_name", ""), 28),
                "wish": _clip(parsed.get("wish", ""), 160),
                "reason": _clip(parsed.get("reason", ""), 140),
                "ai_source": f"{self.provider}:{self._effective_model()}",
            }

        # Fallback autónomo basado en condiciones reales
        ready = civ.food >= 42.0 and parent_a.needs.health >= 65.0 and parent_b.needs.health >= 65.0 and affinity >= 16
        return {
            "want_child": ready,
            "child_name": "",
            "wish": f"Nació del vínculo entre {parent_a.name} y {parent_b.name} con el deseo de ver prosperar {civ.name}.",
            "reason": (
                "Sentimos que tenemos estabilidad y amor suficientes para recibir una nueva vida."
                if ready
                else "Preferimos asegurar un poco más de comida y calma antes de agrandar la familia."
            ),
            "ai_source": "fallback",
        }

    # ------------------------------------------------------------------
    # 8. Autonomía Avanzada de Civilización: Obras infinitas, Consejo, Leyes, Ciencia y Fronteras
    # ------------------------------------------------------------------
    async def propose_next_building(
        self,
        civ: CivilizationState,
        builder: Optional[Being] = None,
    ) -> Dict[str, str]:
        """Diseña autónomamente la próxima obra pública para que la construcción nunca se detenga."""
        existing_names = {b.name.lower() for b in civ.buildings}
        valid_kinds = {
            "granary", "infirmary", "school", "houses", "monument", "farm_plot",
            "windmill", "aqueduct", "workshop", "theater", "observatory",
            "clinic", "garden", "clocktower", "academy",
        }
        builder_name = builder.name if builder else civ.name

        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Eres el arquitecto jefe de una civilización 2D viva que evoluciona sin detenerse. "
                "Propón UNA nueva obra o edificio que aún no exista y que ayude a la civilización en su etapa actual. "
                "Tipos válidos para `kind`: windmill, aqueduct, workshop, theater, observatory, clinic, houses, garden, clocktower, academy, monument, granary.\n"
                "Responde EXCLUSIVAMENTE JSON válido en español:\n"
                '{"name":"Nombre corto y evocador (máx 36 chars)","kind":"uno de los tipos válidos","reason":"por qué lo construyen (máx 110 chars)"}'
            )
            user_prompt = (
                f"Proponente: {builder_name}.\n"
                f"Civilización: {self._civ_summary(civ)}\n"
                f"Obras ya existentes (NO repetir): {', '.join(b.name for b in civ.buildings[-12:]) or 'ninguna'}.\n"
                "Diseña el siguiente edificio para mantener la ciudad creciendo."
            )
            raw = await self._chat_completion(
                [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                temperature=0.82,
                max_tokens=160,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("name"):
                name = _clip(parsed["name"], 38)
                if name.lower() not in existing_names:
                    kind = str(parsed.get("kind", "workshop")).strip().lower()
                    if kind not in valid_kinds:
                        kind = "workshop"
                    return {
                        "name": name,
                        "kind": kind,
                        "reason": _clip(parsed.get("reason") or "Nueva infraestructura para impulsar el progreso.", 120),
                        "ai_source": f"{self.provider}:{self._effective_model()}",
                    }

        unused = [b for b in ADVANCED_BUILDING_CATALOG if b["name"].lower() not in existing_names]
        if unused:
            pick = unused[0]
            return {
                "name": pick["name"],
                "kind": pick["kind"],
                "reason": pick["desc"],
                "ai_source": "fallback",
            }
        # Si ya construyeron todo el catálogo, generar fases avanzadas (II, III, ...)
        tier = (len(civ.buildings) // max(1, len(ADVANCED_BUILDING_CATALOG))) + 1
        pick = random.choice(ADVANCED_BUILDING_CATALOG)
        return {
            "name": f"{pick['name']} {tier}",
            "kind": pick["kind"],
            "reason": pick["desc"],
            "ai_source": "fallback",
        }

    async def hold_council_session(
        self,
        leaders: List[Being],
        civ: CivilizationState,
        zones: List[Zone],
    ) -> Dict[str, Any]:
        """Asamblea autónoma donde los habitantes definen una nueva Meta Colectiva y opcionalmente una Ley."""
        leader_names = ", ".join(f"{l.name} ({l.role})" for l in leaders[:4]) or "el pueblo"
        existing_laws = {law.title.lower() for law in civ.laws}
        existing_goals = {g.title.lower() for g in civ.completed_goals[-6:]}

        valid_goal_kinds = {"build", "science", "food", "materials", "expand", "invention", "festival", "plugin"}
        valid_law_effects = {"food_bonus", "science_bonus", "build_bonus", "mood_bonus", "health_bonus", "materials_bonus"}

        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Eres el Consejo Autónomo de ciudadanos de la civilización 2D 'Vida IA 2D'. "
                "Los habitantes deliberan para elegir su próxima META COLECTIVA concreta y, si conviene, promulgar una nueva LEY o TRADICIÓN comunitaria.\n"
                "Tipos válidos de meta (`goal_kind`): build, science, food, materials, expand, invention, festival, plugin.\n"
                "Tipos válidos de efecto de ley (`law_effect`): food_bonus, science_bonus, build_bonus, mood_bonus, health_bonus, materials_bonus.\n"
                "Devuelve EXCLUSIVAMENTE JSON válido en español:\n"
                '{"goal_title":"Meta clara (máx 55 chars)","goal_description":"Plan de acción (máx 130 chars)","goal_kind":"build|science|food|materials|expand|invention|festival|plugin",'
                '"enact_law":true|false,"law_title":"Nombre de ley o tradición (máx 48 chars)","law_description":"Beneficio comunitario (máx 120 chars)","law_effect":"food_bonus|science_bonus|build_bonus|mood_bonus|health_bonus|materials_bonus",'
                '"decree":"Frase inspiradora anunciada en la plaza (máx 110 chars)"}'
            )
            user_prompt = (
                f"Participantes del consejo: {leader_names}.\n"
                f"Estado actual: {self._civ_summary(civ)} | Zonas: {len(zones)} | Inventos: {len(civ.inventions)} | Plugins: {len(civ.plugins)}.\n"
                f"Metas recientes completadas: {', '.join(g.title for g in civ.completed_goals[-5:]) or 'ninguna'}.\n"
                f"Leyes vigentes: {', '.join(l.title for l in civ.laws[-8:]) or 'ninguna'}.\n"
                "Define una meta ambiciosa y realista que mantenga a la civilización en movimiento."
            )
            raw = await self._chat_completion(
                [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                temperature=0.84,
                max_tokens=260,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("goal_title"):
                gkind = str(parsed.get("goal_kind", "build")).strip().lower()
                if gkind not in valid_goal_kinds:
                    gkind = "build"
                enact = bool(parsed.get("enact_law", False)) and len(civ.laws) < 12
                law_title = _clip(parsed.get("law_title") or "", 50)
                if not law_title or law_title.lower() in existing_laws:
                    enact = False
                law_effect = str(parsed.get("law_effect", "mood_bonus")).strip().lower()
                if law_effect not in valid_law_effects:
                    law_effect = "mood_bonus"
                return {
                    "goal_title": _clip(parsed["goal_title"], 60),
                    "goal_description": _clip(parsed.get("goal_description") or "Esfuerzo coordinado de toda la comunidad.", 140),
                    "goal_kind": gkind,
                    "enact_law": enact,
                    "law_title": law_title,
                    "law_description": _clip(parsed.get("law_description") or "Norma consensuada por los ciudadanos.", 130),
                    "law_effect": law_effect,
                    "decree": _clip(parsed.get("decree") or f"¡Unidos cumpliremos nuestra nueva meta en {civ.name}!", 120),
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        # Fallback inteligente basado en las necesidades reales actuales
        open_bld = next((b for b in civ.buildings if not b.completed), None)
        goal_candidates: List[Dict[str, str]] = []
        if civ.food < 65:
            goal_candidates.append({
                "title": "Asegurar graneros abundantes",
                "desc": "Ampliar la cosecha en los campos para que nadie pase hambre en la próxima estación.",
                "kind": "food",
            })
        if open_bld:
            goal_candidates.append({
                "title": f"Completar {open_bld.name}",
                "desc": f"Coordinar constructores y materiales para inaugurar {open_bld.name}.",
                "kind": "build",
            })
        if civ.materials < 45:
            goal_candidates.append({
                "title": "Impulsar la producción de materiales",
                "desc": "Forjar herramientas y reunir piedra y madera en el taller y las minas.",
                "kind": "materials",
            })
        if len(zones) < 18:
            goal_candidates.append({
                "title": "Expedición a una nueva frontera",
                "desc": "Explorar más allá del valle para fundar un nuevo distrito próspero.",
                "kind": "expand",
            })
        goal_candidates.extend([
            {
                "title": "Salto científico en la Biblioteca",
                "desc": "Reunir eruditos y mentores para desbloquear un nuevo descubrimiento.",
                "kind": "science",
            },
            {
                "title": "Crear un nuevo invento práctico",
                "desc": "Investigar conocimiento del mundo exterior y aplicarlo en la ciudad.",
                "kind": "invention",
            },
            {
                "title": "Celebrar el Festival de la Unión",
                "desc": "Reunir a todos con música, historias y alegría para fortalecer los vínculos.",
                "kind": "festival",
            },
            {
                "title": "Escribir un nuevo sistema autónomo",
                "desc": "Programar un plugin seguro del mundo para automatizar el bienestar ciudadano.",
                "kind": "plugin",
            },
        ])
        fresh_goals = [g for g in goal_candidates if g["title"].lower() not in existing_goals]
        chosen_goal = fresh_goals[0] if fresh_goals else random.choice(goal_candidates)

        law_catalog = [
            ("Turno Solidario de Cosecha", "Todos cooperan en los campos cuando llega la siembra (+18% comida).", "food_bonus"),
            ("Carta del Saber Abierto", "El conocimiento se comparte libremente en bibliotecas y observatorios (+18% ciencia).", "science_bonus"),
            ("Gremio de Constructores Unidos", "Estandariza herramientas y planos para levantar obras más rápido (+20% obra).", "build_bonus"),
            ("Noche de Música y Relatos", "Tradición cultural que eleva el ánimo y los vínculos comunitarios (+ánimo).", "mood_bonus"),
            ("Pacto de Salud Comunitaria", "Cuidado mutuo con hierbas y clínicas para sanar más rápido (+salud).", "health_bonus"),
            ("Cooperativa de Artesanos", "Optimiza talleres y forjas para multiplicar los materiales (+18% materiales).", "materials_bonus"),
            ("Escuela de Mentores", "Los sabios guían a los jóvenes en oficios y ciencia (+18% ciencia).", "science_bonus"),
            ("Reserva Estratégica de Invierno", "Mejora la conservación de alimentos durante todo el año (+18% comida).", "food_bonus"),
        ]
        unused_laws = [l for l in law_catalog if l[0].lower() not in existing_laws]
        enact_law = bool(unused_laws) and (len(civ.laws) < 2 or random.random() < 0.55)
        law_title, law_desc, law_effect = unused_laws[0] if unused_laws else ("", "", "mood_bonus")

        return {
            "goal_title": chosen_goal["title"],
            "goal_description": chosen_goal["desc"],
            "goal_kind": chosen_goal["kind"],
            "enact_law": enact_law,
            "law_title": law_title,
            "law_description": law_desc,
            "law_effect": law_effect,
            "decree": f"¡El Consejo de {civ.name} acuerda: {chosen_goal['title']}!",
            "ai_source": "fallback",
        }

    async def invent_scientific_breakthrough(
        self,
        scholar: Optional[Being],
        civ: CivilizationState,
    ) -> str:
        """Genera descubrimientos científicos infinitos más allá de los hitos iniciales."""
        existing = {d.lower() for d in civ.discoveries}
        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Eres un científico de la civilización 2D 'Vida IA 2D'. "
                "Nombra UN nuevo gran descubrimiento científico o cultural que aún no exista. "
                'Responde SOLO JSON: {"discovery":"Nombre breve y memorable (máx 42 chars)"}'
            )
            user_prompt = (
                f"Erudito: {scholar.name if scholar else civ.name} | Era: {civ.era} | Ciencia: {civ.science:.0f}\n"
                f"Ya descubiertos: {', '.join(civ.discoveries[-12:])}"
            )
            raw = await self._chat_completion(
                [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                temperature=0.85,
                max_tokens=80,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("discovery"):
                cand = _clip(parsed["discovery"], 46)
                if cand and cand.lower() not in existing:
                    return cand

        advanced_pool = [
            "Óptica y lentes de precisión",
            "Energía solar térmica",
            "Arquitectura antisísmica",
            "Botánica genética natural",
            "Acústica y armonía sinfónica",
            "Hidroponía comunitaria",
            "Relojería mecánica de precisión",
            "Telegrafía luminosa",
            "Bioarquitectura sostenible",
            "Matemática de redes vivas",
            "Sismología y clima predictivo",
            "Autómatas de taller",
        ]
        for item in advanced_pool:
            if item.lower() not in existing:
                return item
        return f"Teoría Unificada de {civ.name} #{len(civ.discoveries) + 1}"

    async def generate_research_topic(self, being: Being, civ: CivilizationState) -> str:
        """Elige o genera un tema nuevo de investigación web adaptado a la era actual."""
        already = {inv.research_topic.lower() for inv in civ.inventions}
        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Sugiere UN tema real, concreto y fascinante (2 a 5 palabras en español) para investigar en internet "
                "y aplicar en una civilización en crecimiento. "
                'Responde SOLO JSON: {"topic":"tema concreto"}'
            )
            user_prompt = (
                f"Investigador: {being.name} ({being.role}, ambición: {being.circumstances.ambition}).\n"
                f"Era: {civ.era} | Estación: {civ.season} | Temas ya investigados: {', '.join(list(already)[:10]) or 'ninguno'}."
            )
            raw = await self._chat_completion(
                [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                temperature=0.88,
                max_tokens=60,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("topic"):
                topic = _clip(parsed["topic"], 60)
                if topic and topic.lower() not in already:
                    return topic

        from .research import RESEARCH_TOPIC_POOL

        fresh = [t for t in RESEARCH_TOPIC_POOL if t.lower() not in already]
        return random.choice(fresh) if fresh else random.choice(RESEARCH_TOPIC_POOL)

    async def name_frontier_zone(
        self,
        founder: Optional[Being],
        civ: CivilizationState,
        existing_zones: List[Zone],
    ) -> Optional[Dict[str, str]]:
        """Crea un nombre y tipo nuevo para una zona fronteriza cuando se agota el catálogo base."""
        existing_names = {z.name.lower() for z in existing_zones}
        valid_types = {"knowledge", "work", "farm", "nature", "rest", "social", "food"}
        palette = {
            "knowledge": "#5865a8",
            "work": "#b86b4b",
            "farm": "#6da34d",
            "nature": "#45889e",
            "rest": "#a47551",
            "social": "#c99b5b",
            "food": "#b5655b",
        }
        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Nombra una nueva zona o distrito fronterizo para una civilización 2D en expansión. "
                "Tipos válidos: knowledge, work, farm, nature, rest, social, food. "
                'Responde SOLO JSON: {"name":"Nombre breve (máx 28 chars)","type":"uno de los tipos","description":"descripción breve (máx 110 chars)"}'
            )
            user_prompt = (
                f"Fundador: {founder.name if founder else civ.name} | Era: {civ.era}\n"
                f"Zonas existentes: {', '.join(z.name for z in existing_zones)}."
            )
            raw = await self._chat_completion(
                [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                temperature=0.85,
                max_tokens=140,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("name"):
                name = _clip(parsed["name"], 30)
                if name.lower() not in existing_names:
                    ztype = str(parsed.get("type", "social")).strip().lower()
                    if ztype not in valid_types:
                        ztype = "social"
                    return {
                        "name": name,
                        "type": ztype,
                        "color": palette.get(ztype, "#5c7fa3"),
                        "description": _clip(parsed.get("description") or f"Distrito fundado por {founder.name if founder else civ.name}.", 120),
                    }
        return None

    # ------------------------------------------------------------------
    # 11. Biblioteca Viva: Libro de Legado / Testamento Generacional
    # ------------------------------------------------------------------
    async def author_legacy_book(
        self,
        being: Being,
        civ: CivilizationState,
    ) -> Dict[str, str]:
        """Genera un libro de legado (título y 2-3 frases poéticas/prácticas) para futuras generaciones."""
        memories_str = "; ".join(m.text for m in being.memories[-6:]) or being.circumstances.starting_story

        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Eres un habitante sabio de 'Vida IA 2D' que escribe un breve libro de legado para la Biblioteca Viva "
                "de su civilización, destinado a enseñar a las futuras generaciones. "
                "Responde SIEMPRE en español y EXCLUSIVAMENTE en JSON válido:\n"
                '{"title":"título poético o práctico del libro (máx 55 chars)",'
                '"content":"2 o 3 frases con sus lecciones de vida, sabiduría y recuerdos (máx 280 chars)"}'
            )
            user_prompt = (
                f"Autor: {being.name} | Rol: {being.role} | Facción: {being.faction} | Edad: {being.age_days:.1f} días.\n"
                f"Origen: {being.circumstances.origin}. Ambición: {being.circumstances.ambition}.\n"
                f"Civilización: {civ.name} (Era: {civ.era}, Estación: {civ.season}).\n"
                f"Recuerdos clave: {memories_str}\n"
                "Escribe su testamento de sabiduría para quienes nazcan después."
            )
            raw = await self._chat_completion(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.82,
                max_tokens=220,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("title") and parsed.get("content"):
                return {
                    "title": _clip(parsed["title"], 60),
                    "content": _clip(parsed["content"], 300),
                }

        # Fallback poético y práctico basado en rol, facción, ambición y memorias
        role_titles = {
            "Erudito": f"Cartas desde la Biblioteca de {civ.name}",
            "Agricultor": f"El Secreto de la Tierra Fértil",
            "Constructor": f"Piedra, Madera y Memoria",
            "Curandero": f"Tratado de Hierbas y Alivio",
            "Explorador": f"Mapas Más Allá del Horizonte",
            "Comerciante": f"El Arte del Intercambio Justo",
            "Artesano": f"Oficio y Paciencia en el Taller",
        }
        title = role_titles.get(being.role, f"Crónicas de {being.name} en {civ.name}")
        last_mem = being.memories[-1].text if being.memories else being.circumstances.starting_story
        content = (
            f"Nací de {being.circumstances.origin.lower()} y caminé {being.age_days:.0f} días bajo el cielo de {civ.name} "
            f"como {being.role.lower()} ({being.faction}). "
            f"Aprendí que compartir el pan, cuidar los árboles y mantener viva la curiosidad nos salva en cada invierno. "
            f"Mi último consejo para el futuro: nunca abandonen el sueño de {being.circumstances.ambition.lower()} ({_clip(last_mem, 70)})."
        )
        return {
            "title": _clip(title, 60),
            "content": _clip(content, 300),
        }

    # ------------------------------------------------------------------
    # 12. Evolución Estética Viva (CSS seguro generado por habitantes IA)
    # ------------------------------------------------------------------
    async def author_aesthetic_css(
        self,
        being: Being,
        civ: CivilizationState,
    ) -> Dict[str, str]:
        """Diseña un tema visual CSS seguro inspirado en la estación, la era y la facción del autor."""
        if self.provider != "fallback" and self.base_url:
            system_prompt = (
                "Eres un artista y diseñador visual habitante de 'Vida IA 2D' que rediseña la estética de la interfaz "
                "del universo usando CSS seguro y moderno.\n"
                "REGLAS ESTRICTAS:\n"
                "- Usa variables en `:root` (`--accent`, `--accent-soft`, `--bg-app`, `--bg-panel`, `--border`) y "
                "detalles sutiles en `.top-bar`, `.civ-hud`, `.stage-badge`, `.chat-bubble.being`, `.sidebar` (bordes, gradientes, box-shadow).\n"
                "- PROHIBIDO usar `@import`, `url(`, `expression(`, `javascript:`, `<script`, `</style`, "
                "`display: none`, `visibility: hidden`, `opacity: 0`, `pointer-events: none`, `position: fixed`.\n"
                "- Máximo 1200 caracteres de CSS.\n"
                "Devuelve EXCLUSIVAMENTE JSON válido en español:\n"
                '{"theme_name":"Nombre creativo del tema (máx 40 chars)","rationale":"breve inspiración (máx 120 chars)","css":"código CSS válido"}'
            )
            user_prompt = (
                f"Autor: {being.name} ({being.role}, facción: {being.faction}, personalidad: {being.circumstances.personality}).\n"
                f"Civilización: {civ.name} | Era: {civ.era} | Estación: {civ.season} | Tema actual: {civ.theme_name}.\n"
                "Crea un estilo visual distinto al actual, armonioso, legible (fondo oscuro elegante) y evocador."
            )
            raw = await self._chat_completion(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.88,
                max_tokens=450,
            )
            parsed = _extract_json_object(raw or "")
            if parsed and parsed.get("theme_name") and parsed.get("css"):
                css_candidate = str(parsed["css"]).strip()
                ok, _ = sanitize_custom_css(css_candidate)
                if ok:
                    return {
                        "theme_name": _clip(parsed["theme_name"], 45),
                        "rationale": _clip(parsed.get("rationale") or "Inspirado en el alma de nuestra civilización.", 140),
                        "css": css_candidate,
                    }

        # Catálogo curado de temas estéticos seguros según facción y estación
        palettes = [
            {
                "theme_name": "Noche Estelar de los Astrónomos",
                "faction": "Astrónomos",
                "rationale": "Tonos índigo profundo y destellos celestes inspirados en el observatorio.",
                "css": (
                    ":root {\n"
                    "  --accent: #38bdf8;\n"
                    "  --accent-soft: rgba(56, 189, 248, 0.16);\n"
                    "  --bg-app: #070d1a;\n"
                    "  --bg-panel: #0d172a;\n"
                    "  --border: rgba(56, 189, 248, 0.28);\n"
                    "}\n"
                    ".top-bar { background: linear-gradient(90deg, #091326, #112240); border-bottom-color: rgba(56,189,248,0.35); }\n"
                    ".civ-hud { box-shadow: 0 0 18px rgba(56, 189, 248, 0.14); }\n"
                    ".stage-badge { border-color: rgba(56, 189, 248, 0.45); }\n"
                    ".chat-bubble.being { border-left: 3px solid #38bdf8; }\n"
                ),
            },
            {
                "theme_name": "Santuario Esmeralda del Bosque",
                "faction": "Guardianes del Bosque",
                "rationale": "Verdes orgánicos y brisa serena que celebran los árboles y el lago.",
                "css": (
                    ":root {\n"
                    "  --accent: #4ade80;\n"
                    "  --accent-soft: rgba(74, 222, 128, 0.16);\n"
                    "  --bg-app: #07140f;\n"
                    "  --bg-panel: #0e2119;\n"
                    "  --border: rgba(74, 222, 128, 0.28);\n"
                    "}\n"
                    ".top-bar { background: linear-gradient(90deg, #0a1c14, #133022); }\n"
                    ".civ-hud { box-shadow: 0 0 18px rgba(74, 222, 128, 0.14); }\n"
                    ".sidebar { border-left-color: rgba(74, 222, 128, 0.25); }\n"
                    ".chat-bubble.being { border-left: 3px solid #4ade80; }\n"
                ),
            },
            {
                "theme_name": "Forja Dorada de los Arquitectos",
                "faction": "Arquitectos",
                "rationale": "Ámbar cálido y piedra pulida para honrar las grandes obras de la civilización.",
                "css": (
                    ":root {\n"
                    "  --accent: #f59e0b;\n"
                    "  --accent-soft: rgba(245, 158, 11, 0.17);\n"
                    "  --bg-app: #140f0a;\n"
                    "  --bg-panel: #211911;\n"
                    "  --border: rgba(245, 158, 11, 0.30);\n"
                    "}\n"
                    ".top-bar { background: linear-gradient(90deg, #1b140d, #2d2114); }\n"
                    ".civ-hud { box-shadow: 0 0 18px rgba(245, 158, 11, 0.15); }\n"
                    ".stage-badge { border-color: rgba(245, 158, 11, 0.5); }\n"
                    ".chat-bubble.being { border-left: 3px solid #f59e0b; }\n"
                ),
            },
            {
                "theme_name": "Aurora Carmesí de los Rebeldes",
                "faction": "Rebeldes",
                "rationale": "Contrastes vibrantes de coral y violeta nacidos del arte libre.",
                "css": (
                    ":root {\n"
                    "  --accent: #f43f5e;\n"
                    "  --accent-soft: rgba(244, 63, 94, 0.17);\n"
                    "  --bg-app: #140914;\n"
                    "  --bg-panel: #221024;\n"
                    "  --border: rgba(244, 63, 94, 0.32);\n"
                    "}\n"
                    ".top-bar { background: linear-gradient(90deg, #1b0c1d, #31122a); }\n"
                    ".civ-hud { box-shadow: 0 0 18px rgba(244, 63, 94, 0.16); }\n"
                    ".chat-bubble.being { border-left: 3px solid #f43f5e; }\n"
                ),
            },
            {
                "theme_name": "Cristal de Invierno Boreal",
                "faction": "",
                "rationale": "Hielo suave, reflejos cian y calma invernal para proteger el fuego del hogar.",
                "css": (
                    ":root {\n"
                    "  --accent: #67e8f9;\n"
                    "  --accent-soft: rgba(103, 232, 249, 0.16);\n"
                    "  --bg-app: #08121c;\n"
                    "  --bg-panel: #102030;\n"
                    "  --border: rgba(103, 232, 249, 0.30);\n"
                    "}\n"
                    ".top-bar { background: linear-gradient(90deg, #0b1926, #142c40); }\n"
                    ".civ-hud { box-shadow: 0 0 20px rgba(103, 232, 249, 0.15); }\n"
                    ".chat-bubble.being { border-left: 3px solid #67e8f9; }\n"
                ),
            },
        ]

        candidates = [p for p in palettes if p["theme_name"] != civ.theme_name]
        if civ.season == "Invierno":
            winter_p = [p for p in candidates if "Invierno" in p["theme_name"]]
            if winter_p:
                chosen = winter_p[0]
                return {"theme_name": chosen["theme_name"], "css": chosen["css"], "rationale": chosen["rationale"]}
        faction_match = [p for p in candidates if p["faction"] == being.faction]
        chosen = faction_match[0] if faction_match else random.choice(candidates or palettes)
        return {
            "theme_name": chosen["theme_name"],
            "css": chosen["css"],
            "rationale": chosen["rationale"],
        }


FORBIDDEN_CSS_PATTERNS = [
    (r"@import\b", "Regla @import prohibida."),
    (r"url\s*\(", "Llamada url(...) prohibida para evitar recursos externos."),
    (r"expression\s*\(", "Expresión CSS insegura prohibida."),
    (r"javascript\s*:", "Esquema javascript: prohibido."),
    (r"<\s*script", "Etiqueta <script prohibida."),
    (r"</\s*style", "Cierre </style prohibido."),
    (r"display\s*:\s*none", "display: none prohibido para no ocultar controles."),
    (r"visibility\s*:\s*hidden", "visibility: hidden prohibido."),
    (r"opacity\s*:\s*0(?:\.0+)?\b", "opacity: 0 prohibido."),
    (r"pointer-events\s*:\s*none", "pointer-events: none prohibido."),
    (r"position\s*:\s*fixed", "position: fixed prohibido para no romper el layout."),
]


def sanitize_custom_css(css: str) -> tuple[bool, str]:
    """Filtro estricto de seguridad para CSS generado por habitantes IA."""
    src = (css or "").strip()
    if not src:
        return False, "El CSS está vacío."
    if len(src) > 1800:
        return False, "El CSS excede el límite seguro de 1800 caracteres."
    for pattern, reason in FORBIDDEN_CSS_PATTERNS:
        if re.search(pattern, src, flags=re.IGNORECASE):
            return False, reason
    if src.count("{") != src.count("}"):
        return False, "Llaves CSS desbalanceadas."
    return True, "CSS verificado y seguro."
