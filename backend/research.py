"""Investigación autónoma en Internet y lectura segura del Libro del Universo (código fuente)."""

from __future__ import annotations

import asyncio
import html
import ipaddress
import os
import random
import re
import socket
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Callable, Coroutine, Dict, List, Optional, Tuple
from urllib.parse import quote, urljoin, urlparse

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
    "Acueducto romano",
    "Energía hidráulica",
    "Permacultura",
    "Invernadero solar",
    "Metalurgia y forja",
    "Óptica y telescopios",
    "Urbanismo sostenible",
    "Teoría musical y armonía",
    "Imprenta de tipos móviles",
    "Cooperativismo y economía local",
    "Ecología de bosques",
    "Reloj de sol y cronometría",
]

_BLOCK_OR_ERROR_MARKERS = (
    "just a moment",
    "verify you are human",
    "access denied",
    "403 forbidden",
    "404 not found",
    "page not found",
    "página no encontrada",
    "pagina no encontrada",
    "enable javascript",
    "attention required",
    "cloudflare",
    "captcha",
)

_COOKIE_NOISE_MARKERS = (
    "política de cookies",
    "politica de cookies",
    "cookie policy",
    "accept all cookies",
    "aceptar todas las cookies",
    "we use cookies",
    "utilizamos cookies",
    "privacy policy",
)


def _clean_text(text: str, max_len: int = 480) -> str:
    s = html.unescape(str(text or ""))
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > max_len:
        return s[: max_len - 1].rstrip() + "…"
    return s


def _domain_label(url: str) -> str:
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return "Web"
    if host.startswith("www."):
        host = host[4:]
    if "wikipedia.org" in host:
        return "Wikipedia"
    return host or "Web"


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return not (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


_STOPWORDS = {
    "de", "la", "el", "en", "y", "o", "a", "por", "para", "del", "los", "las",
    "un", "una", "con", "sin", "sobre", "al", "the", "of", "and", "for", "in", "to",
}


def _extract_keywords(text: str) -> List[str]:
    norm = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode("ascii").lower()
    tokens = re.findall(r"[a-z0-9]{3,}", norm)
    return [t for t in tokens if t not in _STOPWORDS]


def _has_proxy_configured() -> bool:
    return any(
        os.getenv(k)
        for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy")
    )


async def _is_safe_public_url(url: str) -> bool:
    """Valida que la URL sea http/https y no apunte a direcciones privadas o locales."""
    try:
        parsed = urlparse(url)
    except Exception:
        return False

    if parsed.scheme.lower() not in ("http", "https"):
        return False

    host = (parsed.hostname or "").strip().lower()
    if not host:
        return False
    if host in ("localhost", "0.0.0.0") or host.endswith((".local", ".internal", ".localhost", ".lan", ".home")):
        return False

    # Si es literal IP, validarlo directamente
    try:
        ipaddress.ip_address(host)
        return _is_public_ip(host)
    except ValueError:
        pass

    # Exigir un dominio con al menos un punto (descarta hostnames internos como 'redis' o 'backend')
    if "." not in host:
        return False

    # Resolver DNS sin bloquear el event loop para descartar IPs privadas
    try:
        loop = asyncio.get_running_loop()
        infos = await asyncio.wait_for(
            loop.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM),
            timeout=3.0,
        )
        if not infos:
            return _has_proxy_configured()
        for info in infos:
            addr = info[4][0]
            if not _is_public_ip(addr):
                return False
        return True
    except (socket.gaierror, OSError):
        # Si hay proxy HTTP/HTTPS configurado, la resolución DNS ocurre en el proxy
        return _has_proxy_configured()
    except Exception:
        return False


def _looks_like_error_or_block(title: str, text: str) -> bool:
    sample = f"{title} {text[:320]}".lower()
    return any(marker in sample for marker in _BLOCK_OR_ERROR_MARKERS)


