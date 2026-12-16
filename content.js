(() => {
  if (window.__hlTranslatorLoaded) return;
  window.__hlTranslatorLoaded = true;

  let host, shadow, root, lastRect = null, selecting = false;

  const CSS = `
    .overlay{position:fixed;inset:0;cursor:crosshair;background:rgba(0,0,0,.12);pointer-events:auto}
    .box{position:fixed;border:2px solid #2563eb;background:rgba(37,99,235,.15);pointer-events:none}
    .card{position:fixed;width:380px;max-width:calc(100vw - 16px);box-sizing:border-box;background:#fff;color:#111;
      border:1px solid #d1d5db;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.25);
      font:14px/1.4 system-ui,Segoe UI,Arial,sans-serif;padding:10px;pointer-events:auto}
    textarea{width:100%;box-sizing:border-box;min-height:58px;resize:vertical;font:inherit;color:#111;background:#fff;
      border:1px solid #d1d5db;border-radius:6px;padding:6px}
    .orig-box{margin-top:8px;padding:6px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:13px}
    .orig-label{font-size:11px;font-weight:600;color:#475569;margin-bottom:2px}
    .orig-text{color:#0f172a;word-break:break-word}
    .row{display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap}
    button{font:inherit;font-size:13px;padding:5px 10px;border-radius:6px;border:1px solid #2563eb;background:#2563eb;color:#fff;cursor:pointer}
    button.sec{background:#fff;color:#111;border-color:#d1d5db}
    .ok{color:#15803d;font-size:12px}.err{color:#b91c1c}.muted{color:#6b7280}
  `;

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
    shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    root = document.createElement("div");
    shadow.append(style, root);
    document.documentElement.appendChild(host);
  }

  function clearUI() {
    if (root) root.innerHTML = "";
  }

  function startSelection() {
    ensureHost();
    clearUI();
    selecting = true;
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    const box = document.createElement("div");
    box.className = "box";
    box.style.display = "none";
    root.append(overlay, box);

    let sx = 0, sy = 0, dragging = false;

    const cancel = () => {
      selecting = false;
      window.removeEventListener("keydown", onKey, true);
      clearUI();
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); cancel(); }
    };
    window.addEventListener("keydown", onKey, true);

    overlay.addEventListener("mousedown", (e) => {
      e.preventDefault();
      dragging = true;
      sx = e.clientX; sy = e.clientY;
      box.style.display = "block";
      Object.assign(box.style, { left: sx + "px", top: sy + "px", width: "0px", height: "0px" });
    });
    overlay.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const x = Math.min(sx, e.clientX), y = Math.min(sy, e.clientY);
      Object.assign(box.style, {
        left: x + "px", top: y + "px",
        width: Math.abs(e.clientX - sx) + "px", height: Math.abs(e.clientY - sy) + "px"
      });
    });
    overlay.addEventListener("mouseup", (e) => {
      if (!dragging) return;
      dragging = false;
      const rect = {
        x: Math.min(sx, e.clientX), y: Math.min(sy, e.clientY),
        w: Math.abs(e.clientX - sx), h: Math.abs(e.clientY - sy)
      };
      window.removeEventListener("keydown", onKey, true);
      selecting = false;
      clearUI();
      if (rect.w < 12 || rect.h < 8) return;
      lastRect = rect;
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
        chrome.runtime.sendMessage({ type: "capture", rect, viewportWidth: window.innerWidth });
      }, 40)));
    });
  }

  async function copyText(t) {
    try {
      await navigator.clipboard.writeText(t);
      return true;
    } catch (e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = t;
        ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e2) {
        return false;
      }
    }
  }

  function place(card) {
    const r = lastRect || { x: 20, y: 20, w: 0, h: 0 };
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let top = r.y + r.h + 8;
    if (top + ch > window.innerHeight - 8) top = r.y - ch - 8;
    top = Math.max(8, Math.min(top, window.innerHeight - ch - 8));
    const left = Math.max(8, Math.min(r.x, window.innerWidth - cw - 8));
    card.style.top = top + "px";
    card.style.left = left + "px";
  }

  function showCard(kind, payload) {
    ensureHost();
    clearUI();
    const card = document.createElement("div");
    card.className = "card";
    card.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") clearUI();
    });

    if (kind === "loading") {
      card.innerHTML = '<div class="muted">Translating…</div>';
    } else if (kind === "error") {
      card.innerHTML = '<div class="err"></div><div class="row"><button class="sec" data-a="close">Close</button></div>';
      card.querySelector(".err").textContent = payload;
    } else {
      const english = payload.english || "";
      const original = payload.original || "";

      card.innerHTML =
        '<textarea></textarea>' +
        (original
          ? '<div class="orig-box"><div class="orig-label">Original / Hindi</div><div class="orig-text"></div></div>'
          : '') +
        '<div class="row">' +
        '<button data-a="copy-eng">Copy English</button>' +
        (original ? '<button class="sec" data-a="copy-orig">Copy Hindi</button>' : '') +
        '<button class="sec" data-a="close">Close</button>' +
        '<span class="ok"></span>' +
        '</div>';

      const ta = card.querySelector("textarea");
      const ok = card.querySelector(".ok");
      ta.value = english;
      if (original) {
        card.querySelector(".orig-text").textContent = original;
      }

      copyText(english).then((done) => {
        ok.textContent = done ? "English Copied ✓" : "Copy button dabao";
      });

      card.addEventListener("click", async (e) => {
        const action = e.target.dataset && e.target.dataset.a;
        if (action === "copy-eng") {
          ok.textContent = (await copyText(ta.value)) ? "English Copied ✓" : "Copy fail";
        } else if (action === "copy-orig" && original) {
          ok.textContent = (await copyText(original)) ? "Hindi Copied ✓" : "Copy fail";
        } else if (action === "close") {
          clearUI();
        }
      });
    }

    root.appendChild(card);
    place(card);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "start") startSelection();
    else if (msg.type === "status" && msg.state === "loading") showCard("loading");
    else if (msg.type === "result") {
      const english = (msg.english || "").trim();
      const original = (msg.original || "").trim();
      if (!english && !original) {
        showCard("error", "Text padha nahi gaya. Headline ko thoda bada ya saaf select karke dobara try karo.");
      } else {
        showCard("result", { english: english || original, original });
      }
    } else if (msg.type === "error") showCard("error", msg.message);
  });
})();
