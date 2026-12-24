"use strict";

/* =========================================================
   UstozTop Angren — asosiy skript (Firebase)
   Barcha ma'lumot bazada (Firebase Firestore) saqlanadi.
   localStorage faqat: mavzu (theme) va yozilayotgan e'lon qoralamasi.
   ========================================================= */

const PAGE_SIZE = 8;
const MAX_COMPARE = 3;
const THEME_KEY = "ustoztop_theme";
const DRAFT_KEY = "ustoztop_teacher_draft";

const SUBJECTS = ["Matematika", "Ingliz tili", "IT", "Fizika", "Ona tili", "Kimyo", "Rus tili"];
const DISTRICTS = ["Markaz", "5/1 kvartal", "5/2 kvartal", "Yangiobod", "Dukent"];
const GRADES = ["1-sinf", "2-sinf", "3-sinf", "4-sinf", "5-sinf", "6-sinf", "7-sinf", "8-sinf", "9-sinf", "10-sinf", "11-sinf"];
const BUDGET_LABELS = { "300000": "300 000 so'mgacha", "450000": "450 000 so'mgacha", "600000": "600 000 so'mgacha" };
const ROLE_LABELS = { admin: "Admin", teacher: "Ustoz", student: "O'quvchi", parent: "Ota-ona" };
const REVIEW_STATUS_LABELS = { pending: "Tekshirilmoqda", approved: "E'lon qilingan", rejected: "Rad etilgan" };

const state = {
  user: null,
  profile: null,
  tutors: [],
  favorites: [],
  favoriteRows: [],
  myBookings: [],
  myReviews: [],
  myTutor: null,
  admin: null,
  route: "home",
  selectedSubject: "all",
  lbSubject: "all",
  visibleCount: PAGE_SIZE,
  currentDetailId: null,
  currentBookTutorId: null,
  compareIds: []
};

let searchTimer = null;

/* =========================================================
   YORDAMCHI FUNKSIYALAR
   ========================================================= */
const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function formatPrice(num) {
  const n = Number(num);
  if (!isFinite(n)) return "0";
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function fmtDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (isNaN(d.getTime())) return "—";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function getInitials(name) {
  return String(name || "?").trim().split(/\s+/).filter(Boolean).map((n) => n[0]).slice(0, 2).join("").toUpperCase() || "?";
}

function getAvgRating(reviews) {
  if (!reviews || !reviews.length) return 0;
  return Number((reviews.reduce((a, r) => a + Number(r.rating || 0), 0) / reviews.length).toFixed(1));
}

function getScore(t) {
  const avg = getAvgRating(t.reviews);
  const count = t.reviews ? t.reviews.length : 0;
  return Math.round(avg * 20 + Math.min(Number(t.exp) || 0, 20) * 2 + Math.min(count, 10) * 3);
}

function tutorPhone(t) {
  if (!t) return "";
  const c = Array.isArray(t.tutor_contacts) ? t.tutor_contacts[0] : t.tutor_contacts;
  return c && c.phone ? c.phone : "";
}

function normalizeTutor(t, keepAllReviews) {
  const all = t.reviews || [];
  return {
    ...t,
    phone: tutorPhone(t),
    reviews: keepAllReviews ? all : all.filter((r) => r.status === "approved")
  };
}

function options(list, selected) {
  return list.map((v) => `<option value="${esc(v)}"${v === selected ? " selected" : ""}>${esc(v)}</option>`).join("");
}

function optionsPairs(pairs, selected) {
  return pairs.map(([v, l]) => `<option value="${esc(v)}"${v === selected ? " selected" : ""}>${esc(l)}</option>`).join("");
}

function showToast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 3400);
}

function prefersReduced() {
  return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function highlight(text) {
  const safe = esc(text);
  const q = $("searchInput").value.trim();
  if (!q) return safe;
  try {
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    return safe.replace(re, (m) => `<mark class="hl">${m}</mark>`);
  } catch (e) {
    return safe;
  }
}

function syncBodyLock() {
  document.body.classList.toggle("modal-open", !!document.querySelector(".modal-backdrop.open"));
}
function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add("open");
  syncBodyLock();
}
function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove("open");
  syncBodyLock();
  if (id === "detailModal") {
    state.currentDetailId = null;
    if (location.hash.indexOf("#ustoz-") === 0) {
      try { history.replaceState(null, "", location.pathname + location.search + "#/"); } catch (e) {}
    }
  }
}
function isOpen(id) {
  const el = $(id);
  return !!(el && el.classList.contains("open"));
}

function loadingHtml(text) {
  return `<div class="loading">${esc(text || "Yuklanmoqda...")}</div>`;
}
function errorHtml(message) {
  return `<div class="empty-state"><h3>Xatolik</h3><p>${esc(message)}</p></div>`;
}

/* =========================================================
   MAVZU (theme) — localStorage faqat shu uchun
   ========================================================= */
function applyTheme() {
  let theme = "light";
  try {
    theme = localStorage.getItem(THEME_KEY) ||
      (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  } catch (e) {}
  document.documentElement.setAttribute("data-theme", theme);
  const btn = $("themeToggle");
  if (btn) btn.textContent = theme === "dark" ? "☀️" : "🌙";
}
function toggleTheme() {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  $("themeToggle").textContent = next === "dark" ? "☀️" : "🌙";
}

/* =========================================================
   PWA: service worker va o'rnatish tugmasi
   ========================================================= */
function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (location.protocol !== "https:" && !local) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

let deferredPrompt = null;
function setupInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const b = $("installBtn");
    if (b) b.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    const b = $("installBtn");
    if (b) b.hidden = true;
    showToast("✅ Ilova o'rnatildi!");
  });
}
async function installApp() {
  const b = $("installBtn");
  if (!deferredPrompt) {
    showToast("Brauzer menyusidan «Ilovani o'rnatish» ni tanlang.");
    return;
  }
  deferredPrompt.prompt();
  try { await deferredPrompt.userChoice; } catch (e) {}
  deferredPrompt = null;
  if (b) b.hidden = true;
}

/* =========================================================
   OMMAVIY MA'LUMOTLAR
   ========================================================= */
async function loadPublicTutors() {
  const rows = await DB.fetchPublicTutors();
  state.tutors = (rows || []).map((t) => normalizeTutor(t, false));
}
async function reloadPublic() {
  await loadPublicTutors();
  renderPublicAll();
}

function fillStaticOptions() {
  $("districtFilter").innerHTML = `<option value="all">Barchasi</option>` + options(DISTRICTS);
  $("obChildGrade").innerHTML = `<option value="">Sinfni tanlang</option>` + options(GRADES);
}

function renderChips() {
  $("quickSubjects").innerHTML = ["all", ...SUBJECTS]
    .map((s) => `<button class="chip${state.selectedSubject === s ? " active" : ""}" data-action="chip" data-subject="${esc(s)}">${s === "all" ? "Barchasi" : esc(s)}</button>`)
    .join("");
}

function renderStats() {
  const list = state.tutors;
  const rated = list.filter((t) => t.reviews.length);
  const avg = rated.length
    ? (rated.reduce((a, t) => a + getAvgRating(t.reviews), 0) / rated.length).toFixed(1)
    : "—";
  $("statsStrip").innerHTML = `
    <div class="stat"><strong>${list.length}</strong><span>Ustoz</span></div>
    <div class="stat"><strong>${new Set(list.map((t) => t.subject)).size}</strong><span>Fan</span></div>
    <div class="stat"><strong>${avg}</strong><span>O'rtacha baho</span></div>
    <div class="stat"><strong>${new Set(list.map((t) => t.district)).size}</strong><span>Hudud</span></div>`;
}

function getRanking(subject) {
  return state.tutors
    .filter((t) => subject === "all" || t.subject === subject)
    .map((t) => ({ t, score: getScore(t) }))
    .sort((a, b) => b.score - a.score || b.t.reviews.length - a.t.reviews.length || String(a.t.name).localeCompare(String(b.t.name)));
}

function renderSpotlight() {
  const el = $("spotlight");
  const top = getRanking("all")[0];
  if (!top) {
    el.innerHTML = "";
    return;
  }
  const { t, score } = top;
  const avg = getAvgRating(t.reviews);
  el.innerHTML = `
    <div class="spotlight" data-action="detail" data-id="${esc(t.id)}" role="button" tabindex="0">
      <div class="avatar">${esc(getInitials(t.name))}</div>
      <div class="spotlight-info">
        <span class="spotlight-badge">⭐ Kunning ustasi</span>
        <strong>${esc(t.name)}${t.verified ? " ✔" : ""}</strong>
        <small>${esc(t.subject)} · ★ ${avg || "Yangi"} · ${esc(t.exp)} yil · 🏆 ${score} ball</small>
      </div>
      <span class="btn btn-sm btn-gold">Batafsil →</span>
    </div>`;
}

function renderLeaderboard() {
  $("lbTabs").innerHTML = ["all", ...SUBJECTS]
    .map((s) => `<button class="lb-tab${state.lbSubject === s ? " active" : ""}" data-action="lbTab" data-subject="${esc(s)}">${s === "all" ? "Hammasi" : esc(s)}</button>`)
    .join("");

  const ranking = getRanking(state.lbSubject).slice(0, 5);
  const medals = ["🥇", "🥈", "🥉"];

  if (!ranking.length) {
    $("lbList").innerHTML = `<div class="lb-empty">Bu fan bo'yicha hozircha ustozlar yo'q.</div>`;
    return;
  }

  $("lbList").innerHTML = ranking
    .map(({ t, score }, i) => {
      const avg = getAvgRating(t.reviews);
      return `
      <div class="lb-row" data-action="detail" data-id="${esc(t.id)}">
        <div class="lb-rank">${medals[i] || i + 1}</div>
        <div class="avatar sm">${esc(getInitials(t.name))}</div>
        <div class="lb-info">
          <strong>${esc(t.name)}${t.verified ? " ✔" : ""}</strong>
          <small>${esc(t.subject)} · ${esc(t.exp)} yil tajriba · <span class="rating">★ ${avg || "Yangi"}</span> (${t.reviews.length})</small>
        </div>
        <div class="lb-price"><small>${formatPrice(t.price)} so'm</small></div>
        <div class="lb-score">${score}<small>ball</small></div>
      </div>`;
    })
    .join("");
}

