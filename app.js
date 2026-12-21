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
  toastTimer: null
};

const iconMap = { bed: "▤", wallet: "₹", spark: "✳", door: "⌂" };
const pageDescriptions = {
  "Properties": ["Your properties", "Manage PG details, rates, visibility and available capacity."],
  "Residents": ["Residents", "Current and previous resident stays from your property records."],
  "Bookings & leads": ["Bookings & leads", "Review stay applications and follow up on enquiries."],
  "Payments": ["Payments & finance", "Record resident payments and property expenses."],
  "Operations": ["Service requests", "Review resident requests, set priority and assign staff."],
  "Growth centre": ["Your growth centre", "Track published listings, available beds and enquiry activity."],
  "Analytics": ["Business insights", "Explore occupancy, payments, expenses and enquiry trends."],
  "Platform admin": ["Platform administration", "Review PG owner registrations."],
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

function showAuthScreen(mode = "login", role = "resident", message = "") {
  const authView = document.getElementById("authView");
  document.getElementById("app").classList.add("hidden");
  authView.classList.remove("hidden");
  const roleOptions = [
    ["resident", "Resident"],
    ["owner", "PG owner"],
    ["staff", "Staff invite"]
  ];
  authView.innerHTML = `
    <section class="auth-card">
      <a class="brand auth-brand" href="#"><span class="brand-mark"><span></span><span></span><span></span><span></span></span><span class="brand-name">staywise<span class="brand-period">.</span></span></a>
      <p class="eyebrow">${mode === "login" ? "WELCOME BACK" : "GET STARTED"}</p>
      <h1>${mode === "login" ? "Sign in to Staywise" : "Create your account"}</h1>
      <p class="auth-intro">${mode === "login" ? "Choose your workspace and continue managing a better stay." : "Residents can join in minutes. New PG owners can prepare drafts while their account is reviewed."}</p>
      ${message ? `<p class="auth-message" role="alert">${escapeHtml(message)}</p>` : ""}
      ${mode === "register" ? `<div class="auth-role-switch">${roleOptions.map(([value, label]) => `<button type="button" class="${role === value ? "selected" : ""}" data-auth-role="${value}">${label}</button>`).join("")}</div>` : ""}
      <form id="authForm" class="auth-form">
        ${mode === "register" ? `<label>Full name<input name="fullName" required maxlength="100" autocomplete="name" placeholder="Your name"></label><label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"></label><label>Phone number<input name="phone" type="tel" required maxlength="30" autocomplete="tel" placeholder="+91 phone number"></label>${role === "owner" ? `<label>Business or organization name<input name="organizationName" required maxlength="150" placeholder="e.g. Cedar Living"></label>` : ""}${role === "staff" ? `<label>Owner invitation code<input name="invitationCode" required maxlength="100" autocomplete="one-time-code" placeholder="Paste the code from your PG owner"></label>` : ""}<label>Password<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="At least 12 characters"></label>` : `<label>Email address<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"></label><label>Password<input name="password" type="password" required maxlength="128" autocomplete="current-password" placeholder="Your password"></label>`}
        <button class="button button-primary auth-submit" type="submit">${mode === "login" ? "Sign in" : "Create account"} <span>→</span></button>
      </form>
      <p class="auth-switch">${mode === "login" ? `New here? <button type="button" data-auth-mode="register">Create an account</button>` : `Already registered? <button type="button" data-auth-mode="login">Sign in</button>`}</p>
    </section>
    <p class="auth-footnote">Staywise · A better way to manage shared living</p>`;

  authView.querySelectorAll("[data-auth-mode]").forEach(button => button.addEventListener("click", () => showAuthScreen(button.dataset.authMode, "resident")));
  authView.querySelectorAll("[data-auth-role]").forEach(button => button.addEventListener("click", () => showAuthScreen("register", button.dataset.authRole)));
  authView.querySelector("#authForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form).entries());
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

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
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

function renderStats(stats) {
  document.getElementById("statsGrid").innerHTML = stats.map(stat => `
    <article class="stat-card">
      <div class="stat-top"><span>${escapeHtml(stat.label)}</span><span class="stat-icon tone-${escapeHtml(stat.tone)}">${iconMap[stat.icon] || "✳"}</span></div>
      <div class="stat-value-line"><strong class="stat-value">${escapeHtml(stat.value)}</strong><span class="stat-note">${escapeHtml(stat.change)}</span></div>
    </article>
  `).join("");
}

function renderChart(values, labels, elementId = "collectionChart") {
  const chart = document.getElementById(elementId);
  if (!values.length || !values.some(value => value > 0)) {
    chart.innerHTML = `<p class="empty-inline">Payment records will appear here after you record a collection.</p>`;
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
    x: left + (plotWidth * index) / (values.length - 1),
    y: top + plotHeight * (1 - value / maxValue)
  }));
  const pathData = points.map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`).join(" ");
  const area = `${pathData} L${points[points.length - 1].x},${top + plotHeight} L${points[0].x},${top + plotHeight} Z`;
  const lines = [0, 1, 2].map(index => {
    const y = top + (plotHeight * index) / 2;
    return `<line class="chart-grid-line" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/>`;
  }).join("");
  const labelNodes = labels.map((label, index) => {
    const x = left + (plotWidth * index) / (labels.length - 1);
    return `<text class="chart-label" x="${x}" y="${height - 3}" text-anchor="middle">${label}</text>`;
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
      <span class="property-photo"><span class="house-icon"></span></span>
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
      <td><button class="lead-action" data-lead-id="${escapeHtml(lead.id)}" data-next-status="${escapeHtml(nextStatus)}">${lead.status === "Booking" ? "View" : "Next step →"}</button></td>
    </tr>`;
  }).join("") : `<tr><td colspan="7" class="empty-inline">No enquiries recorded yet.</td></tr>`;
}

