document.addEventListener("DOMContentLoaded", async () => {
  const apiKeyEl = document.getElementById("apiKey");
  const modelEl = document.getElementById("model");
  const statusEl = document.getElementById("status");
  const saveBtn = document.getElementById("saveBtn");

  const data = await chrome.storage.local.get(["apiKey", "model"]);
  if (data.apiKey) apiKeyEl.value = data.apiKey;
  if (data.model) modelEl.value = data.model;

  saveBtn.addEventListener("click", async () => {
    await chrome.storage.local.set({
      apiKey: (apiKeyEl.value || "").trim(),
      model: (modelEl.value || "").trim() || "gemini-3.5-flash-lite"
    });
    statusEl.textContent = "Saved ✓";
  });
});