function getFiltered() {
  const query = $("searchInput").value.trim().toLowerCase();
  const district = $("districtFilter").value;
  const format = $("formatFilter").value;
  const maxPrice = $("maxPriceFilter").value === "all" ? Infinity : Number($("maxPriceFilter").value);
  const minRating = Number($("minRatingFilter").value) || 0;
  const sortBy = $("sortFilter").value;
  const onlyVerified = $("verifiedOnly").checked;
  const onlyFav = $("favOnly").checked;

  const list = state.tutors.filter((t) => {
    const matchesSubject = state.selectedSubject === "all" || t.subject === state.selectedSubject;
    const matchesDistrict = district === "all" || t.district === district;
    const matchesFormat = format === "all" || t.format === format || String(t.format || "").includes(format);
    const matchesPrice = Number(t.price) <= maxPrice;
    const matchesRating = !minRating || (t.reviews.length > 0 && getAvgRating(t.reviews) >= minRating);
    const matchesVerified = !onlyVerified || t.verified;
    const matchesFav = !onlyFav || state.favorites.includes(t.id);
    const matchesQuery = !query ||
      [t.name, t.subject, t.district, t.address, t.cert, t.bio].some((v) => String(v || "").toLowerCase().includes(query));
    return matchesSubject && matchesDistrict && matchesFormat && matchesPrice && matchesRating && matchesVerified && matchesFav && matchesQuery;
  });

  list.sort((a, b) => {
    if (sortBy === "newest") return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (sortBy === "price_asc") return a.price - b.price;
    if (sortBy === "price_desc") return b.price - a.price;
    if (sortBy === "exp") return b.exp - a.exp;
    if (sortBy === "rating") return getScore(b) - getScore(a);
    return getScore(b) - getScore(a);
  });

  return list;
}

function cardHtml(t, i = 0) {
  const avg = getAvgRating(t.reviews);
  const fav = state.favorites.includes(t.id);
  const inCompare = state.compareIds.includes(t.id);
  const badges = [];
  if (t.verified) badges.push(`<span class="badge badge-verified">✔ Tasdiqlangan</span>`);

  return `
    <article class="tutor-card" style="--i:${Math.min(i, 8)}">
      <button class="fav-btn${fav ? " active" : ""}" data-action="fav" data-id="${esc(t.id)}" aria-label="Saqlash">${fav ? "♥" : "♡"}</button>
      <div class="card-header">
        <div class="avatar">${esc(getInitials(t.name))}</div>
        <div class="card-title">
          <h3>${highlight(t.name)}</h3>
          <span class="badge-subject">${highlight(t.subject)}</span>
        </div>
      </div>

      <div class="badges">${badges.join("")}</div>

      <div class="rating-row">
        <div class="rating">★ ${avg || "Yangi"} <span>(${t.reviews.length} sharh)</span></div>
        <span class="score-pill" title="Reyting bali">🏆 ${getScore(t)}</span>
      </div>

      <div class="meta-list">
        <div>📍 ${esc(t.district)}</div>
        <div>💻 ${esc(t.format)}</div>
        <div>⏱ ${esc(t.exp)} yil tajriba</div>
        <div>🎓 ${highlight(t.cert || "Sertifikat ko'rsatilmagan")}</div>
      </div>

      <div class="price">${formatPrice(t.price)} so'm <span>/ oy</span></div>

      <div class="card-actions">
        <button class="btn btn-outline" data-action="detail" data-id="${esc(t.id)}">Batafsil</button>
        <button class="btn btn-primary" data-action="book" data-id="${esc(t.id)}">Yozilish</button>
        <button class="btn btn-outline compare-btn${inCompare ? " active" : ""}" data-action="compare" data-id="${esc(t.id)}" title="Taqqoslashga qo'shish" aria-label="Taqqoslashga qo'shish">${inCompare ? "✓" : "⚖"}</button>
      </div>
    </article>`;
}

function renderTutors(resetPage = false) {
  if (resetPage) state.visibleCount = PAGE_SIZE;
  const filtered = getFiltered();
  $("resultsCount").textContent = `${filtered.length} ta ustoz topildi`;

  if (filtered.length === 0) {
    const empty = state.tutors.length === 0
      ? `<h3>Hozircha ustozlar yo'q</h3><p>Birinchi bo'lib e'lon qo'shing: Google bilan kiring va «Ustoz» rolini tanlang.</p>`
      : `<h3>Hech qanday ustoz topilmadi</h3><p>Qidiruv so'zini yoki filtrlarni o'zgartirib ko'ring.</p>`;
    $("tutorsGrid").innerHTML = `<div class="empty-state">${empty}</div>`;
    $("loadMoreBtn").hidden = true;
    return;
  }

  const visible = filtered.slice(0, state.visibleCount);
  $("tutorsGrid").innerHTML = visible.map((t, i) => cardHtml(t, i)).join("");
  $("loadMoreBtn").hidden = filtered.length <= state.visibleCount;
}

function renderCompareTray() {
  const tray = $("compareTray");
  const tutors = state.compareIds.map((id) => state.tutors.find((t) => t.id === id)).filter(Boolean);
  state.compareIds = tutors.map((t) => t.id);
  if (!tutors.length) {
    tray.hidden = true;
    tray.innerHTML = "";
    return;
  }
  tray.hidden = false;
  tray.innerHTML = `
    <div class="compare-tray-inner">
      <span class="compare-tray-label">⚖ Taqqoslash:</span>
      ${tutors.map((t) => `<span class="compare-chip">${esc(t.name)}<button data-action="removeCompare" data-id="${esc(t.id)}" aria-label="Olib tashlash">×</button></span>`).join("")}
      <button class="btn btn-primary btn-sm" data-action="openCompare"${tutors.length < 2 ? " disabled" : ""}>Taqqoslash (${tutors.length})</button>
      <button class="btn-link" data-action="clearCompare">Tozalash</button>
    </div>`;
}

function refreshDetail() {
  if (state.currentDetailId && isOpen("detailModal")) renderDetail(state.currentDetailId);
}

function renderPublicAll() {
  renderChips();
  renderStats();
  renderSpotlight();
  renderLeaderboard();
  renderTutors();
  renderCompareTray();
  refreshDetail();
}

function resetFilters() {
  $("searchInput").value = "";
  $("districtFilter").value = "all";
  $("formatFilter").value = "all";
  $("maxPriceFilter").value = "all";
  $("minRatingFilter").value = "0";
  $("sortFilter").value = "recommended";
  $("verifiedOnly").checked = false;
  $("favOnly").checked = false;
  state.selectedSubject = "all";
  state.visibleCount = PAGE_SIZE;
  renderChips();
  renderTutors();
}

/* =========================================================
   ULASHISH, KONFETTI, REYTING USTUNLARI
   ========================================================= */
function tutorUrl(t) {
  return location.origin + location.pathname + "#ustoz-" + t.id;
}
function shareTutor(t) {
  if (!t) return;
  const url = tutorUrl(t);
  const done = () => showToast("🔗 Havola nusxalandi!");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => prompt("Havolani nusxalang:", url));
  } else {
    prompt("Havolani nusxalang:", url);
  }
}

function burstConfetti() {
  if (prefersReduced()) return;
  const layer = $("confettiLayer");
  const colors = ["#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#ec4899"];
  for (let i = 0; i < 36; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    piece.style.left = 50 + (Math.random() * 30 - 15) + "vw";
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = Math.random() * 0.15 + "s";
    piece.style.setProperty("--dx", Math.random() * 300 - 150 + "px");
    piece.style.setProperty("--rot", Math.random() * 720 - 360 + "deg");
    layer.appendChild(piece);
    setTimeout(() => piece.remove(), 1700);
  }
}

function ratingBarsHtml(t) {
  const total = t.reviews.length;
  if (!total) return "";
  const rows = [5, 4, 3, 2, 1]
    .map((star) => {
      const count = t.reviews.filter((r) => Number(r.rating) === star).length;
      const pct = Math.round((count / total) * 100);
      return `<div class="rbar"><span>${star} ★</span><div class="rbar-track"><div class="rbar-fill" style="width:${pct}%"></div></div><small>${count}</small></div>`;
    })
    .join("");
  return `<div class="rating-bars">${rows}</div>`;
}

/* =========================================================
   USTOZ BATAFSIL MODALI
   ========================================================= */
function openDetailModal(id) {
  state.currentDetailId = id;
  renderDetail(id);
  openModal("detailModal");
  if (state.route === "home" && location.hash.indexOf("#ustoz-") !== 0) {
    try { history.replaceState(null, "", "#ustoz-" + id); } catch (e) {}
  }
}

