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
const pageDescriptions = {
  "Properties": ["Your properties", "Manage PG details, rates, visibility and available capacity."],
  "Residents": ["Residents", "Current and previous resident stays from your property records."],
  "Bookings & leads": ["Bookings & leads", "Review stay applications and follow up on enquiries."],
  "Payments": ["Payments & finance", "Record resident payments and property expenses."],
  "Operations": ["Service requests", "Review resident requests, set priority and assign staff."],
  "Growth centre": ["Your growth centre", "Track published listings, available beds and enquiry activity."],
  "Analytics": ["Business insights", "Explore occupancy, payments, expenses and enquiry trends."],
  "Platform admin": ["PG platform control center", "Manage PG owners, listings and platform activity."],
  "Rates & notices": ["Property setup", "Set day-wise and monthly prices and publish resident notices."],
  "Find a PG": ["Find a place to feel at home", "Compare published PGs, meal options and prices."],
  "Staff workspace": ["Staff work queue", "See requests assigned to you and record work updates."],
  "Resident app": ["Your resident workspace", "View stay details, notices, payment history and service requests."]
};
const workspacePages = {
  owner: ["Overview", "Properties", "Residents", "Bookings & leads", "Payments", "Operations", "Rates & notices", "Growth centre", "Analytics", "Find a PG", "Staff workspace"],
  resident: ["Find a PG", "Resident app"],
  staff: ["Staff workspace"],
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

function showHome() {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  authView.innerHTML = `
    <div class="home-page">
      <header class="home-header home-container">
        <a class="brand home-brand" href="#home" data-home-reset aria-label="Staywise home"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
        <nav class="home-nav" aria-label="Home navigation"><a href="#stays" data-scroll="stays">Explore stays</a><a href="#why-us" data-scroll="why-us">Why us</a><a href="#about" data-scroll="about">About</a><a href="#for-owners" data-scroll="for-owners">For owners</a><a href="#contact" data-scroll="contact">Contact</a></nav>
        <div class="home-actions"><button type="button" class="home-signin" data-home-auth="login">Sign in</button><button type="button" class="home-button" data-home-auth="register">Get started <span>↗</span></button><details class="home-mobile-menu"><summary aria-label="Open navigation menu">${iconMarkup("menu", 22)}</summary><nav aria-label="Mobile home navigation"><a href="#stays" data-scroll="stays">Explore stays <span>↗</span></a><a href="#why-us" data-scroll="why-us">Why us <span>↗</span></a><a href="#about" data-scroll="about">About <span>↗</span></a><a href="#for-owners" data-scroll="for-owners">For owners <span>↗</span></a><a href="#contact" data-scroll="contact">Contact <span>↗</span></a><a href="#home-faq" data-scroll="home-faq">FAQs <span>↗</span></a><button type="button" data-home-auth="register">Get started <span>↗</span></button></nav></details></div>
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
  emptySelector,
  filters = [],
  pageSize = 10
}) {
  const rows = [...container.querySelectorAll(rowSelector)];
  const search = container.querySelector(searchSelector);
  const pagination = container.querySelector(paginationSelector);
  const count = container.querySelector(countSelector);
  const empty = container.querySelector(emptySelector);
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
    if (empty) empty.hidden = matching.length > 0;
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

function phoneInputMarkup(label, required = false) {
  return `<span class="phone-input"><span class="phone-prefix" aria-hidden="true">+91</span><input name="phone" class="phone-digits" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" pattern="[0-9]{10}" ${required ? "required" : ""} placeholder="Enter 10-digit number" title="Enter a 10-digit mobile number" aria-label="${label}" aria-description="Country code +91. Enter 10 digits."></span>`;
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

function renderStats(stats) {
  document.getElementById("statsGrid").innerHTML = stats.map(stat => `
    <article class="stat-card">
      <div class="stat-top"><span>${escapeHtml(stat.label)}</span><span class="stat-icon tone-${escapeHtml(stat.tone)}">${iconMarkup(iconMap[stat.icon] || "sparkles", 16)}</span></div>
      <div class="stat-value-line"><strong class="stat-value">${escapeHtml(stat.value)}</strong><span class="stat-note">${escapeHtml(stat.change)}</span></div>
    </article>
  `).join("");
}

function renderChart(values, labels, elementId = "collectionChart") {
  const chart = document.getElementById(elementId);
  if (!values.length || !values.some(value => value > 0)) {
    chart.innerHTML = `<p class="empty-inline">No recorded data is available for this period.</p>`;
    return;
  }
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
  const lines = [0, 1, 2].map(index => {
    const y = top + (plotHeight * index) / 2;
    return `<line class="chart-grid-line" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/>`;
  }).join("");
  const labelNodes = labels.map((label, index) => {
    const x = labels.length === 1 ? left + plotWidth / 2 : left + (plotWidth * index) / (labels.length - 1);
    return `<text class="chart-label" x="${x}" y="${height - 3}" text-anchor="middle">${escapeHtml(label)}</text>`;
  }).join("");
  chart.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#6caf84" stop-opacity=".2"/><stop offset="100%" stop-color="#6caf84" stop-opacity="0"/></linearGradient></defs>
      ${lines}<path class="chart-area" d="${area}"/><path class="chart-line" d="${pathData}"/>
      ${points.filter((_, index) => index % 2 === 0 || index === points.length - 1).map(point => `<circle class="chart-point" cx="${point.x}" cy="${point.y}" r="3"/>`).join("")}
      ${labelNodes}
    </svg>`;
}

function renderTasks(tasks) {
  document.getElementById("taskList").innerHTML = tasks.length ? tasks.map((task, index) => `
    <div class="task-item">
      <div class="task-copy"><span class="task-title">${escapeHtml(task.title)}</span><span class="task-detail">${escapeHtml(task.detail)} · ${escapeHtml(task.due)}</span></div>
      <span class="task-tag tone-${escapeHtml(task.tone)}">${escapeHtml(task.tag)}</span>
      <button class="task-open" type="button" data-page="${escapeHtml(task.page)}">Open</button>
    </div>`).join("") : `<p class="empty-inline">No tasks yet. Resident requests will show up here.</p>`;
}

function renderProperties(properties) {
  document.getElementById("propertyList").innerHTML = properties.length ? properties.map(property => {
    const percentage = property.capacity ? Math.round((property.occupied / property.capacity) * 100) : 0;
    return `<div class="property-row">
      <span class="property-photo"><span class="house-icon">${iconMarkup("building", 19)}</span></span>
      <span class="property-meta"><strong>${escapeHtml(property.name)}</strong><small>${escapeHtml(property.location)}</small></span>
      <span class="occupancy-copy"><strong>${percentage}% occupied</strong><small>${property.occupied} / ${property.capacity} beds</small><span class="mini-progress"><span style="width:${percentage}%"></span></span></span>
    </div>`;
  }).join("") : `<p class="empty-inline">Add your first PG to start building your portfolio.</p>`;
}

function renderActivity(activity) {
  document.getElementById("activityList").innerHTML = activity.length ? activity.map(item => `
    <div class="activity-item">
      <span class="activity-avatar tone-${escapeHtml(item.color)}">${escapeHtml(item.initials)}</span>
      <span class="activity-copy"><strong>${escapeHtml(item.name)}</strong> ${escapeHtml(item.action)}<small>${escapeHtml(item.detail)} · ${escapeHtml(item.time)}</small></span>
      <span class="activity-result">${escapeHtml(item.amount)}</span>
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
    const nextStatus = lead.status === "New enquiry" ? "Follow-up" : lead.status === "Follow-up" ? "Visit scheduled" : "Booking";
    return `<tr>
      <td><span class="lead-person"><span class="lead-initials">${escapeHtml(initials)}</span><span><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.phone)}</small></span></span></td>
      <td>${escapeHtml(lead.property)}</td><td><span class="source-pill">${escapeHtml(lead.source)}</span></td><td>${escapeHtml(lead.rateId ? rateLabel({ period: lead.rateId.startsWith("day-") ? "day" : "month", foodIncluded: lead.rateId.includes("with-food") }) : "—")}</td><td>${escapeHtml(validDateForDisplay(lead.moveIn))}</td>
      <td><span class="status-pill ${escapeHtml(statusClass(lead.status))}">${escapeHtml(lead.status)}</span></td>
      <td><button class="lead-action" data-lead-id="${escapeHtml(lead.id)}" data-next-status="${escapeHtml(nextStatus)}">${lead.status === "Booking" ? "View" : `Next step ${iconMarkup("arrow-right", 13)}`}</button></td>
    </tr>`;
  }).join("") : `<tr><td colspan="7" class="empty-inline">No enquiries recorded yet.</td></tr>`;
}

