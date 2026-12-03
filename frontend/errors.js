// Bitácora de Errores (frontend + backend unificados)

const btnOpen = document.getElementById("btn-open-errors");
const btnClose = document.getElementById("btn-close-errors");
const modal = document.getElementById("modal-errors");
const badge = document.getElementById("errors-badge");
const listEl = document.getElementById("errors-list");
const logPathEl = document.getElementById("errors-log-path");
const btnRefresh = document.getElementById("btn-errors-refresh");
const btnClearResolved = document.getElementById("btn-errors-clear-resolved");
const btnClearAll = document.getElementById("btn-errors-clear-all");
const filterBtns = document.querySelectorAll("[data-err-filter]");

let currentFilter = "all";

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function reportClientError(message, details = "", level = "error") {
  try {
    await fetch("/api/errors/client", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "frontend", message: String(message), details: String(details), level }),
    });
    fetchErrors();
  } catch (_) {
    // evitar bucle infinito si el servidor está caído
  }
}

window.addEventListener("error", (ev) => {
  const details = ev.error?.stack || `${ev.filename || ""}:${ev.lineno || 0}:${ev.colno || 0}`;
  reportClientError(ev.message || "Error de JavaScript en el navegador", details, "error");
});

window.addEventListener("unhandledrejection", (ev) => {
  const reason = ev.reason;
  const msg = reason?.message || String(reason || "Promesa rechazada sin manejar");
  const details = reason?.stack || "";
  reportClientError(msg, details, "error");
});

async function fetchErrors() {
  try {
    const onlyUnresolved = currentFilter === "unresolved" ? "?only_unresolved=true" : "";
    const res = await fetch(`/api/errors${onlyUnresolved}`);
    if (!res.ok) return;
    const data = await res.json();
    const count = Number(data.unresolved || 0);
    if (badge) {
      badge.textContent = String(count);
      badge.classList.toggle("has-errors", count > 0);
    }
    if (logPathEl && data.log_file) {
      logPathEl.textContent = `Archivo persistente: ${data.log_file} · Pendientes: ${count} / Total: ${data.total}`;
    }
    if (modal && !modal.classList.contains("hidden")) {
      renderErrors(data.errors || []);
    }
  } catch (_) {
    // ignorar si está reconectando
  }
}

function renderErrors(errors) {
  if (!listEl) return;
  if (!errors.length) {
    listEl.innerHTML = `<div class="empty-state">✅ No hay errores registrados en esta vista.</div>`;
    return;
  }
  listEl.innerHTML = errors
    .map((e) => {
      const cls = [
        "error-card",
        e.level === "warning" ? "warning" : "",
        e.resolved ? "resolved" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const detailsHtml = e.details
        ? `<details><summary style="cursor:pointer;font-size:11px;color:#94a3b8;">Ver detalle técnico</summary><pre class="error-details">${escHtml(e.details)}</pre></details>`
        : "";
      const actionBtn = e.resolved
        ? `<span style="font-size:11px;color:#86efac;">✓ Revisado</span>`
        : `<button type="button" class="btn btn-sm btn-ghost btn-resolve-err" data-id="${escHtml(e.id)}">✓ Marcar revisado</button>`;
      return `
        <div class="${cls}">
          <div class="error-card-head">
            <div>
              <span class="error-source-tag">${escHtml(e.source)}</span>
              <span style="color:#94a3b8;margin-left:6px;">${escHtml(e.timestamp)}</span>
            </div>
            ${actionBtn}
          </div>
          <div class="error-msg">${escHtml(e.message)}</div>
          ${detailsHtml}
        </div>
      `;
    })
    .join("");
}

listEl?.addEventListener("click", async (ev) => {
  const btn = ev.target.closest(".btn-resolve-err");
  if (!btn) return;
  const id = btn.dataset.id;
  await fetch(`/api/errors/${encodeURIComponent(id)}/resolve`, { method: "POST" });
  fetchErrors();
});

btnOpen?.addEventListener("click", () => {
  modal?.classList.remove("hidden");
  fetchErrors();
});

btnClose?.addEventListener("click", () => {
  modal?.classList.add("hidden");
});

modal?.addEventListener("click", (ev) => {
  if (ev.target === modal) modal.classList.add("hidden");
});

filterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.errFilter || "all";
    filterBtns.forEach((b) => {
      b.classList.toggle("active", b === btn);
      b.classList.toggle("btn-secondary", b === btn);
      b.classList.toggle("btn-ghost", b !== btn);
    });
    fetchErrors();
  });
});

btnRefresh?.addEventListener("click", fetchErrors);
btnClearResolved?.addEventListener("click", async () => {
  await fetch("/api/errors/clear?only_resolved=true", { method: "POST" });
  fetchErrors();
});
btnClearAll?.addEventListener("click", async () => {
  await fetch("/api/errors/clear?only_resolved=false", { method: "POST" });
  fetchErrors();
});

fetchErrors();
setInterval(fetchErrors, 8000);