function renderDetail(id) {
  const box = $("detailModalContent");
  const t = state.tutors.find((x) => x.id === id);
  if (!t) {
    box.innerHTML = `<div class="empty-state"><h3>Ustoz topilmadi</h3><p>Bu e'lon o'chirilgan yoki olib tashlangan bo'lishi mumkin.</p></div>`;
    return;
  }
  const avg = getAvgRating(t.reviews);
  const rank = getRanking("all").findIndex((r) => r.t.id === t.id) + 1;
  const fav = state.favorites.includes(t.id);
  const inCompare = state.compareIds.includes(t.id);
  const barsHtml = ratingBarsHtml(t);
  const url = tutorUrl(t);
  const shareText = `${t.name} — ${t.subject}, ${formatPrice(t.price)} so'm/oy · UstozTop Angren`;

  const reviewsHtml = t.reviews.length
    ? t.reviews.map((r) => `
        <div class="review-item">
          <div class="review-header">
            <span>${esc(r.author)}</span>
            <span class="rating">★ ${esc(r.rating)}</span>
          </div>
          <p>${esc(r.text)}</p>
        </div>`).join("")
    : `<p class="modal-subtitle">Hozircha sharhlar yo'q. Birinchi bo'lib baho bering!</p>`;

  const phoneHtml = t.phone
    ? `<div class="phone-row"><a class="btn btn-outline btn-sm" href="tel:${esc(String(t.phone).replace(/\s+/g, ""))}">📞 ${esc(t.phone)}</a></div>`
    : `<p class="hint">Ustoz telefon raqamini ko'rsatmagan.</p>`;

  const isOwn = state.user && t.owner_id === state.user.id;
  const myReview = state.myReviews.find((r) => r.tutor_id === t.id);
  let reviewBlock;
  if (isOwn) {
    reviewBlock = `<p class="hint">Bu sizning e'loningiz — o'zingizga sharh yoza olmaysiz.</p>`;
  } else if (!state.user) {
    reviewBlock = `<p class="hint">Sharh qoldirish uchun Google bilan kiring.</p>
      <button class="btn btn-primary btn-sm" data-action="login">Google bilan kirish</button>`;
  } else if (myReview) {
    reviewBlock = `<p class="hint">Siz bu ustozga sharh yozgansiz. Holati: <strong>${esc(REVIEW_STATUS_LABELS[myReview.status] || myReview.status)}</strong>.</p>`;
  } else {
    const authorName = (state.profile && state.profile.full_name) || "";
    reviewBlock = `
      <form id="reviewForm" data-id="${esc(t.id)}">
        <div class="form-row">
          <div class="form-group">
            <label for="revAuthor">Ismingiz</label>
            <input type="text" id="revAuthor" required maxlength="40" value="${esc(authorName)}" placeholder="Masalan: Jasur" />
          </div>
          <div class="form-group">
            <label for="revRating">Baho</label>
            <select id="revRating">
              <option value="5">5 — A'lo</option>
              <option value="4">4 — Yaxshi</option>
              <option value="3">3 — O'rtacha</option>
              <option value="2">2 — Qoniqarsiz</option>
              <option value="1">1 — Yomon</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label for="revText">Fikringiz</label>
          <textarea id="revText" rows="2" required maxlength="400" placeholder="Fikringizni yozing..."></textarea>
        </div>
        <button type="submit" class="btn btn-primary" id="revSubmitBtn">Sharhni yuborish</button>
        <p class="hint">Sharh admin tasdiqlagach e'lon qilinadi — bu soxta sharhlardan himoya qiladi.</p>
      </form>`;
  }

  box.innerHTML = `
    <div class="card-header">
      <div class="avatar">${esc(getInitials(t.name))}</div>
      <div class="card-title">
        <h2>${esc(t.name)}</h2>
        <span class="badge-subject">${esc(t.subject)}</span>
        ${t.verified ? `<span class="badge badge-verified">✔ Tasdiqlangan</span>` : ""}
      </div>
    </div>

    <div class="detail-section">
      ${t.bio ? `<p>${esc(t.bio)}</p>` : ""}
      <div class="meta-list" style="margin-top: 10px;">
        <div><strong>Narx:</strong> ${formatPrice(t.price)} so'm / oy</div>
        <div><strong>Tajriba:</strong> ${esc(t.exp)} yil</div>
        <div><strong>Format:</strong> ${esc(t.format)}</div>
        <div><strong>Manzil:</strong> ${esc(t.address || "—")} (${esc(t.district)})</div>
        <div><strong>Sertifikat:</strong> ${esc(t.cert || "—")}</div>
        <div><strong>Reyting:</strong> ★ ${avg || "Yangi"} (${t.reviews.length} ta sharh) · 🏆 ${getScore(t)} ball${rank ? ` · umumiy reytingda #${rank}` : ""}</div>
        <div><strong>Telefon:</strong></div>
      </div>
      ${phoneHtml}

      <div class="detail-actions">
        <button class="btn btn-primary" data-action="book" data-id="${esc(t.id)}">Sinov darsiga yozilish</button>
        <button class="btn btn-outline" data-action="fav" data-id="${esc(t.id)}">${fav ? "♥ Saqlangan" : "♡ Saqlash"}</button>
        <button class="btn btn-outline" data-action="compare" data-id="${esc(t.id)}">${inCompare ? "✓ Taqqoslashda" : "⚖ Taqqoslash"}</button>
        <button class="btn btn-outline" data-action="share" data-id="${esc(t.id)}">🔗 Havolani nusxalash</button>
        <a class="btn btn-outline" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText)}" target="_blank" rel="noopener">✈️ Telegram</a>
        <a class="btn btn-outline" href="https://wa.me/?text=${encodeURIComponent(shareText + " " + url)}" target="_blank" rel="noopener">💬 WhatsApp</a>
      </div>
      <p class="hint">Barcha imkoniyatlar bepul davrda ochiq. Yaxshi ustozni do'stlaringizga ulashing.</p>
    </div>

    <div class="detail-section">
      <h4>O'quvchilar sharhlari</h4>
      ${barsHtml}
      ${reviewsHtml}
    </div>

    <div class="detail-section">
      <h4>Sharh qoldirish</h4>
      ${reviewBlock}
    </div>`;
}

function toggleCompare(id) {
  const t = state.tutors.find((x) => x.id === id);
  if (!t) return;
  const i = state.compareIds.indexOf(id);
  if (i !== -1) {
    state.compareIds.splice(i, 1);
  } else {
    if (state.compareIds.length >= MAX_COMPARE) {
      showToast(`Ko'pi bilan ${MAX_COMPARE} ta ustozni taqqoslash mumkin.`);
      return;
    }
    state.compareIds.push(id);
    showToast(`${t.name} taqqoslashga qo'shildi.`);
  }
  renderTutors();
  renderCompareTray();
  refreshDetail();
}

function openCompareModal() {
  const tutors = state.compareIds.map((id) => state.tutors.find((t) => t.id === id)).filter(Boolean);
  if (tutors.length < 2) {
    showToast("Kamida 2 ta ustoz tanlang.");
    return;
  }
  const rows = [
    { label: "Reyting", value: (t) => getAvgRating(t.reviews), fmt: (v, t) => (v ? `★ ${v} (${t.reviews.length} sharh)` : "Yangi"), best: "max" },
    { label: "Reyting bali", value: (t) => getScore(t), fmt: (v) => `🏆 ${v} ball`, best: "max" },
    { label: "Tajriba", value: (t) => Number(t.exp) || 0, fmt: (v) => `${v} yil`, best: "max" },
    { label: "Narx (oy)", value: (t) => Number(t.price) || 0, fmt: (v) => `${formatPrice(v)} so'm`, best: "min" },
    { label: "Format", value: (t) => t.format, fmt: (v) => esc(v), best: null },
    { label: "Hudud", value: (t) => t.district, fmt: (v) => esc(v), best: null },
    { label: "Sertifikat", value: (t) => t.cert || "—", fmt: (v) => esc(v), best: null },
    { label: "Tasdiqlangan", value: (t) => (t.verified ? 1 : 0), fmt: (v) => (v ? "✔ Ha" : "— Yo'q"), best: "max" }
  ];

  const head = tutors
    .map((t) => `<th><div class="avatar sm">${esc(getInitials(t.name))}</div><strong>${esc(t.name)}</strong><small>${esc(t.subject)}</small></th>`)
    .join("");

  const body = rows
    .map((r) => {
      const vals = tutors.map(r.value);
      let best = null;
      if (r.best === "max") best = Math.max(...vals);
      else if (r.best === "min") best = Math.min(...vals);
      const allEqual = vals.every((v) => v === vals[0]);
      const cells = tutors
        .map((t, i) => {
          const isBest = r.best && !allEqual && vals[i] === best;
          return `<td class="${isBest ? "best" : ""}">${r.fmt(vals[i], t)}</td>`;
        })
        .join("");
      return `<tr><th>${esc(r.label)}</th>${cells}</tr>`;
    })
    .join("");

  $("compareContent").innerHTML = `
    <h2>⚖ Taqqoslash</h2>
    <p class="modal-subtitle">Tanlangan ustozlarni bir jadvalda solishtiring. Yashil katak — eng yaxshi ko'rsatkich.</p>
    <div class="compare-wrap">
      <table class="compare-table">
        <thead><tr><th></th>${head}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <div class="detail-actions">
      ${tutors.map((t) => `<button class="btn btn-sm btn-primary" data-action="book" data-id="${esc(t.id)}">${esc(String(t.name).split(" ")[0])} — yozilish</button>`).join("")}
    </div>`;
  openModal("compareModal");
}

/* =========================================================
   “MOS USTOZNI TOP” TESTI
   ========================================================= */
function openQuiz() {
  $("quizContent").innerHTML = `
    <h2>🎯 Mos ustozni top</h2>
    <p class="modal-subtitle">4 ta savolga javob bering — sizga eng mos ustozlarni ko'rsatamiz.</p>
    <form id="quizForm">
      <div class="form-row">
        <div class="form-group">
          <label for="quizSubject">Qaysi fan kerak?</label>
          <select id="quizSubject">
            <option value="all">Farqi yo'q</option>
            ${SUBJECTS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="quizFormat">Dars formati</label>
          <select id="quizFormat">
            <option value="any">Farqi yo'q</option>
            <option value="Offline">Offline (joyida)</option>
            <option value="Online">Online</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="quizDistrict">Hudud</label>
          <select id="quizDistrict">
            <option value="any">Farqi yo'q</option>
            ${DISTRICTS.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="quizBudget">Byudjet (so'm/oy)</label>
          <select id="quizBudget">
            <option value="all">Cheklanmagan</option>
            <option value="300000">300 000 gacha</option>
            <option value="450000">450 000 gacha</option>
            <option value="600000">600 000 gacha</option>
          </select>
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">Menga mos ustozlarni ko'rsat</button>
    </form>`;
  openModal("quizModal");
}

function submitQuiz() {
  const a = {
    subject: $("quizSubject").value,
    format: $("quizFormat").value,
    district: $("quizDistrict").value,
    budget: $("quizBudget").value
  };
  const results = state.tutors
    .map((t) => ({ t, m: matchTutor(t, a) }))
    .filter(({ m }) => m.pct > 0)
    .sort((x, y) => y.m.pct - x.m.pct || getScore(y.t) - getScore(x.t))
    .slice(0, 6);
  renderQuizResults(results, a);
}