async function renderLeadsInbox(moduleContent) {
  const [leads, stayRequests] = await Promise.all([api("/api/leads"), api("/api/stay-requests")]);
  state.leads = leads;
  const stayRequestIds = new Set(stayRequests.map(item => item.id));
  moduleContent.innerHTML = `
    <section class="setup-panel inbox-panel">
      <div class="setup-panel-heading"><div><h2>Enquiries &amp; stay requests</h2><p>Review move-in requests, selected rates and food preferences, then update the follow-up stage.</p></div><span class="setup-icon">${iconMarkup("arrow-up-right", 16)}</span></div>
      ${leads.length ? `<div class="listing-toolbar"><label>Search enquiries<input id="leadSearch" type="search" placeholder="Name, phone, property or source"></label><label>Property<select id="leadPropertyFilter"><option value="all">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("")}</select></label><label>Pipeline status<select id="leadPipelineFilter"><option value="all">All statuses</option>${[...new Set(leads.map(lead => lead.status))].sort().map(status => `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`).join("")}</select></label><span id="leadResultCount"></span></div><div class="lead-table-wrap" role="region" aria-label="Enquiry records" tabindex="0"><table class="lead-table inbox-table"><thead><tr><th>PROSPECT</th><th>PROPERTY</th><th>REQUESTED OPTION</th><th>MOVE-IN</th><th>STAY REQUEST</th><th>OWNER REVIEW</th><th>PIPELINE</th></tr></thead><tbody>${leads.map(lead => {
        const stay = stayRequests.find(item => item.id === lead.id);
        const option = stay ? `${stay.rateLabel} · ${stay.foodIncluded ? "With food" : "Without food"} · ${stay.stayLength} ${stay.billingPeriod === "day" ? "day(s)" : "month(s)"} · ${money(stay.pricePerPeriod)} / ${stay.billingPeriod} · est. ${money(stay.estimatedTotal)}` : lead.rateId ? rateLabel({ period: lead.rateId.startsWith("day-") ? "day" : "month", foodIncluded: lead.rateId.includes("with-food") }) : "Not specified";
        const moveIn = validDateForDisplay(lead.moveIn);
        const review = !stay ? "—" : stay.approvalStatus === "pending" ? `<div class="stay-review-controls"><input aria-label="Room" data-review-room="${escapeHtml(stay.id)}" maxlength="40" placeholder="Room"><input aria-label="Bed" data-review-bed="${escapeHtml(stay.id)}" maxlength="40" placeholder="Bed"><button class="button button-primary" type="button" data-stay-decision="approve" data-stay-id="${escapeHtml(stay.id)}">Approve</button><button class="button button-secondary" type="button" data-stay-decision="reject" data-stay-id="${escapeHtml(stay.id)}">Decline</button></div>` : `<span class="status-pill ${stay.approvalStatus === "approved" ? "booking" : "lost"}">${escapeHtml(stay.approvalStatus)}${stay.assignedRoom ? ` · ${escapeHtml(stay.assignedRoom)} ${escapeHtml(stay.assignedBed || "")}` : ""}</span>${stay.ownerNote ? `<small class="deposit-note">${escapeHtml(stay.ownerNote)}</small>` : ""}`;
        return `<tr data-listing-search="${escapeHtml(`${lead.name} ${lead.phone} ${lead.property} ${lead.source} ${option}`)}" data-lead-property="${escapeHtml(lead.propertyId)}" data-lead-status="${escapeHtml(lead.status)}"><td><span class="lead-person"><span class="lead-initials">${escapeHtml(lead.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span><span><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.phone)}</small></span></span></td><td>${escapeHtml(lead.property)}</td><td>${escapeHtml(option)}${stay ? `<small class="deposit-note">Deposit ${money(stay.deposit)}${stay.email ? ` · ${escapeHtml(stay.email)}` : ""}</small>` : ""}</td><td>${escapeHtml(moveIn)}</td><td>${stay ? `<span class="status-pill booking">Stay request</span>` : `<span class="source-pill">${escapeHtml(lead.source)}</span>`}</td><td>${review}</td><td><select class="lead-status-select" data-lead-id="${escapeHtml(lead.id)}" data-stay-request="${stayRequestIds.has(lead.id)}">${["New enquiry", "Follow-up", "Visit scheduled", "Booking", "Lost"].map(status => `<option ${status === lead.status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`;
      }).join("")}</tbody></table></div>` : `<div class="empty-state">No enquiries yet. Your public PG page enquiries will appear here.</div>`}
      ${leads.length ? `<div id="leadSearchEmpty" class="empty-state" hidden>No enquiries match these filters.</div><nav id="leadPagination" class="finance-pagination" aria-label="Enquiry pages"></nav>` : ""}
    </section>`;
  const listing = leads.length ? bindListingControls({
    container: moduleContent,
    rowSelector: "tbody tr[data-listing-search]",
    searchSelector: "#leadSearch",
    searchParam: "leadSearch",
    pageParam: "leadPage",
    paginationSelector: "#leadPagination",
    countSelector: "#leadResultCount",
    emptySelector: "#leadSearchEmpty",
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
  renderStats(dashboard.stats);
  renderChart(dashboard.collection, dashboard.collectionLabels);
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
  const years = Array.from(new Set([
    ...Array.from({ length: 5 }, (_, index) => new Date().getFullYear() - index),
    Number(filters.year)
  ])).sort((a, b) => b - a);
  const properties = state.properties || [];
  const monthly = dashboard.analytics.monthly;
  const insights = document.createElement("section");
  insights.id = "dashboardInsights";
  insights.className = "dashboard-enhancements";
  insights.innerHTML = `
    <section class="setup-toolbar dashboard-filter-bar" aria-label="Dashboard filters">
      <label>Month<input id="dashboardMonth" type="month" value="${escapeHtml(filters.month)}"></label>
      <label>Year<select id="dashboardYear">${years.map(year => `<option value="${year}" ${year === Number(filters.year) ? "selected" : ""}>${year}</option>`).join("")}</select></label>
      <label>From date<input id="dashboardFrom" type="date" value="${escapeHtml(filters.from || "")}"></label>
      <label>To date<input id="dashboardTo" type="date" value="${escapeHtml(filters.to || "")}"></label>
      <label>Property<select id="dashboardProperty"><option value="">All properties</option>${properties.map(property => `<option value="${escapeHtml(property.id)}" ${String(property.id) === filters.propertyId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label>
      <span class="setup-hint">Figures reflect saved payment, expense, stay and service-request records.</span>
    </section>
    <section class="setup-panel dashboard-analytics-panel">
      <div class="setup-panel-heading"><div><h2>Financial snapshot</h2><p>Recorded collections and expenses for the selected period. Net rent is not full accounting profit.</p></div><span class="setup-icon">${iconMarkup("chart", 16)}</span></div>
      <div class="ticket-metrics">
        <article><span>Paid rent · selected month</span><strong>${money(dashboard.summary.rentCollected)}</strong></article>
        <article><span>Outstanding rent · selected due month</span><strong>${money(dashboard.summary.outstandingRent)}</strong></article>
        <article><span>Expenses · selected month</span><strong>${money(dashboard.summary.expenses)}</strong></article>
        <article><span>Net rent after recorded expenses</span><strong>${money(dashboard.summary.netRentAfterExpenses)}</strong></article>
      </div>
      <div class="setup-columns dashboard-chart-columns">
        <section><h3>Monthly rent collection</h3><div id="dashboardRentChart" class="chart-wrap" role="img" aria-label="Monthly paid rent collection"></div></section>
        <section><h3>Monthly recorded expenses</h3><div id="dashboardExpenseChart" class="chart-wrap" role="img" aria-label="Monthly recorded expenses"></div></section>
      </div>
      <p class="dashboard-range-summary">Selected date range: ${escapeHtml(filters.from || `${filters.year}-01-01`)} to ${escapeHtml(filters.to || `${filters.year}-12-31`)} · Collected ${money(dashboard.summary.rangeCollections)} total (${money(dashboard.summary.rangeRent)} rent) · Expenses ${money(dashboard.summary.rangeExpenses)} · Net rent after expenses ${money(dashboard.summary.rangeNetRentAfterExpenses)}</p>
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
  content.appendChild(insights);
  renderChart(monthly.map(period => period.rent), monthly.map(period => period.label), "dashboardRentChart");
  renderChart(monthly.map(period => period.expenses), monthly.map(period => period.label), "dashboardExpenseChart");
  const reload = async () => {
    const monthValue = insights.querySelector("#dashboardMonth").value || filters.month;
    const yearValue = Number(insights.querySelector("#dashboardYear").value);
    const selectedMonth = `${yearValue}-${monthValue.slice(5, 7)}`;
    const query = new URLSearchParams();
    query.set("month", selectedMonth);
    query.set("year", String(yearValue));
    for (const [key, selector] of [["from", "#dashboardFrom"], ["to", "#dashboardTo"], ["propertyId", "#dashboardProperty"]]) {
      const value = insights.querySelector(selector).value;
      if (value) query.set(key, value);
    }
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
  const monthInput = insights.querySelector("#dashboardMonth");
  const yearSelect = insights.querySelector("#dashboardYear");
  monthInput.addEventListener("change", () => {
    if (monthInput.value) yearSelect.value = monthInput.value.slice(0, 4);
    reload();
  });
  yearSelect.addEventListener("change", () => {
    const monthNumber = monthInput.value.slice(5, 7) || filters.month.slice(5, 7);
    monthInput.value = `${yearSelect.value}-${monthNumber}`;
    reload();
  });
  insights.querySelectorAll("#dashboardFrom, #dashboardTo, #dashboardProperty").forEach(control => control.addEventListener("change", reload));
}

function money(amount) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function rateLabel(rate) {
  const period = rate.period === "day" ? "Day-wise" : "Monthly";
  return `${period} · ${rate.foodIncluded ? "With food" : "Without food"}`;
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
    <section class="setup-toolbar">
      <label for="manageProperty">Choose a property</label>
      <select id="manageProperty">${properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedId ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select>
      <span class="setup-hint">Changes apply only to this PG.</span>
    </section>
    <div class="setup-columns">
      <section class="setup-panel">
        <div class="setup-panel-heading"><div><h2>Property profile</h2><p>Control what future residents see on your PG page.</p></div><span class="setup-icon">${iconMarkup("building", 16)}</span></div>
        <form id="propertySettingsForm" class="settings-form">
          <label>PG name<input name="name" required maxlength="100"></label>
          <label>Area or address<input name="location" required maxlength="160"></label>
          <label>City<input name="city" required maxlength="80"></label>
          <label>Total beds<input name="capacity" type="number" min="1" max="10000" required></label>
          <label>About this PG<textarea name="description" maxlength="1000" rows="3"></textarea></label>
          <label>Amenities <small>One per line</small><textarea name="amenities" rows="3"></textarea></label>
          <label>House rules <small>One per line</small><textarea name="houseRules" rows="3"></textarea></label>
          <label class="toggle-row"><input name="published" type="checkbox"><span><strong>Publish this PG page</strong><small>Visible to people browsing PGs.</small></span></label>
          <button class="button button-primary" type="submit">Save PG profile</button>
        </form>
      </section>
      <section class="setup-panel rates-panel">
        <div class="setup-panel-heading"><div><h2>Stay options &amp; pricing</h2><p>Set per-person pricing for daily and monthly stays.</p></div><span class="setup-icon">${iconMarkup("wallet", 16)}</span></div>
        <form id="ratesForm" class="rates-form"></form>
      </section>
    </div>
    <section class="setup-panel notices-panel">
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
  propertySelect.addEventListener("change", () => {
    state.selectedPropertyId = propertySelect.value;
    renderRatesAndNotices(moduleContent).catch(error => showToast(error.message));
  });

  async function loadSelectedProperty() {
    const propertyId = propertySelect.value;
    const [property, pricing, notices] = await Promise.all([
      api(`/api/properties/${encodeURIComponent(propertyId)}`),
      api(`/api/properties/${encodeURIComponent(propertyId)}/pricing`),
      api(`/api/properties/${encodeURIComponent(propertyId)}/notices`)
    ]);
    const profileForm = moduleContent.querySelector("#propertySettingsForm");
    profileForm.elements.name.value = property.name;
    profileForm.elements.location.value = property.location;
    profileForm.elements.city.value = property.city;
    profileForm.elements.capacity.value = property.capacity;
    profileForm.elements.description.value = property.description;
    profileForm.elements.amenities.value = property.amenities.join("\n");
    profileForm.elements.houseRules.value = property.houseRules.join("\n");
    profileForm.elements.published.checked = property.published;
    moduleContent.querySelector("#ratesForm").innerHTML = pricing.rates.map(rate => `
      <fieldset class="rate-option" data-rate-id="${escapeHtml(rate.id)}">
        <div class="rate-option-head"><div><strong>${rate.period === "day" ? "Day-wise" : "Monthly"} stay</strong><small>${rate.foodIncluded ? "With food included" : "Without food"}</small></div><label class="rate-toggle"><input name="enabled" type="checkbox" ${rate.enabled ? "checked" : ""}><span>Available</span></label></div>
        <div class="rate-fields">
          <label>Price per ${rate.period === "day" ? "day" : "month"}<span class="currency-input"><b>₹</b><input name="price" type="number" min="0" max="1000000" step="1" ${rate.enabled ? "required" : ""} value="${rate.price || ""}" placeholder="Not set"></span></label>
          <label>Security deposit<span class="currency-input"><b>₹</b><input name="deposit" type="number" min="0" max="500000" step="1" required value="${rate.deposit}"></span></label>
          <label>Minimum ${rate.period === "day" ? "days" : "months"}<input name="minimumStay" type="number" min="1" max="365" required value="${rate.minimumStay}"></label>
          ${rate.foodIncluded ? `<label class="food-details">Meals included<input name="foodDetails" maxlength="200" ${rate.enabled ? "required" : ""} value="${escapeHtml(rate.foodDetails)}"></label>` : ""}
        </div>
        <p class="rate-footnote">${rate.period === "day" ? "Daily price is charged for each occupied day." : "Monthly price renews on the resident’s agreed billing date."} Deposit is shown separately.</p>
      </fieldset>`).join("") + `<div class="rates-save-row"><span>At least one stay option must remain available.</span><button class="button button-primary" type="submit">Save all prices</button></div>`;
    renderOwnerNotices(notices);
    profileForm.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const releaseSubmit = beginFormSubmit(form);
      if (!releaseSubmit) return;
      const payload = {
        name: form.elements.name.value,
        location: form.elements.location.value,
        city: form.elements.city.value,
        capacity: Number(form.elements.capacity.value),
        description: form.elements.description.value,
        amenities: form.elements.amenities.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean),
        houseRules: form.elements.houseRules.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean),
        published: form.elements.published.checked
      };
      try {
        const saved = await api(`/api/properties/${encodeURIComponent(propertyId)}`, { method: "PATCH", body: JSON.stringify(payload) });
        Object.assign(state.properties.find(item => item.id === saved.id), saved);
        showToast(saved.published ? "PG profile saved and published." : "PG profile saved as private.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message);
      } finally {
        releaseSubmit();
      }
    });
    moduleContent.querySelector("#ratesForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const releaseSubmit = beginFormSubmit(form);
      if (!releaseSubmit) return;
      const rates = Array.from(event.currentTarget.querySelectorAll("[data-rate-id]")).map(fieldset => {
        const period = fieldset.dataset.rateId.startsWith("day-") ? "day" : "month";
        const foodIncluded = fieldset.dataset.rateId.includes("with-food");
        return {
          id: fieldset.dataset.rateId,
          period,
          foodIncluded,
          enabled: fieldset.elements.enabled.checked,
          price: Number(fieldset.elements.price.value),
          deposit: Number(fieldset.elements.deposit.value),
          minimumStay: Number(fieldset.elements.minimumStay.value),
          foodDetails: fieldset.elements.foodDetails?.value || ""
        };
      });
      try {
        const result = await api(`/api/properties/${encodeURIComponent(propertyId)}/pricing`, { method: "PUT", body: JSON.stringify({ rates }) });
        showToast("Prices saved. Occupiers will see these rates on the PG page.");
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
        <div class="notice-actions"><button type="button" data-edit-notice="${escapeHtml(notice.id)}">Edit</button><button type="button" data-delete-notice="${escapeHtml(notice.id)}">Delete</button></div>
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
  return `<article class="resident-ticket">
    <div class="resident-ticket-header"><div><span class="ticket-number">${escapeHtml(ticket.ticketNumber)}</span><span class="priority-pill priority-${escapeHtml(ticket.priority)}">${escapeHtml(ticketPriorityLabel(ticket.priority))} priority</span></div><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></div>
    <h3>${escapeHtml(ticket.subject)}</h3><p class="resident-ticket-meta">${escapeHtml(ticket.category)} · Room ${escapeHtml(ticket.room)} · ${new Date(ticket.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>
    <p class="resident-ticket-description">${escapeHtml(ticket.message)}</p><p class="ticket-assignment">${assignee}${ticket.accessPermission ? " · Entry permission given" : ""}</p>
    ${actionButtons}
    <details class="ticket-history"><summary>Updates · ${ticket.updates.length}</summary>${renderTicketTimeline(ticket.updates)}</details>
  </article>`;
}

function bindResidentTicketActions(moduleContent) {
  moduleContent.querySelectorAll("[data-resident-action]").forEach(button => button.addEventListener("click", async () => {
    try {
      await api(`/api/occupier/service-requests/${encodeURIComponent(button.dataset.ticketId)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: button.dataset.residentAction })
      });
      showToast(button.dataset.residentAction === "confirm-resolution" ? "Thanks for confirming. This request is closed." : "We’ve asked the team to continue helping.");
      await renderResidentPortal(moduleContent);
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
      await renderResidentPortal(moduleContent);
    } catch (error) {
      showToast(error.message);
    } finally {
      releaseSubmit();
    }
  }));
}

