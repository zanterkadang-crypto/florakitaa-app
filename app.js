import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import {
  getFirestore, collection, addDoc, deleteDoc, doc,
  onSnapshot, setDoc, query, orderBy
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";

// 1. KONFIGURASI SERVER FIREBASE (florakita-f80f9)
const firebaseConfig = {
  apiKey: "AIzaSyASEAUEP7XSn2u13jiKciNRQPhJDq6gWTI",
  authDomain: "florakita-f80f9.firebaseapp.com",
  projectId: "florakita-f80f9",
  storageBucket: "florakita-f80f9.firebasestorage.app",
  messagingSenderId: "1056000699323",
  appId: "1:1056000699323:web:a41aa5d57a8db1c0e0329e",
  measurementId: "G-6WRF64NLXB"
};

const FIXED_PIN = "0424";
let currentPinInput = "";
let currentDeviceRole = localStorage.getItem("florakita_device_role") || "user1";
let soundEnabled = localStorage.getItem("florakita_sfx") !== "off";

// 2. MESIN EFEK SUARA INTERAKTIF
let sfxCtx = null;
function playTone(freq, duration = 0.12, type = "sine", vol = 0.08, delay = 0) {
  if (!soundEnabled) return;
  try {
    if (!sfxCtx) sfxCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (sfxCtx.state === "suspended") sfxCtx.resume();
    const osc = sfxCtx.createOscillator();
    const gain = sfxCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, sfxCtx.currentTime + delay);
    gain.gain.setValueAtTime(vol, sfxCtx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.0001, sfxCtx.currentTime + delay + duration);
    osc.connect(gain);
    gain.connect(sfxCtx.destination);
    osc.start(sfxCtx.currentTime + delay);
    osc.stop(sfxCtx.currentTime + delay + duration);
  } catch (e) {}
}

const SoundFX = {
  tap: () => playTone(680, 0.07, "sine", 0.06),
  open: () => { playTone(523.25, 0.14, "sine", 0.07, 0); playTone(659.25, 0.14, "sine", 0.07, 0.06); playTone(783.99, 0.2, "sine", 0.07, 0.12); },
  success: () => { playTone(523.25, 0.12, "triangle", 0.09, 0); playTone(659.25, 0.12, "triangle", 0.09, 0.08); playTone(783.99, 0.12, "triangle", 0.09, 0.16); playTone(1046.5, 0.28, "triangle", 0.09, 0.24); },
  error: () => { playTone(310, 0.15, "sawtooth", 0.05, 0); playTone(230, 0.22, "sawtooth", 0.05, 0.12); },
  sparkle: () => { playTone(880, 0.12, "sine", 0.07, 0); playTone(1318.5, 0.22, "sine", 0.07, 0.07); }
};
window.playTapSound = () => SoundFX.tap();

// 3. DATA BERSAMA DI SERVER FIREBASE
let sharedState = {
  coupleNames: "Aku & Kamu",
  startDate: "2024-04-24",
  theme: "sakura",
  wallpaperUrl: "",
  customIcons: {},
  user1Name: "User 1 (Aku)",
  user2Name: "User 2 (Kamu)",
  user1Points: 10,
  user2Points: 10,
  calendarEvents: [{ title: "Hari Spesial Kita", date: "2026-12-04", icon: "💖" }],
  letters: [{ sender: "FloraKita", title: "Selamat Datang di Taman Kita", body: "Semua foto, tema, kalender, dan bar cinta di sini tersinkron otomatis di kedua HP!" }],
  dreams: [{ text: "Piknik sore di taman bunga", done: false }, { text: "Liburan berdua melihat matahari terbenam", done: false }],
  customSongs: [],
  gardenWaterCount: 1,
  quizQuestions: [{ q: "Siapa yang paling sering bilang kangen duluan?", opts: ["Aku dong pastinya", "Kamu yang paling manja", "Sama-sama kangen terus"], correct: 2 }],
  coupons: [{ title: "Kupon Bebas Pilih Makanan", claimed: false }, { title: "Kupon Peluk Hangat Sepuasnya", claimed: false }]
};

let allPhotos = [];
let activePhotoCategory = "bersama";
let db = null;
let isCloudConnected = false;

// 4. KONEKSI REAL-TIME FIREBASE
function initCloudSync() {
  const badge = document.getElementById("sync-status-badge");
  try {
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    isCloudConnected = true;

    onSnapshot(doc(db, "florakita_app", "shared_state"), (docSnap) => {
      badge.textContent = "● Terhubung Server Bersama";
      badge.className = "text-[10px] font-semibold text-emerald-600 flex items-center gap-1";
      if (docSnap.exists()) {
        sharedState = { ...sharedState, ...docSnap.data() };
      } else {
        setDoc(doc(db, "florakita_app", "shared_state"), sharedState);
      }
      applyThemeAndWallpaper();
      renderAllViews();
    }, () => {
      badge.textContent = "● Aktifkan Firestore Test Mode di Firebase";
      badge.className = "text-[10px] font-semibold text-rose-600 flex items-center gap-1";
      renderAllViews();
    });

    const photosQuery = query(collection(db, "florakita_photos"), orderBy("createdAt", "desc"));
    onSnapshot(photosQuery, (snapshot) => {
      allPhotos = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      renderPhotos();
    });
  } catch (err) {
    badge.textContent = "● Gagal terhubung ke server";
    renderAllViews();
  }
}

