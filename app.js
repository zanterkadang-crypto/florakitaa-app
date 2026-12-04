/* =========================================================
   FLORAKITA APP.JS — OFFLINE-FIRST (INDEXEDDB + LOCALSTORAGE)
   ========================================================= */

const STORAGE_KEY = "florakita_state_v2";
const DB_NAME = "FloraKitaMediaDB_v2";
const DB_STORE = "mediaBuffers";

const THEMES = [
  { id: "ocean", label: "Laut" },
  { id: "sunset", label: "Senja" },
  { id: "deepsea", label: "Malam Laut" }
];

const ICON_CHOICES = [
  "🐬", "🐚", "🌊", "🐢", "⛵", "🐋", "🦀", "🏝️",
  "💖", "🌸", "🧸", "🌙", "⭐", "🍓", "🎧", "🦋"
];

const PEACE_QUOTES = [
  "“Aku lebih milih kita baikan daripada aku yang menang debat. Peluk dulu yuk?”",
  "“Marahnya boleh sebentar, tapi sayangnya harus selamanya ya 🌊💖”",
  "“Kalau lagi capek atau emosi, kita istirahat sebentar, bukan saling menjauh.”",
  "“Ingat lagi semua kenangan indah kita di galeri. Kita tim yang sama!”",
  "“Maaf kalau kata-kataku tadi bikin kamu sedih. Yuk obrolin pelan-pelan.”"
];

const DEFAULT_STATE = {
  theme: "ocean",
  partner1Name: "Aku",
  partner2Name: "Kamu",
  icons: { p1: "🐬", center: "🌊", p2: "🐚" },
  loveLevel: 85,
  memories: [],
  music: [],
  peaceReminders: [
    { id: "r1", text: "Jangan tidur dalam keadaan masih marahan", checked: false },
    { id: "r2", text: "Dengarkan dulu sampai selesai tanpa memotong", checked: false },
    { id: "r3", text: "Tarik napas 15 menit kalau emosi lagi tinggi", checked: false },
    { id: "r4", text: "Peluk atau minta maaf duluan itu tanda sayang", checked: false }
  ]
};

let state = loadState();
let currentMemoryFilter = "all";
let activeDetailMemoryId = null;
let activeIconSlot = "p1";
let currentTrackIndex = -1;
let isLooping = false;
let peaceQuoteIdx = 0;
let toastTimer = null;

// Timer Marahan State
let timerTotalSeconds = 15 * 60;
let timerRemainingSeconds = 15 * 60;
let timerInterval = null;

// Cache URL sementara untuk file dari IndexedDB
const runtimeBlobUrls = new Map();

function showToast(message) {
  const banner = document.getElementById("toast-banner");
  if (!banner) return;
  banner.textContent = message;
  banner.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    banner.classList.add("hidden");
  }, 2800);
}

/* =========================================================
   1. PENYIMPANAN OFFLINE (LOCALSTORAGE & INDEXEDDB ARRAYBUFFER)
   ========================================================= */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    const parsed = JSON.parse(raw);
    return {
      ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
      ...parsed,
      icons: { ...DEFAULT_STATE.icons, ...(parsed.icons || {}) }
    };
  } catch (err) {
    console.error("Gagal membaca state lokal:", err);
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const badge = document.getElementById("offline-badge");
    if (badge) {
      badge.textContent = navigator.onLine
        ? "● Tersimpan Offline ✓"
        : "● Mode Offline — Data Aman ✓";
    }
    updateStats();
  } catch (err) {
    console.error("Gagal menyimpan state:", err);
  }
}

function openMediaDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveFileToDB(key, file, fallbackMime) {
  const arrayBuffer = await file.arrayBuffer();
  const mimeType = file.type || fallbackMime || "application/octet-stream";
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put({ buffer: arrayBuffer, type: mimeType }, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getBlobUrlFromDB(key, fallbackMime) {
  if (runtimeBlobUrls.has(key)) {
    return runtimeBlobUrls.get(key);
  }
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readonly");
    const req = tx.objectStore(DB_STORE).get(key);
    req.onsuccess = () => {
      const record = req.result;
      if (!record) {
        resolve(null);
        return;
      }
      const blob =
        record instanceof Blob
          ? record
          : new Blob([record.buffer], { type: record.type || fallbackMime });
      const url = URL.createObjectURL(blob);
      runtimeBlobUrls.set(key, url);
      resolve(url);
    };
    req.onerror = () => reject(req.error);
  });
}

async function deleteBlobFromDB(key) {
  if (runtimeBlobUrls.has(key)) {
    URL.revokeObjectURL(runtimeBlobUrls.get(key));
    runtimeBlobUrls.delete(key);
  }
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* =========================================================
   2. TEMA & NAVIGASI TAB
   ========================================================= */
function applyTheme(themeId) {
  const found = THEMES.find((t) => t.id === themeId) || THEMES[0];
  state.theme = found.id;
  document.documentElement.setAttribute("data-theme", found.id);
  document.getElementById("theme-label").textContent = found.label;
  saveState();
}

function initNavigation() {
  const navBtns = document.querySelectorAll(".nav-btn");
  const panels = document.querySelectorAll(".tab-panel");

  navBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      navBtns.forEach((b) => b.classList.remove("active"));
      panels.forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${target}`).classList.add("active");
    });
  });

  document.getElementById("btn-theme-toggle").addEventListener("click", () => {
    const idx = THEMES.findIndex((t) => t.id === state.theme);
    const next = THEMES[(idx + 1) % THEMES.length];
    applyTheme(next.id);
    showToast(`Tema diganti ke Nuansa ${next.label}`);
  });
}

/* =========================================================
   3. BERANDA, IKON PASANGAN & BAR CINTA
   ========================================================= */
function renderHome() {
  document.getElementById("icon-p1").textContent = state.icons.p1;
  document.getElementById("icon-center").textContent = state.icons.center;
  document.getElementById("icon-p2").textContent = state.icons.p2;

  const inputP1 = document.getElementById("name-p1");
  const inputP2 = document.getElementById("name-p2");
  inputP1.value = state.partner1Name;
  inputP2.value = state.partner2Name;

  updateLoveBarUI(state.loveLevel);
  updateStats();
}

function updateLoveBarUI(val) {
  const clamped = Math.max(0, Math.min(100, Number(val)));
  state.loveLevel = clamped;

  document.getElementById("love-bar-fill").style.width = `${clamped}%`;
  document.getElementById("love-percent-text").textContent = `${clamped}%`;
  document.getElementById("love-slider").value = clamped;

  let status = "Bucin Maksimal 🌊💖";
  if (clamped <= 25) status = "Butuh Pelukan & Baikan 🫂";
  else if (clamped <= 50) status = "Lagi Kangen Berat 💭";
  else if (clamped <= 80) status = "Sayang Banget 💕";

  document.getElementById("love-status-text").textContent = status;
  saveState();
}

function updateStats() {
  document.getElementById("stat-memories").textContent = state.memories.length;
  document.getElementById("stat-music").textContent = state.music.length;
  document.getElementById("stat-peace").textContent = state.peaceReminders.length;
}

function initHomeEvents() {
  document.getElementById("name-p1").addEventListener("input", (e) => {
    state.partner1Name = e.target.value || "Aku";
    saveState();
  });

  document.getElementById("name-p2").addEventListener("input", (e) => {
    state.partner2Name = e.target.value || "Kamu";
    saveState();
  });

  document.getElementById("love-slider").addEventListener("input", (e) => {
    updateLoveBarUI(e.target.value);
  });

  document.getElementById("btn-love-minus").addEventListener("click", () => {
    updateLoveBarUI(state.loveLevel - 5);
  });

  document.getElementById("btn-love-plus").addEventListener("click", () => {
    updateLoveBarUI(state.loveLevel + 5);
  });

  document.getElementById("btn-love-boost").addEventListener("click", () => {
    updateLoveBarUI(Math.min(100, state.loveLevel + 10));
    showToast("Cinta terkirim & tersimpan offline! 💖");
    if (navigator.vibrate) navigator.vibrate(80);
  });

  // Pemilih Ikon Pasangan
  ["icon-p1", "icon-center", "icon-p2"].forEach((id) => {
    document.getElementById(id).addEventListener("click", (e) => {
      activeIconSlot = e.currentTarget.dataset.slot;
      const grid = document.getElementById("icon-grid");
      grid.innerHTML = "";
      ICON_CHOICES.forEach((emoji) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "icon-option";
        btn.textContent = emoji;
        btn.addEventListener("click", () => {
          state.icons[activeIconSlot] = emoji;
          saveState();
          renderHome();
          document.getElementById("modal-icon-picker").classList.add("hidden");
          showToast("Ikon berhasil disimpan offline!");
        });
        grid.appendChild(btn);
      });
      document.getElementById("modal-icon-picker").classList.remove("hidden");
    });
  });

  document.getElementById("btn-close-icon-picker").addEventListener("click", () => {
    document.getElementById("modal-icon-picker").classList.add("hidden");
  });
}

/* =========================================================
   4. KENANGAN FOTO & VIDEO + REACTION + KOMENTAR
   ========================================================= */
async function renderMemories() {
  const container = document.getElementById("memories-list");
  container.innerHTML = "";

  const filtered = state.memories.filter((m) => {
    if (currentMemoryFilter === "image") return m.mediaType === "image";
    if (currentMemoryFilter === "video") return m.mediaType === "video";
    if (currentMemoryFilter === "favorite") return Boolean(m.favorite);
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">Belum ada kenangan di kategori ini.<br/>Ketuk tombol <b>+ Tambah</b> untuk menyimpan foto atau video!</div>`;
    return;
  }

  for (const item of filtered) {
    const fallbackMime = item.mediaType === "video" ? "video/mp4" : "image/jpeg";
    const mediaUrl = await getBlobUrlFromDB(item.dbKey, fallbackMime);
    const card = document.createElement("article");
    card.className = "memory-card";

    const reactions = item.reactions || { love: 0, heartEyes: 0, hug: 0, laugh: 0, wave: 0 };
    const commentCount = (item.comments || []).length;

    card.innerHTML = `
      <div class="memory-media-wrap">
        <span class="media-badge">${item.mediaType === "video" ? "🎬 Video" : "📷 Foto"}</span>
        <button type="button" class="fav-badge-btn" title="Favorit">${item.favorite ? "❤️" : "🤍"}</button>
        ${
          mediaUrl
            ? item.mediaType === "video"
              ? `<video src="${mediaUrl}" muted playsinline preload="metadata"></video>`
              : `<img src="${mediaUrl}" alt="${escapeHtml(item.title)}" loading="lazy" />`
            : `<div class="empty-state">Media tidak ditemukan</div>`
        }
      </div>
      <div class="memory-body">
        <div class="memory-title-row">
          <h3>${escapeHtml(item.title)}</h3>
        </div>
        <p class="memory-date">${escapeHtml(item.date)}</p>
        ${item.caption ? `<p class="memory-caption">${escapeHtml(item.caption)}</p>` : ""}
        <div class="reaction-bar">
          <button type="button" class="react-chip" data-r="love">❤️ ${reactions.love}</button>
          <button type="button" class="react-chip" data-r="heartEyes">😍 ${reactions.heartEyes}</button>
          <button type="button" class="react-chip" data-r="hug">🥰 ${reactions.hug}</button>
          <button type="button" class="react-chip" data-r="laugh">😂 ${reactions.laugh}</button>
          <button type="button" class="react-chip" data-r="wave">🌊 ${reactions.wave}</button>
        </div>
        <div class="memory-footer">
          <button type="button" class="btn-soft btn-open-detail">💬 Komentar (${commentCount})</button>
          <button type="button" class="btn-delete-small">Hapus</button>
        </div>
      </div>
    `;

    card.querySelector(".memory-media-wrap").addEventListener("click", () => openMemoryDetail(item.id));
    card.querySelector(".btn-open-detail").addEventListener("click", () => openMemoryDetail(item.id));

    card.querySelector(".fav-badge-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      item.favorite = !item.favorite;
      saveState();
      renderMemories();
    });

    card.querySelectorAll(".react-chip").forEach((chip) => {
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        const key = chip.dataset.r;
        item.reactions[key] = (item.reactions[key] || 0) + 1;
        saveState();
        renderMemories();
      });
    });

    card.querySelector(".btn-delete-small").addEventListener("click", async (e) => {
      e.stopPropagation();
      await deleteBlobFromDB(item.dbKey);
      state.memories = state.memories.filter((m) => m.id !== item.id);
      saveState();
      renderMemories();
      showToast("Kenangan dihapus");
    });

    container.appendChild(card);
  }
}

