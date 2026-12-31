const state = {
  dashboard: null,
  leads: [],
  properties: [],
  residents: [],
  finance: null,
  page: "Overview",
  overviewMarkup: "",
  baseOverviewMarkup: "",
  selectedPropertyId: null,
  selectedRoomId: null,
  selectedRoomPropertyId: null,
  roomSharingFilter: "all",
  noticeBeingEdited: null,
  publicProperty: null,
  staff: [],
  staffId: null,
  user: null,
  csrfToken: null,
  appEventsBound: false,
  toastTimer: null,
  routeDetail: null
};

const iconMap = { bed: "bed", wallet: "wallet", spark: "sparkles", door: "door", building: "building", users: "users", chart: "chart" };
const amenityOptions = [
  { name: "Wi-Fi", icon: "wifi", aliases: ["wifi", "wi fi"] },
  { name: "Housekeeping", icon: "sparkles" },
  { name: "Daily Cleaning", icon: "sparkles" },
  { name: "Laundry Service", icon: "laundry", aliases: ["laundry"] },
  { name: "Drinking Water", icon: "droplets" },
  { name: "Hot Water / Geyser", icon: "shower", aliases: ["hot water", "geyser"] },
  { name: "Parking", icon: "car" },
  { name: "CCTV", icon: "camera" },
  { name: "Security", icon: "shield" },
  { name: "Power Backup", icon: "zap" },
  { name: "Air Conditioning", icon: "air-vent", aliases: ["ac", "a/c"] },
  { name: "Meals", icon: "utensils", aliases: ["food"] },
  { name: "Kitchen", icon: "cooking" },
  { name: "Refrigerator", icon: "refrigerator", aliases: ["fridge"] },
  { name: "TV", icon: "tv", aliases: ["television"] },
  { name: "Elevator", icon: "arrow-up-down", aliases: ["lift"] }
];
const residentServicePages = ["Food", "Laundry", "Emergency SOS"];
const pageDescriptions = {
  "Properties": ["Your properties", "Manage PG details, rates, visibility and available capacity."],
  "Residents": ["Residents", "Current and previous resident stays from your property records."],
  "Bookings & leads": ["Bookings & leads", "Review stay applications and follow up on enquiries."],
  "Payments": ["Payments & finance", "Record resident payments and property expenses."],
  "Operations": ["Service requests", "Review resident requests, set priority and assign staff."],
  "Mess menu": ["Mess menu", "Plan daily meals, weekly menus and special occasion menus for residents."],
  "Growth centre": ["Your growth centre", "Track published listings, available beds and enquiry activity."],
  "Analytics": ["Business insights", "Explore occupancy, payments, expenses and enquiry trends."],
  "Platform admin": ["PG platform control center", "Manage PG owners, listings and platform activity."],
  "Rates & notices": ["Property setup", "Set day-wise and monthly prices and publish resident notices."],
  "Find a PG": ["Find a place to feel at home", "Compare published PGs, meal options and prices."],
  "Staff workspace": ["Staff work queue", "See requests assigned to you and record work updates."],
  "Resident app": ["My Stay", "View your room, rent, notices and service requests in one place."],
  "Profile & documents": ["Resident profile & documents", "Manage personal details, emergency contacts, guarantors and private documents."],
  "Room details": ["Room details", "Review your room, bed, included amenities and house rules."],
  "Rent & payments": ["Rent & payments", "Review your rent due, eligible payment options and transaction history."],
  "Maintenance": ["Maintenance", "Raise a service request and follow updates from your property team."],
  "Food": ["Food", "Check whether meals are included in your stay and ask your property team about meal options."],
  "Laundry": ["Laundry", "Check laundry availability and timings with your property team."],
  "Visitors": ["Visitors", "Register, approve, verify and monitor property visitors."],
  "Visitor management": ["Visitor management", "Register, approve, verify and monitor visitors."],
  "Electricity": ["Electricity meters", "Configure room meters, tariffs, readings, sharing rules and billing."],
  "Electricity bills": ["Electricity bills", "View electricity bills, payment status and disputed charges."],
  "Emergency SOS": ["Emergency SOS", "Important emergency guidance for your stay."]
};
const workspacePages = {
  owner: ["Overview", "Properties", "Residents", "Profile & documents", "Visitors", "Electricity", "Bookings & leads", "Payments", "Operations", "Mess menu", "Rates & notices", "Growth centre", "Analytics", "Find a PG", "Staff workspace"],
  resident: ["Find a PG", "Resident app", "Room details", "Rent & payments", "Electricity bills", "Maintenance", "Profile & documents", "Visitors", ...residentServicePages],
  staff: ["Staff workspace", "Profile & documents", "Visitors", "Electricity"],
  admin: ["Platform admin"]
};

function allowedWorkspacePages() {
  if (state.user?.role === "owner" && state.user.status === "pending_review") return ["Overview", "Properties", "Rates & notices", "Find a PG"];
  return workspacePages[state.user?.role] || [];
}

async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (state.csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) headers["X-CSRF-Token"] = state.csrfToken;
  const response = await fetch(path, {
    ...options,
    headers
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return result;
}

function showAuthScreen(mode = "login", role = "resident", message = "", feedbackType = "error", emailPrefill = "") {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  const roleOptions = [
    ["resident", "Resident"],
    ["owner", "PG owner"]
  ];
  const isOwnerRegistration = mode === "register" && role === "owner";
  authView.innerHTML = `
    <div class="auth-surround" aria-hidden="true"><span class="auth-surround-orbit orbit-top"></span><span class="auth-surround-orbit orbit-bottom"></span><span class="auth-surround-spark spark-top">✳</span><span class="auth-surround-spark spark-bottom">✳</span><span class="auth-surround-label label-left">A LITTLE MORE LIKE HOME</span><span class="auth-surround-label label-right">MADE FOR BETTER DAYS</span></div>
    <div class="auth-layout">
      <aside class="auth-story">
        <a class="brand story-brand" href="#home" data-go-home><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
        <div class="auth-story-copy">
          <p class="home-kicker"><span></span> ${isOwnerRegistration ? "MADE FOR PG OWNERS" : "A BETTER WAY TO STAY"}</p>
          <h2>${isOwnerRegistration ? "Your property.<br><em>Made simpler.</em>" : "Find your place.<br><em>Feel at home.</em>"}</h2>
          <p>${isOwnerRegistration ? "Bring your listings, residents and everyday operations together in one place." : "Whether you're finding a new space or managing one, a better stay starts here."}</p>
          <div class="story-benefit"><span>⌂</span><div><strong>${isOwnerRegistration ? "Showcase your spaces" : "A place that fits"}</strong><small>${isOwnerRegistration ? "Set up properties, rates and amenities." : "Explore stays and compare the details."}</small></div></div>
          <div class="story-benefit"><span>✳</span><div><strong>${isOwnerRegistration ? "Keep your PG organized" : "All in one place"}</strong><small>${isOwnerRegistration ? "Review stay requests and support residents." : "Keep your stay or property organized."}</small></div></div>
        </div>
        <p class="story-footer">MADE FOR BETTER STAYS <span>✳</span></p>
      </aside>
    <section class="auth-card">
      <div class="auth-card-header"><a class="brand auth-brand" href="#home" data-go-home><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a><button type="button" class="auth-home-button" data-go-home aria-label="Go to home page" title="Go to home page">${iconMarkup("home", 19)}</button></div>
      <p class="eyebrow">${mode === "login" ? "WELCOME BACK" : "GET STARTED"}</p>
      <h1>${mode === "login" ? "Sign in to Staywise" : isOwnerRegistration ? "Create your owner account" : "Create your account"}</h1>
      <p class="auth-intro">${mode === "login" ? "Sign in with the email address linked to your account." : isOwnerRegistration ? "Create your account and prepare your PG listings. Publishing becomes available after your account is approved." : "Create a resident account to explore PGs and send stay requests."}</p>
      ${message ? `<p class="auth-message auth-message-${escapeHtml(feedbackType)}" role="alert">${escapeHtml(message)}</p>` : ""}
      ${mode === "register" ? `<div class="auth-role-switch" role="group" aria-label="Account type">${roleOptions.map(([value, label]) => `<button type="button" class="${role === value ? "selected" : ""}" data-auth-role="${value}" aria-pressed="${role === value}">${label}</button>`).join("")}</div>` : ""}
      <form id="authForm" class="auth-form">
        ${mode === "register" ? `<label>Full name<input name="fullName" required maxlength="100" autocomplete="name" placeholder="Your name"></label><label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"></label><label>Phone number${phoneInputMarkup("Phone number", true)}</label>${role === "owner" ? `<label>Business or organization name<input name="organizationName" required maxlength="150" placeholder="e.g. Cedar Living"></label>` : ""}<label>Password<span class="password-control"><input name="password" type="password" aria-label="Password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="At least 12 characters"><button class="password-visibility-toggle" type="button" data-toggle-password="password" aria-label="Show password">${iconMarkup("eye", 18)}</button></span></label>` : `<label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" value="${escapeHtml(emailPrefill)}"></label><label>Password<span class="password-control"><input name="password" type="password" aria-label="Password" required maxlength="128" autocomplete="current-password" placeholder="Your password"><button class="password-visibility-toggle" type="button" data-toggle-password="password" aria-label="Show password">${iconMarkup("eye", 18)}</button></span></label><div class="auth-login-links"><button type="button" data-auth-mode="forgot-password">Forgot password?</button></div>`}
        <button class="button button-primary auth-submit" type="submit">${mode === "login" ? "Sign in" : "Create account"} ${iconMarkup("arrow-right", 15)}</button>
      </form>
      <p class="auth-switch">${mode === "login" ? `New here? <button type="button" data-auth-mode="register">Create an account</button>` : `Already registered? <button type="button" data-auth-mode="login">Sign in</button>`}</p>
    </section>
    </div>
    <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;

  bindPasswordToggles(authView);
  authView.querySelectorAll("[data-go-home]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    openHome();
  }));
  authView.querySelectorAll("[data-auth-mode]").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.authMode === "forgot-password") {
      const url = new URL(window.location.href);
      url.searchParams.set("auth", "forgot");
      url.searchParams.delete("role");
      history.pushState({ auth: "forgot" }, "", url);
      showForgotPasswordScreen();
    } else {
      openHomeAuth(button.dataset.authMode, "resident");
    }
  }));
  authView.querySelectorAll("[data-auth-role]").forEach(button => button.addEventListener("click", () => {
    const url = new URL(window.location.href);
    if (button.dataset.authRole === "owner") url.searchParams.set("role", "owner");
    else url.searchParams.delete("role");
    history.replaceState({}, "", url);
    showAuthScreen("register", button.dataset.authRole);
  }));
  authView.querySelector("#authForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form).entries());
    if (mode === "register") body.phone = formatPhoneValue(body.phone);
    try {
      const result = mode === "login"
        ? await api("/api/auth/login", { method: "POST", body: JSON.stringify(body) })
        : await api("/api/auth/register", { method: "POST", body: JSON.stringify({ ...body, role }) });
      state.user = result.user;
      state.csrfToken = result.csrfToken;
      await loadWorkspace();
    } catch (error) {
      showAuthScreen(mode, role, error.message);
    }
  });
}

function openHome() {
  const url = new URL(window.location.href);
  url.searchParams.delete("auth");
  url.searchParams.delete("role");
  url.searchParams.delete("page");
  url.hash = "";
  history.pushState({}, "", url);
  showHome();
}

function openHomeAuth(mode = "login", role = "resident") {
  const url = new URL(window.location.href);
  url.hash = "";
  url.searchParams.delete("page");
  url.searchParams.set("auth", mode);
  if (mode === "register" && role === "owner") url.searchParams.set("role", "owner");
  else url.searchParams.delete("role");
  history.pushState({}, "", url);
  showAuthScreen(mode, role);
}

function renderPublicRoute() {
  const params = new URLSearchParams(window.location.search);
  const auth = params.get("auth");
  if (auth === "forgot") showForgotPasswordScreen();
  else if (auth === "login" || auth === "register") showAuthScreen(auth, params.get("role") === "owner" ? "owner" : "resident");
  else showHome();
}

function showSamplePreview() {
  const authView = document.getElementById("authView");
  const pages = {
    Properties: ["Property", "Location", "Beds", "Occupancy", "Status"],
    Residents: ["Resident", "Property", "Room", "Next payment", "Stay"],
    "Bookings & leads": ["Prospect", "Interested in", "Move-in", "Source", "Status"],
    Payments: ["Resident", "Property", "Type", "Date", "Amount", "Status"],
    Operations: ["Request", "Property", "Category", "Priority", "Status"]
  };
  const rows = {
    Properties: [["Cedar House", "Indiranagar · Bengaluru", "42", "34 / 42", "Published"], ["Maple Residency", "Baner · Pune", "28", "19 / 28", "Published"], ["The Fern", "HSR Layout · Bengaluru", "36", "22 / 36", "Draft"]],
    Residents: [["Aarav Mehta", "Cedar House", "204 · Bed A", "₹9,500 · Due 5 Jan", "Active"], ["Diya Nair", "Maple Residency", "105 · Bed B", "₹8,000 · Paid", "Active"], ["Kabir Shah", "The Fern", "301 · Bed A", "₹10,000 · Due 8 Jan", "Active"]],
    "Bookings & leads": [["Mira Kapoor", "Cedar House", "12 Jan 2027", "Website", "New enquiry"], ["Rohan Iyer", "Maple Residency", "18 Jan 2027", "Referral", "Visit scheduled"], ["Anaya Rao", "The Fern", "1 Feb 2027", "Website", "Follow-up"]],
    Payments: [["Aarav Mehta", "Cedar House", "Rent", "5 Dec 2026", "₹9,500", "Paid"], ["Diya Nair", "Maple Residency", "Rent", "5 Dec 2026", "₹8,000", "Paid"], ["Kabir Shah", "The Fern", "Deposit", "8 Dec 2026", "₹10,000", "Pending"]],
    Operations: [["Bathroom tap leak", "Cedar House · 204", "Maintenance", "High", "In progress"], ["Wi-Fi connection", "Maple Residency · 105", "Wi-Fi", "Normal", "Assigned"], ["Laundry pickup", "The Fern · 301", "Housekeeping", "Low", "Resolved"]]
  };
  const renderPage = page => {
    authView.querySelectorAll(".sample-preview-title").forEach(title => { title.textContent = page; });
    const propertyFilter = authView.querySelector(".sample-filter")?.value || "All properties";
    const propertyColumn = page === "Properties" ? 0 : 1;
    const filteredRows = propertyFilter === "All properties" ? rows[page] : rows[page].filter(row => row[propertyColumn].startsWith(propertyFilter));
    authView.querySelector(".sample-preview-table").innerHTML = `<thead><tr>${pages[page].map(item => `<th scope="col">${escapeHtml(item)}</th>`).join("")}</tr></thead><tbody>${filteredRows.length ? filteredRows.map(row => `<tr>${row.map(item => `<td>${escapeHtml(item)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${pages[page].length}">No sample entries for this property on this page.</td></tr>`}</tbody>`;
    authView.querySelectorAll("[data-sample-page]").forEach(button => {
      const active = button.dataset.samplePage === page;
      button.classList.toggle("active", active);
      button.setAttribute("aria-current", active ? "page" : "false");
    });
  };
  authView.innerHTML = `<main class="sample-preview"><header class="sample-preview-header"><a class="brand" href="/" data-sample-home><span class="brand-name">staywise.</span></a><span class="sample-preview-badge">SAMPLE DATA · NOT SAVED</span><button class="button button-secondary" type="button" data-sample-home>Exit preview</button></header><section class="sample-preview-layout"><nav class="sample-preview-nav" aria-label="Sample pages">${Object.keys(pages).map(page => `<button type="button" data-sample-page="${escapeHtml(page)}">${escapeHtml(page)}</button>`).join("")}</nav><div class="sample-preview-content"><p class="eyebrow">DEMO WORKSPACE · FICTIONAL ENTRIES</p><h1 class="sample-preview-title"></h1><p>Explore the workspace with sample records. Nothing here is connected to your account.</p><div class="sample-preview-summary"><article><span>Properties</span><strong>3</strong></article><article><span>Active residents</span><strong>75</strong></article><article><span>Open requests</span><strong>2</strong></article></div><section class="setup-panel sample-preview-panel"><div class="setup-panel-heading"><h2>Sample records</h2><label>Property<select class="sample-filter" aria-label="Filter sample entries by property"><option>All properties</option><option>Cedar House</option><option>Maple Residency</option><option>The Fern</option></select></label></div><div class="lead-table-wrap" role="region" aria-label="Sample records" tabindex="0"><table class="lead-table sample-preview-table"></table></div></section><p class="sample-preview-notice">Preview only: records are fictional and are never saved to your account.</p></div></section></main>`;
  authView.classList.remove("hidden");
  document.getElementById("app").classList.add("hidden");
  authView.querySelectorAll("[data-sample-page]").forEach(button => button.addEventListener("click", () => renderPage(button.dataset.samplePage)));
  authView.querySelectorAll("[data-sample-home]").forEach(button => button.addEventListener("click", event => { event.preventDefault(); openHome(); }));
  authView.querySelector(".sample-filter").addEventListener("change", () => renderPage(authView.querySelector(".sample-preview-title").textContent));
  renderPage("Properties");
}

function showHome() {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  authView.innerHTML = `
    <div class="home-page">
      <header class="home-header home-container">
        <a class="brand home-brand" href="#home" data-home-reset aria-label="Staywise home"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
        <nav class="home-nav" aria-label="Home navigation"><a href="#stays" data-scroll="stays">Explore stays</a><a href="#why-us" data-scroll="why-us">Why us</a><a href="#about" data-scroll="about">About</a><a href="#for-owners" data-scroll="for-owners">For owners</a><a href="#contact" data-scroll="contact">Contact</a></nav>
        <div class="home-actions"><button type="button" class="home-signin" data-home-auth="login">Sign in</button><button type="button" class="home-button" data-home-preview>Preview workspace</button><button type="button" class="home-button" data-home-auth="register">Get started <span>↗</span></button><details class="home-mobile-menu"><summary aria-label="Open navigation menu">${iconMarkup("menu", 22)}</summary><nav aria-label="Mobile home navigation"><a href="#stays" data-scroll="stays">Explore stays <span>↗</span></a><a href="#why-us" data-scroll="why-us">Why us <span>↗</span></a><a href="#about" data-scroll="about">About <span>↗</span></a><a href="#for-owners" data-scroll="for-owners">For owners <span>↗</span></a><a href="#contact" data-scroll="contact">Contact <span>↗</span></a><a href="#home-faq" data-scroll="home-faq">FAQs <span>↗</span></a><button type="button" data-home-preview>Preview workspace</button><button type="button" data-home-auth="register">Get started <span>↗</span></button></nav></details></div>
      </header>
      <div id="homeContent">
        <section class="home-hero home-container">
          <div class="hero-copy"><p class="home-kicker"><span></span> A BETTER WAY TO FIND YOUR PLACE</p><h1>Find a place<br>to <em>belong.</em></h1><p class="hero-description">A fresh start begins with the right space. Discover PGs that fit your life, your budget, and your kind of everyday.</p><div class="hero-actions"><button class="home-button hero-button" type="button" data-scroll="stays">Explore places <span>↗</span></button><button class="home-text-link" type="button" data-scroll="how-it-works">See how it works <span>↗</span></button></div><div class="hero-note"><span>✳</span><p>Less searching, more living.<br><strong>Let's find your kind of home.</strong></p></div></div>
          <div class="home-art" aria-hidden="true"><div class="art-sun"></div><div class="art-window"><i></i></div><div class="art-frame"></div><div class="art-floor"></div><div class="art-bed"><span></span></div><div class="art-pillow"></div><div class="art-table"></div><div class="art-lamp"></div><div class="art-plant"><i></i><i></i><i></i></div><div class="art-stamp"><span>MADE FOR</span><strong>better<br>days.</strong><span>✳ &nbsp; STAYWISE</span></div><div class="art-caption"><span>✳</span><div><strong>Space to settle in.</strong><small>Room for everything ahead.</small></div></div><div class="art-label">A LITTLE MORE LIKE HOME &nbsp; ↗</div></div>
        </section>
        <div class="home-marquee" aria-hidden="true"><span>GOOD PLACES</span><b>✳</b><span>FRESH STARTS</span><b>✳</b><span>BETTER EVERYDAYS</span><b>✳</b><span>ROOM TO BELONG</span><b>✳</b><span>GOOD PLACES</span></div>
        <section class="home-assurance home-container" aria-label="What you can do on Staywise"><div><span class="assurance-icon">${iconMarkup("search", 20)}</span><p><strong>Find your fit</strong><small>Search by city, area or amenity</small></p></div><div><span class="assurance-icon">${iconMarkup("wallet", 20)}</span><p><strong>Compare the details</strong><small>See rates, meals and deposits</small></p></div><div><span class="assurance-icon">${iconMarkup("heart", 20)}</span><p><strong>Settle in simply</strong><small>Request a stay in one place</small></p></div></section>
        <section class="home-listings home-container" id="stays"><div class="home-section-heading"><div><p class="home-kicker"><span></span> FIND YOUR SPACE</p><h2>Somewhere good<br>to <em>come home to.</em></h2></div><p>Every stay is different. Explore the details and find the one that feels right for you.</p></div>
          <form id="homeSearch" class="home-search"><label>WHAT ARE YOU LOOKING FOR?<input name="q" placeholder="PG, neighbourhood or amenity"></label><label>YOUR CITY<input name="city" placeholder="Where do you want to stay?"></label><button class="home-button" type="submit">Search stays <span>↗</span></button></form>
          <div class="home-quick-search" aria-label="Popular amenity searches"><span>LOOKING FOR</span><button type="button" data-home-query="Wi-Fi">Wi-Fi</button><button type="button" data-home-query="Laundry">Laundry</button><button type="button" data-home-query="Parking">Parking</button><button type="button" id="clearHomeSearch">Clear search</button></div>
          <div class="home-listing-heading"><div><h3>Explore available stays</h3><p id="homeListingCount" aria-live="polite">Finding places for you...</p></div><span>THOUGHTFULLY MADE FOR EVERYDAY LIVING ✳</span></div>
          <div id="homePropertyList" class="public-property-grid home-property-grid" aria-live="polite"></div>
        </section>
        <section class="home-details home-container" id="why-us"><div class="details-intro"><p class="home-kicker"><span></span> WHY STAYWISE</p><h2>More clarity.<br><em>More peace of mind.</em></h2><p>Because finding a place is about more than four walls. Get to know the details before you take the next step.</p><button class="home-text-link" type="button" data-scroll="stays">Find your place <span>↗</span></button><div class="details-signature" aria-hidden="true"><span>✳</span> THE DETAILS MAKE<br>THE DIFFERENCE.</div></div><div class="details-grid"><article><span>${iconMarkup("wallet", 22)}</span><h3>Know the costs</h3><p>Compare available day-wise and monthly rates, plus deposits and minimum stays.</p></article><article><span>${iconMarkup("sparkles", 22)}</span><h3>Choose your essentials</h3><p>Check listed amenities and see whether meals are included in your chosen rate.</p></article><article><span>${iconMarkup("clipboard", 22)}</span><h3>Get the full picture</h3><p>Read house rules and public updates before sending a request.</p></article><article><span>${iconMarkup("key", 22)}</span><h3>Stay in the loop</h3><p>Follow your request and, once approved, find your stay details in your account.</p></article></div></section>
        <section class="home-how home-container" id="how-it-works"><p class="home-kicker"><span></span> THE SIMPLE WAY TO STAY</p><h2>Make room for <em>what's next.</em></h2><div class="home-steps"><article><span>01</span><h3>Discover your place</h3><p>Search available PGs and explore the neighbourhoods that work for you.</p></article><article><span>02</span><h3>Know the details</h3><p>Compare rates, meals, deposits and amenities before choosing a stay.</p></article><article><span>03</span><h3>Request your stay</h3><p>Create a resident account and send a request. The owner reviews it before confirming.</p></article></div></section>
        <section class="home-about home-container" id="about"><div class="about-art" aria-hidden="true"><div class="about-art-arch"><span>✳</span></div><div class="about-art-note"><small>A LITTLE NOTE FROM US</small><strong>There's room<br>for <em>you here.</em></strong><span>WITH CARE, STAYWISE ↗</span></div><span class="about-art-label">A BETTER WAY TO STAY &nbsp; / &nbsp; EVERY DAY</span></div><div class="about-copy"><p class="home-kicker"><span></span> A LITTLE ABOUT US</p><h2>A better stay<br>starts with <em>belonging.</em></h2><p>Moving somewhere new should feel like the start of something good, not a maze of unanswered questions.</p><p>Staywise brings residents and PG owners together in one place: explore the details, request a stay and keep the everyday organized.</p><button class="home-text-link" type="button" data-scroll="how-it-works">Get to know how it works <span>↗</span></button></div></section>
        <section class="home-faq home-container" id="home-faq"><div><p class="home-kicker"><span></span> GOOD TO KNOW</p><h2>A few things<br><em>you might wonder.</em></h2><p>Everything you need for a more confident start.</p></div><div class="faq-list"><details><summary>Can I browse without an account?<span>+</span></summary><p>Yes. Explore available PGs and compare their details first. You'll need a resident account to send a stay request.</p></details><details><summary>What does the listed price include?<span>+</span></summary><p>Each available rate shows its price, meal inclusion, deposit and minimum stay. Check the property details to compare the options.</p></details><details><summary>Is my stay confirmed when I send a request?<span>+</span></summary><p>Not yet. The PG owner reviews your request and assigns a room and bed if it is approved.</p></details><details><summary>Can I list my own PG?<span>+</span></summary><p>Yes. Register as a PG owner to prepare your property details. Publishing is available after your account is approved.</p></details></div></section>
        <section class="home-owner home-container" id="for-owners"><div><p class="home-kicker"><span></span> FOR THE PEOPLE BEHIND THE PLACES</p><h2>Good stays start<br>with <em>great hosts.</em></h2><p>Bring your properties, residents and everyday operations together in one thoughtful space.</p><div class="owner-features"><span>${iconMarkup("check", 15)} Manage listings &amp; rates</span><span>${iconMarkup("check", 15)} Review stay requests</span><span>${iconMarkup("check", 15)} Track resident requests</span></div></div><button class="home-button" type="button" data-home-auth="owner">Get started as an owner <span>↗</span></button></section>
        <section class="home-contact home-container" id="contact"><div class="contact-intro"><p class="home-kicker"><span></span> CONTACT US</p><h2>Let's make room<br>for <em>good conversations.</em></h2><p>Have a question? Start with our frequently asked questions or explore a stay to send a request to its owner.</p><button class="home-button" type="button" data-scroll="home-faq">Explore FAQs <span>↗</span></button></div><div class="contact-card"><span class="contact-card-icon">${iconMarkup("mail", 24)}</span><p class="contact-card-label">SAY HELLO</p><h3>We'd love to<br>hear from you.</h3><p class="contact-email">hello@example.com</p><p class="contact-disclaimer">Sample contact address only. Replace with a real support address before launch.</p><button type="button" class="home-text-link" data-scroll="stays">Explore available stays <span>↗</span></button></div></section>
        <footer class="home-footer home-container"><div><strong>staywise.</strong><p>Made for better stays, and everything in between.</p></div><nav aria-label="Footer navigation"><a href="#stays" data-scroll="stays">Explore stays</a><a href="#why-us" data-scroll="why-us">Why us</a><a href="#about" data-scroll="about">About</a><a href="#home-faq" data-scroll="home-faq">FAQs</a><a href="#contact" data-scroll="contact">Contact</a><a href="/privacy.html">Privacy Policy</a><a href="/terms.html">Terms of Service</a></nav><span>Find your kind of home ✳</span></footer>
      </div>
    </div>`;
  const content = authView.querySelector("#homeContent");
  authView.querySelector("[data-home-reset]").addEventListener("click", event => {
    event.preventDefault();
    showHome();
    window.scrollTo(0, 0);
  });
  authView.querySelectorAll("[data-home-auth]").forEach(button => button.addEventListener("click", () => {
    openHomeAuth(button.dataset.homeAuth === "login" ? "login" : "register", button.dataset.homeAuth === "owner" ? "owner" : "resident");
  }));
  authView.querySelectorAll("[data-home-preview]").forEach(button => button.addEventListener("click", showSamplePreview));
  authView.querySelectorAll("[data-scroll]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    const menu = link.closest(".home-mobile-menu");
    if (menu) menu.open = false;
    if (!authView.querySelector(`#${link.dataset.scroll}`)) showHome();
    authView.querySelector(`#${link.dataset.scroll}`)?.scrollIntoView({ behavior: "smooth" });
  }));
  const form = authView.querySelector("#homeSearch");
  let latestSearch = 0;
  async function loadListings(params = new URLSearchParams()) {
    const searchId = ++latestSearch;
    const list = authView.querySelector("#homePropertyList");
    const count = authView.querySelector("#homeListingCount");
    count.textContent = "Finding places for you...";
    try {
      const properties = await api(`/api/public/properties?${params}`);
      if (!list.isConnected || searchId !== latestSearch) return;
      count.textContent = `${properties.length} ${properties.length === 1 ? "place" : "places"} available`;
      list.innerHTML = renderPublicPropertyCards(properties);
      list.querySelectorAll("[data-view-property]").forEach(button => button.addEventListener("click", async () => {
        try {
          const property = await api(`/api/public/properties/${encodeURIComponent(button.dataset.viewProperty)}`);
          if (!content.isConnected) return;
          content.innerHTML = `<div class="home-container home-detail"></div>`;
          await renderPublicProperty(content.firstElementChild, property, showHome, () => openHomeAuth());
          window.scrollTo(0, 0);
        } catch (error) {
          showToast(error.message);
        }
      }));
    } catch (error) {
      if (!list.isConnected || searchId !== latestSearch) return;
      count.textContent = "Could not load stays.";
      list.innerHTML = `<div class="home-search-error" role="alert">${escapeHtml(error.message)} Please try searching again.</div>`;
    }
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    loadListings(new URLSearchParams(new FormData(form)));
  });
  authView.querySelectorAll("[data-home-query]").forEach(button => button.addEventListener("click", () => {
    form.elements.q.value = button.dataset.homeQuery;
    form.requestSubmit();
  }));
  authView.querySelector("#clearHomeSearch").addEventListener("click", () => {
    form.reset();
    form.requestSubmit();
  });
  loadListings();
}

function showForgotPasswordScreen(emailPrefill = "") {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  authView.innerHTML = `
    <section class="auth-card">
      <a class="brand auth-brand" href="/"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
      <p class="eyebrow">ACCOUNT RECOVERY</p>
      <h1>Reset your password</h1>
      <p class="auth-intro">Enter the email address used for your account. We’ll show the same confirmation either way.</p>
      <form id="passwordResetRequestForm" class="auth-form">
        <label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" value="${escapeHtml(emailPrefill)}"></label>
        <p id="passwordResetRequestFeedback" class="auth-message hidden" role="status" aria-live="polite"></p>
        <button class="button button-primary auth-submit" type="submit">Continue ${iconMarkup("arrow-right", 15)}</button>
      </form>
      <p class="auth-switch"><button type="button" id="returnToSignIn">Back to sign in</button></p>
    </section>
    <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;
  bindPasswordToggles(authView);
  authView.querySelector("#returnToSignIn").addEventListener("click", () => {
    const url = new URL(window.location.href);
    url.searchParams.set("auth", "login");
    history.replaceState(null, "", url);
    showAuthScreen("login", "resident", "", "error", emailPrefill);
  });
  authView.querySelector("#passwordResetRequestForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const feedback = form.querySelector("#passwordResetRequestFeedback");
    submit.disabled = true;
    try {
      const result = await api("/api/auth/password-reset-requests", {
        method: "POST",
        body: JSON.stringify({ email: form.elements.email.value })
      });
      feedback.textContent = result.message;
      feedback.className = "auth-message auth-message-success";
      if (result.localPreviewId) {
        const preview = await api(`/api/auth/password-reset-preview/${encodeURIComponent(result.localPreviewId)}`);
        if (preview.available) {
          feedback.insertAdjacentHTML("beforeend", `<span class="reset-preview-note"> Local preview only — no email was sent.</span><a class="button button-secondary reset-preview-link" href="${escapeHtml(preview.resetUrl)}">Open password reset link ${iconMarkup("external", 15)}</a>`);
        } else {
          feedback.insertAdjacentHTML("beforeend", `<span class="reset-preview-note"> No local email preview is available. If this account exists, the request was accepted without revealing account details.</span>`);
        }
      } else {
        feedback.insertAdjacentHTML("beforeend", `<span class="reset-preview-note"> Email delivery is not configured in this environment. Contact your platform administrator for help.</span>`);
      }
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = "auth-message auth-message-error";
    } finally {
      submit.disabled = false;
    }
  });
}

async function showPasswordResetScreen(token) {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  const showUnavailable = message => {
    authView.innerHTML = `
      <section class="auth-card">
        <a class="brand auth-brand" href="/"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
        <p class="eyebrow">ACCOUNT RECOVERY</p><h1>Reset link unavailable</h1>
        <p class="auth-message auth-message-error" role="alert">${escapeHtml(message)}</p>
        <button class="button button-primary auth-submit" id="requestAnotherReset" type="button">Request another link</button>
      </section>
      <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;
    authView.querySelector("#requestAnotherReset").addEventListener("click", () => {
      history.replaceState(null, "", "/?auth=forgot");
      showForgotPasswordScreen();
    });
  };
  if (!token) {
    showUnavailable("This reset link is invalid or missing its token.");
    return;
  }
  try {
    await api(`/api/auth/password-reset/${encodeURIComponent(token)}`);
  } catch (error) {
    showUnavailable(error.message);
    return;
  }
  authView.innerHTML = `
    <section class="auth-card">
      <a class="brand auth-brand" href="/"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
      <p class="eyebrow">ACCOUNT RECOVERY</p><h1>Choose a new password</h1>
      <p class="auth-intro">Use 12–128 characters. Changing your password will sign out other active sessions.</p>
      <form id="passwordResetForm" class="auth-form" novalidate>
        <label>New password<span class="password-control"><input name="password" type="password" aria-label="New password" required minlength="12" maxlength="128" autocomplete="new-password" aria-describedby="resetPasswordError"><button class="password-visibility-toggle" type="button" data-toggle-password="password" aria-label="Show password">${iconMarkup("eye", 18)}</button></span><small id="resetPasswordError" class="field-error" aria-live="polite"></small></label>
        <label>Confirm new password<span class="password-control"><input name="confirmPassword" type="password" aria-label="Confirm new password" required minlength="12" maxlength="128" autocomplete="new-password" aria-describedby="resetConfirmError"><button class="password-visibility-toggle" type="button" data-toggle-password="confirmPassword" aria-label="Show password">${iconMarkup("eye", 18)}</button></span><small id="resetConfirmError" class="field-error" aria-live="polite"></small></label>
        <p id="passwordResetFeedback" class="auth-message hidden" role="alert"></p>
        <button class="button button-primary auth-submit" type="submit">Save new password ${iconMarkup("arrow-right", 15)}</button>
      </form>
    </section>
    <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;
  const form = authView.querySelector("#passwordResetForm");
  bindPasswordToggles(form);
  const password = form.elements.password;
  const confirmation = form.elements.confirmPassword;
  const validate = () => {
    const passwordMessage = password.value.length < 12 ? "Password must contain at least 12 characters." : "";
    const confirmationMessage = !confirmation.value ? "Please confirm your password." : password.value !== confirmation.value ? "Passwords do not match." : "";
    password.setAttribute("aria-invalid", passwordMessage ? "true" : "false");
    confirmation.setAttribute("aria-invalid", confirmationMessage ? "true" : "false");
    form.querySelector("#resetPasswordError").innerHTML = passwordMessage ? `${iconMarkup("alert", 13)} ${escapeHtml(passwordMessage)}` : "";
    form.querySelector("#resetConfirmError").innerHTML = confirmationMessage ? `${iconMarkup("alert", 13)} ${escapeHtml(confirmationMessage)}` : "";
    return !passwordMessage && !confirmationMessage;
  };
  password.addEventListener("input", () => { if (password.getAttribute("aria-invalid") === "true") validate(); });
  confirmation.addEventListener("input", () => { if (confirmation.value || confirmation.getAttribute("aria-invalid") === "true") validate(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!validate()) return;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api(`/api/auth/password-reset/${encodeURIComponent(token)}`, {
        method: "POST",
        body: JSON.stringify({ password: password.value, confirmPassword: confirmation.value })
      });
      state.user = null;
      state.csrfToken = null;
      history.replaceState(null, "", "/?auth=login");
      showAuthScreen("login", "resident", "Your password was reset. Sign in with your new password.", "success");
    } catch (error) {
      const feedback = form.querySelector("#passwordResetFeedback");
      feedback.textContent = error.message;
      feedback.className = "auth-message auth-message-error";
      submit.disabled = false;
    }
  });
}

function showToast(message, type = "info") {
  const toast = document.getElementById("toast");
  const iconName = type === "success" ? "check-circle" : type === "error" ? "alert" : type === "warning" ? "alert" : "info";
  toast.innerHTML = `<span class="toast-icon">${iconMarkup(iconName, 15)}</span><span>${escapeHtml(message)}</span>`;
  toast.dataset.state = type;
  toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function confirmAction(message, { title = "Please confirm", confirmLabel = "Confirm", destructive = false } = {}) {
  const dialog = document.getElementById("confirmDialog");
  const cancel = document.getElementById("confirmDialogCancel");
  const accept = document.getElementById("confirmDialogAccept");
  dialog.returnValue = "";
  document.getElementById("confirmDialogTitle").textContent = title;
  document.getElementById("confirmDialogMessage").textContent = message;
  accept.textContent = confirmLabel;
  accept.className = `button ${destructive ? "button-danger" : "button-primary"}`;
  return new Promise(resolve => {
    const acceptAction = () => dialog.close("confirm");
    const cancelAction = () => dialog.close("cancel");
    const finish = () => {
      accept.removeEventListener("click", acceptAction);
      cancel.removeEventListener("click", cancelAction);
      resolve(dialog.returnValue === "confirm");
    };
    dialog.addEventListener("close", finish, { once: true });
    accept.addEventListener("click", acceptAction, { once: true });
    cancel.addEventListener("click", cancelAction, { once: true });
    dialog.showModal();
  });
}

function bindPasswordToggles(root) {
  root.querySelectorAll("[data-toggle-password]").forEach(toggle => toggle.addEventListener("click", () => {
    const form = toggle.closest("form");
    const input = form?.elements[toggle.dataset.togglePassword];
    if (!input) return;
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    toggle.innerHTML = iconMarkup(visible ? "eye-off" : "eye", 18);
    toggle.setAttribute("aria-label", visible ? "Hide password" : "Show password");
  }));
}

function beginFormSubmit(form, loadingLabel = "Saving…") {
  if (form.dataset.submitting === "true") return null;
  const button = form.querySelector('button[type="submit"]');
  const previous = button ? { html: button.innerHTML, disabled: button.disabled } : null;
  form.dataset.submitting = "true";
  form.setAttribute("aria-busy", "true");
  if (button) {
    button.disabled = true;
    button.textContent = loadingLabel;
  }
  return () => {
    delete form.dataset.submitting;
    form.removeAttribute("aria-busy");
    if (button?.isConnected && previous) {
      button.disabled = previous.disabled;
      button.innerHTML = previous.html;
    }
  };
}

function bindListingControls({
  container,
  rowSelector,
  searchSelector,
  searchParam,
  pageParam,
  paginationSelector,
  countSelector,
  filters = [],
  pageSize = 10
}) {
  const rows = [...container.querySelectorAll(rowSelector)];
  const search = container.querySelector(searchSelector);
  const pagination = container.querySelector(paginationSelector);
  const count = container.querySelector(countSelector);
  if (!rows.length || !search || !pagination) return;
  const params = new URLSearchParams(window.location.search);
  search.value = params.get(searchParam) || "";
  filters.forEach(filter => {
    const control = container.querySelector(filter.selector);
    if (!control) return;
    const allowed = [...control.options].map(option => option.value);
    const selected = params.get(filter.param);
    control.value = allowed.includes(selected) ? selected : filter.defaultValue;
  });
  let page = Math.max(1, Number.parseInt(params.get(pageParam) || "1", 10) || 1);
  const syncUrl = () => {
    const url = new URL(window.location.href);
    const nextParams = url.searchParams;
    const query = search.value.trim();
    if (query) nextParams.set(searchParam, query);
    else nextParams.delete(searchParam);
    filters.forEach(filter => {
      const value = container.querySelector(filter.selector)?.value || filter.defaultValue;
      if (value !== filter.defaultValue) nextParams.set(filter.param, value);
      else nextParams.delete(filter.param);
    });
    if (page > 1) nextParams.set(pageParam, String(page));
    else nextParams.delete(pageParam);
    history.replaceState({ page: state.page }, "", `${url.pathname}${nextParams.toString() ? `?${nextParams}` : ""}${url.hash}`);
  };
  const apply = resetPage => {
    if (resetPage) page = 1;
    const query = search.value.trim().toLowerCase();
    const matching = rows.filter(row => {
      if (query && !(row.dataset.listingSearch || "").toLowerCase().includes(query)) return false;
      return filters.every(filter => {
        const selected = container.querySelector(filter.selector)?.value || filter.defaultValue;
        return selected === filter.defaultValue || row.dataset[filter.datasetKey] === selected;
      });
    });
    const pageCount = Math.max(1, Math.ceil(matching.length / pageSize));
    page = Math.min(page, pageCount);
    rows.forEach(row => row.hidden = !matching.slice((page - 1) * pageSize, page * pageSize).includes(row));
    if (count) count.textContent = `${matching.length} matching · ${rows.length} total`;
    pagination.innerHTML = matching.length > pageSize
      ? `<span>Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, matching.length)} of ${matching.length}</span><div><button class="button button-secondary" type="button" data-list-page="${page - 1}" ${page === 1 ? "disabled" : ""}>Previous</button><span>Page ${page} of ${pageCount}</span><button class="button button-secondary" type="button" data-list-page="${page + 1}" ${page === pageCount ? "disabled" : ""}>Next</button></div>`
      : matching.length ? `<span>Showing ${matching.length} of ${rows.length}</span>` : "";
    syncUrl();
  };
  search.addEventListener("input", () => apply(true));
  filters.forEach(filter => container.querySelector(filter.selector)?.addEventListener("change", () => apply(true)));
  pagination.addEventListener("click", event => {
    const button = event.target.closest("[data-list-page]");
    if (!button || button.disabled) return;
    page = Number(button.dataset.listPage);
    apply(false);
  });
  apply(false);
  return { refresh: () => apply(false) };
}

async function showStaffActivationPage(invitationToken) {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  const renderProblem = (message, type = "warning") => {
    authView.innerHTML = `
      <section class="auth-card">
        <a class="brand auth-brand" href="/"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
        <p class="eyebrow">STAFF INVITATION</p>
        <h1>Invitation unavailable</h1>
        <p class="auth-message auth-message-${type}" role="alert">${escapeHtml(message)}</p>
        <button class="button button-primary auth-submit" id="returnToLogin" type="button">Return to sign in ${iconMarkup("arrow-right", 15)}</button>
      </section>
      <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;
    authView.querySelector("#returnToLogin").addEventListener("click", () => {
      history.replaceState(null, "", "/?auth=login");
      showAuthScreen("login", "resident");
    });
  };
  if (!invitationToken) {
    renderProblem("This invitation link is invalid or missing its token.");
    return;
  }

  try {
    const invitation = await api(`/api/staff-invitations/${encodeURIComponent(invitationToken)}`);
    authView.innerHTML = `
      <section class="auth-card">
        <a class="brand auth-brand" href="/"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
        <p class="eyebrow">STAFF INVITATION</p>
        <h1>Activate your account</h1>
        <p class="auth-intro">${escapeHtml(invitation.organizationName)} invited you to join ${escapeHtml(invitation.propertyName)} as ${escapeHtml(invitation.designation)}. Create a password to finish setup.</p>
        <div class="activation-account"><strong>${escapeHtml(invitation.name)}</strong><small>${escapeHtml(invitation.email)}</small></div>
        <form id="staffActivationForm" class="auth-form" novalidate>
          <label>New password
            <span class="password-control"><input name="password" type="password" aria-label="New password" required minlength="12" maxlength="128" autocomplete="new-password" aria-describedby="staffPasswordHelp staffPasswordError"><button class="password-visibility-toggle" type="button" data-toggle-password="password" aria-label="Show password">${iconMarkup("eye", 18)}</button></span>
            <small id="staffPasswordHelp" class="field-help">Use 12–128 characters.</small><small id="staffPasswordError" class="field-error" aria-live="polite"></small>
          </label>
          <label>Confirm password
            <span class="password-control"><input name="confirmPassword" type="password" aria-label="Confirm password" required minlength="12" maxlength="128" autocomplete="new-password" aria-describedby="staffConfirmError"><button class="password-visibility-toggle" type="button" data-toggle-password="confirmPassword" aria-label="Show password">${iconMarkup("eye", 18)}</button></span>
            <small id="staffConfirmError" class="field-error" aria-live="polite"></small>
          </label>
          <p id="staffActivationFeedback" class="auth-message hidden" role="alert"></p>
          <button class="button button-primary auth-submit" type="submit">Activate account ${iconMarkup("arrow-right", 15)}</button>
        </form>
      </section>
      <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;

    const form = authView.querySelector("#staffActivationForm");
    const passwordInput = form.elements.password;
    const confirmInput = form.elements.confirmPassword;
    const submitButton = form.querySelector('[type="submit"]');
    const setFieldError = (input, message, targetId) => {
      input.setAttribute("aria-invalid", message ? "true" : "false");
      authView.querySelector(`#${targetId}`).innerHTML = message ? `${iconMarkup("alert", 13)} ${escapeHtml(message)}` : "";
    };
    const validatePassword = () => {
      const message = !passwordInput.value
        ? "Password is required."
        : passwordInput.value.length < 12
          ? "Password must contain at least 12 characters."
          : "";
      setFieldError(passwordInput, message, "staffPasswordError");
      return !message;
    };
    const validateConfirmation = () => {
      const message = !confirmInput.value
        ? "Please confirm your password."
        : passwordInput.value !== confirmInput.value
          ? "Passwords do not match."
          : "";
      setFieldError(confirmInput, message, "staffConfirmError");
      return !message;
    };
    bindPasswordToggles(form);
    passwordInput.addEventListener("input", () => {
      validatePassword();
      if (confirmInput.value) validateConfirmation();
    });
    confirmInput.addEventListener("input", validateConfirmation);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const passwordValid = validatePassword();
      const confirmationValid = validateConfirmation();
      if (!passwordValid || !confirmationValid) return;
      const feedback = authView.querySelector("#staffActivationFeedback");
      feedback.className = "auth-message hidden";
      submitButton.disabled = true;
      submitButton.textContent = "Activating account…";
      try {
        await api(`/api/staff-invitations/${encodeURIComponent(invitationToken)}/activate`, {
          method: "POST",
          body: JSON.stringify({ password: passwordInput.value, confirmPassword: confirmInput.value })
        });
        history.replaceState(null, "", "/?auth=login");
        showAuthScreen("login", "resident", "Your staff account is active. Sign in with your invited email.", "success", invitation.email);
        showToast("Staff account activated.", "success");
      } catch (error) {
        feedback.textContent = error.message;
        feedback.className = "auth-message auth-message-error";
      } finally {
        submitButton.disabled = false;
        submitButton.innerHTML = `Activate account ${iconMarkup("arrow-right", 15)}`;
      }
    });
  } catch (error) {
    renderProblem(error.message, "error");
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function phoneInputMarkup(label, required = false, placeholder = "Enter 10-digit number") {
  return `<span class="phone-input"><span class="phone-prefix" aria-hidden="true">+91</span><input name="phone" class="phone-digits" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" pattern="[0-9]{10}" ${required ? "required" : ""} placeholder="${escapeHtml(placeholder)}" title="Enter a 10-digit mobile number" aria-label="${label}" aria-description="Country code +91. Enter 10 digits."></span>`;
}

function formatPhoneValue(value) {
  return value ? `+91 ${value}` : "";
}

function existingIndianPhoneDigits(value) {
  const phone = value.trim().replace(/^\+91[\s-]*/, "").replace(/[\s()-]/g, "");
  return /^[0-9]{10}$/.test(phone) ? phone : "";
}

function iconMarkup(name, size = 17) {
  if (typeof window.lucideIconMarkup !== "function") throw new Error("Lucide React icons failed to load.");
  return window.lucideIconMarkup(name, size);
}

function amenityOption(value) {
  const normalized = value.trim().replace(/^[-•]\s*/, "").toLowerCase();
  return amenityOptions.find(option => [option.name, ...(option.aliases || [])].some(name => name.toLowerCase() === normalized));
}

function amenityKey(value) {
  return (amenityOption(value)?.name || value.trim().replace(/^[-•]\s*/, "")).toLowerCase();
}

function amenityIcon(name) {
  const exact = amenityOption(name);
  if (exact) return exact.icon;
  const text = name.toLowerCase();
  const matches = [
    [/\b(gym|fitness|exercise|workout)\b/, "gym"],
    [/\b(yoga|meditation)\b/, "heart"],
    [/\b(music|karaoke)\b/, "music"],
    [/\b(games?|gaming|recreation)\b/, "games"],
    [/\b(study|library|books?|reading)\b/, "book"],
    [/\b(computer|workstation|workspace)\b/, "monitor"],
    [/\b(garden|terrace|plants?|lawn|rooftop)\b/, "garden"],
    [/\b(pool|swimming)\b/, "pool"],
    [/\b(wi[\s-]?fi|internet|broadband)\b/, "wifi"],
    [/\b(laundry|washing|washer)\b/, "laundry"],
    [/\b(housekeeping|cleaning|cleaner)\b/, "sparkles"],
    [/\b(shower|geyser|hot water)\b/, "shower"],
    [/\b(water|purifier|ro)\b/, "droplets"],
    [/\b(parking|car|vehicle)\b/, "car"],
    [/\b(bicycle|bike|cycling)\b/, "bike"],
    [/\b(cctv|camera|surveillance)\b/, "camera"],
    [/\b(security|guard|safety)\b/, "shield"],
    [/\b(power|electricity|generator|inverter)\b/, "zap"],
    [/\b(ac|air conditioning|air conditioner|air cooler)\b/, "air-vent"],
    [/\b(fan|ventilation)\b/, "fan"],
    [/\b(meals?|food|dining|mess)\b/, "utensils"],
    [/\b(kitchen|cooking|stove)\b/, "cooking"],
    [/\b(fridge|refrigerator)\b/, "refrigerator"],
    [/\b(microwave|oven)\b/, "microwave"],
    [/\b(tea|coffee)\b/, "coffee"],
    [/\b(tv|television)\b/, "tv"],
    [/\b(lift|elevator)\b/, "arrow-up-down"],
    [/\b(bed|mattress)\b/, "bed"]
  ];
  return matches.find(([pattern]) => pattern.test(text))?.[1] || "plus";
}

function renderAmenityList(amenities) {
  return amenities.map(amenity => `<span>${iconMarkup(amenityIcon(amenity), 14)} ${escapeHtml(amenity)}</span>`).join("");
}

function dashboardIconForLabel(label) {
  const text = label.toLowerCase();
  if (/resident|tenant|staff|invitation|enquir|booking/.test(text)) return "users";
  if (/property|listing|room|bed/.test(text)) return "building";
  if (/payment|collection|expense|rent|deposit|pricing|stay/.test(text)) return "wallet";
  if (/request|task|operation|notice|rule|activity/.test(text)) return "clipboard";
  if (/analytic|performance|trend|source|growth|overview/.test(text)) return "chart";
  if (/search|filter/.test(text)) return "search";
  if (/account|setting|access/.test(text)) return "settings";
  return "sparkles";
}

function decorateDashboardSections(root) {
  root.querySelectorAll(".setup-panel-heading, .card-heading").forEach(heading => {
    const title = heading.querySelector("h2");
    const titleGroup = heading.querySelector(":scope > div");
    if (!title || !titleGroup || titleGroup.querySelector(".section-heading-icon")) return;
    const icon = document.createElement("span");
    icon.className = "section-heading-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = iconMarkup(dashboardIconForLabel(title.textContent), 17);
    titleGroup.classList.add("section-heading-copy");
    titleGroup.insertBefore(icon, title);
  });
  root.querySelectorAll(".ticket-metrics article").forEach(metric => {
    if (metric.querySelector(".metric-icon")) return;
    const label = metric.querySelector(":scope > span");
    if (!label) return;
    const icon = document.createElement("span");
    icon.className = "metric-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = iconMarkup(dashboardIconForLabel(label.textContent), 15);
    metric.classList.add("metric-has-icon");
    metric.insertBefore(icon, label);
  });
}

function decoratePageTitle(root, page) {
  const title = root.querySelector(".page-heading h1");
  if (!title || title.parentElement.classList.contains("page-title-row")) return;
  const iconNames = {
    "Overview": "chart", "Properties": "building", "Residents": "users",
    "Bookings & leads": "users", "Payments": "wallet", "Operations": "clipboard", "Mess menu": "sparkles",
    "Rates & notices": "settings", "Growth centre": "sparkles", "Analytics": "chart",
    "Find a PG": "search", "Resident app": "heart", "Staff workspace": "users",
    "Platform admin": "shield"
  };
  const icon = document.createElement("span");
  icon.className = "page-title-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = iconMarkup(iconNames[page] || "sparkles", 22);
  const row = document.createElement("div");
  row.className = "page-title-row";
  title.parentNode.insertBefore(row, title);
  row.append(icon, title);
}

function hydrateLucideIcons(root = document) {
  const placeholders = [];
  if (root.matches?.("[data-lucide]")) placeholders.push(root);
  placeholders.push(...root.querySelectorAll("[data-lucide]"));
  placeholders.forEach(element => {
    if (element.dataset.lucideRendered) return;
    element.innerHTML = iconMarkup(element.dataset.lucide, Number(element.dataset.iconSize) || 17);
    element.dataset.lucideRendered = "true";
  });
}

function renderStats(dashboard) {
  const summary = dashboard.summary;
  const propertyCount = state.properties.length || summary.totalProperties || dashboard.properties.length;
  const totalBeds = summary.totalBeds ?? 0;
  const occupiedBeds = summary.occupiedBeds ?? 0;
  const availableBeds = summary.availableBeds ?? Math.max(0, totalBeds - occupiedBeds);
  const occupancyPercent = totalBeds ? Math.min(100, Math.max(0, (occupiedBeds / totalBeds) * 100)) : 0;
  const occupancyLabel = `${occupancyPercent.toFixed(1)}%`;
  const monthLabel = dashboard.filters?.month
    ? new Date(`${dashboard.filters.month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })
    : "this month";

  document.getElementById("statsGrid").innerHTML = `
    <button class="stat-card overview-property-stat" type="button" data-page="Properties" aria-label="View ${propertyCount} ${propertyCount === 1 ? "property" : "properties"}">
      <span class="stat-top"><span>Your properties</span></span>
      <span class="stat-value-line"><strong class="stat-value">${propertyCount}</strong></span>
      <span class="overview-card-scene property-scene" aria-hidden="true">
        <svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMax meet">
          <circle class="scene-sun" cx="342" cy="61" r="32"/>
          <path class="scene-ground" d="M22 244H400"/>
          <rect class="scene-building scene-building-left" x="146" y="83" width="97" height="161" rx="12"/>
          <rect class="scene-building scene-building-right" x="292" y="113" width="108" height="131" rx="12"/>
          <g class="scene-windows">
            <rect x="163" y="101" width="15" height="17" rx="4"/><rect x="193" y="101" width="15" height="17" rx="4"/>
            <rect x="163" y="132" width="15" height="17" rx="4"/><rect x="193" y="132" width="15" height="17" rx="4"/>
            <rect x="163" y="163" width="15" height="17" rx="4"/><rect x="193" y="163" width="15" height="17" rx="4"/>
            <rect x="310" y="132" width="15" height="17" rx="4"/><rect x="340" y="132" width="15" height="17" rx="4"/>
            <rect x="310" y="163" width="15" height="17" rx="4"/><rect x="340" y="163" width="15" height="17" rx="4"/>
            <rect x="310" y="194" width="15" height="17" rx="4"/><rect x="340" y="194" width="15" height="17" rx="4"/>
          </g>
          <path class="scene-house" d="M212 151 264 104 318 151v93H212z"/>
          <path class="scene-roof" d="m202 151 62-57 65 57"/>
          <rect class="scene-house-window" x="228" y="163" width="19" height="19" rx="4"/>
          <rect class="scene-house-window" x="277" y="163" width="19" height="19" rx="4"/>
          <path class="scene-door" d="M253 244v-28a12 12 0 0 1 24 0v28z"/>
          <g class="scene-tree">
            <circle cx="119" cy="205" r="17"/><path d="M119 221v23"/>
            <circle cx="371" cy="213" r="14"/><path d="M371 226v18"/>
          </g>
        </svg>
      </span>
    </button>
    <button class="stat-card bed-inventory-stat" type="button" data-page="Properties" aria-label="View properties: ${totalBeds} total beds, ${occupiedBeds} occupied, ${availableBeds} available">
      <span class="stat-top"><span>Bed inventory</span></span>
      <span class="overview-card-scene bed-scene" aria-hidden="true">
        <svg viewBox="0 0 180 140" preserveAspectRatio="xMaxYMax meet">
          <path class="bed-frame" d="M143 12v118M169 12v118M136 22h39M136 77h39M136 130h39"/>
          <rect class="bed-mattress" x="48" y="27" width="109" height="27" rx="13"/>
          <rect class="bed-pillow" x="50" y="31" width="22" height="17" rx="5"/>
          <rect class="bed-mattress" x="48" y="82" width="109" height="27" rx="13"/>
          <rect class="bed-pillow" x="50" y="86" width="22" height="17" rx="5"/>
          <path class="bed-rail" d="M43 57h133M43 112h133"/>
          <path class="bed-support" d="M56 57v20M131 57v20M56 112v18M131 112v18"/>
        </svg>
      </span>
      <span class="bed-inventory-total"><strong>${totalBeds}</strong><span>total beds</span></span>
      <span class="bed-inventory-breakdown"><span><i class="bed-status-dot occupied-dot"></i><strong>${occupiedBeds}</strong> occupied</span><span><i class="bed-status-dot available-dot"></i><strong>${availableBeds}</strong> available</span></span>
      <span class="bed-inventory-bar" role="img" aria-label="${occupiedBeds} occupied and ${availableBeds} available out of ${totalBeds} beds">
        <span class="bed-inventory-occupied" style="width:${occupancyPercent}%"></span>
        <span class="bed-inventory-available" style="width:${100 - occupancyPercent}%"></span>
      </span>
    </button>
    <button class="stat-card overview-occupancy-stat" type="button" data-page="Properties" aria-label="View properties, ${occupancyLabel} occupancy">
      <span class="stat-top"><span>Occupancy</span></span>
      <span class="overview-card-scene occupancy-scene" aria-hidden="true">
        <svg viewBox="0 0 190 150" preserveAspectRatio="xMaxYMax meet">
          <circle class="occupancy-sun" cx="157" cy="35" r="20"/>
          <rect class="occupancy-building" x="83" y="52" width="91" height="98" rx="10"/>
          <path class="occupancy-roof" d="M77 56h103"/>
          <g class="occupancy-windows">
            <rect x="96" y="68" width="14" height="16" rx="3"/><rect x="122" y="68" width="14" height="16" rx="3"/><rect x="148" y="68" width="14" height="16" rx="3"/>
            <rect x="96" y="94" width="14" height="16" rx="3"/><rect x="122" y="94" width="14" height="16" rx="3"/><rect x="148" y="94" width="14" height="16" rx="3"/>
            <rect x="96" y="120" width="14" height="16" rx="3"/><rect x="148" y="120" width="14" height="16" rx="3"/>
          </g>
          <path class="occupancy-door" d="M122 150v-20a9 9 0 0 1 18 0v20"/>
          <circle class="occupancy-tree" cx="55" cy="124" r="15"/><path class="occupancy-tree-trunk" d="M55 139v11"/>
          <path class="occupancy-ground" d="M29 149h151"/>
        </svg>
      </span>
      <span class="occupancy-stat-body">
        <span class="occupancy-ring" style="--occupancy:${occupancyPercent}%" role="img" aria-label="${occupancyLabel} occupancy">
          <span>${occupancyLabel}</span>
        </span>
        <span class="occupancy-stat-copy"><strong>${occupiedBeds} occupied</strong><small>${totalBeds} beds total</small></span>
      </span>
    </button>
    <button class="stat-card overview-collections-stat" type="button" data-page="Payments" aria-label="View payments, rent collected ${escapeHtml(money(summary.rentCollected ?? dashboard.collectionTotal ?? 0))}">
      <span class="stat-top"><span>Rent collected</span></span>
      <span class="overview-card-scene rent-scene" aria-hidden="true">
        <svg viewBox="0 0 190 150" preserveAspectRatio="xMaxYMax meet">
          <circle class="rent-coin" cx="143" cy="41" r="23"/><text class="rent-symbol" x="143" y="49">₹</text>
          <circle class="rent-coin rent-coin-small" cx="104" cy="55" r="14"/><text class="rent-symbol rent-symbol-small" x="104" y="60">₹</text>
          <circle class="rent-coin" cx="73" cy="128" r="18"/><text class="rent-symbol" x="73" y="134">₹</text>
          <rect class="rent-wallet-back" x="68" y="70" width="102" height="59" rx="12" transform="rotate(-8 68 70)"/>
          <rect class="rent-wallet" x="93" y="96" width="83" height="45" rx="11"/>
          <path class="rent-wallet-flap" d="M93 107h73a10 10 0 0 1 10 10v6h-18a11 11 0 0 1 0-22h18"/>
          <circle class="rent-wallet-dot" cx="158" cy="117" r="4"/>
        </svg>
      </span>
      <span class="stat-value-line"><strong class="stat-value">${escapeHtml(money(summary.rentCollected ?? dashboard.collectionTotal ?? 0))}</strong></span>
      <span class="stat-note">Recorded in ${escapeHtml(monthLabel)}</span>
    </button>`;
}

function renderChart(values, labels, elementId = "collectionChart", selectedIndex = -1, seriesColor = "#6caf84", selectedLabel = "") {
  const chart = document.getElementById(elementId);
  chart.style.setProperty("--chart-color", seriesColor);
  if (!values.length || !values.some(value => value > 0)) {
    const emptyStates = {
      collectionChart: ["No collections yet", "Rent payments recorded in this period will appear here."],
      dashboardRentChart: ["No rent collected", "Recorded rent payments will appear here once available."],
      dashboardExpenseChart: ["No expenses recorded", "Expenses recorded in this period will appear here."],
      analyticsCollectionChart: ["No collections yet", "Rent payments recorded in this period will appear here."],
      analyticsExpenseChart: ["No expenses recorded", "Expenses recorded in this period will appear here."],
      analyticsOutstandingChart: ["No outstanding rent", "Unpaid rent for the selected properties will appear here."]
    };
    const [title, description] = emptyStates[elementId] || ["No chart data yet", "Records for this selection will appear here once available."];
    chart.classList.add("chart-empty");
    chart.setAttribute("role", "status");
    chart.setAttribute("aria-label", `${title}. ${description}`);
    chart.innerHTML = `<div class="chart-empty-state"><span class="chart-empty-icon" aria-hidden="true">${iconMarkup("chart", 20)}</span><span class="chart-empty-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(description)}</small></span>${selectedLabel ? `<span class="chart-selected-period" style="--chart-color:${seriesColor}">${escapeHtml(selectedLabel)}</span>` : ""}</div>`;
    return;
  }
  chart.classList.remove("chart-empty");
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", "Monthly collections trend chart");
  const width = 620;
  const height = 145;
  const left = 31;
  const right = 10;
  const top = 9;
  const bottom = 22;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxValue = Math.max(...values);
  const points = values.map((value, index) => ({
    x: values.length === 1 ? left + plotWidth / 2 : left + (plotWidth * index) / (values.length - 1),
    y: top + plotHeight * (1 - value / maxValue)
  }));
  const pathData = points.map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`).join(" ");
  const area = `${pathData} L${points[points.length - 1].x},${top + plotHeight} L${points[0].x},${top + plotHeight} Z`;
  const gradientId = `${elementId}Fill`;
  const lines = [0, 1, 2].map(index => {
    const y = top + (plotHeight * index) / 2;
    return `<line class="chart-grid-line" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/>`;
  }).join("");
  const labelNodes = labels.map((label, index) => {
    const x = labels.length === 1 ? left + plotWidth / 2 : left + (plotWidth * index) / (labels.length - 1);
    return index === selectedIndex
      ? `<rect class="chart-label-highlight" x="${x - 14}" y="${height - 16}" width="28" height="17" rx="8"/><text class="chart-label chart-label-selected" x="${x}" y="${height - 4}" text-anchor="middle">${escapeHtml(label)}</text>`
      : `<text class="chart-label" x="${x}" y="${height - 3}" text-anchor="middle">${escapeHtml(label)}</text>`;
  }).join("");
  const selectedPoint = points[selectedIndex];
  const selectedGuide = selectedPoint
    ? `<line class="chart-selected-guide" x1="${selectedPoint.x}" y1="${top}" x2="${selectedPoint.x}" y2="${top + plotHeight}"/>`
    : "";
  chart.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${gradientId}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${seriesColor}" stop-opacity=".2"/><stop offset="100%" stop-color="${seriesColor}" stop-opacity="0"/></linearGradient></defs>
      ${lines}<path class="chart-area" style="fill:url(#${gradientId})" d="${area}"/>${selectedGuide}<path class="chart-line" d="${pathData}"/>
      ${points.map((point, index) => index % 2 === 0 || index === points.length - 1 || index === selectedIndex
        ? `${index === selectedIndex ? `<circle class="chart-point-halo" cx="${point.x}" cy="${point.y}" r="8"/>` : ""}<circle class="chart-point${index === selectedIndex ? " chart-point-selected" : ""}" cx="${point.x}" cy="${point.y}" r="${index === selectedIndex ? 5 : 3}"/>`
        : "").join("")}
      ${labelNodes}
    </svg>`;
}

function renderTasks(tasks) {
  const taskIcons = { lavender: "door", peach: "users", mint: "wrench" };
  document.getElementById("taskList").innerHTML = tasks.length ? tasks.map(task => `
    <div class="task-item" data-task-tone="${escapeHtml(task.tone)}">
      <span class="task-kind-icon">${iconMarkup(taskIcons[task.tone] || "clipboard", 15)}</span>
      <div class="task-copy"><span class="task-title">${escapeHtml(task.title)}</span><span class="task-detail">${escapeHtml(task.detail)}</span><span class="task-due">${iconMarkup("clock", 13)} Added ${escapeHtml(task.due)}</span></div>
      <span class="task-tag">${escapeHtml(task.tag)}</span>
      <button class="task-open" type="button" data-page="${escapeHtml(task.page)}">Open ${iconMarkup("arrow-right", 14)}</button>
    </div>`).join("") : `<p class="empty-inline">No tasks yet. Resident requests will show up here.</p>`;
}

function renderProperties(properties) {
  const totalBeds = properties.reduce((total, property) => total + property.capacity, 0);
  const occupiedBeds = properties.reduce((total, property) => total + property.occupied, 0);
  const availableBeds = properties.reduce((total, property) => total + Math.max(0, property.capacity - property.occupied), 0);
  const occupancy = totalBeds ? Math.min(100, Math.max(0, Math.round((occupiedBeds / totalBeds) * 100))) : 0;
  const summary = document.getElementById("propertyInventorySummary");
  summary.innerHTML = properties.length ? `
    <div class="portfolio-summary-top"><span>Portfolio bed status</span><strong>${availableBeds} available</strong></div>
    <div class="portfolio-summary-bar" role="img" aria-label="${occupiedBeds} occupied and ${availableBeds} available across ${totalBeds} beds">
      <span class="portfolio-summary-occupied" style="width:${occupancy}%"></span>
      <span class="portfolio-summary-available" style="width:${100 - occupancy}%"></span>
    </div>
    <div class="portfolio-summary-legend"><span><i class="occupied-status-dot"></i>${occupiedBeds} occupied</span><span><i class="available-status-dot"></i>${availableBeds} available</span><span>${totalBeds} total beds</span></div>
  ` : `<div class="portfolio-summary-empty">Your bed status will appear here once you add a property.</div>`;
  document.getElementById("propertyList").innerHTML = properties.length ? properties.map(property => {
    const available = Math.max(0, property.capacity - property.occupied);
    const percentage = property.capacity ? Math.min(100, Math.round((property.occupied / property.capacity) * 100)) : 0;
    return `<div class="property-row">
      <span class="property-row-identity">
        <span class="property-photo"><span class="house-icon">${iconMarkup("building", 19)}</span></span>
        <span class="property-meta"><strong>${escapeHtml(property.name)}</strong><small>${escapeHtml(property.location)}</small></span>
      </span>
      <span class="property-bed-status">
        <span class="property-bed-counts">
          <span class="property-bed-count occupied-count"><span class="property-bed-icon">${iconMarkup("bed", 16)}</span><strong>${property.occupied}</strong><small>Beds occupied</small></span>
          <span class="property-bed-count available-count"><span class="property-bed-icon">${iconMarkup("door", 16)}</span><strong>${available}</strong><small>Beds available</small></span>
        </span>
        <span class="property-status-track" role="img" aria-label="${property.occupied} occupied and ${available} available out of ${property.capacity} beds"><span class="property-status-occupied" style="width:${percentage}%"></span><span class="property-status-available" style="width:${100 - percentage}%"></span></span>
        <span class="property-bed-caption"><span>${property.capacity} beds</span><strong>${percentage}% occupied</strong></span>
      </span>
    </div>`;
  }).join("") : `<p class="empty-inline">Add your first PG to start building your portfolio.</p>`;
}

function renderActivity(activity) {
  document.getElementById("activityList").innerHTML = activity.length ? activity.map(item => `
    <div class="activity-item">
      <span class="activity-avatar tone-${escapeHtml(item.color)}">${escapeHtml(item.initials)}</span>
      <span class="activity-copy"><strong>${escapeHtml(item.name)}</strong> ${escapeHtml(item.action)}<small>${escapeHtml(item.detail)} · ${escapeHtml(item.time)}</small></span>
      <span class="activity-result activity-result-${escapeHtml(statusClass(item.amount))} activity-result-tone-${escapeHtml(item.color)}">${escapeHtml(item.amount)}</span>
    </div>`).join("") : `<p class="empty-inline">Your property activity will appear here.</p>`;
}

function statusClass(status) {
  return status.toLowerCase().replaceAll(" ", "-");
}

function renderLeads(leads) {
  const rows = document.getElementById("leadRows");
  document.getElementById("leadCount").textContent = leads.length;
  rows.innerHTML = leads.length ? leads.slice(0, 5).map(lead => {
    const initials = lead.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
    const leadStatus = statusClass(lead.status);
    const leadSource = statusClass(lead.source);
    const nextStatus = lead.status === "New enquiry" ? "Follow-up" : lead.status === "Follow-up" ? "Visit scheduled" : "Booking";
    return `<tr class="lead-row status-${escapeHtml(leadStatus)}">
      <td><span class="lead-person"><span class="lead-initials status-${escapeHtml(leadStatus)}">${escapeHtml(initials)}</span><span><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.phone)}</small></span></span></td>
      <td><span class="lead-property-label">${escapeHtml(lead.property)}</span></td><td><span class="source-pill source-${escapeHtml(leadSource)}">${escapeHtml(lead.source)}</span></td><td><span class="lead-stay-option">${escapeHtml(lead.rateId ? rateLabel({ id: lead.rateId }) : "—")}</span></td><td>${escapeHtml(validDateForDisplay(lead.moveIn))}</td>
      <td><span class="status-pill ${escapeHtml(leadStatus)}">${escapeHtml(lead.status)}</span></td>
      <td><button type="button" class="lead-action status-action-${escapeHtml(leadStatus)}" data-lead-id="${escapeHtml(lead.id)}" data-next-status="${escapeHtml(nextStatus)}">${lead.status === "Booking" ? `${iconMarkup("eye", 14)} View` : `Next step ${iconMarkup("arrow-right", 13)}`}</button></td>
    </tr>`;
  }).join("") : `<tr><td colspan="7" class="empty-inline">No enquiries recorded yet.</td></tr>`;
}

async function renderLeadsInbox(moduleContent) {
  const [leads, stayRequests] = await Promise.all([api("/api/leads"), api("/api/stay-requests")]);
  state.leads = leads;
  const stayRequestIds = new Set(stayRequests.map(item => item.id));
  const followUpCount = leads.filter(lead => !["Booking", "Lost"].includes(lead.status)).length;
  const bookingCount = leads.filter(lead => lead.status === "Booking").length;
  const pendingReviewCount = stayRequests.filter(item => item.approvalStatus === "pending").length;
  const pipelineStatuses = ["New enquiry", "Follow-up", "Visit scheduled", "Booking", "Lost"];
  moduleContent.innerHTML = `
    <section class="setup-panel inbox-panel">
      <div class="setup-panel-heading"><div><h2>Enquiries &amp; stay requests</h2><p>Review move-in requests, selected rates and food preferences, then update the follow-up stage.</p></div><span class="setup-icon">${iconMarkup("users", 16)}</span></div>
      <div class="lead-inbox-summary" aria-label="Enquiry summary">
        <article><span>Total enquiries</span><strong>${leads.length}</strong></article>
        <article><span>Need follow-up</span><strong>${followUpCount}</strong></article>
        <article><span>Bookings</span><strong>${bookingCount}</strong></article>
        <article><span>Awaiting review</span><strong>${pendingReviewCount}</strong></article>
      </div>
      ${leads.length ? `<div class="listing-toolbar"><label>Search enquiries<input id="leadSearch" type="search" placeholder="Name, phone, property or source"></label><label>Property<select id="leadPropertyFilter"><option value="all">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("")}</select></label><label>Pipeline status<select id="leadPipelineFilter"><option value="all">All statuses</option>${pipelineStatuses.map(status => `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`).join("")}</select></label><span id="leadResultCount" aria-live="polite"></span></div><div class="lead-table-wrap inbox-table-wrap" role="region" aria-label="Enquiry records" tabindex="0"><table class="lead-table inbox-table"><thead><tr><th>PROSPECT</th><th>PROPERTY</th><th>REQUESTED OPTION</th><th>MOVE-IN</th><th>STAY REQUEST</th><th>OWNER REVIEW</th><th>PIPELINE</th></tr></thead><tbody>${leads.map(lead => {
        const stay = stayRequests.find(item => item.id === lead.id);
        const option = stay ? `${rateLabel({ id: stay.rateId })} · ${stay.stayLength} ${stay.billingPeriod === "day" ? "day(s)" : "month(s)"} · ${money(stay.pricePerPeriod)} / ${stay.billingPeriod} · est. ${money(stay.estimatedTotal)}` : lead.rateId ? rateLabel({ id: lead.rateId }) : "Not specified";
        const moveIn = validDateForDisplay(lead.moveIn);
        const review = !stay ? "—" : stay.approvalStatus === "pending" ? `<div class="stay-review-controls"><input aria-label="Room" data-review-room="${escapeHtml(stay.id)}" maxlength="40" placeholder="Room"><input aria-label="Bed" data-review-bed="${escapeHtml(stay.id)}" maxlength="40" placeholder="Bed"><button class="button button-primary" type="button" data-stay-decision="approve" data-stay-id="${escapeHtml(stay.id)}">Approve</button><button class="button button-secondary" type="button" data-stay-decision="reject" data-stay-id="${escapeHtml(stay.id)}">Decline</button></div>` : `<span class="status-pill ${stay.approvalStatus === "approved" ? "booking" : "lost"}">${escapeHtml(stay.approvalStatus)}${stay.assignedRoom ? ` · ${escapeHtml(stay.assignedRoom)} ${escapeHtml(stay.assignedBed || "")}` : ""}</span>${stay.ownerNote ? `<small class="deposit-note">${escapeHtml(stay.ownerNote)}</small>` : ""}`;
        const stayRequestClass = stay ? stay.approvalStatus === "pending" ? "follow-up" : stay.approvalStatus === "approved" ? "booking" : "lost" : "";
        return `<tr data-listing-search="${escapeHtml(`${lead.name} ${lead.phone} ${lead.property} ${lead.source} ${option}`)}" data-lead-property="${escapeHtml(lead.propertyId)}" data-lead-status="${escapeHtml(lead.status)}"><td><span class="lead-person"><span class="lead-initials">${escapeHtml(lead.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span><span><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.phone)}</small></span></span></td><td>${escapeHtml(lead.property)}</td><td>${escapeHtml(option)}${stay ? `<small class="deposit-note">Deposit ${money(stay.deposit)}${stay.email ? ` · ${escapeHtml(stay.email)}` : ""}</small>` : ""}</td><td>${escapeHtml(moveIn)}</td><td>${stay ? `<span class="status-pill ${stayRequestClass}">Stay request</span>` : `<span class="source-pill">${escapeHtml(lead.source)}</span>`}</td><td>${review}</td><td><select class="lead-status-select lead-status-${escapeHtml(statusClass(lead.status))}" data-lead-id="${escapeHtml(lead.id)}" data-stay-request="${stayRequestIds.has(lead.id)}" aria-label="Pipeline status for ${escapeHtml(lead.name)}">${pipelineStatuses.map(status => `<option ${status === lead.status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`;
      }).join("")}</tbody></table></div>` : `<div class="empty-state">No enquiries yet. Your public PG page enquiries will appear here.</div>`}
      ${leads.length ? `<nav id="leadPagination" class="finance-pagination" aria-label="Enquiry pages"></nav>` : ""}
    </section>`;
  const listing = leads.length ? bindListingControls({
    container: moduleContent,
    rowSelector: "tbody tr[data-listing-search]",
    searchSelector: "#leadSearch",
    searchParam: "leadSearch",
    pageParam: "leadPage",
    paginationSelector: "#leadPagination",
    countSelector: "#leadResultCount",
    pageSize: 10,
    filters: [
      { selector: "#leadPropertyFilter", param: "leadProperty", datasetKey: "leadProperty", defaultValue: "all" },
      { selector: "#leadPipelineFilter", param: "leadStatus", datasetKey: "leadStatus", defaultValue: "all" }
    ]
  }) : null;
  moduleContent.querySelectorAll(".lead-status-select").forEach(select => select.addEventListener("change", async () => {
    select.disabled = true;
    const route = select.dataset.stayRequest === "true" ? `/api/stay-requests/${encodeURIComponent(select.dataset.leadId)}` : `/api/leads/${encodeURIComponent(select.dataset.leadId)}`;
    try {
      const updated = await api(route, { method: "PATCH", body: JSON.stringify({ status: select.value }) });
      const lead = state.leads.find(item => item.id === select.dataset.leadId);
      if (lead) lead.status = updated.status;
      select.closest("tr").dataset.leadStatus = updated.status;
      select.className = `lead-status-select lead-status-${statusClass(updated.status)}`;
      listing?.refresh();
      showToast("Enquiry status updated.");
    } catch (error) {
      showToast(error.message);
      await renderLeadsInbox(moduleContent);
    } finally {
      select.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-stay-decision]").forEach(button => button.addEventListener("click", async () => {
    const decision = button.dataset.stayDecision;
    const stayId = button.dataset.stayId;
    const room = moduleContent.querySelector(`[data-review-room="${CSS.escape(stayId)}"]`)?.value.trim();
    const bed = moduleContent.querySelector(`[data-review-bed="${CSS.escape(stayId)}"]`)?.value.trim();
    if (decision === "approve" && (!room || !bed)) {
      showToast("Enter the assigned room and bed before approving.");
      return;
    }
    if (decision === "reject" && !(await confirmAction("Decline this resident stay request? The request and its review history will be retained.", {
      title: "Decline stay request", confirmLabel: "Decline request", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/stay-requests/${encodeURIComponent(stayId)}/approval`, {
        method: "PATCH",
        body: JSON.stringify({ decision, room, bed })
      });
      showToast(decision === "approve" ? "Stay approved and room assigned." : "Stay request declined.");
      await renderLeadsInbox(moduleContent);
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  }));
}

function validDateForDisplay(value) {
  if (!value) return "Not specified";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return value;
}

function renderDashboard() {
  const dashboard = state.dashboard;
  renderStats(dashboard);
  const collectionPeriod = Number(document.getElementById("collectionPeriod")?.value || 6);
  const collectionStart = Math.max(0, dashboard.collection.length - collectionPeriod);
  renderChart(dashboard.collection.slice(collectionStart), dashboard.collectionLabels.slice(collectionStart));
  renderTasks(dashboard.tasks);
  renderProperties(dashboard.properties);
  renderActivity(dashboard.activity);
  const propertyId = dashboard.filters?.propertyId || "";
  renderLeads(propertyId ? state.leads.filter(lead => String(lead.propertyId) === propertyId) : state.leads);
  document.querySelector(".collection-total strong").textContent = money(dashboard.collectionTotal);
  document.querySelector(".collection-total .trend-pill").hidden = true;
  document.querySelector(".collection-total small").textContent = `Rent recorded in ${escapeHtml(dashboard.filters.month)}`;
  document.querySelector(".task-total").textContent = dashboard.tasks.length;
  renderDashboardInsights(dashboard);
}

function renderDashboardInsights(dashboard) {
  const content = document.getElementById("pageContent");
  content.querySelector("#dashboardInsights")?.remove();
  const filters = dashboard.filters;
  const properties = state.properties || [];
  const monthly = dashboard.analytics.monthly;
  const selectedMonthLabel = new Date(`${filters.month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const monthStartDate = `${filters.month}-01`;
  const monthEndDate = `${filters.month}-${String(new Date(Number(filters.year), Number(filters.month.slice(5, 7)), 0).getDate()).padStart(2, "0")}`;
  const isRangeMode = Boolean(filters.from || filters.to);
  const rangeLabel = isRangeMode
    ? `${filters.from || `${filters.year}-01-01`} – ${filters.to || `${filters.year}-12-31`}`
    : selectedMonthLabel;
  const insights = document.createElement("section");
  insights.id = "dashboardInsights";
  insights.className = "dashboard-enhancements";
  insights.innerHTML = `
    <section class="setup-toolbar dashboard-filter-bar${isRangeMode ? " is-range-mode" : ""}" aria-label="Dashboard filters">
      <div class="dashboard-period-filter">
        <div class="dashboard-period-modes" role="group" aria-label="Reporting period">
          <button type="button" data-period-mode="month" aria-pressed="${!isRangeMode}">By month</button>
          <button type="button" data-period-mode="range" aria-pressed="${isRangeMode}">Date range</button>
        </div>
        <label data-month-mode ${isRangeMode ? "hidden" : ""}>Reporting month<input id="dashboardMonth" type="month" value="${escapeHtml(filters.month)}"></label>
        <div class="dashboard-date-range${isRangeMode ? "" : " hidden"}" data-range-mode>
          <label>From<input id="dashboardFrom" type="date" value="${escapeHtml(filters.from || monthStartDate)}"></label>
          <label>To<input id="dashboardTo" type="date" value="${escapeHtml(filters.to || monthEndDate)}"></label>
        </div>
      </div>
      <label>Property<select id="dashboardProperty"><option value="">All properties</option>${properties.map(property => `<option value="${escapeHtml(property.id)}" ${String(property.id) === filters.propertyId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label>
    </section>
    <section class="setup-panel dashboard-analytics-panel">
      <div class="setup-panel-heading"><div><h2>Financial snapshot</h2><p>Recorded collections and expenses for <strong>${escapeHtml(selectedMonthLabel)}</strong>. Net rent is not full accounting profit.</p></div><span class="setup-icon">${iconMarkup("chart", 16)}</span></div>
      <div class="ticket-metrics">
        <article><span>Paid rent <small>${escapeHtml(rangeLabel)}</small></span><strong>${money(isRangeMode ? dashboard.summary.rangeRent : dashboard.summary.rentCollected)}</strong></article>
        <article><span>Outstanding rent <small>Due in ${escapeHtml(selectedMonthLabel)}</small></span><strong>${money(dashboard.summary.outstandingRent)}</strong></article>
        <article><span>Recorded expenses <small>${escapeHtml(rangeLabel)}</small></span><strong>${money(isRangeMode ? dashboard.summary.rangeExpenses : dashboard.summary.expenses)}</strong></article>
        <article><span>Net rent after expenses <small>${escapeHtml(rangeLabel)}</small></span><strong>${money(isRangeMode ? dashboard.summary.rangeNetRentAfterExpenses : dashboard.summary.netRentAfterExpenses)}</strong></article>
      </div>
      <div class="setup-columns dashboard-chart-columns">
        <section><h3>Rent collection trend <small>${escapeHtml(filters.year)} · selected month: ${escapeHtml(selectedMonthLabel)}</small></h3><div id="dashboardRentChart" class="chart-wrap" role="img" aria-label="Monthly paid rent collection"></div></section>
        <section><h3>Expense trend <small>${escapeHtml(filters.year)} · selected month: ${escapeHtml(selectedMonthLabel)}</small></h3><div id="dashboardExpenseChart" class="chart-wrap" role="img" aria-label="Monthly recorded expenses"></div></section>
      </div>
    </section>
    <div class="setup-columns dashboard-detail-columns">
      <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Property performance</h2><p>Current occupancy and recorded rent/expense totals for ${escapeHtml(filters.year)}.</p></div></div>
        ${dashboard.analytics.propertyPerformance.length ? dashboard.analytics.propertyPerformance.map(property => `<div class="analytics-row"><span><strong>${escapeHtml(property.name)}</strong><small>${property.occupiedBeds} / ${property.totalBeds} beds · ${property.occupancy}% · ${property.activeTenants} active tenants</small></span><span class="dashboard-property-values"><strong>${money(property.rentCollected)} rent</strong><small>${money(property.expenses)} expenses · ${money(property.outstandingRent)} due</small></span></div>`).join("") : `<div class="empty-state">No property data is available for this account.</div>`}
      </section>
      <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Tenant payment summary</h2><p>Current active stays and rent records for ${escapeHtml(filters.month)}.</p></div></div>
        ${dashboard.analytics.tenantPayments.length ? dashboard.analytics.tenantPayments.map(tenant => `<div class="analytics-row"><span><strong>${escapeHtml(tenant.name)}</strong><small>${escapeHtml(tenant.property)} · Room ${escapeHtml(tenant.room)} · Due ${escapeHtml(validDateForDisplay(tenant.nextDueDate))}</small></span><span class="dashboard-property-values"><strong>${money(tenant.collected)} paid</strong><small>${money(tenant.outstanding)} due</small></span></div>`).join("") : `<div class="empty-state">No active tenant stays are recorded.</div>`}
      </section>
    </div>
    <div class="setup-columns dashboard-detail-columns">
      <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Upcoming check-ins</h2><p>Active stays with move-in dates in the next 30 days.</p></div></div>
        ${dashboard.analytics.upcomingCheckIns.length ? dashboard.analytics.upcomingCheckIns.map(stay => `<div class="analytics-row"><span><strong>${escapeHtml(stay.name)}</strong><small>${escapeHtml(stay.property)} · Room ${escapeHtml(stay.room)} · Bed ${escapeHtml(stay.bed)}</small></span><strong>${escapeHtml(validDateForDisplay(stay.date))}</strong></div>`).join("") : `<div class="empty-state">No upcoming move-ins are recorded.</div>`}
        <p class="dashboard-coverage-note">Check-out dates and historical occupancy snapshots are not tracked by the current database.</p>
      </section>
      <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Service &amp; maintenance</h2><p>${dashboard.summary.openRequests} open requests · ${dashboard.summary.maintenanceAlerts} open maintenance alerts.</p></div></div>
        ${dashboard.analytics.openRequests.length ? dashboard.analytics.openRequests.map(ticket => `<div class="analytics-row"><span><strong>${escapeHtml(ticket.subject)}</strong><small>${escapeHtml(ticket.propertyName || ticket.property || "Property")} · ${escapeHtml(ticket.residentName)} · ${escapeHtml(ticket.category)}</small></span><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticket.status.replaceAll("_", " "))}</span></div>`).join("") : `<div class="empty-state">No open service requests.</div>`}
      </section>
    </div>`;
  insights.insertAdjacentHTML("beforeend", `
    <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Recent transactions</h2><p>Payment history within the selected date range.</p></div></div>
      ${dashboard.analytics.recentTransactions.length ? dashboard.analytics.recentTransactions.map(payment => `<div class="analytics-row"><span><strong>${escapeHtml(payment.resident)} · ${escapeHtml(payment.label)}</strong><small>${escapeHtml(payment.property)} · Room ${escapeHtml(payment.room)} · ${escapeHtml(validDateForDisplay(payment.date))}</small></span><span class="dashboard-property-values"><strong>${money(payment.amount)}</strong><small>${escapeHtml(payment.status)} · ${escapeHtml(payment.type)}</small></span></div>`).join("") : `<div class="empty-state">No transactions recorded in this date range.</div>`}
    </section>`);
  content.insertBefore(insights, content.querySelector("#leadPreview"));
  const selectedMonthIndex = Number(filters.month.slice(5, 7)) - 1;
  renderChart(monthly.map(period => period.rent), monthly.map(period => period.label), "dashboardRentChart", selectedMonthIndex, "#438b70", selectedMonthLabel);
  renderChart(monthly.map(period => period.expenses), monthly.map(period => period.label), "dashboardExpenseChart", selectedMonthIndex, "#c97858", selectedMonthLabel);
  let periodMode = isRangeMode ? "range" : "month";
  const reload = async () => {
    const from = insights.querySelector("#dashboardFrom")?.value || "";
    const to = insights.querySelector("#dashboardTo")?.value || "";
    if (periodMode === "range" && (!from || !to || from > to)) {
      if (from && to) showToast("The start date must be on or before the end date.", "error");
      return;
    }
    const monthValue = periodMode === "range" ? from.slice(0, 7) : insights.querySelector("#dashboardMonth").value || filters.month;
    const yearValue = Number(monthValue.slice(0, 4));
    const selectedMonth = monthValue;
    const query = new URLSearchParams();
    query.set("month", selectedMonth);
    query.set("year", String(yearValue));
    if (periodMode === "range") {
      query.set("from", from);
      query.set("to", to);
    }
    const propertyId = insights.querySelector("#dashboardProperty").value;
    if (propertyId) query.set("propertyId", propertyId);
    try {
      const nextDashboard = await api(`/api/dashboard?${query}`);
      state.dashboard = nextDashboard;
      const currentUrl = new URL(window.location.href);
      for (const key of ["month", "year", "from", "to", "propertyId"]) currentUrl.searchParams.delete(key);
      query.forEach((value, key) => currentUrl.searchParams.set(key, value));
      history.replaceState({ page: "Overview" }, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
      renderDashboard();
    } catch (error) {
      showToast(error.message, "error");
    }
  };
  insights.querySelector("#dashboardMonth")?.addEventListener("change", reload);
  insights.querySelectorAll("[data-period-mode]").forEach(button => button.addEventListener("click", () => {
    periodMode = button.dataset.periodMode;
    insights.querySelector(".dashboard-filter-bar").classList.toggle("is-range-mode", periodMode === "range");
    insights.querySelectorAll("[data-period-mode]").forEach(modeButton => modeButton.setAttribute("aria-pressed", String(modeButton === button)));
    insights.querySelector("[data-month-mode]").hidden = periodMode !== "month";
    insights.querySelector("[data-range-mode]").classList.toggle("hidden", periodMode !== "range");
    if (periodMode === "range") {
      insights.querySelector("#dashboardFrom").value = monthStartDate;
      insights.querySelector("#dashboardTo").value = monthEndDate;
    }
    reload();
  }));
  insights.querySelector("#dashboardFrom")?.addEventListener("change", reload);
  insights.querySelector("#dashboardTo")?.addEventListener("change", reload);
  insights.querySelector("#dashboardProperty").addEventListener("change", reload);
}

function money(amount) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function rateLabel(rate) {
  const id = String(rate.id || "");
  const baseId = id.replace(/^\d+-/, "").replace(/^ac-/, "");
  const period = rate.period ? (rate.period === "day" ? "Daily" : "Monthly") : (baseId.startsWith("day-") ? "Daily" : "Monthly");
  const foodIncluded = rate.foodIncluded === undefined ? baseId.endsWith("with-food") : rate.foodIncluded;
  const airConditioned = rate.airConditioned === undefined ? /^(?:\d+-)?ac-/.test(id) : rate.airConditioned;
  const sharingType = Number(rate.sharingType || id.match(/^(\d+)-/)?.[1] || 1);
  return `${period} · ${airConditioned ? "AC" : "Non-AC"} · ${foodIncluded ? "Meals included" : "Meals not included"} · ${sharingType} sharing`;
}

async function renderRatesAndNotices(moduleContent) {
  const properties = state.properties;
  if (!properties.length) {
    moduleContent.innerHTML = `<section class="module-view"><h2>No properties yet</h2><p>Add a PG property before setting prices or publishing notices.</p></section>`;
    return;
  }
  const selectedId = moduleContent.querySelector("#manageProperty")?.value || state.selectedPropertyId || properties[0].id;
  state.selectedPropertyId = selectedId;
  moduleContent.innerHTML = `
    <section class="rates-page-hero">
      <div class="rates-page-hero-copy">
        <span class="rates-hero-icon">${iconMarkup("sparkles", 19)}</span>
        <div><p class="eyebrow">YOUR PG, YOUR WAY</p><h2>Make every detail feel right.</h2><p>Set clear prices, share what makes your place special, and keep residents in the loop.</p></div>
      </div>
      <div class="rates-page-status"><span class="rates-status-dot"></span><span id="ratesPagePropertyName">Choose a PG</span><strong id="ratesPagePublishStatus">Loading profile</strong></div>
      <nav class="rates-page-nav" aria-label="Property setup sections">
        <button type="button" data-rates-section="profile">${iconMarkup("building", 16)} Profile &amp; amenities</button>
        <button type="button" data-rates-section="pricing">${iconMarkup("wallet", 16)} Stay &amp; pricing</button>
        <button type="button" data-rates-section="notices">${iconMarkup("clipboard", 16)} Resident notices</button>
      </nav>
    </section>
    <section class="setup-toolbar">
      <span class="setup-toolbar-icon">${iconMarkup("building", 16)}</span><label for="manageProperty">Editing property</label>
      <select id="manageProperty">${properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select>
      <span class="setup-hint">${iconMarkup("info", 13)} Changes apply only to this PG.</span>
    </section>
    <div class="setup-columns">
      <section class="setup-panel rates-profile-panel" id="ratesProfile">
        <div class="setup-panel-heading"><div><h2>Property profile</h2><p>Control what future residents see on your PG page.</p></div><span class="setup-icon">${iconMarkup("building", 16)}</span></div>
        <form id="propertySettingsForm" class="settings-form">
          <label>PG name<input name="name" required maxlength="100"></label>
          <label>Area or address<input name="location" required maxlength="160"></label>
          <label>City<input name="city" required maxlength="80"></label>
          <label>Total beds<input name="capacity" type="number" min="1" max="10000" required></label>
          <label>About this PG<textarea name="description" maxlength="1000" rows="3"></textarea></label>
          <label>Property image<input name="image" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"></label>
          <div id="propertyImagePreview" class="property-image-preview"></div>
          <fieldset class="amenity-picker"><legend>Amenities</legend><p>Select amenities for this PG. Editing or removing a shared choice changes the list for all owners; other properties keep their selections. PG-only choices affect only this property. Save the profile to apply changes.</p><div class="amenity-options"></div></fieldset>
          <label>Other amenities <small>One per line, up to 60 characters each. Saved amenities are available to all owners.</small><textarea name="otherAmenities" rows="1" placeholder="Add amenities not listed above"></textarea></label>
          <button class="button button-secondary add-amenities" type="button">Add to amenities</button>
          <label>House rules <small>One per line</small><textarea name="houseRules" rows="3"></textarea></label>
          <label class="toggle-row"><input name="published" type="checkbox"><span><strong>Publish this PG page</strong><small>Visible to people browsing PGs.</small></span></label>
          <button class="button button-primary" type="submit">Save PG profile</button>
        </form>
      </section>
      <section class="setup-panel rates-panel" id="ratesPricing">
        <div class="setup-panel-heading"><div><h2>Stay options &amp; pricing</h2><p>Set per-person pricing for daily and monthly stays.</p></div><span class="setup-icon">${iconMarkup("wallet", 16)}</span></div>
        <form id="ratesForm" class="rates-form"></form>
      </section>
    </div>
    <section class="setup-panel notices-panel" id="ratesNotices">
      <div class="setup-panel-heading"><div><h2>Notices for this PG</h2><p>Publish updates for residents or people considering a stay.</p></div><span class="setup-icon">${iconMarkup("clipboard", 16)}</span></div>
      <form id="noticeForm" class="notice-form">
        <label>Notice title<input name="title" required maxlength="120" placeholder="e.g. Meal plan update"></label>
        <label>Message<textarea name="body" required maxlength="2000" rows="3" placeholder="Share the details clearly with your residents"></textarea></label>
        <div class="notice-controls">
          <label>Who should see this?<select name="audience"><option value="all-residents">All residents</option><option value="current-residents">Current residents only</option><option value="prospective-residents">Prospective residents too</option></select></label>
          <label>Publish status<select name="status"><option value="published">Publish now</option><option value="draft">Save as draft</option></select></label>
          <button class="button button-primary" type="submit" id="noticeSubmit">Publish notice ${iconMarkup("arrow-right", 14)}</button>
          <button class="button button-secondary hidden" type="button" id="cancelNoticeEdit">Cancel edit</button>
        </div>
      </form>
      <div id="ownerNoticeList" class="owner-notice-list"></div>
    </section>`;

  const propertySelect = moduleContent.querySelector("#manageProperty");
  moduleContent.querySelectorAll("[data-rates-section]").forEach(button => button.addEventListener("click", () => {
    const targets = { profile: "#ratesProfile", pricing: "#ratesPricing", notices: "#ratesNotices" };
    moduleContent.querySelector(targets[button.dataset.ratesSection])?.scrollIntoView({ behavior: "smooth", block: "start" });
    moduleContent.querySelectorAll("[data-rates-section]").forEach(item => item.setAttribute("aria-current", item === button ? "true" : "false"));
  }));
  propertySelect.addEventListener("change", () => {
    state.selectedPropertyId = propertySelect.value;
    renderRatesAndNotices(moduleContent).catch(error => showToast(error.message));
  });

  async function loadSelectedProperty() {
    const propertyId = propertySelect.value;
    const [property, pricing, notices, catalog] = await Promise.all([
      api(`/api/properties/${encodeURIComponent(propertyId)}`),
      api(`/api/properties/${encodeURIComponent(propertyId)}/pricing`),
      api(`/api/properties/${encodeURIComponent(propertyId)}/notices`),
      api("/api/amenities")
    ]);
    const profileForm = moduleContent.querySelector("#propertySettingsForm");
    profileForm.elements.name.value = property.name;
    profileForm.elements.location.value = property.location;
    profileForm.elements.city.value = property.city;
    profileForm.elements.capacity.value = property.capacity;
    profileForm.elements.description.value = property.description;
    const imagePreview = moduleContent.querySelector("#propertyImagePreview");
    imagePreview.innerHTML = property.image?.startsWith("/uploads/")
      ? `<img src="${escapeHtml(property.image)}" alt="${escapeHtml(property.name)} image"><small>Current property image</small>`
      : `<span>${iconMarkup("building",24)}</span><small>${property.image ? "Current theme image" : "No property image uploaded"}</small>`;
    moduleContent.querySelector("#ratesPagePropertyName").textContent = property.name;
    const profileStatus = moduleContent.querySelector("#ratesPagePublishStatus");
    profileStatus.textContent = property.published ? "Published" : "Private draft";
    profileStatus.classList.toggle("is-published", property.published);
    const options = catalog.map(name => ({ original: name, initialName: name, name, checked: false, values: [], local: false }));
    for (const amenity of property.amenities) {
      const option = options.find(item => item.name.toLowerCase() === amenity.toLowerCase()) ||
        options.find(item => item.original && amenityKey(item.name) === amenityKey(amenity));
      if (option) {
        option.checked = true;
        option.values.push(amenity);
      } else {
        options.push({ original: null, initialName: amenity, name: amenity, checked: true, values: [amenity], local: true });
      }
    }
    const removedOptions = [];
    const optionList = profileForm.querySelector(".amenity-options");
    profileForm.elements.otherAmenities.value = "";
    const renderOptions = () => {
      optionList.innerHTML = options.map((option, index) => `<div class="amenity-option">
        <label><input type="checkbox" name="amenity" value="${escapeHtml(option.name)}" ${option.checked ? "checked" : ""}>${iconMarkup(amenityIcon(option.name), 16)}<span>${escapeHtml(option.name)}</span></label>
        ${option.local ? '<small class="amenity-scope">PG only</small>' : ""}
        <div class="amenity-actions"><button type="button" data-edit-amenity="${index}" aria-label="Edit ${escapeHtml(option.name)}" title="Edit">${iconMarkup("edit", 14)}</button><button type="button" data-remove-amenity="${index}" aria-label="Remove ${escapeHtml(option.name)}" title="Remove">${iconMarkup("trash", 14)}</button></div>
      </div>`).join("");
      optionList.querySelectorAll('input[name="amenity"]').forEach((input, index) => {
        input.addEventListener("change", () => { options[index].checked = input.checked; });
      });
      optionList.querySelectorAll("[data-edit-amenity]").forEach(button => button.addEventListener("click", () => {
        if (optionList.querySelector(".amenity-name-edit")) {
          showToast("Save or cancel the amenity name edit first.", "error");
          return;
        }
        const index = Number(button.dataset.editAmenity);
        const option = options[index];
        const row = button.closest(".amenity-option");
        row.innerHTML = `<input class="amenity-name-edit" aria-label="Amenity name" maxlength="60" value="${escapeHtml(option.name)}"><button type="button" class="amenity-edit-save">Save</button><button type="button" class="amenity-edit-cancel">Cancel</button>`;
        const input = row.querySelector(".amenity-name-edit");
        const saveEdit = () => {
          const name = input.value.trim();
          if (!name || name.length > 60) {
            showToast("Enter an amenity name of up to 60 characters.", "error");
            input.focus();
            return;
          }
          if (options.some((item, itemIndex) => itemIndex !== index && item.name.toLowerCase() === name.toLowerCase())) {
            showToast("An amenity with that name already exists.", "error");
            input.focus();
            return;
          }
          option.name = name;
          renderOptions();
        };
        row.querySelector(".amenity-edit-save").addEventListener("click", saveEdit);
        row.querySelector(".amenity-edit-cancel").addEventListener("click", renderOptions);
        input.addEventListener("keydown", event => {
          if (event.key === "Enter") { event.preventDefault(); saveEdit(); }
          if (event.key === "Escape") { event.preventDefault(); renderOptions(); }
        });
        input.focus();
        input.select();
      }));
      optionList.querySelectorAll("[data-remove-amenity]").forEach(button => button.addEventListener("click", async () => {
        if (optionList.querySelector(".amenity-name-edit")) {
          showToast("Save or cancel the amenity name edit first.", "error");
          return;
        }
        const index = Number(button.dataset.removeAmenity);
        const option = options[index];
        if ((option.original || option.local) && !(await confirmAction(option.local
          ? `Remove "${option.name}" from this PG after you save?`
          : `Remove "${option.name}" from the shared list? This PG will lose the selection after you save; other properties keep theirs.`, {
          title: option.local ? "Remove PG amenity" : "Remove shared amenity", confirmLabel: "Remove", destructive: true
        }))) return;
        if (option.original) removedOptions.push(option.original);
        options.splice(index, 1);
        renderOptions();
      }));
    };
    renderOptions();
    profileForm.querySelector(".add-amenities").addEventListener("click", () => {
      if (optionList.querySelector(".amenity-name-edit")) {
        showToast("Save or cancel the amenity name edit first.", "error");
        return;
      }
      const input = profileForm.elements.otherAmenities;
      const names = input.value.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
      if (!names.length) {
        showToast("Enter an amenity to add.");
        input.focus();
        return;
      }
      if (names.some(name => name.length > 60)) {
        showToast("Each amenity must be at most 60 characters.");
        input.focus();
        return;
      }
      for (const name of names) {
        const existing = options.find(option => option.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.checked = true;
          existing.local = false;
        } else {
          options.push({ original: null, initialName: name, name, checked: true, values: [], local: false });
        }
      }
      input.value = "";
      renderOptions();
      showToast("Added to the list. Save the PG profile to share these amenities.");
    });
    profileForm.elements.houseRules.value = property.houseRules.join("\n");
    profileForm.elements.published.checked = property.published;
    moduleContent.querySelector("#ratesForm").innerHTML = `
      <div class="stay-pricing-cards">${["day", "month"].map(period => {
        const periodRates = pricing.rates.filter(rate => rate.period === period);
        const included = periodRates.filter(rate => rate.foodIncluded);
        const excluded = periodRates.filter(rate => !rate.foodIncluded);
        return `<section class="stay-pricing-card" aria-labelledby="${period}PricingTitle">
          <header class="stay-pricing-card-heading"><div><p>${period === "day" ? "PER DAY" : "PER MONTH"}</p><h3 id="${period}PricingTitle">${period === "day" ? "Daily Stay" : "Monthly Stay"}</h3></div><span class="pricing-period-icon">${iconMarkup("wallet", 17)}</span></header>
          <div class="pricing-toggle-row">
            <label class="meal-pricing-toggle">
              <span class="meal-pricing-title">Meals</span>
              <input type="checkbox" data-meal-toggle="${period}" aria-label="${period === "day" ? "Daily" : "Monthly"} stay meals included">
              <span class="meal-pricing-switch" aria-hidden="true"></span>
            </label>
            <label class="meal-pricing-toggle">
              <span class="meal-pricing-title">AC / Non-AC</span>
              <input type="checkbox" data-ac-toggle="${period}" aria-label="${period === "day" ? "Daily" : "Monthly"} stay AC rates">
              <span class="meal-pricing-switch" aria-hidden="true"></span>
            </label>
          </div>
          <div class="sharing-price-list">
            ${[...excluded, ...included].sort((a, b) => a.sharingType - b.sharingType || Number(a.airConditioned) - Number(b.airConditioned)).map(rate => `
              <div class="sharing-price-row" data-rate-id="${escapeHtml(rate.id)}" data-sharing-type="${rate.sharingType}" data-period="${rate.period}" data-food-included="${rate.foodIncluded}" data-air-conditioned="${Boolean(rate.airConditioned)}" hidden>
                <div class="sharing-price-row-heading"><strong>${rate.sharingType} Sharing · ${rate.airConditioned ? "AC" : "Non-AC"}</strong><label class="rate-toggle"><input name="enabled" type="checkbox" ${rate.enabled ? "checked" : ""}><span>Available</span></label></div>
                <label class="sharing-price-input">Price<span class="currency-input sharing-price-currency"><b>₹</b><input name="price" type="number" min="0" max="1000000" step="1" value="${rate.price || ""}" placeholder="0"><small>/ ${period === "day" ? "day" : "month"}</small></span></label>
                <details class="sharing-price-more"><summary>Deposit, minimum stay &amp; meal details</summary><div class="sharing-price-extra">
                  <label>Security deposit (₹)<input name="deposit" type="number" min="0" max="500000" step="1" required value="${rate.deposit}"></label>
                  <label>Minimum ${period === "day" ? "days" : "months"}<input name="minimumStay" type="number" min="1" max="365" required value="${rate.minimumStay}"></label>
                  ${rate.foodIncluded ? `<label class="food-details">Meal details<input name="foodDetails" maxlength="200" value="${escapeHtml(rate.foodDetails)}" placeholder="e.g. Breakfast and dinner"></label>` : ""}
                </div></details>
              </div>`).join("")}
          </div>
        </section>`;
      }).join("")}</div>
      <div class="rates-save-row"><span>Set independent prices for each stay length, AC type, meal plan and sharing.</span><button class="button button-primary" type="submit">Save pricing</button></div>`;
    ["day", "month"].forEach(period => {
      const mealToggle = moduleContent.querySelector(`[data-meal-toggle="${period}"]`);
      const acToggle = moduleContent.querySelector(`[data-ac-toggle="${period}"]`);
      const applyPricingView = () => {
        const stayLabel = period === "day" ? "Daily" : "Monthly";
        const mealState = mealToggle.checked ? "included" : "not included";
        const acState = acToggle.checked ? "AC" : "Non-AC";
        mealToggle.setAttribute("aria-label", `${stayLabel} stay meals ${mealState}`);
        mealToggle.title = `Meals ${mealState}`;
        acToggle.setAttribute("aria-label", `${stayLabel} stay ${acState} rates`);
        acToggle.title = `${acState} rates`;
        moduleContent.querySelectorAll(`.sharing-price-row[data-period="${period}"]`).forEach(row => {
          const visible = (row.dataset.foodIncluded === "true") === mealToggle.checked &&
            (row.dataset.airConditioned === "true") === acToggle.checked;
          row.hidden = !visible;
          row.querySelectorAll("input, select, textarea").forEach(control => { control.disabled = !visible; });
        });
      };
      mealToggle.addEventListener("change", applyPricingView);
      acToggle.addEventListener("change", applyPricingView);
      applyPricingView();
    });
    renderOwnerNotices(notices);
    profileForm.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      if (optionList.querySelector(".amenity-name-edit")) {
        showToast("Save or cancel the amenity name edit first.", "error");
        return;
      }
      const releaseSubmit = beginFormSubmit(form);
      if (!releaseSubmit) return;
      const amenities = options.filter(option => option.checked).flatMap(option =>
        option.initialName === option.name && option.values.length ? option.values : [option.name]);
      const additional = form.elements.otherAmenities.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
      for (const name of additional) if (!amenities.some(amenity => amenity.toLowerCase() === name.toLowerCase())) amenities.push(name);
      const catalogChanges = [
        ...removedOptions.map(name => ({ type: "remove", name })),
        ...options.filter(option => option.original && option.original !== option.name).map(option => ({ type: "rename", name: option.original, value: option.name })),
        ...options.filter(option => !option.original && !option.local && option.checked).map(option => ({ type: "add", name: option.name })),
        ...additional.filter(name => !options.some(option => option.name.toLowerCase() === name.toLowerCase())).map(name => ({ type: "add", name }))
      ];
      const payload = {
        name: form.elements.name.value,
        location: form.elements.location.value,
        city: form.elements.city.value,
        capacity: Number(form.elements.capacity.value),
        description: form.elements.description.value,
        amenities,
        catalogChanges,
        houseRules: form.elements.houseRules.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean),
        published: form.elements.published.checked
      };
      const imageFile = form.elements.image?.files[0];
      if (imageFile) {
        if (imageFile.size > 5*1024*1024) {
          showToast("Property image must be 5 MB or smaller.","error");
          releaseSubmit();
          return;
        }
        try {
          payload.imageBase64 = await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(imageFile);});
        } catch(error) {
          showToast("The property image could not be read.","error");
          releaseSubmit();
          return;
        }
        payload.imageMime = imageFile.type;
        payload.imageName = imageFile.name;
      }
      try {
        const saved = await api(`/api/properties/${encodeURIComponent(propertyId)}`, { method: "PATCH", body: JSON.stringify(payload) });
        Object.assign(state.properties.find(item => item.id === saved.id), saved);
        showToast(saved.published ? "PG profile saved and published." : "PG profile saved as private.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        releaseSubmit();
      }
    });
    moduleContent.querySelector("#ratesForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const releaseSubmit = beginFormSubmit(form);
      if (!releaseSubmit) return;
      const rates = Array.from(event.currentTarget.querySelectorAll("[data-rate-id]")).map(row => {
        return {
          id: row.dataset.rateId,
          sharingType: Number(row.dataset.sharingType),
          period: row.dataset.period,
          foodIncluded: row.dataset.foodIncluded === "true",
          airConditioned: row.dataset.airConditioned === "true",
          enabled: row.querySelector('[name="enabled"]').checked,
          price: Number(row.querySelector('[name="price"]').value),
          deposit: Number(row.querySelector('[name="deposit"]').value),
          minimumStay: Number(row.querySelector('[name="minimumStay"]').value),
          foodDetails: row.querySelector('[name="foodDetails"]')?.value || ""
        };
      });
      try {
        const result = await api(`/api/properties/${encodeURIComponent(propertyId)}/pricing`, { method: "PUT", body: JSON.stringify({ rates }) });
        showToast("Pricing saved. Residents will see the matching sharing, stay and meal options.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message);
      } finally {
        releaseSubmit();
      }
    });
    bindNoticeForm(propertyId);
  }

  function renderOwnerNotices(notices) {
    const list = moduleContent.querySelector("#ownerNoticeList");
    if (!notices.length) {
      list.innerHTML = `<div class="empty-state">No notices yet. Publish an update for this PG.</div>`;
      return;
    }
    list.innerHTML = notices.map(notice => `
      <article class="owner-notice">
        <div><div class="owner-notice-meta"><span class="notice-status ${notice.status}">${notice.status}</span><span>${escapeHtml(notice.audience.replaceAll("-", " "))}</span><span>${new Date(notice.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span></div><h3>${escapeHtml(notice.title)}</h3><p>${escapeHtml(notice.body)}</p></div>
        <div class="notice-actions"><button type="button" data-edit-notice="${escapeHtml(notice.id)}" aria-label="Edit notice" title="Edit">${iconMarkup("edit", 15)}</button><button type="button" data-delete-notice="${escapeHtml(notice.id)}" aria-label="Delete notice" title="Delete">${iconMarkup("trash", 15)}</button></div>
      </article>`).join("");
    list.querySelectorAll("[data-edit-notice]").forEach(button => button.addEventListener("click", () => {
      const notice = notices.find(item => item.id === button.dataset.editNotice);
      const form = moduleContent.querySelector("#noticeForm");
      state.noticeBeingEdited = notice.id;
      form.elements.title.value = notice.title;
      form.elements.body.value = notice.body;
      form.elements.audience.value = notice.audience;
      form.elements.status.value = notice.status;
      moduleContent.querySelector("#noticeSubmit").innerHTML = `Save notice ${iconMarkup("arrow-right", 14)}`;
      moduleContent.querySelector("#cancelNoticeEdit").classList.remove("hidden");
      form.scrollIntoView({ behavior: "smooth", block: "center" });
    }));
    list.querySelectorAll("[data-delete-notice]").forEach(button => button.addEventListener("click", async () => {
      if (!(await confirmAction("Delete this notice? Residents will no longer see it.", {
        title: "Delete notice", confirmLabel: "Delete notice", destructive: true
      }))) return;
      button.disabled = true;
      try {
        await api(`/api/notices/${encodeURIComponent(button.dataset.deleteNotice)}`, { method: "DELETE" });
        showToast("Notice deleted.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message);
        button.disabled = false;
      }
    }));
  }

  function bindNoticeForm(propertyId) {
    const form = moduleContent.querySelector("#noticeForm");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const releaseSubmit = beginFormSubmit(form, state.noticeBeingEdited ? "Saving notice…" : "Publishing…");
      if (!releaseSubmit) return;
      const body = Object.fromEntries(new FormData(form).entries());
      const editingId = state.noticeBeingEdited;
      try {
        await api(editingId ? `/api/notices/${encodeURIComponent(editingId)}` : `/api/properties/${encodeURIComponent(propertyId)}/notices`, {
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify(body)
        });
        state.noticeBeingEdited = null;
        form.reset();
        moduleContent.querySelector("#noticeSubmit").innerHTML = `Publish notice ${iconMarkup("arrow-right", 14)}`;
        moduleContent.querySelector("#cancelNoticeEdit").classList.add("hidden");
        showToast(editingId ? "Notice updated." : body.status === "draft" ? "Notice saved as a draft." : "Notice published for this PG.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message);
      } finally {
        releaseSubmit();
      }
    });
    moduleContent.querySelector("#cancelNoticeEdit").addEventListener("click", () => {
      state.noticeBeingEdited = null;
      form.reset();
      moduleContent.querySelector("#noticeSubmit").innerHTML = `Publish notice ${iconMarkup("arrow-right", 14)}`;
      moduleContent.querySelector("#cancelNoticeEdit").classList.add("hidden");
    });
  }

  await loadSelectedProperty();
}

function renderOccupierNotices(notices) {
  if (!notices.length) return `<div class="empty-state">No new notices from your property team.</div>`;
  return notices.map(notice => `<article class="notice-row occupier-notice"><span class="resident-icon tone-lavender">${iconMarkup("clipboard", 16)}</span><div><strong>${escapeHtml(notice.title)}</strong><small>${escapeHtml(notice.body)}</small><small class="notice-date">${new Date(notice.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small></div></article>`).join("");
}

const ticketStatusLabels = {
  submitted: "New request",
  assigned: "Assigned",
  in_progress: "In progress",
  waiting_for_resident: "Waiting for you",
  resolved: "Resolved — please confirm",
  closed: "Closed",
  reopened: "Reopened"
};

function ticketStatusLabel(status) {
  return ticketStatusLabels[status] || status.replaceAll("_", " ");
}

function ticketPriorityLabel(priority) {
  return `${priority.charAt(0).toUpperCase()}${priority.slice(1)}`;
}

function renderTicketTimeline(updates) {
  return `<ol class="ticket-timeline">${updates.map(update => `
    <li><span class="timeline-marker ${escapeHtml(update.actorRole)}"></span><div><div class="timeline-heading"><strong>${escapeHtml(update.actorName)}</strong><span>${new Date(update.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></div><p>${escapeHtml(update.message)}</p>${update.fromStatus && update.fromStatus !== update.toStatus ? `<small>${escapeHtml(ticketStatusLabel(update.fromStatus))} → ${escapeHtml(ticketStatusLabel(update.toStatus))}</small>` : ""}</div></li>`).join("")}</ol>`;
}

function renderResidentTicket(ticket) {
  const actionButtons = ticket.status === "resolved" ? `
    <div class="resident-ticket-actions"><button class="button button-primary" data-resident-action="confirm-resolution" data-ticket-id="${escapeHtml(ticket.id)}">Confirm resolved</button><button class="button button-secondary" data-resident-action="need-more-help" data-ticket-id="${escapeHtml(ticket.id)}">Still need help</button></div>` :
    ticket.status === "waiting_for_resident" ? `
    <form class="ticket-reply-form" data-reply-ticket="${escapeHtml(ticket.id)}"><label>Reply to the property team<textarea name="message" maxlength="500" required placeholder="Add details or a good time to visit"></textarea></label><button class="button button-secondary" type="submit">Send reply</button></form>` : "";
  const assignee = ticket.assignedStaff ? `Assigned to ${escapeHtml(ticket.assignedStaff.name)}` : "The property team will assign a staff member";
  return `<details class="resident-ticket">
    <summary class="resident-ticket-summary"><span class="resident-ticket-title">${escapeHtml(ticket.subject)}</span><span class="priority-pill priority-${escapeHtml(ticket.priority)}">${escapeHtml(ticketPriorityLabel(ticket.priority))} priority</span><span class="resident-ticket-chevron">${iconMarkup("chevron-down", 16)}</span></summary>
    <div class="resident-ticket-content">
      <div class="resident-ticket-header"><span class="ticket-number">${escapeHtml(ticket.ticketNumber)}</span><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></div>
      <p class="resident-ticket-meta">${escapeHtml(ticket.category)} · Room ${escapeHtml(ticket.room)} · ${new Date(ticket.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>
      <p class="resident-ticket-description">${escapeHtml(ticket.message)}</p><p class="ticket-assignment">${assignee}${ticket.accessPermission ? " · Entry permission given" : ""}</p>
      ${actionButtons}
      <details class="ticket-history"><summary>Updates · ${ticket.updates.length}</summary>${renderTicketTimeline(ticket.updates)}</details>
    </div>
  </details>`;
}

function bindResidentTicketActions(moduleContent, sectionPage = "Resident app") {
  moduleContent.querySelectorAll("[data-resident-action]").forEach(button => button.addEventListener("click", async () => {
    try {
      await api(`/api/occupier/service-requests/${encodeURIComponent(button.dataset.ticketId)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: button.dataset.residentAction })
      });
      showToast(button.dataset.residentAction === "confirm-resolution" ? "Thanks for confirming. This request is closed." : "We’ve asked the team to continue helping.");
      await renderResidentPortal(moduleContent, sectionPage);
    } catch (error) {
      showToast(error.message);
    }
  }));
  moduleContent.querySelectorAll("[data-reply-ticket]").forEach(form => form.addEventListener("submit", async event => {
    event.preventDefault();
    const replyForm = event.currentTarget;
    const releaseSubmit = beginFormSubmit(replyForm, "Sending…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(form).entries());
    try {
      await api(`/api/occupier/service-requests/${encodeURIComponent(form.dataset.replyTicket)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "reply", message: body.message })
      });
      showToast("Your update was sent to the property team.");
      await renderResidentPortal(moduleContent, sectionPage);
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  }));
}

async function renderResidentPortal(moduleContent, sectionPage = "Resident app") {
  const [stay, residentPayments] = await Promise.all([
    api("/api/occupier/stay"),
    api("/api/occupier/payments")
  ]);
  if (!stay.hasActiveStay) {
    const applications = stay.applications || await api("/api/occupier/applications");
    if (sectionPage !== "Resident app") {
      const sectionContent = sectionPage === "Rent & payments"
        ? `<article class="resident-card payment-history"><div class="resident-card-title"><span class="resident-icon tone-blue">${iconMarkup("wallet", 16)}</span><div><strong>Payment history</strong><small>Receipts remain available after a stay ends.</small></div></div>${renderResidentPaymentHistory(residentPayments)}</article>`
        : `<article class="resident-card resident-section-empty"><span class="resident-icon tone-lavender">${iconMarkup(sectionPage === "Room details" ? "door" : "wrench", 17)}</span><h2>${sectionPage === "Room details" ? "Room details appear after approval" : "Maintenance is ready when you need it"}</h2><p>${sectionPage === "Room details" ? "Once a property owner approves your stay, your assigned room, bed and house rules will appear here." : "Service requests are available after your stay is approved."}</p><button class="button button-secondary" type="button" data-page="Resident app">View stay requests</button></article>`;
      moduleContent.innerHTML = `<section class="resident-portal resident-section-page"><div class="resident-section-intro"><p class="eyebrow">YOUR RESIDENT ACCOUNT</p><h2>${escapeHtml(sectionPage)}</h2><p>${escapeHtml(pageDescriptions[sectionPage][1])}</p></div><div class="resident-section-content">${sectionContent}</div></section>`;
      bindResidentPaymentActions(moduleContent, sectionPage);
      return;
    }
    moduleContent.innerHTML = `
      <section class="resident-portal resident-onboarding">
        <div class="resident-welcome"><div><p class="eyebrow">YOUR RESIDENT ACCOUNT</p><h2>Welcome, ${escapeHtml(state.user.fullName.split(" ")[0])}.</h2><p>Your stay details will appear here after a PG owner approves your request.</p></div><span class="resident-avatar">${escapeHtml(state.user.fullName.split(" ").map(part => part[0]).join("").slice(0, 2))}</span></div>
        <button class="button button-primary" type="button" id="findAStay">Find a PG ${iconMarkup("arrow-right", 15)}</button>
        <section class="resident-applications"><h3>Your stay requests</h3><p>We’ll update this list when a PG owner reviews your request.</p>
          ${applications.length ? applications.map(application => `<article class="resident-application"><div><strong>${escapeHtml(application.property)}</strong><small>${escapeHtml(application.rateLabel)} · ${application.foodIncluded ? "With food" : "Without food"} · ${validDateForDisplay(application.moveIn)}</small></div><span class="status-pill ${escapeHtml(application.approvalStatus)}">${escapeHtml(application.approvalStatus)}</span>${application.assignedRoom ? `<small>Room ${escapeHtml(application.assignedRoom)} · ${escapeHtml(application.assignedBed || "")}</small>` : ""}${application.ownerNote ? `<p>${escapeHtml(application.ownerNote)}</p>` : ""}</article>`).join("") : `<div class="empty-state">You haven’t requested a stay yet. Browse PGs to get started.</div>`}
        </section>
        <article class="resident-card payment-history"><div class="resident-card-title"><span class="resident-icon tone-blue">${iconMarkup("wallet", 16)}</span><div><strong>Payment history</strong><small>Receipts remain available after a stay ends.</small></div></div>${renderResidentPaymentHistory(residentPayments)}</article>
      </section>`;
    moduleContent.querySelector("#findAStay").addEventListener("click", () => setPage("Find a PG"));
    bindResidentPaymentActions(moduleContent, sectionPage);
    return;
  }
  const dueDate = new Date(`${stay.nextDueDate}T00:00:00`);
  const rentStatus = stay.billing.status === "paid" ? "SETTLED" :
    stay.billing.status === "pending" ? "PENDING" :
      dueDate < new Date(new Date().toISOString().slice(0, 10)) ? "OVERDUE" : "UPCOMING";
  const activeServiceRequests = stay.serviceRequests.filter(ticket => !["resolved", "closed"].includes(ticket.status)).length;
  moduleContent.innerHTML = `
    <section class="resident-portal">
      <div class="resident-welcome"><div><p class="eyebrow">YOUR STAY, MADE SIMPLE</p><h2>Hey, ${escapeHtml(stay.resident.name.split(" ")[0])} <span class="welcome-spark">${iconMarkup("sparkles", 16)}</span></h2><p>Room ${escapeHtml(stay.room)} · ${escapeHtml(stay.property.name)}, ${escapeHtml(stay.property.location)}</p></div><span class="resident-avatar">${escapeHtml(stay.resident.name.split(" ").map(part => part[0]).join("").slice(0, 2))}</span></div>
      <div class="resident-summary-grid">
        <article><div class="resident-summary-label"><span class="resident-summary-icon tone-blue">${iconMarkup("wallet", 16)}</span><span>Current rent</span></div><strong>${money(stay.billing.baseRent)}</strong><small>${escapeHtml(stay.plan.label)} · ${escapeHtml(stay.plan.period)}</small></article>
        <article><div class="resident-summary-label"><span class="resident-summary-icon tone-peach">${iconMarkup("calendar", 16)}</span><span>Next due date</span></div><strong>${new Date(`${stay.nextDueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</strong><small>${rentStatus === "SETTLED" ? "Current period settled" : `${money(stay.billing.outstandingAmount)} due this period`}</small></article>
        <article><div class="resident-summary-label"><span class="resident-summary-icon tone-mint">${iconMarkup("wrench", 16)}</span><span>Service requests</span></div><strong>${activeServiceRequests}</strong><small>${stay.serviceRequests.length} total · completed history retained</small></article>
      </div>
      <div class="resident-grid">
        <article class="resident-card rent-card" id="resident-rent-payments"><div class="resident-card-top"><span>Next rent payment</span><span class="resident-status ${rentStatus.toLowerCase()}">${rentStatus}</span></div><strong>${money(stay.nextDueAmount)}</strong><p>Due ${new Date(`${stay.nextDueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })} · Room ${escapeHtml(stay.room)}</p><small>${escapeHtml(stay.plan.label)} · ${stay.plan.foodIncluded ? "Meals included" : "Meals not included"} · ${money(stay.plan.price)} / ${escapeHtml(stay.plan.period)}</small><small>Outstanding for this billing period: ${money(stay.billing.outstandingAmount)}</small>
          <div class="resident-billing-note">Payable here is contracted rent only. Previous balances, partial-payment balances, additional charges, late fees and discounts are not tracked by the current billing system.</div>
          ${stay.billing.status === "pending" ? `<p class="demo-payment-note">A payment is pending for this billing period. Use the payment history below to complete an existing pending payment or cancel a DEMO attempt.</p>` : ""}
          ${stay.billing.canPay ? `<form id="demoRentPaymentForm" class="resident-demo-form"><label>DEMO outcome<select name="outcome"><option value="success">Successful</option><option value="failed">Failed</option><option value="pending">Pending</option><option value="cancelled">Cancelled</option></select></label><button class="button button-primary" type="submit">${iconMarkup("wallet", 14)} Pay rent (DEMO)</button></form><p class="demo-payment-note">Local simulation only. No gateway is configured and no money will be transferred.</p>` : stay.plan.period !== "month" ? `<p class="demo-payment-note">DEMO online payment is available for monthly stays only. Ask the owner to record daily-plan payments.</p>` : stay.billing.status === "paid" ? `<p class="demo-payment-note">This rent period is already recorded as paid.</p>` : stay.billing.status !== "pending" ? `<p class="demo-payment-note">Online payment becomes available in the rent due month.</p>` : ""}</article>
        <article class="resident-card resident-requests-card" id="resident-maintenance"><div class="resident-card-title resident-request-heading"><span class="resident-icon tone-peach">${iconMarkup("wrench", 16)}</span><div><strong>Your service requests</strong><small>Raise an issue and follow every update from your property team.</small></div><button class="resident-outline" id="newServiceRequest">${iconMarkup("plus", 14)} Raise a service request</button></div><div class="service-request-list">${stay.serviceRequests.length ? stay.serviceRequests.map(renderResidentTicket).join("") : `<p class="empty-inline">No requests yet. If something needs attention, your property team is here to help.</p>`}</div></article>
        <article class="resident-card"><div class="resident-card-title"><span class="resident-icon tone-lavender">${iconMarkup("clipboard", 16)}</span><div><strong>Property notices</strong><small>Updates from ${escapeHtml(stay.property.name)}</small></div></div><div class="occupier-notices">${renderOccupierNotices(stay.notices)}</div></article>
        <article class="resident-card" id="resident-room-details"><div class="resident-card-title"><span class="resident-icon tone-mint">${iconMarkup("building", 16)}</span><div><strong>Your room &amp; stay</strong><small>Everything about your current stay</small></div></div><div class="resident-room"><span class="room-number">${escapeHtml(stay.room)}</span><span><strong>${escapeHtml(stay.bed)} · ${escapeHtml(stay.plan.label)}</strong><span class="amenity-list">${renderAmenityList(stay.property.amenities)}</span></span></div><div class="rule-list">${stay.property.houseRules.map(rule => `<p>• ${escapeHtml(rule)}</p>`).join("")}</div></article>
        <article class="resident-card payment-history"><div class="resident-card-title"><span class="resident-icon tone-blue">${iconMarkup("wallet", 16)}</span><div><strong>Payment history</strong><small>Your recorded transactions</small></div></div>${renderResidentPaymentHistory(residentPayments)}</article>
      </div>
      <p class="resident-footnote">A good place to call home. Need anything? Let your property team know.</p>
    </section>`;
  if (sectionPage !== "Resident app") {
    const sectionConfig = {
      "Room details": { id: "resident-room-details", icon: "door" },
      "Rent & payments": { id: "resident-rent-payments", icon: "wallet" },
      Maintenance: { id: "resident-maintenance", icon: "wrench" }
    }[sectionPage];
    const selectedCard = moduleContent.querySelector(`#${sectionConfig.id}`);
    const paymentHistory = sectionPage === "Rent & payments" ? moduleContent.querySelector(".payment-history") : null;
    moduleContent.innerHTML = `<section class="resident-portal resident-section-page"><div class="resident-section-intro"><span class="resident-icon tone-lavender">${iconMarkup(sectionConfig.icon, 17)}</span><div><p class="eyebrow">YOUR RESIDENT ACCOUNT</p><h2>${escapeHtml(sectionPage)}</h2><p>${escapeHtml(pageDescriptions[sectionPage][1])}</p></div></div><div class="resident-section-content">${selectedCard?.outerHTML || ""}${paymentHistory?.outerHTML || ""}</div></section>`;
  }
  moduleContent.querySelector("#newServiceRequest")?.addEventListener("click", () => document.getElementById("serviceRequestModal").showModal());
  bindResidentPaymentActions(moduleContent, sectionPage);
  bindResidentTicketActions(moduleContent, sectionPage);
}

async function renderResidentServices(moduleContent, servicePage) {
  const stay = await api("/api/occupier/stay");
  const mealSkipData = servicePage === "Food" && stay.hasActiveStay ? await api("/api/occupier/meal-skips") : null;
  const today = new Date().toISOString().slice(0, 10);
  const amenities = stay.hasActiveStay ? stay.property.amenities : [];
  const rules = stay.hasActiveStay ? stay.property.houseRules : [];
  const foodIncluded = stay.hasActiveStay && (stay.plan.foodIncluded || amenities.some(item => /food|meal/i.test(item)));
  const laundryListed = amenities.some(item => /laundry/i.test(item));
  const visitorRule = rules.find(rule => /visitor|guest/i.test(rule));
  const services = [
    {
      title: "Food",
      key: "food",
      icon: "sparkles",
      statusTone: foodIncluded ? "available" : "ask",
      status: foodIncluded ? "Included in your plan" : "Ask your property team",
      description: foodIncluded ? "Meals are included in your current stay plan." : "Meal options and availability can vary by property and rate."
    },
    {
      title: "Laundry",
      key: "laundry",
      icon: "clipboard",
      statusTone: laundryListed ? "available" : "ask",
      status: laundryListed ? "Listed amenity" : "Ask your property team",
      description: laundryListed ? "Laundry is listed among your property amenities." : "Check with your property team for laundry options and timings."
    },
    {
      title: "Emergency SOS",
      key: "emergency",
      icon: "shield",
      statusTone: "emergency",
      status: "Emergency help not provided in-app",
      description: "Staywise does not dispatch emergency services. If you are in immediate danger, contact your local emergency services."
    }

  ];
  const service = services.find(item => item.title === servicePage);
  if (!service) throw new Error("This resident service is not available.");
  const residentMenus = service.key === "food" && stay.hasActiveStay
    ? stay.messMenus?.length
      ? `<section class="resident-mess-menus"><div class="resident-card-title"><span class="resident-icon tone-peach">${iconMarkup("calendar", 16)}</span><div><strong>Upcoming mess menu</strong><small>Recent menu changes are shared in Property notices.</small></div></div><div class="resident-mess-menu-list">${stay.messMenus.map(menu => `<article class="resident-mess-menu-day"><div><strong>${escapeHtml(new Date(`${menu.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }))}</strong>${menu.occasion ? `<span class="mess-occasion-badge">${iconMarkup("sparkles", 12)} ${escapeHtml(menu.occasion)}</span>` : ""}</div><div class="resident-mess-meals">${[["Breakfast", menu.breakfast, "breakfast", "calendar"], ["Lunch", menu.lunch, "lunch", "utensils"], ["Evening snacks", menu.eveningSnacks, "snacks", "coffee"], ["Dinner", menu.dinner, "dinner", "sparkles"]].map(([label, items, meal, icon]) => `<article class="resident-mess-meal ${meal}"><span class="resident-mess-meal-icon">${iconMarkup(icon, 15)}</span><div><strong>${label}</strong><span>${items ? escapeHtml(items) : "Not planned"}</span></div></article>`).join("")}</div></article>`).join("")}</div></section>`
      : `<section class="resident-mess-menus"><div class="resident-card-title"><span class="resident-icon tone-peach">${iconMarkup("calendar", 16)}</span><div><strong>Mess menu</strong><small>No upcoming menus have been published yet.</small></div></div></section>`
    : "";
  const mealSkipPanel = mealSkipData ? `<section class="resident-mess-menus resident-meal-skip-panel">
    <div class="resident-card-title"><span class="resident-icon tone-peach">${iconMarkup("calendar", 16)}</span><div><strong>Skip a meal</strong><small>Let your property team know before the cutoff time.</small></div></div>
    <form id="residentMealSkipForm" class="resident-meal-skip-form">
      <label>Date<input type="date" name="date" min="${today}" value="${today}" required></label>
      <fieldset><legend>Select meals to skip</legend><div class="resident-meal-skip-options">
        ${[["breakfast", "Breakfast"], ["lunch", "Lunch"], ["eveningSnacks", "Evening snacks"], ["dinner", "Dinner"]].map(([key, label]) => {
          const alreadyRequested = mealSkipData.requests.some(request => request.date === today && request.meal === key);
          return `<label class="resident-meal-skip-option ${alreadyRequested ? "requested" : ""}"><input type="checkbox" name="meals" value="${key}" ${alreadyRequested ? "disabled" : ""}><span><strong>${label}</strong><small>Cutoff ${escapeHtml(mealSkipData.cutoffs[key])}</small></span></label>`;
        }).join("")}
      </div></fieldset>
      <button type="submit" class="button button-primary">Submit meal skip request</button>
    </form>
    <p id="residentMealSkipConfirmation" class="meal-skip-confirmation" role="status" hidden></p>
    ${mealSkipData.requests.length ? `<div class="resident-meal-skip-history"><strong>Your upcoming requests</strong>${mealSkipData.requests.map(request => `<span>${escapeHtml(validDateForDisplay(request.date))} · ${escapeHtml(({ breakfast: "Breakfast", lunch: "Lunch", eveningSnacks: "Evening snacks", dinner: "Dinner" })[request.meal])}</span>`).join("")}</div>` : ""}
  </section>` : "";
  moduleContent.innerHTML = `
    <section class="resident-portal resident-section-page resident-services-page">
      <div class="resident-section-intro resident-service-intro service-${service.key}"><span class="resident-icon">${iconMarkup(service.icon, 17)}</span><div><p class="eyebrow">YOUR SERVICES</p><h2>${escapeHtml(service.title)}</h2><p>${escapeHtml(pageDescriptions[servicePage][1])}</p></div></div>
      ${!stay.hasActiveStay ? `<p class="resident-services-note">Service availability will be updated once a property approves your stay.</p>` : ""}
      <div class="resident-services-list">
        <article class="resident-service-item service-${service.key}">
          <span class="resident-service-icon">${iconMarkup(service.icon, 19)}</span>
          <div class="resident-service-copy"><h3>${escapeHtml(service.title)}</h3><p>${escapeHtml(service.description)}</p></div>
          <span class="resident-service-status ${service.statusTone}">${escapeHtml(service.status)}</span>
        </article>
      </div>
      ${residentMenus}${mealSkipPanel}
    </section>`;
  const mealSkipForm = moduleContent.querySelector("#residentMealSkipForm");
  if (mealSkipForm) {
    const syncMealSkipOptions = () => {
      for (const input of mealSkipForm.querySelectorAll('[name="meals"]')) {
        const requested = mealSkipData.requests.some(request => request.date === mealSkipForm.elements.date.value && request.meal === input.value);
        input.disabled = requested;
        input.closest("label").classList.toggle("requested", requested);
        if (requested) input.checked = false;
        input.closest("label").classList.toggle("selected", input.checked);
      }
    };
    mealSkipForm.elements.date.addEventListener("change", syncMealSkipOptions);
    mealSkipForm.querySelectorAll('[name="meals"]').forEach(input => input.addEventListener("change", syncMealSkipOptions));
    mealSkipForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = mealSkipForm.querySelector('[type="submit"]');
    const selectedMeals = [...mealSkipForm.querySelectorAll('[name="meals"]:checked')].map(input => input.value);
    if (!selectedMeals.length) {
      showToast("Select at least one meal to skip.", "error");
      return;
    }
    button.disabled = true;
    try {
      const result = await api("/api/occupier/meal-skips", {
        method: "POST",
        body: JSON.stringify({ date: mealSkipForm.elements.date.value, meals: selectedMeals })
      });
      mealSkipData.requests.push(...result.requests);
      const confirmation = moduleContent.querySelector("#residentMealSkipConfirmation");
      confirmation.hidden = false;
      confirmation.textContent = `Request submitted for ${result.requests.map(request => ({ breakfast: "Breakfast", lunch: "Lunch", eveningSnacks: "Evening snacks", dinner: "Dinner" })[request.meal]).join(", ")}. Your property team can see it in Mess Menu.`;
      moduleContent.querySelector(".resident-meal-skip-history")?.insertAdjacentHTML("beforeend", result.requests.map(request => `<span>${escapeHtml(validDateForDisplay(request.date))} · ${escapeHtml(({ breakfast: "Breakfast", lunch: "Lunch", eveningSnacks: "Evening snacks", dinner: "Dinner" })[request.meal])}</span>`).join(""));
      syncMealSkipOptions();
      showToast("Meal skip request submitted.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
    });
  }
}

function renderResidentPaymentHistory(payments) {
  if (!payments.length) return `<p class="empty-inline">No payments have been recorded yet.</p>`;
  return payments.map(payment => `<div class="payment-history-row">
    <span><strong>${escapeHtml(payment.label)}</strong><small>${escapeHtml(validDateForDisplay(payment.date))} · ${escapeHtml(payment.property || "")} · Room ${escapeHtml(payment.room || "")}</small>${payment.isDemo ? `<small class="demo-tag">DEMO / SIMULATED · no money transferred</small>` : ""}${payment.failureReason ? `<small>${escapeHtml(payment.failureReason)}</small>` : ""}</span>
    <span class="payment-history-value"><strong>${money(payment.amount)}</strong><small class="payment-status ${escapeHtml(statusClass(payment.status))}">${escapeHtml(payment.status)}</small><span class="payment-history-actions">
      ${payment.status.toLowerCase() === "paid" ? `<a class="payment-row-action" href="/api/occupier/payments/${encodeURIComponent(payment.id)}/receipt.pdf" download>Download receipt</a>` : ""}
      ${payment.status === "Pending" ? `<button class="payment-row-action" type="button" data-pay-existing-payment="${escapeHtml(payment.id)}">Pay now (DEMO)</button>` : ""}
      ${payment.isDemo && payment.status === "Pending" ? `<button class="payment-row-action" type="button" data-cancel-demo-payment="${escapeHtml(payment.id)}">Cancel pending</button>` : ""}
      </span>
    </span>
  </div>`).join("");
}

function bindResidentPaymentActions(moduleContent, sectionPage = "Resident app") {
  const paymentForm = moduleContent.querySelector("#demoRentPaymentForm");
  if (paymentForm) paymentForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = paymentForm.querySelector("button[type='submit']");
    button.disabled = true;
    paymentForm.dataset.idempotencyKey = paymentForm.dataset.idempotencyKey || crypto.randomUUID();
    try {
      const result = await api("/api/occupier/payments", {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: paymentForm.dataset.idempotencyKey,
          outcome: new FormData(paymentForm).get("outcome")
        })
      });
      delete paymentForm.dataset.idempotencyKey;
      const message = result.payment.status === "Paid"
        ? "DEMO payment recorded as paid. No money was transferred."
        : `DEMO payment recorded as ${result.payment.status.toLowerCase()}. No money was transferred.`;
      showToast(message, result.payment.status === "Paid" ? "success" : "info");
      await renderResidentPortal(moduleContent, sectionPage);
    } catch (error) {
      button.disabled = false;
      showToast(error.message, "error");
    }
  });
  moduleContent.querySelectorAll("[data-pay-existing-payment]").forEach(button => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const result = await api(`/api/occupier/payments/${encodeURIComponent(button.dataset.payExistingPayment)}/pay`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() })
      });
      showToast(result.payment.status === "Paid"
        ? "DEMO payment recorded as paid. No money was transferred."
        : "Payment status updated.", "success");
      await renderResidentPortal(moduleContent, sectionPage);
    } catch (error) {
      button.disabled = false;
      showToast(error.message, "error");
    }
  }));
  moduleContent.querySelectorAll("[data-cancel-demo-payment]").forEach(button => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await api(`/api/occupier/payments/${encodeURIComponent(button.dataset.cancelDemoPayment)}/cancel`, { method: "POST" });
      showToast("Pending demo payment cancelled. No money was transferred.", "success");
      await renderResidentPortal(moduleContent, sectionPage);
    } catch (error) {
      button.disabled = false;
      showToast(error.message, "error");
    }
  }));
}

async function renderFindPG(moduleContent) {
  const url = new URL(window.location.href);
  const propertyId = url.searchParams.get("property");
  if (propertyId && !state.publicProperty) {
    try {
      state.publicProperty = await api(`/api/public/properties/${encodeURIComponent(propertyId)}`);
    } catch (error) {
      state.publicProperty = null;
      url.searchParams.delete("property");
      history.replaceState({ page: "Find a PG" }, "", `${url.pathname}${url.search}${url.hash}`);
      showToast(error.message, "error");
    }
  }
  if (state.publicProperty) return renderPublicProperty(moduleContent, state.publicProperty);
  const searchParams = new URLSearchParams();
  const initialQuery = url.searchParams.get("q") || "";
  const initialCity = url.searchParams.get("city") || "";
  if (initialQuery) searchParams.set("q", initialQuery);
  if (initialCity) searchParams.set("city", initialCity);
  const properties = await api(`/api/public/properties${searchParams.size ? `?${searchParams}` : ""}`);
  moduleContent.innerHTML = `
    <section class="public-search">
      <div class="public-search-hero">
        <div class="public-search-copy">
          <p class="eyebrow"><span></span> YOUR NEXT CHAPTER STARTS HERE</p>
          <h2>Find a PG that feels right.</h2>
          <p>Compare the real price, meals and deposit before you send an enquiry.</p>
          <div class="public-search-highlights"><span>${iconMarkup("wallet", 15)} Clear pricing</span><span>${iconMarkup("sparkles", 15)} Amenities at a glance</span><span>${iconMarkup("heart", 15)} Enquire in moments</span></div>
        </div>
        <span class="search-illustration" aria-hidden="true">${iconMarkup("building", 54)}</span>
        <span class="search-hero-orbit orbit-one" aria-hidden="true"></span><span class="search-hero-orbit orbit-two" aria-hidden="true"></span>
      </div>
      <form id="publicSearchForm" class="public-search-controls">
        <label><span>Area, PG or amenity</span><span class="public-search-input">${iconMarkup("search", 16)}<input name="q" aria-label="Search name, area or amenity" placeholder="e.g. Indiranagar, Wi-Fi" value="${escapeHtml(initialQuery)}"></span></label>
        <label><span>City</span><span class="public-search-input">${iconMarkup("building", 16)}<input name="city" aria-label="Search by city" placeholder="Any city" value="${escapeHtml(initialCity)}"></span></label>
        <button class="button button-primary" type="submit">${iconMarkup("search", 15)} Search PGs</button>
      </form>
      <div class="listing-heading"><div><p class="eyebrow">YOUR SHORTLIST STARTS HERE</p><h2>Places to stay</h2><p id="listingCount">${properties.length} PGs with public listings</p></div><span class="trust-note">${iconMarkup("shield", 15)} No install needed to enquire</span></div>
      <div id="publicPropertyList" class="public-property-grid">${renderPublicPropertyCards(properties)}</div>
    </section>`;
  moduleContent.querySelector("#publicSearchForm").addEventListener("submit", async event => {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(event.currentTarget));
    const routeUrl = new URL(window.location.href);
    ["q", "city"].forEach(key => {
      if (params.get(key)) routeUrl.searchParams.set(key, params.get(key));
      else routeUrl.searchParams.delete(key);
    });
    history.pushState({ page: "Find a PG", filters: Object.fromEntries(params) }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
    try {
      const results = await api(`/api/public/properties?${params}`);
      moduleContent.querySelector("#listingCount").textContent = `${results.length} ${results.length === 1 ? "PG" : "PGs"} found`;
      moduleContent.querySelector("#publicPropertyList").innerHTML = renderPublicPropertyCards(results);
      bindPublicPropertyCards(moduleContent);
    } catch (error) {
      showToast(error.message);
    }
  });
  bindPublicPropertyCards(moduleContent);
}

function renderPublicPropertyCards(properties) {
  if (!properties.length) return `<div class="public-search-empty"><span>${iconMarkup("search", 20)}</span><h3>No stays match those details</h3><p>Try another area or city to discover more places.</p></div>`;
  return properties.map(property => {
    const rates = property.rates.filter(rate => rate.enabled);
    const lowest = rates.length ? Math.min(...rates.map(rate => rate.price)) : null;
    const ratePeriod = rates.find(rate => rate.price === lowest)?.period;
    return `<article class="public-property-card">
      <div class="public-property-cover ${property.image?.startsWith("/uploads/")?"property-upload-cover":escapeHtml(property.image)}" ${property.image?.startsWith("/uploads/")?`style="background-image:url('${escapeHtml(property.image)}')"`:''}>
        ${property.image?.startsWith("/uploads/") ? "" : `<span class="cover-house">${iconMarkup("building", 46)}</span>`}
        <span class="public-cover-kicker">${iconMarkup("sparkles", 13)} A PLACE TO CALL HOME</span>
        <span class="availability-badge">${iconMarkup("door", 13)} ${property.availableBeds} beds available</span>
      </div>
      <div class="public-property-body">
        <div class="listing-city">${escapeHtml(property.city)} <span>·</span> PG accommodation</div>
        <h3>${escapeHtml(property.name)}</h3>
        <p class="listing-location">${iconMarkup("building", 14)} ${escapeHtml(property.location)}</p>
        <p class="listing-description">${escapeHtml(property.description)}</p>
        <div class="amenity-list">${renderAmenityList(property.amenities.slice(0, 4))}</div>
        <div class="listing-price-row"><span class="listing-price">${lowest === null ? "Rates unavailable" : `From <strong>${money(lowest)}</strong><small> / ${ratePeriod === "day" ? "day" : "month"}</small>`}</span><button class="button button-primary" data-view-property="${escapeHtml(property.id)}">See prices &amp; details ${iconMarkup("arrow-right", 14)}</button></div>
      </div>
    </article>`;
  }).join("");
}

function bindPublicPropertyCards(moduleContent) {
  moduleContent.querySelectorAll("[data-view-property]").forEach(button => button.addEventListener("click", async () => {
    try {
      state.publicProperty = await api(`/api/public/properties/${encodeURIComponent(button.dataset.viewProperty)}`);
      const routeUrl = new URL(window.location.href);
      routeUrl.searchParams.set("property", button.dataset.viewProperty);
      history.pushState({ page: "Find a PG", property: button.dataset.viewProperty }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
      await renderFindPG(moduleContent);
      moduleContent.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      showToast(error.message);
    }
  }));
}

function renderPublicPropertyRates(property, sharingType, selectedRateId) {
  const rates = property.rates.filter(rate => rate.enabled && rate.sharingType === sharingType);
  if (!rates.length) return `<div class="empty-inline">No stay prices are available for this sharing type yet.</div>`;
  return rates.map(rate => `
    <label class="public-rate ${rate.id === selectedRateId ? "selected" : ""}">
      <input type="radio" name="rateId" value="${escapeHtml(rate.id)}" ${rate.id === selectedRateId ? "checked" : ""}>
      <span class="public-rate-copy"><strong>${rate.period === "day" ? "Daily Stay" : "Monthly Stay"} · ${rate.airConditioned ? "AC" : "Non-AC"} · Meals ${rate.foodIncluded ? "included" : "not included"}</strong><small>${rate.foodIncluded ? escapeHtml(rate.foodDetails) : "Meals are not included"}</small><small>Security deposit: ${money(rate.deposit)} · Minimum ${rate.minimumStay} ${rate.period === "day" ? "day(s)" : "month(s)"}</small></span>
      <span class="public-rate-price"><strong>${money(rate.price)}</strong><small>/ ${rate.period === "day" ? "day" : "month"}</small></span>
    </label>`).join("");
}

async function renderPublicProperty(moduleContent, property, onBack, onSignIn) {
  const defaultRate = property.rates.find(rate => rate.enabled);
  const defaultSharingType = defaultRate?.sharingType || 1;
  const canRequestStay = state.user?.role === "resident";
  setBreadcrumb(property.name);
  moduleContent.innerHTML = `
    <section class="public-detail">
      <button class="back-link" id="backToListings">${iconMarkup("arrow-left", 15)} All PGs</button>
      <div class="public-detail-header"><div class="public-property-cover detail-cover ${property.image?.startsWith("/uploads/")?"property-upload-cover":escapeHtml(property.image)}" ${property.image?.startsWith("/uploads/")?`style="background-image:url('${escapeHtml(property.image)}')"`:''}>${property.image?.startsWith("/uploads/") ? "" : `<span class="cover-house">${iconMarkup("building", 46)}</span>`}<span class="availability-badge">${property.availableBeds} beds available</span></div><div class="detail-title"><p class="eyebrow">${escapeHtml(property.city)} · VERIFIED LISTING</p><h2>${escapeHtml(property.name)}</h2><p>${iconMarkup("building", 13)} ${escapeHtml(property.location)}</p><p>${escapeHtml(property.description)}</p><div class="amenity-list">${renderAmenityList(property.amenities)}</div></div></div>
      <div class="public-detail-grid">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Choose your stay</h2><p>Prices are per person. Food inclusion and deposits are shown clearly.</p></div></div><form id="stayRequestForm" class="stay-request-form">
          <label>Room sharing<select name="sharingType" id="publicSharingType">${(property.sharingTypes || [...new Set(property.rates.map(rate => rate.sharingType))]).map(sharingType => `<option value="${sharingType}" ${sharingType === defaultSharingType ? "selected" : ""}>${sharingType} Sharing</option>`).join("")}</select></label>
          <div class="public-rates">${renderPublicPropertyRates(property, defaultSharingType, defaultRate?.id)}</div>
          ${canRequestStay ? `<div class="resident-account-summary"><strong>Requesting as ${escapeHtml(state.user.fullName)}</strong><small>${escapeHtml(state.user.email)} · ${escapeHtml(state.user.phone)}</small></div>` : `<div class="resident-account-summary"><strong>Resident account required</strong><small>Sign in or create a resident account to send a stay request.</small><button class="text-button" type="button" id="residentSignIn">Sign in / register ${iconMarkup("arrow-right", 14)}</button></div>`}
          <div class="request-date-row"><label><span>Move-in date</span><input name="moveIn" type="date" required min="${new Date().toISOString().slice(0, 10)}"></label><label><span class="stay-length-label">Stay length <small id="stayLengthUnit">(${defaultRate?.period === "day" ? "Days" : "Months"})</small></span><input name="stayLength" type="number" min="${defaultRate?.minimumStay || 1}" max="365" value="${defaultRate?.minimumStay || 1}" required></label></div>
          <div id="selectedRateSummary" class="selected-rate-summary"></div>
          <button class="button button-primary request-submit" type="submit" ${canRequestStay && defaultRate ? "" : "disabled"}>Request this stay ${iconMarkup("arrow-right", 15)}</button>
          <p class="privacy-note">The owner reviews your request before confirming a room. No payment is collected now.</p>
        </form></section>
        <aside class="detail-side">
          <section class="setup-panel"><div class="setup-panel-heading"><div><h2>House rules</h2><p>Good to know before you move in.</p></div></div><div class="rule-list">${property.houseRules.map(rule => `<p>• ${escapeHtml(rule)}</p>`).join("")}</div></section>
          <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Property updates</h2><p>Recent notices from the owner.</p></div></div><div class="occupier-notices">${renderOccupierNotices(property.notices)}</div></section>
        </aside>
      </div>
    </section>`;
  moduleContent.querySelector("#backToListings").addEventListener("click", () => {
    if (onBack) {
      onBack();
      return;
    }
    state.publicProperty = null;
    const routeUrl = new URL(window.location.href);
    routeUrl.searchParams.delete("property");
    history.pushState({ page: "Find a PG" }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
    setBreadcrumb(null);
    renderFindPG(moduleContent).catch(error => showToast(error.message, "error"));
  });
  const form = moduleContent.querySelector("#stayRequestForm");
  moduleContent.querySelector("#residentSignIn")?.addEventListener("click", () => {
    if (onSignIn) onSignIn();
    else showAuthScreen("login", "resident");
  });
  const sharingSelect = form.elements.sharingType;
  const ratesContainer = form.querySelector(".public-rates");
  let selectedRateId = defaultRate?.id || null;
  function updateSelectedRate() {
    const sharingType = Number(sharingSelect.value);
    const selectedRadio = form.querySelector('input[name="rateId"]:checked');
    const rate = property.rates.find(item => item.id === selectedRadio?.value && item.sharingType === sharingType && item.enabled);
    if (!rate) {
      moduleContent.querySelector("#selectedRateSummary").textContent = "Rates are not available for this stay yet.";
      form.querySelector(".request-submit").disabled = true;
      return;
    }
    form.querySelector(".request-submit").disabled = !canRequestStay;
    form.elements.stayLength.min = String(rate.minimumStay);
    form.elements.stayLength.value = String(Math.max(Number(form.elements.stayLength.value) || rate.minimumStay, rate.minimumStay));
    moduleContent.querySelector("#stayLengthUnit").textContent = rate.period === "day" ? "(Days)" : "(Months)";
    const estimated = rate.price * Number(form.elements.stayLength.value);
    moduleContent.querySelector("#selectedRateSummary").innerHTML = `<span>Estimated ${rate.period === "day" ? "daily" : "monthly"} stay price (${form.elements.stayLength.value} ${rate.period === "day" ? "day(s)" : "month(s)"}) · ${sharingType} sharing · ${rate.airConditioned ? "AC" : "Non-AC"}</span><strong>${money(estimated)}</strong><small>${money(rate.price)} / ${rate.period === "day" ? "day" : "month"} · ${rate.foodIncluded ? `Meals: ${escapeHtml(rate.foodDetails)}` : "Meals not included"} · Deposit ${money(rate.deposit)} extra</small>`;
  }
  function renderSelectedSharingRates() {
    const sharingType = Number(sharingSelect.value);
    const rates = property.rates.filter(rate => rate.enabled && rate.sharingType === sharingType);
    if (!rates.some(rate => rate.id === selectedRateId)) selectedRateId = rates[0]?.id || null;
    ratesContainer.innerHTML = renderPublicPropertyRates(property, sharingType, selectedRateId);
    form.querySelectorAll('input[name="rateId"]').forEach(radio => radio.addEventListener("change", () => {
      selectedRateId = radio.value;
      updateSelectedRate();
    }));
    updateSelectedRate();
  }
  sharingSelect.addEventListener("change", () => {
    selectedRateId = null;
    renderSelectedSharingRates();
  });
  form.elements.stayLength.addEventListener("input", updateSelectedRate);
  renderSelectedSharingRates();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const releaseSubmit = beginFormSubmit(form, "Sending request…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(form).entries());
    body.propertyId = property.id;
    body.stayLength = Number(body.stayLength);
    try {
      await api("/api/stay-requests", { method: "POST", body: JSON.stringify(body) });
      form.innerHTML = `<div class="request-success"><span class="feedback-icon success-icon">${iconMarkup("check-circle", 20)}</span><h2>Request sent to ${escapeHtml(property.name)}</h2><p>The owner will review your selected stay and get back to you. You can track the decision in your resident account.</p><button class="button button-primary" type="button" id="viewStayRequests">View my requests</button></div>`;
      form.querySelector("#viewStayRequests").addEventListener("click", () => setPage("Resident app"));
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  });
}

async function renderOperations(moduleContent) {
  const [tickets, staff] = await Promise.all([api("/api/owner/service-requests"), api("/api/staff")]);
  const routeParams = new URLSearchParams(window.location.search);
  const requestedProperty = moduleContent.querySelector("#ticketPropertyFilter")?.value || routeParams.get("property") || "all";
  const selectedProperty = requestedProperty === "all" || state.properties.some(property => property.id === requestedProperty) ? requestedProperty : "all";
  const requestedStatus = moduleContent.querySelector("#ticketStatusFilter")?.value || routeParams.get("status") || "all";
  const allowedStatuses = ["all", "open", ...Object.keys(ticketStatusLabels)];
  const selectedStatus = allowedStatuses.includes(requestedStatus) ? requestedStatus : "all";
  state.staff = staff;
  const visibleTickets = tickets.filter(ticket =>
    (selectedProperty === "all" || ticket.propertyId === selectedProperty) &&
    (selectedStatus === "all" || (selectedStatus === "open" ? ticket.status !== "closed" : ticket.status === selectedStatus))
  );
  const newCount = tickets.filter(ticket => ticket.status === "submitted" || ticket.status === "reopened").length;
  const activeCount = tickets.filter(ticket => ["assigned", "in_progress", "waiting_for_resident"].includes(ticket.status)).length;
  const resolvedCount = tickets.filter(ticket => ticket.status === "resolved").length;
  moduleContent.innerHTML = `
    <section class="service-desk">
      <div class="service-desk-intro"><div><p class="eyebrow">PROPERTY OPERATIONS</p><h2>Resident service desk</h2><p>Receive requests, set the priority, assign a team member and keep the resident updated until it’s resolved.</p></div><span class="service-desk-icon">${iconMarkup("wrench", 35)}</span></div>
      <div class="ticket-metrics"><article><span>Needs assignment</span><strong>${newCount}</strong></article><article><span>Being handled</span><strong>${activeCount}</strong></article><article><span>Awaiting resident</span><strong>${resolvedCount}</strong></article></div>
      <div class="ticket-filters"><label>Search requests<input id="ticketSearch" type="search" placeholder="Ticket, resident, property or subject"></label><label>Property<select id="ticketPropertyFilter"><option value="all">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedProperty ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label><label>Requests<select id="ticketStatusFilter"><option value="open" ${selectedStatus === "open" ? "selected" : ""}>Open requests</option><option value="all" ${selectedStatus === "all" ? "selected" : ""}>All requests</option>${Object.entries(ticketStatusLabels).map(([status, label]) => `<option value="${status}" ${status === selectedStatus ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select></label><span id="ticketCount">${visibleTickets.length} ${visibleTickets.length === 1 ? "request" : "requests"}</span></div>
      <div class="owner-ticket-list">${visibleTickets.length ? visibleTickets.map(ticket => {
        const propertyStaff = staff.filter(member => member.propertyIds.includes(ticket.propertyId));
        return `<article class="owner-ticket" data-listing-search="${escapeHtml(`${ticket.ticketNumber} ${ticket.subject} ${ticket.message} ${ticket.residentName} ${ticket.propertyName} ${ticket.category}`)}">
          <div class="owner-ticket-top"><div><span class="ticket-number">${escapeHtml(ticket.ticketNumber)}</span><span class="priority-pill priority-${escapeHtml(ticket.priority)}">${escapeHtml(ticketPriorityLabel(ticket.priority))} priority</span></div><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></div>
          <h3>${escapeHtml(ticket.subject)}</h3><div class="owner-ticket-meta"><span>${escapeHtml(ticket.category)}</span><span>${escapeHtml(ticket.propertyName)} · Room ${escapeHtml(ticket.room)}</span><span>From ${escapeHtml(ticket.residentName)}</span><span>${new Date(ticket.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></div>
          <p class="owner-ticket-description">${escapeHtml(ticket.message)}</p>
          <div class="owner-ticket-controls"><label>Assign staff<select data-ticket-assignee="${escapeHtml(ticket.id)}" ${["resolved", "closed"].includes(ticket.status) ? "disabled" : ""}><option value="">Unassigned</option>${propertyStaff.map(member => `<option value="${escapeHtml(member.id)}" ${member.id === ticket.assignedStaffId ? "selected" : ""}>${escapeHtml(member.name)} · ${escapeHtml(member.role)}</option>`).join("")}</select></label><label>Priority<select data-ticket-priority="${escapeHtml(ticket.id)}"><option value="low" ${ticket.priority === "low" ? "selected" : ""}>Low</option><option value="normal" ${ticket.priority === "normal" ? "selected" : ""}>Normal</option><option value="high" ${ticket.priority === "high" ? "selected" : ""}>High</option><option value="urgent" ${ticket.priority === "urgent" ? "selected" : ""}>Urgent</option></select></label><span class="entry-permission">${ticket.accessPermission ? "Resident allowed entry while away" : "Arrange entry with resident"}</span></div>
          <details class="ticket-history"><summary>Conversation &amp; work history · ${ticket.updates.length}</summary>${renderTicketTimeline(ticket.updates)}</details>
        </article>`;
      }).join("") : tickets.length ? "" : `<div class="empty-state">No service requests yet.</div>`}</div>
      ${visibleTickets.length ? `<nav id="ticketPagination" class="finance-pagination" aria-label="Service request pages"></nav>` : ""}
      <p class="service-desk-note">Status changes and assignment notes are shared with the resident in their portal. Contact the resident before entering a room unless they gave permission.</p>
    </section>`;
  if (visibleTickets.length) bindListingControls({
    container: moduleContent,
    rowSelector: ".owner-ticket[data-listing-search]",
    searchSelector: "#ticketSearch",
    searchParam: "ticketSearch",
    pageParam: "ticketPage",
    paginationSelector: "#ticketPagination",
    countSelector: "#ticketCount",
    pageSize: 10
  });
  const reload = () => renderOperations(moduleContent).catch(error => showToast(error.message, "error"));
  moduleContent.querySelectorAll("#ticketPropertyFilter, #ticketStatusFilter").forEach(select => select.addEventListener("change", () => {
    const routeUrl = new URL(window.location.href);
    const propertyFilter = moduleContent.querySelector("#ticketPropertyFilter").value;
    const statusFilter = moduleContent.querySelector("#ticketStatusFilter").value;
    if (propertyFilter === "all") routeUrl.searchParams.delete("property");
    else routeUrl.searchParams.set("property", propertyFilter);
    if (statusFilter === "open") routeUrl.searchParams.delete("status");
    else routeUrl.searchParams.set("status", statusFilter);
    history.replaceState({ page: "Operations" }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
    reload();
  }));
  moduleContent.querySelectorAll("[data-ticket-assignee]").forEach(select => select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      await api(`/api/owner/service-requests/${encodeURIComponent(select.dataset.ticketAssignee)}`, {
        method: "PATCH",
        body: JSON.stringify({ assignedStaffId: select.value || null })
      });
      showToast(select.value ? "Request assigned. The staff member can now see it in their work queue." : "Request returned to the unassigned queue.");
      await reload();
    } catch (error) {
      showToast(error.message);
      await reload();
    } finally {
      if (select.isConnected) select.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-ticket-priority]").forEach(select => select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      await api(`/api/owner/service-requests/${encodeURIComponent(select.dataset.ticketPriority)}`, {
        method: "PATCH",
        body: JSON.stringify({ priority: select.value })
      });
      showToast("Request priority updated.");
      await reload();
    } catch (error) {
      showToast(error.message);
      await reload();
    } finally {
      if (select.isConnected) select.disabled = false;
    }
  }));
}

async function renderStaffWorkspace(moduleContent) {
  if (state.user.role === "owner") {
    const directory = await api("/api/owner/staff-management");
    const selectedProperty = moduleContent.querySelector("#inviteProperty")?.value || state.properties[0]?.id;
    const activePreviewId = moduleContent.dataset.staffEmailPreviewId;
    const pendingInvitations = directory.invitations.filter(invitation => invitation.status === "pending").length;
    moduleContent.innerHTML = `
      <section class="setup-panel staff-management">
        <div class="setup-panel-heading staff-management-heading"><div><p class="eyebrow">TEAM &amp; ACCESS</p><h2>Manage your staff</h2><p>Invite your team, keep property access organized, and manage accounts from one place.</p></div><span class="staff-management-hero-icon">${iconMarkup("users", 22)}</span><div class="staff-overview-metrics"><span><strong>${directory.staff.length}</strong>Team members</span><span><strong>${pendingInvitations}</strong>Invitations pending</span></div></div>
        ${state.properties.length ? `<form id="staffInviteForm" class="staff-invite-form" novalidate>
          <div class="staff-invite-form-heading"><span>${iconMarkup("users", 17)}</span><div><strong>Invite a teammate</strong><small>Choose their role and property access</small></div></div>
          <div class="staff-invite-fields">
            <label class="staff-field-name"><span>Full name</span><input name="name" required minlength="2" maxlength="100" autocomplete="name" placeholder="Enter full name"><small class="field-error" data-error-for="name" aria-live="polite"></small></label>
            <label class="staff-field-email"><span>Email address</span><input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="name@example.com"><small class="field-error" data-error-for="email" aria-live="polite"></small></label>
            <label class="staff-field-phone"><span>Mobile number</span>${phoneInputMarkup("Mobile number", true, "9876543210")}<small class="field-error" data-error-for="phone" aria-live="polite"></small></label>
            <label class="staff-field-designation"><span>Role / designation</span><input name="designation" required minlength="2" maxlength="100" placeholder="e.g. Manager"><small class="field-error" data-error-for="designation" aria-live="polite"></small></label>
            <label class="staff-field-property"><span>Property</span><select id="inviteProperty" name="propertyId" required>${state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedProperty ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select><small class="field-error" data-error-for="propertyId" aria-live="polite"></small></label>
            <button class="button button-primary" type="submit">Create invitation ${iconMarkup("arrow-right", 15)}</button>
          </div>
        </form><p class="local-mail-note">${iconMarkup("info", 14)} No email provider is configured. Invitations are not emailed; use the secure local preview to share the activation link.</p>` : `<div class="empty-state">Create a PG property before inviting staff.</div>`}
        <div id="staffEmailPreview" class="staff-email-preview hidden"></div>
        <section class="staff-management-section"><div class="staff-section-heading"><span class="staff-section-icon">${iconMarkup("mail", 16)}</span><div><h3>Invitations</h3><p>Track pending invites and follow up when teammates activate.</p></div></div>
          <div class="staff-directory">${directory.invitations.length ? directory.invitations.map(invitation => `<article class="staff-directory-row">
            <span class="staff-directory-avatar" aria-hidden="true">${escapeHtml((invitation.name || invitation.email || "?").split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span>
            <span><strong>${escapeHtml(invitation.name || "Staff invitation")}</strong><small>${escapeHtml(invitation.email || "")} · ${escapeHtml(invitation.designation || "Staff")}</small></span>
            <small>${escapeHtml(invitation.propertyName)} · Expires ${escapeHtml(new Date(invitation.expiresAt).toLocaleString())}</small>
            <span><span class="staff-status-badge status-${escapeHtml(invitation.status)}">${escapeHtml(invitation.status)}</span><small class="staff-delivery-status">${invitation.deliveryStatus === "not_sent" ? "Email not sent · local preview only" : "Delivery status unavailable"}</small></span>
            <span class="staff-row-actions">${invitation.status === "pending" ? `<button class="button button-secondary" type="button" data-invitation-preview="${escapeHtml(invitation.id)}">Preview email</button><button class="button button-secondary" type="button" data-invitation-resend="${escapeHtml(invitation.id)}">Resend</button><button class="button button-danger" type="button" data-invitation-revoke="${escapeHtml(invitation.id)}">Revoke</button>` : ["expired", "revoked"].includes(invitation.status) ? `<button class="button button-secondary" type="button" data-invitation-resend="${escapeHtml(invitation.id)}">Resend invitation</button>` : ""}</span>
          </article>`).join("") : `<div class="empty-state">No invitations yet. Add a team member to get started.</div>`}</div>
        </section>
        <section class="staff-management-section"><div class="staff-section-heading"><span class="staff-section-icon">${iconMarkup("users", 16)}</span><div><h3>Staff members</h3><p>View your team, update access, and keep assignments current.</p></div></div>
          <div class="staff-filter-row">
            <label>Search staff<input id="staffSearch" type="search" placeholder="Name, email or designation"></label>
            <label>Role / responsibility<select id="staffRoleFilter"><option value="all">All roles</option>${[...new Set(directory.staff.map(member => member.designation))].sort((a, b) => a.localeCompare(b)).map(role => `<option value="${escapeHtml(role)}">${escapeHtml(role)}</option>`).join("")}</select></label>
            <label>Account status<select id="staffStatusFilter"><option value="all">All staff</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
            <span id="staffCount"></span>
          </div>
          <div class="staff-directory" id="staffMemberList"></div>
          <nav class="staff-pagination" id="staffPagination" aria-label="Staff pages"></nav>
        </section>
      </section>`;
    if (activePreviewId) {
      if (directory.invitations.some(invitation => invitation.id === activePreviewId && invitation.status === "pending")) {
        await showStaffEmailPreview(activePreviewId, moduleContent, false);
      } else {
        delete moduleContent.dataset.staffEmailPreviewId;
      }
    }
    const staffList = moduleContent.querySelector("#staffMemberList");
    const routeParams = new URLSearchParams(window.location.search);
    const pageSize = 10;
    let currentPage = Math.max(1, Number.parseInt(routeParams.get("staffPage") || "1", 10) || 1);
    moduleContent.querySelector("#staffSearch").value = routeParams.get("staffSearch") || "";
    moduleContent.querySelector("#staffStatusFilter").value = ["active", "inactive"].includes(routeParams.get("staffStatus")) ? routeParams.get("staffStatus") : "all";
    const roles = [...new Set(directory.staff.map(member => member.designation))];
    moduleContent.querySelector("#staffRoleFilter").value = roles.includes(routeParams.get("staffRole")) ? routeParams.get("staffRole") : "all";
    const staffPagination = moduleContent.querySelector("#staffPagination");
    const updateStaffQuery = (key, value, defaultValue = "") => {
      const routeUrl = new URL(window.location.href);
      if (!value || value === defaultValue) routeUrl.searchParams.delete(key);
      else routeUrl.searchParams.set(key, value);
      history.replaceState({ page: "Staff workspace" }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
    };
    const renderStaffMembers = () => {
      const query = moduleContent.querySelector("#staffSearch").value.trim().toLowerCase();
      const status = moduleContent.querySelector("#staffStatusFilter").value;
      const role = moduleContent.querySelector("#staffRoleFilter").value;
      const filtered = directory.staff.filter(member =>
        (status === "all" || (member.active ? "active" : "inactive") === status) &&
        (role === "all" || member.designation === role) &&
        `${member.name} ${member.email} ${member.designation} ${member.phone}`.toLowerCase().includes(query)
      );
      const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
      currentPage = Math.min(currentPage, pageCount);
      const pageItems = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
      moduleContent.querySelector("#staffCount").textContent = `${filtered.length} match${filtered.length === 1 ? "" : "es"} · ${directory.staff.length} staff`;
      staffList.innerHTML = pageItems.length ? pageItems.map(member => `<article class="staff-directory-row">
        <span class="staff-directory-avatar" aria-hidden="true">${escapeHtml(member.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span>
        <span><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(member.email)} · ${escapeHtml(member.designation)}${member.phone ? ` · ${escapeHtml(member.phone)}` : ""}</small></span>
        <small>${member.properties.map(property => escapeHtml(property.name)).join(", ")}</small>
        <span class="staff-status-badge ${member.active ? "status-active" : "status-inactive"}">${member.active ? "Active" : "Inactive"}</span>
        <span class="staff-row-actions">
          <button class="button button-secondary staff-icon-button" type="button" data-staff-view="${escapeHtml(member.id)}" aria-label="View profile for ${escapeHtml(member.name)}" title="View profile">${iconMarkup("eye",16)}</button>
          <button class="button button-secondary staff-icon-button" type="button" data-staff-edit="${escapeHtml(member.id)}" aria-label="Edit ${escapeHtml(member.name)}" title="Edit">${iconMarkup("edit",16)}</button>
          <button class="button button-secondary staff-icon-button" type="button" data-staff-active="${escapeHtml(member.id)}" data-next-active="${!member.active}" aria-label="${member.active ? "Deactivate" : "Activate"} ${escapeHtml(member.name)}" title="${member.active ? "Deactivate" : "Activate"}">${iconMarkup(member.active ? "logout" : "key",16)}</button>
          <button class="button button-danger staff-icon-button" type="button" data-staff-delete="${escapeHtml(member.id)}" aria-label="Delete ${escapeHtml(member.name)}" title="Delete">${iconMarkup("trash",16)}</button>
        </span>
      </article>`).join("") : directory.staff.length ? "" : `<div class="empty-state">Staff who accept their invitation will appear here.</div>`;
      const from = filtered.length ? (currentPage - 1) * pageSize + 1 : 0;
      const to = Math.min(currentPage * pageSize, filtered.length);
      staffPagination.innerHTML = pageCount > 1 ? `<span>Showing ${from}–${to} of ${filtered.length}</span><div><button class="button button-secondary" type="button" data-staff-page="${currentPage - 1}" ${currentPage === 1 ? "disabled" : ""}>Previous</button><span>Page ${currentPage} of ${pageCount}</span><button class="button button-secondary" type="button" data-staff-page="${currentPage + 1}" ${currentPage === pageCount ? "disabled" : ""}>Next</button></div>` : filtered.length ? `<span>Showing ${from}–${to} of ${filtered.length}</span>` : "";
    };
    renderStaffMembers();
    if (Number.parseInt(routeParams.get("staffPage") || "1", 10) !== currentPage) updateStaffQuery("staffPage", String(currentPage), "1");
    moduleContent.querySelector("#staffSearch").addEventListener("input", () => {
      currentPage = 1;
      renderStaffMembers();
      updateStaffQuery("staffSearch", moduleContent.querySelector("#staffSearch").value.trim());
      updateStaffQuery("staffPage", "");
    });
    moduleContent.querySelector("#staffStatusFilter").addEventListener("change", () => {
      currentPage = 1;
      renderStaffMembers();
      updateStaffQuery("staffStatus", moduleContent.querySelector("#staffStatusFilter").value, "all");
      updateStaffQuery("staffPage", "");
    });
    moduleContent.querySelector("#staffRoleFilter").addEventListener("change", () => {
      currentPage = 1;
      renderStaffMembers();
      updateStaffQuery("staffRole", moduleContent.querySelector("#staffRoleFilter").value, "all");
      updateStaffQuery("staffPage", "");
    });
    staffPagination.addEventListener("click", event => {
      const button = event.target.closest("[data-staff-page]");
      if (!button || button.disabled) return;
      currentPage = Number(button.dataset.staffPage);
      renderStaffMembers();
      updateStaffQuery("staffPage", String(currentPage), "1");
    });
    staffList.addEventListener("click", async event => {
      const button = event.target.closest("[data-staff-view], [data-staff-edit], [data-staff-active], [data-staff-delete]");
      if (!button) return;
      const member = directory.staff.find(item => item.id === (button.dataset.staffView || button.dataset.staffEdit || button.dataset.staffActive || button.dataset.staffDelete));
      if (!member) return;
      if (button.dataset.staffView) {
        button.disabled = true;
        try {
          const profile = await api(`/api/owner/staff/${encodeURIComponent(member.id)}`);
          const dialog = document.getElementById("staffProfileDialog");
          const profileContent = dialog.querySelector("#staffProfileContent");
          const formatDate = value => value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Not recorded";
          const profileName = profile.staff.name || "Staff member";
          const initials = profileName.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
          profileContent.innerHTML = `
            <div class="staff-profile-hero">
              <span class="staff-profile-avatar">${escapeHtml(initials)}</span>
              <div><strong>${escapeHtml(profileName)}</strong><small>${escapeHtml(profile.staff.designation)}</small></div>
              <span class="staff-status-badge ${profile.staff.active ? "status-active" : "status-inactive"}">${profile.staff.active ? "Active" : "Inactive"}</span>
            </div>
            <section class="staff-profile-section">
              <div class="staff-profile-section-heading"><span>${iconMarkup("users",17)}</span><div><h3>Account & access</h3><p>Contact details, account dates and property assignment.</p></div></div>
              <div class="staff-profile-grid">
                <span><small>Email</small><strong>${escapeHtml(profile.staff.email)}</strong></span>
                <span><small>Phone</small><strong>${escapeHtml(profile.staff.phone || "Not provided")}</strong></span>
                <span><small>Joined</small><strong>${escapeHtml(formatDate(profile.staff.joinedAt))}</strong></span>
                <span><small>Invitation accepted</small><strong>${escapeHtml(formatDate(profile.staff.invitationAcceptedAt))}</strong></span>
                <span class="staff-profile-properties"><small>Property access</small><strong>${profile.staff.properties.length ? profile.staff.properties.map(property => escapeHtml(property.name)).join(", ") : "No properties assigned"}</strong></span>
              </div>
            </section>
            <section class="staff-profile-section staff-profile-work">
              <div class="staff-profile-section-heading"><span>${iconMarkup("clipboard",17)}</span><div><h3>Work overview</h3><p>Current workload and completed service requests.</p></div></div>
              <div class="staff-profile-summary">
                <article><span>${iconMarkup("clock",18)}</span><div><small>Open assigned requests</small><strong>${profile.workSummary.open}</strong></div></article>
                <article><span>${iconMarkup("check",18)}</span><div><small>Resolved / closed requests</small><strong>${profile.workSummary.completed}</strong></div></article>
              </div>
            </section>
            <section class="staff-profile-requests">
              <div class="staff-profile-section-heading"><span>${iconMarkup("clipboard",17)}</span><div><h3>Recent assigned requests</h3><p>Latest work assigned to this staff member.</p></div></div>
              ${profile.recentRequests.length ? profile.recentRequests.map(ticket => `<article><span><strong>${escapeHtml(ticket.ticketNumber)} · ${escapeHtml(ticket.subject)}</strong><small>${escapeHtml(ticket.propertyName)}</small></span><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></article>`).join("") : `<p class="empty-state">No assigned service requests yet.</p>`}
            </section>`;
          dialog.showModal();
        } catch (error) {
          showToast(error.message, "error");
        } finally {
          button.disabled = false;
        }
        return;
      }
      if (button.dataset.staffEdit) {
        const form = document.getElementById("staffEditForm");
        form.dataset.staffId = member.id;
        form.elements.name.value = member.name;
        form.querySelector("#staffEditEmail").value = member.email;
        const existingPhone = member.phone || "";
        const digits = existingIndianPhoneDigits(existingPhone);
        form.dataset.originalPhone = existingPhone;
        form.dataset.originalDigits = digits;
        form.elements.phone.value = digits;
        form.elements.phone.disabled = false;
        const legacyMessage = form.querySelector("#staffLegacyPhoneMessage");
        const legacyControl = form.querySelector("#staffLegacyPhoneControl");
        const hasLegacyPhone = Boolean(existingPhone && !digits);
        legacyMessage.textContent = hasLegacyPhone ? `Current saved number: ${existingPhone}. Leave the new number blank to keep it.` : "";
        legacyMessage.classList.toggle("hidden", !hasLegacyPhone);
        legacyControl.classList.toggle("hidden", !hasLegacyPhone);
        form.elements.removeLegacyPhone.checked = false;
        form.elements.designation.value = member.designation;
        form.querySelector("#staffEditProperties").innerHTML = state.properties.map(property => `
          <label class="staff-property-option"><input type="checkbox" name="propertyIds" value="${escapeHtml(property.id)}" ${member.properties.some(item => item.id === property.id) ? "checked" : ""}><span>${escapeHtml(property.name)}</span></label>`).join("");
        document.getElementById("staffEditFeedback").classList.add("hidden");
        document.getElementById("staffEditDialog").showModal();
        return;
      }
      if (button.dataset.staffDelete) {
        if (!(await confirmAction(`Remove ${member.name}'s staff account? Open service requests must be reassigned first; historical request notes will be retained.`, {
          title: "Remove staff account", confirmLabel: "Remove staff", destructive: true
        }))) return;
        button.disabled = true;
        try {
          await api(`/api/owner/staff/${encodeURIComponent(member.id)}`, { method: "DELETE", body: JSON.stringify({}) });
          showToast("Staff account removed.", "success");
          await renderStaffWorkspace(moduleContent);
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
        return;
      }
      const active = button.dataset.nextActive === "true";
      if (!active && !(await confirmAction(`Deactivate ${member.name}? Their sessions will be revoked and property access will be disabled.`, {
        title: "Deactivate staff", confirmLabel: "Deactivate", destructive: true
      }))) return;
      button.disabled = true;
      try {
        await api(`/api/owner/staff/${encodeURIComponent(member.id)}`, { method: "PATCH", body: JSON.stringify({ active }) });
        showToast(active ? "Staff account activated." : "Staff account deactivated and sessions revoked.", active ? "success" : "warning");
        await renderStaffWorkspace(moduleContent);
      } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
      }
    });
    const form = moduleContent.querySelector("#staffInviteForm");
    if (form) {
      const validateField = input => {
        const value = input.value.trim();
        let message = "";
        if (input.name === "name" && value.length < 2) message = "Please enter your full name.";
        if (input.name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) message = "Please enter a valid email address.";
        if (input.name === "phone") {
          if (!/^[0-9]{10}$/.test(value)) message = "Enter a 10-digit mobile number.";
        }
        if (input.name === "designation" && value.length < 2) message = "Enter a staff role or designation.";
        if (input.name === "propertyId" && !value) message = "Choose a property.";
        input.setAttribute("aria-invalid", message ? "true" : "false");
        form.querySelector(`[data-error-for="${input.name}"]`).innerHTML = message ? `${iconMarkup("alert", 13)} ${escapeHtml(message)}` : "";
        return !message;
      };
      form.querySelectorAll("input, select").forEach(input => {
        input.addEventListener("input", () => {
          if (input.getAttribute("aria-invalid") === "true") validateField(input);
        });
        input.addEventListener("change", () => validateField(input));
        input.addEventListener("blur", () => validateField(input));
      });
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const inputs = [...form.querySelectorAll("input, select")];
        if (!inputs.every(validateField)) return;
        const payload = Object.fromEntries(new FormData(form).entries());
        payload.phone = formatPhoneValue(payload.phone);
        const submitButton = form.querySelector('[type="submit"]');
        submitButton.disabled = true;
        submitButton.textContent = "Creating invitation…";
        try {
          const invitation = await api("/api/owner/staff-invitations", { method: "POST", body: JSON.stringify(payload) });
          showToast("Invitation created; no email was sent. Share the local preview link securely.", "warning");
          await renderStaffWorkspace(moduleContent);
          await showStaffEmailPreview(invitation.id, moduleContent);
        } catch (error) {
          showToast(error.message, "error");
          submitButton.disabled = false;
          submitButton.innerHTML = `Create invitation ${iconMarkup("arrow-right", 15)}`;
        }
      });
    }
    moduleContent.querySelectorAll("[data-invitation-preview]").forEach(button => button.addEventListener("click", () => {
      showStaffEmailPreview(button.dataset.invitationPreview, moduleContent).catch(error => showToast(error.message, "error"));
    }));
    moduleContent.querySelectorAll("[data-invitation-resend]").forEach(button => button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await api(`/api/owner/staff-invitations/${encodeURIComponent(button.dataset.invitationResend)}/resend`, {
          method: "POST", body: JSON.stringify({})
        });
        showToast("Invitation renewed; no email was sent. The previous link is invalid.", "warning");
        await renderStaffWorkspace(moduleContent);
        await showStaffEmailPreview(button.dataset.invitationResend, moduleContent);
      } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
      }
    }));
    moduleContent.querySelectorAll("[data-invitation-revoke]").forEach(button => button.addEventListener("click", async () => {
      if (!(await confirmAction("Revoke this pending invitation? Its activation link will stop working.", {
        title: "Revoke invitation", confirmLabel: "Revoke invitation", destructive: true
      }))) return;
      button.disabled = true;
      try {
        await api(`/api/owner/staff-invitations/${encodeURIComponent(button.dataset.invitationRevoke)}/revoke`, {
          method: "PATCH", body: JSON.stringify({})
        });
        showToast("Invitation revoked.", "warning");
        await renderStaffWorkspace(moduleContent);
      } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
      }
    }));
    return;
  }

  const tickets = await api("/api/staff/service-requests");
  const activeTickets = tickets.filter(ticket => !["resolved", "closed"].includes(ticket.status));
  const activeMaintenance = activeTickets.filter(ticket => ticket.category === "Maintenance").length;
  const urgentTickets = activeTickets.filter(ticket => ticket.priority === "urgent").length;
  moduleContent.innerHTML = `
    <section class="staff-workspace">
      <div class="staff-welcome"><div><p class="eyebrow">STAFF TASKS</p><h2>Hi, ${escapeHtml(state.user.fullName.split(" ")[0])}.</h2><p>Keep residents in the loop as you work through each request.</p></div></div>
      <div class="ticket-metrics staff-dashboard-metrics"><article><span>Assigned requests</span><strong>${tickets.length}</strong></article><article><span>Active requests</span><strong>${activeTickets.length}</strong></article><article><span>Maintenance</span><strong>${activeMaintenance}</strong></article><article><span>Urgent</span><strong>${urgentTickets}</strong></article></div>
      <div class="staff-queue-heading"><div><h3>Your assigned requests &amp; history</h3><p>${tickets.length} ${tickets.length === 1 ? "request" : "requests"} assigned to you, including completed work</p></div><span class="staff-queue-count">${activeTickets.length} active</span></div>
      <div class="staff-ticket-list">${tickets.length ? tickets.map(ticket => {
        const actions = ticket.status === "assigned" || ticket.status === "reopened" ? `<button class="button button-primary" type="button" data-staff-status="in_progress" data-ticket-id="${escapeHtml(ticket.id)}">Start work</button>` :
          ticket.status === "in_progress" ? `<button class="button button-secondary" type="button" data-staff-status="waiting_for_resident" data-ticket-id="${escapeHtml(ticket.id)}">Need resident input</button><button class="button button-primary" type="button" data-staff-status="resolved" data-ticket-id="${escapeHtml(ticket.id)}">Mark resolved</button>` :
          ticket.status === "waiting_for_resident" ? `<button class="button button-secondary" type="button" data-staff-status="in_progress" data-ticket-id="${escapeHtml(ticket.id)}">Resume work</button><button class="button button-primary" type="button" data-staff-status="resolved" data-ticket-id="${escapeHtml(ticket.id)}">Mark resolved</button>` : `<span class="staff-resolved-note">Waiting for resident confirmation</span>`;
        const updateForm = ["closed", "resolved"].includes(ticket.status) ? "" : `<div class="staff-ticket-update"><label for="staff-note-${escapeHtml(ticket.id)}">Update for resident</label><textarea id="staff-note-${escapeHtml(ticket.id)}" data-staff-note="${escapeHtml(ticket.id)}" maxlength="500" placeholder="What did you check or fix?"></textarea><div class="staff-ticket-actions">${actions}</div></div>`;
        const historyNote = ticket.status === "closed" ? `<p class="staff-resolved-note">Completed · retained in request history</p>` :
          ticket.status === "resolved" ? `<p class="staff-resolved-note">Waiting for resident confirmation</p>` : "";
        return `<article class="staff-ticket"><div class="owner-ticket-top"><div><span class="ticket-number">${escapeHtml(ticket.ticketNumber)}</span><span class="priority-pill priority-${escapeHtml(ticket.priority)}">${escapeHtml(ticketPriorityLabel(ticket.priority))} priority</span></div><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></div><h3>${escapeHtml(ticket.subject)}</h3><div class="owner-ticket-meta"><span>${escapeHtml(ticket.propertyName)} · Room ${escapeHtml(ticket.room)}</span><span>${escapeHtml(ticket.category)}</span><span>Resident: ${escapeHtml(ticket.residentName)}</span></div><p class="owner-ticket-description">${escapeHtml(ticket.message)}</p><p class="entry-permission">${ticket.accessPermission ? "Resident allows entry while away." : "Please arrange room access with the resident first."}</p><details class="ticket-history"><summary>Work history · ${ticket.updates.length}</summary>${renderTicketTimeline(ticket.updates)}</details>${updateForm}${historyNote}</article>`;
      }).join("") : `<div class="empty-state">Nothing assigned right now. Your owner will assign requests here when they need your help.</div>`}</div>
      <p class="service-desk-note">Your updates are visible to the resident and property owner.</p>
    </section>`;
  moduleContent.querySelectorAll("[data-staff-status]").forEach(button => button.addEventListener("click", async () => {
    const note = moduleContent.querySelector(`[data-staff-note="${CSS.escape(button.dataset.ticketId)}"]`).value.trim();
    if (["waiting_for_resident", "resolved"].includes(button.dataset.staffStatus) && !note) {
      showToast("Add a short update before moving this request.");
      return;
    }
    button.disabled = true;
    try {
      await api(`/api/staff/service-requests/${encodeURIComponent(button.dataset.ticketId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: button.dataset.staffStatus, message: note })
      });
      showToast(button.dataset.staffStatus === "resolved" ? "Marked resolved. The resident can confirm or ask for more help." : "Request progress updated.");
      await renderStaffWorkspace(moduleContent);
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  }));
}

async function showStaffEmailPreview(invitationId, moduleContent, scrollIntoView = true) {
  const preview = await api(`/api/owner/staff-invitations/${encodeURIComponent(invitationId)}/email-preview`);
  const container = moduleContent.querySelector("#staffEmailPreview");
  if (!container) return;
  moduleContent.dataset.staffEmailPreviewId = invitationId;
  container.classList.remove("hidden");
  container.innerHTML = `
    <div class="email-preview-heading"><span class="feedback-icon success-icon" aria-hidden="true">${iconMarkup("check-circle", 17)}</span><div><h3>Local email preview</h3><p>Not delivered externally. Copy this secure activation link for local testing.</p></div></div>
    <dl><dt>To</dt><dd>${escapeHtml(preview.to)}</dd><dt>Subject</dt><dd>${escapeHtml(preview.subject)}</dd></dl>
    <p class="email-preview-message">${escapeHtml(preview.message)}</p>
    <a class="button button-primary" href="${escapeHtml(preview.invitationUrl)}" target="_blank" rel="noopener">Open activation page ${iconMarkup("external", 14)}</a>
    <button class="button button-secondary" id="copyStaffActivationLink" type="button">${iconMarkup("copy", 14)} Copy activation link</button>`;
  container.querySelector("#copyStaffActivationLink").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(preview.invitationUrl);
      showToast("Activation link copied.", "success");
    } catch {
      showToast("Clipboard is unavailable. Use the Open activation page button.", "warning");
    }
  });
  if (scrollIntoView) {
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    container.scrollIntoView({ behavior, block: "center" });
  }
}

async function renderPlatformAdmin(moduleContent) {
  const url = new URL(window.location.href);
  const params = url.searchParams;
  const currentMonth = new Date();
  const month = params.get("month") || `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, "0")}`;
  const year = month.slice(0, 4);
  const view = ["owners", "properties", "activity"].includes(params.get("adminView")) ? params.get("adminView") : "owners";
  const ownerStatus = params.get("ownerStatus") || "all";
  const propertyStatus = params.get("propertyStatus") || "all";
  const ownerPage = Number(params.get("ownerPage") || 1);
  const propertyPage = Number(params.get("propertyPage") || 1);
  const activityPage = Number(params.get("activityPage") || 1);
  const ownerSearch = params.get("ownerSearch") || "";
  const propertySearch = params.get("propertySearch") || "";
  const dashboardParams = new URLSearchParams({ month, year });
  const ownerParams = new URLSearchParams({ page: String(ownerPage), status: ownerStatus, search: ownerSearch });
  const propertyParams = new URLSearchParams({ page: String(propertyPage), status: propertyStatus, search: propertySearch });
  dashboardParams.set("month", month);
  dashboardParams.set("year", year);
  const requests = [api(`/api/admin/dashboard?${dashboardParams}`)];
  if (view === "owners") requests.push(api(`/api/admin/organizations?${ownerParams}`));
  if (view === "properties") requests.push(api(`/api/admin/properties?${propertyParams}`));
  if (view === "activity") requests.push(api(`/api/admin/activity?page=${activityPage}`));
  const [dashboard, directory] = await Promise.all(requests);
  const summary = dashboard.summary;
  const updateQuery = changes => {
    const nextUrl = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") nextUrl.searchParams.delete(key);
      else nextUrl.searchParams.set(key, String(value));
    }
    history.replaceState({ page: "Platform admin" }, "", `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    renderPlatformAdmin(moduleContent).catch(error => showToast(error.message, "error"));
  };
  const ownerStatusOptions = [
    ["all", "All owners", summary.owners],
    ["pending_review", "Pending", summary.pendingOwnerReviews],
    ["active", "Approved", summary.activeOwners],
    ["suspended", "Inactive", summary.deactivatedOwners],
    ["rejected", "Rejected", summary.rejectedOwners]
  ];
  const listingStatusOptions = [
    ["all", "All PGs", summary.properties + summary.archivedProperties],
    ["active", "Active", summary.activeProperties],
    ["inactive", "Inactive", summary.inactiveProperties],
    ["archived", "Archived", summary.archivedProperties]
  ];
  const paginationMarkup = (kind, result) => {
    const pageCount = Math.max(1, result.pageCount);
    return `<div class="admin-pagination"><span>Showing ${result.total ? (result.page - 1) * result.pageSize + 1 : 0}–${Math.min(result.page * result.pageSize, result.total)} of ${result.total}</span><div><button class="button button-secondary" type="button" data-admin-page="${kind}" data-page="${result.page - 1}" ${result.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${result.page} of ${pageCount}</span><button class="button button-secondary" type="button" data-admin-page="${kind}" data-page="${result.page + 1}" ${result.page >= pageCount ? "disabled" : ""}>Next</button></div></div>`;
  };
  const ownerRows = view === "owners" && directory.items.length ? directory.items.map(owner => {
    const statusClass = owner.status === "active" ? "booking" : owner.status === "pending_review" ? "follow-up" : owner.status === "suspended" ? "inactive" : "lost";
    const statusLabel = owner.status === "pending_review" ? "Pending review" : owner.status === "suspended" ? "Deactivated" : owner.status.charAt(0).toUpperCase() + owner.status.slice(1);
    const actions = owner.status === "pending_review"
      ? `<button class="button button-primary" type="button" data-owner-decision="approve" data-owner-id="${escapeHtml(owner.userId)}">Approve</button><button class="button button-danger" type="button" data-owner-decision="reject" data-owner-id="${escapeHtml(owner.userId)}">Reject</button>`
      : owner.status === "active"
        ? `<button class="button button-secondary" type="button" data-admin-owner-active="false" data-owner-id="${escapeHtml(owner.userId)}">Deactivate</button>`
        : owner.status === "suspended"
          ? `<button class="button button-secondary" type="button" data-admin-owner-active="true" data-owner-id="${escapeHtml(owner.userId)}">Activate</button>`
          : `<span class="admin-action-note">No available action</span>`;
    return `<tr><td><strong>${escapeHtml(owner.organizationName)}</strong><small>${escapeHtml(owner.propertyCount)} PG listings · ${escapeHtml(owner.activePropertyCount)} active</small></td><td><strong>${escapeHtml(owner.fullName)}</strong><small>${escapeHtml(owner.email)}${owner.phone ? ` · ${escapeHtml(owner.phone)}` : ""}</small></td><td><span class="status-pill ${statusClass}">${escapeHtml(statusLabel)}</span></td><td>${new Date(owner.createdAt).toLocaleDateString()}</td><td><div class="admin-row-actions">${actions}</div></td></tr>`;
  }).join("") : "";
  const propertyRows = view === "properties" && directory.items.length ? directory.items.map(property => {
    const status = property.archived ? "Archived" : property.active ? (property.published ? "Active · published" : "Active · private") : "Inactive";
    const statusClass = property.archived ? "inactive" : property.active ? "booking" : "follow-up";
    const actions = property.archived
      ? `<span class="admin-action-note">History retained</span>`
      : `<button class="button button-secondary" type="button" data-admin-property-active="${!property.active}" data-property-id="${escapeHtml(property.id)}" ${!property.active && property.activeStays ? `disabled title="${property.activeStays} active stays must be completed first"` : ""}>${property.active ? "Deactivate" : "Activate"}</button><button class="button button-danger" type="button" data-admin-property-archive="${escapeHtml(property.id)}" ${property.activeStays ? `disabled title="${property.activeStays} active stays must be completed first"` : ""}>Delete</button>`;
    return `<tr><td><strong>${escapeHtml(property.name)}</strong><small>${escapeHtml(property.location)} · ${escapeHtml(property.city)}</small></td><td><strong>${escapeHtml(property.organizationName)}</strong><small>${escapeHtml(property.ownerName)} · ${escapeHtml(property.ownerEmail)}</small></td><td><span class="status-pill ${statusClass}">${escapeHtml(status)}</span><small>${property.activeStays} active ${property.activeStays === 1 ? "stay" : "stays"} · ${property.capacity} beds</small></td><td>${new Date(property.createdAt).toLocaleDateString()}</td><td><div class="admin-row-actions">${actions}</div></td></tr>`;
  }).join("") : "";
  const activityRows = view === "activity" ? directory.items : [];
  moduleContent.innerHTML = `
    <section class="setup-panel admin-console-hero">
      <div class="setup-panel-heading"><div><p class="eyebrow">STAYWISE ADMINISTRATOR</p><h2>PG network at a glance</h2><p>Live totals for PG owners and active, inactive, and archived listings.</p></div></div>
      <div class="admin-console-metrics">
        <article><span>Total PG listings</span><strong>${summary.properties}</strong><small>Active and inactive, excluding archived</small></article>
        <article><span>Active PGs</span><strong>${summary.activeProperties}</strong><small>Listings marked active</small></article>
        <article><span>Inactive PGs</span><strong>${summary.inactiveProperties}</strong><small>Deactivated listings</small></article>
        <article><span>Pending approvals</span><strong>${summary.pendingOwnerReviews}</strong><small>Owner accounts awaiting review</small></article>
      </div>
    </section>
    <nav class="admin-console-tabs" aria-label="Platform administration sections">
      <button type="button" data-admin-view="owners" aria-current="${view === "owners" ? "page" : "false"}">PG owners <span>${summary.owners}</span></button>
      <button type="button" data-admin-view="properties" aria-current="${view === "properties" ? "page" : "false"}">PG listings <span>${summary.properties}</span></button>
      <button type="button" data-admin-view="activity" aria-current="${view === "activity" ? "page" : "false"}">${iconMarkup("clock", 15)} Activity log</button>
    </nav>
    ${view === "owners" ? `<section class="setup-panel admin-directory-panel">
      <div class="setup-panel-heading"><div><h2>PG owner accounts</h2><p>Approve new owners or control access for existing accounts.</p></div></div>
      <form class="admin-directory-filters" id="adminOwnerFilters"><label>Search owners<input name="search" type="search" value="${escapeHtml(ownerSearch)}" placeholder="PG, owner name or email"></label><button class="button button-primary" type="submit">Search</button></form>
      <div class="admin-status-tabs" role="group" aria-label="Filter PG owners">${ownerStatusOptions.map(([value, label, count]) => `<button type="button" data-owner-status="${value}" aria-pressed="${ownerStatus === value}">${label}<span>${count}</span></button>`).join("")}</div>
      <div class="admin-table-wrap" role="region" aria-label="PG owner account results" tabindex="0"><table class="admin-directory-table"><thead><tr><th>PG / organization</th><th>Owner</th><th>Account status</th><th>Joined</th><th>Actions</th></tr></thead><tbody>${ownerRows}</tbody></table></div>
      ${paginationMarkup("owner", directory)}
    </section>` : ""}
    ${view === "properties" ? `<section class="setup-panel admin-directory-panel">
      <div class="setup-panel-heading"><div><h2>PG listings</h2><p>Monitor listing visibility and safely deactivate or archive PGs.</p></div></div>
      <form class="admin-directory-filters" id="adminPropertyFilters"><label>Search PG listings<input name="search" type="search" value="${escapeHtml(propertySearch)}" placeholder="PG, owner, area or city"></label><button class="button button-primary" type="submit">Search</button></form>
      <div class="admin-status-tabs" role="group" aria-label="Filter PG listings">${listingStatusOptions.map(([value, label, count]) => `<button type="button" data-property-status="${value}" aria-pressed="${propertyStatus === value}">${label}<span>${count}</span></button>`).join("")}</div>
      <div class="admin-table-wrap" role="region" aria-label="PG listing results" tabindex="0"><table class="admin-directory-table"><thead><tr><th>PG listing</th><th>Owner</th><th>Status / occupancy</th><th>Listed</th><th>Actions</th></tr></thead><tbody>${propertyRows}</tbody></table></div>
      <p class="admin-retention-note">Delete safely archives a PG listing. Resident, payment, and expense history is retained; listings with active stays cannot be deactivated or archived.</p>
      ${paginationMarkup("property", directory)}
    </section>` : ""}
    ${view === "activity" ? `<section class="setup-panel admin-directory-panel">
      <div class="setup-panel-heading"><div><h2>Platform activity log</h2><p>Administrative approvals, access changes, and listing actions are recorded here.</p></div></div>
      ${activityRows.length ? `<ol class="admin-activity-list">${activityRows.map(activity => `<li><span class="admin-activity-icon">${iconMarkup(activity.action.includes("reject") || activity.action.includes("deactivat") || activity.action.includes("archiv") ? "alert" : "check-circle", 16)}</span><div><strong>${escapeHtml(activity.action.replace(/_/g, " ").replace(/\b\w/g, char => char.toUpperCase()))}</strong><small>${escapeHtml(activity.targetName)} · ${escapeHtml(activity.targetType)} · ${escapeHtml(activity.previousStatus)} → ${escapeHtml(activity.newStatus)}</small><small>By ${escapeHtml(activity.actor)} · ${new Date(activity.createdAt).toLocaleString()}</small>${activity.note ? `<p>${escapeHtml(activity.note)}</p>` : ""}</div></li>`).join("")}</ol>` : `<div class="empty-state">No platform admin activity has been recorded yet.</div>`}
      ${paginationMarkup("activity", directory)}
    </section>` : ""}`;
  moduleContent.querySelectorAll("[data-admin-view]").forEach(button => button.addEventListener("click", () => updateQuery({
    adminView: button.dataset.adminView
  })));
  moduleContent.querySelectorAll("[data-owner-status]").forEach(button => button.addEventListener("click", () => updateQuery({
    ownerStatus: button.dataset.ownerStatus, ownerPage: 1
  })));
  moduleContent.querySelectorAll("[data-property-status]").forEach(button => button.addEventListener("click", () => updateQuery({
    propertyStatus: button.dataset.propertyStatus, propertyPage: 1
  })));
  moduleContent.querySelector("#adminOwnerFilters")?.addEventListener("submit", event => {
    event.preventDefault();
    updateQuery({ ownerSearch: new FormData(event.currentTarget).get("search"), ownerPage: 1 });
  });
  moduleContent.querySelector("#adminPropertyFilters")?.addEventListener("submit", event => {
    event.preventDefault();
    updateQuery({ propertySearch: new FormData(event.currentTarget).get("search"), propertyPage: 1 });
  });
  moduleContent.querySelectorAll("[data-admin-page]").forEach(button => button.addEventListener("click", () => {
    updateQuery({ [`${button.dataset.adminPage}Page`]: button.dataset.page });
  }));
  moduleContent.querySelectorAll("[data-owner-decision]").forEach(button => button.addEventListener("click", async () => {
    const decision = button.dataset.ownerDecision;
    if (!(await confirmAction(decision === "approve" ? "Approve this PG owner account? The owner will be able to publish listings." : "Reject this PG owner registration? The decision will be added to the platform activity log.", {
      title: `${decision === "approve" ? "Approve" : "Reject"} PG owner`, confirmLabel: decision === "approve" ? "Approve owner" : "Reject owner", destructive: decision === "reject"
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/admin/owner-registrations/${encodeURIComponent(button.dataset.ownerId)}`, {
        method: "PATCH",
        body: JSON.stringify({ decision })
      });
      showToast(decision === "approve" ? "PG owner approved." : "PG owner registration rejected.", "success");
      await renderPlatformAdmin(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-admin-owner-active]").forEach(button => button.addEventListener("click", async () => {
    const active = button.dataset.adminOwnerActive === "true";
    if (!(await confirmAction(active ? "Reactivate this PG owner account?" : "Deactivate this PG owner account? Existing owner sessions will be signed out.", {
      title: `${active ? "Activate" : "Deactivate"} PG owner`, confirmLabel: active ? "Activate owner" : "Deactivate owner", destructive: !active
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/admin/organizations/${encodeURIComponent(button.dataset.ownerId)}/status`, {
        method: "PATCH", body: JSON.stringify({ active })
      });
      showToast(active ? "PG owner activated." : "PG owner deactivated.", "success");
      await renderPlatformAdmin(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-admin-property-active]").forEach(button => button.addEventListener("click", async () => {
    const active = button.dataset.adminPropertyActive === "true";
    if (!(await confirmAction(active ? "Reactivate this PG listing? It will remain private until its owner publishes it." : "Deactivate this PG listing? It will no longer be publicly listed.", {
      title: `${active ? "Activate" : "Deactivate"} PG listing`, confirmLabel: active ? "Activate listing" : "Deactivate listing", destructive: !active
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/admin/properties/${encodeURIComponent(button.dataset.propertyId)}/status`, {
        method: "PATCH", body: JSON.stringify({ active })
      });
      showToast(active ? "PG listing activated." : "PG listing deactivated.", "success");
      await renderPlatformAdmin(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-admin-property-archive]").forEach(button => button.addEventListener("click", async () => {
    if (!(await confirmAction("Delete this PG listing from the platform? It will be safely archived; resident, payment, and expense history will be retained.", {
      title: "Delete PG listing", confirmLabel: "Delete / archive listing", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/admin/properties/${encodeURIComponent(button.dataset.adminPropertyArchive)}/archive`, {
        method: "POST", body: JSON.stringify({ note: "Archived by a platform administrator." })
      });
      showToast("PG listing archived. Historical records were retained.", "success");
      await renderPlatformAdmin(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
}

async function renderPropertiesPage(moduleContent) {
  const properties = state.properties;
  const routeParams = new URLSearchParams(window.location.search);
  const propertySearchQuery = routeParams.get("propertySearch") || "";
  const propertyStatusFilter = routeParams.get("propertyStatus") || "all";
  const filteredProperties = properties.filter(property => {
    const status = property.archived ? "archived" : property.active ? "active" : "inactive";
    const searchable = `${property.name} ${property.location} ${property.city}`.toLowerCase();
    return (!propertySearchQuery || searchable.includes(propertySearchQuery.toLowerCase()))
      && (propertyStatusFilter === "all" || status === propertyStatusFilter);
  });
  const selectedProperty = filteredProperties.find(property => property.id === routeParams.get("property"))
    || filteredProperties.find(property => property.id === state.selectedPropertyId)
    || filteredProperties[0]
    || null;
  state.selectedPropertyId = selectedProperty?.id || null;
  if (state.selectedRoomPropertyId !== selectedProperty?.id) {
    state.selectedRoomPropertyId = selectedProperty?.id || null;
    state.roomSharingFilter = "all";
  }
  let propertyRooms = [];
  let roomInventoryError = "";
  if (selectedProperty && state.user?.role === "owner") {
    try {
      propertyRooms = await api(`/api/properties/${encodeURIComponent(selectedProperty.id)}/rooms`);
    } catch (error) {
      roomInventoryError = error.message;
    }
  }
  if (state.roomSharingFilter !== "all" && !propertyRooms.some(room => String(room.beds.length) === state.roomSharingFilter)) {
    state.roomSharingFilter = "all";
  }
  const visibleRooms = state.roomSharingFilter === "all"
    ? propertyRooms
    : propertyRooms.filter(room => String(room.beds.length) === state.roomSharingFilter);
  if (!visibleRooms.some(room => room.id === state.selectedRoomId)) state.selectedRoomId = visibleRooms[0]?.id || null;
  const selectedRoom = propertyRooms.find(room => room.id === state.selectedRoomId) || null;
  const available = selectedProperty ? Math.max(0, selectedProperty.capacity - selectedProperty.occupied) : 0;
  const occupancy = selectedProperty?.capacity ? Math.min(100, Math.round((selectedProperty.occupied / selectedProperty.capacity) * 100)) : 0;
  const activeRates = selectedProperty?.rates.filter(rate => rate.enabled).length || 0;
  const statusLabel = selectedProperty?.archived
    ? "Archived"
    : selectedProperty?.active
      ? selectedProperty.published ? "Published" : "Private draft"
      : "Inactive";
  moduleContent.innerHTML = `
    <section class="property-workspace">
      <aside class="property-list-panel" aria-label="Properties">
        <div class="property-list-heading"><div><p class="eyebrow">PORTFOLIO</p><h2>Your properties</h2></div><span class="property-count-badge">${properties.length}</span></div>
        ${properties.length ? `<div class="property-list-filters property-filter-row">
          <label class="property-search-field"><span class="sr-only">Search properties</span><span>${iconMarkup("search", 16)}</span><input id="propertySearch" type="search" value="${escapeHtml(propertySearchQuery)}" placeholder="Find a property"></label>
          <label class="sr-only" for="propertyStatusFilter">Filter by property status</label><select id="propertyStatusFilter" aria-label="Filter by property status"><option value="all" ${propertyStatusFilter === "all" ? "selected" : ""}>All statuses</option><option value="active" ${propertyStatusFilter === "active" ? "selected" : ""}>Active</option><option value="inactive" ${propertyStatusFilter === "inactive" ? "selected" : ""}>Inactive</option><option value="archived" ${propertyStatusFilter === "archived" ? "selected" : ""}>Archived</option></select>
          <label class="sr-only" for="propertySelect">Select a property</label><select id="propertySelect" aria-label="Select a property" ${filteredProperties.length ? "" : "disabled"}>
            ${filteredProperties.length ? filteredProperties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedProperty?.id ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("") : `<option value=""></option>`}
          </select>
          <span class="property-search-count" id="propertySearchCount">${filteredProperties.length} matching · ${properties.length} total</span>
        </div>` : `<div class="property-list-empty">No properties yet.</div>`}
      </aside>
      ${selectedProperty ? `<section class="property-detail-panel" aria-labelledby="selectedPropertyName">
        <header class="property-detail-header">
          <div class="property-detail-title">
            <p class="eyebrow">PROPERTY DETAILS</p>
            <h2 id="selectedPropertyName">${escapeHtml(selectedProperty.name)}</h2>
            <p>${escapeHtml(selectedProperty.location)} · ${escapeHtml(selectedProperty.city)}</p>
          </div>
          <div class="property-detail-actions" aria-label="Property actions">
            ${selectedProperty.archived ? "" : `
              <button class="property-icon-action" type="button" data-property-settings="${escapeHtml(selectedProperty.id)}" aria-label="Edit ${escapeHtml(selectedProperty.name)}" title="Edit property">${iconMarkup("edit", 18)}</button>
              <button class="property-icon-action delete-action" type="button" data-property-delete="${escapeHtml(selectedProperty.id)}" aria-label="Delete ${escapeHtml(selectedProperty.name)}" title="Delete property">${iconMarkup("trash", 18)}</button>
            `}
          </div>
        </header>
        <div class="property-detail-status-row"><span class="status-pill ${selectedProperty.archived ? "inactive" : selectedProperty.active ? (selectedProperty.published ? "published" : "draft") : "inactive"}">${statusLabel}</span>${selectedProperty.archived ? "" : `<label class="property-active-select">Property status<select data-property-active="${escapeHtml(selectedProperty.id)}"><option value="true" ${selectedProperty.active?"selected":""}>Active</option><option value="false" ${!selectedProperty.active?"selected":""} ${selectedProperty.active&&selectedProperty.occupied?"disabled":""}>Inactive</option></select></label>`}<span>${activeRates} active ${activeRates === 1 ? "rate" : "rates"}</span></div>
        <p class="property-detail-description">${escapeHtml(selectedProperty.description || "No description has been added for this property yet.")}</p>
        <div class="property-detail-metrics">
          <article><span>${iconMarkup("bed", 18)}</span><strong>${selectedProperty.occupied} / ${selectedProperty.capacity}</strong><small>Beds occupied</small></article>
          <article><span>${iconMarkup("door", 18)}</span><strong>${available}</strong><small>Beds available</small></article>
          <article><span>${iconMarkup("chart", 18)}</span><strong>${occupancy}%</strong><small>Occupancy</small></article>
        </div>
        <div class="property-detail-occupancy"><div><span>Bed occupancy</span><strong>${occupancy}%</strong></div><div class="mini-progress"><span style="width:${occupancy}%"></span></div></div>
        ${selectedProperty.archived ? `<p class="admin-retention-note">Archived by a platform administrator. Historical records are retained and this property cannot be republished.</p>` : selectedProperty.active && selectedProperty.occupied ? `<p class="property-action-note">To deactivate this property, first end or transfer its ${selectedProperty.occupied} active ${selectedProperty.occupied === 1 ? "stay" : "stays"}.</p>` : ""}
      </section>` : `<section class="property-detail-panel property-detail-empty"><span class="property-empty-icon">${iconMarkup("building", 28)}</span><h2>Select a property</h2><p>Choose a property name to view its details and actions.</p></section>`}
      </section>
      ${selectedProperty && state.user?.role === "owner" ? `
        <section class="property-inventory-panel" aria-labelledby="roomInventoryTitle">
          <header class="property-inventory-heading">
            <div><p class="eyebrow">BED MANAGEMENT</p><h2 id="roomInventoryTitle">Rooms &amp; beds</h2>
            <p>Choose a room to see its bed-by-bed availability.</p></div>
            ${!selectedProperty.archived ? `<button class="button button-primary" type="button" data-room-form-toggle>${iconMarkup("plus", 15)} Add room</button>` : ""}
          </header>
          ${roomInventoryError ? `<div class="room-inventory-error" role="alert">${escapeHtml(roomInventoryError)} <button type="button" data-room-inventory-retry>Try again</button></div>` : ""}
          ${!roomInventoryError && propertyRooms.length ? `
            <div class="room-inventory-summary" aria-label="Room inventory summary">
              <div class="room-inventory-stats">
                <span class="room-inventory-stat">${iconMarkup("door", 15)}<strong>${propertyRooms.length}</strong> ${propertyRooms.length === 1 ? "room" : "rooms"}</span>
                <span class="room-inventory-stat">${iconMarkup("bed", 15)}<strong>${propertyRooms.reduce((total, room) => total + room.beds.filter(bed => bed.status === "occupied").length, 0)}</strong> occupied</span>
              </div>
              <div class="room-sharing-filterbar">
                <div class="room-sharing-filters" role="group" aria-label="Filter rooms by sharing">
                  <button type="button" class="room-sharing-filter ${state.roomSharingFilter === "all" ? "selected" : ""}" data-room-sharing-filter="all" aria-pressed="${state.roomSharingFilter === "all"}">All rooms <span>${propertyRooms.length}</span></button>
                  ${[...new Set(propertyRooms.map(room => room.beds.length).filter(count => count > 0))].sort((a, b) => a - b).map(count => {
                    const countOfRooms = propertyRooms.filter(room => room.beds.length === count).length;
                    return `<button type="button" class="room-sharing-filter ${state.roomSharingFilter === String(count) ? "selected" : ""}" data-room-sharing-filter="${count}" aria-pressed="${state.roomSharingFilter === String(count)}">${iconMarkup("bed", 14)} ${count} sharing <span>${countOfRooms}</span></button>`;
                  }).join("")}
                </div>
              </div>
            </div>
            <div class="room-inventory-layout">
              <nav class="room-selector" aria-label="Rooms">
                ${visibleRooms.map(room => `<button type="button" class="room-selector-item" data-room-select="${escapeHtml(room.id)}" aria-pressed="${room.id === selectedRoom?.id}">
                  <span>${iconMarkup("door", 17)}<strong>${escapeHtml(room.name)}</strong></span>
                  <small>${room.beds.length ? `${room.beds.length} sharing` : "No beds configured"} · ${room.beds.filter(bed => bed.status === "occupied").length} occupied</small>
                </button>`).join("")}
              </nav>
              ${selectedRoom ? `<div class="room-bed-panel">
                <header class="room-bed-heading">
                  <div><h3>${escapeHtml(selectedRoom.name)}</h3><p>${selectedRoom.beds.length ? `${selectedRoom.beds.length} sharing` : "No beds configured"}</p></div>
                  <div class="room-bed-actions">
                    ${!selectedProperty.archived ? `<button class="button button-secondary" type="button" data-bed-form-toggle>${iconMarkup("plus", 14)} Add beds</button><button class="property-icon-action delete-action" type="button" data-room-delete="${escapeHtml(selectedRoom.id)}" aria-label="Delete ${escapeHtml(selectedRoom.name)}" title="Delete room">${iconMarkup("trash", 17)}</button>` : ""}
                  </div>
                </header>
                <div class="bed-status-legend"><span><i class="available"></i> Available</span><span><i class="occupied"></i> Occupied</span><span><i class="reserved"></i> Reserved</span><span><i class="maintenance"></i> Maintenance</span></div>
                ${selectedRoom.beds.length ? `<div class="room-beds-grid">${[...selectedRoom.beds].sort((a, b) => ["occupied", "reserved", "available", "maintenance"].indexOf(a.status) - ["occupied", "reserved", "available", "maintenance"].indexOf(b.status)).map(bed => `<article class="room-bed-card bed-${bed.status}">
                  <svg class="bed-card-visual" viewBox="0 0 100 56" aria-hidden="true" focusable="false"><path d="M14 32V18c0-8 13-13 36-13s36 5 36 13v14" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="2"/><path d="M12 31h76v13H12z" fill="currentColor" fill-opacity=".22"/><rect x="18" y="21" width="27" height="12" rx="5" fill="currentColor" fill-opacity=".28"/><rect x="55" y="21" width="27" height="12" rx="5" fill="currentColor" fill-opacity=".28"/><path d="M10 44h80M14 44v8m72-8v8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="3"/></svg>
                  <div class="room-bed-card-top"><span class="room-bed-icon">${iconMarkup("bed", 20)}</span><strong>Bed ${escapeHtml(bed.label)}</strong><span class="bed-status-badge">${bed.status}</span></div>
                  ${bed.status === "occupied" ? `<p>${escapeHtml(bed.residentName || "Active resident")}</p>` : `<p>${bed.status === "available" ? "Ready for assignment" : bed.status === "reserved" ? "Held for an upcoming stay" : "Unavailable for maintenance"}</p>`}
                  ${bed.status !== "occupied" && !selectedProperty.archived ? `<div class="room-bed-card-actions"><label class="sr-only" for="bedStatus-${escapeHtml(bed.id)}">Change status for bed ${escapeHtml(bed.label)}</label><select id="bedStatus-${escapeHtml(bed.id)}" data-bed-status="${escapeHtml(bed.id)}" aria-label="Bed ${escapeHtml(bed.label)} status"><option value="available" ${bed.status === "available" ? "selected" : ""}>Available</option><option value="reserved" ${bed.status === "reserved" ? "selected" : ""}>Reserved</option><option value="maintenance" ${bed.status === "maintenance" ? "selected" : ""}>Maintenance</option></select><button type="button" class="icon-button" data-bed-delete="${escapeHtml(bed.id)}" aria-label="Remove bed ${escapeHtml(bed.label)}" title="Remove bed">${iconMarkup("trash", 15)}</button></div>` : ""}
                </article>`).join("")}</div>` : `<div class="room-inventory-empty">No beds configured for this room yet. Add bed labels to see availability here.</div>`}
              </div>` : ""}
            </div>
          ` : !roomInventoryError ? `<div class="room-inventory-empty room-inventory-empty-start"><span>${iconMarkup("door", 25)}</span><h3>Start with your first room</h3><p>Add rooms, then register their bed labels to manage availability at a glance.</p>${!selectedProperty.archived ? `<button class="button button-primary" type="button" data-room-form-toggle>${iconMarkup("plus", 15)} Add first room</button>` : ""}</div>` : ""}
          ${!selectedProperty.archived ? `
            <form class="inventory-inline-form" data-room-create-form hidden>
              <label>Room name<input name="name" required maxlength="40" placeholder="e.g. Room 101"></label>
              <button class="button button-primary" type="submit">Create room</button>
              <button class="button button-secondary" type="button" data-room-form-cancel>Cancel</button>
            </form>
            ${selectedRoom ? `<form class="inventory-inline-form" data-bed-create-form hidden>
              <label>Bed labels<input name="labels" required maxlength="500" placeholder="A, B, C"></label>
              <small>Separate labels with commas. Bed labels must be unique within this property room.</small>
              <button class="button button-primary" type="submit">Add beds</button>
              <button class="button button-secondary" type="button" data-bed-form-cancel>Cancel</button>
            </form>` : ""}
          ` : ""}
        </section>
      ` : ""}
      `;
  const propertySearch = moduleContent.querySelector("#propertySearch");
  const propertyStatus = moduleContent.querySelector("#propertyStatusFilter");
  const propertySelect = moduleContent.querySelector("#propertySelect");
  let propertyFilterTimer;
  const applyPropertyFilters = () => {
    clearTimeout(propertyFilterTimer);
    propertyFilterTimer = setTimeout(async () => {
      const searchValue = propertySearch.value;
      const selectionStart = propertySearch.selectionStart;
      const url = new URL(window.location.href);
      const search = searchValue.trim();
      if (search) url.searchParams.set("propertySearch", search);
      else url.searchParams.delete("propertySearch");
      if (propertyStatus.value !== "all") url.searchParams.set("propertyStatus", propertyStatus.value);
      else url.searchParams.delete("propertyStatus");
      url.searchParams.delete("property");
      history.replaceState({ page: state.page }, "", `${url.pathname}${url.search}${url.hash}`);
      state.selectedPropertyId = null;
      state.selectedRoomId = null;
      await renderPropertiesPage(moduleContent);
      const searchInput = moduleContent.querySelector("#propertySearch");
      searchInput?.focus();
      if (selectionStart !== null) searchInput?.setSelectionRange(selectionStart, selectionStart);
    }, propertySearch === document.activeElement ? 250 : 0);
  };
  propertySearch?.addEventListener("input", applyPropertyFilters);
  propertyStatus?.addEventListener("change", applyPropertyFilters);
  propertySelect?.addEventListener("change", async () => {
    state.selectedPropertyId = propertySelect.value || null;
    state.selectedRoomId = null;
    const url = new URL(window.location.href);
    if (state.selectedPropertyId) url.searchParams.set("property", state.selectedPropertyId);
    else url.searchParams.delete("property");
    history.replaceState({ page: state.page }, "", `${url.pathname}${url.search}${url.hash}`);
    await renderPropertiesPage(moduleContent);
    moduleContent.querySelector("#propertySelect")?.focus();
  });
  moduleContent.querySelectorAll("[data-property-settings]").forEach(button => button.addEventListener("click", () => {
    state.selectedPropertyId = button.dataset.propertySettings;
    setPage("Rates & notices");
  }));
  moduleContent.querySelectorAll("[data-property-toggle]").forEach(button => button.addEventListener("click", async () => {
    const property = properties.find(item => item.id === button.dataset.propertyToggle);
    if (!property) return;
    const active = button.dataset.nextActive === "true";
    if (!active && !(await confirmAction(`Deactivate ${property.name}? It will be unpublished. Existing business history will be retained.`, {
      title: "Deactivate property", confirmLabel: "Deactivate", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/properties/${encodeURIComponent(property.id)}`, { method: "PATCH", body: JSON.stringify({ active }) });
      property.active = active;
      if (!active) property.published = false;
      showToast(active ? "Property activated." : "Property deactivated and unpublished.", active ? "success" : "warning");
      await renderPropertiesPage(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-property-active]").forEach(select => select.addEventListener("change", async event => {
    const property = properties.find(item => item.id === event.currentTarget.dataset.propertyActive);
    if (!property) return;
    const active = event.currentTarget.value === "true";
    if (!active && property.occupied) {
      showToast("End or transfer active stays before deactivating this property.","error");
      event.currentTarget.value = "true";
      return;
    }
    try {
      await api(`/api/properties/${encodeURIComponent(property.id)}`,{method:"PATCH",body:JSON.stringify({active})});
      showToast(active?"Property activated.":"Property deactivated.");
      await renderPropertiesPage(moduleContent);
    } catch(error) { showToast(error.message,"error"); event.currentTarget.value=property.active?"true":"false"; }
  }));
  moduleContent.querySelectorAll("[data-property-delete]").forEach(button => button.addEventListener("click", async () => {
    const property = properties.find(item => item.id === button.dataset.propertyDelete);
    if (!property || !(await confirmAction(`Permanently delete ${property.name}? This is only allowed when it has no linked business records.`, {
      title: "Delete property", confirmLabel: "Delete property", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/properties/${encodeURIComponent(property.id)}`, { method: "DELETE", body: JSON.stringify({}) });
      state.properties = properties.filter(item => item.id !== property.id);
      state.selectedPropertyId = state.properties[0]?.id || null;
      showToast("Unused property deleted.", "success");
      await renderPropertiesPage(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
  moduleContent.querySelector("[data-room-inventory-retry]")?.addEventListener("click", () => {
    renderPropertiesPage(moduleContent).catch(error => showToast(error.message, "error"));
  });
  moduleContent.querySelectorAll("[data-room-select]").forEach(button => button.addEventListener("click", async () => {
    state.selectedRoomId = button.dataset.roomSelect;
    await renderPropertiesPage(moduleContent);
    moduleContent.querySelector(`[data-room-select="${CSS.escape(state.selectedRoomId)}"]`)?.focus();
  }));
  moduleContent.querySelectorAll("[data-room-sharing-filter]").forEach(button => button.addEventListener("click", async () => {
    state.roomSharingFilter = button.dataset.roomSharingFilter;
    await renderPropertiesPage(moduleContent);
    moduleContent.querySelector(`[data-room-sharing-filter="${CSS.escape(state.roomSharingFilter)}"]`)?.focus();
  }));
  moduleContent.querySelectorAll("[data-room-form-toggle]").forEach(button => button.addEventListener("click", () => {
    const form = moduleContent.querySelector("[data-room-create-form]");
    form.hidden = false;
    form.querySelector("input").focus();
  }));
  moduleContent.querySelector("[data-room-form-cancel]")?.addEventListener("click", () => {
    moduleContent.querySelector("[data-room-create-form]").hidden = true;
  });
  moduleContent.querySelector("[data-room-create-form]")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api(`/api/properties/${encodeURIComponent(selectedProperty.id)}/rooms`, {
        method: "POST",
        body: JSON.stringify({ name: form.elements.name.value.trim() })
      });
      state.selectedRoomId = null;
      await renderPropertiesPage(moduleContent);
      moduleContent.querySelector("[data-room-select][aria-pressed='true']")?.focus();
      showToast("Room created.", "success");
    } catch (error) {
      showToast(error.message, "error");
      submit.disabled = false;
    }
  });
  moduleContent.querySelector("[data-bed-form-toggle]")?.addEventListener("click", () => {
    const form = moduleContent.querySelector("[data-bed-create-form]");
    form.hidden = false;
    form.querySelector("input").focus();
  });
  moduleContent.querySelector("[data-bed-form-cancel]")?.addEventListener("click", () => {
    moduleContent.querySelector("[data-bed-create-form]").hidden = true;
  });
  moduleContent.querySelector("[data-bed-create-form]")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const labels = form.elements.labels.value.split(",").map(label => label.trim()).filter(Boolean);
    submit.disabled = true;
    try {
      await api(`/api/properties/${encodeURIComponent(selectedProperty.id)}/rooms/${encodeURIComponent(selectedRoom.id)}/beds`, {
        method: "POST",
        body: JSON.stringify({ beds: labels })
      });
      await renderPropertiesPage(moduleContent);
      showToast(`${labels.length} ${labels.length === 1 ? "bed" : "beds"} added.`, "success");
    } catch (error) {
      showToast(error.message, "error");
      submit.disabled = false;
    }
  });
  moduleContent.querySelectorAll("[data-bed-status]").forEach(select => select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      await api(`/api/property-beds/${encodeURIComponent(select.dataset.bedStatus)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: select.value })
      });
      await renderPropertiesPage(moduleContent);
      showToast("Bed status updated.", "success");
    } catch (error) {
      showToast(error.message, "error");
      select.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-bed-delete]").forEach(button => button.addEventListener("click", async () => {
    if (!(await confirmAction("Remove this bed from the room? Beds with stay history cannot be removed.", {
      title: "Remove bed", confirmLabel: "Remove bed", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/property-beds/${encodeURIComponent(button.dataset.bedDelete)}`, { method: "DELETE", body: JSON.stringify({}) });
      await renderPropertiesPage(moduleContent);
      showToast("Bed removed.", "success");
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
  moduleContent.querySelectorAll("[data-room-delete]").forEach(button => button.addEventListener("click", async () => {
    if (!(await confirmAction(`Delete ${selectedRoom.name} and its bed inventory? Rooms with stay history cannot be deleted.`, {
      title: "Delete room", confirmLabel: "Delete room", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/property-rooms/${encodeURIComponent(button.dataset.roomDelete)}`, { method: "DELETE", body: JSON.stringify({}) });
      state.selectedRoomId = null;
      await renderPropertiesPage(moduleContent);
      showToast("Room deleted.", "success");
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
}

async function renderResidentsPage(moduleContent) {
  const residents = await api("/api/residents");
  state.residents = residents;
  const reportingMonth = state.dashboard?.filters?.month || new Date().toISOString().slice(0, 7);
  const activeResidents = residents.filter(resident => resident.status === "active");
  const endedResidents = residents.length - activeResidents.length;
  const dueThisMonth = activeResidents.filter(resident => resident.nextDueDate?.slice(0, 7) === reportingMonth).length;
  const reportingMonthLabel = new Date(`${reportingMonth}-01T12:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  moduleContent.innerHTML = residents.length ? `
    <section class="resident-workspace">
      <div class="resident-summary-grid" aria-label="Resident stay overview">
        <article class="resident-summary-card resident-summary-total"><span class="resident-summary-icon">${iconMarkup("users", 17)}</span><span class="resident-summary-copy"><small>Total residents</small><strong>${residents.length}</strong></span></article>
        <article class="resident-summary-card resident-summary-active"><span class="resident-summary-icon">${iconMarkup("bed", 17)}</span><span class="resident-summary-copy"><small>Active stays</small><strong>${activeResidents.length}</strong></span></article>
        <article class="resident-summary-card resident-summary-due"><span class="resident-summary-icon">${iconMarkup("calendar", 17)}</span><span class="resident-summary-copy"><small>Due in ${escapeHtml(reportingMonthLabel)}</small><strong>${dueThisMonth}</strong></span></article>
        <article class="resident-summary-card resident-summary-ended"><span class="resident-summary-icon">${iconMarkup("clock", 17)}</span><span class="resident-summary-copy"><small>Past stays</small><strong>${endedResidents}</strong></span></article>
      </div>
      <section class="setup-panel resident-directory-panel">
        <div class="setup-panel-heading"><div><h2>Resident directory</h2><p>Keep resident details, room assignments and stay dates close at hand.</p></div><span class="resident-period-badge">${iconMarkup("calendar", 14)} ${escapeHtml(reportingMonthLabel)}</span></div>
        <div class="resident-filter-panel">
          <div class="listing-toolbar resident-filter-toolbar"><label>Search residents<input id="residentSearch" type="search" placeholder="Name, phone, property or room"></label><label>Property<select id="residentPropertyFilter"><option value="all">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("")}</select></label><label>Status<select id="residentStatusFilter"><option value="all">All stays</option><option value="active">Active</option><option value="ended">Ended</option></select></label></div>
          <div class="resident-results-meta"><span id="residentSearchCount" aria-live="polite"></span></div>
        </div>
        <div class="lead-table-wrap responsive-table resident-table-wrap" role="region" aria-label="Resident stay records" tabindex="0"><table class="lead-table resident-table"><thead><tr><th>RESIDENT</th><th>PROPERTY</th><th>ROOM / BED</th><th>PLAN &amp; RENT</th><th>START DATE</th><th>NEXT DUE</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${residents.map(resident => {
        const property = state.properties.find(item => item.id === resident.propertyId);
        const plan = property?.rates.find(rate => rate.id === resident.planId);
        const residentStatusLabel = resident.status.replaceAll("_", " ").replace(/\b\w/g, character => character.toUpperCase());
        return `<tr data-listing-search="${escapeHtml(`${resident.resident.name} ${resident.resident.phone || ""} ${resident.property} ${resident.room} ${resident.bed}`)}" data-resident-search="${escapeHtml(`${resident.resident.name} ${resident.resident.phone || ""} ${resident.property} ${resident.room} ${resident.bed}`)}" data-resident-property="${escapeHtml(resident.propertyId)}" data-resident-status="${escapeHtml(resident.status)}"><td><span class="lead-person"><span class="lead-initials">${escapeHtml(resident.resident.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span><span><strong>${escapeHtml(resident.resident.name)}</strong><small>${escapeHtml(resident.resident.phone || "No phone recorded")}</small></span></span></td><td><span class="resident-detail-cell">${iconMarkup("building", 14)}<span>${escapeHtml(resident.property)}</span></span></td><td><span class="resident-detail-cell">${iconMarkup("bed", 14)}<span>${escapeHtml(resident.room)} · ${escapeHtml(resident.bed)}</span></span></td><td><span class="resident-plan-cell"><span>${escapeHtml(plan ? rateLabel(plan) : "Rate unavailable")}</span><strong>${money(resident.contractedPrice)}</strong></span></td><td><span class="resident-date-cell">${iconMarkup("calendar", 14)}<span>${escapeHtml(validDateForDisplay(resident.startDate))}</span></span></td><td><span class="resident-date-cell">${iconMarkup("calendar", 14)}<span>${escapeHtml(validDateForDisplay(resident.nextDueDate))}</span></span></td><td><span class="status-pill ${escapeHtml(statusClass(resident.status))}">${escapeHtml(residentStatusLabel)}</span></td><td><div class="staff-row-actions resident-row-actions">${resident.status === "active" ? `<button class="button button-secondary" type="button" data-stay-edit="${escapeHtml(resident.id)}" aria-label="Edit stay for ${escapeHtml(resident.resident.name)}" title="Edit stay">${iconMarkup("edit", 16)}</button><button class="button button-danger" type="button" data-stay-end="${escapeHtml(resident.id)}" aria-label="End stay for ${escapeHtml(resident.resident.name)}" title="End stay">${iconMarkup("logout", 16)}</button>` : `<span class="muted-text">History retained</span>`}</div></td></tr>`;
      }).join("")}</tbody></table></div>
        <nav id="residentPagination" class="finance-pagination" aria-label="Resident pages"></nav>
      </section>
    </section>` : `<section class="resident-zero-state"><span class="resident-zero-icon">${iconMarkup("users", 24)}</span><div><h2>Your resident list is ready to grow</h2><p>Approved stay requests will appear here as residents move in. You can review incoming requests from Bookings &amp; leads.</p></div><button class="button button-secondary" type="button" data-page="Bookings &amp; leads">Review stay requests ${iconMarkup("arrow-right", 14)}</button></section>`;
  if (residents.length) bindListingControls({
    container: moduleContent,
    rowSelector: "tbody tr[data-listing-search]",
    searchSelector: "#residentSearch",
    searchParam: "residentSearch",
    pageParam: "residentPage",
    paginationSelector: "#residentPagination",
    countSelector: "#residentSearchCount",
    pageSize: 10,
    filters: [
      { selector: "#residentPropertyFilter", param: "residentProperty", datasetKey: "residentProperty", defaultValue: "all" },
      { selector: "#residentStatusFilter", param: "residentStatus", datasetKey: "residentStatus", defaultValue: "all" }
    ]
  });
  moduleContent.querySelectorAll("[data-stay-edit]").forEach(button => button.addEventListener("click", () => {
    const stay = residents.find(item => item.id === button.dataset.stayEdit);
    if (!stay) return;
    const form = document.getElementById("residentStayEditForm");
    const property = state.properties.find(item => item.id === stay.propertyId);
    form.dataset.stayId = stay.id;
    form.elements.name.value = stay.resident.name;
    form.elements.phone.value = stay.resident.phone || "";
    form.elements.room.value = stay.room;
    form.elements.bed.value = stay.bed;
    form.elements.planId.innerHTML = (property?.rates || []).map(rate => `<option value="${escapeHtml(rate.id)}" ${rate.id === stay.planId ? "selected" : ""}>${escapeHtml(rateLabel(rate))}</option>`).join("");
    form.elements.contractedPrice.value = stay.contractedPrice;
    form.elements.startDate.value = stay.startDate;
    form.elements.nextDueDate.value = stay.nextDueDate;
    document.getElementById("residentStayEditDialog").showModal();
  }));
  moduleContent.querySelectorAll("[data-stay-end]").forEach(button => button.addEventListener("click", async () => {
    const stay = residents.find(item => item.id === button.dataset.stayEnd);
    if (!stay || !(await confirmAction(`End ${stay.resident.name}'s stay? The stay and its payment history will remain in your records.`, {
      title: "Vacate resident", confirmLabel: "End stay", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/residents/${encodeURIComponent(stay.id)}/end`, { method: "POST", body: JSON.stringify({}) });
      [state.properties, state.dashboard] = await Promise.all([api("/api/properties"), api("/api/dashboard")]);
      configureWorkspace();
      showToast("Stay ended. Historical records were retained.", "success");
      await renderResidentsPage(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
}

async function renderPayments(moduleContent) {
  const [finance, residents] = await Promise.all([api("/api/finance"), api("/api/residents")]);
  state.finance = finance;
  state.residents = residents;
  const activeStays = residents.filter(resident => resident.status === "active");
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);
  const tenantNames = [...new Set(finance.payments.map(payment => payment.resident))].sort((a, b) => a.localeCompare(b));
  const pageSize = 20;
  let page = 1;
  const rentPayments = finance.payments.filter(payment => payment.type === "rent");
  const paymentMonth = payment => payment.billingPeriod || String(payment.date).slice(0, 7);
  const rentPaidFor = (stayId, month) => rentPayments
    .filter(payment => payment.stayId === stayId && payment.status.toLowerCase() === "paid" && paymentMonth(payment) === month)
    .reduce((total, payment) => total + payment.amount, 0);
  const rentForStay = (stay, month) => {
    const paid = rentPaidFor(stay.id, month);
    const dueInMonth = String(stay.nextDueDate).slice(0, 7) === month;
    const outstanding = dueInMonth ? Math.max(0, Number(stay.contractedPrice) - paid) : 0;
    const status = paid >= Number(stay.contractedPrice) && paid > 0
      ? "Paid"
      : dueInMonth ? (stay.nextDueDate < today ? "Overdue" : "Pending") : "Not due";
    return { paid, outstanding, dueInMonth, status };
  };
  const rentReport = month => {
    const due = activeStays.map(stay => ({ stay, rent: rentForStay(stay, month) })).filter(item => item.rent.dueInMonth);
    const overdue = due.filter(item => item.rent.status === "Overdue").reduce((total, item) => total + item.rent.outstanding, 0);
    const pending = due.filter(item => item.rent.status !== "Overdue").reduce((total, item) => total + item.rent.outstanding, 0);
    const collected = rentPayments.filter(payment => payment.status.toLowerCase() === "paid" && paymentMonth(payment) === month)
      .reduce((total, payment) => total + payment.amount, 0);
    const paidCount = rentPayments.filter(payment => payment.status.toLowerCase() === "paid" && paymentMonth(payment) === month).length;
    const pendingCount = rentPayments.filter(payment => payment.status.toLowerCase() === "pending" && paymentMonth(payment) === month).length;
    return { collected, pending, overdue, paidCount, pendingCount };
  };
  const initialRentReport = rentReport(currentMonth);
  const allTimeRentCollected = rentPayments.filter(payment => payment.status.toLowerCase() === "paid")
    .reduce((total, payment) => total + payment.amount, 0);
  moduleContent.innerHTML = `
    <section class="finance-workspace">
      <div class="ticket-metrics finance-metrics">
        <article><span>Total rent collected</span><strong>${money(allTimeRentCollected)}</strong><small>All successful rent payments</small></article>
        <article><span>Rent collected this month</span><strong id="rentCollectedMetric">${money(initialRentReport.collected)}</strong><small id="rentPaidCount">0 successful payments</small></article>
        <article><span>Pending rent</span><strong id="rentPendingMetric">${money(initialRentReport.pending)}</strong><small>Not yet overdue</small></article>
        <article><span>Overdue rent</span><strong id="rentOverdueMetric">${money(initialRentReport.overdue)}</strong><small>Past the due date</small></article>
        <article><span>Successful payments · rent</span><strong id="rentSuccessfulCount">${initialRentReport.paidCount}</strong><small>Selected month</small></article>
        <article><span>Pending rent payments</span><strong id="rentPendingCount">${initialRentReport.pendingCount}</strong><small>Awaiting confirmation</small></article>
        <article><span>Failed transactions</span><strong>${finance.summary.failedPaymentCount}</strong></article>
        <article><span>Expenses this month</span><strong>${money(finance.summary.expensesThisMonth)}</strong></article>
      </div>
      <section class="setup-panel rent-tracking-panel">
        <div class="setup-panel-heading"><div><h2>Rent tracking &amp; monthly report</h2><p>Review rent collection, outstanding balances and tenant due dates by month.</p></div><label class="rent-month-control">Reporting month<input id="rentMonthFilter" type="month" value="${currentMonth}"></label></div>
        <div class="rent-report-summary" aria-live="polite">
          <article><span>Collected</span><strong id="rentReportCollected">${money(initialRentReport.collected)}</strong></article>
          <article><span>Pending</span><strong id="rentReportPending">${money(initialRentReport.pending)}</strong></article>
          <article><span>Overdue</span><strong id="rentReportOverdue">${money(initialRentReport.overdue)}</strong></article>
        </div>
        <div class="rent-section-heading"><div><h3>Tenant-wise rent status</h3><p>Due date, contracted rent and balance for each active stay.</p></div></div>
        <div class="rent-tenant-filters">
          <label>Search tenants<input id="rentTenantSearch" type="search" placeholder="Name, property or room"></label>
          <label>Payment status<select id="rentTenantStatus"><option value="">All statuses</option><option>Paid</option><option>Pending</option><option>Overdue</option><option>Not due</option></select></label>
        </div>
        <div class="lead-table-wrap responsive-table rent-table-wrap" role="region" aria-label="Tenant rent tracking" tabindex="0"><table class="lead-table rent-tenant-table"><thead><tr><th>TENANT</th><th>PROPERTY</th><th>ROOM</th><th>MONTHLY RENT</th><th>STATUS</th><th>DUE DATE</th><th>OUTSTANDING</th></tr></thead><tbody id="rentTenantRows"></tbody></table></div>
        <div class="overdue-rent-section"><div class="rent-section-heading"><div><h3>Overdue tenants</h3><p>Past-due rent balances requiring follow-up.</p></div><span class="overdue-count" id="overdueTenantCount">0 tenants</span></div><div id="overdueTenantList" class="overdue-tenant-list"></div></div>
      </section>
      <div class="setup-columns finance-forms">
        <section class="setup-panel">
          <div class="setup-panel-heading"><div><h2>Record a resident payment</h2><p>Manually record rent, deposits or another transaction.</p></div><span class="setup-icon">${iconMarkup("wallet", 16)}</span></div>
          ${activeStays.length ? `<form id="recordPaymentForm" class="settings-form">
            <label>Resident stay<select name="stayId" required>${activeStays.map(stay => `<option value="${escapeHtml(stay.id)}">${escapeHtml(stay.resident.name)} · ${escapeHtml(stay.property)} · Room ${escapeHtml(stay.room)}</option>`).join("")}</select></label>
            <label>Payment type<select name="type"><option value="rent">Rent</option><option value="deposit">Deposit</option><option value="other">Other</option></select></label>
            <label>Amount<input name="amount" type="number" min="1" max="100000000" required></label>
            <label>Payment date<input name="date" type="date" value="${today}" required></label>
            <label>Status<select name="status"><option value="Paid">Paid</option><option value="Pending">Pending</option></select></label>
            <label>Payment method<select name="paymentMethod"><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="card">Card</option><option value="other">Other</option></select></label>
            <label>Reference / note<input name="label" maxlength="100" placeholder="Optional receipt or reference"></label>
            <button class="button button-primary" type="submit">Save payment</button>
          </form>` : `<div class="empty-state">Add an approved resident stay before recording payments.</div>`}
        </section>
        <section class="setup-panel">
          <div class="setup-panel-heading"><div><h2>Record a property expense</h2><p>Keep operating costs linked to a property.</p></div><span class="setup-icon">−</span></div>
          ${state.properties.length ? `<form id="recordExpenseForm" class="settings-form">
            <label>Property<select name="propertyId" required>${state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("")}</select></label>
            <label>Category<input name="category" required maxlength="60" placeholder="Utilities, repairs, meals…"></label>
            <label>Description<input name="description" required maxlength="500"></label>
            <label>Amount<input name="amount" type="number" min="1" max="100000000" required></label>
            <label>Expense date<input name="date" type="date" value="${today}" required></label>
            <button class="button button-primary" type="submit">Save expense</button>
          </form>` : `<div class="empty-state">Add a PG property before recording an expense.</div>`}
        </section>
      </div>
      <section class="setup-panel">
        <div class="setup-panel-heading"><div><h2>Payment records</h2><p>Search transactions, review statuses and access completed receipts. DEMO payments are simulated only.</p></div></div>
        <div class="finance-filter-grid">
          <label>Search<input id="paymentSearch" type="search" placeholder="Reference, resident or property"></label>
          <label>Resident<select id="paymentTenantFilter"><option value="">All residents</option>${tenantNames.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}</select></label>
          <label>Property<select id="paymentPropertyFilter"><option value="">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.name)}">${escapeHtml(property.name)}</option>`).join("")}</select></label>
          <label>Status<select id="paymentStatusFilter"><option value="">All statuses</option><option>Paid</option><option>Pending</option><option>Failed</option><option>Cancelled</option></select></label>
          <label>From date<input id="paymentFromFilter" type="date"></label>
          <label>To date<input id="paymentToFilter" type="date"></label>
          <label>Payment month<input id="paymentMonthFilter" type="month"></label>
        </div>
        <p id="paymentFilterCount" class="finance-filter-count"></p>
        <div class="lead-table-wrap responsive-table" role="region" aria-label="Payment records" tabindex="0"><table class="lead-table payment-table"><thead><tr><th>PAYMENT DATE</th><th>RESIDENT</th><th>PROPERTY / ROOM</th><th>TYPE</th><th>TRANSACTION ID / REFERENCE</th><th>METHOD</th><th>AMOUNT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody id="paymentRows"></tbody></table></div>
        <div id="paymentPagination" class="finance-pagination"></div>
        <p class="service-desk-note">Completed DEMO records are immutable. Corrections to owner-recorded manual entries require a reason and are added to the audit history.</p>
      </section>
      <section class="setup-panel">
        <div class="setup-panel-heading"><div><h2>Property collections this month</h2><p>Paid transactions grouped by property using recorded payment dates.</p></div></div>
        <div class="finance-property-collections">${state.properties.map(property => {
          const collected = finance.payments
            .filter(payment => payment.propertyId === property.id && payment.status.toLowerCase() === "paid" && payment.date.slice(0, 7) === currentMonth)
            .reduce((total, payment) => total + payment.amount, 0);
          return `<article><span>${escapeHtml(property.name)}</span><strong>${money(collected)}</strong></article>`;
        }).join("") || `<p class="empty-inline">No properties are available.</p>`}</div>
      </section>
      <section class="setup-panel">
        <div class="setup-panel-heading"><div><h2>Property expenses</h2><p>Expenses recorded for your organization.</p></div></div>
        ${finance.expenses.length ? `<div class="lead-table-wrap responsive-table" role="region" aria-label="Expense records" tabindex="0"><table class="lead-table expense-table"><thead><tr><th>DATE</th><th>PROPERTY</th><th>CATEGORY</th><th>DESCRIPTION</th><th>AMOUNT</th><th>ACTIONS</th></tr></thead><tbody>${finance.expenses.map(expense => `<tr><td>${escapeHtml(validDateForDisplay(expense.date))}</td><td>${escapeHtml(expense.property)}</td><td>${escapeHtml(expense.category)}</td><td>${escapeHtml(expense.description)}</td><td>${money(expense.amount)}</td><td><button class="button button-secondary" type="button" data-expense-edit="${escapeHtml(expense.id)}">Correct record</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No expenses have been recorded yet.</div>`}
        <p class="service-desk-note">Expense history is retained; corrections update the existing record and cannot be deleted.</p>
      </section>
      <dialog class="modal payment-detail-dialog" id="paymentDetailDialog">
        <form method="dialog" class="modal-close-form"><button class="modal-close" aria-label="Close dialog">${iconMarkup("close", 16)}</button></form>
        <p class="eyebrow">PAYMENT RECORD</p><h2>Transaction details</h2><div id="paymentDetailContent"></div>
        <div class="form-actions"><button type="button" class="button button-secondary" id="closePaymentDetail">Close</button></div>
      </dialog>
    </section>`;

  function renderRentTracking() {
    const month = moduleContent.querySelector("#rentMonthFilter").value || currentMonth;
    const report = rentReport(month);
    moduleContent.querySelector("#rentCollectedMetric").textContent = money(report.collected);
    moduleContent.querySelector("#rentPaidCount").textContent = `${report.paidCount} successful payment${report.paidCount === 1 ? "" : "s"}`;
    moduleContent.querySelector("#rentPendingMetric").textContent = money(report.pending);
    moduleContent.querySelector("#rentOverdueMetric").textContent = money(report.overdue);
    moduleContent.querySelector("#rentSuccessfulCount").textContent = String(report.paidCount);
    moduleContent.querySelector("#rentPendingCount").textContent = String(report.pendingCount);
    moduleContent.querySelector("#rentReportCollected").textContent = money(report.collected);
    moduleContent.querySelector("#rentReportPending").textContent = money(report.pending);
    moduleContent.querySelector("#rentReportOverdue").textContent = money(report.overdue);
    const query = moduleContent.querySelector("#rentTenantSearch").value.trim().toLowerCase();
    const status = moduleContent.querySelector("#rentTenantStatus").value;
    const tenants = activeStays.map(stay => ({ stay, rent: rentForStay(stay, month) }))
      .filter(({ stay, rent }) => {
        const searchable = `${stay.resident.name} ${stay.property} ${stay.room} ${stay.bed}`.toLowerCase();
        return (!query || searchable.includes(query)) && (!status || rent.status === status);
      });
    moduleContent.querySelector("#rentTenantRows").innerHTML = tenants.length
      ? tenants.map(({ stay, rent }) => `<tr>
          <td><strong>${escapeHtml(stay.resident.name)}</strong></td>
          <td>${escapeHtml(stay.property)}</td>
          <td>${escapeHtml(stay.room)}${stay.bed ? `<small>Bed ${escapeHtml(stay.bed)}</small>` : ""}</td>
          <td>${money(stay.contractedPrice)}</td>
          <td><span class="status-pill ${escapeHtml(statusClass(rent.status))}">${escapeHtml(rent.status)}</span></td>
          <td>${escapeHtml(validDateForDisplay(stay.nextDueDate))}</td>
          <td>${rent.outstanding ? money(rent.outstanding) : "—"}</td>
        </tr>`).join("")
      : `<tr><td colspan="7"><div class="empty-state">No tenants match these filters.</div></td></tr>`;
    const overdueTenants = activeStays.map(stay => ({ stay, rent: rentForStay(stay, month) }))
      .filter(({ rent }) => rent.status === "Overdue");
    moduleContent.querySelector("#overdueTenantCount").textContent = `${overdueTenants.length} ${overdueTenants.length === 1 ? "tenant" : "tenants"}`;
    moduleContent.querySelector("#overdueTenantList").innerHTML = overdueTenants.length
      ? overdueTenants.map(({ stay, rent }) => `<article><div><strong>${escapeHtml(stay.resident.name)}</strong><small>${escapeHtml(stay.property)} · Room ${escapeHtml(stay.room)} · Due ${escapeHtml(validDateForDisplay(stay.nextDueDate))}</small></div><strong>${money(rent.outstanding)}</strong></article>`).join("")
      : `<p class="empty-inline">No overdue rent for this month.</p>`;
  }
  renderRentTracking();
  moduleContent.querySelector("#rentMonthFilter").addEventListener("input", renderRentTracking);
  moduleContent.querySelector("#rentMonthFilter").addEventListener("change", renderRentTracking);
  moduleContent.querySelector("#rentTenantSearch").addEventListener("input", renderRentTracking);
  moduleContent.querySelector("#rentTenantStatus").addEventListener("change", renderRentTracking);

  const paymentRows = moduleContent.querySelector("#paymentRows");
  function filteredPayments() {
    const query = moduleContent.querySelector("#paymentSearch").value.trim().toLowerCase();
    const resident = moduleContent.querySelector("#paymentTenantFilter").value;
    const property = moduleContent.querySelector("#paymentPropertyFilter").value;
    const status = moduleContent.querySelector("#paymentStatusFilter").value.toLowerCase();
    const from = moduleContent.querySelector("#paymentFromFilter").value;
    const to = moduleContent.querySelector("#paymentToFilter").value;
    const month = moduleContent.querySelector("#paymentMonthFilter").value;
    return finance.payments.filter(payment => {
      const searchable = `${payment.transactionReference || ""} ${payment.label} ${payment.resident} ${payment.property} ${payment.room}`.toLowerCase();
      return (!query || searchable.includes(query)) &&
        (!resident || payment.resident === resident) &&
        (!property || payment.property === property) &&
        (!status || payment.status.toLowerCase() === status) &&
        (!from || payment.date >= from) &&
        (!to || payment.date <= to) &&
        (!month || paymentMonth(payment) === month);
    });
  }
  function renderPaymentRows() {
    const matches = filteredPayments();
    const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
    page = Math.min(page, pageCount);
    const visible = matches.slice((page - 1) * pageSize, page * pageSize);
    moduleContent.querySelector("#paymentFilterCount").textContent = `${matches.length} transaction${matches.length === 1 ? "" : "s"} found`;
    paymentRows.innerHTML = visible.length ? visible.map(payment => `<tr>
      <td>${escapeHtml(validDateForDisplay(payment.date))}</td>
      <td>${escapeHtml(payment.resident)}</td>
      <td>${escapeHtml(payment.property)} · ${escapeHtml(payment.room)}</td>
      <td>${escapeHtml(payment.type)}</td>
      <td>${escapeHtml(payment.transactionReference || payment.label)}${payment.transactionReference && payment.label ? `<small>${escapeHtml(payment.label)}</small>` : ""}${payment.isDemo ? `<small class="demo-tag">DEMO / simulated</small>` : ""}</td>
      <td>${escapeHtml(payment.paymentMethod || "manual")}</td>
      <td>${money(payment.amount)}</td>
      <td><span class="status-pill ${escapeHtml(statusClass(payment.status))}">${escapeHtml(payment.status)}</span></td>
      <td class="payment-actions"><button class="button button-secondary" type="button" data-payment-details="${escapeHtml(payment.id)}">Details</button>
        ${payment.status.toLowerCase() === "paid" ? `<a class="button button-secondary" href="/api/owner/payments/${encodeURIComponent(payment.id)}/receipt.pdf" download>Receipt</a>` : ""}
        ${!payment.isDemo ? `<button class="button button-secondary" type="button" data-payment-edit="${escapeHtml(payment.id)}">Correct</button>` : ""}
      </td>
    </tr>`).join("") : finance.payments.length ? "" : `<tr><td colspan="9"><div class="empty-state">No payments have been recorded yet.</div></td></tr>`;
    moduleContent.querySelector("#paymentPagination").innerHTML = matches.length > pageSize
      ? `<span>Page ${page} of ${pageCount}</span><button type="button" class="button button-secondary" data-finance-page="${page - 1}" ${page === 1 ? "disabled" : ""}>Previous</button><button type="button" class="button button-secondary" data-finance-page="${page + 1}" ${page === pageCount ? "disabled" : ""}>Next</button>`
      : "";
  }
  renderPaymentRows();
  moduleContent.querySelector(".finance-filter-grid").addEventListener("input", () => { page = 1; renderPaymentRows(); });
  moduleContent.querySelector(".finance-filter-grid").addEventListener("change", () => { page = 1; renderPaymentRows(); });
  moduleContent.querySelector("#paymentPagination").addEventListener("click", event => {
    const button = event.target.closest("[data-finance-page]");
    if (!button || button.disabled) return;
    page = Number(button.dataset.financePage);
    renderPaymentRows();
  });

  const paymentForm = moduleContent.querySelector("#recordPaymentForm");
  if (paymentForm) paymentForm.addEventListener("submit", async event => {
    event.preventDefault();
    const releaseSubmit = beginFormSubmit(paymentForm, "Saving payment…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(paymentForm).entries());
    body.amount = Number(body.amount);
    try {
      await api(`/api/stays/${encodeURIComponent(body.stayId)}/payments`, { method: "POST", body: JSON.stringify(body) });
      showToast("Payment recorded.");
      await renderPayments(moduleContent);
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  });
  const expenseForm = moduleContent.querySelector("#recordExpenseForm");
  if (expenseForm) expenseForm.addEventListener("submit", async event => {
    event.preventDefault();
    const releaseSubmit = beginFormSubmit(expenseForm, "Saving expense…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(expenseForm).entries());
    body.amount = Number(body.amount);
    try {
      await api("/api/expenses", { method: "POST", body: JSON.stringify(body) });
      showToast("Expense recorded.");
      await renderPayments(moduleContent);
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  });
  moduleContent.addEventListener("click", async event => {
    const editButton = event.target.closest("[data-payment-edit]");
    if (editButton) {
      const payment = finance.payments.find(item => item.id === editButton.dataset.paymentEdit);
      if (!payment || payment.isDemo) return;
      const form = document.getElementById("paymentEditForm");
      form.reset();
      form.dataset.paymentId = payment.id;
      form.elements.label.value = payment.label;
      form.elements.date.value = payment.date;
      form.elements.amount.value = payment.amount;
      form.elements.status.value = payment.status;
      form.elements.type.value = payment.type;
      document.getElementById("paymentEditDialog").showModal();
      return;
    }
    const detailButton = event.target.closest("[data-payment-details]");
    if (!detailButton) return;
    try {
      const detail = await api(`/api/owner/payments/${encodeURIComponent(detailButton.dataset.paymentDetails)}`);
      const payment = detail.payment;
      moduleContent.querySelector("#paymentDetailContent").innerHTML = `
        <dl class="payment-detail-list">
          <div><dt>Resident</dt><dd>${escapeHtml(detail.resident.name)}</dd></div>
          <div><dt>Property / room / bed</dt><dd>${escapeHtml(detail.property.name)} · ${escapeHtml(detail.stay.room)} · ${escapeHtml(detail.stay.bed)}</dd></div>
          <div><dt>Amount / status</dt><dd>${money(payment.amount)} · ${escapeHtml(payment.status)}</dd></div>
          <div><dt>Type / method</dt><dd>${escapeHtml(payment.type)} · ${escapeHtml(payment.paymentMethod)}</dd></div>
          <div><dt>Date / billing period</dt><dd>${escapeHtml(validDateForDisplay(payment.date))} · ${escapeHtml(payment.billingPeriod || "Not associated")}</dd></div>
          <div><dt>Transaction reference</dt><dd>${escapeHtml(payment.transactionReference || "Legacy owner-recorded payment")}</dd></div>
          ${payment.gatewayReference ? `<div><dt>Gateway reference</dt><dd>${escapeHtml(payment.gatewayReference)}</dd></div>` : ""}
          ${payment.failureReason ? `<div><dt>Failure detail</dt><dd>${escapeHtml(payment.failureReason)}</dd></div>` : ""}
          ${payment.isDemo ? `<div class="payment-demo-callout"><dt>DEMO transaction</dt><dd>Simulated locally. No money was transferred. Completed demo transactions cannot be edited.</dd></div>` : ""}
        </dl>
        ${payment.status.toLowerCase() === "paid" ? `<a class="button button-primary" href="/api/owner/payments/${encodeURIComponent(payment.id)}/receipt.pdf" download>Download receipt PDF</a>` : ""}
        <section class="payment-audit-list"><h3>Correction audit</h3>${detail.auditHistory.length ? detail.auditHistory.map(audit => `<article><strong>${escapeHtml(audit.reason)}</strong><small>${escapeHtml(audit.changedBy)} · ${escapeHtml(validDateForDisplay(audit.createdAt))}</small><p>${money(audit.oldAmount)} / ${escapeHtml(audit.oldStatus)} → ${money(audit.newAmount)} / ${escapeHtml(audit.newStatus)}</p></article>`).join("") : `<p class="empty-inline">No corrections recorded.</p>`}</section>`;
      moduleContent.querySelector("#paymentDetailDialog").showModal();
    } catch (error) {
      showToast(error.message, "error");
    }
  });
  moduleContent.querySelector("#closePaymentDetail").addEventListener("click", () => moduleContent.querySelector("#paymentDetailDialog").close());
  moduleContent.querySelectorAll("[data-expense-edit]").forEach(button => button.addEventListener("click", () => {
    const expense = finance.expenses.find(item => item.id === button.dataset.expenseEdit);
    if (!expense) return;
    const form = document.getElementById("expenseEditForm");
    form.dataset.expenseId = expense.id;
    form.elements.propertyId.innerHTML = state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === expense.propertyId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("");
    form.elements.category.value = expense.category;
    form.elements.description.value = expense.description;
    form.elements.amount.value = expense.amount;
    form.elements.date.value = expense.date;
    document.getElementById("expenseEditDialog").showModal();
  }));
}

async function renderGrowthCentre(moduleContent) {
  const stayRequests = await api("/api/stay-requests");
  const enquiries = state.leads.length;
  const bookings = state.leads.filter(lead => lead.status === "Booking").length;
  moduleContent.innerHTML = `
    <section class="setup-panel">
      <div class="setup-panel-heading"><div><h2>Portfolio performance</h2><p>Current availability and enquiry activity from your PG records.</p></div></div>
      <div class="ticket-metrics"><article><span>Published listings</span><strong>${state.properties.filter(property => property.published).length}</strong></article><article><span>Open enquiries</span><strong>${state.leads.filter(lead => !["Booking", "Lost"].includes(lead.status)).length}</strong></article><article><span>Stay requests</span><strong>${stayRequests.length}</strong></article><article><span>Bookings</span><strong>${bookings}</strong></article></div>
      <div class="dynamic-property-grid">${state.properties.length ? state.properties.map(property => {
        const available = Math.max(0, property.capacity - property.occupied);
        const propertyLeads = state.leads.filter(lead => lead.propertyId === property.id);
        const pending = stayRequests.filter(request => request.propertyId === property.id && request.approvalStatus === "pending").length;
        return `<article class="setup-panel dynamic-property-card"><div class="setup-panel-heading"><div><h2>${escapeHtml(property.name)}</h2><p>${escapeHtml(property.city)} · ${escapeHtml(property.location)}</p></div><span class="status-pill ${property.published ? "published" : "draft"}">${property.published ? "Published" : "Private draft"}</span></div><div class="property-summary-metrics"><span><strong>${available}</strong><small>Beds available</small></span><span><strong>${propertyLeads.length}</strong><small>Enquiries</small></span><span><strong>${pending}</strong><small>Stay requests awaiting review</small></span></div><button type="button" class="button button-secondary" data-property-settings="${escapeHtml(property.id)}">Manage listing</button></article>`;
      }).join("") : `<div class="empty-state">Add a property to begin tracking listing activity.</div>`}</div>
    </section>`;
  moduleContent.querySelectorAll("[data-property-settings]").forEach(button => button.addEventListener("click", () => {
    state.selectedPropertyId = button.dataset.propertySettings;
    setPage("Rates & notices");
  }));
}

async function renderAnalytics(moduleContent, dashboardData = null) {
  const locationParams = new URLSearchParams(window.location.search);
  const dashboardParams = new URLSearchParams();
  ["month", "year", "from", "to", "propertyId"].forEach(key => {
    if (locationParams.has(key)) dashboardParams.set(key, locationParams.get(key));
  });
  const dashboard = dashboardData || await api(`/api/dashboard${dashboardParams.size ? `?${dashboardParams}` : ""}`);
  state.dashboard = dashboard;
  const years = Array.from(new Set([
    ...Array.from({ length: 5 }, (_, index) => new Date().getFullYear() - index),
    Number(dashboard.filters.year)
  ])).sort((a, b) => b - a);
  const scopedLeads = dashboard.filters.propertyId
    ? state.leads.filter(lead => String(lead.propertyId) === dashboard.filters.propertyId)
    : state.leads;
  const conversionRate = scopedLeads.length ? `${Math.round((scopedLeads.filter(lead => lead.status === "Booking").length / scopedLeads.length) * 100)}%` : "—";
  const sources = [...new Set(scopedLeads.map(lead => lead.source))].map(source => ({
    source,
    count: scopedLeads.filter(lead => lead.source === source).length
  })).sort((a, b) => b.count - a.count);
  moduleContent.innerHTML = `
    <section class="analytics-workspace">
      <section class="setup-toolbar dashboard-filter-bar" aria-label="Analytics filters">
        <label>Month<input id="analyticsMonth" type="month" value="${escapeHtml(dashboard.filters.month)}"></label>
        <label>Year<select id="analyticsYear">${years.map(year => `<option value="${year}" ${year === Number(dashboard.filters.year) ? "selected" : ""}>${year}</option>`).join("")}</select></label>
        <label>From date<input id="analyticsFrom" type="date" value="${escapeHtml(dashboard.filters.from || "")}"></label>
        <label>To date<input id="analyticsTo" type="date" value="${escapeHtml(dashboard.filters.to || "")}"></label>
        <label>Property<select id="analyticsProperty"><option value="">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${String(property.id) === dashboard.filters.propertyId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label>
        <span class="setup-hint">Date, property and payment totals are sourced from your records.</span>
      </section>
      <div class="ticket-metrics">
        <article><span>Current occupancy</span><strong>${escapeHtml(dashboard.summary.occupancyRate)}</strong></article>
        <article><span>Rent collected · ${escapeHtml(dashboard.filters.month)}</span><strong>${money(dashboard.summary.rentCollected)}</strong></article>
        <article><span>Outstanding rent</span><strong>${money(dashboard.summary.outstandingRent)}</strong></article>
        <article><span>Expenses · ${escapeHtml(dashboard.filters.month)}</span><strong>${money(dashboard.summary.expenses)}</strong></article>
        <article><span>Net rent after recorded expenses</span><strong>${money(dashboard.summary.netRentAfterExpenses)}</strong></article>
        <article><span>Enquiry-to-booking</span><strong>${conversionRate}</strong></article>
      </div>
      <div class="setup-columns">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Monthly rent collection</h2><p>Paid rent recorded by month in ${escapeHtml(dashboard.filters.year)}.</p></div></div><div class="chart-wrap" id="analyticsCollectionChart" role="img" aria-label="Recorded rent collections by month"></div></section>
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Monthly expenses</h2><p>Expenses recorded by month in ${escapeHtml(dashboard.filters.year)}.</p></div></div><div class="chart-wrap" id="analyticsExpenseChart" role="img" aria-label="Recorded expenses by month"></div></section>
      </div>
      <div class="setup-columns">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Occupancy by property</h2><p>Active stays compared with configured capacity.</p></div></div>${dashboard.analytics.propertyPerformance.length ? dashboard.analytics.propertyPerformance.map(property => `<div class="analytics-row"><span><strong>${escapeHtml(property.name)}</strong><small>${property.occupiedBeds} / ${property.totalBeds} beds · ${property.occupancy}%</small></span><span class="mini-progress"><span style="width:${property.occupancy}%"></span></span></div>`).join("") : `<div class="empty-state">No property capacity data yet.</div>`}</section>
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Outstanding rent by property</h2><p>Current unpaid contracted rent for the selected due month only.</p></div></div><div class="chart-wrap" id="analyticsOutstandingChart" role="img" aria-label="Outstanding rent by property"></div></section>
      </div>
      <div class="setup-columns">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Enquiries by source</h2><p>Channels represented in your actual lead records.</p></div></div>${sources.length ? sources.map(item => `<div class="analytics-row"><span>${escapeHtml(item.source)}</span><strong>${item.count}</strong></div>`).join("") : `<div class="empty-state">No enquiry source data yet.</div>`}</section>
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Tenant stays</h2><p>Current stay counts from the selected portfolio.</p></div></div><div class="analytics-row"><span>Active tenants</span><strong>${dashboard.summary.activeTenants}</strong></div><div class="analytics-row"><span>Checkout schedule</span><strong>Not tracked</strong></div></section>
      </div>
      <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Tenant payment summaries</h2><p>Active stays and rent paid or due in ${escapeHtml(dashboard.filters.month)}.</p></div></div>
        ${dashboard.analytics.tenantPayments.length ? dashboard.analytics.tenantPayments.map(tenant => `<div class="analytics-row"><span><strong>${escapeHtml(tenant.name)}</strong><small>${escapeHtml(tenant.property)} · Room ${escapeHtml(tenant.room)} · Due ${escapeHtml(validDateForDisplay(tenant.nextDueDate))}</small></span><span class="dashboard-property-values"><strong>${money(tenant.collected)} paid</strong><small>${money(tenant.outstanding)} due</small></span></div>`).join("") : `<div class="empty-state">No active tenant stays are recorded.</div>`}
      </section>
      <p class="dashboard-coverage-note">Historical occupancy snapshots, checkout dates and prior rent balances are not tracked. Net rent is recorded rent minus recorded expenses, not full accounting profit.</p>
    </section>`;
  renderChart(dashboard.analytics.monthly.map(period => period.rent), dashboard.analytics.monthly.map(period => period.label), "analyticsCollectionChart");
  renderChart(dashboard.analytics.monthly.map(period => period.expenses), dashboard.analytics.monthly.map(period => period.label), "analyticsExpenseChart");
  renderChart(dashboard.analytics.propertyPerformance.map(property => property.outstandingRent), dashboard.analytics.propertyPerformance.map(property => property.name), "analyticsOutstandingChart");
  const monthInput = moduleContent.querySelector("#analyticsMonth");
  const yearSelect = moduleContent.querySelector("#analyticsYear");
  const reload = () => {
    const selectedMonth = monthInput.value || dashboard.filters.month;
    const selectedYear = Number(yearSelect.value);
    const query = new URLSearchParams({ month: `${selectedYear}-${selectedMonth.slice(5, 7)}`, year: String(selectedYear) });
    for (const [key, selector] of [["from", "#analyticsFrom"], ["to", "#analyticsTo"], ["propertyId", "#analyticsProperty"]]) {
      const value = moduleContent.querySelector(selector).value;
      if (value) query.set(key, value);
    }
    const nextUrl = new URL(window.location.href);
    for (const key of ["month", "year", "from", "to", "propertyId"]) nextUrl.searchParams.delete(key);
    query.forEach((value, key) => nextUrl.searchParams.set(key, value));
    history.replaceState({ page: "Analytics" }, "", `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    renderAnalytics(moduleContent).catch(error => showToast(error.message, "error"));
  };
  monthInput.addEventListener("change", () => {
    if (monthInput.value) yearSelect.value = monthInput.value.slice(0, 4);
    reload();
  });
  yearSelect.addEventListener("change", () => {
    monthInput.value = `${yearSelect.value}-${monthInput.value.slice(5, 7) || dashboard.filters.month.slice(5, 7)}`;
    reload();
  });
  moduleContent.querySelectorAll("#analyticsFrom, #analyticsTo, #analyticsProperty").forEach(control => control.addEventListener("change", reload));
}

async function renderMessMenu(moduleContent) {
  if (!state.properties.length) {
    moduleContent.innerHTML = `<section class="module-view"><h2>Add a property to start planning meals</h2><p>Your date-specific mess menus will be saved for the selected PG and shared with its current residents.</p></section>`;
    return;
  }
  const properties = state.properties;
  const selectedPropertyId = state.selectedPropertyId || properties[0].id;
  state.selectedPropertyId = selectedPropertyId;
  const today = new Date().toISOString().slice(0, 10);
  moduleContent.innerHTML = `
    <section class="mess-menu-page">
      <header class="mess-menu-hero"><span class="mess-menu-hero-icon">${iconMarkup("utensils", 22)}</span><div><p class="eyebrow">RESIDENT DINING</p><h2>Mess menu</h2><p>Plan daily meals, schedule a full week, and keep residents up to date.</p></div><span class="mess-menu-notify-note">${iconMarkup("bell", 14)} Residents are notified when menus change</span></header>
      <section class="setup-toolbar mess-menu-toolbar" aria-label="Mess menu controls">
        <label>Property<select id="messMenuProperty">${properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedPropertyId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label>
        <label>Choose date<input id="messMenuDate" type="date" value="${today}"></label>
        <fieldset class="mess-menu-view-toggle"><legend>Menu view</legend><button type="button" data-menu-view="daily" aria-pressed="true">Daily</button><button type="button" data-menu-view="weekly" aria-pressed="false">Weekly</button></fieldset>
      </section>
      <div class="mess-menu-layout">
        <section class="setup-panel mess-menu-editor">
          <div class="setup-panel-heading"><div><p class="mess-panel-eyebrow">MENU PLANNER</p><h3 id="messMenuFormHeading">Plan the day's menu</h3><p>Add dishes for each meal, then choose when to apply the menu.</p></div><span class="setup-icon">${iconMarkup("clipboard", 16)}</span></div>
          <form id="messMenuForm" class="mess-menu-form">
            <label>Menu date<input name="menuDate" type="date" value="${today}" required></label>
            <label>Special occasion <span class="optional-label">Optional</span><input name="occasion" maxlength="120" placeholder="e.g. Diwali, birthday, house celebration"></label>
            <label class="mess-meal-field meal-breakfast"><span class="mess-meal-icon breakfast">${iconMarkup("calendar", 15)}</span>Breakfast<textarea name="breakfast" maxlength="500" rows="2" placeholder="e.g. Poha, fruit, tea"></textarea></label>
            <label class="mess-meal-field meal-lunch"><span class="mess-meal-icon lunch">${iconMarkup("utensils", 15)}</span>Lunch<textarea name="lunch" maxlength="500" rows="2" placeholder="e.g. Dal, rice, seasonal sabzi, roti"></textarea></label>
            <label class="mess-meal-field meal-snacks"><span class="mess-meal-icon snacks">${iconMarkup("coffee", 15)}</span>Evening snacks<textarea name="eveningSnacks" maxlength="500" rows="2" placeholder="e.g. Veg sandwich and chai"></textarea></label>
            <label class="mess-meal-field meal-dinner"><span class="mess-meal-icon dinner">${iconMarkup("sparkles", 15)}</span>Dinner<textarea name="dinner" maxlength="500" rows="2" placeholder="e.g. Paneer curry, jeera rice, salad"></textarea></label>
            <label class="mess-repeat-field">Apply menu to<select name="repeat"><option value="date">This date only</option><option value="week">Every day this week</option><option value="month">Every day this month</option></select></label>
            <button type="submit" class="button button-primary" id="saveMessMenu">${iconMarkup("check", 15)} Save menu &amp; notify residents</button>
          </form>
        </section>
        <section class="setup-panel mess-menu-schedule">
          <div class="setup-panel-heading"><div><p class="mess-panel-eyebrow">PUBLISHED MENUS</p><h3 id="messMenuScheduleHeading">Menu for today</h3><p id="messMenuScheduleSubheading">Your meals at a glance.</p></div><span class="setup-icon">${iconMarkup("calendar", 16)}</span></div>
          <div id="messMenuSchedule"></div>
        </section>
      </div>
      <div class="meal-skip-admin-grid">
        <section class="setup-panel meal-skip-owner-panel">
          <div class="setup-panel-heading"><div><p class="mess-panel-eyebrow">RESIDENT OPTIONS</p><h3>Meal skip cut-offs</h3><p>Set the latest time residents can request each meal skip.</p></div><span class="setup-icon">${iconMarkup("clock", 16)}</span></div>
          <form id="mealSkipCutoffForm" class="meal-skip-cutoff-form">
            <label>Breakfast<input type="time" name="breakfast" required></label>
            <label>Lunch<input type="time" name="lunch" required></label>
            <label>Evening snacks<input type="time" name="eveningSnacks" required></label>
            <label>Dinner<input type="time" name="dinner" required></label>
            <button type="submit" class="button button-primary">Save cut-offs</button>
          </form>
        </section>
        <section class="setup-panel meal-skip-requests-panel">
          <div class="setup-panel-heading"><div><p class="mess-panel-eyebrow">RESIDENT INBOX</p><h3>Meal skip requests</h3><p>Requests are grouped by date and meal.</p></div><span class="meal-skip-request-count" id="mealSkipRequestCount">0</span></div>
          <div class="meal-skip-request-filters">
            <label>Date<input id="mealSkipDateFilter" type="date"></label>
            <label>Meal<select id="mealSkipMealFilter"><option value="">All meals</option><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="eveningSnacks">Evening snacks</option><option value="dinner">Dinner</option></select></label>
          </div>
          <div class="lead-table-wrap responsive-table" role="region" aria-label="Resident meal-skip requests" tabindex="0"><table class="lead-table meal-skip-table"><thead><tr><th>DATE</th><th>MEAL</th><th>RESIDENT</th><th>ROOM</th><th>SUBMITTED</th></tr></thead><tbody id="mealSkipRequestRows"></tbody></table></div>
        </section>
      </div>
    </section>`;

  const propertySelect = moduleContent.querySelector("#messMenuProperty");
  const dateInput = moduleContent.querySelector("#messMenuDate");
  const form = moduleContent.querySelector("#messMenuForm");
  const formDate = form.elements.menuDate;
  const skipCutoffForm = moduleContent.querySelector("#mealSkipCutoffForm");
  const mealLabels = { breakfast: "Breakfast", lunch: "Lunch", eveningSnacks: "Evening snacks", dinner: "Dinner" };
  let mealSkipData = { cutoffs: {}, requests: [] };
  let view = "daily";
  let menus = [];
  const dateKey = date => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  const parseDate = value => new Date(`${value}T00:00:00.000Z`);
  const prettyDate = value => new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const meals = [
    ["Breakfast", "breakfast", "calendar"],
    ["Lunch", "lunch", "utensils"],
    ["Evening snacks", "eveningSnacks", "coffee"],
    ["Dinner", "dinner", "sparkles"]
  ];
  const menuFor = date => menus.find(menu => menu.date === date);
  const populateForm = date => {
    const menu = menuFor(date);
    formDate.value = date;
    form.elements.occasion.value = menu?.occasion || "";
    for (const [, field] of meals) form.elements[field].value = menu?.[field] || "";
    moduleContent.querySelector("#messMenuFormHeading").textContent = menu ? `Edit menu · ${prettyDate(date)}` : `Plan menu · ${prettyDate(date)}`;
  };
  const menuCard = (date, compact = false) => {
    const menu = menuFor(date);
    if (!menu) return `<div class="mess-menu-empty-day"><span>${iconMarkup("calendar", 16)}</span><p>No menu planned yet.</p><button type="button" data-edit-menu-date="${date}">Add menu</button></div>`;
    return `<article class="mess-day-card${compact ? " compact" : ""}">
      <div class="mess-day-card-head"><strong>${escapeHtml(prettyDate(date))}</strong>${menu.occasion ? `<span class="mess-occasion-badge">${iconMarkup("sparkles", 12)} ${escapeHtml(menu.occasion)}</span>` : ""}<button type="button" class="mess-edit-button" data-edit-menu-date="${date}" aria-label="Edit menu for ${escapeHtml(prettyDate(date))}" title="Edit menu">${iconMarkup("edit", 14)}</button></div>
      <div class="mess-meal-list">${meals.map(([label, field, icon]) => `<div class="mess-menu-meal ${field === "eveningSnacks" ? "meal-snacks" : `meal-${field}`}"><span class="mess-meal-icon ${field}">${iconMarkup(icon, 14)}</span><span><strong>${label}</strong><small>${menu[field] ? escapeHtml(menu[field]) : "Not planned"}</small></span></div>`).join("")}</div>
    </article>`;
  };
  const drawSchedule = () => {
    const selectedDate = dateInput.value || today;
    const schedule = moduleContent.querySelector("#messMenuSchedule");
    const heading = moduleContent.querySelector("#messMenuScheduleHeading");
    const subheading = moduleContent.querySelector("#messMenuScheduleSubheading");
    if (view === "daily") {
      heading.textContent = "Daily menu";
      subheading.textContent = prettyDate(selectedDate);
      schedule.innerHTML = menuCard(selectedDate);
      return;
    }
    const monday = parseDate(selectedDate);
    const weekday = (monday.getUTCDay() + 6) % 7;
    monday.setUTCDate(monday.getUTCDate() - weekday);
    const weekDates = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(monday);
      date.setUTCDate(date.getUTCDate() + index);
      return dateKey(date);
    });
    heading.textContent = "Weekly menu";
    subheading.textContent = `${prettyDate(weekDates[0])} – ${prettyDate(weekDates[6])}`;
    schedule.innerHTML = `<div class="mess-week-grid">${weekDates.map(date => `<div class="mess-week-day${date === selectedDate ? " selected" : ""}"><div class="mess-week-day-title">${escapeHtml(new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric" }))}</div>${menuCard(date, true)}</div>`).join("")}</div>`;
  };
  const loadMenus = async () => {
    const propertyPath = `/api/properties/${encodeURIComponent(propertySelect.value)}`;
    [menus, mealSkipData] = await Promise.all([
      api(`${propertyPath}/mess-menus`),
      api(`${propertyPath}/meal-skips`)
    ]);
    for (const meal of Object.keys(mealLabels)) skipCutoffForm.elements[meal].value = mealSkipData.cutoffs[meal];
    drawMealSkipRequests();
    populateForm(dateInput.value || today);
    drawSchedule();
  };
  const drawMealSkipRequests = () => {
    const date = moduleContent.querySelector("#mealSkipDateFilter").value;
    const meal = moduleContent.querySelector("#mealSkipMealFilter").value;
    const rows = mealSkipData.requests.filter(request => (!date || request.date === date) && (!meal || request.meal === meal));
    moduleContent.querySelector("#mealSkipRequestCount").textContent = String(rows.length);
    moduleContent.querySelector("#mealSkipRequestRows").innerHTML = rows.length
      ? rows.map(request => `<tr><td>${escapeHtml(validDateForDisplay(request.date))}</td><td><span class="meal-skip-pill ${escapeHtml(request.meal)}">${escapeHtml(mealLabels[request.meal])}</span></td><td>${escapeHtml(request.resident)}</td><td>${escapeHtml(request.room)}${request.bed ? `<small>Bed ${escapeHtml(request.bed)}</small>` : ""}</td><td>${escapeHtml(validDateForDisplay(request.requestedAt))}</td></tr>`).join("")
      : `<tr><td colspan="5"><div class="empty-state">No meal-skip requests match these filters.</div></td></tr>`;
  };
  moduleContent.querySelector("#mealSkipDateFilter").addEventListener("change", drawMealSkipRequests);
  moduleContent.querySelector("#mealSkipMealFilter").addEventListener("change", drawMealSkipRequests);
  skipCutoffForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = skipCutoffForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const cutoffs = Object.fromEntries(new FormData(skipCutoffForm).entries());
      await api(`/api/properties/${encodeURIComponent(propertySelect.value)}/meal-skips`, {
        method: "PUT",
        body: JSON.stringify({ cutoffs })
      });
      mealSkipData = await api(`/api/properties/${encodeURIComponent(propertySelect.value)}/meal-skips`);
      showToast("Meal opt-out cutoff times saved.", "success");
      drawMealSkipRequests();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  propertySelect.addEventListener("change", () => {
    state.selectedPropertyId = propertySelect.value;
    loadMenus().catch(error => showToast(error.message, "error"));
  });
  dateInput.addEventListener("change", () => {
    populateForm(dateInput.value);
    drawSchedule();
  });
  formDate.addEventListener("change", () => {
    dateInput.value = formDate.value;
    populateForm(formDate.value);
    drawSchedule();
  });
  moduleContent.querySelectorAll("[data-menu-view]").forEach(button => button.addEventListener("click", () => {
    view = button.dataset.menuView;
    moduleContent.querySelectorAll("[data-menu-view]").forEach(item => item.setAttribute("aria-pressed", String(item === button)));
    drawSchedule();
  }));
  moduleContent.querySelector("#messMenuSchedule").addEventListener("click", event => {
    const editButton = event.target.closest("[data-edit-menu-date]");
    if (!editButton) return;
    dateInput.value = editButton.dataset.editMenuDate;
    populateForm(dateInput.value);
    drawSchedule();
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const date = formDate.value;
    const selection = form.elements.repeat.value;
    const selected = parseDate(date);
    let dates = [date];
    if (selection === "week") {
      const firstDay = new Date(selected);
      firstDay.setUTCDate(firstDay.getUTCDate() - ((firstDay.getUTCDay() + 6) % 7));
      dates = Array.from({ length: 7 }, (_, index) => {
        const day = new Date(firstDay);
        day.setUTCDate(day.getUTCDate() + index);
        return dateKey(day);
      });
    } else if (selection === "month") {
      const year = selected.getUTCFullYear();
      const month = selected.getUTCMonth();
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      dates = Array.from({ length: lastDay }, (_, index) => dateKey(new Date(Date.UTC(year, month, index + 1))));
    }
    const baseMenu = {
      occasion: form.elements.occasion.value,
      breakfast: form.elements.breakfast.value,
      lunch: form.elements.lunch.value,
      eveningSnacks: form.elements.eveningSnacks.value,
      dinner: form.elements.dinner.value
    };
    const button = form.querySelector("#saveMessMenu");
    button.disabled = true;
    try {
      const result = await api(`/api/properties/${encodeURIComponent(propertySelect.value)}/mess-menus`, {
        method: "POST",
        body: JSON.stringify({ menus: dates.map(menuDate => ({ ...baseMenu, date: menuDate })) })
      });
      for (const updatedMenu of result.menus) {
        const existingIndex = menus.findIndex(menu => menu.date === updatedMenu.date);
        if (existingIndex < 0) menus.push(updatedMenu);
        else menus[existingIndex] = updatedMenu;
      }
      menus.sort((a, b) => a.date.localeCompare(b.date));
      form.elements.repeat.value = "date";
      showToast(`Menu saved for ${result.updatedCount} ${result.updatedCount === 1 ? "date" : "dates"}. A resident notice was published.`, "success");
      populateForm(date);
      drawSchedule();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  await loadMenus();
}

async function renderModule(page) {
  const actionParams = new URLSearchParams(window.location.hash.slice(1));
  const action = actionParams.get("electricity-action");
  if (action && page === "Electricity bills") return renderResidentElectricityAction(document.getElementById("moduleContent"), action, actionParams);
  if (action && page === "Electricity") return renderElectricityAction(document.getElementById("moduleContent"), action, actionParams);
  if (page === "Electricity bills") return renderResidentElectricityBills(document.getElementById("moduleContent"));
  if (page === "Electricity") return renderElectricityDashboard(document.getElementById("moduleContent"));
  if (page === "Profile & documents") return renderResidentProfileDashboard(document.getElementById("moduleContent"));
  if (page === "Visitors") return renderVisitorDashboard(document.getElementById("moduleContent"));
  if (page === "Mess menu") return renderMessMenu(document.getElementById("moduleContent"));
  if (page === "Rates & notices") return renderRatesAndNotices(document.getElementById("moduleContent"));
  if (page === "Find a PG") return renderFindPG(document.getElementById("moduleContent"));
  if (["Resident app", "Room details", "Rent & payments", "Maintenance"].includes(page)) {
    return renderResidentPortal(document.getElementById("moduleContent"), page);
  }

  function openElectricityAction(action, id, status = "") {
    const params = new URLSearchParams({ "electricity-action": action, id: id || "" });
    if (status) params.set("status", status);
    window.location.hash = params.toString();
    renderModule(state.page);
  }

  function closeElectricityAction() {
    window.history.replaceState({ page: state.page }, "", window.location.pathname + window.location.search);
    renderModule(state.page);
  }

  function electricityActionShell(title, subtitle, content) {
    return `<section class="electricity-action-page"><div class="electricity-action-heading"><button class="button button-secondary" type="button" data-electricity-back>${iconMarkup("arrow-left",15)} Back to electricity</button><div><p class="eyebrow">ELECTRICITY ACTION</p><h2>${escapeHtml(title)}</h2><p>${escapeHtml(subtitle)}</p></div></div><div class="electricity-action-workspace">${content}</div></section>`;
  }

  async function renderResidentElectricityAction(moduleContent, action, params) {
    const id = params.get("id") || "";
    moduleContent.innerHTML = `<section class="electricity-action-page"><div class="loading-state">Loading electricity action…</div></section>`;
    try {
      if (action !== "dispute") throw new Error("This electricity action is not available.");
      const bills = await api("/api/electricity/bills");
      const bill = bills.find(item => item.id === id);
      if (!bill) throw new Error("The selected electricity bill could not be found.");
      moduleContent.innerHTML = electricityActionShell("Raise electricity dispute", `${bill.propertyName} · ${validDateForDisplay(bill.billingPeriod)} · ₹${bill.chargeAmount}`, `<section class="electricity-action-card"><form id="residentDisputeSubmit"><label>Category<select name="category" required><option value="incorrect_meter_reading">Incorrect meter reading</option><option value="incorrect_tariff">Incorrect tariff</option><option value="wrong_consumption_calculation">Wrong consumption calculation</option><option value="incorrect_sharing">Incorrect sharing</option><option value="additional_charges">Additional charges</option></select></label><label>Detailed description<textarea name="description" maxlength="3000" required placeholder="Describe what appears incorrect and what you expected."></textarea></label><label>Supporting evidence (PDF/JPEG/PNG, up to 5 files)<input name="evidence" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple></label><button class="button button-primary" type="submit">Submit dispute</button></form></section>`);
      moduleContent.querySelector("[data-electricity-back]").addEventListener("click", closeElectricityAction);
      moduleContent.querySelector("#residentDisputeSubmit").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget, body = { billId:id, category:form.elements.category.value, description:form.elements.description.value, evidence:[] };
        try {
          for (const file of Array.from(form.elements.evidence.files).slice(0,5)) {
            if (file.size > 5*1024*1024) throw new Error("Evidence files must be 5 MB or smaller.");
            body.evidence.push({ name:file.name, mime:file.type, base64:await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);}) });
          }
          await api("/api/electricity/disputes",{method:"POST",body:JSON.stringify(body)});
          showToast("Dispute submitted.");
          closeElectricityAction();
        } catch(error) { showToast(error.message,"error"); }
      });
    } catch(error) {
      moduleContent.innerHTML = electricityActionShell("Electricity action unavailable", "The selected action could not be opened.", `<div class="error-state"><p>${escapeHtml(error.message)}</p><button class="button button-secondary" type="button" data-electricity-back>Back to electricity</button></div>`);
      moduleContent.querySelector("[data-electricity-back]").addEventListener("click", closeElectricityAction);
    }
  }

  async function renderElectricityAction(moduleContent, action, params) {
    const id = params.get("id") || "", status = params.get("status") || "";
    moduleContent.innerHTML = `<section class="electricity-action-page"><div class="loading-state">Loading electricity action…</div></section>`;
    const shell = (title, subtitle, content) => {
      moduleContent.innerHTML = electricityActionShell(title, subtitle, content);
      moduleContent.querySelector("[data-electricity-back]").addEventListener("click", closeElectricityAction);
    };
    const submit = (formId, endpoint, method, bodyBuilder, successText) => {
      moduleContent.querySelector(`#${formId}`).addEventListener("submit", async event => {
        event.preventDefault();
        try {
          const body = bodyBuilder(event.currentTarget);
          await api(endpoint,{method,body:JSON.stringify(body)});
          showToast(successText);
          closeElectricityAction();
        } catch(error) { showToast(error.message,"error"); }
      });
    };
    try {
      if (action === "add-reading") {
        const meters = await api("/api/electricity/meters"), meter = meters.find(item => item.id === id);
        if (!meter) throw new Error("Meter not found.");
        shell("Add meter reading", `${meter.meterName} · ${meter.propertyName} · previous ${meter.currentReading}`, `<section class="electricity-action-card"><div class="reading-reference"><span>Previous reading</span><strong>${meter.currentReading}</strong><small>Factor ${meter.meterFactor}</small></div><form id="electricityReadingForm"><label>Reading date<input name="readingDate" type="date" max="${new Date().toISOString().slice(0,10)}" required></label><label>Current reading<input name="currentReading" type="number" min="0" step=".001" required></label><label>Meter factor<input name="meterFactor" type="number" min=".0001" step=".0001" value="${meter.meterFactor}" required></label><label>Reading photograph / proof<input name="proof" type="file" accept=".pdf,.jpg,.jpeg,.png,image/jpeg,image/png,application/pdf"></label><label class="reading-verification-toggle"><input name="verificationConfirmed" type="checkbox"> I verified this reading and confirmed any suspicious or lower value.</label><button class="button button-primary" type="submit">Save reading</button></form></section>`);
        moduleContent.querySelector("#electricityReadingForm").addEventListener("submit", async event => {
          event.preventDefault(); const form=event.currentTarget,file=form.elements.proof.files[0],body=Object.fromEntries(new FormData(form).entries()); body.verificationConfirmed=form.elements.verificationConfirmed.checked;
          try {
            if(file){if(file.size>5*1024*1024)throw new Error("Reading proof must be 5 MB or smaller.");body.proofBase64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);});body.proofMime=file.type;body.proofName=file.name;}
            await api(`/api/electricity/meters/${id}/readings`,{method:"POST",body:JSON.stringify(body)});showToast("Reading saved.");closeElectricityAction();
          } catch(error){showToast(error.message,"error");}
        });
      } else if (action === "history") {
        const [readings,audit]=await Promise.all([api(`/api/electricity/readings?meterId=${id}`),api(`/api/electricity/audit?meterId=${id}`)]);
        shell("Meter history", "Readings and audit trail for the selected meter.", `<section class="electricity-action-card"><h3>Readings</h3>${readings.map(r=>`<article class="electricity-history-row"><strong>${escapeHtml(validDateForDisplay(r.readingDate))}</strong><span>${r.previousReading} → ${r.currentReading} · ${r.consumption} units</span><small>${escapeHtml(r.verificationStatus)}</small></article>`).join("")||"<p>No readings.</p>"}<h3>Audit trail</h3>${audit.map(a=>`<article class="electricity-history-row"><strong>${escapeHtml(a.action)}</strong><span>${escapeHtml(a.details)}</span><small>${escapeHtml(new Date(a.createdAt).toLocaleString())}</small></article>`).join("")||"<p>No audit history.</p>"}</section>`);
      } else if (action === "correct") {
        shell("Request meter reading correction", "Enter the corrected current reading and mandatory reason.", `<section class="electricity-action-card"><form id="readingCorrectionForm"><label>Corrected current reading<input name="correctedCurrentReading" type="number" min="0" step=".001" required></label><label>Mandatory correction reason<textarea name="reason" maxlength="1000" required></textarea></label><button class="button button-primary" type="submit">Submit correction request</button></form></section>`);
        submit("readingCorrectionForm",`/api/electricity/readings/${id}/corrections`,"POST",form=>Object.fromEntries(new FormData(form).entries()),"Correction request submitted.");
      } else if (action === "replace") {
        shell("Replace meter", "Create a replacement meter while preserving previous records.", `<section class="electricity-action-card"><form id="electricityReplaceForm"><label>New meter name<input name="meterName" required></label><label>Serial number<input name="serialNumber" required></label><label>Effective date<input name="effectiveDate" type="date" required></label><label>Initial reading<input name="initialReading" type="number" min="0" step=".001" required></label><label>Meter factor<input name="meterFactor" type="number" min=".0001" step=".0001" value="1" required></label><button class="button button-primary" type="submit">Replace meter</button></form></section>`);
        submit("electricityReplaceForm",`/api/electricity/meters/${id}/replace`,"POST",form=>Object.fromEntries(new FormData(form).entries()),"Meter replaced.");
      } else if (action === "bill-correct") {
        shell("Request bill correction", "Enter the proposed corrected amount and reason.", `<section class="electricity-action-card"><form id="billCorrectionForm"><label>Corrected bill amount<input name="correctedAmount" type="number" min="0" step=".01" required></label><label>Mandatory correction reason<textarea name="reason" maxlength="1000" required></textarea></label><label>Affected meter reading ID (optional)<input name="affectedReadingId" maxlength="36"></label><button class="button button-primary" type="submit">Submit correction</button></form></section>`);
        submit("billCorrectionForm",`/api/electricity/bills/${id}/corrections`,"POST",form=>Object.fromEntries(new FormData(form).entries()),"Bill correction requested.");
      } else if (action === "bill-correction-review") {
        shell("Review bill correction", `${status==="rejected"?"Reject":"Approve"} the selected bill correction.`, `<section class="electricity-action-card"><form id="billCorrectionReviewForm"><input type="hidden" name="status" value="${escapeHtml(status)}"><label>${status==="rejected"?"Rejection reason":"Approval note"}<textarea name="reviewReason" maxlength="1000" ${status==="rejected"?"required":""}></textarea></label><button class="button button-primary" type="submit">${status==="rejected"?"Reject correction":"Approve correction"}</button></form></section>`);
        submit("billCorrectionReviewForm",`/api/electricity/bill-corrections/${id}/review`,"PATCH",form=>Object.fromEntries(new FormData(form).entries()),`Bill correction ${status}.`);
      } else if (action === "assign") {
        const disputes=await api("/api/electricity/disputes"), dispute=disputes.find(d=>d.id===id);
        if(!dispute)throw new Error("Dispute not found.");
        shell("Assign dispute", `${dispute.residentName} · ${dispute.propertyName}`, `<section class="electricity-action-card"><form id="disputeAssignForm"><label>Responsible staff<select name="staffId" required><option value="">Choose staff</option>${(state.staff||[]).filter(s=>s.active&&s.propertyIds.includes(dispute.propertyId)).map(s=>`<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join("")}</select></label><button class="button button-primary" type="submit">Assign dispute</button></form></section>`);
        submit("disputeAssignForm",`/api/electricity/disputes/${id}/assign`,"PATCH",form=>Object.fromEntries(new FormData(form).entries()),"Dispute assigned.");
      } else if (action === "response") {
        shell("Add dispute response", "Add a review comment or response for the resident.", `<section class="electricity-action-card"><form id="disputeResponseForm"><label>Response or review comment<textarea name="comment" maxlength="3000" required></textarea></label><button class="button button-primary" type="submit">Add response</button></form></section>`);
        submit("disputeResponseForm",`/api/electricity/disputes/${id}/responses`,"POST",form=>Object.fromEntries(new FormData(form).entries()),"Response added.");
      } else if (action === "resolve") {
        shell("Resolve electricity dispute", "Choose the outcome, enter the reason, and provide a revised amount when applicable.", `<section class="electricity-action-card"><form id="disputeResolveForm"><label>Outcome<select name="status" required><option value="">Choose outcome</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="partially_approved">Partially Approved</option></select></label><label>Resolution reason<textarea name="reason" maxlength="3000" required></textarea></label><label>Revised final bill amount<input name="revisedAmount" type="number" min="0" step=".01"></label><button class="button button-primary" type="submit">Resolve dispute</button></form></section>`);
        submit("disputeResolveForm",`/api/electricity/disputes/${id}/resolve`,"PATCH",form=>{const body=Object.fromEntries(new FormData(form).entries());body.revisedAmount=body.revisedAmount?Number(body.revisedAmount):null;return body;},"Dispute resolved.");
      } else if (action === "reading-verify") {
        shell("Review meter reading", "Verify or reject the selected meter reading.", `<section class="electricity-action-card"><form id="readingVerifyForm"><label>Decision<select name="status" required><option value="verified">Verified</option><option value="rejected">Rejected</option></select></label><label>Review reason<textarea name="reason" maxlength="500"></textarea></label><button class="button button-primary" type="submit">Save decision</button></form></section>`);
        submit("readingVerifyForm",`/api/electricity/readings/${id}/verify`,"PATCH",form=>Object.fromEntries(new FormData(form).entries()),"Reading review saved.");
      } else if (action === "correction-reading") {
        shell("Request reading correction", "Enter the corrected reading and reason.", `<section class="electricity-action-card"><form id="readingCorrectionForm"><label>Corrected current reading<input name="correctedCurrentReading" type="number" min="0" step=".001" required></label><label>Mandatory correction reason<textarea name="reason" maxlength="1000" required></textarea></label><button class="button button-primary" type="submit">Submit correction</button></form></section>`);
        submit("readingCorrectionForm",`/api/electricity/readings/${id}/corrections`,"POST",form=>Object.fromEntries(new FormData(form).entries()),"Correction request submitted.");
      } else if (action === "correction-review") {
        shell("Review reading correction", "Approve or reject the correction request.", `<section class="electricity-action-card"><form id="correctionReviewForm"><label>Decision<select name="status" required><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label><label>Review reason<textarea name="reviewReason" maxlength="1000"></textarea></label><button class="button button-primary" type="submit">Save review</button></form></section>`);
        submit("correctionReviewForm",`/api/electricity/corrections/${id}/review`,"PATCH",form=>Object.fromEntries(new FormData(form).entries()),"Correction review saved.");
      } else {
        throw new Error("This electricity action is not available.");
      }
    } catch(error) {
      shell("Electricity action unavailable", "The selected action could not be opened.", `<div class="error-state"><p>${escapeHtml(error.message)}</p><button class="button button-secondary" type="button" data-electricity-back>Back to electricity</button></div>`);
      moduleContent.querySelector("[data-electricity-back]").addEventListener("click", closeElectricityAction);
    }
  }

  async function renderResidentElectricityBills(moduleContent) {
    moduleContent.innerHTML = `<section class="resident-electricity"><div class="loading-state">Loading electricity bills…</div></section>`;
    try {
      const [bills,disputes,notifications]=await Promise.all([api("/api/electricity/bills"),api("/api/electricity/disputes"),api("/api/electricity/notifications")]);
      const statusText=s=>({draft:"Draft",due:"Due",disputed:"Disputed",paid:"Paid"}[s]||s);
      const disputeStatus=s=>({pending:"Pending",under_review:"Under Review",approved:"Approved",rejected:"Rejected",partially_approved:"Partially Approved"}[s]||s);
      const rows=bills.map(b=>{
        const tariff=b.tariffSnapshot||{};
        return `<article class="resident-electricity-bill"><div class="resident-bill-property"><span class="electricity-card-icon">${iconMarkup("zap",18)}</span><div><strong>${escapeHtml(b.propertyName)}</strong><small>${escapeHtml(b.roomName||"Common area")} · ${escapeHtml(b.meterName)}</small></div></div><div class="resident-bill-period"><span>Billing period</span><strong>${escapeHtml(validDateForDisplay(b.billingPeriod))}</strong><small>${b.previousReading} → ${b.currentReading} · ${b.consumption} units · factor ${b.meterFactor}</small></div><div class="resident-bill-tariff"><span>Tariff & sharing</span><strong>${tariff.tariffType==="slab"?"Slab tariff":"Flat tariff"}</strong><small>${b.allocationType} · ${b.allocationPercentage==null?"resident allocation":`${b.allocationPercentage}%`}</small></div><div class="resident-bill-charge"><span>Final payable</span><strong>₹${b.chargeAmount}</strong><small>Fixed ₹${b.fixedCharge} · Additional ₹${b.additionalCharge}</small></div><div class="resident-bill-payment"><span>Payment</span><strong>₹${b.paidAmount} paid</strong><small>₹${b.outstandingAmount} outstanding · ${b.paymentReference?`Payment ${escapeHtml(b.paymentReference)}`:"No reference"}</small></div><div class="resident-bill-status"><span class="status-pill ${escapeHtml(b.billStatus)}">${escapeHtml(statusText(b.billStatus))}</span><small>${b.billStatus==="paid"?"Payment completed":"Current bill status"}</small></div><div class="resident-bill-actions"><a class="button button-secondary" href="/api/electricity/bills/${escapeHtml(b.id)}/pdf" download>Download bill</a>${b.billStatus==="paid"?`<a class="button button-secondary" href="/api/electricity/bills/${escapeHtml(b.id)}/receipt.pdf" download>Receipt</a>`:""}<button class="button button-secondary" data-bill-dispute="${escapeHtml(b.id)}">Raise dispute</button></div></article>`;
      }).join("");
      const disputeRows=disputes.map(d=>`<article class="resident-electricity-bill"><div><strong>${escapeHtml(d.category.replace(/_/g," "))}</strong><small>${escapeHtml(d.propertyName)} · ${escapeHtml(validDateForDisplay(d.billingPeriod))}</small></div><div><span>Submitted</span><strong>${escapeHtml(new Date(d.submittedAt).toLocaleString())}</strong><small>${escapeHtml(d.description)}</small></div><div><span>Status</span><strong>${escapeHtml(disputeStatus(d.status))}</strong><small>${d.assignedStaffName?`Assigned: ${escapeHtml(d.assignedStaffName)}`:"Awaiting assignment"}</small></div><div><span>Resolution</span><strong>${d.resolutionReason?escapeHtml(d.resolutionReason):"Pending"}</strong><small>${d.revisedAmount==null?"":`Revised amount ₹${d.revisedAmount} · Adjustment ₹${d.adjustmentAmount}`}</small></div><div>${d.responses.map(r=>`<small>${escapeHtml(r.responderName)} (${escapeHtml(r.responderRole)}): ${escapeHtml(r.comment)}</small>`).join("")||"<small>No responses yet.</small>"}</div><div>${d.history.map(h=>`<small>${escapeHtml(h.action)} · ${escapeHtml(new Date(h.createdAt).toLocaleString())}</small>`).join("")}</div><div>${d.evidence.map(e=>`<a class="plain-link" href="/api/electricity/disputes/${escapeHtml(d.id)}/evidence/${escapeHtml(e.id)}" target="_blank" rel="noopener">${escapeHtml(e.originalName)}</a>`).join("")||"<small>No evidence uploaded.</small>"}</div></article>`).join("");
      moduleContent.innerHTML=`<section class="resident-electricity"><div class="resident-electricity-heading"><div><p class="eyebrow">ELECTRICITY BILLS</p><h2>Your electricity bills</h2><p>Review consumption, tariff, sharing, charges, payments and dispute progress.</p></div><span>${iconMarkup("zap",24)}</span></div><div class="resident-electricity-summary"><article><span>Total bills</span><strong>${bills.length}</strong></article><article><span>Outstanding</span><strong>₹${bills.reduce((sum,b)=>sum+b.outstandingAmount,0).toFixed(2)}</strong></article><article><span>Disputes</span><strong>${disputes.length}</strong></article></div><section class="resident-electricity-list"><div><h3>Billing history</h3><p>${bills.length} bill${bills.length===1?"":"s"} · bills and receipts remain downloadable</p></div>${rows||`<div class="empty-state">No electricity bills have been generated yet.</div>`}</section><section class="resident-electricity-list"><div><h3>Dispute history</h3><p>${disputes.length} dispute${disputes.length===1?"":"s"} · complete status and response history</p></div>${disputeRows||`<div class="empty-state">No disputes submitted.</div>`}</section><section class="resident-electricity-list"><div><h3>Notifications</h3><p>${notifications.length} recent updates</p></div>${notifications.map(n=>`<article class="resident-electricity-bill"><div><strong>${escapeHtml(n.type.replace(/_/g," "))}</strong><small>${escapeHtml(new Date(n.createdAt).toLocaleString())}</small></div><div><span>${escapeHtml(n.message)}</span></div></article>`).join("")||`<div class="empty-state">No electricity notifications.</div>`}</section><div id="residentDisputeForm"></div></section>`;
      moduleContent.querySelectorAll("[data-bill-dispute]").forEach(button=>button.addEventListener("click",()=>openElectricityAction("dispute",button.dataset.billDispute)));
    } catch(error) {
      moduleContent.innerHTML=`<section class="resident-electricity"><div class="error-state"><h3>Electricity bills could not be loaded</h3><p>${escapeHtml(error.message)}</p><button class="button button-secondary" id="retryResidentElectricity" type="button">Retry</button></div></section>`;
      moduleContent.querySelector("#retryResidentElectricity")?.addEventListener("click",()=>renderResidentElectricityBills(moduleContent));
    }
  }

  async function renderElectricityDashboard(moduleContent) {
    moduleContent.innerHTML = `<section class="electricity-dashboard"><div class="loading-state">Loading electricity workspace…</div></section>`;
    try {
      const [meters, tariffs, rooms, residents, bills, billCorrections, disputes] = await Promise.all([api("/api/electricity/meters"),api("/api/electricity/tariffs"),api("/api/electricity/rooms"),api("/api/residents"),api("/api/electricity/bills"),api("/api/electricity/bill-corrections"),api("/api/electricity/disputes")]);
      const propertyOptions=state.properties.map(p=>`<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
      const roomOptions=rooms;
      const meterRows=meters.map(m=>`<article class="electricity-meter-row" data-meter-property="${escapeHtml(m.propertyId)}" data-meter-room="${escapeHtml(m.roomId||"")}" data-meter-type="${escapeHtml(m.meterType)}" data-meter-status-row="${escapeHtml(m.status)}" data-meter-search="${escapeHtml(`${m.meterName} ${m.serialNumber} ${m.propertyName} ${m.roomName||""}`.toLowerCase())}"><div class="electricity-card-primary"><span class="electricity-card-icon">${iconMarkup("zap",18)}</span><div><strong>${escapeHtml(m.meterName)}</strong><small>${escapeHtml(m.serialNumber)} · ${escapeHtml(m.propertyName)}${m.roomName?` · Room ${escapeHtml(m.roomName)}`:""}</small></div></div><label class="electricity-status-select">Status<select data-meter-status="${escapeHtml(m.id)}"><option value="active" ${m.status==="active"?"selected":""}>Active</option><option value="inactive" ${m.status==="inactive"?"selected":""}>Inactive</option><option value="retired" ${m.status==="retired"?"selected":""}>Retired</option></select></label><div class="electricity-reading-value"><span>Current reading</span><strong>${m.currentReading}</strong><small>${escapeHtml(m.meterType)} meter · factor ${m.meterFactor}</small></div><div class="electricity-meter-actions"><button class="button button-secondary" data-meter-reading="${escapeHtml(m.id)}">Add reading</button><button class="button button-secondary" data-meter-history="${escapeHtml(m.id)}">History</button><button class="button button-secondary" data-meter-correct="${escapeHtml(m.id)}">Correct</button><button class="button button-secondary" data-meter-replace="${escapeHtml(m.id)}">Replace</button></div></article>`).join("");
      const tariffRows=tariffs.map(t=>`<article class="electricity-tariff-row"><div class="electricity-card-primary"><span class="electricity-card-icon">${iconMarkup("settings",18)}</span><div><strong>${escapeHtml(t.tariffName)}</strong><small>${escapeHtml(t.propertyName)} · ${escapeHtml(t.tariffType)} tariff · from ${escapeHtml(validDateForDisplay(t.effectiveFrom))}</small></div></div><span class="status-pill ${escapeHtml(t.status)}">${escapeHtml(t.status)}</span><div class="electricity-rate-value"><span>Applicable rate</span><strong>${t.tariffType==="flat"?`${t.flatRate} / unit`:`${t.slabs.length} slabs`}</strong></div></article>`).join("");
      const billRows=bills.map(b=>`<article class="electricity-bill-row"><div class="electricity-card-primary"><span class="electricity-card-icon">${iconMarkup("clipboard",18)}</span><div><strong>${escapeHtml(b.residentName)}</strong><small>${escapeHtml(b.propertyName)} · ${escapeHtml(b.roomName||"Common area")} · ${escapeHtml(b.meterName)}</small></div></div><div class="electricity-period-value"><span>Billing period</span><strong>${escapeHtml(validDateForDisplay(b.billingPeriod))}</strong><small>${b.consumption} units · ₹${b.chargeAmount}</small></div><label class="electricity-status-select">Status<select data-bill-status="${escapeHtml(b.id)}"><option value="draft" ${b.billStatus==="draft"?"selected":""}>Draft</option><option value="due" ${b.billStatus==="due"?"selected":""}>Due</option><option value="disputed" ${b.billStatus==="disputed"?"selected":""}>Disputed</option><option value="paid" ${b.billStatus==="paid"?"selected":""}>Paid</option></select></label><div class="electricity-outstanding-value"><span>Outstanding</span><strong>₹${b.outstandingAmount}</strong><small>${b.paidAmount?`₹${b.paidAmount} paid`:"No payment recorded"}</small></div><div class="electricity-meter-actions"><button class="button button-secondary" data-bill-correct="${escapeHtml(b.id)}">Correct bill</button></div></article>`).join("");
      moduleContent.innerHTML=`<section class="electricity-dashboard">
        <div class="electricity-heading"><div><p class="eyebrow">ELECTRICITY MANAGEMENT</p><h2>Room-wise electricity meters</h2><p>Configure meters, readings, tariffs, sharing rules and immutable billing snapshots.</p></div><span>${iconMarkup("zap",24)}</span></div>
        <div class="electricity-summary"><article><span>Configured meters</span><strong>${meters.length}</strong><small>Property and room meters</small></article><article><span>Active meters</span><strong>${meters.filter(m=>m.status==="active").length}</strong><small>Ready for readings</small></article><article><span>Tariffs</span><strong>${tariffs.length}</strong><small>Property tariff history</small></article></div>
        <div class="electricity-grid">
          <details class="electricity-panel" open><summary><span>${iconMarkup("zap",17)}</span><span><strong>Configure meter</strong><small>Individual, shared or common-area meter</small></span>${iconMarkup("chevron-down",16)}</summary><form id="electricityMeterForm" class="electricity-form"><label>Property<select name="propertyId" required>${propertyOptions}</select></label><label>Room<select name="roomId"><option value="">Common / shared (no room)</option>${roomOptions.map(r=>`<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)} · ${escapeHtml(state.properties.find(p=>p.id===r.propertyId)?.name||"Property")}</option>`).join("")}</select></label><div><label>Meter name<input name="meterName" required maxlength="100"></label><label>Serial number<input name="serialNumber" required maxlength="100"></label><label>Meter type<select name="meterType" required><option value="individual">Individual room meter</option><option value="shared">Shared meter</option><option value="common">Common-area meter</option></select></label><label>Status<select name="status"><option value="active">Active</option><option value="inactive">Inactive</option><option value="retired">Retired</option></select></label><label>Installation date<input name="installationDate" type="date" required></label><label>Initial reading<input name="initialReading" type="number" min="0" step=".001" required></label><label>Meter factor<input name="meterFactor" type="number" min=".0001" step=".0001" value="1" required></label></div><button class="button button-primary" type="submit">${iconMarkup("plus",15)} Add meter</button></form></details>
          <details class="electricity-panel"><summary><span>${iconMarkup("settings",17)}</span><span><strong>Configure tariff</strong><small>Flat or slab tariff with fixed/additional charges</small></span>${iconMarkup("chevron-down",16)}</summary><form id="electricityTariffForm" class="electricity-form"><label>Property<select name="propertyId" required>${propertyOptions}</select></label><div><label>Tariff name<input name="tariffName" required maxlength="100"></label><label>Tariff type<select name="tariffType" required><option value="flat">Flat rate</option><option value="slab">Slab based</option></select></label><label>Effective from<input name="effectiveFrom" type="date" required></label><label>Flat rate / unit<input name="flatRate" type="number" min="0" step=".0001" value="0"></label><label>Fixed charge<input name="fixedCharge" type="number" min="0" step=".01" value="0"></label><label>Additional charge<input name="additionalCharge" type="number" min="0" step=".01" value="0"></label></div><label>Slabs (from | to | rate, one per line)<textarea name="slabs" rows="4" placeholder="0 | 100 | 8&#10;100 | 300 | 10&#10;300 |  | 12"></textarea></label><button class="button button-primary" type="submit">${iconMarkup("check",15)} Save tariff</button></form></details>
        </div>
        <details class="electricity-panel electricity-sharing-panel"><summary><span>${iconMarkup("users",17)}</span><span><strong>Resident sharing & billing</strong><small>Configure allocations and calculate immutable billing snapshots</small></span>${iconMarkup("chevron-down",16)}</summary><div class="electricity-sharing-grid"><form id="electricityAllocationForm" class="electricity-form"><h3>Resident sharing rule</h3><label>Meter<select name="meterId" required>${meters.map(m=>`<option value="${escapeHtml(m.id)}">${escapeHtml(m.meterName)} · ${escapeHtml(m.propertyName)}</option>`).join("")}</select></label><label>Resident stay<select name="stayId" required>${residents.map(r=>`<option value="${escapeHtml(r.id)}" data-resident="${escapeHtml(r.resident?.id||r.residentId||"")}">${escapeHtml(r.resident?.name||r.resident)} · ${escapeHtml(r.property)} · Room ${escapeHtml(r.room)}</option>`).join("")}</select></label><label>Allocation type<select name="allocationType" required><option value="individual">Individual meter</option><option value="equal">Equal shared meter</option><option value="percentage">Percentage</option><option value="custom">Custom amount</option></select></label><label>Percentage<input name="percentage" type="number" min="0" max="100" step=".01"></label><label>Custom amount<input name="customAmount" type="number" min="0" step=".01"></label><label>Effective from<input name="effectiveFrom" type="date" required></label><button class="button button-primary" type="submit">Save sharing rule</button></form><form id="electricityBillingForm" class="electricity-form"><h3>Calculate billing snapshot</h3><label>Meter<select name="meterId" required>${meters.map(m=>`<option value="${escapeHtml(m.id)}">${escapeHtml(m.meterName)} · ${escapeHtml(m.propertyName)}</option>`).join("")}</select></label><label>Tariff<select name="tariffId" required>${tariffs.map(t=>`<option value="${escapeHtml(t.id)}">${escapeHtml(t.tariffName)} · ${escapeHtml(t.propertyName)}</option>`).join("")}</select></label><label>Resident stay<select name="stayId" required>${residents.map(r=>`<option value="${escapeHtml(r.id)}" data-resident="${escapeHtml(r.resident?.id||r.residentId||"")}">${escapeHtml(r.resident?.name||r.resident)} · ${escapeHtml(r.property)} · Room ${escapeHtml(r.room)}</option>`).join("")}</select></label><label>Billing period<input name="period" type="month" required></label><button class="button button-primary" type="submit">Calculate & save snapshot</button></form></div></details>
        <section class="electricity-list"><div class="electricity-list-heading"><h3>Configured meters</h3><p>${meters.length} meter${meters.length===1?"":"s"}</p></div><form id="electricityMeterFilters" class="electricity-filters"><label>Search<input name="search" placeholder="Name, serial, property or room"></label><label>Property<select name="propertyId"><option value="">All properties</option>${propertyOptions}</select></label><label>Room<select name="roomId"><option value="">All rooms</option>${roomOptions.map(r=>`<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`).join("")}</select></label><label>Meter type<select name="meterType"><option value="">All types</option><option value="individual">Individual</option><option value="shared">Shared</option><option value="common">Common area</option></select></label><label>Status<select name="status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="retired">Retired</option></select></label></form>${meterRows||`<div class="empty-state">No meters configured yet.</div>`}</section>
        <section class="electricity-list"><div class="electricity-list-heading"><h3>Tariff history</h3><p>${tariffs.length} tariff${tariffs.length===1?"":"s"}</p></div>${tariffRows||`<div class="empty-state">No tariffs configured yet.</div>`}</section>
        <section class="electricity-list"><div class="electricity-list-heading"><h3>Electricity bills</h3><p>${bills.length} bill${bills.length===1?"":"s"} · ₹${bills.reduce((sum,b)=>sum+b.chargeAmount,0).toFixed(2)} total · ₹${bills.reduce((sum,b)=>sum+b.outstandingAmount,0).toFixed(2)} outstanding</p></div>${billRows||`<div class="empty-state">No electricity bills generated yet.</div>`}</section>
        <section class="electricity-bill-corrections electricity-disputes-panel"><div class="electricity-list-heading"><h3>Resident electricity disputes</h3><p>${disputes.length} dispute${disputes.length===1?"":"s"} · pending, review, resolution and history</p></div>${disputes.length?disputes.map(d=>`<article class="electricity-dispute-card"><div class="electricity-dispute-head"><span class="electricity-card-icon">${iconMarkup("clipboard",18)}</span><div><strong>${escapeHtml(d.residentName)}</strong><small>${escapeHtml(d.propertyName)} · ${escapeHtml(validDateForDisplay(d.billingPeriod))} · ${escapeHtml(d.category.replace(/_/g," "))}</small></div><span class="status-pill ${escapeHtml(d.status)}">${escapeHtml(d.status.replace(/_/g," "))}</span></div><div class="electricity-dispute-summary"><div><span>Original bill</span><strong>₹${d.originalAmount}</strong></div><div><span>Assigned staff</span><strong>${escapeHtml(d.assignedStaffName||"Unassigned")}</strong></div><div><span>Submitted</span><strong>${escapeHtml(new Date(d.submittedAt).toLocaleDateString())}</strong></div></div><div class="electricity-dispute-description"><span>Resident description</span><p>${escapeHtml(d.description)}</p>${d.evidence.map(e=>`<a class="plain-link" href="/api/electricity/disputes/${escapeHtml(d.id)}/evidence/${escapeHtml(e.id)}" target="_blank" rel="noopener">${escapeHtml(e.originalName)}</a>`).join("")}</div><div class="electricity-dispute-timeline">${d.responses.map(r=>`<small>${escapeHtml(r.responderName)}: ${escapeHtml(r.comment)}</small>`).join("")||"<small>No responses.</small>"}${d.history.map(h=>`<small>${escapeHtml(h.action)} · ${escapeHtml(new Date(h.createdAt).toLocaleString())}</small>`).join("")}</div><div class="electricity-dispute-actions">${state.user.role==="owner"?`<label>Assign staff<select data-dispute-assignee="${escapeHtml(d.id)}"><option value="">Unassigned</option>${(state.staff||[]).filter(s=>s.active&&s.propertyIds.includes(d.propertyId)).map(s=>`<option value="${escapeHtml(s.id)}" ${d.assignedStaffId===s.id?"selected":""}>${escapeHtml(s.name)}</option>`).join("")}</select></label>`:""}<button class="button button-secondary" data-dispute-response="${escapeHtml(d.id)}">Add response</button>${d.status!=="approved"&&d.status!=="rejected"&&d.status!=="partially_approved"?`<button class="button button-primary" data-dispute-resolve="${escapeHtml(d.id)}">Resolve</button>`:""}</div></article>`).join(""):`<p class="empty-inline">No resident disputes.</p>`}</section>
        <section class="electricity-bill-corrections"><div class="electricity-list-heading"><h3>Bill correction requests</h3><p>${billCorrections.length} request${billCorrections.length===1?"":"s"}</p></div>${billCorrections.length?billCorrections.map(c=>`<article><div><strong>${escapeHtml(c.residentName)}</strong><small>${escapeHtml(c.propertyName)} · ${escapeHtml(validDateForDisplay(c.billingPeriod))}</small></div><div><span>Original</span><strong>₹${c.originalAmount}</strong><span>Corrected</span><strong>₹${c.correctedAmount}</strong></div><div><span class="status-pill ${escapeHtml(c.status)}">${escapeHtml(c.status)}</span><small>${escapeHtml(c.reason)}</small></div>${c.status==="pending"?`<div><button class="button button-primary" data-bill-correction-review="${escapeHtml(c.id)}" data-bill-correction-status="approved">Approve</button><button class="button button-secondary" data-bill-correction-review="${escapeHtml(c.id)}" data-bill-correction-status="rejected">Reject</button></div>`:""}</article>`).join(""):`<p class="empty-inline">No bill correction requests.</p>`}</section>
        <details class="electricity-panel reading-history-panel" open><summary><span>${iconMarkup("clipboard",17)}</span><span><strong>Reading history & corrections</strong><small>Review readings, proof, suspicious entries and correction requests</small></span>${iconMarkup("chevron-down",16)}</summary><div class="reading-history-content"><form id="readingHistoryFilters" class="electricity-filters"><label>Property<select name="propertyId"><option value="">All properties</option>${propertyOptions}</select></label><label>Room<select name="roomId"><option value="">All rooms</option>${roomOptions.map(r=>`<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`).join("")}</select></label><label>Meter<select name="meterId"><option value="">All meters</option>${meters.map(m=>`<option value="${escapeHtml(m.id)}">${escapeHtml(m.meterName)} · ${escapeHtml(m.propertyName)}</option>`).join("")}</select></label><label>Date<input name="date" type="date"></label><label>Status<select name="status"><option value="">All verification statuses</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="suspicious">Suspicious</option><option value="rejected">Rejected</option></select></label><button class="button button-secondary" type="submit">Apply</button></form><div id="readingHistoryList" class="reading-history-list"><p>Loading reading history…</p></div><div id="readingCorrectionList" class="reading-correction-list"></div></div></details>
        <div id="electricityActionOutput"></div>
      </section>`;
      moduleContent.querySelector("#electricityMeterForm")?.addEventListener("submit",async event=>{event.preventDefault();const body=Object.fromEntries(new FormData(event.currentTarget).entries());try{await api("/api/electricity/meters",{method:"POST",body:JSON.stringify(body)});showToast("Meter configured.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}});
      moduleContent.querySelector("#electricityTariffForm")?.addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,body=Object.fromEntries(new FormData(form).entries());body.slabs=body.slabs.split("\n").map(line=>line.split("|").map(v=>v.trim())).filter(a=>a.length>=3).map(([from,to,rate])=>({from,to,rate}));try{await api("/api/electricity/tariffs",{method:"POST",body:JSON.stringify(body)});showToast("Tariff saved.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}});
      moduleContent.querySelector("#electricityAllocationForm")?.addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,body=Object.fromEntries(new FormData(form).entries()),option=form.elements.stayId.selectedOptions[0];body.residentId=option?.dataset.resident||"";try{await api("/api/electricity/allocations",{method:"POST",body:JSON.stringify(body)});showToast("Sharing rule saved.");}catch(error){showToast(error.message,"error");}});
      moduleContent.querySelector("#electricityBillingForm")?.addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,body=Object.fromEntries(new FormData(form).entries()),option=form.elements.stayId.selectedOptions[0];body.residentId=option?.dataset.resident||"";body.period=`${body.period}-01`;try{const result=await api("/api/electricity/billing",{method:"POST",body:JSON.stringify(body)});showToast(`Snapshot saved: ₹${result.chargeAmount}`);}catch(error){showToast(error.message,"error");}});
      moduleContent.addEventListener("click", event => {
        const button = event.target.closest("button[data-bill-correct],button[data-bill-correction-review],button[data-dispute-response],button[data-dispute-resolve],button[data-meter-correct],button[data-meter-history],button[data-meter-reading],button[data-meter-replace],button[data-reading-verify],button[data-correction-reading],button[data-correction-review]");
        if (!button) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (button.dataset.billCorrect) openElectricityAction("bill-correct",button.dataset.billCorrect);
        else if (button.dataset.billCorrectionReview) openElectricityAction("bill-correction-review",button.dataset.billCorrectionReview,button.dataset.billCorrectionStatus);
        else if (button.dataset.disputeResponse) openElectricityAction("response",button.dataset.disputeResponse);
        else if (button.dataset.disputeResolve) openElectricityAction("resolve",button.dataset.disputeResolve);
        else if (button.dataset.meterCorrect) openElectricityAction("correct",button.dataset.meterCorrect);
        else if (button.dataset.meterHistory) openElectricityAction("history",button.dataset.meterHistory);
        else if (button.dataset.meterReading) openElectricityAction("add-reading",button.dataset.meterReading);
        else if (button.dataset.meterReplace) openElectricityAction("replace",button.dataset.meterReplace);
        else if (button.dataset.readingVerify) openElectricityAction("reading-verify",button.dataset.readingVerify,button.dataset.readingStatus);
        else if (button.dataset.correctionReading) openElectricityAction("correction-reading",button.dataset.correctionReading);
        else if (button.dataset.correctionReview) openElectricityAction("correction-review",button.dataset.correctionReview,button.dataset.correctionStatus);
      }, true);
      moduleContent.addEventListener("change", event => {
        if (!event.target.matches("[data-dispute-assignee]")) return;
        event.stopImmediatePropagation();
        openElectricityAction("assign",event.target.dataset.disputeAssignee);
      }, true);
      moduleContent.querySelectorAll("[data-bill-status]").forEach(select=>select.addEventListener("change",async event=>{const status=event.currentTarget.value,paidAmount=status==="paid"?prompt("Paid amount")||"0":"0",paymentReference=status==="paid"?prompt("Payment reference")||"":"",paymentDate=status==="paid"?prompt("Payment date (YYYY-MM-DD)",new Date().toISOString().slice(0,10))||null:null;try{await api(`/api/electricity/bills/${event.currentTarget.dataset.billStatus}/status`,{method:"PATCH",body:JSON.stringify({status,paidAmount,paymentReference,paymentDate})});showToast("Bill status updated.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}}));
      moduleContent.querySelectorAll("[data-bill-correct]").forEach(button=>button.addEventListener("click",()=>{const output=moduleContent.querySelector("#electricityActionOutput");output.innerHTML=`<section class="electricity-action-card"><h3>Request bill correction</h3><form id="billCorrectionForm"><label>Corrected bill amount<input name="correctedAmount" type="number" min="0" step=".01" required></label><label>Mandatory correction reason<textarea name="reason" maxlength="1000" required></textarea></label><label>Affected meter reading ID (optional)<input name="affectedReadingId" maxlength="36"></label><button class="button button-primary" type="submit">Submit correction</button></form></section>`;output.querySelector("#billCorrectionForm").addEventListener("submit",async event=>{event.preventDefault();try{await api(`/api/electricity/bills/${button.dataset.billCorrect}/corrections`,{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))});showToast("Bill correction requested.");}catch(error){showToast(error.message,"error");}});}));
      moduleContent.querySelectorAll("[data-bill-correction-review]").forEach(button=>button.addEventListener("click",async()=>{const status=button.dataset.billCorrectionStatus,reviewReason=status==="rejected"?prompt("Rejection reason"):prompt("Approval note (optional)")||"";if(status==="rejected"&&!reviewReason)return;try{await api(`/api/electricity/bill-corrections/${button.dataset.billCorrectionReview}/review`,{method:"PATCH",body:JSON.stringify({status,reviewReason})});showToast(`Bill correction ${status}.`);await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}}));
       moduleContent.querySelectorAll("[data-dispute-assignee]").forEach(select=>select.addEventListener("change",async event=>{const staffId=event.currentTarget.value;if(!staffId)return;try{await api(`/api/electricity/disputes/${event.currentTarget.dataset.disputeAssignee}/assign`,{method:"PATCH",body:JSON.stringify({staffId})});showToast("Dispute assigned.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}}));
       moduleContent.querySelectorAll("[data-dispute-response]").forEach(button=>button.addEventListener("click",async()=>{const comment=prompt("Enter your review response or comment");if(!comment)return;try{await api(`/api/electricity/disputes/${button.dataset.disputeResponse}/responses`,{method:"POST",body:JSON.stringify({comment})});showToast("Response added.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}}));
       moduleContent.querySelectorAll("[data-dispute-resolve]").forEach(button=>button.addEventListener("click",async()=>{const status=prompt("Resolution (approved, rejected, partially_approved)");if(!["approved","rejected","partially_approved"].includes(status||""))return;const reason=prompt("Mandatory resolution reason");if(!reason)return;let revisedAmount=null;if(status!=="rejected"){revisedAmount=Number(prompt("Revised final bill amount"));if(!Number.isFinite(revisedAmount)||revisedAmount<0)return;}if(!confirm(`Resolve this dispute as ${status}?`))return;try{await api(`/api/electricity/disputes/${button.dataset.disputeResolve}/resolve`,{method:"PATCH",body:JSON.stringify({status,reason,revisedAmount})});showToast(`Dispute ${status}.`);await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}}));
      moduleContent.querySelector("#electricityMeterFilters")?.addEventListener("input",event=>{const form=event.currentTarget,search=form.elements.search.value.trim().toLowerCase(),propertyId=form.elements.propertyId.value,roomId=form.elements.roomId.value,meterType=form.elements.meterType.value,status=form.elements.status.value;moduleContent.querySelectorAll(".electricity-meter-row").forEach(row=>{const visible=(!search||row.dataset.meterSearch.includes(search))&&(!propertyId||row.dataset.meterProperty===propertyId)&&(!roomId||row.dataset.meterRoom===roomId)&&(!meterType||row.dataset.meterType===meterType)&&(!status||row.dataset.meterStatusRow===status);row.hidden=!visible;});});
      const loadReadingHistory=async filters=>{const params=new URLSearchParams();Object.entries(filters||{}).forEach(([k,v])=>{if(v)params.set(k,v);});try{const [history,corrections]=await Promise.all([api(`/api/electricity/reading-history${params.size?`?${params}`:""}`),api(`/api/electricity/corrections${params.size?`?${params}`:""}`)]);moduleContent.querySelector("#readingHistoryList").innerHTML=history.length?history.map(r=>`<article class="reading-history-row ${r.suspicious?"reading-suspicious":""}"><div><strong>${escapeHtml(r.meterName)}</strong><small>${escapeHtml(r.propertyName)}${r.roomName?` · Room ${escapeHtml(r.roomName)}`:""} · ${escapeHtml(r.serialNumber)}</small></div><div><span>Reading date</span><strong>${escapeHtml(validDateForDisplay(r.readingDate))}</strong><small>${r.previousReading} → ${r.currentReading} · ${r.consumption} units</small></div><div><span>Submitted</span><strong>${escapeHtml(r.recordedByName)}</strong><small>${escapeHtml(new Date(r.submittedAt).toLocaleString())}</small></div><div><span class="status-pill ${escapeHtml(r.verificationStatus)}">${escapeHtml(r.verificationStatus)}</span>${r.suspicious?`<small class="reading-warning">${escapeHtml(r.abnormalReason)}</small>`:""}${r.proofPath?`<a class="plain-link" href="/api/electricity/readings/${escapeHtml(r.id)}/proof" target="_blank" rel="noopener">View proof</a>`:""}${r.verificationStatus==="suspicious"?`<button class="button button-secondary" data-reading-verify="${escapeHtml(r.id)}" data-reading-status="verified">Verify</button><button class="button button-secondary" data-reading-verify="${escapeHtml(r.id)}" data-reading-status="rejected">Reject</button>`:""}</div><div class="reading-row-actions"><button class="button button-secondary" data-correction-reading="${escapeHtml(r.id)}">Request correction</button></div></article>`).join(""):`<div class="empty-state">No meter readings match this view.</div>`;moduleContent.querySelector("#readingCorrectionList").innerHTML=`<section class="reading-correction-panel"><h3>Correction requests</h3>${corrections.length?corrections.map(c=>`<article><div><strong>${escapeHtml(c.meterName)}</strong><small>${escapeHtml(c.propertyName)} · ${escapeHtml(c.readingDate)}</small></div><div><span>Original</span><strong>${c.originalCurrentReading}</strong><span>Corrected</span><strong>${c.correctedCurrentReading}</strong></div><div><span class="status-pill ${escapeHtml(c.status)}">${escapeHtml(c.status)}</span><small>${escapeHtml(c.reason)}</small></div>${c.status==="pending"?`<div><button class="button button-primary" data-correction-review="${escapeHtml(c.id)}" data-correction-status="approved">Approve</button><button class="button button-secondary" data-correction-review="${escapeHtml(c.id)}" data-correction-status="rejected">Reject</button></div>`:""}</article>`).join(""):`<p class="empty-inline">No correction requests.</p>`}</section>`;moduleContent.querySelectorAll("[data-reading-verify]").forEach(button=>button.addEventListener("click",async()=>{const status=button.dataset.readingStatus,reason=status==="rejected"?prompt("Rejection reason"):prompt("Verification note (optional)")||"";if(status==="rejected"&&!reason)return;try{await api(`/api/electricity/readings/${button.dataset.readingVerify}/verify`,{method:"PATCH",body:JSON.stringify({status,reason})});showToast(`Reading ${status}.`);await loadReadingHistory();}catch(error){showToast(error.message,"error");}}));moduleContent.querySelectorAll("[data-correction-reading]").forEach(button=>button.addEventListener("click",()=>{const output=moduleContent.querySelector("#electricityActionOutput");output.innerHTML=`<section class="electricity-action-card"><h3>Request reading correction</h3><form id="readingCorrectionForm"><label>Corrected current reading<input name="correctedCurrentReading" type="number" min="0" step=".001" required></label><label>Mandatory correction reason<textarea name="reason" maxlength="1000" required></textarea></label><button class="button button-primary" type="submit">Submit correction request</button></form></section>`;output.querySelector("#readingCorrectionForm").addEventListener("submit",async event=>{event.preventDefault();try{await api(`/api/electricity/readings/${button.dataset.correctionReading}/corrections`,{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))});showToast("Correction request submitted.");await loadReadingHistory();}catch(error){showToast(error.message,"error");}});}));moduleContent.querySelectorAll("[data-correction-review]").forEach(button=>button.addEventListener("click",async()=>{const status=button.dataset.correctionStatus,reviewReason=status==="rejected"?prompt("Rejection reason"):prompt("Approval note (optional)")||"";if(status==="rejected"&&!reviewReason)return;try{await api(`/api/electricity/corrections/${button.dataset.correctionReview}/review`,{method:"PATCH",body:JSON.stringify({status,reviewReason})});showToast(`Correction ${status}.`);await loadReadingHistory();}catch(error){showToast(error.message,"error");}}));}catch(error){moduleContent.querySelector("#readingHistoryList").innerHTML=`<p class="error-inline">${escapeHtml(error.message)}</p>`;}};loadReadingHistory();      moduleContent.querySelector("#readingHistoryFilters")?.addEventListener("submit",event=>{event.preventDefault();loadReadingHistory(Object.fromEntries(new FormData(event.currentTarget).entries()));});
      moduleContent.querySelectorAll("[data-meter-correct]").forEach(button=>button.addEventListener("click",()=>{
        const meterId=button.dataset.meterCorrect,filters=moduleContent.querySelector("#readingHistoryFilters"),panel=moduleContent.querySelector(".reading-history-panel");
        if(filters)filters.elements.meterId.value=meterId;
        if(panel)panel.open=true;
        loadReadingHistory({meterId});
        panel?.scrollIntoView({behavior:"smooth",block:"start"});
      }));
      moduleContent.querySelectorAll("[data-meter-status]").forEach(select=>select.addEventListener("change",async event=>{const status=event.currentTarget.value,effectiveDate=prompt("Effective date (YYYY-MM-DD)",new Date().toISOString().slice(0,10));if(!effectiveDate)return;try{await api(`/api/electricity/meters/${event.currentTarget.dataset.meterStatus}/status`,{method:"PATCH",body:JSON.stringify({status,effectiveDate})});showToast("Meter status updated.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}}));
      moduleContent.querySelectorAll("[data-meter-history]").forEach(button=>button.addEventListener("click",async()=>{const output=moduleContent.querySelector("#electricityActionOutput");output.innerHTML=`<section class="electricity-action-card"><h3>Meter history</h3><p>Loading…</p></section>`;try{const [readings,audit]=await Promise.all([api(`/api/electricity/readings?meterId=${button.dataset.meterHistory}`),api(`/api/electricity/audit?meterId=${button.dataset.meterHistory}`)]);output.innerHTML=`<section class="electricity-action-card"><h3>Meter history</h3><h4>Readings</h4>${readings.map(r=>`<p>${escapeHtml(r.readingDate)} · ${r.previousReading} → ${r.currentReading} · ${r.consumption} units</p>`).join("")||`<p>No readings.</p>`}<h4>Audit</h4>${audit.map(a=>`<p><strong>${escapeHtml(a.action)}</strong> · ${escapeHtml(a.details)} · ${escapeHtml(new Date(a.createdAt).toLocaleString())}</p>`).join("")||`<p>No audit history.</p>`}</section>`;}catch(error){output.innerHTML=`<p class="error-inline">${escapeHtml(error.message)}</p>`;}}));
      moduleContent.querySelectorAll("[data-meter-reading]").forEach(button=>button.addEventListener("click",()=>{const meter=meters.find(m=>m.id===button.dataset.meterReading),output=moduleContent.querySelector("#electricityActionOutput");output.innerHTML=`<section class="electricity-action-card"><h3>Add meter reading</h3><div class="reading-reference"><span>Previous reading</span><strong>${meter?.currentReading||0}</strong><small>${escapeHtml(meter?.meterName||"Meter")} · factor ${meter?.meterFactor||1}</small></div><form id="electricityReadingForm"><label>Reading date<input name="readingDate" type="date" max="${new Date().toISOString().slice(0,10)}" required></label><label>Current reading<input name="currentReading" type="number" min="0" step=".001" required></label><label>Meter factor<input name="meterFactor" type="number" min=".0001" step=".0001" value="${meter?.meterFactor||1}" required></label><label>Reading photograph / proof<input name="proof" type="file" accept=".pdf,.jpg,.jpeg,.png,image/jpeg,image/png,application/pdf"></label><label class="reading-verification-toggle"><input name="verificationConfirmed" type="checkbox"> I verified this reading and confirmed any suspicious or lower value.</label><button class="button button-primary" type="submit">Save reading</button></form></section>`;output.querySelector("#electricityReadingForm").addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,file=form.elements.proof.files[0],body=Object.fromEntries(new FormData(form).entries());body.verificationConfirmed=form.elements.verificationConfirmed.checked;if(file){if(file.size>5*1024*1024){showToast("Reading proof must be 5 MB or smaller.","error");return;}body.proofBase64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);});body.proofMime=file.type;body.proofName=file.name;}try{await api(`/api/electricity/meters/${button.dataset.meterReading}/readings`,{method:"POST",body:JSON.stringify(body)});showToast("Reading saved.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}});})); 
      moduleContent.querySelectorAll("[data-meter-replace]").forEach(button=>button.addEventListener("click",()=>{const output=moduleContent.querySelector("#electricityActionOutput");output.innerHTML=`<section class="electricity-action-card"><h3>Replace meter</h3><form id="electricityReplaceForm"><label>New meter name<input name="meterName" required></label><label>Serial number<input name="serialNumber" required></label><label>Effective date<input name="effectiveDate" type="date" required></label><label>Initial reading<input name="initialReading" type="number" min="0" step=".001" required></label><label>Meter factor<input name="meterFactor" type="number" min=".0001" step=".0001" value="1" required></label><button class="button button-primary" type="submit">Replace meter</button></form></section>`;output.querySelector("#electricityReplaceForm").addEventListener("submit",async event=>{event.preventDefault();if(!confirm("Replace this meter? Previous readings and billing records will remain unchanged."))return;try{await api(`/api/electricity/meters/${button.dataset.meterReplace}/replace`,{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))});showToast("Meter replaced.");await renderElectricityDashboard(moduleContent);}catch(error){showToast(error.message,"error");}});}));
    } catch(error) {
      moduleContent.innerHTML=`<section class="electricity-dashboard"><div class="error-state"><h3>Electricity workspace could not be loaded</h3><p>${escapeHtml(error.message)}</p><button class="button button-secondary" id="retryElectricity" type="button">Retry</button></div></section>`;
      moduleContent.querySelector("#retryElectricity")?.addEventListener("click",()=>renderElectricityDashboard(moduleContent));
    }
  }

  async function renderResidentProfileDashboard(moduleContent) {
    const role = state.user.role;
    moduleContent.innerHTML = `<section class="resident-profile-dashboard"><div class="loading-state">Loading resident profiles…</div></section>`;
    try {
      const profiles = await api("/api/resident-profiles");
      const requestedResidentId = moduleContent.dataset.selectedResidentId;
      const selectedProfile = profiles.find(p => p.residentId === requestedResidentId) || profiles[0];
      const selectedId = selectedProfile?.residentId;
      const [documents, notifications] = selectedId ? await Promise.all([
        api(`/api/resident-documents?residentId=${encodeURIComponent(selectedId)}`),
        api("/api/resident-document-notifications")
      ]) : [[],[]];
      const profile = selectedProfile || null;
      const statusText = s => ({pending:"Pending",approved:"Approved",rejected:"Rejected",expired:"Expired"}[s] || s);
      const profileSelector = ["owner","staff"].includes(role) && profiles.length ? `<label class="resident-profile-selector">Resident<select id="residentProfileSelect">${profiles.map(p => `<option value="${escapeHtml(p.residentId)}">${escapeHtml(p.fullName)} · ${escapeHtml(p.propertyName || "No active stay")} · Room ${escapeHtml(p.room || "—")}</option>`).join("")}</select></label>` : "";
      const residentProfileForm = profile ? `<form id="residentProfileForm" class="resident-profile-form">
        <div class="resident-profile-section-heading"><span>${iconMarkup("users",18)}</span><div><h3>Personal & contact details</h3><p>Keep contact and emergency information current.</p></div></div>
        <div class="resident-profile-grid"><label>Full name<input value="${escapeHtml(profile.fullName)}" disabled></label><label>Phone<input value="${escapeHtml(profile.phone)}" disabled></label><label>Contact phone<input name="contactPhone" maxlength="30" value="${escapeHtml(profile.contactPhone)}"></label><label>Email<input name="email" type="email" maxlength="254" value="${escapeHtml(profile.email)}"></label><label>Preferred language<input name="preferredLanguage" maxlength="60" value="${escapeHtml(profile.preferredLanguage)}" placeholder="e.g. English"></label><label>Home address<textarea name="address" maxlength="500" placeholder="Current address">${escapeHtml(profile.address)}</textarea></label></div>
        <div class="resident-profile-section-heading"><span>${iconMarkup("shield",18)}</span><div><h3>Emergency contact</h3><p>Who should be contacted in an emergency?</p></div></div>
        <div class="resident-profile-grid"><label>Emergency contact name<input name="emergencyName" maxlength="100" value="${escapeHtml(profile.emergencyName)}"></label><label>Phone<input name="emergencyPhone" maxlength="30" value="${escapeHtml(profile.emergencyPhone)}"></label><label>Relationship<input name="emergencyRelation" maxlength="60" value="${escapeHtml(profile.emergencyRelation)}"></label></div>
        <div class="resident-profile-section-heading"><span>${iconMarkup("building",18)}</span><div><h3>Occupation & guarantor</h3><p>Employment and guarantor details for property records.</p></div></div>
        <div class="resident-profile-grid"><label>Occupation<input name="occupation" maxlength="120" value="${escapeHtml(profile.occupation)}"></label><label>Employer<input name="employer" maxlength="150" value="${escapeHtml(profile.employer)}"></label><label>Guarantor name<input name="guarantorName" maxlength="100" value="${escapeHtml(profile.guarantorName)}"></label><label>Guarantor phone<input name="guarantorPhone" maxlength="30" value="${escapeHtml(profile.guarantorPhone)}"></label><label>Guarantor relationship<input name="guarantorRelation" maxlength="60" value="${escapeHtml(profile.guarantorRelation)}"></label><label>Guarantor address<textarea name="guarantorAddress" maxlength="500">${escapeHtml(profile.guarantorAddress)}</textarea></label></div>
        <div class="resident-profile-save"><span>Profile changes are recorded in the audit history.</span><button class="button button-primary" type="submit">${iconMarkup("check",15)} Save profile</button></div>
      </form>` : `<div class="empty-state">No active resident profile was found.</div>`;
      const ownerProfileSummary = profile ? `<section class="resident-profile-overview"><div class="resident-profile-section-heading"><span>${iconMarkup("users",18)}</span><div><h3>Selected resident</h3><p>Resident profile details are maintained by the resident account.</p></div></div><div class="resident-profile-overview-grid"><article><span>Resident</span><strong>${escapeHtml(profile.fullName)}</strong><small>${escapeHtml(profile.phone || "No phone on record")}</small></article><article><span>Property</span><strong>${escapeHtml(profile.propertyName || "No active stay")}</strong><small>${profile.room ? `Room ${escapeHtml(profile.room)}` : "No room assigned"}</small></article><article><span>Stay status</span><strong>${escapeHtml(profile.stayStatus || "No active stay")}</strong><small>${profile.stayId ? "Active stay linked" : "Profile without active stay"}</small></article></div><div class="resident-profile-managed-note">${iconMarkup("shield",16)} Personal contact, emergency, occupation and guarantor fields are managed on the Resident dashboard.</div></section>` : `<div class="empty-state">No active resident profile was found.</div>`;
      const profileForm = role === "resident" ? residentProfileForm : ownerProfileSummary;
      const documentRows = documents.map(d => `<article class="resident-document-row"><span class="resident-document-icon">${iconMarkup(d.documentType === "rental_agreement" ? "clipboard" : "shield",18)}</span><div><strong>${escapeHtml(d.title)}</strong><small>${escapeHtml(d.originalName)} · ${escapeHtml(d.documentType.replace(/_/g," "))}</small>${d.expiryDate ? `<small>Expires ${escapeHtml(validDateForDisplay(d.expiryDate))}</small>` : ""}${d.rejectionReason ? `<small class="document-rejection">Rejected: ${escapeHtml(d.rejectionReason)}</small>` : ""}</div><span class="status-pill ${escapeHtml(d.status)}">${escapeHtml(statusText(d.status))}</span><div class="resident-document-actions"><a class="button button-secondary" href="/api/resident-documents/${encodeURIComponent(d.id)}/download" target="_blank" rel="noopener">Download</a><label class="button button-secondary resident-replace-button">Replace<input type="file" accept=".pdf,.jpg,.jpeg,.png" data-doc-replace="${escapeHtml(d.id)}" hidden></label>${["owner","staff"].includes(role) && d.status === "pending" ? `<button class="button button-primary" data-doc-verify="${escapeHtml(d.id)}" data-doc-status="approved">Approve</button><button class="button button-secondary" data-doc-verify="${escapeHtml(d.id)}" data-doc-status="rejected">Reject</button>` : ""}<button class="button button-secondary" data-doc-delete="${escapeHtml(d.id)}">Delete</button></div></article>`).join("");
      const uploadForm = role === "resident" && profile?.stayId ? `<details class="resident-document-upload" open><summary><span class="resident-upload-summary-icon">${iconMarkup("plus",17)}</span><span><strong>Upload a document</strong><small>PDF, JPEG or PNG · maximum 5 MB</small></span><span class="resident-upload-chevron">${iconMarkup("chevron-down",16)}</span></summary><form id="residentDocumentUpload" class="resident-document-upload-form"><div class="resident-upload-fields"><label>Document type<select name="documentType" required><option value="identity_proof">Identity proof</option><option value="address_proof">Address proof</option><option value="rental_agreement">Rental agreement</option><option value="guarantor_document">Guarantor document</option></select></label><label>Document title<input name="title" required maxlength="150" placeholder="e.g. Aadhaar card"></label><label>Expiry date<input name="expiryDate" type="date"></label><label class="resident-file-field">Choose file<span class="resident-file-control">${iconMarkup("arrow-up-right",16)}<span>Choose PDF, JPEG or PNG</span><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required></span><small class="resident-file-name">No file selected</small></label></div><div class="resident-upload-progress" hidden><span></span><small>Preparing secure upload…</small></div><div class="resident-upload-actions"><span>Files are stored privately and checked before verification.</span><button class="button button-primary" type="submit">${iconMarkup("arrow-up-right",15)} Upload document</button></div></form></details>` : "";
      const pendingCount = documents.filter(d => d.status === "pending").length;
      const expiringCount = documents.filter(d => d.expiryDate && new Date(d.expiryDate) <= new Date(Date.now() + 30*86400000)).length;
      moduleContent.innerHTML = `<section class="resident-profile-dashboard">
        <div class="resident-profile-heading"><div><p class="eyebrow">RESIDENT PROFILE & DOCUMENTS</p><h2>${role === "resident" ? "Your profile & documents" : "Resident profiles & documents"}</h2><p>${role === "resident" ? "Keep your details current, upload private documents and track verification." : "Review resident details, verify documents and monitor pending or expiring records."}</p></div><span>${iconMarkup("users",24)}</span></div>
        ${profileSelector}
        <div class="resident-profile-summary"><article><span>Documents</span><strong>${documents.length}</strong><small>Stored securely</small></article><article><span>Pending review</span><strong>${pendingCount}</strong><small>Awaiting verification</small></article><article><span>Expiring soon</span><strong>${expiringCount}</strong><small>Within 30 days</small></article></div>
        <div class="resident-profile-layout"><div>${profileForm}</div><aside>${uploadForm}<section class="resident-document-list"><div class="resident-document-list-heading"><h3>${role === "resident" ? "Your documents" : "Resident documents"}</h3><p>${documents.length} stored record${documents.length === 1 ? "" : "s"}</p></div>${documentRows || `<div class="empty-state">No documents uploaded yet.</div>`}</section></aside></div>
        ${notifications.length ? `<section class="resident-document-notifications"><h3>Document notifications</h3>${notifications.slice(0,8).map(n => `<article><strong>${escapeHtml(n.type.replace(/_/g," "))}</strong><p>${escapeHtml(n.message)}</p><small>${escapeHtml(new Date(n.createdAt).toLocaleString())}</small></article>`).join("")}</section>` : ""}
      </section>`;
      const select = moduleContent.querySelector("#residentProfileSelect");
      select?.addEventListener("change", event => {
        moduleContent.dataset.selectedResidentId = event.currentTarget.value;
        renderResidentProfileDashboard(moduleContent);
      });
      moduleContent.querySelector("#residentProfileForm")?.addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = Object.fromEntries(new FormData(form).entries());
        try { await api(`/api/resident-profiles/${selectedId}`,{method:"PUT",body:JSON.stringify(body)}); showToast("Resident profile saved."); await renderResidentProfileDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); }
      });
      moduleContent.querySelector("#residentDocumentUpload")?.addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const file = form.elements.file.files[0];
        if (!file || file.size > 5*1024*1024) { showToast("Choose a file no larger than 5 MB.","error"); return; }
        const progress = moduleContent.querySelector(".resident-upload-progress");
        progress.hidden = false;
        progress.classList.add("active");
        const base64 = await new Promise((resolve,reject) => { const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result).split(",")[1]); reader.onerror=reject; reader.readAsDataURL(file); });
        try { await api("/api/resident-documents",{method:"POST",body:JSON.stringify({ residentId:selectedId, stayId:profile.stayId, documentType:form.elements.documentType.value, title:form.elements.title.value, expiryDate:form.elements.expiryDate.value, fileName:file.name, mimeType:file.type, base64 })}); showToast("Document uploaded."); await renderResidentProfileDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); } finally { progress.hidden=true; progress.classList.remove("active"); }
      });
      const fileInput = moduleContent.querySelector("#residentDocumentUpload input[type='file']");
      fileInput?.addEventListener("change", event => {
        const name = event.currentTarget.files[0]?.name;
        const label = moduleContent.querySelector(".resident-file-name");
        if (label) label.textContent = name || "No file selected";
      });
      moduleContent.querySelectorAll("[data-doc-delete]").forEach(button => button.addEventListener("click", async () => {
        if (!confirm("Delete this document? This action is recorded in audit history.")) return;
        try { await api(`/api/resident-documents/${button.dataset.docDelete}`,{method:"DELETE"}); showToast("Document deleted."); await renderResidentProfileDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); }
      }));
      moduleContent.querySelectorAll("[data-doc-replace]").forEach(input => input.addEventListener("change", async event => {
        const file = event.currentTarget.files[0];
        if (!file || file.size > 5*1024*1024) { showToast("Choose a file no larger than 5 MB.","error"); return; }
        const base64 = await new Promise((resolve,reject) => { const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result).split(",")[1]); reader.onerror=reject; reader.readAsDataURL(file); });
        const oldDocument = documents.find(d => d.id === event.currentTarget.dataset.docReplace);
        try {
          await api("/api/resident-documents",{method:"POST",body:JSON.stringify({ residentId:selectedId, stayId:profile.stayId, replaceDocumentId:oldDocument.id, documentType:oldDocument.documentType, title:oldDocument.title, expiryDate:oldDocument.expiryDate || "", fileName:file.name, mimeType:file.type, base64 })});
          showToast("Document replaced."); await renderResidentProfileDashboard(moduleContent);
        } catch(error) { showToast(error.message,"error"); }
      }));
      moduleContent.querySelectorAll("[data-doc-verify]").forEach(button => button.addEventListener("click", async () => {
        const status = button.dataset.docStatus;
        const reason = status === "rejected" ? prompt("Rejection reason") : "";
        if (status === "rejected" && !reason) return;
        try { await api(`/api/resident-documents/${button.dataset.docVerify}/verify`,{method:"PATCH",body:JSON.stringify({status,reason})}); showToast(`Document ${status}.`); await renderResidentProfileDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); }
      }));
    } catch(error) {
      moduleContent.innerHTML = `<section class="resident-profile-dashboard"><div class="error-state"><h3>Resident profile could not be loaded</h3><p>${escapeHtml(error.message)}</p><button class="button button-secondary" id="retryResidentProfile" type="button">Retry</button></div></section>`;
      moduleContent.querySelector("#retryResidentProfile")?.addEventListener("click", () => renderResidentProfileDashboard(moduleContent));
    }
  }

  async function renderVisitorDashboard(moduleContent) {
    const role = state.user.role;
    const filters = arguments[1] || {};
    moduleContent.innerHTML = `<section class="visitor-dashboard"><div class="loading-state">Loading visitor records…</div></section>`;
    try {
      const params = new URLSearchParams();
      if (filters.search) params.set("search", filters.search);
      if (filters.propertyId) params.set("propertyId", filters.propertyId);
      if (filters.date) params.set("date", filters.date);
      if (filters.status) params.set("status", filters.status);
      const [visitors, checkedInVisitors, activeStay, residentStays, blacklist, policyList, notifications] = await Promise.all([
        api(`/api/visitors${params.size ? `?${params}` : ""}`),
        api("/api/visitors?status=checked_in"),
        role === "resident" ? api("/api/occupier/stay") : Promise.resolve(null),
        role === "staff" ? api("/api/residents") : Promise.resolve([]),
        role === "owner" ? api("/api/visitor-blacklist") : Promise.resolve([]),
        role === "owner" ? Promise.all(state.properties.map(property => api(`/api/properties/${property.id}/visitor-policy`))) : Promise.resolve([]),
        ["staff","resident"].includes(role) ? api("/api/visitor-notifications") : Promise.resolve([])
      ]);
      const policy = policyList[0] || null;
      const policyPropertyOptions = state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("");
      const statusText = s => ({pending:"Pending",approved:"Approved",rejected:"Rejected",checked_in:"Checked in",checked_out:"Checked out"}[s] || s);
      const isOverdue = v => {
        if (v.status !== "checked_in") return false;
        const due = new Date(`${v.visitDate}T${v.expectedTime}:00`).getTime() + v.validityMinutes * 60000;
        return Date.now() > due;
      };
      const propertyOptions = role === "owner" ? state.properties : [...new Map(visitors.map(v => [v.propertyId, { id:v.propertyId, name:v.propertyName }])).values()];
      const filterPropertyOptions = propertyOptions.map(p => {
        const id = p.id || p.propertyId;
        const name = p.name || p.property;
        return `<option value="${escapeHtml(id)}" ${filters.propertyId === id ? "selected" : ""}>${escapeHtml(name)}</option>`;
      }).join("");
      const overdueCount = visitors.filter(isOverdue).length;
      const pendingCount = visitors.filter(v => v.status === "pending").length;
      const approvedCount = visitors.filter(v => v.status === "approved").length;
      const checkedInCount = checkedInVisitors.length;
      const summaryCards = [
        ["Pending", pendingCount, "Awaiting review", "pending"],
        ["Approved", approvedCount, "Visitor codes ready", "approved"],
        ["Checked in", checkedInCount, "Currently on property", "checked_in"],
        ["Overdue", overdueCount, "Needs check-out", "overdue"]
      ].map(([label,value,note,tone]) => `<article class="visitor-summary-card tone-${tone}"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
      const rows = visitors.map(v => `<article class="visitor-row ${isOverdue(v) ? "visitor-overdue" : ""}">
        <div class="visitor-row-main"><span class="visitor-avatar" aria-hidden="true">${escapeHtml((v.visitorName || "?").split(/\s+/).slice(0,2).map(p => p[0]).join("").toUpperCase())}</span><div><strong>${escapeHtml(v.visitorName)}</strong><small>${escapeHtml(v.phone)} · ${escapeHtml(v.propertyName)}</small></div></div>
        <div class="visitor-row-detail"><span>Visiting</span><strong>${escapeHtml(v.residentName)} · Room ${escapeHtml(v.room)}</strong><small>${escapeHtml(validDateForDisplay(v.visitDate))} at ${escapeHtml(v.expectedTime)}</small></div>
        <div class="visitor-row-status"><span class="status-pill ${escapeHtml(v.status)}">${escapeHtml(statusText(v.status))}</span>${isOverdue(v) ? `<span class="status-pill overdue">Overdue</span>` : ""}</div>
        <div class="visitor-row-actions">${["owner","staff"].includes(role) && v.status === "pending" ? `<button class="button button-primary" data-v-decision="${escapeHtml(v.id)}" data-v-status="approved">Approve</button><button class="button button-secondary" data-v-decision="${escapeHtml(v.id)}" data-v-status="rejected">Reject</button>` : ""}${["owner","resident"].includes(role) && v.status === "approved" ? `<button class="button button-primary" data-v-pass="${escapeHtml(v.id)}">View visitor code</button>` : ""}${["owner","staff"].includes(role) ? `<button class="button button-secondary" data-v-audit="${escapeHtml(v.id)}">View audit</button>` : ""}</div>
      </article>`).join("");
      const checkedIn = checkedInVisitors;
      const monitor = checkedIn.length ? `<section class="visitor-monitor"><div class="visitor-panel-heading"><div><span class="visitor-panel-icon">${iconMarkup("users",16)}</span><div><h3>Currently checked in</h3><p>${checkedIn.length} visitor${checkedIn.length === 1 ? "" : "s"} on property now</p></div></div></div>${checkedIn.map(v => `<article class="${isOverdue(v) ? "visitor-overdue" : ""}"><div><strong>${escapeHtml(v.visitorName)}</strong><small>${escapeHtml(v.residentName)} · Room ${escapeHtml(v.room)} · ${escapeHtml(v.propertyName)}</small><small>Checked in ${escapeHtml(v.checkedInAt ? new Date(v.checkedInAt).toLocaleString() : "")}</small></div>${isOverdue(v) ? `<span class="status-pill overdue">Overdue</span>` : `<span class="status-pill checked_in">Present</span>`}</article>`).join("")}</section>` : "";
      const notificationPanel = ["staff","resident"].includes(role) ? `<section class="visitor-notifications"><div class="visitor-panel-heading"><div><span class="visitor-panel-icon">${iconMarkup("bell",16)}</span><div><h3>Recent activity</h3><p>Visitor updates for your account</p></div></div></div>${notifications.length ? notifications.slice(0,6).map(n => `<article><span class="notification-dot"></span><div><strong>${escapeHtml(n.type.replace(/_/g," "))}</strong><p>${escapeHtml(n.message)}</p><small>${escapeHtml(new Date(n.createdAt).toLocaleString())}</small></div></article>`).join("") : `<p class="empty-inline">No visitor notifications.</p>`}</section>` : "";
      let registration = "";
      if (role === "resident" && activeStay.hasActiveStay) {
        registration = `<details class="visitor-action-panel" open><summary><span class="visitor-panel-icon">${iconMarkup("plus",17)}</span><span><strong>Pre-register a visitor</strong><small>Send a request for owner approval before arrival</small></span><span class="visitor-summary-chevron">${iconMarkup("chevron-down",16)}</span></summary><form id="visitorRegisterForm" class="visitor-form"><input type="hidden" name="stayId" value="${escapeHtml(activeStay.id)}"><div><label>Visitor name<input name="visitorName" required maxlength="100"></label><label>Phone<input name="phone" required maxlength="30"></label><label>Photo ID type<input name="photoIdType" maxlength="60"></label><label>Photo ID number<input name="photoIdNumber" maxlength="100"></label><label>Vehicle details<input name="vehicleDetails" maxlength="100"></label><label>Visit purpose<textarea name="purpose" required maxlength="500"></textarea></label><label>Visit date<input name="visitDate" type="date" required></label><label>Expected time<input name="expectedTime" type="time" required></label></div><button class="button button-primary" type="submit">Submit visitor request</button></form></details>`;
      } else if (role === "staff") {
        registration = `<details class="visitor-action-panel"><summary><span class="visitor-panel-icon">${iconMarkup("plus",17)}</span><span><strong>Register walk-in visitor</strong><small>Link a visitor to a resident stay and room</small></span><span class="visitor-summary-chevron">${iconMarkup("chevron-down",16)}</span></summary><form id="visitorRegisterForm" class="visitor-form"><label>Resident / stay<select name="stayId" required>${residentStays.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.resident?.name || (typeof s.resident === "string" ? s.resident : "Resident unavailable"))} · ${escapeHtml(s.property)} · Room ${escapeHtml(s.room)}</option>`).join("")}</select></label><div><label>Visitor name<input name="visitorName" required maxlength="100"></label><label>Phone<input name="phone" required maxlength="30"></label><label>Photo ID type<input name="photoIdType" maxlength="60"></label><label>Photo ID number<input name="photoIdNumber" maxlength="100"></label><label>Vehicle details<input name="vehicleDetails" maxlength="100"></label><label>Visit purpose<textarea name="purpose" required maxlength="500"></textarea></label><label>Visit date<input name="visitDate" type="date" required></label><label>Expected time<input name="expectedTime" type="time" required></label></div><button class="button button-primary" type="submit">Register walk-in</button></form></details>`;
      }
      const scanner = role === "staff" ? `<section class="visitor-scanner"><div class="visitor-panel-heading"><div><span class="visitor-panel-icon">${iconMarkup("key",16)}</span><div><h3>4-digit visitor code</h3><p>Enter the code shown by the visitor to verify access</p></div></div></div><div class="visitor-code-entry"><label>Visitor code<input id="visitorPassCode" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="0000"></label><button class="button button-primary" id="verifyVisitorPass" type="button">${iconMarkup("shield",15)} Verify code</button></div><div id="visitorVerification"></div></section>` : "";
      const tools = role === "owner" ? `<details class="visitor-action-panel visitor-owner-tools" open><summary><span class="visitor-panel-icon">${iconMarkup("settings",17)}</span><span><strong>Visitor policy & blacklist</strong><small>Configure property access rules and manage blocked visitors</small></span><span class="visitor-summary-chevron">${iconMarkup("chevron-down",16)}</span></summary><div class="visitor-owner-tools-content">
        <div class="visitor-settings-toolbar"><div><span class="visitor-settings-label">Property rules</span><strong>Choose a property to configure</strong><small>Policies are saved independently for each PG.</small></div><label>Property<select id="visitorPolicyProperty">${policyPropertyOptions}</select></label></div>
        <div class="visitor-settings-grid">
          <section class="visitor-policy-card"><div class="visitor-settings-card-heading"><span>${iconMarkup("shield",18)}</span><div><h3>Visitor policy</h3><p>Set when visitors may arrive and how long they may stay.</p></div></div><form id="visitorPolicyForm">
            <div class="visitor-time-grid"><label>Visiting start<input name="visitingStart" type="time" value="${policy?.visitingStart || "08:00"}"></label><label>Visiting end<input name="visitingEnd" type="time" value="${policy?.visitingEnd || "20:00"}"></label></div>
            <label>Maximum visit duration<span class="visitor-field-unit"><input name="maxDurationMinutes" type="number" min="30" max="1440" value="${policy?.maxDurationMinutes || 180}"><small>minutes</small></span></label>
            <div class="visitor-toggle-grid"><label class="visitor-toggle-card"><input name="requirePhotoId" type="checkbox" ${policy?.requirePhotoId ? "checked" : ""}><span><strong>Require photo ID</strong><small>Ask visitors to provide an ID at registration.</small></span></label><label class="visitor-toggle-card"><input name="allowWalkIn" type="checkbox" ${policy?.allowWalkIn ? "checked" : ""}><span><strong>Allow walk-in visitors</strong><small>Let staff register visitors without pre-approval.</small></span></label></div>
            <div class="visitor-policy-actions"><span>Changes apply to the selected property.</span><button class="button button-primary" type="submit">${iconMarkup("check",15)} Save policy</button></div>
          </form></section>
          <section class="visitor-blacklist-card"><div class="visitor-settings-card-heading"><span>${iconMarkup("shield",18)}</span><div><h3>Visitor blacklist</h3><p>Block a visitor by phone number from new approvals.</p></div></div><form id="visitorBlacklistForm" class="visitor-blacklist-form"><div class="visitor-blacklist-identity"><label>Name<input name="visitorName" required maxlength="100" placeholder="Visitor name"></label><label>Phone<input name="phone" required maxlength="30" placeholder="Phone number"></label></div><label class="visitor-blacklist-reason">Reason<textarea name="reason" required maxlength="500" placeholder="Why should this visitor be blocked?"></textarea></label><div class="visitor-blacklist-actions"><span>Blacklisting blocks new registrations and approvals for this phone number.</span><button class="button button-secondary" type="submit">${iconMarkup("plus",15)} Blacklist visitor</button></div></form><div class="visitor-blacklist-list">${blacklist.map(b => `<article><span class="visitor-blacklist-avatar">${escapeHtml((b.visitorName || "?").slice(0,1).toUpperCase())}</span><div><strong>${escapeHtml(b.visitorName)}</strong><small>${escapeHtml(b.phone)} · ${escapeHtml(b.reason)}</small></div></article>`).join("") || `<div class="visitor-blacklist-empty"><span>${iconMarkup("shield",18)}</span><strong>No blacklisted visitors</strong><small>Blocked visitors will appear here.</small></div>`}</div></section>
        </div>
      </div></details>` : "";
      const filtersMarkup = `<form id="visitorFilters" class="visitor-filters"><label>Search<input name="search" value="${escapeHtml(filters.search || "")}" placeholder="Name, phone, resident, room or property"></label><label>Property<select name="propertyId"><option value="">All properties</option>${filterPropertyOptions}</select></label><label>Date<input name="date" type="date" value="${escapeHtml(filters.date || "")}"></label><label>Status<select name="status"><option value="">All statuses</option>${["pending","approved","rejected","checked_in","checked_out"].map(s => `<option value="${s}" ${filters.status === s ? "selected" : ""}>${statusText(s)}</option>`).join("")}</select></label><button class="button button-secondary" type="submit">Apply filters</button></form>`;
      const roleTitle = role === "owner" ? "Visitor control room" : role === "resident" ? "Your visitor requests" : "Visitor check-in desk";
      const roleSubtitle = role === "owner" ? "Review requests, approve arrivals, monitor present visitors and keep access rules current." : role === "resident" ? "Pre-register guests, track approvals and open your approved 4-digit visitor code." : "Register walk-in visitors, verify 4-digit codes and manage check-in/check-out.";
      moduleContent.innerHTML = `<section class="visitor-dashboard">
        <div class="visitor-heading"><div><p class="eyebrow">VISITOR MANAGEMENT</p><h2>${roleTitle}</h2><p>${roleSubtitle}</p></div><span class="visitor-heading-icon">${iconMarkup("users",24)}</span></div>
        <div class="visitor-summary-grid">${summaryCards}</div>
        <div class="visitor-primary-grid">${registration}${scanner}${tools}</div>
        <div class="visitor-context-grid">${monitor}${notificationPanel}</div>
        ${filtersMarkup}
        <section class="visitor-list"><div class="visitor-list-heading"><div><h3>${role === "resident" ? "Visitor history" : "Visitor requests"}</h3><p>${visitors.length} record${visitors.length === 1 ? "" : "s"} in this view</p></div></div>${rows || `<div class="empty-state">No visitor records match this view.</div>`}</section>
        <div id="visitorAuditList" class="visitor-audit-list"></div><div id="visitorQrPass"></div>
      </section>`;
    } catch (error) {
      moduleContent.innerHTML = `<section class="visitor-dashboard"><div class="error-state"><h3>Visitor data could not be loaded</h3><p>${escapeHtml(error.message)}</p><button class="button button-secondary" id="retryVisitorLoad" type="button">Retry</button></div></section>`;
      moduleContent.querySelector("#retryVisitorLoad")?.addEventListener("click", () => renderVisitorDashboard(moduleContent));
      return;
    }
    moduleContent.querySelector("#visitorFilters")?.addEventListener("submit", event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget).entries());
      renderVisitorDashboard(moduleContent, values);
    });
    moduleContent.querySelector("#visitorRegisterForm")?.addEventListener("submit", async event => {
      event.preventDefault();
      try { await api("/api/visitors",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))}); showToast("Visitor request submitted."); await renderVisitorDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); }
    });
    moduleContent.querySelectorAll("[data-v-decision]").forEach(button => button.addEventListener("click", async () => {
      const decision = button.dataset.vStatus;
      const reason = decision === "rejected" ? prompt("Rejection reason") : "";
      if (decision === "rejected" && !reason) return;
      try { await api(`/api/visitors/${button.dataset.vDecision}/decision`,{method:"PATCH",body:JSON.stringify({decision,reason})}); showToast(`Visitor ${decision}.`); await renderVisitorDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); }
    }));
    moduleContent.querySelectorAll("[data-v-pass]").forEach(button => button.addEventListener("click", async () => {
      try {
        const result = await api(`/api/visitors/${button.dataset.vPass}/pass`);
        moduleContent.querySelector("#visitorQrPass").innerHTML = `<article class="visitor-pass"><div class="visitor-pass-heading"><span>${iconMarkup("key",20)}</span><div><h3>Approved visitor code</h3><p>${escapeHtml(result.visitor.visitorName)} · ${escapeHtml(result.visitor.visitDate)} ${escapeHtml(result.visitor.expectedTime)}</p></div></div><div class="visitor-pass-code" aria-label="4-digit visitor code">${escapeHtml(result.passCode)}</div><small>Show this 4-digit code at the property entrance.</small><button class="button button-secondary" type="button" data-copy-code="${escapeHtml(result.passCode)}">${iconMarkup("copy",15)} Copy code</button></article>`;
        moduleContent.querySelectorAll("[data-copy-code]").forEach(copy=>copy.addEventListener("click",async()=>{await navigator.clipboard.writeText(copy.dataset.copyCode);showToast("Visitor code copied.");}));
      } catch(error) { showToast(error.message,"error"); }
    }));
    const verifyCode = async code => {
      const output = moduleContent.querySelector("#visitorVerification");
      output.innerHTML = `<p>Verifying pass…</p>`;
      try {
        const v = await api("/api/visitors/verify",{method:"POST",body:JSON.stringify({code})});
        const action = v.status === "approved" ? "check-in" : v.status === "checked_in" ? "check-out" : "";
        output.innerHTML = `<p><strong>${escapeHtml(v.visitorName)}</strong> · ${escapeHtml(v.residentName)} · Room ${escapeHtml(v.room)} · ${escapeHtml(v.status)}</p>${action ? `<button class="button button-primary" data-entry="${action}" data-id="${escapeHtml(v.id)}">${action === "check-in" ? "Check in" : "Check out"}</button>` : ""}`;
        output.querySelectorAll("[data-entry]").forEach(b => b.addEventListener("click", async () => {
          try { await api(`/api/visitors/${b.dataset.id}/${b.dataset.entry}`,{method:"POST",body:JSON.stringify({code})}); showToast("Visitor entry updated."); await renderVisitorDashboard(moduleContent); } catch(error) { output.innerHTML = `<p class="error-inline">${escapeHtml(error.message)}</p>`; }
        }));
      } catch(error) { output.innerHTML = `<p class="error-inline">${escapeHtml(error.message)}</p>`; }
    };
    moduleContent.querySelector("#verifyVisitorPass")?.addEventListener("click", () => {
      const code = moduleContent.querySelector("#visitorPassCode").value.trim();
      if (!/^\d{4}$/.test(code)) {
        moduleContent.querySelector("#visitorVerification").innerHTML = `<p class="error-inline">Enter the 4-digit visitor code.</p>`;
        return;
      }
      verifyCode(code);
    });
    moduleContent.querySelectorAll("[data-v-audit]").forEach(button => button.addEventListener("click", async () => {
      const output = moduleContent.querySelector("#visitorAuditList");
      output.innerHTML = `<p>Loading audit history…</p>`;
      try {
        const audit = await api(`/api/visitors/${button.dataset.vAudit}/audit`);
        output.innerHTML = `<section class="visitor-audit"><h3>Complete visitor audit history</h3>${audit.length ? audit.map(a => `<article><strong>${escapeHtml(a.action)}</strong><small>${escapeHtml(a.actorRole)} · ${escapeHtml(validDateForDisplay(a.createdAt))}</small><p>${escapeHtml(a.details)}</p></article>`).join("") : `<p class="empty-inline">No audit history.</p>`}</section>`;
      } catch(error) { output.innerHTML = `<p class="error-inline">${escapeHtml(error.message)}</p>`; }
    }));
    moduleContent.querySelector("#visitorPolicyForm")?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form).entries());
      body.requirePhotoId = form.elements.requirePhotoId.checked;
      body.allowWalkIn = form.elements.allowWalkIn.checked;
      const propertyId = moduleContent.querySelector("#visitorPolicyProperty")?.value || state.properties[0]?.id;
      try { await api(`/api/properties/${propertyId}/visitor-policy`,{method:"PUT",body:JSON.stringify(body)}); showToast("Visitor policy saved."); } catch(error) { showToast(error.message,"error"); }
    });
    moduleContent.querySelector("#visitorPolicyProperty")?.addEventListener("change", async event => {
      const form = moduleContent.querySelector("#visitorPolicyForm");
      if (!form) return;
      try {
        const nextPolicy = await api(`/api/properties/${event.currentTarget.value}/visitor-policy`);
        form.elements.visitingStart.value = nextPolicy.visitingStart || "08:00";
        form.elements.visitingEnd.value = nextPolicy.visitingEnd || "20:00";
        form.elements.maxDurationMinutes.value = nextPolicy.maxDurationMinutes || 180;
        form.elements.requirePhotoId.checked = Boolean(nextPolicy.requirePhotoId);
        form.elements.allowWalkIn.checked = Boolean(nextPolicy.allowWalkIn);
      } catch(error) { showToast(error.message,"error"); }
    });
    moduleContent.querySelector("#visitorBlacklistForm")?.addEventListener("submit", async event => {
      event.preventDefault();
      try { await api("/api/visitor-blacklist",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget).entries()))}); showToast("Visitor blacklisted."); await renderVisitorDashboard(moduleContent); } catch(error) { showToast(error.message,"error"); }
    });
  }
  if (residentServicePages.includes(page)) return renderResidentServices(document.getElementById("moduleContent"), page);
  if (page === "Bookings & leads") return renderLeadsInbox(document.getElementById("moduleContent"));
  if (page === "Operations") return renderOperations(document.getElementById("moduleContent"));
  if (page === "Staff workspace") return renderStaffWorkspace(document.getElementById("moduleContent"));
  if (page === "Platform admin") return renderPlatformAdmin(document.getElementById("moduleContent"));
  const moduleContent = document.getElementById("moduleContent");
  if (page === "Properties") return renderPropertiesPage(moduleContent);
  if (page === "Residents") return renderResidentsPage(moduleContent);
  if (page === "Payments") return renderPayments(moduleContent);
  if (page === "Growth centre") return renderGrowthCentre(moduleContent);
  if (page === "Analytics") return renderAnalytics(moduleContent);
}

function setBreadcrumb(detailName = null) {
  const breadcrumbCurrent = document.getElementById("breadcrumbCurrent");
  const breadcrumbDetail = document.getElementById("breadcrumbDetail");
  const breadcrumbDetailSeparator = document.getElementById("breadcrumbDetailSeparator");
  const breadcrumbBack = document.getElementById("breadcrumbBack");
  if (breadcrumbCurrent) breadcrumbCurrent.textContent = state.page;
  if (breadcrumbDetail) {
    breadcrumbDetail.textContent = detailName || "";
    breadcrumbDetail.classList.toggle("hidden", !detailName);
  }
  if (breadcrumbDetailSeparator) breadcrumbDetailSeparator.classList.toggle("hidden", !detailName);
  if (breadcrumbBack) {
    breadcrumbBack.classList.toggle("hidden", state.page === "Overview" && !detailName);
  }
  state.routeDetail = detailName;
}

function setMobileNavigationOpen(open, { restoreFocus = false } = {}) {
  const sidebar = document.getElementById("sidebar");
  const scrim = document.getElementById("sidebarScrim");
  const menuButton = document.getElementById("menuButton");
  const mobileViewport = window.matchMedia("(max-width: 840px)").matches;
  const shouldOpen = open && mobileViewport;
  sidebar.classList.toggle("open", shouldOpen);
  scrim.classList.toggle("show", shouldOpen);
  sidebar.inert = mobileViewport && !shouldOpen;
  sidebar.setAttribute("aria-hidden", String(mobileViewport && !shouldOpen));
  menuButton.setAttribute("aria-expanded", String(shouldOpen));
  menuButton.setAttribute("aria-label", shouldOpen ? "Close menu" : "Open menu");
  if (shouldOpen) sidebar.querySelector(".nav-link:not(:disabled)")?.focus();
  else if (restoreFocus && mobileViewport) menuButton.focus();
}

function setWorkspaceMenuOpen(open, { restoreFocus = false } = {}) {
  const trigger = document.getElementById("workspaceSwitcher");
  const menu = document.getElementById("workspaceMenu");
  if (!trigger || !menu) return;
  trigger.setAttribute("aria-expanded", String(open));
  menu.hidden = !open;
  if (!open && restoreFocus) trigger.focus();
}

function setResidentServicesOpen(open) {
  const trigger = document.getElementById("residentServicesToggle");
  const menu = document.getElementById("residentServicesMenu");
  if (!trigger || !menu) return;
  trigger.setAttribute("aria-expanded", String(open));
  menu.hidden = !open;
}

function syncMobileNavigation() {
  const sidebar = document.getElementById("sidebar");
  if (!window.matchMedia("(max-width: 840px)").matches || !sidebar.classList.contains("open")) {
    setMobileNavigationOpen(false);
  }
}

function setPage(page, { historyMode = "push" } = {}) {
  const allowedPages = allowedWorkspacePages();
  if (!allowedPages.includes(page)) return;
  setWorkspaceMenuOpen(false);
  document.querySelectorAll("[data-workspace-page]").forEach(button => {
    if (button.dataset.workspacePage === page) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  document.querySelectorAll("[data-workspace-property]").forEach(button => {
    if (page === "Properties" && button.dataset.workspaceProperty === state.selectedPropertyId) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  const allPropertiesButton = document.querySelector("[data-workspace-all-properties]");
  if (allPropertiesButton && page === "Properties" && !state.selectedPropertyId) allPropertiesButton.setAttribute("aria-current", "true");
  else allPropertiesButton?.removeAttribute("aria-current");
  state.page = page;
  const isServicePage = residentServicePages.includes(page);
  setResidentServicesOpen(isServicePage);
  setBreadcrumb(null);
  if (page !== "Find a PG") state.publicProperty = null;
  if (historyMode !== "none") {
    const url = new URL(window.location.href);
    url.searchParams.delete("auth");
    url.searchParams.delete("role");
    url.searchParams.set("page", page);
    if (page !== "Find a PG") {
      url.searchParams.delete("property");
      url.searchParams.delete("q");
      url.searchParams.delete("city");
    }

    url.hash = "";
    history[historyMode === "replace" ? "replaceState" : "pushState"]({ page }, "", `${url.pathname}${url.search}${url.hash}`);
  }

  document.querySelectorAll(".nav-link, .mobile-nav-link").forEach(button => {
    const current = button.dataset.page === page;
    button.classList.toggle("active", current);
    if (current) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.getElementById("breadcrumbCurrent").textContent = page;
  const content = document.getElementById("pageContent");
  if (page === "Overview") {
    content.innerHTML = state.overviewMarkup;
    renderDashboard();
    bindDashboardActions();
  } else {
    const [title, description] = page === "Staff workspace" && state.user.role === "owner"
      ? ["Staff management", "Invite team members, review their activation status and manage access to your PGs."]
      : pageDescriptions[page] || [page, ""];
    const primaryAction = page === "Properties" && state.user.role === "owner"
      ? `<div class="heading-actions"><button class="button button-primary" id="modulePrimaryAction">${iconMarkup("plus", 15)} Add a property</button></div>`
      : page === "Bookings & leads" && state.user.role === "owner"
        ? `<div class="heading-actions"><button class="button button-primary" id="modulePrimaryAction">${iconMarkup("plus", 15)} Add enquiry</button></div>`
        : page === "Payments" && state.user.role === "owner"
          ? `<div class="heading-actions"><button class="button button-primary" id="modulePrimaryAction">${iconMarkup("plus", 15)} Record payment</button></div>`
          : "";
    const organizationName = state.dashboard?.organizationName || state.properties[0]?.name || state.user.organizationName || state.user.fullName;
    const pendingBanner = state.user.role === "owner" && state.user.status === "pending_review"
      ? `<div class="owner-review-banner">Your owner account is awaiting platform review. You can prepare private PG drafts; publishing and staff invitations are available after approval.</div>`
      : "";
    content.innerHTML = `<section class="page-heading"><div><p class="eyebrow"><span class="live-dot"></span> ${escapeHtml(organizationName.toUpperCase())}</p><h1>${escapeHtml(title)}</h1><p class="heading-subtitle">${escapeHtml(description)}</p></div>${primaryAction}</section>${pendingBanner}<div id="moduleContent"><section class="module-view loading-view"><h2>Loading ${escapeHtml(title.toLowerCase())}…</h2></section></div>`;
    renderModule(page).then(() => {
      if (state.page === page) decorateDashboardSections(document.getElementById("moduleContent"));
    }).catch(error => {
      showModuleError(page, error);
    });
    const primaryButton = document.getElementById("modulePrimaryAction");
    if (primaryButton) primaryButton.addEventListener("click", () => {
      if (page === "Bookings & leads") openLeadModal();
      else if (page === "Properties") document.getElementById("createPropertyModal").showModal();
      else if (page === "Payments") {
        const form = document.getElementById("recordPaymentForm");
        form?.scrollIntoView({ behavior: "smooth", block: "center" });
        form?.querySelector("select")?.focus();
      }
      decoratePageTitle(content, page);
      if (page === "Overview") decorateDashboardSections(content);
    });
  }
  document.querySelectorAll(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  document.getElementById("residentServicesToggle")?.classList.toggle("active", isServicePage);
  document.querySelectorAll(".mobile-nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  if (page !== "Find a PG") setBreadcrumb(null);
  setMobileNavigationOpen(false, { restoreFocus: document.getElementById("sidebar").classList.contains("open") });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

window.addEventListener("hashchange", () => {
  if (!state.page) return;
  renderModule(state.page);
});

function openLeadModal() {
  document.getElementById("leadModal").showModal();
}

function showModuleError(page, error) {
  const moduleContent = document.getElementById("moduleContent");
  if (state.page !== page || !moduleContent) return;
  moduleContent.innerHTML = `<section class="module-view error-state" role="alert"><h2>Couldn’t load this workspace</h2><p>${escapeHtml(error.message)}</p><button class="button button-secondary" type="button" id="retryModule">Try again ${iconMarkup("arrow-right", 14)}</button></section>`;
  moduleContent.querySelector("#retryModule").addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    moduleContent.innerHTML = `<section class="module-view loading-view"><h2>Loading ${escapeHtml(page.toLowerCase())}…</h2></section>`;
    try {
      await renderModule(page);
    } catch (retryError) {
      showModuleError(page, retryError);
    }
  });
}

function bindDashboardActions() {
  document.getElementById("addLeadButton").addEventListener("click", openLeadModal);
  document.getElementById("sharePageButton").addEventListener("click", async () => {
    const property = state.properties.find(item => item.active && item.published);
    if (!property) {
      showToast("Publish a PG listing before sharing it.");
      return;
    }
    const shareUrl = `${window.location.origin}/api/public/properties/${encodeURIComponent(property.slug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("Your public PG listing link has been copied.");
    } catch {
      showToast(`Public listing link: ${shareUrl}`);
    }
  });
  document.getElementById("addPropertyButton").addEventListener("click", () => document.getElementById("createPropertyModal").showModal());
}

function syncReportingMonthControl(month) {
  const picker = document.getElementById("globalMonthPicker");
  const label = document.getElementById("globalMonthLabel");
  if (!month) return;
  if (picker) picker.value = month;
  if (label) label.textContent = new Date(`${month}-01T12:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
}

function configureWorkspace() {
  const role = state.user.role;
  document.body.dataset.workspaceRole = role;
  const allowedPages = allowedWorkspacePages();
  const staffNavigation = document.querySelector('.nav-link[data-page="Staff workspace"]');
  if (staffNavigation) {
    staffNavigation.innerHTML = `<span class="nav-icon" data-lucide="users"></span>${role === "owner" ? "Staff management" : "Staff workspace"}`;
    hydrateLucideIcons(staffNavigation);
  }
  document.querySelectorAll(".nav-link, .mobile-nav-link").forEach(button => {
    const sidebarRole = button.dataset.sidebarRole;
    const roleMismatch = sidebarRole && sidebarRole !== role;
    const hidden = button.id === "residentServicesToggle"
      ? role !== "resident"
      : roleMismatch || !allowedPages.includes(button.dataset.page);
    button.hidden = hidden;
    button.classList.toggle("hidden", hidden);
  });
  const navLabels = document.querySelectorAll(".primary-nav .nav-label");
  const sectionLabels = {
    owner: ["PROPERTY MANAGEMENT", "GROWTH & INSIGHTS", "OTHER TOOLS"],
    resident: ["", "", "YOUR STAY"],
    staff: ["", "", "TEAM TASKS"],
    admin: ["", "", "PLATFORM TOOLS"]
  }[role] || [];
  const navGroups = [
    ["Overview", "Properties", "Residents", "Visitors", "Bookings & leads", "Payments", "Operations", "Mess menu", "Rates & notices"],
    ["Growth centre", "Analytics"],
    ["Find a PG", "Resident app", "Staff workspace", "Platform admin"]
  ];
  navLabels.forEach((label, index) => {
    label.textContent = sectionLabels[index] || "";
    label.hidden = !sectionLabels[index] || !navGroups[index].some(page => allowedPages.includes(page));
  });
  const datePicker = document.querySelector(".date-picker");
  datePicker.hidden = role !== "owner";
  datePicker.classList.toggle("hidden", role !== "owner");
  const notificationButton = document.querySelector(".notification-button");
  notificationButton?.addEventListener("click", async () => {
    const dialog = document.getElementById("notificationDialog");
    const list = document.getElementById("notificationDialogList");
    dialog?.showModal();
    if (!list) return;
    list.innerHTML = `<div class="loading-state">Loading notifications…</div>`;
    try {
      const notifications = await api("/api/dashboard-notifications");
      list.innerHTML = notifications.length ? notifications.map(n=>`<article class="notification-dialog-row"><span class="notification-source">${escapeHtml(n.source)}</span><div><strong>${escapeHtml(n.type.replace(/_/g," "))}</strong><p>${escapeHtml(n.message)}</p><small>${escapeHtml(new Date(n.createdAt).toLocaleString())}</small></div></article>`).join("") : `<div class="empty-state">No notifications for this dashboard.</div>`;
    } catch(error) { list.innerHTML=`<div class="error-state"><p>${escapeHtml(error.message)}</p></div>`; }
  });
  notificationButton.hidden = role === "admin";
  notificationButton.classList.toggle("hidden", role === "admin");
  const helpCard = document.querySelector(".help-card");
  helpCard.hidden = role !== "owner";
  helpCard.classList.toggle("hidden", role !== "owner");
  const pendingOwner = role === "owner" && state.user.status === "pending_review";
  const addLeadButton = document.getElementById("addLeadButton");
  if (addLeadButton) addLeadButton.classList.toggle("hidden", pendingOwner);
  const leadPreview = document.getElementById("leadPreview");
  if (leadPreview) leadPreview.classList.toggle("hidden", pendingOwner);
  const workspaceName = state.dashboard?.organizationName || state.user.fullName;
  document.querySelector(".workspace-copy strong").textContent = workspaceName;
  document.querySelector(".workspace-copy small").textContent = role === "owner"
    ? `${state.properties.length} ${state.properties.length === 1 ? "property" : "properties"}`
    : `${role[0].toUpperCase()}${role.slice(1)} workspace`;
  document.querySelector(".workspace-avatar").textContent = workspaceName.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  document.getElementById("workspaceMenuTitle").textContent = workspaceName;
  document.getElementById("workspaceMenuDescription").textContent = role === "owner"
    ? `${state.properties.length} ${state.properties.length === 1 ? "property" : "properties"} · Owner workspace`
    : `${role[0].toUpperCase()}${role.slice(1)} workspace`;
  const workspaceMenuOptions = document.getElementById("workspaceMenuOptions");
  if (role === "owner") {
    workspaceMenuOptions.innerHTML = `
      <p class="workspace-menu-section-title">SWITCH PROPERTY</p>
      ${state.properties.length ? state.properties.map(property => `<button type="button" data-workspace-property="${escapeHtml(property.id)}" ${property.id === state.selectedPropertyId ? 'aria-current="true"' : ""}>
        ${iconMarkup("building", 16)}<span><strong>${escapeHtml(property.name)}</strong><small>${escapeHtml(property.location)}, ${escapeHtml(property.city)}</small></span>
      </button>`).join("") : `<p class="workspace-menu-empty">Add a property to make it available here.</p>`}
      <button type="button" class="workspace-menu-all" data-workspace-all-properties>${iconMarkup("arrow-right", 16)}<span><strong>Browse all properties</strong><small>Open your property portfolio</small></span></button>`;
  } else {
    const shortcutPages = role === "resident" ? ["Find a PG", "Resident app"]
      : role === "staff" ? ["Staff workspace"]
        : ["Platform admin"];
    workspaceMenuOptions.innerHTML = shortcutPages.filter(page => allowedPages.includes(page)).map(page => `
      <button type="button" data-workspace-page="${escapeHtml(page)}" ${state.page === page ? 'aria-current="true"' : ""}>
        ${iconMarkup(page === "Find a PG" ? "search" : page === "Resident app" ? "heart" : page === "Staff workspace" ? "clipboard" : "shield", 16)}
        <span><strong>${escapeHtml(page === "Staff workspace" ? "My task queue" : page === "Resident app" ? "My Stay" : page)}</strong><small>${escapeHtml(pageDescriptions[page]?.[1] || "")}</small></span>
      </button>`).join("");
  }
  const helpGuidePages = role === "owner"
    ? ["Properties", "Bookings & leads", "Payments", "Operations"]
    : role === "resident" ? ["Find a PG", "Resident app"]
      : role === "staff" ? ["Staff workspace"]
        : ["Platform admin"];
  document.getElementById("helpGuideLinks").innerHTML = helpGuidePages.filter(page => allowedPages.includes(page)).map(page => `
    <button type="button" data-help-page="${escapeHtml(page)}">
      ${iconMarkup(page === "Properties" ? "building" : page === "Bookings & leads" ? "arrow-up-right" : page === "Payments" ? "wallet" : page === "Operations" ? "clipboard" : page === "Find a PG" ? "search" : page === "Resident app" ? "heart" : page === "Staff workspace" ? "users" : "shield", 16)}
      <span><strong>${escapeHtml(page === "Staff workspace" ? "My task queue" : page === "Resident app" ? "My Stay" : page)}</strong><small>${escapeHtml(pageDescriptions[page]?.[1] || "")}</small></span>${iconMarkup("arrow-right", 15)}
    </button>`).join("");
  const propertyCount = document.querySelector('[data-page="Properties"] .nav-count');
  if (propertyCount) propertyCount.textContent = String(state.properties.length);
  const operationsCount = document.querySelector('[data-page="Operations"] .alert-count');
  if (operationsCount) {
    const count = state.dashboard?.tasks.filter(task => task.page === "Operations").length || 0;
    operationsCount.textContent = String(count);
    operationsCount.hidden = count === 0;
    operationsCount.classList.toggle("hidden", count === 0);
  }
  const leadDot = document.querySelector('[data-page="Bookings & leads"] .nav-dot');
  if (leadDot) {
    const hasOpenLeads = state.leads.some(lead => !["Booking", "Lost"].includes(lead.status));
    leadDot.hidden = !hasOpenLeads;
    leadDot.classList.toggle("hidden", !hasOpenLeads);
  }
  syncReportingMonthControl(state.dashboard?.filters?.month || new Date().toISOString().slice(0, 7));
  const initials = state.user.fullName.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  document.querySelector(".profile-avatar").textContent = initials;
  document.querySelector(".avatar-small").textContent = initials;
  document.querySelector(".profile-copy strong").textContent = state.user.fullName;
  document.querySelector(".profile-copy small").textContent = `${role[0].toUpperCase()}${role.slice(1)} · ${state.user.status === "pending_review" ? "Pending review" : "Signed in"}`;
  document.getElementById("accountName").textContent = state.user.fullName;
  document.getElementById("accountEmail").textContent = state.user.email;
  document.getElementById("accountRole").textContent = `${role[0].toUpperCase()}${role.slice(1)} account${state.user.status === "pending_review" ? " · Pending platform review" : ""}`;
}

function bindAppEvents() {
  if (state.appEventsBound) return;
  state.appEventsBound = true;
  bindPasswordToggles(document.getElementById("changePasswordDialog"));
  document.querySelector(".sidebar .brand")?.addEventListener("click", event => {
    event.preventDefault();
    setPage("Overview");
  });
  document.addEventListener("input", event => {
    const input = event.target;
    if (!input.matches(".phone-digits")) return;
    const start = input.selectionStart;
    const digitsBeforeCaret = input.value.slice(0, start).replace(/[^0-9]/g, "").length;
    input.value = input.value.replace(/[^0-9]/g, "").slice(0, 10);
    input.setSelectionRange(digitsBeforeCaret, digitsBeforeCaret);
  }, true);
  document.addEventListener("paste", event => {
    const input = event.target;
    if (!input.matches(".phone-digits")) return;
    const text = event.clipboardData.getData("text").trim().replace(/^\+91[\s-]*/, "");
    let digits = text.replace(/[^0-9]/g, "");
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const available = 10 - (input.value.length - (end - start));
    event.preventDefault();
    input.setRangeText(digits.slice(0, available), start, end, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  document.getElementById("leadForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const releaseSubmit = beginFormSubmit(form, "Saving enquiry…");
    if (!releaseSubmit) return;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.phone = formatPhoneValue(payload.phone);
    payload.propertyId = payload.property;
    try {
      const lead = await api("/api/leads", { method: "POST", body: JSON.stringify(payload) });
      state.leads.unshift(lead);
      if (state.page === "Overview") renderLeads(state.leads);
      document.getElementById("leadModal").close();
      form.reset();
      showToast("Enquiry saved — your next follow-up starts here.");
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  });
  document.getElementById("cancelLead").addEventListener("click", () => document.getElementById("leadModal").close());
  document.getElementById("serviceRequestForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const releaseSubmit = beginFormSubmit(form, "Sending request…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(form).entries());
    body.accessPermission = form.elements.accessPermission.checked;
    try {
      await api("/api/occupier/service-requests", { method: "POST", body: JSON.stringify(body) });
      document.getElementById("serviceRequestModal").close();
      form.reset();
      showToast("Your request has been sent to the property team.");
      if (["Resident app", "Maintenance"].includes(state.page)) await renderResidentPortal(document.getElementById("moduleContent"), state.page);
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  });
  document.getElementById("cancelServiceRequest").addEventListener("click", () => document.getElementById("serviceRequestModal").close());
  document.getElementById("createPropertyForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const releaseSubmit = beginFormSubmit(form, "Creating property…");
    if (!releaseSubmit) return;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.capacity = Number(payload.capacity);
    const imageFile = form.elements.image?.files[0];
    if (imageFile) {
      if (imageFile.size > 5*1024*1024) {
        showToast("Property image must be 5 MB or smaller.","error");
        releaseSubmit();
        return;
      }
      try {
        payload.imageBase64 = await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(imageFile);});
      } catch(error) {
        showToast("The property image could not be read.","error");
        releaseSubmit();
        return;
      }
      payload.imageMime = imageFile.type;
      payload.imageName = imageFile.name;
    }
    try {
      await api("/api/properties", { method: "POST", body: JSON.stringify(payload) });
      document.getElementById("createPropertyModal").close();
      form.reset();
      const leadsRequest = state.user.status === "active" ? api("/api/leads") : Promise.resolve([]);
      [state.dashboard, state.leads, state.properties] = await Promise.all([api("/api/dashboard"), leadsRequest, api("/api/properties")]);
      state.selectedPropertyId = state.properties[state.properties.length - 1]?.id || null;
      document.querySelector("#leadForm select[name='property']").innerHTML = state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("");
      configureWorkspace();
      showToast(state.user.status === "pending_review" ? "Private PG draft created. It can be published after owner approval." : "PG created as a private draft. Set its rates and publish when ready.");
      setPage("Rates & notices");
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  });
  document.getElementById("cancelProperty").addEventListener("click", () => document.getElementById("createPropertyModal").close());
  document.getElementById("cancelResidentStayEdit").addEventListener("click", () => document.getElementById("residentStayEditDialog").close());
  document.getElementById("residentStayEditForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const releaseSubmit = beginFormSubmit(form, "Saving stay…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(form).entries());
    body.contractedPrice = Number(body.contractedPrice);
    try {
      await api(`/api/residents/${encodeURIComponent(form.dataset.stayId)}`, { method: "PATCH", body: JSON.stringify(body) });
      document.getElementById("residentStayEditDialog").close();
      showToast("Resident stay updated.", "success");
      await renderResidentsPage(document.getElementById("moduleContent"));
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      releaseSubmit();
    }
  });
  document.getElementById("cancelPaymentEdit").addEventListener("click", () => document.getElementById("paymentEditDialog").close());
  document.getElementById("paymentEditForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const releaseSubmit = beginFormSubmit(form, "Saving correction…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(form).entries());
    body.amount = Number(body.amount);
    try {
      await api(`/api/payments/${encodeURIComponent(form.dataset.paymentId)}`, { method: "PATCH", body: JSON.stringify(body) });
      document.getElementById("paymentEditDialog").close();
      showToast("Payment correction saved; history retained.", "success");
      await renderPayments(document.getElementById("moduleContent"));
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      releaseSubmit();
    }
  });
  document.getElementById("cancelExpenseEdit").addEventListener("click", () => document.getElementById("expenseEditDialog").close());
  document.getElementById("expenseEditForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const releaseSubmit = beginFormSubmit(form, "Saving correction…");
    if (!releaseSubmit) return;
    const body = Object.fromEntries(new FormData(form).entries());
    body.amount = Number(body.amount);
    try {
      await api(`/api/expenses/${encodeURIComponent(form.dataset.expenseId)}`, { method: "PATCH", body: JSON.stringify(body) });
      document.getElementById("expenseEditDialog").close();
      showToast("Expense correction saved; history retained.", "success");
      await renderPayments(document.getElementById("moduleContent"));
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      releaseSubmit();
    }
  });
  document.addEventListener("click", async event => {
    const button = event.target.closest("[data-lead-id]");
    if (!button) return;
    const lead = state.leads.find(item => String(item.id) === button.dataset.leadId);
    if (!lead) return;
    if (lead.status === "Booking") {
      const initials = lead.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
      const details = [
        ["phone", "Phone number", lead.phone],
        ["building", "Property", lead.property],
        ["bed", "Stay option", lead.rateId ? rateLabel({ id: lead.rateId }) : "Not specified"],
        ["calendar", "Expected move-in", validDateForDisplay(lead.moveIn)],
        ["external", "Enquiry source", lead.source]
      ];
      document.getElementById("leadDetailsContent").innerHTML = `
        <div class="lead-details-hero">
          <span class="lead-details-avatar">${escapeHtml(initials)}</span>
          <div class="lead-details-identity"><strong>${escapeHtml(lead.name)}</strong><span>${escapeHtml(lead.property)}</span></div>
          <span class="lead-details-status">${iconMarkup("check-circle", 14)} ${escapeHtml(lead.status)}</span>
        </div>
        <dl class="lead-details-list">${details.map(([icon, label, value]) => `<div><dt>${iconMarkup(icon, 15)} ${escapeHtml(label)}</dt><dd>${escapeHtml(value || "—")}</dd></div>`).join("")}</dl>`;
      document.getElementById("leadDetailsDialog").showModal();
      return;
    }
    try {
      const updated = await api(`/api/leads/${lead.id}`, { method: "PATCH", body: JSON.stringify({ status: button.dataset.nextStatus }) });
      Object.assign(lead, updated);
      renderLeads(state.leads);
      showToast(`${lead.name} moved to ${lead.status.toLowerCase()}.`);
    } catch (error) {
      showToast(error.message);
    }
  });
  document.querySelectorAll(".nav-link, .mobile-nav-link").forEach(button => {
    if (button.id === "residentServicesToggle") return;
    button.addEventListener("click", () => setPage(button.dataset.page));
  });
  document.getElementById("residentServicesToggle").addEventListener("click", event => {
    const open = event.currentTarget.getAttribute("aria-expanded") !== "true";
    setResidentServicesOpen(open);
  });
  document.getElementById("pageContent").addEventListener("click", event => {
    const attentionToggle = event.target.closest("#taskCardToggle");
    if (attentionToggle) {
      const expanded = attentionToggle.getAttribute("aria-expanded") !== "true";
      attentionToggle.setAttribute("aria-expanded", String(expanded));
      document.getElementById(attentionToggle.getAttribute("aria-controls")).hidden = !expanded;
      return;
    }
    const target = event.target.closest("[data-page]");
    if (target) setPage(target.dataset.page);
  });
  syncMobileNavigation();
  window.addEventListener("resize", syncMobileNavigation);
  document.getElementById("menuButton").addEventListener("click", () => {
    const open = !document.getElementById("sidebar").classList.contains("open");
    setMobileNavigationOpen(open, { restoreFocus: !open });
  });
  document.getElementById("sidebarScrim").addEventListener("click", () => {
    setMobileNavigationOpen(false, { restoreFocus: true });
  });
  document.getElementById("workspaceSwitcher").addEventListener("click", event => {
    const open = event.currentTarget.getAttribute("aria-expanded") !== "true";
    setWorkspaceMenuOpen(open);
  });
  document.getElementById("workspaceMenuOptions").addEventListener("click", event => {
    const propertyButton = event.target.closest("[data-workspace-property]");
    const pageButton = event.target.closest("[data-workspace-page]");
    const allPropertiesButton = event.target.closest("[data-workspace-all-properties]");
    if (!propertyButton && !pageButton && !allPropertiesButton) return;
    setWorkspaceMenuOpen(false, { restoreFocus: true });
    if (propertyButton) {
      state.selectedPropertyId = propertyButton.dataset.workspaceProperty;
      state.selectedRoomId = null;
      const url = new URL(window.location.href);
      url.searchParams.delete("propertySearch");
      url.searchParams.delete("propertyStatus");
      history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
      setPage("Properties");
    } else if (allPropertiesButton) {
      state.selectedPropertyId = null;
      state.selectedRoomId = null;
      const url = new URL(window.location.href);
      url.searchParams.delete("propertySearch");
      url.searchParams.delete("propertyStatus");
      url.searchParams.delete("property");
      history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
      setPage("Properties");
    } else {
      setPage(pageButton.dataset.workspacePage);
    }
  });
  document.getElementById("helpGuideLinks").addEventListener("click", event => {
    const button = event.target.closest("[data-help-page]");
    if (!button) return;
    document.getElementById("helpDialog").close();
    setPage(button.dataset.helpPage);
  });
  document.addEventListener("click", event => {
    if (!document.getElementById("workspaceSelector").contains(event.target)) setWorkspaceMenuOpen(false);
    const servicesToggle = document.getElementById("residentServicesToggle");
    if (!servicesToggle.contains(event.target) && !document.getElementById("residentServicesMenu").contains(event.target)) {
      setResidentServicesOpen(false);
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (document.getElementById("residentServicesToggle").getAttribute("aria-expanded") === "true") {
        setResidentServicesOpen(false);
        document.getElementById("residentServicesToggle").focus();
      }
      if (document.getElementById("workspaceSwitcher").getAttribute("aria-expanded") === "true") {
        setWorkspaceMenuOpen(false, { restoreFocus: true });
      }
      if (document.getElementById("sidebar").classList.contains("open")) {
        setMobileNavigationOpen(false, { restoreFocus: true });
      }
    }
  });
  document.getElementById("helpButton").addEventListener("click", () => {
    setMobileNavigationOpen(false);
    document.getElementById("helpDialog").showModal();
  });
  const openAccount = () => document.getElementById("accountDialog").showModal();
  document.getElementById("profileButton").addEventListener("click", openAccount);
  document.getElementById("accountButton").addEventListener("click", openAccount);
  document.getElementById("globalMonthPicker").addEventListener("change", async event => {
    const month = event.currentTarget.value;
    if (!month) return;
    const previousMonth = state.dashboard?.filters?.month || new Date().toISOString().slice(0, 7);
    const dashboardParams = new URLSearchParams(window.location.search);
    dashboardParams.set("month", month);
    dashboardParams.set("year", month.slice(0, 4));
    const query = new URLSearchParams();
    ["month", "year", "from", "to", "propertyId"].forEach(key => {
      if (dashboardParams.has(key)) query.set(key, dashboardParams.get(key));
    });
    try {
      const dashboard = await api(`/api/dashboard?${query}`);
      state.dashboard = dashboard;
      const currentUrl = new URL(window.location.href);
      for (const key of ["month", "year", "from", "to", "propertyId"]) currentUrl.searchParams.delete(key);
      query.forEach((value, key) => currentUrl.searchParams.set(key, value));
      history.replaceState({ page: state.page }, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
      syncReportingMonthControl(dashboard.filters.month);
      if (state.page === "Overview") renderDashboard();
      else if (state.page === "Analytics") await renderAnalytics(document.getElementById("moduleContent"), dashboard);
      else if (state.page === "Residents") await renderResidentsPage(document.getElementById("moduleContent"));
    } catch (error) {
      syncReportingMonthControl(previousMonth);
      showToast(error.message, "error");
    }
  });
  document.getElementById("collectionPeriod").addEventListener("change", () => {
    const dashboard = state.dashboard;
    if (!dashboard) return;
    const period = Number(document.getElementById("collectionPeriod").value);
    const start = Math.max(0, dashboard.collection.length - period);
    renderChart(dashboard.collection.slice(start), dashboard.collectionLabels.slice(start));
  });
  document.getElementById("changePasswordButton").addEventListener("click", () => {
    document.getElementById("accountDialog").close();
    document.getElementById("changePasswordDialog").showModal();
  });
  document.getElementById("cancelChangePassword").addEventListener("click", () => {
    document.getElementById("changePasswordForm").reset();
    document.getElementById("changePasswordDialog").close();
  });
  document.getElementById("changePasswordForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const feedback = form.querySelector("#changePasswordFeedback");
    const body = Object.fromEntries(new FormData(form).entries());
    if (body.password !== body.confirmPassword) {
      feedback.textContent = "Passwords do not match.";
      feedback.className = "auth-message auth-message-error";
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    feedback.classList.add("hidden");
    try {
      await api("/api/auth/change-password", { method: "POST", body: JSON.stringify(body) });
      form.reset();
      document.getElementById("changePasswordDialog").close();
      showToast("Password updated. Other sessions have been signed out.", "success");
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = "auth-message auth-message-error";
    } finally {
      submit.disabled = false;
    }
  });
  document.getElementById("cancelStaffEdit").addEventListener("click", () => document.getElementById("staffEditDialog").close());
  document.querySelector('#staffEditForm [name="removeLegacyPhone"]').addEventListener("change", event => {
    document.querySelector('#staffEditForm [name="phone"]').disabled = event.currentTarget.checked;
  });
  document.getElementById("staffEditForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const propertyIds = [...form.querySelectorAll('input[name="propertyIds"]:checked')].map(input => input.value);
    const feedback = form.querySelector("#staffEditFeedback");
    if (!propertyIds.length) {
      feedback.textContent = "Assign the staff member to at least one property.";
      feedback.className = "auth-message auth-message-error";
      return;
    }
    const body = {
      name: form.elements.name.value,
      phone: form.elements.removeLegacyPhone.checked ? "" :
        form.elements.phone.value === form.dataset.originalDigits ? form.dataset.originalPhone : formatPhoneValue(form.elements.phone.value),
      designation: form.elements.designation.value,
      propertyIds
    };
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    feedback.classList.add("hidden");
    try {
      await api(`/api/owner/staff/${encodeURIComponent(form.dataset.staffId)}`, { method: "PATCH", body: JSON.stringify(body) });
      document.getElementById("staffEditDialog").close();
      showToast("Staff profile updated.", "success");
      await renderStaffWorkspace(document.getElementById("moduleContent"));
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = "auth-message auth-message-error";
    } finally {
      submit.disabled = false;
    }
  });
  document.getElementById("signOutButton").addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
      document.getElementById("accountDialog").close();
      state.user = null;
      state.csrfToken = null;
      state.dashboard = null;
      state.leads = [];
      state.properties = [];
      state.residents = [];
      state.finance = null;
      state.selectedPropertyId = null;
      state.residents = [];
      state.finance = null;
      state.publicProperty = null;
      openHomeAuth();
    } catch (error) {
      showToast(error.message);
    }
  });
}

async function loadWorkspace() {
  if (!state.user || state.user.status === "rejected" || state.user.status === "suspended") {
    showAuthScreen("login", "resident", state.user?.status === "rejected" ? "Your owner registration was not approved." : "This account is currently disabled.");
    return;
  }
  document.getElementById("authView").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  if (!state.baseOverviewMarkup) state.baseOverviewMarkup = document.getElementById("pageContent").innerHTML;
  if (state.user.role === "owner") document.getElementById("pageContent").innerHTML = state.baseOverviewMarkup;
  state.publicProperty = null;
  state.dashboard = null;
  state.leads = [];
  state.properties = [];
  if (state.user.role === "owner") {
    const locationParams = new URLSearchParams(window.location.search);
    const dashboardParams = new URLSearchParams();
    ["month", "year", "from", "to", "propertyId"].forEach(key => {
      if (locationParams.has(key)) dashboardParams.set(key, locationParams.get(key));
    });
    const dashboardUrl = `/api/dashboard${dashboardParams.size ? `?${dashboardParams}` : ""}`;
    const requests = state.user.status === "active"
      ? [api(dashboardUrl), api("/api/leads"), api("/api/properties")]
      : [api(dashboardUrl), Promise.resolve([]), api("/api/properties")];
    [state.dashboard, state.leads, state.properties] = await Promise.all(requests);
    document.querySelector("#leadForm select[name='property']").innerHTML = state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("");
  }
  if (state.user.role === "staff") {
    state.staffId = state.user.staffId;
    state.properties = await api("/api/properties");
  }
  configureWorkspace();
  bindAppEvents();
  if (state.user.role === "owner") {
    const title = document.querySelector("#pageContent .page-heading h1");
    const firstName = state.user.fullName.split(" ")[0];
    const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening";
    if (title) title.innerHTML = `${greeting}, ${escapeHtml(firstName)} <span class="wave">${iconMarkup("sparkles", 16)}</span>`;
    const subtitle = document.querySelector("#pageContent .page-heading .heading-subtitle");
    if (subtitle) subtitle.textContent = state.properties.length
      ? `Live overview of ${state.properties.length} ${state.properties.length === 1 ? "property" : "properties"} and their latest activity.`
      : "Set up your first property to start managing rates, residents and enquiries.";
    const eyebrow = document.querySelector("#pageContent .page-heading .eyebrow");
    if (eyebrow) eyebrow.innerHTML = `<span class="live-dot"></span> ${escapeHtml(new Date().toLocaleDateString("en-IN", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase())}`;
    state.overviewMarkup = document.getElementById("pageContent").innerHTML;
    const requestedPage = new URLSearchParams(window.location.search).get("page");
    setPage(allowedWorkspacePages().includes(requestedPage) ? requestedPage : "Overview", { historyMode: "replace" });
  } else if (state.user.role === "resident") {
    const stay = await api("/api/occupier/stay");
    const requestedPage = new URLSearchParams(window.location.search).get("page");
    setPage(allowedWorkspacePages().includes(requestedPage) ? requestedPage : stay.hasActiveStay ? "Resident app" : "Find a PG", { historyMode: "replace" });
  } else if (state.user.role === "staff") {
    const requestedPage = new URLSearchParams(window.location.search).get("page");
    setPage(allowedWorkspacePages().includes(requestedPage) ? requestedPage : "Staff workspace", { historyMode: "replace" });
  } else if (state.user.role === "admin") {
    const requestedPage = new URLSearchParams(window.location.search).get("page");
    setPage(allowedWorkspacePages().includes(requestedPage) ? requestedPage : "Platform admin", { historyMode: "replace" });
  }
}

async function loadApp() {
  try {
    const session = await api("/api/auth/session");
    state.user = session.user;
    state.csrfToken = session.csrfToken;
    if (!state.user) {
      renderPublicRoute();
      return;
    }
    await loadWorkspace();
  } catch (error) {
    showAuthScreen("login", "resident", `${error.message} Make sure the Staywise server and MySQL are running.`);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  hydrateLucideIcons();
  bindAppEvents();
  document.getElementById("breadcrumbBack")?.addEventListener("click", () => {
    if (state.routeDetail) {
      state.publicProperty = null;
      const routeUrl = new URL(window.location.href);
      routeUrl.searchParams.delete("property");
      history.pushState({ page: "Find a PG" }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
      setBreadcrumb(null);
      renderFindPG(document.getElementById("moduleContent")).catch(error => showToast(error.message, "error"));
    } else if (window.history.length > 1) {
      window.history.back();
    }
  });
  window.addEventListener("popstate", () => {
    if (window.location.pathname === "/staff/activate") {
      showStaffActivationPage(new URLSearchParams(window.location.search).get("token") || "");
    } else if (window.location.pathname === "/password-reset") {
      showPasswordResetScreen(new URLSearchParams(window.location.search).get("token") || "");
    } else if (state.user) {
      const requestedPage = new URLSearchParams(window.location.search).get("page");
      const allowedPages = allowedWorkspacePages();
      const fallbackPage = allowedPages.includes(state.page) ? state.page : allowedPages[0];
      const nextPage = allowedPages.includes(requestedPage) ? requestedPage : fallbackPage;
      if (nextPage !== "Find a PG") state.publicProperty = null;
      if (requestedPage !== nextPage) {
        const routeUrl = new URL(window.location.href);
        if (nextPage === "Overview") routeUrl.searchParams.delete("page");
        else routeUrl.searchParams.set("page", nextPage);
        history.replaceState({ page: nextPage }, "", `${routeUrl.pathname}${routeUrl.search}${routeUrl.hash}`);
      }
      setPage(nextPage, { historyMode: "none" });
    } else {
      renderPublicRoute();
    }
  });
  if (window.location.pathname === "/staff/activate") {
    showStaffActivationPage(new URLSearchParams(window.location.search).get("token") || "");
    return;
  }
  if (window.location.pathname === "/password-reset") {
    showPasswordResetScreen(new URLSearchParams(window.location.search).get("token") || "");
    return;
  }
  loadApp();
});