async function saveSharedState() {
  applyThemeAndWallpaper();
  renderAllViews();
  if (isCloudConnected && db) {
    await setDoc(doc(db, "florakita_app", "shared_state"), sharedState, { merge: true });
  }
}

function addLovePoints(points) {
  if (currentDeviceRole === "user1") sharedState.user1Points = (sharedState.user1Points || 0) + points;
  else sharedState.user2Points = (sharedState.user2Points || 0) + points;
}

window.switchDeviceUser = () => {
  SoundFX.tap();
  currentDeviceRole = currentDeviceRole === "user1" ? "user2" : "user1";
  localStorage.setItem("florakita_device_role", currentDeviceRole);
  renderLoveBar();
};

// 5. TEMA, WALLPAPER, & CROPPER IKON 19:6 -> 1:1
const themes = {
  sakura: { primary: "#ec4899", dark: "#db2777", soft: "#fce7f3", bg1: "#fff1f2", bg2: "#fce7f3", bg3: "#f0fdf4", text: "#374151", card: "rgba(255,255,255,0.85)" },
  lavender: { primary: "#8b5cf6", dark: "#7c3aed", soft: "#ede9fe", bg1: "#f5f3ff", bg2: "#ede9fe", bg3: "#fdf4ff", text: "#374151", card: "rgba(255,255,255,0.85)" },
  sage: { primary: "#10b981", dark: "#059669", soft: "#d1fae5", bg1: "#ecfdf5", bg2: "#d1fae5", bg3: "#f0fdfa", text: "#374151", card: "rgba(255,255,255,0.85)" },
  peach: { primary: "#f97316", dark: "#ea580c", soft: "#ffedd5", bg1: "#fff7ed", bg2: "#ffedd5", bg3: "#fef2f2", text: "#374151", card: "rgba(255,255,255,0.85)" },
  midnight: { primary: "#f43f5e", dark: "#fb7185", soft: "rgba(244,63,94,0.2)", bg1: "#0f172a", bg2: "#1e1b4b", bg3: "#31102f", text: "#f8fafc", card: "rgba(30,41,59,0.82)" }
};

function applyThemeAndWallpaper() {
  const t = themes[sharedState.theme] || themes.sakura;
  const root = document.documentElement.style;
  root.setProperty("--theme-primary", t.primary);
  root.setProperty("--theme-dark", t.dark);
  root.setProperty("--theme-soft", t.soft);
  root.setProperty("--theme-bg-1", t.bg1);
  root.setProperty("--theme-bg-2", t.bg2);
  root.setProperty("--theme-bg-3", t.bg3);
  root.setProperty("--theme-text", t.text);
  root.setProperty("--card-bg", t.card);

  const body = document.getElementById("main-body");
  body.style.backgroundImage = sharedState.wallpaperUrl
    ? `url('${sharedState.wallpaperUrl}')`
    : `linear-gradient(135deg, ${t.bg1} 0%, ${t.bg2} 50%, ${t.bg3} 100%)`;
}

window.setAppTheme = (themeKey) => { SoundFX.sparkle(); sharedState.theme = themeKey; saveSharedState(); };
window.toggleSoundFX = () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem("florakita_sfx", soundEnabled ? "on" : "off");
  if (soundEnabled) SoundFX.success();
  document.getElementById("sfx-toggle-btn").textContent = soundEnabled ? "Aktif (ON)" : "Mati (OFF)";
};
window.saveUserNames = () => {
  SoundFX.sparkle();
  const u1 = document.getElementById("set-u1-name").value.trim();
  const u2 = document.getElementById("set-u2-name").value.trim();
  if (u1) sharedState.user1Name = u1;
  if (u2) sharedState.user2Name = u2;
  saveSharedState();
  alert("Nama User 1 & User 2 berhasil diperbarui!");
};
window.setPresetWallpaper = (url) => { SoundFX.sparkle(); sharedState.wallpaperUrl = url; saveSharedState(); };
window.uploadCustomWallpaper = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  SoundFX.sparkle();
  sharedState.wallpaperUrl = await compressImageToDataURL(file, 720, 0.65);
  saveSharedState();
};

let rawIconImageObj = null;
window.openIconCropper = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      rawIconImageObj = img;
      document.getElementById("crop-x-slider").value = 50;
      document.getElementById("crop-y-slider").value = 50;
      document.getElementById("crop-zoom-slider").value = 100;
      document.getElementById("icon-cropper-modal").classList.remove("hidden");
      window.updateCropPreview();
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
};