async function openMemoryDetail(memoryId) {
  const item = state.memories.find((m) => m.id === memoryId);
  if (!item) return;

  activeDetailMemoryId = memoryId;
  const fallbackMime = item.mediaType === "video" ? "video/mp4" : "image/jpeg";
  const mediaUrl = await getBlobUrlFromDB(item.dbKey, fallbackMime);

  document.getElementById("detail-title").textContent = item.title;
  document.getElementById("detail-date").textContent = item.date;
  document.getElementById("detail-caption").textContent = item.caption || "";

  const mediaBox = document.getElementById("detail-media-container");
  if (mediaUrl) {
    mediaBox.innerHTML =
      item.mediaType === "video"
        ? `<video src="${mediaUrl}" controls playsinline></video>`
        : `<img src="${mediaUrl}" alt="${escapeHtml(item.title)}" />`;
  } else {
    mediaBox.innerHTML = "";
  }

  const selectAuthor = document.getElementById("comment-author");
  selectAuthor.options[0].textContent = state.partner1Name;
  selectAuthor.options[1].textContent = state.partner2Name;

  renderDetailReactionsAndComments(item);
  document.getElementById("modal-detail-memory").classList.remove("hidden");
}

function renderDetailReactionsAndComments(item) {
  const rBox = document.getElementById("detail-reactions");
  const reactions = item.reactions || { love: 0, heartEyes: 0, hug: 0, laugh: 0, wave: 0 };
  const reactionMap = [
    ["love", "❤️"],
    ["heartEyes", "😍"],
    ["hug", "🥰"],
    ["laugh", "😂"],
    ["wave", "🌊"]
  ];

  rBox.innerHTML = "";
  reactionMap.forEach(([key, emoji]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "react-chip";
    btn.textContent = `${emoji} ${reactions[key] || 0}`;
    btn.addEventListener("click", () => {
      item.reactions[key] = (item.reactions[key] || 0) + 1;
      saveState();
      renderDetailReactionsAndComments(item);
      renderMemories();
    });
    rBox.appendChild(btn);
  });

  const cList = document.getElementById("detail-comments-list");
  cList.innerHTML = "";
  const comments = item.comments || [];

  if (comments.length === 0) {
    cList.innerHTML = `<p class="section-sub">Belum ada komentar. Jadilah yang pertama berkomentar!</p>`;
    return;
  }

  comments.forEach((c) => {
    const senderName = c.author === "p2" ? state.partner2Name : state.partner1Name;
    const div = document.createElement("div");
    div.className = "comment-bubble";
    div.innerHTML = `
      <div class="comment-head">
        <span>${escapeHtml(senderName)} • ${escapeHtml(c.time)}</span>
        <button type="button" class="btn-delete-small" style="padding:2px 6px;">✕</button>
      </div>
      <div>${escapeHtml(c.text)}</div>
    `;
    div.querySelector("button").addEventListener("click", () => {
      item.comments = item.comments.filter((x) => x.id !== c.id);
      saveState();
      renderDetailReactionsAndComments(item);
      renderMemories();
    });
    cList.appendChild(div);
  });
}

