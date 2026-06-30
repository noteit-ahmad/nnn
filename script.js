/* =========================================================
   CONFIG — edit this block for each business you set up
   ========================================================= */
const CONFIG = {
  BUSINESS_NAME: "Your Business Name",

  // Paste the URL you get after deploying apps-script-backend.gs
  // as a Web App (see the setup notes at the top of that file).
  SCRIPT_URL: "https://script.google.com/macros/s/AKfycbzmlas9LSIrgUqc79Mvddf5qH5mwyNQSQTtovXyxJ7yjSq3H7tXrVgxOyrmZca2BNldFQ/exec",

  // Reward tiers. min/max are inclusive point thresholds.
  // Edit the names and "reward" copy to match what this business
  // actually wants to offer — the gauge and progress text update
  // automatically based on these numbers.
  TIERS: [
    { min: 0, max: 19, name: "Member", reward: "Collect points on every visit." },
    { min: 20, max: 39, name: "Regular", reward: "10% off your next visit." },
    { min: 40, max: 49, name: "Insider", reward: "A free item, on us." },
    { min: 50, max: Infinity, name: "Patron", reward: "20% off and first access to new drops." },
  ],

  SESSION_KEY: "loyaltyOwnerSession",
};

/* =========================================================
   TIER LOGIC
   ========================================================= */
function getTierInfo(points) {
  const tiers = CONFIG.TIERS;
  const index = tiers.findIndex((t) => points >= t.min && points <= t.max);
  const current = tiers[Math.max(index, 0)];
  const next = tiers[index + 1];

  let progressPercent = 100;
  let progressLabel = "You've reached our top tier.";

  if (next) {
    const span = next.min - current.min;
    const into = points - current.min;
    progressPercent = Math.max(0, Math.min(100, (into / span) * 100));
    const remaining = next.min - points;
    progressLabel = `${remaining} point${remaining === 1 ? "" : "s"} to ${next.name}`;
  }

  return { current, next, progressPercent, progressLabel };
}

/* =========================================================
   SMALL HELPERS
   ========================================================= */
function $(id) {
  return document.getElementById(id);
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function maskCardId(cardId) {
  if (!cardId) return "•••• 0000";
  const tail = cardId.slice(-4).padStart(4, "0");
  return `•••• ${tail}`;
}

function getUrlParams() {
  const params = new URLSearchParams(window.location.search);
  return { card: params.get("card"), owner: params.get("owner") };
}

function getSession() {
  try {
    const raw = localStorage.getItem(CONFIG.SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session.token || !session.expiresAt) return null;
    if (new Date(session.expiresAt).getTime() < Date.now()) return null;
    return session;
  } catch (e) {
    return null;
  }
}

function setSession(token, expiresAt) {
  localStorage.setItem(CONFIG.SESSION_KEY, JSON.stringify({ token, expiresAt }));
}

function clearSession() {
  localStorage.removeItem(CONFIG.SESSION_KEY);
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  requestAnimationFrame(() => {
    toast.style.opacity = "1";
  });
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.classList.add("hidden"), 300);
  }, 2200);
}

function showView(id) {
  ["cardView", "loginView", "dashboardView"].forEach((viewId) => {
    $(viewId).classList.toggle("hidden", viewId !== id);
  });
}

/* =========================================================
   API
   ========================================================= */
async function callApi(action, params = {}) {
  if (!CONFIG.SCRIPT_URL || CONFIG.SCRIPT_URL.includes("PASTE_YOUR")) {
    throw new Error("Apps Script URL isn't set yet in script.js (CONFIG.SCRIPT_URL).");
  }
  const query = new URLSearchParams({ action, ...params }).toString();
  const response = await fetch(`${CONFIG.SCRIPT_URL}?${query}`);
  if (!response.ok) throw new Error("Network error talking to the backend.");
  return response.json();
}

/* =========================================================
   CARD VIEW (customer-facing, read-only)
   ========================================================= */
function renderCard({ cardId, name, points, isDemo }) {
  const { current, progressPercent, progressLabel } = getTierInfo(points);

  $("cardEyebrow").textContent = isDemo ? `${CONFIG.BUSINESS_NAME} · Demo card` : CONFIG.BUSINESS_NAME;
  $("cardId").textContent = maskCardId(cardId);
  $("tierStamp").textContent = current.name;
  $("cardName").textContent = name || "Guest";
  $("gaugeFill").style.width = `${progressPercent}%`;
  $("progressText").textContent = progressLabel;
  $("rewardCopy").textContent = current.reward;
  $("rewardCard").style.setProperty("--tier-glow", `rgba(201, 165, 92, ${0.1 + progressPercent / 400})`);

  showView("cardView");
}

function renderNotFound() {
  $("cardEyebrow").textContent = CONFIG.BUSINESS_NAME;
  $("cardId").textContent = "•••• ----";
  $("tierStamp").textContent = "—";
  $("cardName").textContent = "Card not found";
  $("gaugeFill").style.width = "0%";
  $("progressText").textContent = "";
  $("rewardCopy").textContent = "We couldn't find this card. Ask at the counter to get it linked to your account.";
  showView("cardView");
}

async function loadCardView(cardId) {
  try {
    const data = await callApi("getCard", { card: cardId });
    if (!data.found) {
      renderNotFound();
      return;
    }
    renderCard({ cardId: data.cardId, name: data.name, points: data.points, isDemo: false });
  } catch (e) {
    renderNotFound();
  }
}