window.updateCropPreview = () => {
  if (!rawIconImageObj) return;
  const canvas = document.getElementById("icon-crop-canvas");
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  const xPct = parseInt(document.getElementById("crop-x-slider").value) / 100;
  const yPct = parseInt(document.getElementById("crop-y-slider").value) / 100;
  const zoom = parseInt(document.getElementById("crop-zoom-slider").value) / 100;

  document.getElementById("crop-x-val").textContent = Math.round(xPct * 100) + "%";
  document.getElementById("crop-y-val").textContent = Math.round(yPct * 100) + "%";
  document.getElementById("crop-zoom-val").textContent = zoom.toFixed(1) + "x";

  ctx.clearRect(0, 0, size, size);
  const minSide = Math.min(rawIconImageObj.width, rawIconImageObj.height);
  const finalScale = (size / minSide) * zoom;
  const drawW = rawIconImageObj.width * finalScale;
  const drawH = rawIconImageObj.height * finalScale;
  ctx.drawImage(rawIconImageObj, -Math.max(0, drawW - size) * xPct, -Math.max(0, drawH - size) * yPct, drawW, drawH);
};

window.saveCroppedIcon = () => {
  SoundFX.success();
  const targetApp = document.getElementById("custom-icon-target").value;
  if (!sharedState.customIcons) sharedState.customIcons = {};
  sharedState.customIcons[targetApp] = document.getElementById("icon-crop-canvas").toDataURL("image/jpeg", 0.78);
  saveSharedState();
  window.closeIconCropper();
};
window.closeIconCropper = () => document.getElementById("icon-cropper-modal").classList.add("hidden");
window.resetCustomIcon = () => {
  SoundFX.tap();
  const targetApp = document.getElementById("custom-icon-target").value;
  if (sharedState.customIcons && sharedState.customIcons[targetApp]) {
    delete sharedState.customIcons[targetApp];
    saveSharedState();
  }
};

// 6. LOGIN PIN (0424)
window.pressPin = (digit) => {
  if (currentPinInput.length >= 4) return;
  SoundFX.tap();
  currentPinInput += digit;
  updatePinDots();
  if (currentPinInput.length === 4) {
    if (currentPinInput === FIXED_PIN) {
      SoundFX.success();
      document.getElementById("login-screen").classList.add("hidden");
      currentPinInput = "";
      updatePinDots();
      addLovePoints(2);
      saveSharedState();
      checkCalendarReminders();
    } else {
      SoundFX.error();
      const dots = document.getElementById("pin-dots");
      const msg = document.getElementById("pin-error-msg");
      dots.classList.add("animate-shake");
      msg.textContent = "Kode rahasia salah, coba lagi ya 🌸";
      setTimeout(() => { dots.classList.remove("animate-shake"); currentPinInput = ""; updatePinDots(); msg.textContent = ""; }, 600);
    }
  }
};
window.backspacePin = () => { SoundFX.tap(); currentPinInput = currentPinInput.slice(0, -1); updatePinDots(); };
window.clearPin = () => { SoundFX.tap(); currentPinInput = ""; updatePinDots(); };
window.lockApp = () => { SoundFX.tap(); currentPinInput = ""; updatePinDots(); document.getElementById("login-screen").classList.remove("hidden"); };
function updatePinDots() {
  document.querySelectorAll(".pin-dot").forEach((dot, idx) => {
    dot.classList.toggle("bg-pink-500", idx < currentPinInput.length);
    dot.classList.toggle("scale-125", idx < currentPinInput.length);
    dot.classList.toggle("bg-white", idx >= currentPinInput.length);
  });
}

// 7. LAUNCHER & BAR CINTA
const launcherItems = [
  { id: "memories", label: "Kenangan", emoji: "📸", gradient: "from-rose-400 to-pink-600" },
  { id: "calendar", label: "Kalender", emoji: "📅", gradient: "from-red-400 to-pink-500" },
  { id: "timer", label: "Waktu Kita", emoji: "⏳", gradient: "from-pink-400 to-fuchsia-600" },
  { id: "letters", label: "Surat Cinta", emoji: "💌", gradient: "from-purple-400 to-indigo-500" },
  { id: "music", label: "Musik Kita", emoji: "🎵", gradient: "from-amber-400 to-orange-500" },
  { id: "dreams", label: "Impian", emoji: "🌻", gradient: "from-yellow-400 to-amber-500" },
  { id: "garden", label: "Taman Hati", emoji: "🌱", gradient: "from-emerald-400 to-teal-600" },
  { id: "game", label: "Game & Kuis", emoji: "🎮", gradient: "from-sky-400 to-blue-600" },
  { id: "coupons", label: "Kupon & Roda", emoji: "🎟️", gradient: "from-rose-500 to-red-600" }
];
const subViews = ["memories", "calendar", "settings", "timer", "letters", "music", "dreams", "garden", "game", "coupons"];

window.openApp = (appName) => {
  SoundFX.open();
  document.getElementById("home-screen").classList.add("hidden");
  document.getElementById("home-brand").classList.add("hidden");
  document.getElementById("btn-back-home").classList.remove("hidden");
  subViews.forEach(v => document.getElementById(`view-${v}`).classList.add("hidden"));
  document.getElementById(`view-${appName}`).classList.remove("hidden");
  if (appName === "game") window.startPetalGame();
  if (appName === "calendar") renderCalendar();
};