function initMemoryEvents() {
  document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      currentMemoryFilter = pill.dataset.filter;
      renderMemories();
    });
  });

  const dateInput = document.getElementById("memory-date");
  dateInput.value = new Date().toISOString().split("T")[0];

  document.getElementById("btn-open-add-memory").addEventListener("click", () => {
    document.getElementById("modal-add-memory").classList.remove("hidden");
  });

  document.getElementById("btn-close-add-memory").addEventListener("click", () => {
    document.getElementById("modal-add-memory").classList.add("hidden");
  });

  document.getElementById("btn-close-detail-memory").addEventListener("click", () => {
    const vid = document.querySelector("#detail-media-container video");
    if (vid) vid.pause();
    document.getElementById("modal-detail-memory").classList.add("hidden");
  });

  document.getElementById("form-add-memory").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById("memory-file");
    const file = fileInput.files[0];
    if (!file) return;

    const btnSave = document.getElementById("btn-save-memory");
    btnSave.disabled = true;
    btnSave.textContent = "Menyimpan...";

    try {
      const id = `mem_${Date.now()}`;
      const dbKey = `media_${id}`;
      const mediaType = file.type.startsWith("video/") ? "video" : "image";

      await saveFileToDB(dbKey, file, mediaType === "video" ? "video/mp4" : "image/jpeg");

      state.memories.unshift({
        id,
        dbKey,
        mediaType,
        title: document.getElementById("memory-title").value.trim(),
        date: document.getElementById("memory-date").value,
        caption: document.getElementById("memory-caption").value.trim(),
        favorite: false,
        reactions: { love: 1, heartEyes: 0, hug: 0, laugh: 0, wave: 0 },
        comments: []
      });

      saveState();
      e.target.reset();
      dateInput.value = new Date().toISOString().split("T")[0];
      document.getElementById("modal-add-memory").classList.add("hidden");
      await renderMemories();
      showToast("Kenangan berhasil disimpan offline! 💖");
    } catch (err) {
      console.error(err);
      showToast("Gagal menyimpan media. Cek ruang penyimpanan HP.");
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = "Simpan Kenangan";
    }
  });

  document.getElementById("form-add-comment").addEventListener("submit", (e) => {
    e.preventDefault();
    const item = state.memories.find((m) => m.id === activeDetailMemoryId);
    const input = document.getElementById("comment-input");
    const text = input.value.trim();
    if (!item || !text) return;

    const now = new Date();
    const timeStr = now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

    item.comments.push({
      id: `cmt_${Date.now()}`,
      author: document.getElementById("comment-author").value,
      text,
      time: timeStr
    });

    input.value = "";
    saveState();
    renderDetailReactionsAndComments(item);
    renderMemories();
  });
}