async function renderResidentPortal(moduleContent) {
  const [stay, residentPayments] = await Promise.all([
    api("/api/occupier/stay"),
    api("/api/occupier/payments")
  ]);
  if (!stay.hasActiveStay) {
    const applications = stay.applications || await api("/api/occupier/applications");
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
    bindResidentPaymentActions(moduleContent);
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
        <article><span>Current rent</span><strong>${money(stay.billing.baseRent)}</strong><small>${escapeHtml(stay.plan.label)} · ${escapeHtml(stay.plan.period)}</small></article>
        <article><span>Next due date</span><strong>${new Date(`${stay.nextDueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</strong><small>${rentStatus === "SETTLED" ? "Current period settled" : `${money(stay.billing.outstandingAmount)} due this period`}</small></article>
        <article><span>Service requests</span><strong>${activeServiceRequests}</strong><small>${stay.serviceRequests.length} total · completed history retained</small></article>
      </div>
      <div class="resident-grid">
        <article class="resident-card rent-card"><div class="resident-card-top"><span>Next rent payment</span><span class="resident-status ${rentStatus.toLowerCase()}">${rentStatus}</span></div><strong>${money(stay.nextDueAmount)}</strong><p>Due ${new Date(`${stay.nextDueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })} · Room ${escapeHtml(stay.room)}</p><small>${escapeHtml(stay.plan.label)} · ${stay.plan.foodIncluded ? "Meals included" : "Meals not included"} · ${money(stay.plan.price)} / ${escapeHtml(stay.plan.period)}</small><small>Outstanding for this billing period: ${money(stay.billing.outstandingAmount)}</small>
          <div class="resident-billing-note">Payable here is contracted rent only. Previous balances, partial-payment balances, additional charges, late fees and discounts are not tracked by the current billing system.</div>
          ${stay.billing.status === "pending" ? `<p class="demo-payment-note">A payment is pending for this billing period. Use the payment history below to complete an existing pending payment or cancel a DEMO attempt.</p>` : ""}
          ${stay.billing.canPay ? `<form id="demoRentPaymentForm" class="resident-demo-form"><label>DEMO outcome<select name="outcome"><option value="success">Successful</option><option value="failed">Failed</option><option value="pending">Pending</option><option value="cancelled">Cancelled</option></select></label><button class="button button-primary" type="submit">${iconMarkup("wallet", 14)} Pay rent (DEMO)</button></form><p class="demo-payment-note">Local simulation only. No gateway is configured and no money will be transferred.</p>` : stay.plan.period !== "month" ? `<p class="demo-payment-note">DEMO online payment is available for monthly stays only. Ask the owner to record daily-plan payments.</p>` : stay.billing.status === "paid" ? `<p class="demo-payment-note">This rent period is already recorded as paid.</p>` : stay.billing.status !== "pending" ? `<p class="demo-payment-note">Online payment becomes available in the rent due month.</p>` : ""}</article>
        <article class="resident-card resident-requests-card"><div class="resident-card-title"><span class="resident-icon tone-peach">${iconMarkup("wrench", 16)}</span><div><strong>Your service requests</strong><small>Raise an issue and follow every update from your property team.</small></div></div><button class="resident-outline" id="newServiceRequest">${iconMarkup("plus", 14)} Raise a service request</button><div class="service-request-list">${stay.serviceRequests.length ? stay.serviceRequests.map(renderResidentTicket).join("") : `<p class="empty-inline">No requests yet. If something needs attention, your property team is here to help.</p>`}</div></article>
        <article class="resident-card"><div class="resident-card-title"><span class="resident-icon tone-lavender">${iconMarkup("clipboard", 16)}</span><div><strong>Property notices</strong><small>Updates from ${escapeHtml(stay.property.name)}</small></div></div><div class="occupier-notices">${renderOccupierNotices(stay.notices)}</div></article>
        <article class="resident-card"><div class="resident-card-title"><span class="resident-icon tone-mint">${iconMarkup("building", 16)}</span><div><strong>Your room &amp; stay</strong><small>Everything about your current stay</small></div></div><div class="resident-room"><span class="room-number">${escapeHtml(stay.room)}</span><span><strong>${escapeHtml(stay.bed)} · ${escapeHtml(stay.plan.label)}</strong><small>${escapeHtml(stay.property.amenities.join(" · "))}</small></span></div><div class="rule-list">${stay.property.houseRules.map(rule => `<p>• ${escapeHtml(rule)}</p>`).join("")}</div></article>
        <article class="resident-card payment-history"><div class="resident-card-title"><span class="resident-icon tone-blue">${iconMarkup("wallet", 16)}</span><div><strong>Payment history</strong><small>Your recorded transactions</small></div></div>${renderResidentPaymentHistory(residentPayments)}</article>
      </div>
      <p class="resident-footnote">A good place to call home. Need anything? Let your property team know.</p>
    </section>`;
  moduleContent.querySelector("#newServiceRequest").addEventListener("click", () => document.getElementById("serviceRequestModal").showModal());
  bindResidentPaymentActions(moduleContent);
  bindResidentTicketActions(moduleContent);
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

function bindResidentPaymentActions(moduleContent) {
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
      await renderResidentPortal(moduleContent);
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
      await renderResidentPortal(moduleContent);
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
      await renderResidentPortal(moduleContent);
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
      <div class="public-search-hero"><div><p class="eyebrow">YOUR NEXT CHAPTER STARTS HERE</p><h2>Find a PG that feels right.</h2><p>Compare the real price, meals and deposit before you send an enquiry.</p></div><span class="search-illustration">${iconMarkup("building", 54)}</span></div>
      <form id="publicSearchForm" class="public-search-controls"><label>Search by area, PG or amenity<input name="q" placeholder="Search name, area or amenity" value="${escapeHtml(initialQuery)}"></label><label>City<input name="city" placeholder="Any city" value="${escapeHtml(initialCity)}"></label><button class="button button-primary" type="submit">${iconMarkup("search", 14)} Search PGs</button></form>
      <div class="listing-heading"><div><h2>Places to stay</h2><p id="listingCount">${properties.length} PGs with public listings</p></div><span class="trust-note">No install needed to enquire</span></div>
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
  if (!properties.length) return `<div class="empty-state">No public PGs match that search. Try another area or amenity.</div>`;
  return properties.map(property => {
    const rates = property.rates;
    const lowest = rates.length ? Math.min(...rates.map(rate => rate.price)) : null;
    const ratePeriod = rates.find(rate => rate.price === lowest)?.period;
    return `<article class="public-property-card">
      <div class="public-property-cover ${escapeHtml(property.image)}"><span class="cover-house">${iconMarkup("building", 46)}</span><span class="availability-badge">${property.availableBeds} beds available</span></div>
      <div class="public-property-body"><div class="listing-city">${escapeHtml(property.city)} · PG accommodation</div><h3>${escapeHtml(property.name)}</h3><p class="listing-location">${iconMarkup("building", 13)} ${escapeHtml(property.location)}</p><p class="listing-description">${escapeHtml(property.description)}</p><div class="amenity-list">${property.amenities.slice(0, 4).map(amenity => `<span>${escapeHtml(amenity)}</span>`).join("")}</div><div class="listing-price-row"><span>${lowest === null ? "Rates unavailable" : `From <strong>${money(lowest)}</strong> / ${ratePeriod === "day" ? "day" : "month"}`}</span><button class="button button-primary" data-view-property="${escapeHtml(property.id)}">See prices &amp; details ${iconMarkup("arrow-right", 14)}</button></div></div>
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

function renderPublicPropertyRates(property, selectedRateId) {
  return property.rates.map(rate => `
    <label class="public-rate ${rate.id === selectedRateId ? "selected" : ""}">
      <input type="radio" name="rateId" value="${escapeHtml(rate.id)}" ${rate.id === selectedRateId ? "checked" : ""}>
      <span class="public-rate-copy"><strong>${rate.period === "day" ? "Day-wise" : "Monthly"} · ${rate.foodIncluded ? "With food" : "Without food"}</strong><small>${rate.foodIncluded ? escapeHtml(rate.foodDetails) : "Meals are not included"}</small><small>Security deposit: ${money(rate.deposit)} · Minimum ${rate.minimumStay} ${rate.period === "day" ? "day(s)" : "month(s)"}</small></span>
      <span class="public-rate-price"><strong>${money(rate.price)}</strong><small>/ ${rate.period === "day" ? "day" : "month"}</small></span>
    </label>`).join("");
}

async function renderPublicProperty(moduleContent, property, onBack, onSignIn) {
  const defaultRate = property.rates[0];
  const canRequestStay = state.user?.role === "resident";
  setBreadcrumb(property.name);
  moduleContent.innerHTML = `
    <section class="public-detail">
      <button class="back-link" id="backToListings">${iconMarkup("arrow-left", 15)} All PGs</button>
      <div class="public-detail-header"><div class="public-property-cover detail-cover ${escapeHtml(property.image)}"><span class="cover-house">${iconMarkup("building", 46)}</span><span class="availability-badge">${property.availableBeds} beds available</span></div><div class="detail-title"><p class="eyebrow">${escapeHtml(property.city)} · VERIFIED LISTING</p><h2>${escapeHtml(property.name)}</h2><p>${iconMarkup("building", 13)} ${escapeHtml(property.location)}</p><p>${escapeHtml(property.description)}</p><div class="amenity-list">${property.amenities.map(amenity => `<span>${escapeHtml(amenity)}</span>`).join("")}</div></div></div>
      <div class="public-detail-grid">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Choose your stay</h2><p>Prices are per person. Food inclusion and deposits are shown clearly.</p></div></div><form id="stayRequestForm" class="stay-request-form">
          <div class="public-rates">${renderPublicPropertyRates(property, defaultRate?.id)}</div>
          ${canRequestStay ? `<div class="resident-account-summary"><strong>Requesting as ${escapeHtml(state.user.fullName)}</strong><small>${escapeHtml(state.user.email)} · ${escapeHtml(state.user.phone)}</small></div>` : `<div class="resident-account-summary"><strong>Resident account required</strong><small>Sign in or create a resident account to send a stay request.</small><button class="text-button" type="button" id="residentSignIn">Sign in / register ${iconMarkup("arrow-right", 14)}</button></div>`}
          <div class="request-date-row"><label>Move-in date<input name="moveIn" type="date" required min="${new Date().toISOString().slice(0, 10)}"></label><label>Stay length<input name="stayLength" type="number" min="${defaultRate?.minimumStay || 1}" max="365" value="${defaultRate?.minimumStay || 1}" required><small id="stayLengthUnit">${defaultRate?.period === "day" ? "Days" : "Months"}</small></label></div>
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
  const radios = Array.from(form.querySelectorAll('input[name="rateId"]'));
  function updateSelectedRate() {
    const rate = property.rates.find(item => item.id === form.elements.rateId?.value);
    radios.forEach(radio => radio.closest(".public-rate").classList.toggle("selected", radio.checked));
    if (!rate) {
      moduleContent.querySelector("#selectedRateSummary").textContent = "Rates are not available for this stay yet.";
      return;
    }
    form.elements.stayLength.min = String(rate.minimumStay);
    form.elements.stayLength.value = String(Math.max(Number(form.elements.stayLength.value) || rate.minimumStay, rate.minimumStay));
    moduleContent.querySelector("#stayLengthUnit").textContent = rate.period === "day" ? "Days" : "Months";
    const estimated = rate.price * Number(form.elements.stayLength.value);
    moduleContent.querySelector("#selectedRateSummary").innerHTML = `<span>Estimated stay price (${form.elements.stayLength.value} ${rate.period === "day" ? "day(s)" : "month(s)"})</span><strong>${money(estimated)}</strong><small>${money(rate.price)} / ${rate.period === "day" ? "day" : "month"} · ${rate.foodIncluded ? `Meals: ${escapeHtml(rate.foodDetails)}` : "Meals not included"} · Deposit ${money(rate.deposit)} extra</small>`;
  }
  radios.forEach(radio => radio.addEventListener("change", updateSelectedRate));
  form.elements.stayLength.addEventListener("input", updateSelectedRate);
  updateSelectedRate();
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
      }).join("") : `<div class="empty-state">No requests match these filters.</div>`}</div>
      ${visibleTickets.length ? `<div id="ticketSearchEmpty" class="empty-state" hidden>No requests match your search.</div><nav id="ticketPagination" class="finance-pagination" aria-label="Service request pages"></nav>` : ""}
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
    emptySelector: "#ticketSearchEmpty",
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
    moduleContent.innerHTML = `
      <section class="setup-panel staff-management">
        <div class="setup-panel-heading"><div><h2>Manage your staff</h2><p>Invite team members to a property. They’ll set their own password using a single-use link that expires after 48 hours.</p></div><span class="setup-icon">${iconMarkup("users", 16)}</span></div>
        ${state.properties.length ? `<form id="staffInviteForm" class="staff-invite-form" novalidate>
          <label>Full name<input name="name" required minlength="2" maxlength="100" autocomplete="name" placeholder="Staff member's name"><small class="field-error" data-error-for="name" aria-live="polite"></small></label>
          <label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="name@example.com"><small class="field-error" data-error-for="email" aria-live="polite"></small></label>
          <label>Mobile number${phoneInputMarkup("Mobile number", true)}<small class="field-error" data-error-for="phone" aria-live="polite"></small></label>
          <label>Role / designation<input name="designation" required minlength="2" maxlength="100" placeholder="e.g. Property manager"><small class="field-error" data-error-for="designation" aria-live="polite"></small></label>
          <label>Property<select id="inviteProperty" name="propertyId" required>${state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedProperty ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select><small class="field-error" data-error-for="propertyId" aria-live="polite"></small></label>
          <button class="button button-primary" type="submit">Create invitation ${iconMarkup("arrow-right", 15)}</button>
        </form><p class="local-mail-note">${iconMarkup("info", 14)} No email provider is configured. Invitations are not emailed; use the secure local preview to share the activation link.</p>` : `<div class="empty-state">Create a PG property before inviting staff.</div>`}
        <div id="staffEmailPreview" class="staff-email-preview hidden"></div>
        <section class="staff-management-section"><h3>Invitations</h3>
          <div class="staff-directory">${directory.invitations.length ? directory.invitations.map(invitation => `<article class="staff-directory-row">
            <span class="staff-directory-avatar" aria-hidden="true">${escapeHtml((invitation.name || invitation.email || "?").split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span>
            <span><strong>${escapeHtml(invitation.name || "Staff invitation")}</strong><small>${escapeHtml(invitation.email || "")} · ${escapeHtml(invitation.designation || "Staff")}</small></span>
            <small>${escapeHtml(invitation.propertyName)} · Expires ${escapeHtml(new Date(invitation.expiresAt).toLocaleString())}</small>
            <span><span class="staff-status-badge status-${escapeHtml(invitation.status)}">${escapeHtml(invitation.status)}</span><small class="staff-delivery-status">${invitation.deliveryStatus === "not_sent" ? "Email not sent · local preview only" : "Delivery status unavailable"}</small></span>
            <span class="staff-row-actions">${invitation.status === "pending" ? `<button class="button button-secondary" type="button" data-invitation-preview="${escapeHtml(invitation.id)}">Preview email</button><button class="button button-secondary" type="button" data-invitation-resend="${escapeHtml(invitation.id)}">Resend</button><button class="button button-danger" type="button" data-invitation-revoke="${escapeHtml(invitation.id)}">Revoke</button>` : ["expired", "revoked"].includes(invitation.status) ? `<button class="button button-secondary" type="button" data-invitation-resend="${escapeHtml(invitation.id)}">Resend invitation</button>` : ""}</span>
          </article>`).join("") : `<div class="empty-state">No invitations yet. Add a team member to get started.</div>`}</div>
        </section>
        <section class="staff-management-section"><h3>Staff members</h3>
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
          <button class="button button-secondary" type="button" data-staff-view="${escapeHtml(member.id)}">View profile</button>
          <button class="button button-secondary" type="button" data-staff-edit="${escapeHtml(member.id)}">Edit</button>
          <button class="button button-secondary" type="button" data-staff-active="${escapeHtml(member.id)}" data-next-active="${!member.active}">${member.active ? "Deactivate" : "Activate"}</button>
          <button class="button button-danger" type="button" data-staff-delete="${escapeHtml(member.id)}">Delete</button>
        </span>
      </article>`).join("") : `<div class="empty-state">${directory.staff.length ? "No staff match these filters." : "Staff who accept their invitation will appear here."}</div>`;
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
          profileContent.innerHTML = `
            <div class="staff-profile-grid">
              <span><small>Account</small><strong class="staff-status-badge ${profile.staff.active ? "status-active" : "status-inactive"}">${profile.staff.active ? "Active" : "Inactive"}</strong></span>
              <span><small>Role / responsibility</small><strong>${escapeHtml(profile.staff.designation)}</strong></span>
              <span><small>Email</small><strong>${escapeHtml(profile.staff.email)}</strong></span>
              <span><small>Phone</small><strong>${escapeHtml(profile.staff.phone || "Not provided")}</strong></span>
              <span><small>Joined</small><strong>${escapeHtml(formatDate(profile.staff.joinedAt))}</strong></span>
              <span><small>Invitation accepted</small><strong>${escapeHtml(formatDate(profile.staff.invitationAcceptedAt))}</strong></span>
              <span class="staff-profile-properties"><small>Property access</small><strong>${profile.staff.properties.length ? profile.staff.properties.map(property => escapeHtml(property.name)).join(", ") : "No properties assigned"}</strong></span>
              <span><small>Open assigned requests</small><strong>${profile.workSummary.open}</strong></span>
              <span><small>Resolved / closed requests</small><strong>${profile.workSummary.completed}</strong></span>
            </div>
            <section class="staff-profile-requests"><h3>Recent assigned requests</h3>${profile.recentRequests.length ? profile.recentRequests.map(ticket => `<article><span><strong>${escapeHtml(ticket.ticketNumber)} · ${escapeHtml(ticket.subject)}</strong><small>${escapeHtml(ticket.propertyName)}</small></span><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></article>`).join("") : `<p class="empty-state">No assigned service requests yet.</p>`}</section>`;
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

async function showStaffEmailPreview(invitationId, moduleContent) {
  const preview = await api(`/api/owner/staff-invitations/${encodeURIComponent(invitationId)}/email-preview`);
  const container = moduleContent.querySelector("#staffEmailPreview");
  if (!container) return;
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
      <div class="admin-table-wrap" role="region" aria-label="PG owner account results" tabindex="0"><table class="admin-directory-table"><thead><tr><th>PG / organization</th><th>Owner</th><th>Account status</th><th>Joined</th><th>Actions</th></tr></thead><tbody>${ownerRows || `<tr><td colspan="5"><div class="empty-state">${ownerSearch ? "No owners match your search." : "No PG owner accounts in this status."}</div></td></tr>`}</tbody></table></div>
      ${paginationMarkup("owner", directory)}
    </section>` : ""}
    ${view === "properties" ? `<section class="setup-panel admin-directory-panel">
      <div class="setup-panel-heading"><div><h2>PG listings</h2><p>Monitor listing visibility and safely deactivate or archive PGs.</p></div></div>
      <form class="admin-directory-filters" id="adminPropertyFilters"><label>Search PG listings<input name="search" type="search" value="${escapeHtml(propertySearch)}" placeholder="PG, owner, area or city"></label><button class="button button-primary" type="submit">Search</button></form>
      <div class="admin-status-tabs" role="group" aria-label="Filter PG listings">${listingStatusOptions.map(([value, label, count]) => `<button type="button" data-property-status="${value}" aria-pressed="${propertyStatus === value}">${label}<span>${count}</span></button>`).join("")}</div>
      <div class="admin-table-wrap" role="region" aria-label="PG listing results" tabindex="0"><table class="admin-directory-table"><thead><tr><th>PG listing</th><th>Owner</th><th>Status / occupancy</th><th>Listed</th><th>Actions</th></tr></thead><tbody>${propertyRows || `<tr><td colspan="5"><div class="empty-state">${propertySearch ? "No PG listings match your search." : "No PG listings in this status."}</div></td></tr>`}</tbody></table></div>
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
  moduleContent.innerHTML = `
    <section class="listing-toolbar"><label>Search properties<input id="propertySearch" type="search" value="${escapeHtml(routeParams.get("propertySearch") || "")}" placeholder="Name, area or city"></label><label>Status<select id="propertyStatusFilter"><option value="all">All properties</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option></select></label><span id="propertySearchCount"></span></section>
    ${properties.length ? `<section class="dynamic-property-grid" id="propertyList">${properties.map(property => {
      const available = Math.max(0, property.capacity - property.occupied);
      const occupancy = property.capacity ? Math.round((property.occupied / property.capacity) * 100) : 0;
      const activeRates = property.rates.filter(rate => rate.enabled).length;
      return `<article class="setup-panel dynamic-property-card" data-listing-search="${escapeHtml(`${property.name} ${property.location} ${property.city}`)}" data-property-search="${escapeHtml(`${property.name} ${property.location} ${property.city}`)}" data-property-status="${property.archived ? "archived" : property.active ? "active" : "inactive"}">
        <div class="setup-panel-heading"><div><h2>${escapeHtml(property.name)}</h2><p>${escapeHtml(property.location)} · ${escapeHtml(property.city)}</p></div><span class="status-pill ${property.archived ? "inactive" : property.active ? (property.published ? "published" : "draft") : "inactive"}">${property.archived ? "Archived" : property.active ? (property.published ? "Published" : "Private draft") : "Inactive"}</span></div>
        <p>${escapeHtml(property.description || "No property description added yet.")}</p>
        <div class="property-summary-metrics"><span><strong>${property.occupied} / ${property.capacity}</strong><small>Beds occupied</small></span><span><strong>${available}</strong><small>Beds available</small></span><span><strong>${occupancy}%</strong><small>Occupancy</small></span><span><strong>${activeRates}</strong><small>Active rates</small></span></div>
        <div class="mini-progress"><span style="width:${occupancy}%"></span></div>
        ${property.archived ? `<p class="admin-retention-note">Archived by a platform administrator. Historical records are retained and this PG cannot be republished.</p>` : `<div class="staff-row-actions"><button class="button button-secondary" type="button" data-property-settings="${escapeHtml(property.id)}">Edit property &amp; rates</button><button class="button button-secondary" type="button" data-property-toggle="${escapeHtml(property.id)}" data-next-active="${!property.active}" ${property.occupied && property.active ? "disabled title=\"End or transfer active stays first\"" : ""}>${property.active ? "Deactivate" : "Activate"}</button><button class="button button-danger" type="button" data-property-delete="${escapeHtml(property.id)}">Delete if unused</button></div>`}
      </article>`;
    }).join("")}</section><div id="propertySearchEmpty" class="empty-state" hidden>No properties match these filters.</div><nav id="propertyPagination" class="finance-pagination" aria-label="Property pages"></nav>` : `<section class="empty-state">No PG properties yet. Add a property to start configuring rooms, pricing and notices.</section>`}`;
  if (properties.length) bindListingControls({
    container: moduleContent,
    rowSelector: ".dynamic-property-card",
    searchSelector: "#propertySearch",
    searchParam: "propertySearch",
    pageParam: "propertyPage",
    paginationSelector: "#propertyPagination",
    countSelector: "#propertySearchCount",
    emptySelector: "#propertySearchEmpty",
    pageSize: 10,
    filters: [{ selector: "#propertyStatusFilter", param: "propertyStatus", datasetKey: "propertyStatus", defaultValue: "all" }]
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
  moduleContent.querySelectorAll("[data-property-delete]").forEach(button => button.addEventListener("click", async () => {
    const property = properties.find(item => item.id === button.dataset.propertyDelete);
    if (!property || !(await confirmAction(`Permanently delete ${property.name}? This is only allowed when it has no linked business records.`, {
      title: "Delete property", confirmLabel: "Delete property", destructive: true
    }))) return;
    button.disabled = true;
    try {
      await api(`/api/properties/${encodeURIComponent(property.id)}`, { method: "DELETE", body: JSON.stringify({}) });
      state.properties = properties.filter(item => item.id !== property.id);
      showToast("Unused property deleted.", "success");
      await renderPropertiesPage(moduleContent);
    } catch (error) {
      showToast(error.message, "error");
      button.disabled = false;
    }
  }));
}

async function renderResidentsPage(moduleContent) {
  const residents = await api("/api/residents");
  state.residents = residents;
  moduleContent.innerHTML = residents.length ? `
    <section class="setup-panel">
      <div class="setup-panel-heading"><div><h2>Resident stays</h2><p>Resident records and room assignments stored for your properties.</p></div><span class="setup-icon">${residents.length}</span></div>
      <div class="listing-toolbar"><label>Search residents<input id="residentSearch" type="search" placeholder="Name, property or room"></label><label>Property<select id="residentPropertyFilter"><option value="all">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}">${escapeHtml(property.name)}</option>`).join("")}</select></label><label>Status<select id="residentStatusFilter"><option value="all">All stays</option><option value="active">Active</option><option value="ended">Ended</option></select></label><span id="residentSearchCount"></span></div>
      <div class="lead-table-wrap responsive-table" role="region" aria-label="Resident stay records" tabindex="0"><table class="lead-table resident-table"><thead><tr><th>RESIDENT</th><th>PROPERTY</th><th>ROOM / BED</th><th>PLAN</th><th>START DATE</th><th>NEXT DUE</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>${residents.map(resident => {
        const property = state.properties.find(item => item.id === resident.propertyId);
        const plan = property?.rates.find(rate => rate.id === resident.planId);
        return `<tr data-listing-search="${escapeHtml(`${resident.resident.name} ${resident.resident.phone || ""} ${resident.property} ${resident.room} ${resident.bed}`)}" data-resident-search="${escapeHtml(`${resident.resident.name} ${resident.resident.phone || ""} ${resident.property} ${resident.room} ${resident.bed}`)}" data-resident-property="${escapeHtml(resident.propertyId)}" data-resident-status="${escapeHtml(resident.status)}"><td><span class="lead-person"><span class="lead-initials">${escapeHtml(resident.resident.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span><span><strong>${escapeHtml(resident.resident.name)}</strong><small>${escapeHtml(resident.resident.phone || "No phone recorded")}</small></span></span></td><td>${escapeHtml(resident.property)}</td><td>${escapeHtml(resident.room)} · ${escapeHtml(resident.bed)}</td><td>${escapeHtml(plan ? rateLabel(plan) : "Rate unavailable")} · ${money(resident.contractedPrice)}</td><td>${escapeHtml(validDateForDisplay(resident.startDate))}</td><td>${escapeHtml(validDateForDisplay(resident.nextDueDate))}</td><td><span class="status-pill ${escapeHtml(statusClass(resident.status))}">${escapeHtml(resident.status)}</span></td><td><div class="staff-row-actions">${resident.status === "active" ? `<button class="button button-secondary" type="button" data-stay-edit="${escapeHtml(resident.id)}">Edit stay</button><button class="button button-danger" type="button" data-stay-end="${escapeHtml(resident.id)}">End stay</button>` : `<span class="muted-text">History retained</span>`}</div></td></tr>`;
      }).join("")}</tbody></table></div>
      <div id="residentSearchEmpty" class="empty-state" hidden>No residents match these filters.</div><nav id="residentPagination" class="finance-pagination" aria-label="Resident pages"></nav>
    </section>` : `<section class="empty-state">No resident stays are recorded yet. Approved stay requests will appear here.</section>`;
  if (residents.length) bindListingControls({
    container: moduleContent,
    rowSelector: "tbody tr[data-listing-search]",
    searchSelector: "#residentSearch",
    searchParam: "residentSearch",
    pageParam: "residentPage",
    paginationSelector: "#residentPagination",
    countSelector: "#residentSearchCount",
    emptySelector: "#residentSearchEmpty",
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
  moduleContent.innerHTML = `
    <section class="finance-workspace">
      <div class="ticket-metrics finance-metrics">
        <article><span>Total collected</span><strong>${money(finance.summary.totalCollected)}</strong></article>
        <article><span>Collected this month</span><strong>${money(finance.summary.collectedThisMonth)}</strong></article>
        <article><span>Rent due this month</span><strong>${money(finance.summary.rentDueThisMonth)}</strong></article>
        <article><span>Deposits recorded</span><strong>${money(finance.summary.depositsHeld)}</strong></article>
        <article><span>Pending transactions</span><strong>${money(finance.summary.pendingAmount)}</strong><small>${finance.summary.pendingPaymentCount} pending</small></article>
        <article><span>Successful payments</span><strong>${finance.summary.successfulPaymentCount}</strong></article>
        <article><span>Failed transactions</span><strong>${finance.summary.failedPaymentCount}</strong></article>
        <article><span>Expenses this month</span><strong>${money(finance.summary.expensesThisMonth)}</strong></article>
      </div>
      <div class="setup-columns finance-forms">
        <section class="setup-panel">
          <div class="setup-panel-heading"><div><h2>Record a resident payment</h2><p>Manually record rent, deposits or another transaction.</p></div><span class="setup-icon">${iconMarkup("wallet", 16)}</span></div>
          ${activeStays.length ? `<form id="recordPaymentForm" class="settings-form">
            <label>Resident stay<select name="stayId" required>${activeStays.map(stay => `<option value="${escapeHtml(stay.id)}">${escapeHtml(stay.resident.name)} · ${escapeHtml(stay.property)} · Room ${escapeHtml(stay.room)}</option>`).join("")}</select></label>
            <label>Payment type<select name="type"><option value="rent">Rent</option><option value="deposit">Deposit</option><option value="other">Other</option></select></label>
            <label>Amount<input name="amount" type="number" min="1" max="100000000" required></label>
            <label>Payment date<input name="date" type="date" value="${today}" required></label>
            <label>Status<select name="status"><option value="Paid">Paid</option><option value="Pending">Pending</option></select></label>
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
        </div>
        <p id="paymentFilterCount" class="finance-filter-count"></p>
        <div class="lead-table-wrap responsive-table" role="region" aria-label="Payment records" tabindex="0"><table class="lead-table payment-table"><thead><tr><th>DATE</th><th>RESIDENT</th><th>PROPERTY / ROOM</th><th>TYPE</th><th>REFERENCE</th><th>METHOD</th><th>AMOUNT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody id="paymentRows"></tbody></table></div>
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

  const paymentRows = moduleContent.querySelector("#paymentRows");
  function filteredPayments() {
    const query = moduleContent.querySelector("#paymentSearch").value.trim().toLowerCase();
    const resident = moduleContent.querySelector("#paymentTenantFilter").value;
    const property = moduleContent.querySelector("#paymentPropertyFilter").value;
    const status = moduleContent.querySelector("#paymentStatusFilter").value.toLowerCase();
    const from = moduleContent.querySelector("#paymentFromFilter").value;
    const to = moduleContent.querySelector("#paymentToFilter").value;
    return finance.payments.filter(payment => {
      const searchable = `${payment.transactionReference || ""} ${payment.label} ${payment.resident} ${payment.property} ${payment.room}`.toLowerCase();
      return (!query || searchable.includes(query)) &&
        (!resident || payment.resident === resident) &&
        (!property || payment.property === property) &&
        (!status || payment.status.toLowerCase() === status) &&
        (!from || payment.date >= from) &&
        (!to || payment.date <= to);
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
    </tr>`).join("") : `<tr><td colspan="9"><div class="empty-state">${finance.payments.length ? "No transactions match these filters." : "No payments have been recorded yet."}</div></td></tr>`;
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

async function renderAnalytics(moduleContent) {
  const locationParams = new URLSearchParams(window.location.search);
  const dashboardParams = new URLSearchParams();
  ["month", "year", "from", "to", "propertyId"].forEach(key => {
    if (locationParams.has(key)) dashboardParams.set(key, locationParams.get(key));
  });
  const dashboard = await api(`/api/dashboard${dashboardParams.size ? `?${dashboardParams}` : ""}`);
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

async function renderModule(page) {
  if (page === "Rates & notices") return renderRatesAndNotices(document.getElementById("moduleContent"));
  if (page === "Find a PG") return renderFindPG(document.getElementById("moduleContent"));
  if (page === "Resident app") return renderResidentPortal(document.getElementById("moduleContent"));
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

function syncMobileNavigation() {
  const sidebar = document.getElementById("sidebar");
  if (!window.matchMedia("(max-width: 840px)").matches || !sidebar.classList.contains("open")) {
    setMobileNavigationOpen(false);
  }
}

function setPage(page, { historyMode = "push" } = {}) {
  const allowedPages = allowedWorkspacePages();
  if (!allowedPages.includes(page)) return;
  state.page = page;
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
    history[historyMode === "replace" ? "replaceState" : "pushState"]({ page }, "", `${url.pathname}${url.search}${url.hash}`);
  }
  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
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
    renderModule(page).catch(error => {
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
    });
  }
  document.querySelectorAll(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  document.querySelectorAll(".mobile-nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  if (page !== "Find a PG") setBreadcrumb(null);
  setMobileNavigationOpen(false, { restoreFocus: document.getElementById("sidebar").classList.contains("open") });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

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

function configureWorkspace() {
  const role = state.user.role;
  const allowedPages = allowedWorkspacePages();
  const staffNavigation = document.querySelector('.nav-link[data-page="Staff workspace"]');
  if (staffNavigation) {
    staffNavigation.innerHTML = `<span class="nav-icon" data-lucide="users"></span>${role === "owner" ? "Staff management" : "Staff workspace"}`;
    hydrateLucideIcons(staffNavigation);
  }
  document.querySelectorAll(".nav-link, .mobile-nav-link").forEach(button => {
    const hidden = !allowedPages.includes(button.dataset.page);
    button.hidden = hidden;
    button.classList.toggle("hidden", hidden);
  });
  document.querySelectorAll(".primary-nav .nav-label").forEach(label => { label.hidden = role !== "owner"; });
  const datePicker = document.querySelector(".date-picker");
  datePicker.hidden = role !== "owner";
  datePicker.classList.toggle("hidden", role !== "owner");
  const notificationButton = document.querySelector(".notification-button");
  notificationButton.hidden = role !== "owner";
  notificationButton.classList.toggle("hidden", role !== "owner");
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
  const currentMonth = new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  const currentMonthLabel = datePicker.querySelector("span:nth-child(2)");
  if (currentMonthLabel) currentMonthLabel.textContent = currentMonth;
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
      if (state.page === "Resident app") await renderResidentPortal(document.getElementById("moduleContent"));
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
  document.getElementById("leadRows").addEventListener("click", async event => {
    const button = event.target.closest("[data-lead-id]");
    if (!button) return;
    const lead = state.leads.find(item => item.id === button.dataset.leadId);
    if (!lead || lead.status === "Booking") {
      showToast("Booking details are up to date.");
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
    button.addEventListener("click", () => setPage(button.dataset.page));
  });
  document.getElementById("pageContent").addEventListener("click", event => {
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
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.getElementById("sidebar").classList.contains("open")) {
      setMobileNavigationOpen(false, { restoreFocus: true });
    }
  });
  document.getElementById("helpButton").addEventListener("click", () => showToast("Our onboarding team is here to help."));
  const openAccount = () => document.getElementById("accountDialog").showModal();
  document.getElementById("profileButton").addEventListener("click", openAccount);
  document.getElementById("accountButton").addEventListener("click", openAccount);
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
  document.getElementById("closeStaffProfile").addEventListener("click", () => document.getElementById("staffProfileDialog").close());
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
  if (state.user.role === "staff") state.staffId = state.user.staffId;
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