window.goHome = () => {
  SoundFX.tap();
  subViews.forEach(v => document.getElementById(`view-${v}`).classList.add("hidden"));
  document.getElementById("btn-back-home").classList.add("hidden");
  document.getElementById("home-brand").classList.remove("hidden");
  document.getElementById("home-screen").classList.remove("hidden");
};

window.editCoupleNames = () => {
  SoundFX.tap();
  const newNames = prompt("Masukkan nama panggilan kalian berdua:", sharedState.coupleNames);
  if (newNames && newNames.trim()) { sharedState.coupleNames = newNames.trim(); saveSharedState(); }
};

function renderLauncherIcons() {
  const customIcons = sharedState.customIcons || {};
  document.getElementById("launcher-grid").innerHTML = launcherItems.map(item => `
    <button onclick="openApp('${item.id}')" class="flex flex-col items-center gap-1.5">
      <div class="app-squircle w-16 h-16 bg-gradient-to-br ${item.gradient} flex items-center justify-center shadow-md text-white">
        ${customIcons[item.id] ? `<img src="${customIcons[item.id]}" class="w-full h-full object-cover">` : `<span class="text-2xl">${item.emoji}</span>`}
      </div>
      <span class="text-[11px] font-bold text-center leading-tight">${item.label}</span>
    </button>
  `).join("");
}

function renderLoveBar() {
  const p1 = sharedState.user1Points || 0;
  const p2 = sharedState.user2Points || 0;
  const total = Math.max(1, p1 + p2);
  const pct1 = Math.round((p1 / total) * 100);
  const pct2 = 100 - pct1;
  document.getElementById("u1-label").textContent = sharedState.user1Name || "User 1";
  document.getElementById("u2-label").textContent = sharedState.user2Name || "User 2";
  document.getElementById("u1-pts-text").textContent = `${p1} Poin (${pct1}%)`;
  document.getElementById("u2-pts-text").textContent = `${p2} Poin (${pct2}%)`;
  document.getElementById("u1-bar").style.width = `${pct1}%`;
  document.getElementById("u2-bar").style.width = `${pct2}%`;
  const roleName = currentDeviceRole === "user1" ? (sharedState.user1Name || "User 1") : (sharedState.user2Name || "User 2");
  document.getElementById("device-role-badge").textContent = `HP ini: ${roleName} ⇄`;
}

// 8. KALENDER & PENGINGAT
let calCurrentDate = new Date();
window.changeCalendarMonth = (delta) => { SoundFX.tap(); calCurrentDate.setMonth(calCurrentDate.getMonth() + delta); renderCalendar(); };
window.requestNotifPermission = async () => {
  SoundFX.tap();
  if (!("Notification" in window)) return alert("Perangkat ini menggunakan pengingat banner otomatis di dalam aplikasi.");
  const perm = await Notification.requestPermission();
  if (perm === "granted") { SoundFX.success(); new Notification("FloraKita 🌸", { body: "Pengingat hari penting berhasil diaktifkan!" }); }
};
window.addCalendarEvent = (e) => {
  e.preventDefault();
  SoundFX.sparkle();
  if (!sharedState.calendarEvents) sharedState.calendarEvents = [];
  sharedState.calendarEvents.push({
    title: document.getElementById("cal-event-title").value.trim(),
    date: document.getElementById("cal-event-date").value,
    icon: document.getElementById("cal-event-icon").value
  });
  addLovePoints(5);
  e.target.reset();
  saveSharedState();
  renderCalendar();
};
window.deleteCalendarEvent = (idx) => { SoundFX.tap(); sharedState.calendarEvents.splice(idx, 1); saveSharedState(); renderCalendar(); };
function checkCalendarReminders() {
  const today = new Date();
  const todayStr = today.toISOString().split("T")[0];
  const tomorrow = new Date(today.getTime() + 86400000);
  const tomorrowStr = tomorrow.toISOString().split("T")[0];

  const events = sharedState.calendarEvents || [];
  const todayEvents = events.filter(ev => ev.date === todayStr);
  const tomorrowEvents = events.filter(ev => ev.date === tomorrowStr);

  if (todayEvents.length > 0 || tomorrowEvents.length > 0) {
    const isToday = todayEvents.length > 0;
    const targetEv = isToday ? todayEvents[0] : tomorrowEvents[0];
    const msg = isToday
      ? `${targetEv.icon} Hari Ini: ${targetEv.title}!`
      : `${targetEv.icon} Besok (H-1): ${targetEv.title}!`;
    document.getElementById("reminder-banner-text").textContent = msg;
    document.getElementById("reminder-banner").classList.remove("hidden");
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Pengingat FloraKita 🌸", { body: msg });
    }
  }
}
function renderCalendar() {
  const year = calCurrentDate.getFullYear(), month = calCurrentDate.getMonth();
  const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  document.getElementById("calendar-month-label").textContent = `${monthNames[month]} ${year}`;
  const firstDay = new Date(year, month, 1).getDay(), daysInMonth = new Date(year, month + 1, 0).getDate();
  const events = sharedState.calendarEvents || [];
  let cells = "<div></div>".repeat(firstDay);
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const hasEvent = events.find(ev => ev.date === dateStr);
    cells += `<div onclick="document.getElementById('cal-event-date').value='${dateStr}'; playTapSound();" class="py-2 rounded-xl text-xs font-bold cursor-pointer ${hasEvent ? "theme-bg-primary text-white shadow" : "hover:bg-black/5"}">${d}${hasEvent ? `<div class="text-[9px] leading-none">${hasEvent.icon}</div>` : ""}</div>`;
  }
  document.getElementById("calendar-days-grid").innerHTML = cells;
  document.getElementById("calendar-events-list").innerHTML = events.map((ev, idx) => `
    <div class="glass-card rounded-2xl p-3 flex items-center justify-between">
      <div><p class="text-xs font-bold">${ev.icon} ${ev.title}</p><p class="text-[10px] opacity-70">📅 ${ev.date}</p></div>
      <button onclick="deleteCalendarEvent(${idx})" class="text-xs text-rose-500 font-bold px-2 py-1">Hapus</button>
    </div>
  `).join("");
}