/* =========================================================
   5. PEMUTAR MUSIK OFFLINE (PUTAR & HAPUS TANPA BUG)
   ========================================================= */
function renderMusicList() {
  const list = document.getElementById("music-list");
  list.innerHTML = "";

  if (state.music.length === 0) {
    list.innerHTML = `<div class="empty-state">Daftar lagu masih kosong.<br/>Tambahkan file MP3 dari HP atau tempel link audio di atas!</div>`;
    return;
  }

  state.music.forEach((track, index) => {
    const row = document.createElement("div");
    row.className = `track-item ${index === currentTrackIndex ? "playing" : ""}`;
    row.innerHTML = `
      <div class="track-meta">
        <div class="track-title">${index === currentTrackIndex ? "🔊 " : "🎵 "}${escapeHtml(track.title)}</div>
        <div class="track-sub">${track.sourceType === "file" ? "File Offline HP" : "Link Audio Online"}</div>
      </div>
      <button type="button" class="btn-delete-small" title="Hapus Lagu">Hapus</button>
    `;

    row.addEventListener("click", () => {
      playTrack(index);
    });

    row.querySelector(".btn-delete-small").addEventListener("click", async (e) => {
      e.stopPropagation();
      await deleteTrack(track.id);
    });

    list.appendChild(row);
  });
}

