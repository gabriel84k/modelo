# Vida IA 2D — Contrato de Arquitectura

## Estructura
- `backend/models.py`: Modelos Pydantic, zonas del mundo y catálogo de circunstancias de nacimiento.
- `backend/ai_client.py`: Cliente async OpenAI-compatible para LM Studio (`http://localhost:1234/v1`), Ollama (`http://localhost:11434/v1`), APIs de internet (OpenAI, Groq, Gemini OpenAI-compat, OpenRouter) y modo autónomo fallback.
- `backend/simulation.py`: Motor de simulación 2D en tiempo real, necesidades, movimiento, toma de decisiones IA, diálogos entre muñequitos, memoria, relaciones y chat directo con el usuario.
- `backend/main.py`: Servidor FastAPI, WebSocket `/ws`, endpoints REST y archivos estáticos en `frontend/`.
- `frontend/index.html`, `frontend/styles.css`, `frontend/renderer.js`, `frontend/app.js`: Terrario 2D interactivo en HTML5 Canvas para un solo usuario.

## Mundo y Zonas (`1200 x 800`)
- `plaza`: Plaza Central (`x: 600, y: 400, w: 220, h: 170`, type `social`)
- `homes`: Cabañas (`x: 220, y: 210, w: 240, h: 180`, type `rest`)
- `market`: Mercado y Taller (`x: 960, y: 220, w: 230, h: 180`, type `work`)
- `tavern`: Café y Taberna (`x: 240, y: 600, w: 230, h: 160`, type `food`)
- `forest`: Bosque y Lago (`x: 960, y: 600, w: 250, h: 180`, type `nature`)
- `library`: Biblioteca (`x: 600, y: 140, w: 200, h: 130`, type `knowledge`)

## Endpoints REST y WebSocket
- `WS /ws`: Envía snapshots JSON del mundo periódicamente (~8 Hz).
- `GET /api/world`: Snapshot completo del mundo.
- `POST /api/sim/control`: `{"paused": bool?, "speed": float?}`.
- `POST /api/beings`: Crea un muñequito con circunstancias opcionales `{name?, origin?, birthplace?, personality?, ambition?, starting_story?}`.
- `POST /api/beings/{being_id}/talk`: `{"message": str}` -> `{"reply": str, "thought": str, "being": Being, "ai_source": str}`.
- `POST /api/world/event`: `{"event_type": "rain"|"sunny"|"festival"|"storm"|"abundance"|"custom", "description": str?}`.
- `POST /api/world/reset`: Reinicia el mundo con nuevos muñequitos.
- `POST /api/world/save`: Guarda el estado en `world_state.json`.
- `GET /api/ai/config`: Retorna configuración actual (sin exponer la API key).
- `POST /api/ai/config`: Actualiza `{provider, base_url, api_key?, model}`.
- `POST /api/ai/test`: Prueba conexión `{base_url?, api_key?, model?}` -> `{"ok": bool, "models": [str], "message": str}`.

## Campos clave de `WorldSnapshot`
`day`, `hour`, `time_str`, `weather`, `paused`, `speed`, `world_width`, `world_height`, `zones`, `beings`, `feed`, `ai_config`.

## Campos clave de `Being`
`id`, `name`, `age_days`, `life_stage`, `color`, `hair_color`, `x`, `y`, `target_x`, `target_y`, `zone`, `circumstances` (`origin`, `birthplace`, `personality`, `ambition`, `starting_story`), `needs` (`hunger`, `energy`, `mood`, `social`, `wealth`), `current_action`, `action_label`, `thought`, `speech`, `speech_ttl`, `ai_thinking`, `ai_source`, `memories` (`[{time, text, kind}]`), `relationships` (`{id: {name, affinity, note}}`), `chat_history` (`[{role, text, time}]`).