def _extract_html_title_and_summary(raw_html: str, fallback_title: str) -> Optional[Tuple[str, str]]:
    snippet_html = raw_html[:350_000]

    # Título desde og:title, <title> o <h1>
    title = ""
    og_title = re.search(
        r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']',
        snippet_html,
        flags=re.IGNORECASE,
    )
    if og_title:
        title = _clean_text(og_title.group(1), 120)
    if not title:
        t_match = re.search(r"<title[^>]*>(.*?)</title>", snippet_html, flags=re.IGNORECASE | re.DOTALL)
        if t_match:
            title = _clean_text(t_match.group(1), 120)
    if not title:
        h1_match = re.search(r"<h1[^>]*>(.*?)</h1>", snippet_html, flags=re.IGNORECASE | re.DOTALL)
        if h1_match:
            title = _clean_text(h1_match.group(1), 120)
    if not title:
        title = fallback_title

    # Meta description como respaldo informativo
    meta_desc = ""
    for pat in (
        r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']description["\']',
        r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']',
    ):
        m = re.search(pat, snippet_html, flags=re.IGNORECASE)
        if m:
            cand = _clean_text(m.group(1), 360)
            if len(cand) >= 40:
                meta_desc = cand
                break

    # Eliminar bloques no informativos
    cleaned = re.sub(r"<!--.*?-->", " ", snippet_html, flags=re.DOTALL)
    for tag in ("script", "style", "noscript", "svg", "iframe", "nav", "footer", "header", "aside"):
        cleaned = re.sub(
            rf"<{tag}\b[^>]*>.*?</{tag}>",
            " ",
            cleaned,
            flags=re.IGNORECASE | re.DOTALL,
        )

    paragraphs: List[str] = []
    for p_html in re.findall(r"<p\b[^>]*>(.*?)</p>", cleaned, flags=re.IGNORECASE | re.DOTALL):
        p_text = _clean_text(p_html, 420)
        if len(p_text) < 45:
            continue
        p_low = p_text.lower()
        if any(noise in p_low for noise in _COOKIE_NOISE_MARKERS):
            continue
        paragraphs.append(p_text)
        if sum(len(x) for x in paragraphs) >= 560:
            break

    combined = " ".join(paragraphs)
    if meta_desc and len(combined) < 160:
        combined = f"{meta_desc} {combined}".strip() if combined else meta_desc

    summary = _clean_text(combined, 520)
    if len(summary) < 90:
        return None
    if _looks_like_error_or_block(title, summary):
        return None
    return title, summary


def _extract_json_title_and_summary(resp: httpx.Response, fallback_title: str) -> Optional[Tuple[str, str]]:
    try:
        data = resp.json()
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    title = _clean_text(
        data.get("title") or data.get("name") or data.get("heading") or fallback_title,
        120,
    )
    parts: List[str] = []
    for key in ("extract", "summary", "abstract", "description", "text", "content"):
        val = data.get(key)
        if isinstance(val, str) and len(val.strip()) >= 30:
            parts.append(_clean_text(val, 420))
    summary = _clean_text(" ".join(parts), 520)
    if len(summary) < 80 or _looks_like_error_or_block(title, summary):
        return None
    return title, summary


async def _safe_get_with_redirects(
    client: httpx.AsyncClient,
    url: str,
    max_redirects: int = 4,
) -> Optional[httpx.Response]:
    """Ejecuta GET siguiendo redirecciones manualmente tras validar cada destino."""
    current = url
    for _ in range(max_redirects + 1):
        if not await _is_safe_public_url(current):
            return None
        try:
            resp = await client.get(current, follow_redirects=False)
        except Exception:
            return None
        if resp.status_code in (301, 302, 303, 307, 308):
            loc = resp.headers.get("location")
            if not loc:
                return None
            current = urljoin(current, loc)
            continue
        return resp
    return None


async def fetch_web_page(
    client: httpx.AsyncClient,
    url: str,
    fallback_title: str,
    source_name: str = "",
) -> Optional[Dict[str, Any]]:
    """Consume una página web pública sugerida por la IA y extrae título + resumen."""
    resp = await _safe_get_with_redirects(client, url)
    if resp is None or not (200 <= resp.status_code < 300):
        return None

    final_url = str(resp.url)
    ctype = (resp.headers.get("content-type") or "").lower()

    extracted: Optional[Tuple[str, str]] = None
    if "application/json" in ctype:
        extracted = _extract_json_title_and_summary(resp, fallback_title)
    elif "text/plain" in ctype:
        txt = _clean_text(resp.text[:80_000], 520)
        if len(txt) >= 90 and not _looks_like_error_or_block(fallback_title, txt):
            extracted = (fallback_title, txt)
    elif "html" in ctype or "xml" in ctype or not ctype:
        extracted = _extract_html_title_and_summary(resp.text, fallback_title)

    if not extracted:
        return None

    title, summary = extracted
    label = source_name.strip() if source_name.strip() else _domain_label(final_url)
    return {
        "ok": True,
        "title": title or fallback_title,
        "summary": summary,
        "url": final_url,
        "source_name": f"{label} (IA)",
        "source_origin": "ai",
    }


def _reconstruct_openalex_abstract(inv_idx: Any) -> str:
    if not isinstance(inv_idx, dict) or not inv_idx:
        return ""
    pos_words: List[Tuple[int, str]] = []
    for word, positions in inv_idx.items():
        if isinstance(word, str) and isinstance(positions, list):
            for p in positions:
                if isinstance(p, int):
                    pos_words.append((p, word))
    if not pos_words:
        return ""
    pos_words.sort(key=lambda item: item[0])
    return _clean_text(" ".join(w for _, w in pos_words[:120]), 520)