// 9. KENANGAN & FOTO
function compressImageToDataURL(file, maxWidth = 800, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let w = img.width, h = img.height;
        if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

window.switchPhotoCategory = (cat) => {
  SoundFX.tap();
  activePhotoCategory = cat;
  const titles = { bersama: "Foto Bersama", liburan: "Foto Liburan", tempat: "Foto Tempat", pribadi: "Foto Pribadi" };
  document.getElementById("memories-category-title").textContent = titles[cat];
  document.querySelectorAll(".photo-tab-btn").forEach(btn => {
    btn.className = btn.dataset.cat === cat
      ? "photo-tab-btn flex flex-col items-center py-1 px-3 rounded-2xl theme-text-primary theme-bg-soft font-bold text-[11px]"
      : "photo-tab-btn flex flex-col items-center py-1 px-3 rounded-2xl opacity-70 font-semibold text-[11px]";
  });
  renderPhotos();
};

window.openAddPhotoModal = () => {
  SoundFX.tap();
  document.getElementById("photo-cat-input").value = activePhotoCategory;
  document.getElementById("photo-date-input").value = new Date().toISOString().split("T")[0];
  document.getElementById("add-photo-modal").classList.remove("hidden");
};
window.closeAddPhotoModal = () => { SoundFX.tap(); document.getElementById("add-photo-modal").classList.add("hidden"); };

window.submitNewPhoto = async (e) => {
  e.preventDefault();
  const fileInput = document.getElementById("photo-file-input"), btn = document.getElementById("btn-save-photo");
  if (!fileInput.files[0]) return;
  btn.disabled = true; btn.textContent = "Mengunggah...";
  try {
    const compressedImage = await compressImageToDataURL(fileInput.files[0]);
    const category = document.getElementById("photo-cat-input").value;
    await addDoc(collection(db, "florakita_photos"), {
      title: document.getElementById("photo-title-input").value.trim(),
      category, date: document.getElementById("photo-date-input").value, imageUrl: compressedImage, createdAt: Date.now()
    });
    SoundFX.success(); addLovePoints(10); saveSharedState();
    e.target.reset(); window.closeAddPhotoModal(); window.switchPhotoCategory(category);
  } catch (err) {
    SoundFX.error(); alert("Gagal mengunggah foto. Pastikan Firestore Database di Firebase aktif dalam Test Mode.");
  } finally { btn.disabled = false; btn.textContent = "Unggah ke Server Bersama 🌸"; }
};

function renderPhotos() {
  const filtered = allPhotos.filter(p => p.category === activePhotoCategory);
  document.getElementById("photos-grid").innerHTML = filtered.length === 0
    ? `<div class="col-span-2 glass-card rounded-3xl p-8 text-center opacity-70"><div class="text-4xl mb-2">📷🌸</div><p class="text-xs font-semibold">Belum ada foto di kategori ini.</p></div>`
    : filtered.map(p => `<div onclick="openPhotoDetail('${p.id}')" class="bg-white text-gray-800 p-2.5 pb-3 rounded-2xl shadow-md active:scale-95 transition cursor-pointer"><img src="${p.imageUrl}" class="w-full h-36 object-cover rounded-xl bg-pink-50"><p class="text-xs font-bold mt-2 truncate">${p.title}</p><p class="text-[10px] text-pink-500 font-semibold">${p.date}</p></div>`).join("");
}

window.openPhotoDetail = (photoId) => {
  SoundFX.open();
  const photo = allPhotos.find(p => p.id === photoId);
  if (!photo) return;
  document.getElementById("detail-img").src = photo.imageUrl;
  document.getElementById("detail-title").textContent = photo.title;
  document.getElementById("detail-date").textContent = `📅 ${photo.date}`;
  document.getElementById("detail-delete-btn").onclick = async () => {
    if (!confirm("Hapus foto kenangan ini?")) return;
    await deleteDoc(doc(db, "florakita_photos", photo.id));
    window.closePhotoDetail();
  };
  document.getElementById("photo-detail-modal").classList.remove("hidden");
};
window.closePhotoDetail = () => { SoundFX.tap(); document.getElementById("photo-detail-modal").classList.add("hidden"); };

// 10. WAKTU, SURAT, IMPIAN, TAMAN & KUPON
window.updateStartDate = (newDate) => { if (newDate) { SoundFX.sparkle(); sharedState.startDate = newDate; saveSharedState(); } };
function updateTimerTick() {
  const diff = Math.max(0, new Date() - new Date(sharedState.startDate + "T00:00:00"));
  const totalSec = Math.floor(diff / 1000), totalDays = Math.floor(totalSec / 86400);
  document.getElementById("home-days-counter").textContent = `${totalDays} Hari Bersama`;
  document.getElementById("t-years").textContent = Math.floor(totalDays / 365);
  document.getElementById("t-days").textContent = totalDays % 365;
  document.getElementById("t-hours").textContent = Math.floor((totalSec % 86400) / 3600);
  document.getElementById("t-seconds").textContent = `${Math.floor((totalSec % 3600) / 60)}m ${totalSec % 60}d`;
}
setInterval(updateTimerTick, 1000);

window.toggleLetterForm = () => { SoundFX.tap(); document.getElementById("letter-form").classList.toggle("hidden"); };
window.addLetter = (e) => {
  e.preventDefault(); SoundFX.success();
  sharedState.letters.unshift({ sender: document.getElementById("letter-sender").value.trim(), title: document.getElementById("letter-title").value.trim(), body: document.getElementById("letter-body").value.trim() });
  addLovePoints(8); e.target.reset(); document.getElementById("letter-form").classList.add("hidden"); saveSharedState();
};
window.addDream = (e) => {
  e.preventDefault(); SoundFX.sparkle();
  const input = document.getElementById("dream-input");
  sharedState.dreams.push({ text: input.value.trim(), done: false });
  addLovePoints(4); input.value = ""; saveSharedState();
};
window.toggleDream = (idx) => { SoundFX.success(); sharedState.dreams[idx].done = !sharedState.dreams[idx].done; addLovePoints(3); saveSharedState(); };
window.waterGarden = () => {
  SoundFX.sparkle();
  const quotes = ["Cinta tumbuh indah saat dirawat bersama setiap hari.", "Setiap tawa berdua adalah sinar matahari bagi taman ini.", "Bersamamu, hari biasa terasa seperti musim semi."];
  sharedState.gardenWaterCount = (sharedState.gardenWaterCount || 1) + 1;
  addLovePoints(5);
  document.getElementById("garden-quote").textContent = `"${quotes[sharedState.gardenWaterCount % quotes.length]}"`;
  saveSharedState();
};
window.spinDateWheel = () => {
  SoundFX.tap();
  const ideas = ["🍜 Makan malam street food berdua", "🎬 Nonton film maraton sambil ngemil", "🌅 Jalan sore lihat matahari terbenam", "☕ Ngopi santai di kafe baru", "🍳 Masak makanan favorit bareng"];
  const res = document.getElementById("wheel-result");
  res.textContent = "Memutar roda... 🌸";
  setTimeout(() => { SoundFX.success(); res.textContent = ideas[Math.floor(Math.random() * ideas.length)]; }, 600);
};
window.addNewCoupon = () => {
  SoundFX.tap();
  const title = prompt("Nama kupon cinta baru:");
  if (title && title.trim()) { sharedState.coupons.push({ title: title.trim(), claimed: false }); addLovePoints(4); saveSharedState(); }
};
window.claimCoupon = (idx) => { SoundFX.success(); sharedState.coupons[idx].claimed = true; saveSharedState(); };

// 11. MUSIK & GAME/KUIS BENAR SALAH
let isPlayingMusic = false, synthInterval = null, externalAudio = new Audio(), activeSongIndex = 0;
const builtInMelodies = [
  { title: "Kotak Musik Sakura", type: "Instrumen Bawaan", notes: [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25] },
  { title: "Piano Senja Romantis", type: "Instrumen Bawaan", notes: [440, 523.25, 659.25, 587.33, 523.25, 493.88] }
];
window.toggleMusic = () => {
  isPlayingMusic = !isPlayingMusic;
  const vinyl = document.getElementById("vinyl-disc");
  const btn = document.getElementById("music-play-btn");
  const headerBtn = document.getElementById("header-music-btn");
  const current = [...builtInMelodies, ...(sharedState.customSongs || [])][activeSongIndex] || builtInMelodies[0];
  clearInterval(synthInterval); externalAudio.pause();
  if (isPlayingMusic) {
    vinyl.classList.remove("paused-spin");
    btn.textContent = "⏸ Jeda Musik";
    if (headerBtn) headerBtn.textContent = "🎶";
    if (current.url) { externalAudio.src = current.url; externalAudio.loop = true; externalAudio.play().catch(() => {}); }
    else { let step = 0; playTone(current.notes[0], 1.1, "sine", 0.07); synthInterval = setInterval(() => { step = (step + 1) % current.notes.length; playTone(current.notes[step], 1.1, "sine", 0.07); }, 700); }
  } else {
    vinyl.classList.add("paused-spin");
    btn.textContent = "▶ Putar Musik";
    if (headerBtn) headerBtn.textContent = "🎵";
  }
};
window.selectSong = (idx) => {
  activeSongIndex = idx;
  const current = [...builtInMelodies, ...(sharedState.customSongs || [])][idx];
  document.getElementById("current-song-title").textContent = current.title;
  document.getElementById("current-song-type").textContent = current.url ? "Lagu Tambahan Bersama" : current.type;
  isPlayingMusic = false; window.toggleMusic();
};
window.toggleSongForm = () => { SoundFX.tap(); document.getElementById("song-form").classList.toggle("hidden"); };
window.addCustomSong = (e) => {
  e.preventDefault(); SoundFX.success();
  sharedState.customSongs.push({ title: document.getElementById("song-title-input").value.trim(), url: document.getElementById("song-url-input").value.trim() });
  addLovePoints(5); e.target.reset(); document.getElementById("song-form").classList.add("hidden"); saveSharedState();
};

window.switchGameTab = (tab) => {
  SoundFX.tap();
  document.getElementById("panel-catch").classList.toggle("hidden", tab !== "catch");
  document.getElementById("panel-quiz").classList.toggle("hidden", tab !== "quiz");
  document.getElementById("tab-catch").className = tab === "catch" ? "flex-1 py-2 rounded-xl theme-bg-primary text-white text-xs font-bold" : "flex-1 py-2 rounded-xl glass-card theme-text-primary text-xs font-bold";
  document.getElementById("tab-quiz").className = tab === "quiz" ? "flex-1 py-2 rounded-xl theme-bg-primary text-white text-xs font-bold" : "flex-1 py-2 rounded-xl glass-card theme-text-primary text-xs font-bold";
  if (tab === "quiz") renderQuiz();
};

let gameLoopId = null;
window.startPetalGame = () => {
  const canvas = document.getElementById("petal-canvas"), ctx = canvas.getContext("2d");
  let basketX = 120, score = 0, items = [];
  document.getElementById("game-score").textContent = "0";
  const moveBasket = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    basketX = Math.max(0, Math.min(canvas.width - 60, (((clientX - rect.left) / rect.width) * canvas.width) - 30));
  };
  canvas.onmousemove = (e) => moveBasket(e.clientX);
  canvas.ontouchmove = (e) => { e.preventDefault(); moveBasket(e.touches[0].clientX); };
  if (gameLoopId) cancelAnimationFrame(gameLoopId);
  function loop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (Math.random() < 0.04) items.push({ x: Math.random() * 270, y: -20, speed: 2 + Math.random() * 2 });
    ctx.fillStyle = "#ec4899"; ctx.fillRect(basketX, 290, 60, 18); ctx.font = "20px serif";
    items.forEach((it, idx) => {
      it.y += it.speed; ctx.fillText("🌸", it.x, it.y);
      if (it.y > 280 && it.y < 310 && it.x > basketX - 15 && it.x < basketX + 55) { score += 10; SoundFX.tap(); document.getElementById("game-score").textContent = score; items.splice(idx, 1); }
      else if (it.y > 330) items.splice(idx, 1);
    });
    gameLoopId = requestAnimationFrame(loop);
  }
  loop();
};

