"""Investigación autónoma en Internet y lectura segura del Libro del Universo (código fuente)."""

from __future__ import annotations

import random
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple
from urllib.parse import quote

import httpx

from .models import CodeProposal

ALLOWLISTED_WORLD_FILES: List[str] = [
    "backend/simulation.py",
    "backend/models.py",
    "frontend/renderer.js",
]

RESEARCH_TOPIC_POOL: List[str] = [
    "Rotación de cultivos",
    "Riego por goteo",
    "Medicina herbaria",
    "Conservación de alimentos",
    "Molino de viento",
    "Astronomía antigua",
    "Arquitectura bioclimática",
    "Compostaje agrícola",
    "Destilación de agua",
    "Higiene y salud pública",
    "Escritura cuneiforme",
    "Calendario solar",
]


def _clean_text(text: str, max_len: int = 480) -> str:
    s = re.sub(r"<[^>]+>", "", str(text or ""))
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > max_len:
        return s[: max_len - 1].rstrip() + "…"
    return s


async def web_research(topic: str) -> Dict[str, Any]:
    """Busca conocimiento real en Wikipedia (ES) con fallback a DuckDuckGo Instant Answer."""
    query = (topic or "").strip() or random.choice(RESEARCH_TOPIC_POOL)
    headers = {
        "User-Agent": "VidaIA2D/1.0 (Simulador educativo local; contacto: localhost)",
        "Accept": "application/json",
    }

    async with httpx.AsyncClient(timeout=8.0, headers=headers, follow_redirects=True) as client:
        # 1. Intentar Wikipedia en español
        try:
            search_resp = await client.get(
                "https://es.wikipedia.org/w/api.php",
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": query,
                    "format": "json",
                    "srlimit": 2,
                    "utf8": 1,
                },
            )
            if search_resp.status_code == 200:
                data = search_resp.json()
                hits = data.get("query", {}).get("search", [])
                if hits:
                    title = str(hits[0].get("title", "")).strip()
                    snippet = _clean_text(hits[0].get("snippet", ""), 320)
                    if title:
                        sum_url = f"https://es.wikipedia.org/api/rest_v1/page/summary/{quote(title.replace(' ', '_'))}"
                        sum_resp = await client.get(sum_url)
                        if sum_resp.status_code == 200:
                            sdata = sum_resp.json()
                            extract = _clean_text(sdata.get("extract") or snippet, 520)
                            page_url = (
                                sdata.get("content_urls", {}).get("desktop", {}).get("page")
                                or f"https://es.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}"
                            )
                            if extract:
                                return {
                                    "ok": True,
                                    "title": title,
                                    "summary": extract,
                                    "url": str(page_url),
                                }
                        if snippet:
                            return {
                                "ok": True,
                                "title": title,
                                "summary": snippet,
                                "url": f"https://es.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}",
                            }
        except Exception:
            pass

        # 2. Fallback a DuckDuckGo Instant Answer API
        try:
            ddg_resp = await client.get(
                "https://api.duckduckgo.com/",
                params={"q": query, "format": "json", "no_html": 1, "skip_disambig": 1},
            )
            if ddg_resp.status_code == 200:
                ddg = ddg_resp.json()
                abstract = _clean_text(ddg.get("AbstractText") or "", 480)
                if not abstract:
                    related = ddg.get("RelatedTopics") or []
                    for item in related:
                        if isinstance(item, dict) and item.get("Text"):
                            abstract = _clean_text(item["Text"], 480)
                            break
                if abstract:
                    return {
                        "ok": True,
                        "title": str(ddg.get("Heading") or query),
                        "summary": abstract,
                        "url": str(ddg.get("AbstractURL") or f"https://duckduckgo.com/?q={quote(query)}"),
                    }
        except Exception:
            pass

    return {
        "ok": False,
        "title": query,
        "summary": f"No se pudo conectar a internet en este momento; reflexión local sobre «{query}» basada en la biblioteca de la aldea.",
        "url": "",
    }


def read_world_source_excerpt(project_root: Path, max_chars: int = 2500) -> Tuple[str, str]:
    """Lee un fragmento acotado y seguro de un archivo permitido del universo."""
    root_resolved = project_root.resolve()
    available: List[Tuple[str, Path]] = []

    for rel in ALLOWLISTED_WORLD_FILES:
        candidate = (root_resolved / rel).resolve()
        try:
            candidate.relative_to(root_resolved)
        except ValueError:
            continue
        if candidate.is_file():
            available.append((rel, candidate))

    if not available:
        return "backend/simulation.py", "# No se encontraron archivos fuente disponibles."

    # Priorizar ligeramente simulation.py y models.py donde viven las leyes del mundo
    rel_path, file_path = random.choice(available)
    try:
        content = file_path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return rel_path, "# Error al leer el archivo del universo."

    if len(content) <= max_chars:
        return rel_path, content

    # Elegir un bloque significativo (evitando leer solo imports iniciales)
    start_max = max(0, len(content) - max_chars)
    anchor_keywords = ["def _update_needs_and_civ", "class WorldRules", "class CivilizationState", "function draw"]
    start_idx = -1
    for kw in anchor_keywords:
        pos = content.find(kw)
        if pos != -1:
            start_idx = max(0, pos - 120)
            break
    if start_idx == -1:
        start_idx = random.randint(0, start_max)

    excerpt = content[start_idx : start_idx + max_chars]
    return rel_path, excerpt


def save_proposal_file(project_root: Path, proposal: CodeProposal) -> Path:
    """Guarda una propuesta revisada en proposals/{proposal.id}.md."""
    proposals_dir = project_root.resolve() / "proposals"
    proposals_dir.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "", proposal.id) or "proposal"
    target = proposals_dir / f"{safe_id}.md"

    rule_lines = (
        "\n".join(f"- `{k}`: `{v}`" for k, v in proposal.rule_patch.items())
        if proposal.rule_patch
        else "_Ninguno_"
    )
    snippet_block = (
        f"```python\n{proposal.code_snippet}\n```"
        if proposal.code_snippet
        else "_Sin fragmento de código adicional_"
    )
    verdict = "APROBADA" if proposal.ai_review.approved else "RECHAZADA"

    md = (
        f"# Propuesta `{proposal.id}` — {proposal.title}\n\n"
        f"- **Autor:** {proposal.author}\n"
        f"- **Fecha:** {proposal.time}\n"
        f"- **Archivo objetivo:** `{proposal.target_file}`\n"
        f"- **Tipo de cambio:** `{proposal.proposed_change_type}`\n"
        f"- **Estado:** `{proposal.status}`\n"
        f"- **Aplicada en:** {proposal.applied_at or 'Pendiente / No aplicada'}\n\n"
        f"## Fundamentación\n{proposal.rationale}\n\n"
        f"## Ajuste de Leyes del Mundo (`world_rules`)\n{rule_lines}\n\n"
        f"## Fragmento Propuesto\n{snippet_block}\n\n"
        f"## Veredicto del Guardián IA\n"
        f"- **Resultado:** {verdict}\n"
        f"- **Segura (`safe`):** {proposal.ai_review.safe}\n"
        f"- **Correcta (`correct`):** {proposal.ai_review.correct}\n"
        f"- **Nivel de riesgo:** `{proposal.ai_review.risk_level}`\n"
        f"- **Motivo:** {proposal.ai_review.reason}\n"
    )
    target.write_text(md, encoding="utf-8")
    return target