async function playTrack(index) {
  if (index < 0 || index >= state.music.length) return;
  const track = state.music[index];
  const audio = document.getElementById("audio-player");

  currentTrackIndex = index;
  document.getElementById("now-playing-title").textContent = track.title;
  document.getElementById("now-playing-sub").textContent = "Memuat audio...";
  renderMusicList();

  try {
    let srcUrl = track.url;
    if (track.sourceType === "file") {
      srcUrl = await getBlobUrlFromDB(track.dbKey, "audio/mpeg");
    }

    if (!srcUrl) {
      document.getElementById("now-playing-sub").textContent = "File audio tidak ditemukan di HP";
      return;
    }

    audio.pause();
    audio.src = srcUrl;
    audio.loop = isLooping;
    audio.load();
    await audio.play();

    document.getElementById("now-playing-sub").textContent =
      track.sourceType === "file" ? "Diputar Offline dari HP 🎵" : "Diputar dari Link";
    document.getElementById("btn-play-pause").textContent = "⏸";
    document.getElementById("vinyl-disc").classList.add("spinning");
  } catch (err) {
    console.error("Gagal memutar audio:", err);
    document.getElementById("now-playing-sub").textContent =
      "Gagal memutar! Pastikan file audio valid atau link berakhiran .mp3";
    document.getElementById("btn-play-pause").textContent = "▶";
    document.getElementById("vinyl-disc").classList.remove("spinning");
  }
}

async function deleteTrack(trackId) {
  const idx = state.music.findIndex((t) => t.id === trackId);
  if (idx === -1) return;

  const track = state.music[idx];
  const audio = document.getElementById("audio-player");

  if (idx === currentTrackIndex) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    currentTrackIndex = -1;
    document.getElementById("now-playing-title").textContent = "Belum ada lagu diputar";
    document.getElementById("now-playing-sub").textContent = "Lagu telah dihapus";
    document.getElementById("btn-play-pause").textContent = "▶";
    document.getElementById("vinyl-disc").classList.remove("spinning");
  } else if (idx < currentTrackIndex) {
    currentTrackIndex -= 1;
  }

  if (track.sourceType === "file" && track.dbKey) {
    await deleteBlobFromDB(track.dbKey);
  }

  state.music.splice(idx, 1);
  saveState();
  renderMusicList();
  showToast("Lagu berhasil dihapus");
}

