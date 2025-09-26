const editor = document.getElementById("editor");
const jsonStatusEl = document.getElementById("jsonStatus");
const toggleEditBtn = document.getElementById("toggleEdit");
const formatBtn = document.getElementById("formatBtn");
const splitEl = document.getElementById("split");
const listEl = document.getElementById("list");
const previewEl = document.getElementById("preview");
const previewTitleEl = document.getElementById("previewTitle");
const closePreviewBtn = document.getElementById("closePreview");
const copyBtn = document.getElementById("copy-btn");
const filterEl = document.getElementById("filter");
const entries = [];
const editedTextMap = new Map();
let selectedId = null;

function openPreview() {
  splitEl.classList.remove("no-preview");
}
function closePreview() {
  splitEl.classList.add("no-preview");
  selectedId = null;
  copyBtn.disabled = true;
  if (previewTitleEl) previewTitleEl.textContent = "(sem seleção)";
  editor.value = "";
  setReadOnly(true);
  setStatusValid(false, "Sem conteúdo");
  renderList();
}

const headersArrayToObject = (arr) =>
  Array.isArray(arr)
    ? arr.reduce((acc, { name, value }) => ((acc[name] = value), acc), {})
    : {};

const kvArrayToObject = (arr) =>
  Array.isArray(arr)
    ? arr.reduce((acc, { name, value }) => ((acc[name] = value), acc), {})
    : {};

function safeParseJson(txt) {
  if (typeof txt !== "string" || !txt.trim()) return null;
  try {
    return JSON.parse(txt);
  } catch {
    return null;
  }
}
function setReadOnly(readOnly) {
  editor.readOnly = readOnly;
  toggleEditBtn.textContent = readOnly ? "Editar" : "Bloquear";
  jsonStatusEl.classList.remove("ok", "bad");
  jsonStatusEl.textContent = readOnly ? "Somente leitura" : "Editável";
}
function validateEditor() {
  const txt = editor.value;
  const ok = safeParseJson(txt) !== null;
  setStatusValid(ok);
  formatBtn.disabled = !ok;
  return ok;
}
function prettyEditor() {
  const obj = safeParseJson(editor.value);
  if (obj === null) return;
  editor.value = JSON.stringify(obj, null, 2);
  validateEditor();
}
function elideMiddle(str, max = 90) {
  if (!str || str.length <= max) return str || "";
  const head = Math.ceil(max * 0.6);
  const tail = Math.floor(max * 0.3);
  return str.slice(0, head) + "…" + str.slice(-tail);
}

function setStatusValid(isValid, msgIfAny) {
  if (!jsonStatusEl) return;
  jsonStatusEl.classList.remove("ok", "bad");
  if (isValid) {
    jsonStatusEl.classList.add("ok");
    jsonStatusEl.textContent = "JSON válido";
  } else {
    jsonStatusEl.classList.add("bad");
    jsonStatusEl.textContent = msgIfAny || "JSON inválido";
  }
}

function decodeMaybeBase64(body, encoding) {
  if (encoding === "base64" && typeof body === "string") {
    try {
      return atob(body);
    } catch {}
  }
  return body;
}

function kb(sizeBytes) {
  if (!sizeBytes || sizeBytes < 0) return "-";
  return (sizeBytes / 1024).toFixed(1) + " KB";
}

async function copyToClipboard(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.top = "-1000px";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try {
    const ok = document.execCommand("copy");
    if (!ok) throw new Error("execCommand falhou");
  } finally {
    ta.remove();
  }
}