let currentQuizIdx = 0, quizLocked = false;
window.addQuizQuestion = (e) => {
  e.preventDefault(); SoundFX.success();
  const opts = [document.getElementById("new-q-opt1").value.trim(), document.getElementById("new-q-opt2").value.trim()];
  const opt3 = document.getElementById("new-q-opt3").value.trim();
  if (opt3) opts.push(opt3);
  sharedState.quizQuestions.push({ q: document.getElementById("new-q-text").value.trim(), opts, correct: Math.min(parseInt(document.getElementById("new-q-correct").value), opts.length - 1) });
  addLovePoints(5); e.target.reset(); saveSharedState();
};

window.submitQuizAnswer = (selectedIdx) => {
  if (quizLocked) return;
  quizLocked = true;
  const qList = sharedState.quizQuestions || [], item = qList[currentQuizIdx % qList.length];
  const correctIdx = typeof item.correct === "number" ? item.correct : 0;
  const feedbackEl = document.getElementById("quiz-feedback"), cardEl = document.getElementById("quiz-card");
  feedbackEl.classList.remove("hidden");
  if (selectedIdx === correctIdx) {
    SoundFX.success();
    feedbackEl.className = "mt-3 py-2.5 px-3 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-700";
    feedbackEl.textContent = "✅ Benar Sekali! (+5 Poin Bar Cinta)";
    addLovePoints(5); saveSharedState();
  } else {
    SoundFX.error(); cardEl.classList.add("animate-shake");
    feedbackEl.className = "mt-3 py-2.5 px-3 rounded-xl text-xs font-bold bg-rose-100 text-rose-700";
    feedbackEl.textContent = `❌ Kurang Tepat! Jawaban benar: "${item.opts[correctIdx]}"`;
  }
  setTimeout(() => { cardEl.classList.remove("animate-shake"); feedbackEl.classList.add("hidden"); quizLocked = false; currentQuizIdx = (currentQuizIdx + 1) % qList.length; renderQuiz(); }, 1600);
};

