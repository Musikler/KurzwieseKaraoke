import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, BUCKET, MAX_FILE_SIZE, ALLOWED_EXT } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const form = document.getElementById("register-form");
const submitBtn = document.getElementById("submit-btn");
const messageEl = document.getElementById("message");
const groupList = document.getElementById("group-list");

function showMessage(text, type = "error") {
  messageEl.textContent = text;
  messageEl.className = `message ${type}`;
  messageEl.hidden = false;
}

function hideMessage() {
  messageEl.hidden = true;
}

function setLoading(loading) {
  submitBtn.disabled = loading;
  submitBtn.textContent = loading ? "Wird hochgeladen…" : "Jetzt anmelden";
}

// Bestehende Gruppen laden (für Datalist)
async function loadGroups() {
  try {
    const { data, error } = await supabase.from("groups").select("name").order("name");
    if (error) throw error;
    groupList.innerHTML = "";
    (data || []).forEach(g => {
      const opt = document.createElement("option");
      opt.value = g.name;
      groupList.appendChild(opt);
    });
  } catch (err) {
    console.error("Gruppen konnten nicht geladen werden:", err);
  }
}

function validateFile(file) {
  if (!file) return "Bitte wähle eine Datei aus.";
  if (file.size > MAX_FILE_SIZE) return "Datei ist zu groß (max. 50 MB).";
  const ext = file.name.split(".").pop().toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) return "Nur MP3 oder WAV Dateien erlaubt.";
  return null;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideMessage();

  const name = document.getElementById("name").value.trim();
  const groupName = document.getElementById("group").value.trim();
  const file = document.getElementById("file").files[0];

  if (!name) return showMessage("Bitte gib deinen Namen ein.");
  const fileError = validateFile(file);
  if (fileError) return showMessage(fileError);

  setLoading(true);
  try {
    // 1) Name-Verfügbarkeit prüfen
    const { data: available, error: checkErr } = await supabase.rpc("check_name_available", { p_name: name });
    if (checkErr) throw checkErr;
    if (!available) {
      setLoading(false);
      return showMessage(`Der Name „${name}" ist bereits angemeldet. Bitte wähle einen anderen oder wende dich an die Organisatoren.`);
    }

    // 2) Datei hochladen
    const ext = file.name.split(".").pop().toLowerCase();
    const storagePath = `songs/${crypto.randomUUID()}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, file, { contentType: file.type || "audio/mpeg", upsert: false });
    if (uploadErr) throw new Error(`Upload fehlgeschlagen: ${uploadErr.message}`);

    const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
    const fileUrl = urlData.publicUrl;

    // 3) Registrieren
    const { data: result, error: rpcErr } = await supabase.rpc("register_participant", {
      p_name: name,
      p_group_name: groupName || null,
      p_file_url: fileUrl,
      p_file_name: file.name,
    });
    if (rpcErr) throw rpcErr;

    if (result?.error) {
      // Datei aufräumen (optional, klappt nur mit Delete-Policy)
      await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
      throw new Error(result.error);
    }

    showMessage(`✅ Erfolgreich angemeldet als „${name}"${groupName ? ` (Gruppe: ${groupName})` : ""}!`, "success");
    form.reset();
    loadGroups();
  } catch (err) {
    console.error(err);
    showMessage(err.message || "Ein Fehler ist aufgetreten. Bitte versuche es erneut.");
  } finally {
    setLoading(false);
  }
});

loadGroups();
