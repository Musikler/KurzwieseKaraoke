import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const loginForm = document.getElementById("login-form");
const adminView = document.getElementById("admin-view");
const loginMessage = document.getElementById("login-message");
const tbody = document.getElementById("participants-body");
const filterSelect = document.getElementById("filter-group");
const statParticipants = document.getElementById("stat-participants");
const statGroups = document.getElementById("stat-groups");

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
    tbody.innerHTML = `<tr class="empty-row"><td colspan="4">Fehler beim Laden: ${escapeHtml(error.message)}</td></tr>`;
    return;
  }

  allParticipants = data || [];
  statParticipants.textContent = allParticipants.length;

  const groupNames = new Set();
  allParticipants.forEach(p => { if (p.group?.name) groupNames.add(p.group.name); });
  statGroups.textContent = groupNames.size;

  // Filter-Dropdown aktualisieren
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

// Auth
loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginMessage.hidden = true;

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return showLoginError("Login fehlgeschlagen: " + error.message);
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await supabase.auth.signOut();
});

document.getElementById("refresh-btn").addEventListener("click", loadData);
filterSelect.addEventListener("change", renderTable);

// ⚠️ WICHTIG: Queries NIEMALS direkt im onAuthStateChange-Callback starten!
// Immer via setTimeout(..., 0) aus dem Callback herausschieben,
// sonst blockiert Supabase die Auth-Weitergabe → 401.
supabase.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => {
    if (session) {
      showAdmin();
    } else {
      showLogin();
    }
  }, 0);
});

// KEIN manueller getSession()-Aufruf mehr nötig –
// onAuthStateChange feuert automatisch INITIAL_SESSION beim Laden.