async function renderLeadsInbox(moduleContent) {
  const [leads, stayRequests] = await Promise.all([api("/api/leads"), api("/api/stay-requests")]);
  state.leads = leads;
  const stayRequestIds = new Set(stayRequests.map(item => item.id));
  moduleContent.innerHTML = `
    <section class="setup-panel inbox-panel">
      <div class="setup-panel-heading"><div><h2>Enquiries &amp; stay requests</h2><p>Review move-in requests, selected rates and food preferences, then update the follow-up stage.</p></div><span class="setup-icon">↗</span></div>
      ${leads.length ? `<div class="lead-table-wrap"><table class="lead-table inbox-table"><thead><tr><th>PROSPECT</th><th>PROPERTY</th><th>REQUESTED OPTION</th><th>MOVE-IN</th><th>STAY REQUEST</th><th>OWNER REVIEW</th><th>PIPELINE</th></tr></thead><tbody>${leads.map(lead => {
        const stay = stayRequests.find(item => item.id === lead.id);
        const option = stay ? `${stay.rateLabel} · ${stay.foodIncluded ? "With food" : "Without food"} · ${stay.stayLength} ${stay.billingPeriod === "day" ? "day(s)" : "month(s)"} · ${money(stay.pricePerPeriod)} / ${stay.billingPeriod} · est. ${money(stay.estimatedTotal)}` : lead.rateId ? rateLabel({ period: lead.rateId.startsWith("day-") ? "day" : "month", foodIncluded: lead.rateId.includes("with-food") }) : "Not specified";
        const moveIn = validDateForDisplay(lead.moveIn);
        const review = !stay ? "—" : stay.approvalStatus === "pending" ? `<div class="stay-review-controls"><input aria-label="Room" data-review-room="${escapeHtml(stay.id)}" maxlength="40" placeholder="Room"><input aria-label="Bed" data-review-bed="${escapeHtml(stay.id)}" maxlength="40" placeholder="Bed"><button class="button button-primary" type="button" data-stay-decision="approve" data-stay-id="${escapeHtml(stay.id)}">Approve</button><button class="button button-secondary" type="button" data-stay-decision="reject" data-stay-id="${escapeHtml(stay.id)}">Decline</button></div>` : `<span class="status-pill ${stay.approvalStatus === "approved" ? "booking" : "lost"}">${escapeHtml(stay.approvalStatus)}${stay.assignedRoom ? ` · ${escapeHtml(stay.assignedRoom)} ${escapeHtml(stay.assignedBed || "")}` : ""}</span>${stay.ownerNote ? `<small class="deposit-note">${escapeHtml(stay.ownerNote)}</small>` : ""}`;
        return `<tr><td><span class="lead-person"><span class="lead-initials">${escapeHtml(lead.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span><span><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.phone)}</small></span></span></td><td>${escapeHtml(lead.property)}</td><td>${escapeHtml(option)}${stay ? `<small class="deposit-note">Deposit ${money(stay.deposit)}${stay.email ? ` · ${escapeHtml(stay.email)}` : ""}</small>` : ""}</td><td>${escapeHtml(moveIn)}</td><td>${stay ? `<span class="status-pill booking">Stay request</span>` : `<span class="source-pill">${escapeHtml(lead.source)}</span>`}</td><td>${review}</td><td><select class="lead-status-select" data-lead-id="${escapeHtml(lead.id)}" data-stay-request="${stayRequestIds.has(lead.id)}">${["New enquiry", "Follow-up", "Visit scheduled", "Booking", "Lost"].map(status => `<option ${status === lead.status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`;
      }).join("")}</tbody></table></div>` : `<div class="empty-state">No enquiries yet. Your public PG page enquiries will appear here.</div>`}
    </section>`;
  moduleContent.querySelectorAll(".lead-status-select").forEach(select => select.addEventListener("change", async () => {
    const route = select.dataset.stayRequest === "true" ? `/api/stay-requests/${encodeURIComponent(select.dataset.leadId)}` : `/api/leads/${encodeURIComponent(select.dataset.leadId)}`;
    try {
      const updated = await api(route, { method: "PATCH", body: JSON.stringify({ status: select.value }) });
      const lead = state.leads.find(item => item.id === select.dataset.leadId);
      if (lead) lead.status = updated.status;
      showToast("Enquiry status updated.");
    } catch (error) {
      showToast(error.message);
      await renderLeadsInbox(moduleContent);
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
    if (decision === "reject" && !window.confirm("Decline this resident stay request?")) return;
    try {
      await api(`/api/stay-requests/${encodeURIComponent(stayId)}/approval`, {
        method: "PATCH",
        body: JSON.stringify({ decision, room, bed })
      });
      showToast(decision === "approve" ? "Stay approved and room assigned." : "Stay request declined.");
      await renderLeadsInbox(moduleContent);
    } catch (error) {
      showToast(error.message);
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
  renderLeads(state.leads);
  document.querySelector(".collection-total strong").textContent = money(dashboard.collectionTotal);
  document.querySelector(".collection-total .trend-pill").hidden = true;
  document.querySelector(".collection-total small").textContent = "Recorded this month";
  document.querySelector(".task-total").textContent = dashboard.tasks.length;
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
        <div class="setup-panel-heading"><div><h2>Property profile</h2><p>Control what future residents see on your PG page.</p></div><span class="setup-icon">⌂</span></div>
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
        <div class="setup-panel-heading"><div><h2>Stay options &amp; pricing</h2><p>Set per-person pricing for daily and monthly stays.</p></div><span class="setup-icon">₹</span></div>
        <form id="ratesForm" class="rates-form"></form>
      </section>
    </div>
    <section class="setup-panel notices-panel">
      <div class="setup-panel-heading"><div><h2>Notices for this PG</h2><p>Publish updates for residents or people considering a stay.</p></div><span class="setup-icon">▤</span></div>
      <form id="noticeForm" class="notice-form">
        <label>Notice title<input name="title" required maxlength="120" placeholder="e.g. Meal plan update"></label>
        <label>Message<textarea name="body" required maxlength="2000" rows="3" placeholder="Share the details clearly with your residents"></textarea></label>
        <div class="notice-controls">
          <label>Who should see this?<select name="audience"><option value="all-residents">All residents</option><option value="current-residents">Current residents only</option><option value="prospective-residents">Prospective residents too</option></select></label>
          <label>Publish status<select name="status"><option value="published">Publish now</option><option value="draft">Save as draft</option></select></label>
          <button class="button button-primary" type="submit" id="noticeSubmit">Publish notice <span>→</span></button>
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
      }
    });
    moduleContent.querySelector("#ratesForm").addEventListener("submit", async event => {
      event.preventDefault();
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
      moduleContent.querySelector("#noticeSubmit").innerHTML = "Save notice <span>→</span>";
      moduleContent.querySelector("#cancelNoticeEdit").classList.remove("hidden");
      form.scrollIntoView({ behavior: "smooth", block: "center" });
    }));
    list.querySelectorAll("[data-delete-notice]").forEach(button => button.addEventListener("click", async () => {
      if (!window.confirm("Delete this notice? Residents will no longer see it.")) return;
      try {
        await api(`/api/notices/${encodeURIComponent(button.dataset.deleteNotice)}`, { method: "DELETE" });
        showToast("Notice deleted.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message);
      }
    }));
  }

  function bindNoticeForm(propertyId) {
    const form = moduleContent.querySelector("#noticeForm");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(form).entries());
      const editingId = state.noticeBeingEdited;
      try {
        await api(editingId ? `/api/notices/${encodeURIComponent(editingId)}` : `/api/properties/${encodeURIComponent(propertyId)}/notices`, {
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify(body)
        });
        state.noticeBeingEdited = null;
        form.reset();
        moduleContent.querySelector("#noticeSubmit").innerHTML = "Publish notice <span>→</span>";
        moduleContent.querySelector("#cancelNoticeEdit").classList.add("hidden");
        showToast(editingId ? "Notice updated." : body.status === "draft" ? "Notice saved as a draft." : "Notice published for this PG.");
        await renderRatesAndNotices(moduleContent);
      } catch (error) {
        showToast(error.message);
      }
    });
    moduleContent.querySelector("#cancelNoticeEdit").addEventListener("click", () => {
      state.noticeBeingEdited = null;
      form.reset();
      moduleContent.querySelector("#noticeSubmit").innerHTML = "Publish notice <span>→</span>";
      moduleContent.querySelector("#cancelNoticeEdit").classList.add("hidden");
    });
  }

  await loadSelectedProperty();
}

function renderOccupierNotices(notices) {
  if (!notices.length) return `<div class="empty-state">No new notices from your property team.</div>`;
  return notices.map(notice => `<article class="notice-row occupier-notice"><span class="resident-icon tone-lavender">▤</span><div><strong>${escapeHtml(notice.title)}</strong><small>${escapeHtml(notice.body)}</small><small class="notice-date">${new Date(notice.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small></div></article>`).join("");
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
    }
  }));
}

async function renderResidentPortal(moduleContent) {
  const stay = await api("/api/occupier/stay");
  if (!stay.hasActiveStay) {
    const applications = stay.applications || await api("/api/occupier/applications");
    moduleContent.innerHTML = `
      <section class="resident-portal resident-onboarding">
        <div class="resident-welcome"><div><p class="eyebrow">YOUR RESIDENT ACCOUNT</p><h2>Welcome, ${escapeHtml(state.user.fullName.split(" ")[0])}.</h2><p>Your stay details will appear here after a PG owner approves your request.</p></div><span class="resident-avatar">${escapeHtml(state.user.fullName.split(" ").map(part => part[0]).join("").slice(0, 2))}</span></div>
        <button class="button button-primary" type="button" id="findAStay">Find a PG <span>→</span></button>
        <section class="resident-applications"><h3>Your stay requests</h3><p>We’ll update this list when a PG owner reviews your request.</p>
          ${applications.length ? applications.map(application => `<article class="resident-application"><div><strong>${escapeHtml(application.property)}</strong><small>${escapeHtml(application.rateLabel)} · ${application.foodIncluded ? "With food" : "Without food"} · ${validDateForDisplay(application.moveIn)}</small></div><span class="status-pill ${escapeHtml(application.approvalStatus)}">${escapeHtml(application.approvalStatus)}</span>${application.assignedRoom ? `<small>Room ${escapeHtml(application.assignedRoom)} · ${escapeHtml(application.assignedBed || "")}</small>` : ""}${application.ownerNote ? `<p>${escapeHtml(application.ownerNote)}</p>` : ""}</article>`).join("") : `<div class="empty-state">You haven’t requested a stay yet. Browse PGs to get started.</div>`}
        </section>
      </section>`;
    moduleContent.querySelector("#findAStay").addEventListener("click", () => setPage("Find a PG"));
    return;
  }
  const dueDate = new Date(`${stay.nextDueDate}T00:00:00`);
  const rentStatus = dueDate < new Date(new Date().toISOString().slice(0, 10)) ? "OVERDUE" : "UPCOMING";
  moduleContent.innerHTML = `
    <section class="resident-portal">
      <div class="resident-welcome"><div><p class="eyebrow">YOUR STAY, MADE SIMPLE</p><h2>Hey, ${escapeHtml(stay.resident.name.split(" ")[0])} <span>✳</span></h2><p>Room ${escapeHtml(stay.room)} · ${escapeHtml(stay.property.name)}, ${escapeHtml(stay.property.location)}</p></div><span class="resident-avatar">${escapeHtml(stay.resident.name.split(" ").map(part => part[0]).join("").slice(0, 2))}</span></div>
      <div class="resident-grid">
        <article class="resident-card rent-card"><div class="resident-card-top"><span>Next rent payment</span><span class="resident-status ${rentStatus.toLowerCase()}">${rentStatus}</span></div><strong>${money(stay.nextDueAmount)}</strong><p>Due ${new Date(`${stay.nextDueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })} · Room ${escapeHtml(stay.room)}</p><small>${escapeHtml(stay.plan.label)} · ${stay.plan.foodIncluded ? "Meals included" : "Meals not included"} · ${money(stay.plan.price)} / ${escapeHtml(stay.plan.period)}</small></article>
        <article class="resident-card resident-requests-card"><div class="resident-card-title"><span class="resident-icon tone-peach">⌁</span><div><strong>Your service requests</strong><small>Raise an issue and follow every update from your property team.</small></div></div><button class="resident-outline" id="newServiceRequest">＋ Raise a service request</button><div class="service-request-list">${stay.serviceRequests.length ? stay.serviceRequests.map(renderResidentTicket).join("") : `<p class="empty-inline">No requests yet. If something needs attention, your property team is here to help.</p>`}</div></article>
        <article class="resident-card"><div class="resident-card-title"><span class="resident-icon tone-lavender">▤</span><div><strong>Property notices</strong><small>Updates from ${escapeHtml(stay.property.name)}</small></div></div><div class="occupier-notices">${renderOccupierNotices(stay.notices)}</div></article>
        <article class="resident-card"><div class="resident-card-title"><span class="resident-icon tone-mint">⌂</span><div><strong>Your room &amp; stay</strong><small>Everything about your current stay</small></div></div><div class="resident-room"><span class="room-number">${escapeHtml(stay.room)}</span><span><strong>${escapeHtml(stay.bed)} · ${escapeHtml(stay.plan.label)}</strong><small>${escapeHtml(stay.property.amenities.join(" · "))}</small></span></div><div class="rule-list">${stay.property.houseRules.map(rule => `<p>• ${escapeHtml(rule)}</p>`).join("")}</div></article>
        <article class="resident-card payment-history"><div class="resident-card-title"><span class="resident-icon tone-blue">₹</span><div><strong>Payment history</strong><small>Your recorded transactions</small></div></div>${stay.paymentHistory.length ? stay.paymentHistory.map(payment => `<div class="payment-history-row"><span><strong>${escapeHtml(payment.label)}</strong><small>${new Date(`${payment.date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</small></span><span><strong>${money(payment.amount)}</strong><small class="paid-label">${escapeHtml(payment.status)}</small></span></div>`).join("") : `<p class="empty-inline">No payments have been recorded yet.</p>`}</article>
      </div>
      <p class="resident-footnote">A good place to call home. Need anything? Let your property team know.</p>
    </section>`;
  moduleContent.querySelector("#newServiceRequest").addEventListener("click", () => document.getElementById("serviceRequestModal").showModal());
  bindResidentTicketActions(moduleContent);
}

async function renderFindPG(moduleContent) {
  if (state.publicProperty) return renderPublicProperty(moduleContent, state.publicProperty);
  const properties = await api("/api/public/properties");
  moduleContent.innerHTML = `
    <section class="public-search">
      <div class="public-search-hero"><div><p class="eyebrow">YOUR NEXT CHAPTER STARTS HERE</p><h2>Find a PG that feels right.</h2><p>Compare the real price, meals and deposit before you send an enquiry.</p></div><span class="search-illustration">⌂</span></div>
      <form id="publicSearchForm" class="public-search-controls"><label>Search by area, PG or amenity<input name="q" placeholder="Search name, area or amenity"></label><label>City<input name="city" placeholder="Any city"></label><button class="button button-primary" type="submit">Search PGs</button></form>
      <div class="listing-heading"><div><h2>Places to stay</h2><p id="listingCount">${properties.length} PGs with public listings</p></div><span class="trust-note">No install needed to enquire</span></div>
      <div id="publicPropertyList" class="public-property-grid">${renderPublicPropertyCards(properties)}</div>
    </section>`;
  moduleContent.querySelector("#publicSearchForm").addEventListener("submit", async event => {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(event.currentTarget));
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
      <div class="public-property-cover ${escapeHtml(property.image)}"><span class="cover-house">⌂</span><span class="availability-badge">${property.availableBeds} beds available</span></div>
      <div class="public-property-body"><div class="listing-city">${escapeHtml(property.city)} · PG accommodation</div><h3>${escapeHtml(property.name)}</h3><p class="listing-location">⌖ ${escapeHtml(property.location)}</p><p class="listing-description">${escapeHtml(property.description)}</p><div class="amenity-list">${property.amenities.slice(0, 4).map(amenity => `<span>${escapeHtml(amenity)}</span>`).join("")}</div><div class="listing-price-row"><span>From <strong>${money(lowest || 0)}</strong> / ${ratePeriod === "day" ? "day" : "month"}</span><button class="button button-primary" data-view-property="${escapeHtml(property.id)}">See prices &amp; details <span>→</span></button></div></div>
    </article>`;
  }).join("");
}

function bindPublicPropertyCards(moduleContent) {
  moduleContent.querySelectorAll("[data-view-property]").forEach(button => button.addEventListener("click", async () => {
    try {
      state.publicProperty = await api(`/api/public/properties/${encodeURIComponent(button.dataset.viewProperty)}`);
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

async function renderPublicProperty(moduleContent, property) {
  const defaultRate = property.rates[0];
  const canRequestStay = state.user?.role === "resident";
  moduleContent.innerHTML = `
    <section class="public-detail">
      <button class="back-link" id="backToListings">← All PGs</button>
      <div class="public-detail-header"><div class="public-property-cover detail-cover ${escapeHtml(property.image)}"><span class="cover-house">⌂</span><span class="availability-badge">${property.availableBeds} beds available</span></div><div class="detail-title"><p class="eyebrow">${escapeHtml(property.city)} · VERIFIED LISTING</p><h2>${escapeHtml(property.name)}</h2><p>⌖ ${escapeHtml(property.location)}</p><p>${escapeHtml(property.description)}</p><div class="amenity-list">${property.amenities.map(amenity => `<span>${escapeHtml(amenity)}</span>`).join("")}</div></div></div>
      <div class="public-detail-grid">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Choose your stay</h2><p>Prices are per person. Food inclusion and deposits are shown clearly.</p></div></div><form id="stayRequestForm" class="stay-request-form">
          <div class="public-rates">${renderPublicPropertyRates(property, defaultRate?.id)}</div>
          ${canRequestStay ? `<div class="resident-account-summary"><strong>Requesting as ${escapeHtml(state.user.fullName)}</strong><small>${escapeHtml(state.user.email)} · ${escapeHtml(state.user.phone)}</small></div>` : `<div class="resident-account-summary"><strong>Resident account required</strong><small>Sign in or create a resident account to send a stay request.</small><button class="text-button" type="button" id="residentSignIn">Sign in / register →</button></div>`}
          <div class="request-date-row"><label>Move-in date<input name="moveIn" type="date" required min="${new Date().toISOString().slice(0, 10)}"></label><label>Stay length<input name="stayLength" type="number" min="${defaultRate?.minimumStay || 1}" max="365" value="${defaultRate?.minimumStay || 1}" required><small id="stayLengthUnit">${defaultRate?.period === "day" ? "Days" : "Months"}</small></label></div>
          <div id="selectedRateSummary" class="selected-rate-summary"></div>
          <button class="button button-primary request-submit" type="submit" ${canRequestStay ? "" : "disabled"}>Request this stay <span>→</span></button>
          <p class="privacy-note">The owner reviews your request before confirming a room. No payment is collected now.</p>
        </form></section>
        <aside class="detail-side">
          <section class="setup-panel"><div class="setup-panel-heading"><div><h2>House rules</h2><p>Good to know before you move in.</p></div></div><div class="rule-list">${property.houseRules.map(rule => `<p>• ${escapeHtml(rule)}</p>`).join("")}</div></section>
          <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Property updates</h2><p>Recent notices from the owner.</p></div></div><div class="occupier-notices">${renderOccupierNotices(property.notices)}</div></section>
        </aside>
      </div>
    </section>`;
  moduleContent.querySelector("#backToListings").addEventListener("click", () => {
    state.publicProperty = null;
    renderFindPG(moduleContent).catch(error => showToast(error.message));
  });
  const form = moduleContent.querySelector("#stayRequestForm");
  moduleContent.querySelector("#residentSignIn")?.addEventListener("click", () => showAuthScreen("login", "resident"));
  const radios = Array.from(form.querySelectorAll('input[name="rateId"]'));
  function updateSelectedRate() {
    const rate = property.rates.find(item => item.id === form.elements.rateId.value);
    radios.forEach(radio => radio.closest(".public-rate").classList.toggle("selected", radio.checked));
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
    const body = Object.fromEntries(new FormData(form).entries());
    body.propertyId = property.id;
    body.stayLength = Number(body.stayLength);
    try {
      await api("/api/stay-requests", { method: "POST", body: JSON.stringify(body) });
      form.innerHTML = `<div class="request-success"><span>✓</span><h2>Request sent to ${escapeHtml(property.name)}</h2><p>The owner will review your selected stay and get back to you. You can track the decision in your resident account.</p><button class="button button-primary" type="button" id="viewStayRequests">View my requests</button></div>`;
      form.querySelector("#viewStayRequests").addEventListener("click", () => setPage("Resident app"));
    } catch (error) {
      showToast(error.message);
    }
  });
}

async function renderOperations(moduleContent) {
  const [tickets, staff] = await Promise.all([api("/api/owner/service-requests"), api("/api/staff")]);
  const selectedProperty = moduleContent.querySelector("#ticketPropertyFilter")?.value || "all";
  const selectedStatus = moduleContent.querySelector("#ticketStatusFilter")?.value || "open";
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
      <div class="service-desk-intro"><div><p class="eyebrow">PROPERTY OPERATIONS</p><h2>Resident service desk</h2><p>Receive requests, set the priority, assign a team member and keep the resident updated until it’s resolved.</p></div><span class="service-desk-icon">⌁</span></div>
      <div class="ticket-metrics"><article><span>Needs assignment</span><strong>${newCount}</strong></article><article><span>Being handled</span><strong>${activeCount}</strong></article><article><span>Awaiting resident</span><strong>${resolvedCount}</strong></article></div>
      <div class="ticket-filters"><label>Property<select id="ticketPropertyFilter"><option value="all">All properties</option>${state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedProperty ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label><label>Requests<select id="ticketStatusFilter"><option value="open" ${selectedStatus === "open" ? "selected" : ""}>Open requests</option><option value="all" ${selectedStatus === "all" ? "selected" : ""}>All requests</option>${Object.entries(ticketStatusLabels).map(([status, label]) => `<option value="${status}" ${status === selectedStatus ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select></label><span>${visibleTickets.length} ${visibleTickets.length === 1 ? "request" : "requests"}</span></div>
      <div class="owner-ticket-list">${visibleTickets.length ? visibleTickets.map(ticket => {
        const propertyStaff = staff.filter(member => member.propertyIds.includes(ticket.propertyId));
        return `<article class="owner-ticket">
          <div class="owner-ticket-top"><div><span class="ticket-number">${escapeHtml(ticket.ticketNumber)}</span><span class="priority-pill priority-${escapeHtml(ticket.priority)}">${escapeHtml(ticketPriorityLabel(ticket.priority))} priority</span></div><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></div>
          <h3>${escapeHtml(ticket.subject)}</h3><div class="owner-ticket-meta"><span>${escapeHtml(ticket.category)}</span><span>${escapeHtml(ticket.propertyName)} · Room ${escapeHtml(ticket.room)}</span><span>From ${escapeHtml(ticket.residentName)}</span><span>${new Date(ticket.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></div>
          <p class="owner-ticket-description">${escapeHtml(ticket.message)}</p>
          <div class="owner-ticket-controls"><label>Assign staff<select data-ticket-assignee="${escapeHtml(ticket.id)}" ${["resolved", "closed"].includes(ticket.status) ? "disabled" : ""}><option value="">Unassigned</option>${propertyStaff.map(member => `<option value="${escapeHtml(member.id)}" ${member.id === ticket.assignedStaffId ? "selected" : ""}>${escapeHtml(member.name)} · ${escapeHtml(member.role)}</option>`).join("")}</select></label><label>Priority<select data-ticket-priority="${escapeHtml(ticket.id)}"><option value="low" ${ticket.priority === "low" ? "selected" : ""}>Low</option><option value="normal" ${ticket.priority === "normal" ? "selected" : ""}>Normal</option><option value="high" ${ticket.priority === "high" ? "selected" : ""}>High</option><option value="urgent" ${ticket.priority === "urgent" ? "selected" : ""}>Urgent</option></select></label><span class="entry-permission">${ticket.accessPermission ? "Resident allowed entry while away" : "Arrange entry with resident"}</span></div>
          <details class="ticket-history"><summary>Conversation &amp; work history · ${ticket.updates.length}</summary>${renderTicketTimeline(ticket.updates)}</details>
        </article>`;
      }).join("") : `<div class="empty-state">No requests match these filters.</div>`}</div>
      <p class="service-desk-note">Status changes and assignment notes are shared with the resident in their portal. Contact the resident before entering a room unless they gave permission.</p>
    </section>`;
  const reload = () => renderOperations(moduleContent).catch(error => showToast(error.message));
  moduleContent.querySelectorAll("#ticketPropertyFilter, #ticketStatusFilter").forEach(select => select.addEventListener("change", reload));
  moduleContent.querySelectorAll("[data-ticket-assignee]").forEach(select => select.addEventListener("change", async () => {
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
    }
  }));
  moduleContent.querySelectorAll("[data-ticket-priority]").forEach(select => select.addEventListener("change", async () => {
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
    }
  }));
}

async function renderStaffWorkspace(moduleContent) {
  if (state.user.role === "owner") {
    const staff = await api("/api/staff");
    const selectedProperty = moduleContent.querySelector("#inviteProperty")?.value || state.properties[0]?.id;
    moduleContent.innerHTML = `
      <section class="setup-panel">
        <div class="setup-panel-heading"><div><h2>Team &amp; staff access</h2><p>Invite staff to a specific PG. Invitation codes can be used once and expire after 48 hours.</p></div><span class="setup-icon">♧</span></div>
        ${state.properties.length ? `<form id="staffInviteForm" class="staff-invite-form"><label>Property<select id="inviteProperty" name="propertyId">${state.properties.map(property => `<option value="${escapeHtml(property.id)}" ${property.id === selectedProperty ? "selected" : ""}>${escapeHtml(property.name)}</option>`).join("")}</select></label><button class="button button-primary" type="submit">Create staff invitation <span>→</span></button></form><div id="staffInviteResult"></div>` : `<div class="empty-state">Create a PG property before inviting staff.</div>`}
        <div class="staff-directory">${staff.length ? staff.map(member => `<article class="staff-directory-row"><span class="staff-directory-avatar">${escapeHtml(member.name.split(" ").map(part => part[0]).join("").slice(0, 2))}</span><span><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(member.role)} · ${member.active ? "Active" : "Inactive"}</small></span><small>${member.propertyIds.map(id => state.properties.find(property => property.id === id)?.name || "").filter(Boolean).join(", ")}</small></article>`).join("") : `<div class="empty-state">No staff members yet. Create an invitation to get started.</div>`}</div>
      </section>`;
    const form = moduleContent.querySelector("#staffInviteForm");
    if (form) form.addEventListener("submit", async event => {
      event.preventDefault();
      const propertyId = form.elements.propertyId.value;
      try {
        const invitation = await api("/api/owner/staff-invitations", { method: "POST", body: JSON.stringify({ propertyId }) });
        const result = moduleContent.querySelector("#staffInviteResult");
        result.innerHTML = `<div class="invite-result"><div><strong>Invitation created for ${escapeHtml(invitation.property)}</strong><small>Share this one-time code with your staff member. It expires ${new Date(invitation.expiresAt).toLocaleString()}.</small></div><code>${escapeHtml(invitation.invitationCode)}</code><button class="button button-secondary" type="button" id="copyInviteCode">Copy code</button></div>`;
        result.querySelector("#copyInviteCode").addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(invitation.invitationCode);
            showToast("Invitation code copied.");
          } catch {
            showToast("Select and copy the invitation code.");
          }
        });
      } catch (error) {
        showToast(error.message);
      }
    });
    return;
  }

  const tickets = await api("/api/staff/service-requests");
  moduleContent.innerHTML = `
    <section class="staff-workspace">
      <div class="staff-welcome"><div><p class="eyebrow">STAFF TASKS</p><h2>Hi, ${escapeHtml(state.user.fullName.split(" ")[0])}.</h2><p>Keep residents in the loop as you work through each request.</p></div></div>
      <div class="staff-queue-heading"><div><h3>Your assigned requests</h3><p>${tickets.length} ${tickets.length === 1 ? "task" : "tasks"} assigned to you</p></div><span class="staff-queue-count">${tickets.filter(ticket => ticket.status !== "resolved").length} active</span></div>
      <div class="staff-ticket-list">${tickets.length ? tickets.map(ticket => {
        const actions = ticket.status === "assigned" || ticket.status === "reopened" ? `<button class="button button-primary" type="button" data-staff-status="in_progress" data-ticket-id="${escapeHtml(ticket.id)}">Start work</button>` :
          ticket.status === "in_progress" ? `<button class="button button-secondary" type="button" data-staff-status="waiting_for_resident" data-ticket-id="${escapeHtml(ticket.id)}">Need resident input</button><button class="button button-primary" type="button" data-staff-status="resolved" data-ticket-id="${escapeHtml(ticket.id)}">Mark resolved</button>` :
          ticket.status === "waiting_for_resident" ? `<button class="button button-secondary" type="button" data-staff-status="in_progress" data-ticket-id="${escapeHtml(ticket.id)}">Resume work</button><button class="button button-primary" type="button" data-staff-status="resolved" data-ticket-id="${escapeHtml(ticket.id)}">Mark resolved</button>` : `<span class="staff-resolved-note">Waiting for resident confirmation</span>`;
        return `<article class="staff-ticket"><div class="owner-ticket-top"><div><span class="ticket-number">${escapeHtml(ticket.ticketNumber)}</span><span class="priority-pill priority-${escapeHtml(ticket.priority)}">${escapeHtml(ticketPriorityLabel(ticket.priority))} priority</span></div><span class="ticket-status status-${escapeHtml(ticket.status)}">${escapeHtml(ticketStatusLabel(ticket.status))}</span></div><h3>${escapeHtml(ticket.subject)}</h3><div class="owner-ticket-meta"><span>${escapeHtml(ticket.propertyName)} · Room ${escapeHtml(ticket.room)}</span><span>${escapeHtml(ticket.category)}</span><span>Resident: ${escapeHtml(ticket.residentName)}</span></div><p class="owner-ticket-description">${escapeHtml(ticket.message)}</p><p class="entry-permission">${ticket.accessPermission ? "Resident allows entry while away." : "Please arrange room access with the resident first."}</p><details class="ticket-history"><summary>Work history · ${ticket.updates.length}</summary>${renderTicketTimeline(ticket.updates)}</details><div class="staff-ticket-update"><label for="staff-note-${escapeHtml(ticket.id)}">Update for resident</label><textarea id="staff-note-${escapeHtml(ticket.id)}" data-staff-note="${escapeHtml(ticket.id)}" maxlength="500" placeholder="What did you check or fix?"></textarea><div class="staff-ticket-actions">${actions}</div></div></article>`;
      }).join("") : `<div class="empty-state">Nothing assigned right now. Your owner will assign requests here when they need your help.</div>`}</div>
      <p class="service-desk-note">Your updates are visible to the resident and property owner.</p>
    </section>`;
  moduleContent.querySelectorAll("[data-staff-status]").forEach(button => button.addEventListener("click", async () => {
    const note = moduleContent.querySelector(`[data-staff-note="${CSS.escape(button.dataset.ticketId)}"]`).value.trim();
    if (["waiting_for_resident", "resolved"].includes(button.dataset.staffStatus) && !note) {
      showToast("Add a short update before moving this request.");
      return;
    }
    try {
      await api(`/api/staff/service-requests/${encodeURIComponent(button.dataset.ticketId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: button.dataset.staffStatus, message: note })
      });
      showToast(button.dataset.staffStatus === "resolved" ? "Marked resolved. The resident can confirm or ask for more help." : "Request progress updated.");
      await renderStaffWorkspace(moduleContent);
    } catch (error) {
      showToast(error.message);
    }
  }));
}

async function renderPlatformAdmin(moduleContent) {
  const registrations = await api("/api/admin/owner-registrations");
  moduleContent.innerHTML = `
    <section class="setup-panel">
      <div class="setup-panel-heading"><div><h2>Owner verification queue</h2><p>Review new PG owner registrations before they can publish public listings.</p></div><span class="setup-icon">⚙</span></div>
      ${registrations.length ? `<div class="admin-registration-list">${registrations.map(owner => `<article class="admin-registration"><div><strong>${escapeHtml(owner.organizationName)}</strong><small>${escapeHtml(owner.fullName)} · ${escapeHtml(owner.email)}${owner.phone ? ` · ${escapeHtml(owner.phone)}` : ""}</small><small>Submitted ${new Date(owner.submittedAt).toLocaleString()}</small></div><div class="admin-registration-actions"><button class="button button-secondary" type="button" data-owner-decision="reject" data-owner-id="${escapeHtml(owner.userId)}">Reject</button><button class="button button-primary" type="button" data-owner-decision="approve" data-owner-id="${escapeHtml(owner.userId)}">Approve</button></div></article>`).join("")}</div>` : `<div class="empty-state">No owner registrations are waiting for review.</div>`}
    </section>`;
  moduleContent.querySelectorAll("[data-owner-decision]").forEach(button => button.addEventListener("click", async () => {
    const decision = button.dataset.ownerDecision;
    if (decision === "reject" && !window.confirm("Reject this owner registration?")) return;
    try {
      await api(`/api/admin/owner-registrations/${encodeURIComponent(button.dataset.ownerId)}`, {
        method: "PATCH",
        body: JSON.stringify({ decision })
      });
      showToast(decision === "approve" ? "Owner account approved. They can now publish PG listings." : "Owner registration rejected.");
      await renderPlatformAdmin(moduleContent);
    } catch (error) {
      showToast(error.message);
    }
  }));
}

async function renderPropertiesPage(moduleContent) {
  const properties = state.properties;
  moduleContent.innerHTML = properties.length ? `
    <section class="dynamic-property-grid">${properties.map(property => {
      const available = Math.max(0, property.capacity - property.occupied);
      const occupancy = property.capacity ? Math.round((property.occupied / property.capacity) * 100) : 0;
      const activeRates = property.rates.filter(rate => rate.enabled).length;
      return `<article class="setup-panel dynamic-property-card">
        <div class="setup-panel-heading"><div><h2>${escapeHtml(property.name)}</h2><p>${escapeHtml(property.location)} · ${escapeHtml(property.city)}</p></div><span class="status-pill ${property.published ? "published" : "draft"}">${property.published ? "Published" : "Private draft"}</span></div>
        <p>${escapeHtml(property.description || "No property description added yet.")}</p>
        <div class="property-summary-metrics"><span><strong>${property.occupied} / ${property.capacity}</strong><small>Beds occupied</small></span><span><strong>${available}</strong><small>Beds available</small></span><span><strong>${occupancy}%</strong><small>Occupancy</small></span><span><strong>${activeRates}</strong><small>Active rates</small></span></div>
        <div class="mini-progress"><span style="width:${occupancy}%"></span></div>
        <button class="button button-secondary" type="button" data-property-settings="${escapeHtml(property.id)}">Edit property &amp; rates</button>
      </article>`;
    }).join("")}</section>` : `<section class="empty-state">No PG properties yet. Add a property to start configuring rooms, pricing and notices.</section>`;
  moduleContent.querySelectorAll("[data-property-settings]").forEach(button => button.addEventListener("click", () => {
    state.selectedPropertyId = button.dataset.propertySettings;
    setPage("Rates & notices");
  }));
}

async function renderResidentsPage(moduleContent) {
  const residents = await api("/api/residents");
  state.residents = residents;
  moduleContent.innerHTML = residents.length ? `
    <section class="setup-panel">
      <div class="setup-panel-heading"><div><h2>Resident stays</h2><p>Resident records and room assignments stored for your properties.</p></div><span class="setup-icon">${residents.length}</span></div>
      <div class="lead-table-wrap"><table class="lead-table"><thead><tr><th>RESIDENT</th><th>PROPERTY</th><th>ROOM / BED</th><th>PLAN</th><th>START DATE</th><th>NEXT DUE</th><th>STATUS</th></tr></thead><tbody>${residents.map(resident => {
        const property = state.properties.find(item => item.id === resident.propertyId);
        const plan = property?.rates.find(rate => rate.id === resident.planId);
        return `<tr><td><span class="lead-person"><span class="lead-initials">${escapeHtml(resident.resident.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase())}</span><span><strong>${escapeHtml(resident.resident.name)}</strong><small>${escapeHtml(resident.resident.phone || "No phone recorded")}</small></span></span></td><td>${escapeHtml(resident.property)}</td><td>${escapeHtml(resident.room)} · ${escapeHtml(resident.bed)}</td><td>${escapeHtml(plan ? rateLabel(plan) : "Rate unavailable")} · ${money(resident.contractedPrice)}</td><td>${escapeHtml(validDateForDisplay(resident.startDate))}</td><td>${escapeHtml(validDateForDisplay(resident.nextDueDate))}</td><td><span class="status-pill ${escapeHtml(statusClass(resident.status))}">${escapeHtml(resident.status)}</span></td></tr>`;
      }).join("")}</tbody></table></div>
    </section>` : `<section class="empty-state">No resident stays are recorded yet. Approved stay requests will appear here.</section>`;
}

async function renderPayments(moduleContent) {
  const [finance, residents] = await Promise.all([api("/api/finance"), api("/api/residents")]);
  state.finance = finance;
  state.residents = residents;
  const activeStays = residents.filter(resident => resident.status === "active");
  const today = new Date().toISOString().slice(0, 10);
  moduleContent.innerHTML = `
    <section class="finance-workspace">
      <div class="ticket-metrics">
        <article><span>Collected this month</span><strong>${money(finance.summary.collectedThisMonth)}</strong></article>
        <article><span>Rent due this month</span><strong>${money(finance.summary.rentDueThisMonth)}</strong></article>
        <article><span>Deposits recorded</span><strong>${money(finance.summary.depositsHeld)}</strong></article>
        <article><span>Expenses this month</span><strong>${money(finance.summary.expensesThisMonth)}</strong></article>
      </div>
      <div class="setup-columns finance-forms">
        <section class="setup-panel">
          <div class="setup-panel-heading"><div><h2>Record a resident payment</h2><p>Manually record rent, deposits or another transaction.</p></div><span class="setup-icon">₹</span></div>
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
        <div class="setup-panel-heading"><div><h2>Payment records</h2><p>Transactions recorded against resident stays.</p></div></div>
        ${finance.payments.length ? `<div class="lead-table-wrap"><table class="lead-table"><thead><tr><th>DATE</th><th>RESIDENT</th><th>PROPERTY / ROOM</th><th>TYPE</th><th>REFERENCE</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>${finance.payments.map(payment => `<tr><td>${escapeHtml(validDateForDisplay(payment.date))}</td><td>${escapeHtml(payment.resident)}</td><td>${escapeHtml(payment.property)} · ${escapeHtml(payment.room)}</td><td>${escapeHtml(payment.type)}</td><td>${escapeHtml(payment.label)}</td><td>${money(payment.amount)}</td><td><span class="status-pill ${escapeHtml(statusClass(payment.status))}">${escapeHtml(payment.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No payments have been recorded yet.</div>`}
      </section>
      <section class="setup-panel">
        <div class="setup-panel-heading"><div><h2>Property expenses</h2><p>Expenses recorded for your organization.</p></div></div>
        ${finance.expenses.length ? `<div class="lead-table-wrap"><table class="lead-table"><thead><tr><th>DATE</th><th>PROPERTY</th><th>CATEGORY</th><th>DESCRIPTION</th><th>AMOUNT</th></tr></thead><tbody>${finance.expenses.map(expense => `<tr><td>${escapeHtml(validDateForDisplay(expense.date))}</td><td>${escapeHtml(expense.property)}</td><td>${escapeHtml(expense.category)}</td><td>${escapeHtml(expense.description)}</td><td>${money(expense.amount)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No expenses have been recorded yet.</div>`}
      </section>
    </section>`;

  const paymentForm = moduleContent.querySelector("#recordPaymentForm");
  if (paymentForm) paymentForm.addEventListener("submit", async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(paymentForm).entries());
    body.amount = Number(body.amount);
    try {
      await api(`/api/stays/${encodeURIComponent(body.stayId)}/payments`, { method: "POST", body: JSON.stringify(body) });
      showToast("Payment recorded.");
      await renderPayments(moduleContent);
    } catch (error) {
      showToast(error.message);
    }
  });
  const expenseForm = moduleContent.querySelector("#recordExpenseForm");
  if (expenseForm) expenseForm.addEventListener("submit", async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(expenseForm).entries());
    body.amount = Number(body.amount);
    try {
      await api("/api/expenses", { method: "POST", body: JSON.stringify(body) });
      showToast("Expense recorded.");
      await renderPayments(moduleContent);
    } catch (error) {
      showToast(error.message);
    }
  });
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
  const [finance, residents] = await Promise.all([api("/api/finance"), api("/api/residents")]);
  const capacity = state.properties.reduce((total, property) => total + property.capacity, 0);
  const occupied = state.properties.reduce((total, property) => total + property.occupied, 0);
  const occupancy = capacity ? `${((occupied / capacity) * 100).toFixed(1)}%` : "0%";
  const conversionRate = state.leads.length ? `${Math.round((state.leads.filter(lead => lead.status === "Booking").length / state.leads.length) * 100)}%` : "—";
  const sources = [...new Set(state.leads.map(lead => lead.source))].map(source => ({
    source,
    count: state.leads.filter(lead => lead.source === source).length
  })).sort((a, b) => b.count - a.count);
  moduleContent.innerHTML = `
    <section class="analytics-workspace">
      <div class="ticket-metrics"><article><span>Occupancy</span><strong>${occupancy}</strong></article><article><span>Collected this month</span><strong>${money(finance.summary.collectedThisMonth)}</strong></article><article><span>Expenses this month</span><strong>${money(finance.summary.expensesThisMonth)}</strong></article><article><span>Enquiry-to-booking</span><strong>${conversionRate}</strong></article></div>
      <div class="setup-columns">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Rent collections</h2><p>Paid rent recorded for the last six months.</p></div></div><div class="collection-total"><strong>${money(finance.summary.collectedThisMonth)}</strong><small>Recorded this month</small></div><div class="chart-wrap" id="analyticsCollectionChart" role="img" aria-label="Recorded rent collections over six months"></div></section>
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Occupancy by property</h2><p>Active stays compared with capacity.</p></div></div>${state.properties.length ? state.properties.map(property => {
          const percent = property.capacity ? Math.round(property.occupied / property.capacity * 100) : 0;
          return `<div class="analytics-row"><span><strong>${escapeHtml(property.name)}</strong><small>${property.occupied} / ${property.capacity} beds · ${percent}%</small></span><span class="mini-progress"><span style="width:${percent}%"></span></span></div>`;
        }).join("") : `<div class="empty-state">No property capacity data yet.</div>`}</section>
      </div>
      <div class="setup-columns">
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Enquiries by source</h2><p>Channels represented in your actual lead records.</p></div></div>${sources.length ? sources.map(item => `<div class="analytics-row"><span>${escapeHtml(item.source)}</span><strong>${item.count}</strong></div>`).join("") : `<div class="empty-state">No enquiry source data yet.</div>`}</section>
        <section class="setup-panel"><div class="setup-panel-heading"><div><h2>Resident stays</h2><p>Current and historical stay records.</p></div></div><div class="analytics-row"><span>Active</span><strong>${residents.filter(resident => resident.status === "active").length}</strong></div><div class="analytics-row"><span>Ended</span><strong>${residents.filter(resident => resident.status !== "active").length}</strong></div></section>
      </div>
    </section>`;
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - (5 - index));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  });
  const collections = months.map(month => finance.payments
    .filter(payment => payment.type === "rent" && payment.status.toLowerCase() === "paid" && payment.date.slice(0, 7) === month)
    .reduce((total, payment) => total + payment.amount, 0));
  renderChart(collections, state.dashboard.collectionLabels, "analyticsCollectionChart");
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

function setPage(page) {
  const allowedPages = allowedWorkspacePages();
  if (!allowedPages.includes(page)) return;
  state.page = page;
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
    const [title, description] = pageDescriptions[page] || [page, ""];
    const primaryAction = page === "Properties" && state.user.role === "owner"
      ? `<div class="heading-actions"><button class="button button-primary" id="modulePrimaryAction"><span>＋</span> Add a property</button></div>`
      : ["Rates & notices", "Find a PG", "Resident app", "Operations", "Staff workspace", "Platform admin"].includes(page) ? "" :
        `<div class="heading-actions"><button class="button button-primary" id="modulePrimaryAction"><span>＋</span> ${page === "Bookings & leads" ? "Add enquiry" : "Get started"}</button></div>`;
    const organizationName = state.dashboard?.organizationName || state.properties[0]?.name || state.user.organizationName || state.user.fullName;
    const pendingBanner = state.user.role === "owner" && state.user.status === "pending_review"
      ? `<div class="owner-review-banner">Your owner account is awaiting platform review. You can prepare private PG drafts; publishing and staff invitations are available after approval.</div>`
      : "";
    content.innerHTML = `<section class="page-heading"><div><p class="eyebrow"><span class="live-dot"></span> ${escapeHtml(organizationName.toUpperCase())}</p><h1>${escapeHtml(title)}</h1><p class="heading-subtitle">${escapeHtml(description)}</p></div>${primaryAction}</section>${pendingBanner}<div id="moduleContent"><section class="module-view loading-view"><h2>Loading ${escapeHtml(title.toLowerCase())}…</h2></section></div>`;
    renderModule(page).catch(error => {
      const moduleContent = document.getElementById("moduleContent");
      if (state.page === page && moduleContent) moduleContent.innerHTML = `<section class="module-view"><h2>Couldn’t load this workspace</h2><p>${escapeHtml(error.message)}</p></section>`;
    });
    const primaryButton = document.getElementById("modulePrimaryAction");
    if (primaryButton) primaryButton.addEventListener("click", () => {
      if (page === "Bookings & leads") openLeadModal();
      else if (page === "Properties") document.getElementById("createPropertyModal").showModal();
      else showToast(`${page} workspace is ready to configure.`);
    });
  }
  document.querySelectorAll(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  document.querySelectorAll(".mobile-nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarScrim").classList.remove("show");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openLeadModal() {
  document.getElementById("leadModal").showModal();
}

function bindDashboardActions() {
  document.getElementById("addLeadButton").addEventListener("click", openLeadModal);
  document.getElementById("sharePageButton").addEventListener("click", async () => {
    const property = state.properties.find(item => item.published);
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
  document.getElementById("leadForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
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
    }
  });
  document.getElementById("cancelLead").addEventListener("click", () => document.getElementById("leadModal").close());
  document.getElementById("serviceRequestForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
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
    }
  });
  document.getElementById("cancelServiceRequest").addEventListener("click", () => document.getElementById("serviceRequestModal").close());
  document.getElementById("createPropertyForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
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
    }
  });
  document.getElementById("cancelProperty").addEventListener("click", () => document.getElementById("createPropertyModal").close());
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
  document.getElementById("menuButton").addEventListener("click", () => {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("sidebarScrim").classList.add("show");
  });
  document.getElementById("sidebarScrim").addEventListener("click", () => {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarScrim").classList.remove("show");
  });
  document.getElementById("helpButton").addEventListener("click", () => showToast("Our onboarding team is here to help."));
  const openAccount = () => document.getElementById("accountDialog").showModal();
  document.getElementById("profileButton").addEventListener("click", openAccount);
  document.getElementById("accountButton").addEventListener("click", openAccount);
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
      showAuthScreen("login", "resident");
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
    const requests = state.user.status === "active"
      ? [api("/api/dashboard"), api("/api/leads"), api("/api/properties")]
      : [api("/api/dashboard"), Promise.resolve([]), api("/api/properties")];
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
    if (title) title.innerHTML = `${greeting}, ${escapeHtml(firstName)} <span class="wave">✳</span>`;
    const subtitle = document.querySelector("#pageContent .page-heading .heading-subtitle");
    if (subtitle) subtitle.textContent = state.properties.length
      ? `Live overview of ${state.properties.length} ${state.properties.length === 1 ? "property" : "properties"} and their latest activity.`
      : "Set up your first property to start managing rates, residents and enquiries.";
    const eyebrow = document.querySelector("#pageContent .page-heading .eyebrow");
    if (eyebrow) eyebrow.innerHTML = `<span class="live-dot"></span> ${escapeHtml(new Date().toLocaleDateString("en-IN", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase())}`;
    state.overviewMarkup = document.getElementById("pageContent").innerHTML;
    setPage("Overview");
  } else if (state.user.role === "resident") {
    const stay = await api("/api/occupier/stay");
    setPage(stay.hasActiveStay ? "Resident app" : "Find a PG");
  } else if (state.user.role === "staff") {
    setPage("Staff workspace");
  } else if (state.user.role === "admin") {
    setPage("Platform admin");
  }
}

async function loadApp() {
  try {
    const session = await api("/api/auth/session");
    state.user = session.user;
    state.csrfToken = session.csrfToken;
    if (!state.user) {
      showAuthScreen("login", "resident");
      bindAppEvents();
      return;
    }
    await loadWorkspace();
  } catch (error) {
    showAuthScreen("login", "resident", `${error.message} Make sure the Staywise server and MySQL are running.`);
  }
}

document.addEventListener("DOMContentLoaded", loadApp);
