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
    AIConfigPublic,
    AIConfigUpdate,
    AIReviewResult,
    Being,
    CivilizationState,
    WorldPluginInfo,
    WorldRules,
    ZONES_BY_ID,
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

VALID_ACTIONS = {"eat", "rest", "work", "socialize", "explore", "study", "farm", "build", "heal", "wander"}
VALID_ZONES = set(ZONES_BY_ID.keys())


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
        self.connected: bool = False
        self.status_message: str = (
            "Groq configurado por defecto. Ingresá tu API key gratuita de console.groq.com (mientras tanto usa motor autónomo interno)."
            if not self.api_key
            else "Groq configurado desde variables de entorno. Probá la conexión o esperá el primer turno."
        )

        # Control de concurrencia y ritmo para evitar 429 en APIs gratuitas (Groq) o saturar LM Studio
        self._semaphore = asyncio.Semaphore(1)
        self._rate_limit_until: float = 0.0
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
        )

    def update_config(self, update: AIConfigUpdate) -> AIConfigPublic:
        provider = (update.provider or "lm_studio").strip().lower()
        if provider not in PROVIDER_DEFAULT_URLS:
            provider = "internet"
        self.provider = provider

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

        self.status_message = f"Configurado ({self.provider}). Prueba la conexión para verificar."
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
        max_tokens: int = 240,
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

        body: Dict[str, Any] = {
            "model": self._effective_model(),
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }

        async with self._semaphore:
            now = time.monotonic()
            if now < self._rate_limit_until:
                return None

            # Pequeño espaciado entre llamadas en APIs de internet para respetar ITPM gratuito
            if self.provider == "internet":
                gap = now - self._last_call_ts
                if gap < 1.1:
                    await asyncio.sleep(1.1 - gap)

            for attempt in range(2):
                try:
                    self._last_call_ts = time.monotonic()
                    resp = await self._client.post(
                        f"{self.base_url}/chat/completions",
                        headers=self._headers(),
                        json=body,
                    )
                    if resp.status_code == 429:
                        wait_s = 2.0
                        m_ms = re.search(r"try again in\s+(\d+(?:\.\d+)?)ms", resp.text, re.IGNORECASE)
                        m_s = re.search(r"try again in\s+(\d+(?:\.\d+)?)s", resp.text, re.IGNORECASE)
                        if m_ms:
                            wait_s = float(m_ms.group(1)) / 1000.0 + 0.25
                        elif m_s:
                            wait_s = float(m_s.group(1)) + 0.35

                        if attempt == 0 and wait_s <= 3.5:
                            await asyncio.sleep(wait_s)
                            continue

                        cooldown = min(20.0, max(5.0, wait_s))
                        self._rate_limit_until = time.monotonic() + cooldown
                        self.status_message = f"Límite temporal 429 ({self._effective_model()}), reanudando en {int(cooldown)}s"
                        error_journal.record(
                            source="ai_client",
                            message=f"Rate limit HTTP 429 ({self._effective_model()}): pausa automática {int(cooldown)}s",
                            details=resp.text[:600],
                            level="warning",
                        )
                        return None

                    if resp.status_code >= 400:
                        self.connected = False
                        self.status_message = f"Error HTTP {resp.status_code} del LLM (usando fallback)"
                        error_journal.record(
                            source="ai_client",
                            message=f"LLM devolvió HTTP {resp.status_code} ({self._effective_model()})",
                            details=resp.text[:600],
                            level="error",
                        )
                        return None

                    data = resp.json()
                    choices = data.get("choices") or []
                    if not choices:
                        return None
                    content = choices[0].get("message", {}).get("content", "")
                    if content:
                        self.connected = True
                        self.status_message = f"Conectado ({self.provider}: {self._effective_model()})"
                        return str(content).strip()
                    return None
                except Exception as exc:
                    self.connected = False
                    error_journal.record(
                        source="ai_client",
                        message=f"Excepción llamando al LLM ({self.base_url}): {exc}",
                        exc=exc,
                        level="error",
                    )
                    return None
            return None

    # ------------------------------------------------------------------
    # 1. Decisión autónoma de un muñequito
    # ------------------------------------------------------------------
    def _civ_summary(self, civ: Optional[CivilizationState]) -> str:
        if not civ:
            return "Civilización en formación."
        in_progress = [f"{b.name} ({b.progress:.0f}%)" for b in civ.buildings if not b.completed]
        completed = [b.name for b in civ.buildings if b.completed]
        disc = ", ".join(civ.discoveries) if civ.discoveries else "ninguno aún"
        b_prog = ", ".join(in_progress[:3]) if in_progress else "ninguna en curso"
        b_done = ", ".join(completed) if completed else "ninguna aún"
        return (
            f"Civilización '{civ.name}' (Era: {civ.era}) | Comida={civ.food:.0f}, "
            f"Materiales={civ.materials:.0f}, Ciencia={civ.science:.0f}, Cultivos={civ.crops_planted} | "
            f"Descubrimientos: {disc} | Construidas: {b_done} | En obra: {b_prog} | "
            f"Fallecidos: {len(civ.deceased)}"
        )

    async def decide_action(
        self,
        being: Being,
        world_summary: str,
        nearby_beings: List[str],
        civilization: Optional[CivilizationState] = None,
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

        system_prompt = (
            "Eres la mente consciente de un habitante de una pequeña civilización 2D viva llamada Vida IA 2D. "
            "Responde SIEMPRE en español y EXCLUSIVAMENTE con un objeto JSON válido sin texto extra. "
            "Acciones posibles: eat (comer en tavern), rest (descansar en homes), work (recolectar materiales en market/forest), "
            "farm (cultivar comida en farm), build (construir estructuras en plaza/market), study (estudiar ciencia en library), "
            "heal (curarse en homes/forest), socialize (charlar en plaza), explore (explorar forest), wander.\n"
            "Formato exacto:\n"
            '{"action":"eat|rest|work|socialize|explore|study|farm|build|heal|wander",'
            '"target_zone":"plaza|homes|market|tavern|forest|library|farm",'
            '"thought":"pensamiento breve en primera persona (máx 110 caracteres)",'
            '"speech":"frase corta en voz alta o cadena vacía (máx 85 caracteres)"}'
        )

        user_prompt = (
            f"Identidad: {being.name} | Rol: {being.role} ({being.life_stage}, {being.age_days:.1f} días) | Estado: {health_str}.\n"
            f"Origen: {being.circumstances.origin}. Lugar natal: {being.circumstances.birthplace}.\n"
            f"Personalidad: {being.circumstances.personality}.\n"
            f"Ambición: {being.circumstances.ambition}.\n"
            f"Historia inicial: {being.circumstances.starting_story}\n"
            f"Estado actual: zona={being.zone}, acción previa={being.current_action}.\n"
            f"Necesidades (0-100): salud={being.needs.health:.0f}, hambre={being.needs.hunger:.0f}, "
            f"energía={being.needs.energy:.0f}, ánimo={being.needs.mood:.0f}, "
            f"social={being.needs.social:.0f}, dinero={being.needs.wealth:.0f}, conocimiento={being.needs.knowledge:.0f}.\n"
            f"Civilización: {civ_str}\n"
            f"Mundo: {world_summary}\n"
            f"Cerca de ti: {nearby_str}\n"
            f"Relaciones: {rel_summary}\n"
            f"Recuerdos recientes: {recent_memories}\n"
            "Elige tu próxima acción cuidando tu supervivencia, salud, la comida/obras de la civilización y tu personalidad."
        )

        raw = await self._chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.85,
            max_tokens=190,
        )

        if raw:
            parsed = _extract_json_object(raw)
            if parsed:
                action = str(parsed.get("action", "")).strip().lower()
                if action not in VALID_ACTIONS:
                    action = "wander"
                target_zone = str(parsed.get("target_zone", "")).strip().lower()
                if target_zone not in VALID_ZONES:
                    target_zone = ACTION_DEFAULT_ZONE.get(action, "plaza")
                thought = _clip(parsed.get("thought") or "Pienso en cuál será mi siguiente paso.", 120)
                speech = _clip(parsed.get("speech") or "", 90)
                return {
                    "action": action,
                    "target_zone": target_zone,
                    "thought": thought,
                    "speech": speech,
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }

        return self._fallback_decide_action(being, world_summary, nearby_beings, civilization)

    def _fallback_decide_action(
        self,
        being: Being,
        world_summary: str,
        nearby_beings: List[str],
        civilization: Optional[CivilizationState] = None,
    ) -> Dict[str, Any]:
        n = being.needs
        p = being.circumstances.personality.lower()
        o = being.circumstances.origin.lower()
        civ_food = civilization.food if civilization else 50.0
        civ_materials = civilization.materials if civilization else 30.0
        has_open_building = bool(civilization and any(not b.completed for b in civilization.buildings))

        # 1. Salud / enfermedad primero
        if being.is_sick or n.health < 55:
            action = "heal"
            zone = "homes" if random.random() < 0.7 else "forest"
            ill_label = being.illness or "malestar"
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
                action, zone = "eat", "tavern"
                thoughts = [
                    "Me ruge el estómago; pasaré por la taberna a comer algo.",
                    "Necesito reponer fuerzas antes de seguir trabajando.",
                ]
                speeches = ["¡Qué hambre! Voy a comer a la taberna.", ""]
            else:
                action, zone = "farm", "farm"
                thoughts = [
                    "¡Nos estamos quedando sin comida! Debo ir a los campos a cultivar ya.",
                    "Si no sembramos pronto, todo el pueblo pasará hambre.",
                ]
                speeches = ["¡Falta comida! Voy a cultivar los campos.", ""]
        # 3. Energía crítica
        elif n.energy < 34:
            action, zone = "rest", "homes"
            thoughts = [
                "Estoy agotado, necesito dormir en las cabañas para no enfermar.",
                "Mis piernas piden descanso antes de continuar.",
            ]
            speeches = ["Voy a descansar un poco a las cabañas…", ""]
        # 4. Reserva de comida baja de la civilización
        elif civ_food < 35 and random.random() < 0.65:
            action, zone = "farm", "farm"
            thoughts = [
                f"Las reservas de comida de {civilization.name if civilization else 'la aldea'} están bajas; toca cultivar.",
                "La tierra nos sostendrá si trabajamos juntos en los campos.",
            ]
            speeches = ["Voy a los campos a sembrar más alimento.", "Hay que cuidar la cosecha.", ""]
        # 5. Hay materiales y obras pendientes -> construir
        elif has_open_building and civ_materials >= 20 and random.random() < 0.45:
            action, zone = "build", "plaza"
            active_bld = next((b for b in civilization.buildings if not b.completed), None) if civilization else None
            bname = active_bld.name if active_bld else "nuestras estructuras"
            thoughts = [
                f"Tenemos materiales suficientes para avanzar en {bname}.",
                "Construir juntos hará que nuestra civilización prospere.",
            ]
            speeches = [f"¡A construir {bname}!", "Manos a la obra por el pueblo.", ""]
        # 6. Materiales bajos o dinero bajo -> trabajar
        elif n.wealth < 26 or (has_open_building and civ_materials < 16 and random.random() < 0.5):
            action, zone = "work", "market"
            thoughts = [
                "Necesitamos más madera y piedra en el taller para seguir creciendo.",
                f"Con mi origen ({being.circumstances.origin.lower()}), sé el valor del trabajo constante.",
            ]
            speeches = ["Voy al taller a reunir materiales.", ""]
        elif n.social < 42:
            action, zone = "socialize", "plaza"
            thoughts = [
                "Llevo demasiado tiempo en silencio; quiero charlar en la plaza.",
                "Me pregunto cómo se sienten los demás hoy.",
            ]
            speeches = ["¡Hola a todos en la plaza!", ""]
        elif n.mood < 46:
            action, zone = "explore", "forest"
            thoughts = [
                "Necesito respirar aire puro junto al lago y despejar la mente.",
                "El bosque siempre me devuelve la calma.",
            ]
            speeches = ["Voy al bosque a despejarme un poco.", ""]
        else:
            weights: List[tuple[str, str, float]] = [
                ("farm", "farm", 1.3),
                ("study", "library", 1.25),
                ("work", "market", 1.15),
                ("socialize", "plaza", 1.1),
                ("explore", "forest", 1.0),
                ("eat", "tavern", 0.7),
            ]
            if has_open_building and civ_materials >= 12:
                weights.append(("build", "plaza", 1.5))
            if any(k in p for k in ("curios", "filosóf", "seren", "metódic")) or "erudit" in o:
                weights.append(("study", "library", 2.2))
            if any(k in p for k in ("ambicios", "pragmát", "trabajad")) or "comerciante" in o:
                weights.append(("work", "market", 1.8))
                if has_open_building:
                    weights.append(("build", "plaza", 1.6))
            if any(k in p for k in ("soñador", "poétic", "intuitiv")) or "tormenta" in o:
                weights.append(("explore", "forest", 1.9))
            if "agricultor" in o or "humilde" in o:
                weights.append(("farm", "farm", 2.0))
            if any(k in p for k in ("alegr", "hablador", "empátic", "carismát")):
                weights.append(("socialize", "plaza", 1.8))

            total = sum(w for _, _, w in weights)
            pick = random.uniform(0, total)
            acc = 0.0
            action, zone = "wander", "plaza"
            for a, z, w in weights:
                acc += w
                if pick <= acc:
                    action, zone = a, z
                    break

            thoughts_by_action = {
                "farm": [
                    "Si cuidamos bien los cultivos, nunca pasaremos hambre.",
                    "Me reconforta sentir la tierra húmeda en los campos.",
                ],
                "build": [
                    "Cada piedra que colocamos acerca a nuestra aldea a una nueva era.",
                    "Quiero dejar algo duradero para quienes vengan después.",
                ],
                "study": [
                    f"Quizá en la biblioteca descubra algo útil para {civilization.name if civilization else 'todos'}.",
                    "El conocimiento es la mejor herramienta contra el hambre y la enfermedad.",
                ],
                "work": [
                    "Hoy siento impulso para reunir materiales en el taller.",
                    "Paso a paso construimos un futuro más seguro.",
                ],
                "explore": [
                    "El bosque guarda hierbas y secretos que pocos notan.",
                    "Me gusta observar cómo cambia la luz sobre el lago.",
                ],
                "socialize": [
                    "Compartir el día con otros hace que este pueblo se sienta unido.",
                    "Quiero saber cómo están llevando esta etapa los demás.",
                ],
                "eat": [
                    "Me apetece pasar por la taberna y compartir una comida caliente.",
                ],
                "wander": [
                    "Camino sin prisa, sintiendo el pulso de nuestra civilización.",
                ],
            }
            thoughts = thoughts_by_action.get(action, ["Observo lo que ocurre a mi alrededor."])
            speeches = [
                f"Voy rumbo a {ZONES_BY_ID[zone].name}.",
                "",
                "",
            ]
            if nearby_beings and random.random() < 0.45:
                speeches.append(f"¡Qué bueno verte por aquí, {nearby_beings[0]}!")

        return {
            "action": action,
            "target_zone": zone,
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
            "Devuelve EXCLUSIVAMENTE un JSON válido con este formato:\n"
            '{"reply":"tu respuesta directa al usuario (1 a 3 frases naturales)","thought":"lo que piensas en secreto tras oírlo (1 frase corta)","mood_delta": número entre -6 y 10}'
        )

        messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
        for msg in being.chat_history[-6:]:
            role = "user" if msg.role == "user" else "assistant"
            messages.append({"role": role, "content": msg.text})
        messages.append({"role": "user", "content": user_message})

        raw = await self._chat_completion(messages=messages, temperature=0.82, max_tokens=280)
        if raw:
            parsed = _extract_json_object(raw)
            if parsed and parsed.get("reply"):
                try:
                    delta = float(parsed.get("mood_delta", 4.0))
                except Exception:
                    delta = 4.0
                delta = max(-8.0, min(12.0, delta))
                return {
                    "reply": _clip(parsed["reply"], 360),
                    "thought": _clip(parsed.get("thought") or "Me hace pensar lo que me dijo el Observador.", 130),
                    "mood_delta": delta,
                    "ai_source": f"{self.provider}:{self._effective_model()}",
                }
            return {
                "reply": _clip(raw, 360),
                "thought": "Siento que alguien desde arriba realmente me escucha.",
                "mood_delta": 4.0,
                "ai_source": f"{self.provider}:{self._effective_model()}",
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
    # 4. Síntesis de investigación en Internet -> Invención
    # ------------------------------------------------------------------
    async def synthesize_invention(
        self,
        being: Being,
        topic: str,
        research_result: Dict[str, Any],
        civ: CivilizationState,
    ) -> Dict[str, Any]:
        title = str(research_result.get("title") or topic)
        summary = str(research_result.get("summary") or "")

        system_prompt = (
            "Eres un habitante investigador de la civilización 2D 'Vida IA 2D' que acaba de consultar conocimiento real "
            "del exterior (Internet/Wikipedia) y quiere convertirlo en una invención o avance práctico para su pueblo. "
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
    ) -> Dict[str, Any]:
        rules_json = civ.world_rules.model_dump()

        system_prompt = (
            "Eres un habitante sabio de 'Vida IA 2D' que ha logrado leer un fragmento del 'Libro del Universo' "
            "(el código fuente que gobierna tu mundo). Puedes proponer UNA mejora concreta y segura.\n"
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
            f"Archivo leído: {target_file}\n"
            f"Fragmento del código fuente:\n```\n{code_excerpt[:1800]}\n```\n"
            "Propón una mejora útil, equilibrada y segura."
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
    ) -> Dict[str, Any]:
        wr = civ.world_rules
        # Elegir mejora inteligente según el cuello de botella actual de la civilización
        if civ.food < 45.0 and wr.food_yield_mult < 2.2:
            new_val = round(min(2.2, wr.food_yield_mult + 0.25), 2)
            return {
                "title": "Fertilidad mejorada en los campos de Alba",
                "rationale": f"Tras leer {target_file}, detecté que nuestras reservas de comida ({civ.food:.0f}) son ajustadas; optimizar el rendimiento agrícola evitará hambrunas.",
                "proposed_change_type": "world_rule",
                "rule_patch": {"food_yield_mult": new_val},
                "code_snippet": f"# Ajuste seguro en world_rules\nworld_rules.food_yield_mult = {new_val}",
                "ai_source": "fallback",
            }
        if len(civ.deceased) > 0 or wr.sickness_chance_mult > 0.75:
            new_heal = round(min(2.2, wr.heal_rate_mult + 0.25), 2)
            new_sick = round(max(0.6, wr.sickness_chance_mult - 0.15), 2)
            return {
                "title": "Protocolo de salud y resistencia comunitaria",
                "rationale": f"Al estudiar {target_file}, propongo fortalecer la recuperación médica y reducir la probabilidad de brotes para proteger la vida.",
                "proposed_change_type": "world_rule",
                "rule_patch": {"heal_rate_mult": new_heal, "sickness_chance_mult": new_sick},
                "code_snippet": f"# Ajuste seguro en world_rules\nworld_rules.heal_rate_mult = {new_heal}\nworld_rules.sickness_chance_mult = {new_sick}",
                "ai_source": "fallback",
            }
        if civ.science < 60.0 and wr.science_rate_mult < 2.2:
            new_sci = round(min(2.2, wr.science_rate_mult + 0.25), 2)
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
            return {
                "title": "Técnicas modulares de construcción",
                "rationale": f"Tras analizar {target_file}, propongo mejorar la eficiencia constructiva para completar obras con menos desgaste.",
                "proposed_change_type": "world_rule",
                "rule_patch": {"build_speed_mult": new_bld},
                "code_snippet": f"# Ajuste seguro en world_rules\nworld_rules.build_speed_mult = {new_bld}",
                "ai_source": "fallback",
            }
        return {
            "title": "Optimización visual de indicadores del terrario",
            "rationale": f"Sugiero una pequeña mejora de claridad en {target_file} para destacar el progreso de nuestra civilización.",
            "proposed_change_type": "code_patch",
            "rule_patch": {},
            "code_snippet": "# Sugerencia para revisión humana:\n# Mostrar un aura dorada breve cuando se completa un descubrimiento.",
            "ai_source": "fallback",
        }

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
            "`api.add_food(x)`, `api.add_materials(x)`, `api.add_science(x)`, `api.heal_all(x)`, `api.boost_mood(x)`, `api.announce(texto)`.\n"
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