async def _search_openalex(client: httpx.AsyncClient, query: str) -> Optional[Dict[str, Any]]:
    try:
        resp = await client.get(
            "https://api.openalex.org/works",
            params={"search": query, "per-page": 4},
        )
        if resp.status_code != 200:
            return None
        works = resp.json().get("results") or []
        for work in works:
            if not isinstance(work, dict):
                continue
            title = _clean_text(work.get("display_name") or work.get("title") or "", 120)
            abstract = _reconstruct_openalex_abstract(work.get("abstract_inverted_index"))
            if not title or len(abstract) < 60:
                continue
            primary_loc = work.get("primary_location") or {}
            url = (
                (primary_loc.get("landing_page_url") if isinstance(primary_loc, dict) else None)
                or work.get("doi")
                or work.get("id")
                or ""
            )
            if not url or "wikipedia.org" in str(url).lower():
                continue
            return {
                "ok": True,
                "title": title,
                "summary": abstract,
                "url": str(url),
                "source_name": "OpenAlex",
                "source_origin": "fallback",
            }
    except Exception:
        pass
    return None


async def _search_internet_archive(client: httpx.AsyncClient, query: str) -> Optional[Dict[str, Any]]:
    try:
        resp = await client.get(
            "https://archive.org/advancedsearch.php",
            params={
                "q": f"{query} AND mediatype:(texts)",
                "fl[]": ["identifier", "title", "description", "subject"],
                "rows": 4,
                "page": 1,
                "output": "json",
            },
        )
        if resp.status_code != 200:
            return None
        docs = resp.json().get("response", {}).get("docs") or []
        for doc in docs:
            if not isinstance(doc, dict):
                continue
            identifier = str(doc.get("identifier") or "").strip()
            raw_title = doc.get("title")
            if isinstance(raw_title, list):
                raw_title = raw_title[0] if raw_title else ""
            title = _clean_text(raw_title or "", 120)
            raw_desc = doc.get("description")
            if isinstance(raw_desc, list):
                raw_desc = " ".join(str(x) for x in raw_desc if x)
            summary = _clean_text(raw_desc or "", 520)
            if identifier and title and len(summary) >= 60:
                return {
                    "ok": True,
                    "title": title,
                    "summary": summary,
                    "url": f"https://archive.org/details/{quote(identifier)}",
                    "source_name": "Internet Archive",
                    "source_origin": "fallback",
                }
    except Exception:
        pass
    return None


async def _search_arxiv(client: httpx.AsyncClient, query: str) -> Optional[Dict[str, Any]]:
    try:
        terms = _extract_keywords(query)
        if not terms:
            return None
        arxiv_q = " AND ".join(f'all:"{t}"' for t in terms[:3])
        resp = await client.get(
            "https://export.arxiv.org/api/query",
            params={"search_query": arxiv_q, "start": 0, "max_results": 3},
        )
        if resp.status_code != 200 or not resp.text:
            return None
        root = ET.fromstring(resp.text)
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        for entry in root.findall("atom:entry", ns):
            title = _clean_text(entry.findtext("atom:title", default="", namespaces=ns), 120)
            summary = _clean_text(entry.findtext("atom:summary", default="", namespaces=ns), 520)
            url = (entry.findtext("atom:id", default="", namespaces=ns) or "").strip()
            if title and len(summary) >= 60 and url.startswith("http"):
                return {
                    "ok": True,
                    "title": title,
                    "summary": summary,
                    "url": url,
                    "source_name": "arXiv",
                    "source_origin": "fallback",
                }
    except Exception:
        pass
    return None


async def _search_openlibrary(client: httpx.AsyncClient, query: str) -> Optional[Dict[str, Any]]:
    try:
        resp = await client.get(
            "https://openlibrary.org/search.json",
            params={"q": query, "limit": 4},
        )
        if resp.status_code != 200:
            return None
        docs = resp.json().get("docs") or []
        for doc in docs:
            if not isinstance(doc, dict):
                continue
            key = str(doc.get("key") or "").strip()
            title = _clean_text(doc.get("title") or "", 120)
            first_sent = doc.get("first_sentence")
            if isinstance(first_sent, list):
                first_sent = " ".join(str(x) for x in first_sent if x)
            elif isinstance(first_sent, dict):
                first_sent = first_sent.get("value") or ""
            subjects = doc.get("subject") or []
            subj_str = ", ".join(str(s) for s in subjects[:6]) if isinstance(subjects, list) else ""
            authors = doc.get("author_name") or []
            author_str = ", ".join(str(a) for a in authors[:2]) if isinstance(authors, list) else ""

            parts: List[str] = []
            if first_sent:
                parts.append(str(first_sent))
            if author_str:
                parts.append(f"Obra de {author_str}.")
            if subj_str:
                parts.append(f"Temas tratados: {subj_str}.")

            summary = _clean_text(" ".join(parts), 520)
            if key and title and len(summary) >= 55:
                return {
                    "ok": True,
                    "title": title,
                    "summary": summary,
                    "url": f"https://openlibrary.org{key}",
                    "source_name": "Open Library",
                    "source_origin": "fallback",
                }
    except Exception:
        pass
    return None