function matchTutor(t, a) {
  let got = 0, total = 0;
  const hits = [];
  if (a.subject !== "all") {
    total += 40;
    if (t.subject === a.subject) { got += 40; hits.push("Fan"); }
  }
  if (a.format !== "any") {
    total += 20;
    if (t.format === a.format || String(t.format || "").includes(a.format)) { got += 20; hits.push("Format"); }
  }
  if (a.district !== "any") {
    total += 20;
    if (t.district === a.district) { got += 20; hits.push("Hudud"); }
  }
  if (a.budget !== "all") {
    total += 20;
    if (Number(t.price) <= Number(a.budget)) { got += 20; hits.push("Narx"); }
  }
  const avg = getAvgRating(t.reviews);
  if (!total) {
    return { pct: Math.min(100, Math.round(50 + avg * 10)), hits: avg ? ["Baho"] : [] };
  }
  return { pct: Math.round((got / total) * 100), hits };
}

function renderQuizResults(results, a) {
  const summary = [
    a.subject !== "all" ? a.subject : null,
    a.format !== "any" ? a.format : null,
    a.district !== "any" ? a.district : null,
    a.budget !== "all" ? BUDGET_LABELS[a.budget] : null
  ].filter(Boolean).join(" · ") || "Barcha ustozlar";

  $("quizContent").innerHTML = `
    <h2>🎯 Sizga mos ustozlar</h2>
    <p class="modal-subtitle">${esc(summary)}</p>
    ${results.length
      ? `<div class="quiz-results">${results.map(({ t, m }) => `
          <div class="quiz-result">
            <div class="avatar sm">${esc(getInitials(t.name))}</div>
            <div class="quiz-result-info">
              <strong>${esc(t.name)}${t.verified ? " ✔" : ""}</strong>
              <small>${esc(t.subject)} · ${esc(t.district)} · ${esc(t.format)} · ${formatPrice(t.price)} so'm/oy</small>
              <small>★ ${getAvgRating(t.reviews) || "Yangi"} · 🏆 ${getScore(t)} ball${m.hits.length ? " · Mos: " + esc(m.hits.join(", ")) : ""}</small>
            </div>
            <span class="match-pill">${m.pct}%</span>
            <div class="quiz-result-actions">
              <button class="btn btn-sm btn-outline" data-action="detail" data-id="${esc(t.id)}">Batafsil</button>
              <button class="btn btn-sm btn-primary" data-action="book" data-id="${esc(t.id)}">Yozilish</button>
            </div>
          </div>`).join("")}</div>`
      : `<div class="empty-state">
          <h3>Bu shartlarga mos ustoz topilmadi</h3>
          <p>Shartlarni yumshatib qayta urinib ko'ring.</p>
        </div>`}
    <div class="detail-actions">
      <button class="btn btn-outline" data-action="openQuiz">🔄 Qayta test</button>
    </div>`;
}

/* =========================================================
   AUTH (Google) VA ROL
   ========================================================= */
function renderAuthUI() {
  const loading = $("authLoading"), login = $("loginBtn"), chip = $("userChip");
  const avatar = $("userAvatar"), initials = $("userInitials"), nameEl = $("userName"), logout = $("logoutBtn");

  loading.hidden = true;

  if (state.user) {
    login.hidden = true;
    chip.hidden = false;
    const md = state.user.user_metadata || {};
    const name = (state.profile && state.profile.full_name) || md.full_name || md.name || state.user.email || "Foydalanuvchi";
    nameEl.textContent = name;
    const avatarUrl = (state.profile && state.profile.avatar_url) || md.avatar_url || md.picture || "";
    if (avatarUrl) {
      avatar.src = avatarUrl;
      avatar.alt = name;
      avatar.hidden = false;
      initials.hidden = true;
    } else {
      avatar.hidden = true;
      avatar.removeAttribute("src");
      initials.hidden = false;
      initials.textContent = getInitials(name);
    }
    logout.hidden = false;
  } else {
    login.hidden = false;
    chip.hidden = true;
    avatar.hidden = true;
    initials.hidden = true;
    nameEl.textContent = "";
    logout.hidden = true;
  }

  const role = state.user && state.profile ? state.profile.role : null;
  $("adminNav").hidden = role !== "admin";
  $("teacherNav").hidden = role !== "teacher";
  $("meNav").hidden = !(role === "student" || role === "parent");
}

async function doLogin() {
  if (!DB.ready) {
    showToast("Firebase sozlanmagan. db.js faylini to'ldiring.");
    return;
  }
  const btn = $("loginBtn");
  btn.disabled = true;
  try {
    await DB.signInWithGoogle();
  } catch (e) {
    btn.disabled = false;
    showToast("Xato: " + e.message);
  }
}

async function doLogout() {
  const btn = $("logoutBtn");
  btn.disabled = true;
  try {
    await DB.signOut();
    showToast("Siz chiqdingiz.");
  } catch (e) {
    showToast("Xato: " + e.message);
  } finally {
    btn.disabled = false;
  }
}

