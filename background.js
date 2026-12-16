const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const PROMPT =
  "This image is a crop of a newspaper headline or text, usually in Hindi or another Indian language. " +
  "1. Read the original text in the image accurately (joining multiple lines of the same headline into one line). " +
  "2. Translate it into one natural English news headline using standard English spellings for Indian people, parties, places and organisations (for example कालिंदी कुंज = Kalindi Kunj). " +
  "Reply in EXACTLY this two-line format with no extra notes or quotes:\n" +
  "ENGLISH: <English headline>\n" +
  "ORIGINAL: <exact original text from image>\n" +
  "If the text cannot be read, reply with ONLY:\n" +
  "UNREADABLE";

async function startCapture(tab) {
  if (!tab || !tab.id) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    await chrome.tabs.sendMessage(tab.id, { type: "start" });
  } catch (e) {
    console.error("Could not start on this page:", e);
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "start-capture") startCapture(tab);
});
chrome.action.onClicked.addListener((tab) => startCapture(tab));

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "capture" && sender.tab) {
    handleCapture(msg, sender.tab);
  }
});

async function handleCapture(msg, tab) {
  const send = (m) => chrome.tabs.sendMessage(tab.id, m).catch(() => {});
  try {
    const { apiKey, model } = await chrome.storage.local.get(["apiKey", "model"]);
    const cleanKey = (apiKey || "").trim();
    if (!cleanKey) {
      throw new Error("API key set nahi hai. Extension icon par right-click karke Options kholo aur key save karo.");
    }
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    await send({ type: "status", state: "loading" });
    const img = await cropToJpegBase64(dataUrl, msg.rect, msg.viewportWidth);
    const activeModel = model && !model.startsWith("claude-") ? model : DEFAULT_MODEL;
    const parsed = await translate(img.base64, img.mimeType, cleanKey, activeModel);
    await send({ type: "result", ...parsed });
  } catch (e) {
    await send({ type: "error", message: e.message || String(e) });
  }
}

async function cropToJpegBase64(dataUrl, rect, viewportWidth) {
  const blob = await (await fetch(dataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  const scale = bmp.width / viewportWidth;

  const sx = Math.max(0, Math.round(rect.x * scale));
  const sy = Math.max(0, Math.round(rect.y * scale));
  const sw = Math.max(1, Math.min(bmp.width - sx, Math.round(rect.w * scale)));
  const sh = Math.max(1, Math.min(bmp.height - sy, Math.round(rect.h * scale)));

  const ratio = sw > 900 ? 900 / sw : sw < 400 ? Math.min(1.5, 400 / sw) : 1;
  const dw = Math.max(1, Math.round(sw * ratio));
  const dh = Math.max(1, Math.round(sh * ratio));

  const canvas = new OffscreenCanvas(dw, dh);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, dw, dh);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, dw, dh);

  const out = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  const bytes = new Uint8Array(await out.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return { base64: btoa(bin), mimeType: "image/jpeg" };
}

function parseResponse(rawText) {
  const cleaned = (rawText || "").trim();
  if (!cleaned || cleaned === "UNREADABLE") {
    return { english: "", original: "" };
  }

  const engMatch = cleaned.match(/ENGLISH:\s*(.+)/i);
  const origMatch = cleaned.match(/ORIGINAL:\s*(.+)/i);

  if (engMatch || origMatch) {
    return {
      english: (engMatch ? engMatch[1] : "").replace(/^[\"“'‘]+|[\"”'’]+$/g, "").trim(),
      original: (origMatch ? origMatch[1] : "").replace(/^[\"“'‘]+|[\"”'’]+$/g, "").trim()
    };
  }

  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return {
    english: (lines[0] || "").replace(/^[\"“'‘]+|[\"”'’]+$/g, "").trim(),
    original: (lines[1] || "").replace(/^[\"“'‘]+|[\"”'’]+$/g, "").trim()
  };
}

async function translate(b64, mimeType, apiKey, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              inline_data: {
                mime_type: mimeType,
                data: b64
              }
            },
            { text: PROMPT }
          ]
        }
      ],
      generationConfig: {
        maxOutputTokens: 250,
        temperature: 0.1
      }
    })
  });

  if (!res.ok) {
    const t = await res.text();
    throw new Error("API error " + res.status + ": " + t.slice(0, 200));
  }

  const data = await res.json();
  const raw =
    data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim() || "";

  return parseResponse(raw);
}
