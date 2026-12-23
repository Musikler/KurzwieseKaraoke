import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import JSZip from "https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const loginForm = document.getElementById("login-form");
const adminView = document.getElementById("admin-view");
const loginMessage = document.getElementById("login-message");
const tbody = document.getElementById("participants-body");
const filterSelect = document.getElementById("filter-group");
const statParticipants = document.getElementById("stat-participants");
const statGroups = document.getElementById("stat-groups");
const downloadAllBtn = document.getElementById("download-all-btn");
const zipProgress = document.getElementById("zip-progress");

let allParticipants = [];

function showLoginError(text) {
  loginMessage.textContent = text;
  loginMessage.className = "message error";
  loginMessage.hidden = false;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleString("de-AT", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
  } catch { return iso; }
}

function sanitizeFilename(name) {
  return String(name || "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

function splitFilename(filename) {
  const clean = filename || "datei.mp3";
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx <= 0) return { base: clean, ext: ".mp3" };
  return {
    base: clean.slice(0, dotIdx),
    ext: clean.slice(dotIdx).toLowerCase()
  };
}

async function showAdmin() {
  loginForm.hidden = true;
  adminView.hidden = false;
  await loadData();
}

function showLogin() {
  adminView.hidden = true;
  loginForm.hidden = false;
}

async function loadData() {
  const { data, error } = await supabase
    .from("participants")
    .select("id, name, file_url, file_name, created_at, group:groups(id, name)")
    .order("created_at", { ascending: false });

  if (error) {
    if (error.code === "PGRST301" || error.status === 401 || /jwt/i.test(error.message)) {
      await supabase.auth.signOut();
      showLoginError("Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.");
      return;
    }
    tbody.innerHTML = `<tr class="empty-row"><td colspan="4">Fehler beim Laden: ${escapeHtml(error.message)}</td></tr>`;
    return;
  }

  allParticipants = data || [];
  statParticipants.textContent = allParticipants.length;

  const groupNames = new Set();
  allParticipants.forEach(p => { if (p.group?.name) groupNames.add(p.group.name); });
  statGroups.textContent = groupNames.size;

  const currentFilter = filterSelect.value;
  filterSelect.innerHTML = `<option value="">Alle anzeigen (${allParticipants.length})</option>`;
  [...groupNames].sort().forEach(g => {
    const opt = document.createElement("option");
    opt.value = g;
    opt.textContent = `🎭 ${g}`;
    filterSelect.appendChild(opt);
  });
  filterSelect.value = currentFilter;

  renderTable();
}

function renderTable() {
  const filter = filterSelect.value;
  const list = filter ? allParticipants.filter(p => p.group?.name === filter) : allParticipants;

  if (list.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="4">Noch keine Anmeldungen.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(p => {
    const group = p.group?.name
      ? `<span class="badge">${escapeHtml(p.group.name)}</span>`
      : `<span class="badge solo">Solo</span>`;

    const fileCell = p.file_url
      ? `<div class="audio-cell">
           <a href="${escapeHtml(p.file_url)}" target="_blank" rel="noopener">⬇️ ${escapeHtml(p.file_name || "Datei")}</a>
           <audio controls preload="none" src="${escapeHtml(p.file_url)}"></audio>
         </div>`
      : `<span style="color:var(--text-muted)">– keine Datei –</span>`;

    return `<tr>
      <td><strong>${escapeHtml(p.name)}</strong></td>
      <td>${group}</td>
      <td>${fileCell}</td>
      <td>${formatDate(p.created_at)}</td>
    </tr>`;
  }).join("");
}

// ---- Alle Dateien als ZIP herunterladen ----
downloadAllBtn.addEventListener("click", async () => {
  const withFiles = allParticipants.filter(p => p.file_url);
  if (withFiles.length === 0) {
    zipProgress.textContent = "Keine Dateien zum Herunterladen vorhanden.";
    zipProgress.className = "message info";
    zipProgress.hidden = false;
    return;
  }

  downloadAllBtn.disabled = true;
  zipProgress.hidden = false;
  zipProgress.className = "message info";
  zipProgress.textContent = `⏳ Sammle ${withFiles.length} Dateien …`;

  const zip = new JSZip();
  const usedNames = new Set();
  let successCount = 0;
  let errorCount = 0;

  for (let i = 0; i < withFiles.length; i++) {
    const p = withFiles[i];
    zipProgress.textContent = `⏳ Lade Datei ${i + 1} von ${withFiles.length}: ${p.name} …`;

    try {
      const res = await fetch(p.file_url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();

      const groupName = p.group?.name || "Solo";
      const { base, ext } = splitFilename(p.file_name || "audio.mp3");

      // Dateiname: Gruppe_Teilnehmer_Originalname.ext
      const baseName = sanitizeFilename(`${groupName}_${p.name}_${base}`);
      let finalName = `${baseName}${ext}`;
      let counter = 1;
      while (usedNames.has(finalName.toLowerCase())) {
        finalName = `${baseName}_${counter}${ext}`;
        counter++;
      }
      usedNames.add(finalName.toLowerCase());

      zip.file(finalName, blob);
      successCount++;
    } catch (err) {
      console.error("Fehler bei", p.name, err);
      errorCount++;
    }
  }

  if (successCount === 0) {
    zipProgress.textContent = "❌ Keine Dateien konnten geladen werden.";
    zipProgress.className = "message error";
    downloadAllBtn.disabled = false;
    return;
  }

  zipProgress.textContent = `📦 Erstelle ZIP-Archiv (${successCount} Dateien) …`;
  const zipBlob = await zip.generateAsync({ type: "blob" }, (meta) => {
    zipProgress.textContent = `📦 Erstelle ZIP-Archiv … ${Math.round(meta.percent)} %`;
  });

  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement("a");
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
  a.href = url;
  a.download = `Karaoke_Kurzwiese_${stamp}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  zipProgress.textContent = errorCount > 0
    ? `✅ ZIP heruntergeladen (${successCount} Dateien, ${errorCount} fehlgeschlagen).`
    : `✅ ZIP mit ${successCount} Dateien heruntergeladen.`;
  zipProgress.className = errorCount > 0 ? "message info" : "message success";
  downloadAllBtn.disabled = false;
});

// ---- Auth ----
loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginMessage.hidden = true;

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) showLoginError("Login fehlgeschlagen: " + error.message);
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await supabase.auth.signOut();
});

document.getElementById("refresh-btn").addEventListener("click", loadData);
filterSelect.addEventListener("change", renderTable);

// WICHTIG: TOKEN_REFRESHED wird ignoriert (verhindert 429-Schleife).
supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
    setTimeout(() => {
      if (session) showAdmin();
      else showLogin();
    }, 0);
  } else if (event === "SIGNED_OUT") {
    setTimeout(() => showLogin(), 0);
  }
});