function formatTime(sec) {
  if (!Number.isFinite(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function initMusicEvents() {
  const audio = document.getElementById("audio-player");
  const seek = document.getElementById("music-seek");

  // Tambah dari File HP
  document.getElementById("form-add-music-file").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById("music-file-input");
    const file = fileInput.files[0];
    if (!file) return;

    const btnSave = document.getElementById("btn-save-music-file");
    btnSave.disabled = true;
    btnSave.textContent = "Menyimpan lagu...";

    try {
      const customTitle = document.getElementById("music-file-title").value.trim();
      const cleanName = file.name.replace(/\.[^/.]+$/, "");
      const id = `trk_${Date.now()}`;
      const dbKey = `audio_${id}`;

      await saveFileToDB(dbKey, file, "audio/mpeg");

      state.music.push({
        id,
        dbKey,
        title: customTitle || cleanName,
        sourceType: "file",
        url: ""
      });

      saveState();
      e.target.reset();
      renderMusicList();
      showToast("Lagu disimpan & langsung diputar! 🎵");
      await playTrack(state.music.length - 1);
    } catch (err) {
      console.error(err);
      showToast("Gagal menyimpan file audio.");
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = "+ Simpan Lagu dari HP";
    }
  });

  // Tambah dari Link URL
  document.getElementById("form-add-music-url").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = document.getElementById("music-url-title").value.trim();
    const url = document.getElementById("music-url-input").value.trim();
    if (!title || !url) return;

    state.music.push({
      id: `trk_${Date.now()}`,
      title,
      sourceType: "url",
      url
    });

    saveState();
    e.target.reset();
    renderMusicList();
    playTrack(state.music.length - 1);
  });

  document.getElementById("btn-play-pause").addEventListener("click", () => {
    if (state.music.length === 0) return;
    if (currentTrackIndex === -1) {
      playTrack(0);
      return;
    }
    if (audio.paused) {
      audio.play();
      document.getElementById("btn-play-pause").textContent = "⏸";
      document.getElementById("vinyl-disc").classList.add("spinning");
    } else {
      audio.pause();
      document.getElementById("btn-play-pause").textContent = "▶";
      document.getElementById("vinyl-disc").classList.remove("spinning");
    }
  });

  document.getElementById("btn-prev-track").addEventListener("click", () => {
    if (state.music.length === 0) return;
    const prev = (currentTrackIndex - 1 + state.music.length) % state.music.length;
    playTrack(prev);
  });

  document.getElementById("btn-next-track").addEventListener("click", () => {
    if (state.music.length === 0) return;
    const next = (currentTrackIndex + 1) % state.music.length;
    playTrack(next);
  });

  document.getElementById("btn-loop-track").addEventListener("click", (e) => {
    isLooping = !isLooping;
    audio.loop = isLooping;
    e.currentTarget.classList.toggle("active-loop", isLooping);
    showToast(isLooping ? "Ulangi lagu aktif 🔁" : "Ulangi lagu dimatikan");
  });

  audio.addEventListener("timeupdate", () => {
    document.getElementById("music-current-time").textContent = formatTime(audio.currentTime);
    document.getElementById("music-duration").textContent = formatTime(audio.duration);
    if (audio.duration) {
      seek.value = (audio.currentTime / audio.duration) * 100;
    }
  });

  seek.addEventListener("input", () => {
    if (audio.duration) {
      audio.currentTime = (seek.value / 100) * audio.duration;
    }
  });

  audio.addEventListener("ended", () => {
    if (!isLooping && state.music.length > 0) {
      const next = (currentTrackIndex + 1) % state.music.length;
      playTrack(next);
    }
  });
}

/* =========================================================
   6. REMINDER KALAU LAGI MARAHAN (MODE BAIKAN)
   ========================================================= */
function playOfflineChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.25 + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.25);
      osc.stop(ctx.currentTime + idx * 0.25 + 0.65);
    });
  } catch (e) {
    // Abaikan jika audio dibatasi
  }
  if (navigator.vibrate) {
    navigator.vibrate([250, 120, 250, 120, 400]);
  }
}

