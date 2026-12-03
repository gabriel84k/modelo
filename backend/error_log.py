"""Bitácora persistente de errores (backend, IA, simulación, investigación y frontend)."""

from __future__ import annotations

import json
import os
import traceback
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ERROR_LOG_FILE = Path(os.getenv("ERROR_LOG_FILE", str(PROJECT_ROOT / "logs" / "errors.jsonl")))


class ErrorJournal:
    """Registra errores en memoria y en disco (JSONL) para revisión y auditoría 24/7."""

    def __init__(self, log_file: Optional[Path] = None, max_entries: int = 250) -> None:
        self.log_file = log_file or DEFAULT_ERROR_LOG_FILE
        self.max_entries = max_entries
        self._entries: List[Dict[str, Any]] = []
        self._load_existing()

    def _load_existing(self) -> None:
        if not self.log_file.exists():
            return
        try:
            lines = self.log_file.read_text(encoding="utf-8").splitlines()
            loaded: List[Dict[str, Any]] = []
            for line in lines[-self.max_entries :]:
                line = line.strip()
                if not line:
                    continue
                try:
                    loaded.append(json.loads(line))
                except Exception:
                    continue
            self._entries = list(reversed(loaded))
        except Exception:
            self._entries = []

    def _rewrite_file(self) -> None:
        try:
            self.log_file.parent.mkdir(parents=True, exist_ok=True)
            lines = [json.dumps(e, ensure_ascii=False) for e in reversed(self._entries)]
            self.log_file.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")
        except Exception:
            pass

    def record(
        self,
        source: str,
        message: str,
        details: str = "",
        level: str = "error",
        exc: Optional[BaseException] = None,
    ) -> Dict[str, Any]:
        if exc is not None and not details:
            details = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))[-1800:]
        entry: Dict[str, Any] = {
            "id": uuid.uuid4().hex[:10],
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "level": level if level in ("error", "warning") else "error",
            "source": (source or "sistema")[:40],
            "message": str(message or "Error desconocido")[:400],
            "details": str(details or "")[:2000],
            "resolved": False,
        }
        self._entries.insert(0, entry)
        if len(self._entries) > self.max_entries:
            self._entries = self._entries[: self.max_entries]

        try:
            self.log_file.parent.mkdir(parents=True, exist_ok=True)
            with self.log_file.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except Exception:
            pass
        return entry

    def list_entries(self, only_unresolved: bool = False) -> Dict[str, Any]:
        items = [e for e in self._entries if not e.get("resolved")] if only_unresolved else list(self._entries)
        unresolved = sum(1 for e in self._entries if not e.get("resolved"))
        return {
            "total": len(self._entries),
            "unresolved": unresolved,
            "log_file": str(self.log_file),
            "errors": items,
        }

    def resolve(self, error_id: str, resolved: bool = True) -> Optional[Dict[str, Any]]:
        for e in self._entries:
            if e.get("id") == error_id:
                e["resolved"] = resolved
                self._rewrite_file()
                return e
        return None

    def clear(self, only_resolved: bool = False) -> int:
        before = len(self._entries)
        if only_resolved:
            self._entries = [e for e in self._entries if not e.get("resolved")]
        else:
            self._entries = []
        self._rewrite_file()
        return before - len(self._entries)


error_journal = ErrorJournal()