async function fetchProfileWithRetry(userId) {
  for (let i = 0; i < 3; i++) {
    try {
      const p = await DB.fetchProfile(userId);
      if (p) return p;
    } catch (e) {
      if (i === 2) throw e;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

function clearUserState() {
  state.user = null;
  state.profile = null;
  state.favorites = [];
  state.favoriteRows = [];
  state.myBookings = [];
  state.myReviews = [];
  state.myTutor = null;
  state.admin = null;
  state.currentDetailId = null;
  ["detailModal", "bookModal", "compareModal", "quizModal", "onboardModal"].forEach((m) => closeModal(m));
  $("adminBody").innerHTML = "";
  $("teacherBody").innerHTML = "";
  $("meBody").innerHTML = "";
  $("detailModalContent").innerHTML = "";
}

async function handleAuthEvent(event, session) {
  const hasUser = !!(session && session.user);

  if (event === "SIGNED_OUT" || (event === "INITIAL_SESSION" && !hasUser)) {
    if (state.user) {
      clearUserState();
      renderAuthUI();
      renderPublicAll();
      if (state.route !== "home") redirectHome();
    }
    return;
  }

  if (!hasUser) return;
  if (state.user && state.user.id === session.user.id && state.profile) return;

  state.user = session.user;
  try {
    state.profile = await fetchProfileWithRetry(session.user.id);
    await Promise.all([loadPublicTutors(), loadFavorites(), loadMyBookings(), loadMyReviews()]);
  } catch (e) {
    showToast("Xato: " + e.message);
  }
  renderAuthUI();
  renderPublicAll();
  await applyRoute();
  maybeOnboard();
}

/* =========================================================
   BIRINCHI KIRISH: “SIZ KIMSIZ?”
   ========================================================= */
function openOnboard() {
  $("onboardStep").hidden = false;
  $("onboardParent").hidden = true;
  $("onboardLoading").hidden = true;
  $("onboardParentForm").reset();
  openModal("onboardModal");
}

function maybeOnboard() {
  if (state.user && state.profile && !state.profile.onboarded) openOnboard();
}

function finishOnboard(role) {
  closeModal("onboardModal");
  renderAuthUI();
  showToast("✅ Rol tanlandi: " + (ROLE_LABELS[role] || role));
  const target = role === "teacher" ? "#/teacher" : "#/me";
  if (location.hash === target) applyRoute();
  else location.hash = target;
}

async function pickRole(role) {
  if (role === "parent") {
    $("onboardStep").hidden = true;
    $("onboardParent").hidden = false;
    return;
  }
  if (role !== "teacher" && role !== "student") return;
  $("onboardLoading").hidden = false;
  try {
    const p = await DB.setMyRole(role);
    state.profile = p;
    finishOnboard(role);
  } catch (e) {
    showToast("Xato: " + e.message);
  } finally {
    $("onboardLoading").hidden = true;
  }
}

async function submitParentOnboard() {
  if (!state.user) return;
  const childName = $("obChildName").value.trim();
  const childGrade = $("obChildGrade").value;
  if (!childName) {
    showToast("Farzand ismini kiriting.");
    return;
  }
  if (!childGrade) {
    showToast("Farzand sinfini tanlang.");
    return;
  }
  $("onboardLoading").hidden = false;
  try {
    const p = await DB.setMyRole("parent");
    state.profile = p;
  } catch (e) {
    $("onboardLoading").hidden = true;
    showToast("Xato: " + e.message);
    return;
  }
  try {
    const p2 = await DB.updateProfile(state.user.id, { child_name: childName, child_grade: childGrade });
    state.profile = p2;
    $("onboardLoading").hidden = true;
    finishOnboard("parent");
  } catch (e2) {
    $("onboardLoading").hidden = true;
    closeModal("onboardModal");
    renderAuthUI();
    showToast("Rol saqlandi, ammo farzand ma'lumoti saqlanmadi. Kabinetimda to'ldiring.");
    location.hash = "#/me";
  }
}

/* =========================================================
   SAQLANGANLAR, ARIZALAR, SHARHLAR
   ========================================================= */
async function loadFavorites() {
  if (!state.user) return;
  const rows = (await DB.fetchFavorites(state.user.id)) || [];
  state.favoriteRows = rows;
  state.favorites = rows
    .filter((r) => {
      const t = Array.isArray(r.tutors) ? r.tutors[0] : r.tutors;
      return !!(t && t.status === "active");
    })
    .map((r) => r.tutor_id);
}
async function loadMyBookings() {
  if (!state.user) return;
  state.myBookings = (await DB.fetchMyBookings(state.user.id)) || [];
}
async function loadMyReviews() {
  if (!state.user) return;
  state.myReviews = (await DB.fetchMyReviews(state.user.id)) || [];
}

async function toggleFav(tutorId) {
  if (!state.user) {
    showToast("Saqlash uchun Google bilan kiring.");
    return;
  }
  const has = state.favorites.includes(tutorId);
  try {
    if (has) await DB.removeFavorite(state.user.id, tutorId);
    else await DB.addFavorite(state.user.id, tutorId);
    await loadFavorites();
    renderTutors();
    renderCompareTray();
    refreshDetail();
    if (state.route === "me") renderMe();
    showToast(has ? "Saqlanganlardan olib tashlandi." : "❤ Ustoz saqlanganlarga qo'shildi.");
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

/* ---------- Sinov darsiga yozilish ---------- */
function openBookModal(id) {
  const t = state.tutors.find((x) => x.id === id);
  if (!t) {
    showToast("Ustoz topilmadi.");
    return;
  }
  ["detailModal", "compareModal", "quizModal"].forEach((m) => {
    if (isOpen(m)) closeModal(m);
  });
  state.currentBookTutorId = id;
  $("bookTutorName").textContent = `Ustoz: ${t.name} — ${t.subject}`;
  if (state.user) {
    const md = state.user.user_metadata || {};
    const nm = (state.profile && state.profile.full_name) || md.full_name || md.name || "";
    if (nm && !$("studentName").value) $("studentName").value = nm;
  }
  openModal("bookModal");
}

async function submitBooking() {
  const name = $("studentName").value.trim();
  const phone = $("studentPhone").value.trim();
  const note = $("studentNote").value.trim();
  if (!name) {
    showToast("Ismingizni kiriting.");
    return;
  }
  if (phone.length < 5) {
    showToast("Telefon raqamingizni to'g'ri kiriting.");
    return;
  }
  if (!state.currentBookTutorId) return;
  const btn = $("bookSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Yuborilmoqda...";
  try {
    await DB.addBooking({
      tutor_id: state.currentBookTutorId,
      student_id: state.user ? state.user.id : null,
      name,
      phone,
      note: note || null
    });
    $("bookForm").reset();
    closeModal("bookModal");
    burstConfetti();
    showToast("✅ Ariza yuborildi! Ustoz uni o'z panelida ko'radi.");
    if (state.user) {
      await loadMyBookings();
      if (state.route === "me") renderMe();
    }
  } catch (e) {
    showToast("Xato: " + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Ariza yuborish";
  }
}

/* ---------- Sharh qoldirish ---------- */
async function submitReview(form) {
  if (!state.user) {
    showToast("Sharh yozish uchun Google bilan kiring.");
    return;
  }
  const tutorId = form.dataset.id;
  const author = $("revAuthor").value.trim();
  const rating = Number($("revRating").value);
  const text = $("revText").value.trim();
  if (!author) {
    showToast("Ismingizni kiriting.");
    return;
  }
  if (!text) {
    showToast("Fikringizni yozing.");
    return;
  }
  const btn = $("revSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Yuborilmoqda...";
  try {
    await DB.addReview({
      tutor_id: tutorId,
      user_id: state.user.id,
      author,
      rating: rating >= 1 && rating <= 5 ? rating : 5,
      text,
      status: "pending"
    });
    $("revText").value = "";
    await loadMyReviews();
    showToast("✅ Sharhingiz qabul qilindi. Admin tasdiqlagach e'lon qilinadi.");
    if (isOpen("detailModal")) renderDetail(tutorId);
    if (state.route === "me") renderMe();
  } catch (e) {
    const msg = e.code === "23505" ? "Siz bu ustozga allaqachon sharh yozgansiz." : e.message;
    showToast("Xato: " + msg);
    const b = $("revSubmitBtn");
    if (b) {
      b.disabled = false;
      b.textContent = "Sharhni yuborish";
    }
  }
}

/* =========================================================
   MARSHRUTLAR (hash routing)
   ========================================================= */
function showRoute(route) {
  $("homeView").hidden = route !== "home";
  $("panelAdmin").hidden = route !== "admin";
  $("panelTeacher").hidden = route !== "teacher";
  $("panelMe").hidden = route !== "me";
  if (route !== "home") window.scrollTo({ top: 0, behavior: "auto" });
}

function redirectHome() {
  const h = location.hash || "";
  if (h && h.charAt(0) === "#" && h !== "#/" && h.indexOf("#ustoz-") !== 0) {
    location.hash = "#/";
  } else {
    state.route = "home";
    showRoute("home");
  }
}

async function applyRoute() {
  const h = location.hash || "";

  if (h.indexOf("#ustoz-") === 0) {
    const id = decodeURIComponent(h.slice(7));
    state.route = "home";
    showRoute("home");
    if (state.tutors.some((t) => t.id === id)) {
      openDetailModal(id);
    } else {
      try { history.replaceState(null, "", location.pathname + location.search + "#/"); } catch (e) {}
      showToast("Ustoz topilmadi.");
    }
    return;
  }

  let route = "home";
  if (h === "#/admin") route = "admin";
  else if (h === "#/teacher") route = "teacher";
  else if (h === "#/me") route = "me";

  if (route !== "home") {
    if (!state.user || !state.profile) {
      showToast("Bu bo'lim uchun Google bilan kiring.");
      redirectHome();
      return;
    }
    if (!state.profile.onboarded) {
      showToast("Avval rolni tanlang.");
      openOnboard();
      redirectHome();
      return;
    }
    const role = state.profile.role;
    if (route === "admin" && role !== "admin") {
      showToast("Ruxsat yo'q: bu bo'lim faqat admin uchun.");
      redirectHome();
      return;
    }
    if (route === "teacher" && role !== "teacher") {
      showToast("Bu bo'lim faqat ustozlar uchun.");
      redirectHome();
      return;
    }
    if (route === "me" && role !== "student" && role !== "parent") {
      showToast("Bu bo'lim o'quvchi va ota-onalar uchun.");
      redirectHome();
      return;
    }
  }

  state.route = route;
  showRoute(route);
  if (route === "admin") loadAdminPanel();
  else if (route === "teacher") loadTeacherPanel();
  else if (route === "me") loadMePanel();
}

/* =========================================================
   ADMIN PANELI
   ========================================================= */
async function loadAdminPanel() {
  $("adminBody").innerHTML = loadingHtml("Admin paneli yuklanmoqda...");
  try {
    const [tutors, profiles, bookingsCount, pending, actions] = await Promise.all([
      DB.adminTutors(),
      DB.adminProfiles(),
      DB.adminBookingsCount(),
      DB.adminPendingReviews(),
      DB.adminActions()
    ]);
    state.admin = {
      tutors: tutors || [],
      profiles: profiles || [],
      bookingsCount: bookingsCount || 0,
      pending: pending || [],
      actions: actions || [],
      search: state.admin ? state.admin.search || "" : "",
      status: state.admin ? state.admin.status || "all" : "all"
    };
    renderAdmin();
  } catch (e) {
    $("adminBody").innerHTML = errorHtml(e.message);
    showToast("Xato: " + e.message);
  }
}

async function afterAdminChange() {
  await Promise.all([
    loadAdminPanel(),
    reloadPublic().catch(() => {})
  ]);
}

async function adminRemoveTutor(id) {
  const reason = prompt("Olib tashlash sababi (e'lon egasiga ko'rinadi):", "");
  if (reason === null) return;
  if (!reason.trim()) {
    showToast("Sabab yozing.");
    return;
  }
  if (!confirm("Ustozni katalogdan olib tashlaysizmi? E'lon egasi buni qaytara olmaydi.")) return;
  try {
    await DB.adminSetTutorStatus(id, "removed", reason.trim());
    showToast("✅ Ustoz olib tashlandi.");
    await afterAdminChange();
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

async function adminSetStatus(id, status, question, toastText) {
  if (!confirm(question)) return;
  try {
    await DB.adminSetTutorStatus(id, status, null);
    showToast(toastText);
    await afterAdminChange();
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

async function adminToggleVerify(id, value) {
  try {
    await DB.adminSetVerified(id, value);
    showToast(value ? "✅ Ustoz tasdiqlandi." : "Tasdiqlash bekor qilindi.");
    await afterAdminChange();
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

async function adminDeleteTutor(id) {
  if (!confirm("DIQQAT: Ustoz butunlay o'chiriladi. Uning sharhlari, arizalari va saqlanganlari ham o'chadi.")) return;
  if (!confirm("Bu amalni qaytarib bo'lmaydi. Haqiqatan ham butunlay o'chirasizmi?")) return;
  try {
    await DB.adminDeleteTutor(id);
    showToast("🗑 Ustoz butunlay o'chirildi.");
    await afterAdminChange();
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

async function adminReviewAction(op, id) {
  try {
    if (op === "approve") {
      await DB.adminSetReviewStatus(id, "approved");
      showToast("✅ Sharh tasdiqlandi.");
    } else if (op === "reject") {
      await DB.adminSetReviewStatus(id, "rejected");
      showToast("🚫 Sharh rad etildi.");
    } else if (op === "delete") {
      if (!confirm("Sharh butunlay o'chirilsinmi?")) return;
      await DB.adminDeleteReview(id);
      showToast("🗑 Sharh o'chirildi.");
    } else return;
    await afterAdminChange();
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

function renderAdmin() {
  const a = state.admin;
  if (!a) return;
  const tutors = a.tutors, profiles = a.profiles;
  const count = (s) => tutors.filter((t) => t.status === s).length;
  const roleCount = (r) => profiles.filter((p) => p.role === r).length;

  $("adminBody").innerHTML = `
    <div class="stat-grid">
      <div class="stat-tile"><strong>${count("active")}</strong><span>Faol ustozlar</span></div>
      <div class="stat-tile"><strong>${count("hidden")}</strong><span>Yashirilgan</span></div>
      <div class="stat-tile"><strong>${count("removed")}</strong><span>Olib tashlangan</span></div>
      <div class="stat-tile"><strong>${profiles.length}</strong><span>Foydalanuvchilar</span></div>
      <div class="stat-tile"><strong>${a.bookingsCount}</strong><span>Arizalar</span></div>
      <div class="stat-tile"><strong>${a.pending.length}</strong><span>Kutilayotgan sharhlar</span></div>
    </div>
    <p class="hint" style="margin-bottom: 14px;">Rollar: admin ${roleCount("admin")} · ustoz ${roleCount("teacher")} · o'quvchi ${roleCount("student")} · ota-ona ${roleCount("parent")}</p>

    <section class="panel-card">
      <div class="panel-card-head">
        <h3>Ustozlar (${tutors.length})</h3>
        <div class="toolbar">
          <input type="text" id="adminTutorSearch" placeholder="Ism, fan, hudud, telefon..." value="${esc(a.search || "")}" />
          <select id="adminTutorStatus">
            ${optionsPairs([["all", "Barchasi"], ["active", "Faol"], ["hidden", "Yashirilgan"], ["removed", "Olib tashlangan"]], a.status || "all")}
          </select>
        </div>
      </div>
      <div id="adminTutorsTable"></div>
    </section>

    <section class="panel-card">
      <h3>Kutilayotgan sharhlar (${a.pending.length})</h3>
      ${a.pending.length
        ? `<div class="list">${a.pending.map((r) => `
          <div class="list-item">
            <div class="list-main">
              <div class="list-title">${esc(r.author)} · <span class="rating">★ ${esc(r.rating)}</span> · ${esc(r.tutors && r.tutors.name ? r.tutors.name : "Ustoz")}</div>
              <p>${esc(r.text)}</p>
              <div class="list-meta">${esc(fmtDate(r.created_at))}</div>
            </div>
            <div class="list-side">
              <button class="btn btn-primary btn-sm" data-action="adminReviewApprove" data-id="${esc(r.id)}">✅ Tasdiqlash</button>
              <button class="btn btn-outline btn-sm" data-action="adminReviewReject" data-id="${esc(r.id)}">🚫 Rad etish</button>
              <button class="btn btn-danger btn-sm" data-action="adminReviewDelete" data-id="${esc(r.id)}">🗑 O'chirish</button>
            </div>
          </div>`).join("")}</div>`
        : `<p class="hint">Kutilayotgan sharhlar yo'q.</p>`}
    </section>

    <section class="panel-card">
      <h3>Foydalanuvchilar (${profiles.length})</h3>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Email</th><th>Ism</th><th>Rol</th><th>Rol tanlangan</th><th>Ro'yxatdan o'tgan</th></tr></thead>
          <tbody>
            ${profiles.map((p) => `
              <tr>
                <td>${esc(p.email || "—")}</td>
                <td>${esc(p.full_name || "—")}</td>
                <td><span class="status-badge ${p.role === "admin" ? "danger" : p.role === "teacher" ? "ok" : "muted"}">${esc(ROLE_LABELS[p.role] || p.role)}</span></td>
                <td>${p.onboarded ? "Ha" : "Yo'q"}</td>
                <td>${esc(fmtDate(p.created_at))}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel-card">
      <h3>Oxirgi admin amallari</h3>
      ${a.actions.length
        ? `<div class="list">${a.actions.map((x) => `
          <div class="list-item"><div class="list-main">
            <div class="list-title">${esc(x.action)}</div>
            <div class="list-meta">${esc(fmtDate(x.created_at))}${x.reason ? " · " + esc(x.reason) : ""}</div>
          </div></div>`).join("")}</div>`
        : `<p class="hint">Amallar yo'q.</p>`}
    </section>`;

  renderAdminTutorsTable();
}

function renderAdminTutorsTable() {
  const box = $("adminTutorsTable");
  if (!box || !state.admin) return;
  const q = (state.admin.search || "").trim().toLowerCase();
  const st = state.admin.status || "all";
  const rows = state.admin.tutors.filter((t) => {
    const okStatus = st === "all" || t.status === st;
    const okQ = !q || [t.name, t.subject, t.district, t.format, tutorPhone(t)]
      .some((v) => String(v || "").toLowerCase().includes(q));
    return okStatus && okQ;
  });

  if (!rows.length) {
    box.innerHTML = `<p class="hint">Ustozlar topilmadi.</p>`;
    return;
  }

  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Ustoz</th><th>Telefon</th><th>Narx</th><th>Holat</th><th>Tasdiqlangan</th><th>Amallar</th></tr></thead>
        <tbody>
          ${rows.map((t) => {
            const stLabel = t.status === "active" ? "Faol" : t.status === "hidden" ? "Yashirilgan" : "Olib tashlangan";
            const stClass = t.status === "active" ? "ok" : t.status === "hidden" ? "warn" : "danger";
            const acts = [];
            if (t.status === "active") acts.push(`<button class="btn btn-outline btn-sm" data-action="adminHide" data-id="${esc(t.id)}">🙈 Yashirish</button>`);
            if (t.status === "hidden" || t.status === "removed") acts.push(`<button class="btn btn-outline btn-sm" data-action="adminRestore" data-id="${esc(t.id)}">↩ Qaytarish</button>`);
            if (t.status !== "removed") acts.push(`<button class="btn btn-danger btn-sm" data-action="adminRemove" data-id="${esc(t.id)}">⛔ Olib tashlash</button>`);
            acts.push(`<button class="btn btn-outline btn-sm" data-action="adminVerify" data-id="${esc(t.id)}" data-value="${t.verified ? "0" : "1"}">${t.verified ? "✔ Tasdiqlangan (bekor qilish)" : "✔ Tasdiqlash"}</button>`);
            acts.push(`<button class="btn btn-danger btn-sm" data-action="adminDeleteTutor" data-id="${esc(t.id)}">🗑 Butunlay o'chirish</button>`);
            return `<tr>
              <td>
                <strong>${esc(t.name)}</strong><br>
                <small>${esc(t.subject)} · ${esc(t.district)} · ${esc(fmtDate(t.created_at))}</small>
                ${t.status === "removed" && t.removed_reason ? `<br><small>Sabab: ${esc(t.removed_reason)}</small>` : ""}
              </td>
              <td>${esc(tutorPhone(t) || "—")}</td>
              <td>${formatPrice(t.price)}</td>
              <td><span class="status-badge ${stClass}">${stLabel}</span></td>
              <td>${t.verified ? "✔ Ha" : "—"}</td>
              <td><div class="action-row">${acts.join("")}</div></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
}

/* =========================================================
   USTOZ PANELI
   ========================================================= */
async function loadTeacherPanel() {
  if (!state.user) return;
  $("teacherBody").innerHTML = loadingHtml("Ustoz paneli yuklanmoqda...");
  try {
    const t = await DB.fetchMyTutor(state.user.id);
    state.myTutor = t ? normalizeTutor(t, true) : null;
    renderTeacher();
  } catch (e) {
    $("teacherBody").innerHTML = errorHtml(e.message);
    showToast("Xato: " + e.message);
  }
}

/* ---------- E'lon qoralamasi (faqat yozilayotgan forma uchun) ---------- */
function collectDraft() {
  const d = {};
  ["tName", "tSubject", "tPrice", "tExp", "tDistrict", "tFormat", "tAddress", "tCert", "tBio", "tPhone"]
    .forEach((k) => {
      const el = $(k);
      if (el) d[k] = el.value;
    });
  return { name: d.tName, subject: d.tSubject, price: d.tPrice, exp: d.tExp, district: d.tDistrict, format: d.tFormat, address: d.tAddress, cert: d.tCert, bio: d.tBio, phone: d.tPhone };
}
function saveDraft() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(collectDraft())); } catch (e) {}
}
function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch (e) {
    return {};
  }
}
function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
}

function teacherFormHtml(v, isEdit) {
  v = v || {};
  return `
    <form id="teacherForm" class="panel-form" novalidate>
      <div class="form-row">
        <div class="form-group">
          <label for="tName">Ism familiya *</label>
          <input type="text" id="tName" maxlength="80" value="${esc(v.name || "")}" placeholder="Masalan: Azizbek Toshmatov" />
        </div>
        <div class="form-group">
          <label for="tSubject">Fan *</label>
          <select id="tSubject"><option value="">Fanni tanlang</option>${options(SUBJECTS, v.subject || "")}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="tPrice">Narx (so'm/oy) *</label>
          <input type="number" id="tPrice" min="0" step="10000" value="${esc(v.price ?? "")}" placeholder="400000" />
        </div>
        <div class="form-group">
          <label for="tExp">Tajriba (yil) *</label>
          <input type="number" id="tExp" min="0" max="60" step="1" value="${esc(v.exp ?? "")}" placeholder="5" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="tDistrict">Hudud *</label>
          <select id="tDistrict"><option value="">Hududni tanlang</option>${options(DISTRICTS, v.district || "")}</select>
        </div>
        <div class="form-group">
          <label for="tFormat">Format *</label>
          <select id="tFormat">${options(["Offline", "Online", "Offline / Online"], v.format || "Offline")}</select>
        </div>
      </div>
      <div class="form-group">
        <label for="tAddress">Manzil</label>
        <input type="text" id="tAddress" maxlength="160" value="${esc(v.address || "")}" placeholder="Masalan: 5/1 kvartal, 18-uy yonida" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="tCert">Sertifikat / malaka</label>
          <input type="text" id="tCert" maxlength="100" value="${esc(v.cert || "")}" placeholder="Masalan: IELTS 8.0" />
        </div>
        <div class="form-group">
          <label for="tPhone">Telefon raqam *</label>
          <input type="tel" id="tPhone" maxlength="30" value="${esc(v.phone || "")}" placeholder="+998 90 123 45 67" />
        </div>
      </div>
      <div class="form-group">
        <label for="tBio">O'zingiz haqingizda</label>
        <textarea id="tBio" rows="3" maxlength="600" placeholder="Dars uslubi, darajalar, natijalar...">${esc(v.bio || "")}</textarea>
      </div>
      <button type="submit" class="btn btn-primary" id="teacherSubmitBtn">${isEdit ? "O'zgarishlarni saqlash" : "E'lonni joylash"}</button>
      <p class="hint">E'lon darhol katalogda paydo bo'ladi. Admin uni tekshirib «Tasdiqlangan» belgisini qo'yishi mumkin.</p>
    </form>`;
}

function renderTeacher() {
  const body = $("teacherBody");
  const t = state.myTutor;

  if (!t) {
    body.innerHTML = `
      <section class="panel-card">
        <h3>Yangi e'lon yaratish</h3>
        <p class="hint" style="margin-bottom: 12px;">Sizda hali e'lon yo'q. Quyidagi ma'lumotlarni to'ldiring — e'loningiz katalogda ko'rinadi. Yozayotganingiz brauzerda saqlanadi, lekin e'lon faqat «E'lonni joylash» bosilganda bazaga yoziladi.</p>
        ${teacherFormHtml(readDraft(), false)}
      </section>`;
    return;
  }

  const status = t.status;
  const allReviews = t.reviews || [];
  const approved = allReviews.filter((r) => r.status === "approved");
  const avg = getAvgRating(approved);
  const bookings = (t.bookings || []).slice().sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const banner =
    status === "active"
      ? `<div class="panel-banner ok">✅ E'loningiz faol — katalogda ko'rinadi.</div>`
      : status === "hidden"
        ? `<div class="panel-banner warn">🙈 E'loningiz yashirilgan — katalogda ko'rinmaydi.</div>`
        : `<div class="panel-banner danger">⛔ Admin e'loningizni olib tashlagan.${t.removed_reason ? ` Sabab: ${esc(t.removed_reason)}` : ""}${t.removed_at ? ` (${esc(fmtDate(t.removed_at))})` : ""}</div>`;

  const toggle =
    status === "active"
      ? `<button class="btn btn-outline btn-sm" data-action="teacherHide" data-id="${esc(t.id)}">🙈 Yashirish</button>`
      : status === "hidden"
        ? `<button class="btn btn-primary btn-sm" data-action="teacherShow" data-id="${esc(t.id)}">👁 Katalogda ko'rsatish</button>`
        : "";

  const reviewsHtml = allReviews.length
    ? `<div class="list">${allReviews.map((r) => `
        <div class="list-item"><div class="list-main">
          <div class="list-title">${esc(r.author)} · <span class="rating">★ ${esc(r.rating)}</span> <span class="status-badge ${r.status === "approved" ? "ok" : r.status === "rejected" ? "danger" : "warn"}">${esc(REVIEW_STATUS_LABELS[r.status] || r.status)}</span></div>
          <p>${esc(r.text)}</p>
          <div class="list-meta">${esc(fmtDate(r.created_at))}</div>
        </div></div>`).join("")}</div>`
    : `<p class="hint">Hozircha sharhlar yo'q.</p>`;

  const bookingsHtml = bookings.length
    ? `<div class="list">${bookings.map((b) => `
        <div class="list-item"><div class="list-main">
          <div class="list-title">${esc(b.name)} · ${esc(b.phone)}</div>
          <div class="list-meta">${esc(fmtDate(b.created_at))}${b.note ? " · " + esc(b.note) : ""}</div>
        </div></div>`).join("")}</div>`
    : `<p class="hint">Hozircha arizalar yo'q. O'quvchilar «Yozilish» tugmasini bosganda shu yerda ko'rinadi.</p>`;

  const editSection = status === "removed"
    ? ""
    : `<section class="panel-card"><h3>E'lonni tahrirlash</h3>${teacherFormHtml({
        name: t.name, subject: t.subject, price: t.price, exp: t.exp, district: t.district,
        address: t.address || "", format: t.format, cert: t.cert || "", bio: t.bio || "", phone: t.phone || ""
      }, true)}</section>`;

  body.innerHTML = `${banner}
    <div class="stat-grid">
      <div class="stat-tile"><strong>${avg || "Yangi"}</strong><span>O'rtacha baho (${approved.length} sharh)</span></div>
      <div class="stat-tile"><strong>${bookings.length}</strong><span>Kelgan ariza</span></div>
      <div class="stat-tile"><strong>${formatPrice(t.price)}</strong><span>Narx (so'm/oy)</span></div>
      <div class="stat-tile"><strong>${t.verified ? "✔ Ha" : "— Yo'q"}</strong><span>Tasdiqlangan</span></div>
    </div>
    <section class="panel-card">
      <div class="panel-card-head">
        <h3>E'lon holati</h3>
        ${toggle}
      </div>
      <p class="hint">${esc(t.name)} — ${esc(t.subject)} · ${esc(t.district)} · ${esc(t.format)} · ${formatPrice(t.price)} so'm/oy</p>
    </section>
    ${editSection}
    <section class="panel-card"><h3>Kelgan arizalar (${bookings.length})</h3>${bookingsHtml}</section>
    <section class="panel-card"><h3>Sharhlar (${allReviews.length})</h3>${reviewsHtml}</section>`;
}

async function submitTeacherForm() {
  if (!state.user) return;
  if (state.myTutor && state.myTutor.status === "removed") {
    showToast("Admin olib tashlagan e'lonni tahrirlab bo'lmaydi.");
    return;
  }
  const payload = {
    name: $("tName").value.trim(),
    subject: $("tSubject").value,
    price: Number($("tPrice").value),
    exp: Number($("tExp").value),
    district: $("tDistrict").value,
    address: $("tAddress").value.trim(),
    format: $("tFormat").value,
    cert: $("tCert").value.trim(),
    bio: $("tBio").value.trim()
  };
  const phone = $("tPhone").value.trim();

  if (!payload.name) { showToast("Ism familiyani kiriting."); return; }
  if (!payload.subject) { showToast("Fanni tanlang."); return; }
  if (!isFinite(payload.price) || payload.price < 0) { showToast("Narxni to'g'ri kiriting."); return; }
  if (!isFinite(payload.exp) || payload.exp < 0 || payload.exp > 60) { showToast("Tajribani 0 dan 60 gacha kiriting."); return; }
  if (!payload.district) { showToast("Hududni tanlang."); return; }
  if (phone.length < 5) { showToast("Telefon raqamni to'g'ri kiriting."); return; }

  const btn = $("teacherSubmitBtn");
  const label = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Saqlanmoqda...";
  }

  try {
    if (state.myTutor) {
      await DB.updateTutor(state.myTutor.id, payload, phone);
    } else {
      await DB.createTutor(payload, phone, state.user.id);
      clearDraft();
    }
  } catch (e) {
    showToast("Xato: " + e.message);
    const b = $("teacherSubmitBtn");
    if (b) {
      b.disabled = false;
      b.textContent = label || "Saqlash";
    }
    return;
  }

  showToast("✅ E'lon saqlandi!");
  await Promise.all([loadTeacherPanel(), reloadPublic().catch(() => {})]);
}

async function teacherSetStatus(id, status) {
  try {
    await DB.setMyTutorStatus(id, status);
    showToast(status === "hidden" ? "🙈 E'lon yashirildi." : "✅ E'lon katalogda ko'rsatiladi.");
    await Promise.all([loadTeacherPanel(), reloadPublic().catch(() => {})]);
  } catch (e) {
    showToast("Xato: " + e.message);
  }
}

/* =========================================================
   O'QUVCHI / OTA-ONA KABINETI
   ========================================================= */
async function loadMePanel() {
  if (!state.user) return;
  $("meBody").innerHTML = loadingHtml("Kabinet yuklanmoqda...");
  try {
    await Promise.all([loadFavorites(), loadMyBookings(), loadMyReviews()]);
    renderMe();
  } catch (e) {
    $("meBody").innerHTML = errorHtml(e.message);
    showToast("Xato: " + e.message);
  }
}

function renderMe() {
  const body = $("meBody");
  if (!state.profile) {
    body.innerHTML = `<div class="empty-state"><h3>Profil yuklanmadi</h3><p>Sahifani yangilab, qayta urinib ko'ring.</p></div>`;
    return;
  }
  const p = state.profile;
  const isParent = p.role === "parent";

  const favRows = state.favoriteRows || [];
  const favHtml = favRows.length
    ? favRows.map((row) => {
        const t = Array.isArray(row.tutors) ? row.tutors[0] : row.tutors;
        if (!t || t.status !== "active") {
          return `<div class="list-item">
            <div class="list-main">
              <div class="list-title">Ustoz hozir katalogda yo'q</div>
              <div class="list-meta">E'lon yashirilgan yoki olib tashlangan.</div>
            </div>
            <div class="list-side"><button class="btn btn-outline btn-sm" data-action="fav" data-id="${esc(row.tutor_id)}">Olib tashlash</button></div>
          </div>`;
        }
        const phone = tutorPhone(t);
        return `<div class="list-item">
          <div class="list-main">
            <div class="list-title">${esc(t.name)} <span class="badge-subject">${esc(t.subject)}</span>${t.verified ? ` <span class="badge badge-verified">✔</span>` : ""}</div>
            <div class="list-meta">${formatPrice(t.price)} so'm/oy · ${esc(t.district)} · ${esc(t.format)}${phone ? " · " + esc(phone) : ""}</div>
          </div>
          <div class="list-side">
            <button class="btn btn-sm btn-primary" data-action="detail" data-id="${esc(row.tutor_id)}">Batafsil</button>
            <button class="btn btn-sm btn-outline" data-action="fav" data-id="${esc(row.tutor_id)}">♥ Olib tashlash</button>
          </div>
        </div>`;
      }).join("")
    : `<p class="hint">Saqlangan ustozlar yo'q. Katalogda ♡ tugmasini bosing.</p>`;

  const bookingsHtml = state.myBookings.length
    ? state.myBookings.map((b) => {
        const t = Array.isArray(b.tutors) ? b.tutors[0] : b.tutors;
        return `<div class="list-item">
          <div class="list-main">
            <div class="list-title">${esc(t ? t.name : "Ustoz")} ${t ? `<span class="badge-subject">${esc(t.subject)}</span>` : ""}</div>
            <div class="list-meta">${esc(fmtDate(b.created_at))} · ${esc(b.name)} · ${esc(b.phone)}${b.note ? " · " + esc(b.note) : ""}</div>
          </div>
          <div class="list-side"><span class="status-badge muted">Yuborilgan</span></div>
        </div>`;
      }).join("")
    : `<p class="hint">Hozircha arizalar yo'q. Ustoz tanlab, sinov darsiga yoziling.</p>`;

  const reviewsHtml = state.myReviews.length
    ? state.myReviews.map((r) => {
        const t = Array.isArray(r.tutors) ? r.tutors[0] : r.tutors;
        return `<div class="list-item">
          <div class="list-main">
            <div class="list-title">${esc(t ? t.name : "Ustoz")} · <span class="rating">★ ${esc(r.rating)}</span> <span class="status-badge ${r.status === "approved" ? "ok" : r.status === "rejected" ? "danger" : "warn"}">${esc(REVIEW_STATUS_LABELS[r.status] || r.status)}</span></div>
            <p>${esc(r.text)}</p>
            <div class="list-meta">${esc(fmtDate(r.created_at))}</div>
          </div>
        </div>`;
      }).join("")
    : `<p class="hint">Siz hali sharh yozmadingiz.</p>`;

  const profileForm = `
    <form id="profileForm" class="panel-form">
      <div class="form-row">
        <div class="form-group">
          <label for="pfName">Ism familiya</label>
          <input type="text" id="pfName" maxlength="80" value="${esc(p.full_name || "")}" placeholder="Masalan: Jasur Alimov" />
        </div>
        <div class="form-group">
          <label>Email</label>
          <input type="email" value="${esc(p.email || (state.user && state.user.email) || "")}" disabled />
        </div>
      </div>
      ${isParent ? `<div class="form-row">
        <div class="form-group">
          <label for="pfChildName">Farzand ismi</label>
          <input type="text" id="pfChildName" maxlength="60" value="${esc(p.child_name || "")}" placeholder="Masalan: Aziza" />
        </div>
        <div class="form-group">
          <label for="pfChildGrade">Farzand sinfi</label>
          <select id="pfChildGrade"><option value="">Sinfni tanlang</option>${options(GRADES, p.child_grade || "")}</select>
        </div>
      </div>` : ""}
      <button type="submit" class="btn btn-primary" id="profileSubmitBtn">Profilni saqlash</button>
    </form>`;

  body.innerHTML = `
    <div class="stat-grid">
      <div class="stat-tile"><strong>${esc(ROLE_LABELS[p.role] || p.role)}</strong><span>Rolingiz</span></div>
      <div class="stat-tile"><strong>${state.myBookings.length}</strong><span>Arizalarim</span></div>
      <div class="stat-tile"><strong>${state.myReviews.length}</strong><span>Sharhlarim</span></div>
      <div class="stat-tile"><strong>${state.favorites.length}</strong><span>Saqlanganlar</span></div>
    </div>
    <section class="panel-card">
      <h3>👤 Profil</h3>
      ${profileForm}
    </section>
    <section class="panel-card">
      <h3>❤ Saqlangan ustozlar (${favRows.length})</h3>
      <div class="list">${favHtml}</div>
    </section>
    <section class="panel-card">
      <h3>📋 Mening arizalarim (${state.myBookings.length})</h3>
      <div class="list">${bookingsHtml}</div>
    </section>
    <section class="panel-card">
      <h3>⭐ Mening sharhlarim (${state.myReviews.length})</h3>
      <div class="list">${reviewsHtml}</div>
    </section>`;
}

async function submitProfileForm() {
  if (!state.user || !state.profile) return;
  const patch = { full_name: $("pfName").value.trim() };
  if (!patch.full_name) {
    showToast("Ismni kiriting.");
    return;
  }
  if (state.profile.role === "parent") {
    patch.child_name = $("pfChildName") ? $("pfChildName").value.trim() : "";
    patch.child_grade = $("pfChildGrade") ? $("pfChildGrade").value : "";
  }
  const btn = $("profileSubmitBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Saqlanmoqda...";
  }
  try {
    const updated = await DB.updateProfile(state.user.id, patch);
    state.profile = updated;
    renderAuthUI();
    renderMe();
    showToast("✅ Profil saqlandi.");
  } catch (e) {
    showToast("Xato: " + e.message);
    const b = $("profileSubmitBtn");
    if (b) {
      b.disabled = false;
      b.textContent = "Profilni saqlash";
    }
  }
}

/* =========================================================
   HODISALAR
   ========================================================= */
async function onClick(e) {
  const closer = e.target.closest("[data-close]");
  if (closer) {
    closeModal(closer.dataset.close);
    return;
  }
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id || "";

  switch (action) {
    case "login": doLogin(); break;
    case "pickRole": pickRole(el.dataset.role); break;
    case "onboardBack":
      $("onboardParent").hidden = true;
      $("onboardStep").hidden = false;
      break;
    case "chip":
      state.selectedSubject = el.dataset.subject || "all";
      state.visibleCount = PAGE_SIZE;
      renderChips();
      renderTutors();
      break;
    case "lbTab":
      state.lbSubject = el.dataset.subject || "all";
      renderLeaderboard();
      break;
    case "detail":
      if (isOpen("quizModal")) closeModal("quizModal");
      if (isOpen("compareModal")) closeModal("compareModal");
      openDetailModal(id);
      break;
    case "book": openBookModal(id); break;
    case "fav": await toggleFav(id); break;
    case "share": shareTutor(state.tutors.find((t) => t.id === id)); break;
    case "compare":
    case "removeCompare": toggleCompare(id); break;
    case "openCompare": openCompareModal(); break;
    case "clearCompare":
      state.compareIds = [];
      renderTutors();
      renderCompareTray();
      break;
    case "openQuiz": openQuiz(); break;
    case "adminRemove": await adminRemoveTutor(id); break;
    case "adminHide": await adminSetStatus(id, "hidden", "Ustoz yashirilsinmi? Katalogda ko'rinmaydi.", "🙈 Ustoz yashirildi."); break;
    case "adminRestore": await adminSetStatus(id, "active", "Ustoz qaytarilsinmi? Katalogda ko'rinadi.", "✅ Ustoz qaytarildi."); break;
    case "adminVerify": adminToggleVerify(id, el.dataset.value === "1"); break;
    case "adminDeleteTutor": await adminDeleteTutor(id); break;
    case "adminReviewApprove": await adminReviewAction("approve", id); break;
    case "adminReviewReject": await adminReviewAction("reject", id); break;
    case "adminReviewDelete": await adminReviewAction("delete", id); break;
    case "teacherHide": await teacherSetStatus(id, "hidden"); break;
    case "teacherShow": await teacherSetStatus(id, "active"); break;
    default: break;
  }
}

function onSubmit(e) {
  const f = e.target;
  if (!f || !f.id) return;
  switch (f.id) {
    case "bookForm": e.preventDefault(); submitBooking(); break;
    case "reviewForm": e.preventDefault(); submitReview(f); break;
    case "quizForm": e.preventDefault(); submitQuiz(); break;
    case "onboardParentForm": e.preventDefault(); submitParentOnboard(); break;
    case "teacherForm": e.preventDefault(); submitTeacherForm(); break;
    case "profileForm": e.preventDefault(); submitProfileForm(); break;
    default: break;
  }
}

function onInput(e) {
  const t = e.target;
  if (!t) return;
  if (t.id === "searchInput") {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.visibleCount = PAGE_SIZE;
      renderTutors();
    }, 180);
  } else if (t.id === "adminTutorSearch") {
    if (state.admin) state.admin.search = t.value;
    renderAdminTutorsTable();
  } else if (t.closest && t.closest("#teacherForm") && !state.myTutor) {
    saveDraft();
  }
}

function onChange(e) {
  const t = e.target;
  if (!t) return;
  if (t.id === "favOnly" && t.checked && !state.user) {
    t.checked = false;
    showToast("Saqlanganlarni ko'rish uchun Google bilan kiring.");
    return;
  }
  if (["districtFilter", "formatFilter", "maxPriceFilter", "minRatingFilter", "sortFilter", "verifiedOnly", "favOnly"].includes(t.id)) {
    state.visibleCount = PAGE_SIZE;
    renderTutors();
  } else if (t.id === "adminTutorStatus") {
    if (state.admin) state.admin.status = t.value;
    renderAdminTutorsTable();
  }
}

function onKeydown(e) {
  if (e.key === "Escape") {
    ["detailModal", "bookModal", "quizModal", "compareModal"].forEach((m) => {
      if (isOpen(m)) closeModal(m);
    });
  }
}

function bindEvents() {
  document.addEventListener("click", onClick);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  document.addEventListener("keydown", onKeydown);
  window.addEventListener("hashchange", () => { applyRoute(); });
  window.addEventListener("scroll", () => {
    const btn = $("toTopBtn");
    if (btn) btn.hidden = window.scrollY < 500;
  }, { passive: true });

  $("themeToggle").addEventListener("click", toggleTheme);
  $("installBtn").addEventListener("click", installApp);
  $("loginBtn").addEventListener("click", doLogin);
  $("logoutBtn").addEventListener("click", doLogout);
  $("openQuizBtn").addEventListener("click", openQuiz);
  $("loadMoreBtn").addEventListener("click", () => {
    state.visibleCount += PAGE_SIZE;
    renderTutors();
  });
  $("resetFiltersBtn").addEventListener("click", resetFilters);
  $("adminRefreshBtn").addEventListener("click", loadAdminPanel);
  $("teacherRefreshBtn").addEventListener("click", loadTeacherPanel);
  $("meRefreshBtn").addEventListener("click", loadMePanel);
  $("toTopBtn").addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: prefersReduced() ? "auto" : "smooth" });
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop && backdrop.id !== "onboardModal") closeModal(backdrop.id);
    });
  });
}

/* =========================================================
   SOZLAMA XATOSI (URL/key hali qo'yilmagan)
   ========================================================= */
function showConfigNotice() {
  const n = $("configNotice");
  n.hidden = false;
  n.innerHTML = "⚠️ <strong>Firebase sozlanmagan.</strong> <code>db.js</code> faylidagi <code>FIREBASE_CONFIG</code> qiymatlarini Firebase loyihangizdan to'ldiring, keyin <code>firestore.rules</code> faylini Firestore Rules bo'limiga joylashtirib, Publish bosing.";
  $("authLoading").textContent = "Sozlanmagan";
  $("authLoading").hidden = false;
  $("loginBtn").hidden = false;
  $("loginBtn").disabled = true;
  $("resultsCount").textContent = "Ma'lumotlar bazasi sozlanmagan";
  $("tutorsGrid").innerHTML = `<div class="empty-state"><h3>Ma'lumotlar bazasi hali sozlanmagan</h3><p>db.js fayliga Firebase sozlamalarini qo'ying.</p></div>`;
}

/* =========================================================
   ISHGA TUSHIRISH
   Tartib: getSession -> profil -> ma'lumotlar -> render
   ========================================================= */
async function init() {
  applyTheme();
  fillStaticOptions();
  bindEvents();
  renderChips();
  registerSW();
  setupInstall();

  if (!DB.ready) {
    showConfigNotice();
    return;
  }

  $("authLoading").hidden = false;
  $("loginBtn").hidden = true;

  try {
    const session = await DB.getSession();
    if (session && session.user) {
      state.user = session.user;
      state.profile = await fetchProfileWithRetry(session.user.id);
    }
    await loadPublicTutors();
    if (state.user) {
      await Promise.all([loadFavorites(), loadMyBookings(), loadMyReviews()]);
    }
    renderPublicAll();
    renderAuthUI();
    await applyRoute();
    if (state.user) maybeOnboard();
  } catch (e) {
    $("authLoading").hidden = true;
    $("loginBtn").hidden = false;
    $("resultsCount").textContent = "Ma'lumot yuklanmadi";
    $("tutorsGrid").innerHTML = errorHtml(e.message);
    showToast("Xato: " + e.message);
  }

  DB.client.auth.onAuthStateChange((event, session) => {
    setTimeout(() => { handleAuthEvent(event, session).catch(() => {}); }, 0);
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