function loadDemoCard() {
  renderCard({ cardId: "DEMO0427", name: "Alex Rivera", points: 32, isDemo: true });
}

/* =========================================================
   LOGIN VIEW
   ========================================================= */
function setupLoginView() {
  const form = $("loginForm");
  const errorEl = $("loginError");
  const submitBtn = $("loginSubmit");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorEl.classList.add("hidden");
    submitBtn.disabled = true;
    submitBtn.textContent = "Signing in…";

    const email = $("loginEmail").value.trim();
    const password = $("loginPassword").value;

    try {
      const data = await callApi("login", { email, password });
      if (data.success) {
        setSession(data.token, data.expiresAt);
        const { card } = getUrlParams();
        await loadDashboard(card || "");
      } else {
        errorEl.textContent = data.message || "That email or password isn't right.";
        errorEl.classList.remove("hidden");
      }
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Sign in";
    }
  });

  $("backToCard").addEventListener("click", () => {
    renderPublicView();
  });
}

/* =========================================================
   DASHBOARD VIEW (owner-facing)
   ========================================================= */
let dashboardCustomers = [];

function setupDashboardView() {
  $("signOutBtn").addEventListener("click", async () => {
    const session = getSession();
    clearSession();
    if (session) {
      callApi("logout", { token: session.token }).catch(() => {});
    }
    showView("loginView");
  });

  $("searchInput").addEventListener("input", (e) => {
    renderCustomerList(filterCustomers(e.target.value));
  });
}

function filterCustomers(query) {
  const q = query.trim().toLowerCase();
  if (!q) return dashboardCustomers;
  return dashboardCustomers.filter(
    (c) => c.name.toLowerCase().includes(q) || c.cardId.toLowerCase().includes(q)
  );
}

function renderCustomerList(customers) {
  const list = $("customerList");

  if (customers.length === 0) {
    list.innerHTML = `<div class="empty-state">No cards linked yet. Tap a new card here once it's assigned to a customer.</div>`;
    return;
  }

  list.innerHTML = customers
    .map((c) => {
      const { current } = getTierInfo(c.points);
      return `
        <div class="customer-row" data-card-id="${escapeHtml(c.cardId)}">
          <div class="who">
            <div class="name">${escapeHtml(c.name)}</div>
            <div class="meta">${maskCardId(c.cardId)} · ${escapeHtml(current.name)}</div>
          </div>
          <div class="points-badge">${c.points} pts</div>
          <form class="add-points-form" data-card-id="${escapeHtml(c.cardId)}">
            <input type="number" min="1" step="1" placeholder="+ pts" required />
            <button type="submit">Add</button>
          </form>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".add-points-form").forEach((form) => {
    form.addEventListener("submit", handleAddPoints);
  });
}

async function handleAddPoints(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const cardId = form.dataset.cardId;
  const input = form.querySelector("input");
  const button = form.querySelector("button");
  const pointsToAdd = parseInt(input.value, 10);

  if (!pointsToAdd || pointsToAdd < 1) return;

  const session = getSession();
  if (!session) {
    showView("loginView");
    return;
  }

  button.disabled = true;
  button.textContent = "…";

  try {
    const data = await callApi("addPoints", { token: session.token, card: cardId, points: pointsToAdd });
    if (data.success) {
      const customer = dashboardCustomers.find((c) => c.cardId === cardId);
      if (customer) customer.points = data.points;
      input.value = "";
      renderCustomerList(filterCustomers($("searchInput").value));
      showToast("Points added.");
    } else {
      showToast(data.message || "Couldn't add points — try again.");
    }
  } catch (err) {
    showToast("Couldn't reach the backend — try again.");
  } finally {
    button.disabled = false;
    button.textContent = "Add";
  }
}

async function loadDashboard(prefillCardId) {
  const session = getSession();
  if (!session) {
    showView("loginView");
    return;
  }

  $("dashEyebrow").textContent = CONFIG.BUSINESS_NAME;
  $("dashTitle").textContent = "Customers";
  $("customerList").innerHTML = `<div class="empty-state">Loading…</div>`;
  showView("dashboardView");

  try {
    const data = await callApi("getCustomers", { token: session.token });
    if (!data.success) {
      clearSession();
      showView("loginView");
      $("loginError").textContent = "Your session expired — sign in again.";
      $("loginError").classList.remove("hidden");
      return;
    }
    dashboardCustomers = data.customers || [];

    if (prefillCardId) {
      $("searchInput").value = prefillCardId;
    }
    renderCustomerList(filterCustomers($("searchInput").value));
  } catch (err) {
    $("customerList").innerHTML = `<div class="empty-state">Couldn't load customers. Check your connection and refresh.</div>`;
  }
}

/* =========================================================
   ROUTING / INIT
   ========================================================= */
function renderPublicView() {
  const { card } = getUrlParams();
  if (card) {
    loadCardView(card);
  } else {
    loadDemoCard();
  }
}

async function init() {
  setupLoginView();
  setupDashboardView();

  $("ownerLink").addEventListener("click", () => showView("loginView"));

  const { card, owner } = getUrlParams();
  const session = getSession();

  if (session) {
    await loadDashboard(card || "");
  } else if (owner) {
    showView("loginView");
  } else {
    renderPublicView();
  }
}

document.addEventListener("DOMContentLoaded", init);