async function buildJsonFromEntry(entry) {
  return new Promise((resolve) => {
    const r = entry.req;

    // Função auxiliar: pega header pelo nome (case-insensitive)
    const getHeader = (headers, key) => {
      const found = headers?.find(
        (h) => h.name.toLowerCase() === key.toLowerCase()
      );
      return found?.value || "";
    };

    const base = {
      Requested: {
        Payload: {},
        meta: {
          url: r.request?.url || "",
          method: r.request?.method || "",
          status: r.response?.status?.toString() || "",
          mimeType: r.response?.content?.mimeType || "",
        },
        headers: {
          ":scheme": getHeader(r.request?.headers, ":scheme"),
          accept: getHeader(r.request?.headers, "accept"),
          "content-type": getHeader(r.request?.headers, "content-type"),
          "user-agent": getHeader(r.request?.headers, "user-agent"),
        },
      },
      Response: {
        headers: {
          "access-control-allow-credentials": getHeader(
            r.response?.headers,
            "access-control-allow-credentials"
          ),
          "access-control-allow-origin": getHeader(
            r.response?.headers,
            "access-control-allow-origin"
          ),
          "content-type": getHeader(r.response?.headers, "content-type"),
          date: getHeader(r.response?.headers, "date"),
          server: getHeader(r.response?.headers, "server"),
        },
        body: {},
      },
    };

    // Pega request payload se houver
    const reqText = r.request?.postData?.text || "";
    try {
      base.Requested.Payload = reqText ? JSON.parse(reqText) : {};
    } catch {
      base.Requested.Payload = {};
    }

    // Pega response body
    r.getContent((body, encoding) => {
      let txt = body || "";
      if (encoding === "base64") {
        try {
          txt = atob(body);
        } catch {
          txt = "";
        }
      }
      try {
        base.Response.body = txt ? JSON.parse(txt) : {};
      } catch {
        base.Response.body = {};
      }
      resolve(base);
    });
  });
}

function renderList() {
  const term = (filterEl.value || "").toLowerCase();
  listEl.innerHTML = "";

  entries
    .filter(({ req }) => {
      if (!term) return true;
      const url = (req.request?.url || "").toLowerCase();
      const method = (req.request?.method || "").toLowerCase();
      return url.includes(term) || method.includes(term);
    })
    .slice(0, 500)
    .forEach(({ id, req }) => {
      const row = document.createElement("div");
      row.className = "row gridCols";
      if (id === selectedId) row.classList.add("selected");

      const status = req.response?.status ?? 0;
      if (status >= 500) row.classList.add("error");

      const url = req.request?.url ?? "";
      const name = url.split("/").pop() || url;
      const sizeBytes = req.response?.content?.size ?? 0;
      const time = Math.round(req.time) + " ms";

      row.innerHTML = `
        <div class="cell" title="${url}">${name}</div>
        <div class="cell">${status || "-"}</div>
        <div class="cell">${kb(sizeBytes)}</div>
        <div class="cell">${time}</div>
      `;

      row.onclick = async () => {
        try {
          openPreview();
          copyBtn.disabled = false;

          const fullTitle = `${req.request?.method || ""} ${url}`;
          if (previewTitleEl) {
            previewTitleEl.textContent = elideMiddle(fullTitle, 90);
            previewTitleEl.title = fullTitle;
          }

          editor.value = "Carregando…";
          setReadOnly(true);
          formatBtn.disabled = true;

          const found = entries.find((e) => e.id === id);
          const data = await buildJsonFromEntry(found);
          const text = JSON.stringify(data, null, 2);

          const cached = editedTextMap.get(id);
          editor.value = cached ?? text;

          validateEditor();
        } catch (err) {
          console.error("Erro ao montar preview:", err);
          previewEl.textContent = `Erro ao montar preview:\n${String(
            (err && err.message) || err
          )}`;
        }
      };

      listEl.appendChild(row);
    });
}

chrome.devtools.network.onRequestFinished.addListener((req) => {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  entries.unshift({ id, req });
  renderList();
});

closePreviewBtn.addEventListener("click", closePreview);

filterEl.addEventListener("input", renderList);

toggleEditBtn.addEventListener("click", () => {
  setReadOnly(!editor.readOnly);
  if (!editor.readOnly) editor.focus();
});
formatBtn.addEventListener("click", prettyEditor);

editor.addEventListener("input", () => {
  validateEditor();
  if (selectedId) editedTextMap.set(selectedId, editor.value);
});

editor.addEventListener("keydown", (e) => {
  if (e.key === "Tab") {
    e.preventDefault();
    const s = editor.selectionStart;
    const epos = editor.selectionEnd;
    const v = editor.value;
    editor.value = v.slice(0, s) + "  " + v.slice(epos);
    editor.selectionStart = editor.selectionEnd = s + 2;
    validateEditor();
  }
});

copyBtn.addEventListener("click", async () => {
  const text = editor.value || "";
  try {
    await copyToClipboard(text);
    copyBtn.textContent = "Copiado ✓";
    setTimeout(() => (copyBtn.textContent = "Copiar"), 1200);
  } catch (e) {
    console.error("Falha ao copiar:", e);
    copyBtn.textContent = "Falhou :(";
    setTimeout(() => (copyBtn.textContent = "Copiar"), 1500);
  }
});