function updateTimerDisplay() {
  const m = Math.floor(timerRemainingSeconds / 60);
  const s = timerRemainingSeconds % 60;
  document.getElementById("timer-display").textContent =
    `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
}

function setPeaceTimerMinutes(minutes) {
  clearInterval(timerInterval);
  timerInterval = null;
  timerTotalSeconds = minutes * 60;
  timerRemainingSeconds = timerTotalSeconds;
  updateTimerDisplay();
  document.getElementById("timer-status").textContent = `Diatur ke ${minutes} menit waktu tenang`;
}

function renderPeaceReminders() {
  const list = document.getElementById("peace-reminders-list");
  list.innerHTML = "";

  state.peaceReminders.forEach((rem) => {
    const row = document.createElement("div");
    row.className = "reminder-item";
    row.innerHTML = `
      <label class="reminder-left ${rem.checked ? "done" : ""}">
        <input type="checkbox" ${rem.checked ? "checked" : ""} />
        <span>${escapeHtml(rem.text)}</span>
      </label>
      <button type="button" class="btn-delete-small">✕</button>
    `;

    row.querySelector("input").addEventListener("change", (e) => {
      rem.checked = e.target.checked;
      saveState();
      renderPeaceReminders();
    });

    row.querySelector("button").addEventListener("click", () => {
      state.peaceReminders = state.peaceReminders.filter((r) => r.id !== rem.id);
      saveState();
      renderPeaceReminders();
    });

    list.appendChild(row);
  });
}

function initPeaceEvents() {
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      setPeaceTimerMinutes(Number(btn.dataset.minutes));
    });
  });

  document.getElementById("btn-set-custom-timer").addEventListener("click", () => {
    const val = Number(document.getElementById("custom-timer-minutes").value);
    if (val >= 1 && val <= 180) {
      document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
      setPeaceTimerMinutes(val);
    }
  });

  document.getElementById("btn-timer-start").addEventListener("click", () => {
    if (timerInterval) return;
    document.getElementById("timer-status").textContent = "Waktu tenang sedang berjalan... 🌊";
    timerInterval = setInterval(() => {
      if (timerRemainingSeconds > 0) {
        timerRemainingSeconds -= 1;
        updateTimerDisplay();
      } else {
        clearInterval(timerInterval);
        timerInterval = null;
        document.getElementById("timer-status").textContent = "Waktu tenang selesai! Yuk baikan 💖";
        playOfflineChime();
        showToast("Waktu tenang selesai! Yuk ngobrol baik-baik lagi 💖");
      }
    }, 1000);
  });

  document.getElementById("btn-timer-pause").addEventListener("click", () => {
    clearInterval(timerInterval);
    timerInterval = null;
    document.getElementById("timer-status").textContent = "Timer dijeda";
  });

  document.getElementById("btn-timer-reset").addEventListener("click", () => {
    clearInterval(timerInterval);
    timerInterval = null;
    timerRemainingSeconds = timerTotalSeconds;
    updateTimerDisplay();
    document.getElementById("timer-status").textContent = "Timer diulang";
  });

  document.getElementById("btn-next-peace-quote").addEventListener("click", () => {
    peaceQuoteIdx = (peaceQuoteIdx + 1) % PEACE_QUOTES.length;
    document.getElementById("peace-quote-text").textContent = PEACE_QUOTES[peaceQuoteIdx];
  });

  document.getElementById("btn-copy-peace-quote").addEventListener("click", async () => {
    const text = document.getElementById("peace-quote-text").textContent;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Pesan ajak baikan disalin! Tinggal tempel di chat 💖");
    } catch {
      showToast(text);
    }
  });

  document.getElementById("form-add-reminder").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("reminder-input");
    const text = input.value.trim();
    if (!text) return;

    state.peaceReminders.unshift({
      id: `rem_${Date.now()}`,
      text,
      checked: false
    });
    input.value = "";
    saveState();
    renderPeaceReminders();
    showToast("Reminder ditambahkan!");
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* =========================================================
   7. INISIALISASI APLIKASI SAAT DIBUKA & STATUS OFFLINE
   ========================================================= */
window.addEventListener("online", saveState);
window.addEventListener("offline", saveState);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveState();
});

document.addEventListener("DOMContentLoaded", async () => {
  applyTheme(state.theme);
  initNavigation();
  initHomeEvents();
  initMemoryEvents();
  initMusicEvents();
  initPeaceEvents();

  renderHome();
  await renderMemories();
  renderMusicList();
  renderPeaceReminders();
  updateTimerDisplay();
});