function renderQuiz() {
  const qList = sharedState.quizQuestions || [];
  if (!qList.length) return;
  const idx = currentQuizIdx % qList.length, item = qList[idx];
  document.getElementById("quiz-counter-badge").textContent = `Pertanyaan ${idx + 1} dari ${qList.length}`;
  document.getElementById("quiz-question-text").textContent = item.q;
  document.getElementById("quiz-options").innerHTML = item.opts.map((opt, oIdx) => `<button onclick="submitQuizAnswer(${oIdx})" class="w-full py-2.5 px-4 rounded-2xl theme-bg-soft theme-text-primary font-bold text-xs active:scale-95 transition">${opt}</button>`).join("");
}

// 12. RENDER SEMUA TAMPILAN
function renderAllViews() {
  document.getElementById("display-couple-names").textContent = sharedState.coupleNames;
  document.getElementById("login-couple-subtitle").textContent = sharedState.coupleNames;
  document.getElementById("start-date-input").value = sharedState.startDate;
  document.getElementById("set-u1-name").value = sharedState.user1Name || "";
  document.getElementById("set-u2-name").value = sharedState.user2Name || "";
  document.getElementById("sfx-toggle-btn").textContent = soundEnabled ? "Aktif (ON)" : "Mati (OFF)";

  updateTimerTick(); renderLauncherIcons(); renderLoveBar();
  if (!document.getElementById("view-calendar").classList.contains("hidden")) renderCalendar();

  document.getElementById("letters-list").innerHTML = (sharedState.letters || []).map(l => `<div class="glass-card rounded-2xl p-4"><div class="flex justify-between items-center mb-1"><span class="text-xs font-bold theme-text-primary">💌 ${l.title}</span><span class="text-[10px] theme-bg-soft theme-text-primary px-2 py-0.5 rounded-full font-bold">Dari: ${l.sender}</span></div><p class="text-xs opacity-85 leading-relaxed">${l.body}</p></div>`).join("");
  document.getElementById("playlist-container").innerHTML = [...builtInMelodies, ...(sharedState.customSongs || [])].map((s, idx) => `<button onclick="selectSong(${idx})" class="w-full glass-card rounded-2xl p-3 flex items-center justify-between text-left"><div><p class="text-xs font-bold">${s.title}</p><p class="text-[10px] opacity-65">${s.url ? "Lagu Tambahan" : s.type}</p></div><span class="theme-text-primary font-bold text-xs">Putar ▶</span></button>`).join("");

  const dreams = sharedState.dreams || [], pct = dreams.length ? Math.round((dreams.filter(d => d.done).length / dreams.length) * 100) : 0;
  document.getElementById("dreams-progress-text").textContent = `${pct}%`;
  document.getElementById("dreams-progress-bar").style.width = `${pct}%`;
  document.getElementById("dreams-list").innerHTML = dreams.map((d, idx) => `<div onclick="toggleDream(${idx})" class="glass-card rounded-2xl p-3.5 flex items-center gap-3 cursor-pointer"><input type="checkbox" ${d.done ? "checked" : ""} class="w-4 h-4 accent-pink-500"><span class="text-xs font-semibold ${d.done ? "line-through opacity-50" : ""}">${d.text}</span></div>`).join("");

  const lvl = sharedState.gardenWaterCount || 1, stages = ["🌱", "🌿", "🌷", "🌸", "🌺", "💐"];
  document.getElementById("garden-level").textContent = lvl;
  document.getElementById("garden-flower-display").textContent = stages[Math.min(stages.length - 1, Math.floor(lvl / 2))];
  document.getElementById("coupons-list").innerHTML = (sharedState.coupons || []).map((c, idx) => `<div class="glass-card rounded-2xl p-3.5 flex items-center justify-between"><span class="text-xs font-bold ${c.claimed ? "line-through opacity-50" : ""}">${c.title}</span>${c.claimed ? `<span class="text-[10px] font-bold opacity-60 bg-black/10 px-2.5 py-1 rounded-full">Sudah Dipakai</span>` : `<button onclick="claimCoupon(${idx})" class="text-[10px] font-bold text-white theme-bg-primary px-3 py-1 rounded-full">Klaim</button>`}</div>`).join("");

  renderQuiz(); renderPhotos();
}

setInterval(() => {
  const petal = document.createElement("div");
  petal.textContent = ["🌸", "🌷", "💮", "🍃"][Math.floor(Math.random() * 4)];
  petal.className = "falling-petal text-sm";
  petal.style.left = Math.random() * 100 + "vw";
  petal.style.animationDuration = (5 + Math.random() * 4) + "s";
  document.body.appendChild(petal);
  setTimeout(() => petal.remove(), 9000);
}, 1400);

document.addEventListener("pointerdown", (e) => {
  const bloom = document.createElement("div");
  bloom.textContent = "🌸";
  bloom.className = "tap-bloom text-2xl";
  bloom.style.left = e.clientX + "px";
  bloom.style.top = e.clientY + "px";
  document.body.appendChild(bloom);
  setTimeout(() => bloom.remove(), 800);
});

initCloudSync();