async def _search_duckduckgo(client: httpx.AsyncClient, query: str) -> Optional[Dict[str, Any]]:
    try:
        ddg_resp = await client.get(
            "https://api.duckduckgo.com/",
            params={"q": query, "format": "json", "no_html": 1, "skip_disambig": 1},
        )
        if ddg_resp.status_code != 200:
            return None
        ddg = ddg_resp.json()
        abstract = _clean_text(ddg.get("AbstractText") or "", 480)
        url = str(ddg.get("AbstractURL") or "").strip()
        source = str(ddg.get("AbstractSource") or "").strip()

        if not abstract:
            related = ddg.get("RelatedTopics") or []
            for item in related:
                if isinstance(item, dict) and item.get("Text"):
                    abstract = _clean_text(item["Text"], 480)
                    url = str(item.get("FirstURL") or url or "").strip()
                    break

        # Evitar que DuckDuckGo devuelva Wikipedia en la fase de fuentes alternativas
        if abstract and "wikipedia.org" not in url.lower() and "wikipedia" not in source.lower():
            final_url = url or f"https://duckduckgo.com/?q={quote(query)}"
            return {
                "ok": True,
                "title": str(ddg.get("Heading") or query),
                "summary": abstract,
                "url": final_url,
                "source_name": source or "DuckDuckGo",
                "source_origin": "fallback",
            }
    except Exception:
        pass
    return None


async def _search_wikipedia_es(client: httpx.AsyncClient, query: str) -> Optional[Dict[str, Any]]:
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
        if search_resp.status_code != 200:
            return None
        data = search_resp.json()
        hits = data.get("query", {}).get("search", [])
        if not hits:
            return None
        title = str(hits[0].get("title", "")).strip()
        snippet = _clean_text(hits[0].get("snippet", ""), 320)
        if not title:
            return None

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
                    "source_name": "Wikipedia (respaldo)",
                    "source_origin": "fallback",
                }
        if snippet:
            return {
                "ok": True,
                "title": title,
                "summary": snippet,
                "url": f"https://es.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}",
                "source_name": "Wikipedia (respaldo)",
                "source_origin": "fallback",
            }
    except Exception:
        pass
    return None


async def web_research(
    topic: str,
    preferred_urls: Optional[List[str]] = None,
    preferred_source_name: str = "",
    search_query: str = "",
) -> Dict[str, Any]:
    """Consume primero la página sugerida por la IA; si no responde, busca en otras fuentes públicas."""
    query = (topic or "").strip() or random.choice(RESEARCH_TOPIC_POOL)
    effective_query = (search_query or query).strip()
    headers = {
        "User-Agent": "VidaIA2D/1.1 (Simulador educativo local; contacto: localhost)",
        "Accept": "text/html,application/xhtml+xml,application/json,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
    }

    async with httpx.AsyncClient(timeout=8.0, headers=headers, follow_redirects=True) as client:
        # 1. Intentar consumir primero las páginas sugeridas por la IA
        if preferred_urls:
            for idx, url in enumerate(preferred_urls[:3]):
                hint_name = preferred_source_name if idx == 0 else ""
                page_res = await fetch_web_page(client, url, fallback_title=query, source_name=hint_name)
                if page_res and page_res.get("ok"):
                    return page_res

        # 2. Si la IA no respondió o sus páginas no respondieron, buscar en otras fuentes variadas (no Wikipedia primero)
        other_sources: List[Callable[[httpx.AsyncClient, str], Coroutine[Any, Any, Optional[Dict[str, Any]]]]] = [
            _search_openalex,
            _search_internet_archive,
            _search_openlibrary,
            _search_duckduckgo,
            _search_arxiv,
        ]
        random.shuffle(other_sources)

        for search_fn in other_sources:
            res = await search_fn(client, effective_query)
            if res and res.get("ok"):
                return res

        # 3. Último recurso si ninguna otra fuente respondió: Wikipedia (ES)
        wiki_res = await _search_wikipedia_es(client, query)
        if wiki_res and wiki_res.get("ok"):
            return wiki_res

    return {
        "ok": False,
        "title": query,
        "summary": f"No se pudo conectar a internet en este momento; reflexión local sobre «{query}» basada en la biblioteca de la aldea.",
        "url": "",
        "source_name": "Biblioteca local",
        "source_origin": "local",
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
