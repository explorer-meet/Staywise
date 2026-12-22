const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, randomUUID } = require("node:crypto");
const database = require("./database");
const auth = require("./auth");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};
const LEAD_STATUSES = ["New enquiry", "Follow-up", "Visit scheduled", "Booking", "Lost"];
const RATE_IDS = ["day-with-food", "day-without-food", "month-with-food", "month-without-food"];
const localInvitationEmails = new Map();
const localPasswordResetPreviews = new Map();
const localEmailPreviewEnabled = process.env.NODE_ENV !== "production";

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(data));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 64 * 1024) {
        reject(Object.assign(new Error("Request body exceeds 64 KB."), { status: 413 }));
        request.resume();
      }
    });
    request.on("end", () => {
      if (!body) return resolve({});
      try {
        const parsed = JSON.parse(body);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return reject(Object.assign(new Error("Request body must be a JSON object."), { status: 400 }));
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON."), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function getProperty(data, propertyId) {
  return data.properties.find(property => property.id === propertyId || property.slug === propertyId);
}

function addServiceRequestUpdate(ticket, actorRole, actorName, fromStatus, toStatus, message) {
  const createdAt = new Date().toISOString();
  ticket.status = toStatus;
  ticket.updatedAt = createdAt;
  ticket.updates.push({
    id: randomUUID(),
    actorRole,
    actorName,
    fromStatus,
    toStatus,
    message,
    createdAt
  });
}

function serviceRequestView(ticket, data) {
  const property = getProperty(data, ticket.propertyId);
  const staff = data.staff.find(member => member.id === ticket.assignedStaffId);
  return {
    ...ticket,
    propertyName: property?.name || "Property",
    assignedStaff: staff ? { id: staff.id, name: staff.name, role: staff.role } : null
  };
}

function validateRatePlans(rates) {
  if (!Array.isArray(rates) || rates.length !== RATE_IDS.length) {
    return "Provide all four day/month and with/without food rate options.";
  }
  const ids = new Set();
  for (const rate of rates) {
    if (!rate || !RATE_IDS.includes(rate.id) || ids.has(rate.id)) return "Rate option identifiers are invalid or duplicated.";
    ids.add(rate.id);
    if (typeof rate.enabled !== "boolean") return `Set whether ${rate.id} is available.`;
    if (!Number.isSafeInteger(rate.price) || rate.price < 0 || rate.price > 1000000 || (rate.enabled && rate.price < 1)) return `Enter a valid price for ${rate.id} (₹1–₹10,00,000 when available).`;
    if (!Number.isSafeInteger(rate.deposit) || rate.deposit < 0 || rate.deposit > 500000) return `Enter a valid deposit for ${rate.id} (₹0–₹5,00,000).`;
    if (!Number.isInteger(rate.minimumStay) || rate.minimumStay < 1 || rate.minimumStay > 365) return `Minimum stay for ${rate.id} must be 1–365 days/months.`;
    if (rate.foodIncluded !== rate.id.includes("with-food")) return `Food inclusion does not match ${rate.id}.`;
    if (rate.period !== (rate.id.startsWith("day-") ? "day" : "month")) return `Billing period does not match ${rate.id}.`;
    if (rate.enabled && rate.foodIncluded && !cleanText(rate.foodDetails, 200)) return `Describe the included meals for ${rate.id}.`;
  }
  if (ids.size !== RATE_IDS.length) return "All four rate options must be present.";
  if (!rates.some(rate => rate.enabled)) return "At least one rate option must be available.";
  return null;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validNotice(body, partial = false) {
  const fields = ["title", "body", "audience", "status"];
  if (partial && fields.every(field => body[field] === undefined)) return "At least one notice field is required.";
  if (body.title !== undefined && (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 120)) return "Notice title is required (maximum 120 characters).";
  if (body.body !== undefined && (typeof body.body !== "string" || !body.body.trim() || body.body.trim().length > 2000)) return "Notice message is required (maximum 2,000 characters).";
  if (body.audience !== undefined && !["all-residents", "current-residents", "prospective-residents"].includes(body.audience)) return "Choose a valid notice audience.";
  if (body.status !== undefined && !["draft", "published"].includes(body.status)) return "Notice status must be draft or published.";
  return null;
}

function publicProperty(property, data) {
  return {
    id: property.id,
    slug: property.slug,
    name: property.name,
    location: property.location,
    city: property.city,
    description: property.description,
    availableBeds: Math.max(0, property.capacity - property.occupied),
    image: property.image,
    amenities: property.amenities,
    houseRules: property.houseRules,
    rates: property.rates.filter(rate => rate.enabled),
    notices: data.notices
      .filter(notice => notice.propertyId === property.id && notice.status === "published" && ["all-residents", "prospective-residents"].includes(notice.audience))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, title, body, audience, updatedAt }) => ({ id, title, body, audience, updatedAt }))
  };
}

const authAttempts = new Map();
const passwordResetAttempts = new Map();

function isAuthRateLimited(request) {
  const key = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const record = authAttempts.get(key);
  if (!record || now - record.startedAt > 15 * 60 * 1000) {
    authAttempts.set(key, { startedAt: now, count: 1 });
    return false;
  }
  record.count += 1;
  return record.count > 12;
}

function isLoopbackRequest(request) {
  const address = String(request.socket.remoteAddress || "").toLowerCase();
  return address === "::1" || address === "127.0.0.1" || address.startsWith("127.") || address.startsWith("::ffff:127.");
}

function isPasswordResetRateLimited(request) {
  const key = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const record = passwordResetAttempts.get(key);
  if (!record || now - record.startedAt > 15 * 60 * 1000) {
    passwordResetAttempts.set(key, { startedAt: now, count: 1 });
    return false;
  }
  record.count += 1;
  return record.count > 5;
}

function requiredRole(method, pathname) {
  if (pathname.startsWith("/api/admin/")) return "admin";
  if (pathname.startsWith("/api/occupier/")) return "resident";
  if (pathname.startsWith("/api/owner/")) return "owner";
  if (pathname.startsWith("/api/staff/")) return "staff";
  if (pathname === "/api/staff") return "owner";
  if (pathname === "/api/stay-requests") return method === "POST" ? "resident" : "owner";
  if (pathname.startsWith("/api/stay-requests/")) return "owner";
  return "owner";
}

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function validPhone(value) {
  return typeof value === "string" && value.length <= 30 && value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15;
}

function validPassword(value) {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

function accountError(response, error) {
  if (error.code === "ER_DUP_ENTRY") return sendJson(response, 409, { error: "An account with that email address already exists." });
  if (error.statusCode) return sendJson(response, error.statusCode, { error: error.message });
  throw error;
}

function dateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthWindow(offset = 0) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return { key: dateKey(date), label: date.toLocaleDateString("en-IN", { month: "short" }) };
}

function relativeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days}d ago` : date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function financialData(data, expenses = []) {
  const payments = data.stays.flatMap(stay => stay.paymentHistory.map(payment => {
    const property = getProperty(data, stay.propertyId);
    return {
      ...payment,
      stayId: stay.id,
      resident: stay.resident.name,
      room: stay.room,
      propertyId: stay.propertyId,
      property: property?.name || "Property",
      type: payment.type || "rent"
    };
  })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const currentMonth = monthWindow().key;
  const paidThisMonth = payments.filter(payment => payment.status.toLowerCase() === "paid" && dateKey(payment.date) === currentMonth);
  const unpaidDue = data.stays.filter(stay =>
    stay.status === "active" &&
    dateKey(stay.nextDueDate) === currentMonth &&
    !stay.paymentHistory.some(payment => payment.type === "rent" && payment.status.toLowerCase() === "paid" && dateKey(payment.date) === currentMonth)
  );
  return {
    payments,
    expenses,
    summary: {
      collectedThisMonth: paidThisMonth.reduce((total, payment) => total + payment.amount, 0),
      paymentCountThisMonth: paidThisMonth.length,
      depositsHeld: payments.filter(payment => payment.type === "deposit" && payment.status.toLowerCase() === "paid").reduce((total, payment) => total + payment.amount, 0),
      rentDueThisMonth: unpaidDue.reduce((total, stay) => total + stay.contractedPrice, 0),
      expensesThisMonth: expenses.filter(expense => dateKey(expense.date) === currentMonth).reduce((total, expense) => total + expense.amount, 0)
    }
  };
}

function dashboardData(data, leads, finance) {
  const capacity = data.properties.reduce((total, property) => total + property.capacity, 0);
  const occupied = data.properties.reduce((total, property) => total + property.occupied, 0);
  const availableBeds = Math.max(0, capacity - occupied);
  const activeLeads = leads.filter(lead => !["Booking", "Lost"].includes(lead.status));
  const stats = [
    { label: "Occupancy rate", value: capacity ? `${((occupied / capacity) * 100).toFixed(1)}%` : "0%", change: capacity ? `${occupied} of ${capacity} beds` : "Add a property to begin", icon: "bed", tone: "mint" },
    { label: "Collected this month", value: new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(finance.summary.collectedThisMonth), change: `${finance.summary.paymentCountThisMonth} recorded payments`, icon: "wallet", tone: "lavender" },
    { label: "Active enquiries", value: String(activeLeads.length), change: `Across ${data.properties.length} ${data.properties.length === 1 ? "PG" : "PGs"}`, icon: "spark", tone: "peach" },
    { label: "Available beds", value: String(availableBeds), change: `Across ${data.properties.length} ${data.properties.length === 1 ? "PG" : "PGs"}`, icon: "door", tone: "blue" }
  ];
  const collectionMonths = Array.from({ length: 6 }, (_, index) => monthWindow(index - 5));
  const collection = collectionMonths.map(month => finance.payments
    .filter(payment => payment.status.toLowerCase() === "paid" && payment.type === "rent" && dateKey(payment.date) === month.key)
    .reduce((total, payment) => total + payment.amount, 0));
  const events = [
    ...leads.map(lead => ({
      at: lead.added,
      name: lead.name,
      action: "sent an enquiry",
      detail: `${lead.property} · ${lead.source}`,
      amount: lead.status,
      color: "peach"
    })),
    ...data.serviceRequests.map(ticket => ({
      at: ticket.createdAt,
      name: ticket.residentName,
      action: "raised a service request",
      detail: `${ticket.subject} · ${getProperty(data, ticket.propertyId)?.name || "Property"}`,
      amount: ticket.status.replaceAll("_", " "),
      color: "lavender"
    })),
    ...finance.payments.filter(payment => payment.status.toLowerCase() === "paid").map(payment => ({
      at: payment.date,
      name: payment.resident,
      action: `recorded a ${payment.type} payment`,
      detail: `Room ${payment.room} · ${payment.property}`,
      amount: new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(payment.amount),
      color: "mint"
    }))
  ].filter(event => !Number.isNaN(new Date(event.at).getTime())).sort((a, b) => new Date(b.at) - new Date(a.at));
  const tasks = [
    ...data.stayRequests.filter(request => request.approvalStatus === "pending").map(request => ({
      title: `Review stay request from ${request.name}`,
      detail: request.property,
      tag: "Stay approval",
      tone: "lavender",
      due: relativeTime(request.createdAt),
      page: "Bookings & leads"
    })),
    ...leads.filter(lead => ["New enquiry", "Follow-up"].includes(lead.status)).map(lead => ({
      title: `Follow up with ${lead.name}`,
      detail: `${lead.property} · ${lead.status}`,
      tag: "Lead follow-up",
      tone: "peach",
      due: relativeTime(lead.added),
      page: "Bookings & leads"
    })),
    ...data.serviceRequests.filter(ticket => ["submitted", "reopened"].includes(ticket.status)).map(ticket => ({
      title: ticket.subject,
      detail: `${ticket.propertyName || getProperty(data, ticket.propertyId)?.name || "Property"} · ${ticket.residentName}`,
      tag: "Service request",
      tone: "mint",
      due: relativeTime(ticket.createdAt),
      page: "Operations"
    }))
  ].slice(0, 5);
  const activity = events.slice(0, 5).map(event => ({
    ...event,
    time: relativeTime(event.at),
    initials: event.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()
  }));
  return {
    organizationName: data.organizationName,
    stats,
    collection,
    collectionLabels: collectionMonths.map(month => month.label),
    collectionTotal: finance.summary.collectedThisMonth,
    activity,
    tasks,
    properties: data.properties
  };
}

async function handleApi(request, response, url) {
  const method = request.method;
  const pathname = url.pathname;
  if (method === "GET" && pathname === "/api/health") {
    try {
      await database.checkConnection();
      return sendJson(response, 200, { status: "ok", service: "pg-management-api", database: "mysql" });
    } catch (error) {
      return sendJson(response, 503, { error: "MySQL is unavailable.", detail: error.message });
    }
  }
  if (method === "GET" && pathname === "/api/auth/session") {
    const session = await auth.getSession(request);
    if (session?.user.role === "staff" && !session.user.staffActive) {
      await auth.endSession(response, session);
      return sendJson(response, 200, { user: null, csrfToken: null });
    }
    return sendJson(response, 200, {
      user: session?.user || null,
      csrfToken: session?.csrfToken || null
    });
  }

  if (method === "POST" && pathname === "/api/auth/password-reset-requests") {
    if (!auth.sameOrigin(request)) return sendJson(response, 403, { error: "Cross-origin account requests are not allowed." });
    const body = await readBody(request);
    const previewId = localEmailPreviewEnabled && isLoopbackRequest(request) ? randomUUID() : null;
    if (previewId && !isPasswordResetRateLimited(request) && validEmail(body.email)) {
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const account = await database.createPasswordResetToken({
        id: randomUUID(),
        emailNormalized: auth.normalizeEmail(body.email),
        tokenHash: auth.sha256(token),
        expiresAt
      });
      if (account) {
        localPasswordResetPreviews.set(previewId, {
          userId: account.userId,
          email: account.email,
          token,
          expiresAt: expiresAt.toISOString()
        });
      }
    }
    return sendJson(response, 202, {
      message: "If an account exists for that email address, password reset instructions will be available shortly.",
      ...(previewId ? { localPreviewId: previewId } : {})
    });
  }

  const resetPreviewMatch = pathname.match(/^\/api\/auth\/password-reset-preview\/([0-9a-f-]{36})$/i);
  if (method === "GET" && resetPreviewMatch) {
    if (!localEmailPreviewEnabled || !isLoopbackRequest(request)) return sendJson(response, 404, { error: "Password reset preview not found." });
    const preview = localPasswordResetPreviews.get(resetPreviewMatch[1]);
    if (!preview) return sendJson(response, 200, { available: false });
    const resetUrl = new URL("/password-reset", url.origin);
    resetUrl.searchParams.set("token", preview.token);
    return sendJson(response, 200, {
      available: true,
      to: preview.email,
      expiresAt: preview.expiresAt,
      resetUrl: resetUrl.href,
      delivery: "Local development preview; no email provider is configured."
    });
  }

  const passwordResetMatch = pathname.match(/^\/api\/auth\/password-reset\/([A-Za-z0-9_-]+)$/);
  if (passwordResetMatch && method === "GET") {
    const reset = await database.getPasswordResetToken(auth.sha256(passwordResetMatch[1]));
    if (!reset) return sendJson(response, 410, { error: "This reset link is invalid, expired or already used." });
    return sendJson(response, 200, { valid: true, expiresAt: reset.expiresAt });
  }
  if (passwordResetMatch && method === "POST") {
    if (!auth.sameOrigin(request)) return sendJson(response, 403, { error: "Cross-origin account requests are not allowed." });
    const body = await readBody(request);
    if (typeof body.password !== "string" || body.password.length < 12 || body.password.length > 128) {
      return sendJson(response, 400, { error: "Password must contain 12–128 characters." });
    }
    if (typeof body.confirmPassword !== "string" || body.password !== body.confirmPassword) {
      return sendJson(response, 400, { error: "Passwords do not match." });
    }
    try {
      const result = await database.resetPasswordWithToken({
        tokenHash: auth.sha256(passwordResetMatch[1]),
        passwordHash: await auth.hashPassword(body.password)
      });
      for (const [id, preview] of localPasswordResetPreviews) {
        if (preview.userId === result.userId) localPasswordResetPreviews.delete(id);
      }
      return sendJson(response, 200, { reset: true });
    } catch (error) {
      return accountError(response, error);
    }
  }

  if ((pathname === "/api/auth/login" || pathname === "/api/auth/register") && method === "POST") {
    if (isAuthRateLimited(request)) return sendJson(response, 429, { error: "Too many account requests. Try again in 15 minutes." });
    if (!auth.sameOrigin(request)) return sendJson(response, 403, { error: "Cross-origin account requests are not allowed." });
    const body = await readBody(request);
    if (pathname === "/api/auth/login") {
      const email = auth.normalizeEmail(body.email);
      if (!validEmail(email) || typeof body.password !== "string" || body.password.length > 128) {
        return sendJson(response, 400, { error: "Enter a valid email address and password." });
      }
      const account = await database.findAuthUserByEmail(email);
      if (!account || !(await auth.verifyPassword(body.password, account.passwordHash)) ||
        (account.role === "staff" && (!account.staffId || !account.staffActive))) {
        return sendJson(response, 401, { error: "Email or password is incorrect." });
      }
      if (account.status === "suspended") return sendJson(response, 403, { error: "This account is currently disabled. Contact platform support." });
      const { passwordHash, ...safeAccount } = account;
      const session = await auth.startSession(safeAccount, request, response);
      return sendJson(response, 200, { user: session.user, csrfToken: session.csrfToken });
    }

    const fullName = cleanText(body.fullName, 100);
    const email = cleanText(body.email, 254);
    const phone = cleanText(body.phone, 30);
    if (fullName.length < 2 || !validEmail(email) || !validPhone(phone) || !validPassword(body.password)) {
      return sendJson(response, 400, { error: "Enter your name, a valid email and phone number, and a password of at least 12 characters." });
    }
    const account = {
      id: randomUUID(),
      fullName,
      email,
      emailNormalized: auth.normalizeEmail(email),
      phone,
      passwordHash: await auth.hashPassword(body.password)
    };
    try {
      let user;
      if (body.role === "owner") {
        const organizationName = cleanText(body.organizationName, 150);
        if (organizationName.length < 2) return sendJson(response, 400, { error: "Enter your organization or PG business name." });
        user = await database.createOwnerAccount({
          ...account,
          organizationId: randomUUID(),
          organizationName,
          verificationId: randomUUID()
        });
      } else if (body.role === "resident") {
        user = await database.createResidentAccount({ ...account, residentId: `resident-${randomUUID()}` });
      } else if (body.role === "staff") {
        return sendJson(response, 400, { error: "Staff accounts must be activated through an owner invitation." });
      } else {
        return sendJson(response, 400, { error: "Choose owner, resident, or staff registration." });
      }
      const session = await auth.startSession(user, request, response);
      return sendJson(response, 201, { user: session.user, csrfToken: session.csrfToken });
    } catch (error) {
      return accountError(response, error);
    }
  }

  const staffInvitationTokenMatch = pathname.match(/^\/api\/staff-invitations\/([A-Za-z0-9_-]+)$/);
  if (method === "GET" && staffInvitationTokenMatch) {
    const invitation = await database.getStaffInvitationByToken(auth.sha256(staffInvitationTokenMatch[1]));
    if (!invitation) return sendJson(response, 404, { error: "This invitation link is invalid." });
    if (invitation.status !== "pending") {
      localInvitationEmails.delete(invitation.id);
      const message = {
        accepted: "This invitation has already been used.",
        expired: "This invitation has expired.",
        revoked: "This invitation has been revoked."
      }[invitation.status] || "This invitation link is invalid.";
      return sendJson(response, 410, { error: message });
    }
    return sendJson(response, 200, {
      name: invitation.name,
      email: invitation.email,
      phone: invitation.phone,
      designation: invitation.designation,
      propertyName: invitation.propertyName,
      organizationName: invitation.organizationName,
      expiresAt: invitation.expiresAt
    });
  }

  const staffActivationMatch = pathname.match(/^\/api\/staff-invitations\/([A-Za-z0-9_-]+)\/activate$/);
  if (method === "POST" && staffActivationMatch) {
    if (isAuthRateLimited(request)) return sendJson(response, 429, { error: "Too many account requests. Try again in 15 minutes." });
    if (!auth.sameOrigin(request)) return sendJson(response, 403, { error: "Cross-origin account requests are not allowed." });
    const body = await readBody(request);
    if (typeof body.password !== "string" || !body.password) return sendJson(response, 400, { error: "Password is required." });
    if (body.password.length < 8) return sendJson(response, 400, { error: "Password must contain at least 8 characters." });
    if (body.password.length > 128) return sendJson(response, 400, { error: "Password must be 128 characters or fewer." });
    if (typeof body.confirmPassword !== "string" || body.password !== body.confirmPassword) {
      return sendJson(response, 400, { error: "Passwords do not match." });
    }
    try {
      const activation = await database.activateStaffInvitation({
        codeHash: auth.sha256(staffActivationMatch[1]),
        userId: randomUUID(),
        staffId: `staff-${randomUUID()}`,
        passwordHash: await auth.hashPassword(body.password)
      });
      localInvitationEmails.delete(activation.invitationId);
      return sendJson(response, 201, { activated: true });
    } catch (error) {
      return accountError(response, error);
    }
  }

  if (method === "GET" && (pathname === "/api/public/properties" || /^\/api\/public\/properties\/[a-z0-9-]+$/i.test(pathname))) {
    const publicData = await database.loadBusiness();
    if (pathname === "/api/public/properties") {
      const city = cleanText(url.searchParams.get("city") || "", 80).toLowerCase();
      const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, "");
      const query = normalize(cleanText(url.searchParams.get("q") || "", 100));
      const properties = publicData.properties
        .filter(property => property.published && property.capacity > property.occupied && property.rates.some(rate => rate.enabled))
        .filter(property => !city || property.city.toLowerCase().includes(city))
        .filter(property => !query || normalize(`${property.name} ${property.city} ${property.location} ${property.amenities.join(" ")}`).includes(query))
        .map(property => publicProperty(property, publicData));
      return sendJson(response, 200, properties);
    }
    const propertyMatch = pathname.match(/^\/api\/public\/properties\/([a-z0-9-]+)$/i);
    const property = getProperty(publicData, propertyMatch[1]);
    if (!property || !property.published || property.capacity <= property.occupied || !property.rates.some(rate => rate.enabled)) return sendJson(response, 404, { error: "This PG is not available for public discovery." });
    return sendJson(response, 200, publicProperty(property, publicData));
  }

  if (pathname === "/api/auth/logout" && method === "POST") {
    const session = await auth.getSession(request);
    if (!session) return sendJson(response, 401, { error: "You are not signed in." });
    if (!auth.sameOrigin(request) || !auth.hasValidCsrfToken(session, request)) return sendJson(response, 403, { error: "Your session security token is invalid. Refresh and try again." });
    await auth.endSession(response, session);
    return sendJson(response, 200, { signedOut: true });
  }

  const session = await auth.getSession(request);
  if (!session) return sendJson(response, 401, { error: "Sign in to continue." });
  const user = session.user;
  if (user.status === "suspended" || user.status === "rejected") {
    return sendJson(response, 403, { error: user.status === "rejected" ? "Your owner registration was not approved." : "This account is currently disabled." });
  }
  const role = requiredRole(method, pathname);
  if (user.role !== role) return sendJson(response, 403, { error: "Your account does not have access to this workspace." });
  if (!auth.sameOrigin(request)) return sendJson(response, 403, { error: "Cross-origin requests are not allowed." });
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && !auth.hasValidCsrfToken(session, request)) {
    return sendJson(response, 403, { error: "Your session security token is invalid. Refresh and try again." });
  }

  if (method === "POST" && pathname === "/api/auth/change-password") {
    const body = await readBody(request);
    if (typeof body.currentPassword !== "string" || typeof body.password !== "string" ||
        body.password.length < 12 || body.password.length > 128 ||
        typeof body.confirmPassword !== "string" || body.password !== body.confirmPassword) {
      return sendJson(response, 400, { error: "Enter your current password and confirm a new password of 12–128 characters." });
    }
    const account = await database.findAuthUserByEmail(auth.normalizeEmail(user.email));
    if (!account || !(await auth.verifyPassword(body.currentPassword, account.passwordHash))) {
      return sendJson(response, 401, { error: "Your current password is incorrect." });
    }
    await database.updateAuthPassword({
      userId: user.id,
      passwordHash: await auth.hashPassword(body.password),
      currentSessionTokenHash: session.tokenHash
    });
    return sendJson(response, 200, { changed: true });
  }

  if (user.role === "owner" && user.status === "pending_review") {
    const draftPaths = pathname === "/api/dashboard" || pathname === "/api/properties" ||
      /^\/api\/properties\/[a-z0-9-]+(?:\/pricing|\/notices)?$/i.test(pathname) ||
      /^\/api\/notices\/[0-9a-f-]+$/i.test(pathname);
    if (!draftPaths) return sendJson(response, 403, { error: "Your owner account is awaiting platform review. You can prepare private PG drafts until approved." });
  }

  if (user.role === "staff" && !user.staffActive) {
    await database.deleteAuthSession(session.tokenHash);
    return sendJson(response, 403, { error: "This staff account is inactive." });
  }
  const data = user.role === "admin"
    ? { properties: [], notices: [], stays: [], stay: null, stayRequests: [], serviceRequests: [], staff: [] }
    : await database.loadBusiness(user.role === "resident"
      ? { residentUserId: user.id }
      : user.role === "staff"
        ? { staffUserId: user.id, organizationId: user.organizationId }
        : { organizationId: user.organizationId });
  const saveBusiness = () => database.saveBusiness(data, user.organizationId || data.properties[0]?.organizationId);

  if (method === "GET" && pathname === "/api/dashboard") {
    const ownerLeads = await database.loadLeads(user.organizationId);
    const expenses = await database.loadExpenses(user.organizationId);
    return sendJson(response, 200, dashboardData(data, ownerLeads, financialData(data, expenses)));
  }

  if (method === "GET" && pathname === "/api/residents") {
    const residents = data.stays.map(stay => ({
      id: stay.id,
      resident: stay.resident,
      propertyId: stay.propertyId,
      property: getProperty(data, stay.propertyId)?.name || "Property",
      room: stay.room,
      bed: stay.bed,
      status: stay.status,
      planId: stay.planId,
      contractedPrice: stay.contractedPrice,
      startDate: stay.startDate,
      nextDueDate: stay.nextDueDate
    }));
    return sendJson(response, 200, residents);
  }

  if (method === "GET" && pathname === "/api/finance") {
    const expenses = await database.loadExpenses(user.organizationId);
    return sendJson(response, 200, financialData(data, expenses));
  }

  if (method === "POST" && pathname === "/api/expenses") {
    const body = await readBody(request);
    const property = getProperty(data, cleanText(body.propertyId, 100));
    const category = cleanText(body.category, 60);
    const description = cleanText(body.description, 500);
    const amount = Number(body.amount);
    const expenseDate = cleanText(body.date, 10);
    if (!property || !category || !description || !Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !validDate(expenseDate)) {
      return sendJson(response, 400, { error: "Choose a property and enter an expense category, description, valid amount and date." });
    }
    const expense = {
      id: randomUUID(),
      organizationId: user.organizationId,
      propertyId: property.id,
      category,
      description,
      amount,
      date: expenseDate,
      recordedBy: user.id
    };
    await database.recordExpense(expense);
    return sendJson(response, 201, { ...expense, property: property.name });
  }

  const paymentMatch = pathname.match(/^\/api\/stays\/([a-z0-9-]+)\/payments$/i);
  if (paymentMatch && method === "POST") {
    const stay = data.stays.find(item => item.id === paymentMatch[1] && item.status === "active");
    if (!stay) return sendJson(response, 404, { error: "Active resident stay not found." });
    const body = await readBody(request);
    const amount = Number(body.amount);
    const paymentDate = cleanText(body.date, 10);
    const type = cleanText(body.type, 20);
    const status = cleanText(body.status, 20);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !validDate(paymentDate) ||
        !["rent", "deposit", "other"].includes(type) || !["Paid", "Pending"].includes(status)) {
      return sendJson(response, 400, { error: "Enter a valid payment amount, date, type and status." });
    }
    if (status === "Paid" && paymentDate > new Date().toISOString().slice(0, 10)) {
      return sendJson(response, 400, { error: "A paid transaction cannot be dated in the future." });
    }
    const label = cleanText(body.label, 100) || `${type[0].toUpperCase()}${type.slice(1)} · ${new Date(`${paymentDate}T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}`;
    const payment = {
      id: randomUUID(),
      stayId: stay.id,
      organizationId: user.organizationId,
      label,
      date: paymentDate,
      amount,
      status,
      type,
      recordedBy: user.id
    };
    await database.recordPayment(payment);
    return sendJson(response, 201, {
      ...payment,
      resident: stay.resident.name,
      room: stay.room,
      propertyId: stay.propertyId,
      property: getProperty(data, stay.propertyId)?.name || "Property"
    });
  }

  if (user.role === "admin" && method === "GET" && pathname === "/api/admin/owner-registrations") {
    return sendJson(response, 200, await database.listPendingOwnerRegistrations());
  }
  const ownerReviewMatch = pathname.match(/^\/api\/admin\/owner-registrations\/([0-9a-f-]+)$/i);
  if (user.role === "admin" && method === "PATCH" && ownerReviewMatch) {
    const body = await readBody(request);
    if (!["approve", "reject"].includes(body.decision)) return sendJson(response, 400, { error: "Choose approve or reject." });
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return sendJson(response, 400, { error: "Review note must be 500 characters or fewer." });
    const reviewed = await database.reviewOwnerRegistration(ownerReviewMatch[1], user.id, body.decision, cleanText(body.note, 500));
    return sendJson(response, 200, { user: reviewed, decision: body.decision });
  }

  if (user.role === "owner" && method === "GET" && pathname === "/api/owner/staff-management") {
    return sendJson(response, 200, await database.listOwnerStaff(user.organizationId));
  }

  if (user.role === "owner" && method === "POST" && pathname === "/api/owner/staff-invitations") {
    if (user.status !== "active") return sendJson(response, 403, { error: "Owner approval is required before inviting staff." });
    if (!localEmailPreviewEnabled) return sendJson(response, 503, { error: "Staff invitation email delivery is not configured." });
    const body = await readBody(request);
    const property = getProperty(data, cleanText(body.propertyId, 100));
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (typeof body.name !== "string" || body.name.length > 100) return sendJson(response, 400, { error: "Please enter your full name." });
    if (typeof body.email !== "string" || body.email.length > 254) return sendJson(response, 400, { error: "Please enter a valid email address." });
    if (body.phone !== undefined && (typeof body.phone !== "string" || body.phone.length > 30)) {
      return sendJson(response, 400, { error: "Enter a valid phone number or leave the field blank." });
    }
    if (typeof body.designation !== "string" || body.designation.length > 100) {
      return sendJson(response, 400, { error: "Enter a staff role or designation." });
    }
    const name = cleanText(body.name, 100);
    const email = cleanText(body.email, 254);
    const phone = cleanText(body.phone, 30);
    const designation = cleanText(body.designation, 100);
    if (name.length < 2) return sendJson(response, 400, { error: "Please enter your full name." });
    if (!validEmail(email)) return sendJson(response, 400, { error: "Please enter a valid email address." });
    if (phone && !validPhone(phone)) return sendJson(response, 400, { error: "Enter a valid phone number or leave the field blank." });
    if (designation.length < 2) return sendJson(response, 400, { error: "Enter a staff role or designation." });
    const invitationToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const invitationId = randomUUID();
    try {
      await database.createStaffInvitation({
        id: invitationId,
        organizationId: user.organizationId,
        propertyId: property.id,
        codeHash: auth.sha256(invitationToken),
        createdBy: user.id,
        expiresAt,
        name,
        email,
        emailNormalized: auth.normalizeEmail(email),
        phone,
        designation
      });
    } catch (error) {
      return accountError(response, error);
    }
    localInvitationEmails.set(invitationId, {
      token: invitationToken,
      email,
      name,
      designation,
      property: property.name,
      organization: data.organizationName || user.fullName,
      expiresAt: expiresAt.toISOString()
    });
    return sendJson(response, 201, {
      id: invitationId,
      email,
      property: property.name,
      status: "pending",
      expiresAt: expiresAt.toISOString(),
      localEmailPreviewAvailable: true
    });
  }

  const ownerStaffInvitationMatch = pathname.match(/^\/api\/owner\/staff-invitations\/([0-9a-f-]+)\/(email-preview|resend|revoke)$/i);
  if (ownerStaffInvitationMatch) {
    const invitationId = ownerStaffInvitationMatch[1];
    const action = ownerStaffInvitationMatch[2].toLowerCase();
    if (action === "email-preview" && method === "GET") {
      if (!localEmailPreviewEnabled) return sendJson(response, 404, { error: "Local email preview is disabled." });
      const invitation = await database.getOwnerStaffInvitation(invitationId, user.organizationId);
      if (!invitation) return sendJson(response, 404, { error: "Invitation not found." });
      if (invitation.status !== "pending") return sendJson(response, 410, { error: `This invitation is ${invitation.status}.` });
      const email = localInvitationEmails.get(invitationId);
      if (!email) return sendJson(response, 410, { error: "Local email preview is no longer available. Resend this invitation to create a fresh preview." });
      const invitationUrl = new URL("/staff/activate", url.origin);
      invitationUrl.searchParams.set("token", email.token);
      return sendJson(response, 200, {
        to: email.email,
        subject: `Activate your Staywise staff account for ${email.property}`,
        message: `Hello ${email.name},\n\n${email.organization} has invited you to join ${email.property} as ${email.designation}. Set your own password using the secure link below. This invitation expires in 48 hours and can only be used once.\n\n${invitationUrl.href}\n\nIf you were not expecting this invitation, you can ignore this message.`,
        invitationUrl: invitationUrl.href,
        expiresAt: email.expiresAt,
        delivery: "Local development preview; no email provider is configured."
      });
    }
    if (action === "resend" && method === "POST") {
      if (!localEmailPreviewEnabled) return sendJson(response, 503, { error: "Staff invitation email delivery is not configured." });
      const existing = await database.getOwnerStaffInvitation(invitationId, user.organizationId);
      if (!existing) return sendJson(response, 404, { error: "Invitation not found." });
      const invitationToken = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
      await database.resendStaffInvitation({
        id: invitationId,
        organizationId: user.organizationId,
        codeHash: auth.sha256(invitationToken),
        expiresAt
      });
      localInvitationEmails.set(invitationId, {
        token: invitationToken,
        email: existing.email,
        name: existing.name,
        designation: existing.designation,
        property: existing.propertyName,
        organization: existing.organizationName,
        expiresAt: expiresAt.toISOString()
      });
      return sendJson(response, 200, {
        id: invitationId,
        email: existing.email,
        status: "pending",
        expiresAt: expiresAt.toISOString(),
        localEmailPreviewAvailable: true
      });
    }
    if (action === "revoke" && method === "PATCH") {
      await database.revokeStaffInvitation(invitationId, user.organizationId);
      localInvitationEmails.delete(invitationId);
      return sendJson(response, 200, { id: invitationId, status: "revoked" });
    }
  }

  const ownerStaffMatch = pathname.match(/^\/api\/owner\/staff\/([a-z0-9-]+)$/i);
  if (user.role === "owner" && ["PATCH", "DELETE"].includes(method) && ownerStaffMatch) {
    if (method === "DELETE") {
      await database.deleteOwnerStaff(ownerStaffMatch[1], user.organizationId);
      return sendJson(response, 200, { id: ownerStaffMatch[1], deleted: true });
    }
    const body = await readBody(request);
    if (body.active !== undefined) {
      if (Object.keys(body).length !== 1 || typeof body.active !== "boolean") return sendJson(response, 400, { error: "Staff active status must be true or false." });
      await database.setOwnerStaffActive(ownerStaffMatch[1], user.organizationId, body.active);
      return sendJson(response, 200, { id: ownerStaffMatch[1], active: body.active });
    }
    if (Object.keys(body).some(field => !["name", "phone", "designation", "propertyIds"].includes(field))) {
      return sendJson(response, 400, { error: "Unsupported staff profile update." });
    }
    const name = cleanText(body.name, 100);
    const phone = cleanText(body.phone, 30);
    const designation = cleanText(body.designation, 100);
    const propertyIds = body.propertyIds;
    if (name.length < 2 || typeof body.name !== "string" || body.name.length > 100) return sendJson(response, 400, { error: "Enter a staff name between 2 and 100 characters." });
    if (body.phone !== undefined && (typeof body.phone !== "string" || body.phone.length > 30 || (phone && !validPhone(phone)))) return sendJson(response, 400, { error: "Enter a valid phone number or leave the field blank." });
    if (designation.length < 2 || typeof body.designation !== "string" || body.designation.length > 100) return sendJson(response, 400, { error: "Enter a staff role or designation." });
    if (!Array.isArray(propertyIds) || propertyIds.length < 1 || propertyIds.length > 100 ||
        propertyIds.some(propertyId => typeof propertyId !== "string" || !propertyId.trim()) ||
        new Set(propertyIds).size !== propertyIds.length) {
      return sendJson(response, 400, { error: "Assign the staff member to at least one valid property." });
    }
    await database.updateOwnerStaff({
      id: ownerStaffMatch[1],
      organizationId: user.organizationId,
      name,
      phone,
      designation,
      propertyIds
    });
    return sendJson(response, 200, { id: ownerStaffMatch[1], updated: true });
  }

  if (method === "GET" && pathname === "/api/properties") return sendJson(response, 200, data.properties);
  if (method === "POST" && pathname === "/api/properties") {
    const body = await readBody(request);
    const name = cleanText(body.name, 100);
    const location = cleanText(body.location, 160);
    const city = cleanText(body.city, 80);
    const capacity = Number(body.capacity);
    if (name.length < 2 || !location || !city || !Number.isInteger(capacity) || capacity < 1 || capacity > 10000) {
      return sendJson(response, 400, { error: "Provide a PG name, location, city and capacity between 1 and 10,000." });
    }
    if (body.published !== undefined && typeof body.published !== "boolean") return sendJson(response, 400, { error: "Published must be true or false." });
    if (body.published === true) return sendJson(response, 409, { error: "Create the PG as a draft, then set at least one rate before publishing." });
    if (user.status === "pending_review" && body.published === true) {
      return sendJson(response, 403, { error: "Your owner account must be approved before publishing a PG." });
    }
    const propertyId = randomUUID();
    const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "pg";
    const property = {
      id: propertyId,
      organizationId: user.organizationId,
      slug: `${slugBase}-${propertyId.slice(0, 8)}`,
      name,
      location,
      city,
      description: cleanText(body.description, 1000),
      occupied: 0,
      capacity,
      image: "",
      published: body.published === true,
      amenities: [],
      houseRules: [],
      rates: [
        { id: "day-with-food", label: "Day stay", period: "day", foodIncluded: true, enabled: false, price: 0, deposit: 0, minimumStay: 1, foodDetails: "" },
        { id: "day-without-food", label: "Day stay", period: "day", foodIncluded: false, enabled: false, price: 0, deposit: 0, minimumStay: 1, foodDetails: "" },
        { id: "month-with-food", label: "Monthly stay", period: "month", foodIncluded: true, enabled: false, price: 0, deposit: 0, minimumStay: 1, foodDetails: "" },
        { id: "month-without-food", label: "Monthly stay", period: "month", foodIncluded: false, enabled: false, price: 0, deposit: 0, minimumStay: 1, foodDetails: "" }
      ]
    };
    data.properties.push(property);
    await saveBusiness();
    return sendJson(response, 201, property);
  }
  const propertyMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)$/i);
  if (propertyMatch && ["GET", "PATCH"].includes(method)) {
    const property = getProperty(data, propertyMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") return sendJson(response, 200, property);
    const body = await readBody(request);
    if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 100)) return sendJson(response, 400, { error: "Property name is required (maximum 100 characters)." });
    if (body.location !== undefined && (typeof body.location !== "string" || !body.location.trim() || body.location.trim().length > 160)) return sendJson(response, 400, { error: "Property location is required (maximum 160 characters)." });
    if (body.city !== undefined && (typeof body.city !== "string" || !body.city.trim() || body.city.trim().length > 80)) return sendJson(response, 400, { error: "Property city is required (maximum 80 characters)." });
    if (body.description !== undefined && (typeof body.description !== "string" || body.description.trim().length > 1000)) return sendJson(response, 400, { error: "Description must be at most 1,000 characters." });
    if (body.capacity !== undefined && (!Number.isInteger(body.capacity) || body.capacity < property.occupied || body.capacity > 10000)) return sendJson(response, 400, { error: `Capacity must be between current occupancy (${property.occupied}) and 10,000.` });
    if (body.published !== undefined && typeof body.published !== "boolean") return sendJson(response, 400, { error: "Published must be true or false." });
    if (user.status === "pending_review" && body.published === true) return sendJson(response, 403, { error: "Your owner account must be approved before publishing a PG." });
    if (body.published === true && !property.rates.some(rate => rate.enabled)) return sendJson(response, 409, { error: "Enable and save at least one rate before publishing this PG." });
    if (body.amenities !== undefined && (!Array.isArray(body.amenities) || body.amenities.length > 30 || body.amenities.some(item => typeof item !== "string" || !item.trim() || item.trim().length > 60))) return sendJson(response, 400, { error: "Provide up to 30 non-empty amenities (maximum 60 characters each)." });
    if (body.houseRules !== undefined && (!Array.isArray(body.houseRules) || body.houseRules.length > 30 || body.houseRules.some(item => typeof item !== "string" || !item.trim() || item.trim().length > 200))) return sendJson(response, 400, { error: "Provide up to 30 non-empty house rules (maximum 200 characters each)." });
    for (const key of ["name", "location", "city", "description"]) if (body[key] !== undefined) property[key] = body[key].trim();
    if (body.capacity !== undefined) property.capacity = body.capacity;
    if (body.published !== undefined) property.published = body.published;
    if (body.amenities !== undefined) property.amenities = body.amenities.map(item => cleanText(item, 60));
    if (body.houseRules !== undefined) property.houseRules = body.houseRules.map(item => cleanText(item, 200));
    await saveBusiness();
    return sendJson(response, 200, property);
  }

  const pricingMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/pricing$/i);
  if (pricingMatch && ["GET", "PUT"].includes(method)) {
    const property = getProperty(data, pricingMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") return sendJson(response, 200, { propertyId: property.id, rates: property.rates });
    const body = await readBody(request);
    const error = validateRatePlans(body.rates);
    if (error) return sendJson(response, 400, { error });
    property.rates = body.rates.map(rate => ({
      id: rate.id,
      label: rate.id.startsWith("day-") ? "Day stay" : "Monthly stay",
      period: rate.id.startsWith("day-") ? "day" : "month",
      foodIncluded: rate.id.includes("with-food"),
      enabled: rate.enabled,
      price: rate.price,
      deposit: rate.deposit,
      minimumStay: rate.minimumStay,
      foodDetails: rate.id.includes("with-food") ? cleanText(rate.foodDetails, 200) : ""
    }));
    await saveBusiness();
    return sendJson(response, 200, { propertyId: property.id, rates: property.rates });
  }

  const propertyNoticesMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/notices$/i);
  if (propertyNoticesMatch) {
    const property = getProperty(data, propertyNoticesMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") {
      const notices = data.notices.filter(notice => notice.propertyId === property.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return sendJson(response, 200, notices);
    }
    if (method === "POST") {
      const body = await readBody(request);
      const error = validNotice(body);
      if (error) return sendJson(response, 400, { error });
      const now = new Date().toISOString();
      const notice = {
        id: randomUUID(),
        propertyId: property.id,
        title: cleanText(body.title, 120),
        body: cleanText(body.body, 2000),
        audience: body.audience || "all-residents",
        status: body.status || "published",
        createdAt: now,
        updatedAt: now
      };
      data.notices.push(notice);
      await saveBusiness();
      return sendJson(response, 201, notice);
    }
  }

  const noticeMatch = pathname.match(/^\/api\/notices\/([0-9a-f-]+)$/i);
  if (noticeMatch && ["PATCH", "DELETE"].includes(method)) {
    const index = data.notices.findIndex(notice => notice.id === noticeMatch[1]);
    if (index < 0) return sendJson(response, 404, { error: "Notice not found." });
    if (method === "DELETE") {
      const [removed] = data.notices.splice(index, 1);
      await saveBusiness();
      return sendJson(response, 200, { id: removed.id, deleted: true });
    }
    const body = await readBody(request);
    const error = validNotice(body, true);
    if (error) return sendJson(response, 400, { error });
    const notice = data.notices[index];
    if (body.title !== undefined) notice.title = cleanText(body.title, 120);
    if (body.body !== undefined) notice.body = cleanText(body.body, 2000);
    if (body.audience !== undefined) notice.audience = body.audience;
    if (body.status !== undefined) notice.status = body.status;
    notice.updatedAt = new Date().toISOString();
    await saveBusiness();
    return sendJson(response, 200, notice);
  }

  if (method === "GET" && pathname === "/api/public/properties") {
    const city = cleanText(url.searchParams.get("city") || "", 80).toLowerCase();
    const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, "");
    const query = normalize(cleanText(url.searchParams.get("q") || "", 100));
    const properties = data.properties
      .filter(property => property.published && property.capacity > property.occupied)
      .filter(property => !city || property.city.toLowerCase().includes(city))
      .filter(property => !query || normalize(`${property.name} ${property.city} ${property.location} ${property.amenities.join(" ")}`).includes(query))
      .map(property => publicProperty(property, data));
    return sendJson(response, 200, properties);
  }

  const publicPropertyMatch = pathname.match(/^\/api\/public\/properties\/([a-z0-9-]+)$/i);
  if (method === "GET" && publicPropertyMatch) {
    const property = getProperty(data, publicPropertyMatch[1]);
    if (!property || !property.published || property.capacity <= property.occupied) return sendJson(response, 404, { error: "This PG is not available for public discovery." });
    return sendJson(response, 200, publicProperty(property, data));
  }

  if (method === "GET" && pathname === "/api/staff") {
    const propertyId = cleanText(url.searchParams.get("propertyId") || "", 100);
    const staff = data.staff.filter(member => member.active && (!propertyId || member.propertyIds.includes(propertyId)));
    return sendJson(response, 200, staff.map(({ id, name, role, propertyIds }) => ({ id, name, role, propertyIds })));
  }

  if (method === "GET" && pathname === "/api/owner/service-requests") {
    const propertyId = cleanText(url.searchParams.get("propertyId") || "", 100);
    const status = cleanText(url.searchParams.get("status") || "", 40);
    const requests = data.serviceRequests
      .filter(ticket => !propertyId || ticket.propertyId === propertyId)
      .filter(ticket => !status || ticket.status === status)
      .sort((a, b) => {
        const priorityOrder = { urgent: 0, high: 1, normal: 2, low: 3 };
        return (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2) || b.createdAt.localeCompare(a.createdAt);
      })
      .map(ticket => serviceRequestView(ticket, data));
    return sendJson(response, 200, requests);
  }

  const ownerServiceRequestMatch = pathname.match(/^\/api\/owner\/service-requests\/([a-z0-9-]+)$/i);
  if (method === "PATCH" && ownerServiceRequestMatch) {
    const ticket = data.serviceRequests.find(item => item.id === ownerServiceRequestMatch[1]);
    if (!ticket) return sendJson(response, 404, { error: "Service request not found." });
    const body = await readBody(request);
    const allowedFields = ["assignedStaffId", "priority", "message"];
    if (!allowedFields.some(field => body[field] !== undefined)) return sendJson(response, 400, { error: "Assign a staff member, change priority or add an update." });
    if (Object.keys(body).some(field => !allowedFields.includes(field))) return sendJson(response, 400, { error: "Unsupported service request update." });
    if (body.priority !== undefined && !["low", "normal", "high", "urgent"].includes(body.priority)) return sendJson(response, 400, { error: "Choose a valid priority." });
    if (body.message !== undefined && (typeof body.message !== "string" || body.message.trim().length > 500)) return sendJson(response, 400, { error: "Update message must be 500 characters or fewer." });
    const message = cleanText(body.message, 500);
    let updated = false;
    if (body.assignedStaffId !== undefined) {
      if (ticket.status === "resolved" || ticket.status === "closed") return sendJson(response, 409, { error: "Resolved requests cannot be assigned. Reopen the request first." });
      if (body.assignedStaffId !== null && typeof body.assignedStaffId !== "string") return sendJson(response, 400, { error: "Choose a valid staff member or leave the request unassigned." });
      const nextStaff = body.assignedStaffId === null ? null : data.staff.find(member => member.id === body.assignedStaffId && member.active && member.propertyIds.includes(ticket.propertyId));
      if (body.assignedStaffId !== null && !nextStaff) return sendJson(response, 400, { error: "That staff member is inactive or is not assigned to this property." });
      if (ticket.assignedStaffId !== body.assignedStaffId) {
        const previousStaff = data.staff.find(member => member.id === ticket.assignedStaffId);
        const fromStatus = ticket.status;
        const toStatus = body.assignedStaffId ? (ticket.status === "submitted" || ticket.status === "reopened" ? "assigned" : ticket.status) : (ticket.status === "assigned" ? "submitted" : ticket.status);
        ticket.assignedStaffId = body.assignedStaffId;
        addServiceRequestUpdate(ticket, "owner", user.fullName, fromStatus, toStatus, message || (nextStaff ? `Assigned to ${nextStaff.name}.` : `Unassigned from ${previousStaff?.name || "staff"}.`));
        updated = true;
      }
    }
    if (body.priority !== undefined && body.priority !== ticket.priority) {
      const fromStatus = ticket.status;
      ticket.priority = body.priority;
      addServiceRequestUpdate(ticket, "owner", user.fullName, fromStatus, fromStatus, message || `Priority changed to ${body.priority}.`);
      updated = true;
    } else if (message && !updated) {
      addServiceRequestUpdate(ticket, "owner", user.fullName, ticket.status, ticket.status, message);
      updated = true;
    }
    if (updated) await saveBusiness();
    return sendJson(response, 200, serviceRequestView(ticket, data));
  }

  if (method === "GET" && pathname === "/api/staff/service-requests") {
    const staffId = user.staffId;
    const member = data.staff.find(item => item.id === staffId && item.active);
    if (!member) return sendJson(response, 403, { error: "Your staff profile is inactive or is not linked to this account." });
    const requests = data.serviceRequests
      .filter(ticket => ticket.assignedStaffId === member.id && ticket.status !== "closed")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(ticket => serviceRequestView(ticket, data));
    return sendJson(response, 200, requests);
  }

  const staffServiceRequestMatch = pathname.match(/^\/api\/staff\/service-requests\/([a-z0-9-]+)$/i);
  if (method === "PATCH" && staffServiceRequestMatch) {
    const ticket = data.serviceRequests.find(item => item.id === staffServiceRequestMatch[1]);
    if (!ticket) return sendJson(response, 404, { error: "Service request not found." });
    const body = await readBody(request);
    const member = data.staff.find(item => item.id === user.staffId && item.active);
    if (!member || ticket.assignedStaffId !== member.id) return sendJson(response, 403, { error: "Only the staff member assigned to this request can update it." });
    const transitions = {
      assigned: ["in_progress"],
      reopened: ["in_progress"],
      in_progress: ["waiting_for_resident", "resolved"],
      waiting_for_resident: ["in_progress", "resolved"]
    };
    if (!transitions[ticket.status]?.includes(body.status)) return sendJson(response, 409, { error: `Cannot move a ${ticket.status.replaceAll("_", " ")} request to that status.` });
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (message.length > 500) return sendJson(response, 400, { error: "Staff update must be 500 characters or fewer." });
    if (["waiting_for_resident", "resolved"].includes(body.status) && !message) return sendJson(response, 400, { error: "Add a short update before asking the resident or marking this resolved." });
    const fromStatus = ticket.status;
    const updateId = randomUUID();
    const update = await database.updateStaffServiceRequest({
      requestId: ticket.id,
      staffId: member.id,
      staffName: member.name,
      fromStatus,
      toStatus: body.status,
      message: message || "Work started.",
      updateId
    });
    ticket.status = body.status;
    ticket.updatedAt = update.createdAt;
    ticket.updates.push({
      id: updateId,
      actorRole: "staff",
      actorName: member.name,
      fromStatus,
      toStatus: body.status,
      message: message || "Work started.",
      createdAt: update.createdAt
    });
    return sendJson(response, 200, serviceRequestView(ticket, data));
  }

  if (method === "GET" && pathname === "/api/occupier/service-requests") {
    if (!data.stay) return sendJson(response, 200, []);
    const requests = data.serviceRequests
      .filter(ticket => ticket.stayId === data.stay.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(ticket => serviceRequestView(ticket, data));
    return sendJson(response, 200, requests);
  }

  const occupierServiceRequestMatch = pathname.match(/^\/api\/occupier\/service-requests\/([a-z0-9-]+)$/i);
  if (method === "PATCH" && occupierServiceRequestMatch) {
    if (!data.stay) return sendJson(response, 403, { error: "Your stay must be approved before managing service requests." });
    const ticket = data.serviceRequests.find(item => item.id === occupierServiceRequestMatch[1] && item.stayId === data.stay.id);
    if (!ticket) return sendJson(response, 404, { error: "Your service request was not found." });
    const body = await readBody(request);
    const actions = {
      "confirm-resolution": { from: "resolved", to: "closed", message: "Resident confirmed the issue is resolved." },
      "need-more-help": { from: "resolved", to: "reopened", message: "Resident says the issue still needs attention." },
      "reply": { from: "waiting_for_resident", to: "in_progress", message: "" }
    };
    const action = actions[body.action];
    if (!action) return sendJson(response, 400, { error: "Choose a valid resident action." });
    if (ticket.status !== action.from) return sendJson(response, 409, { error: "This action is no longer available for the current request status." });
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (message.length > 500 || (body.action === "reply" && !message)) return sendJson(response, 400, { error: "Add a reply (maximum 500 characters)." });
    addServiceRequestUpdate(ticket, "resident", data.stay.resident.name, ticket.status, action.to, message || action.message);
    await saveBusiness();
    return sendJson(response, 200, serviceRequestView(ticket, data));
  }

  if (method === "GET" && pathname === "/api/occupier/stay") {
    if (!data.stay) {
      return sendJson(response, 200, {
        hasActiveStay: false,
        resident: { name: user.fullName },
        applications: await database.loadResidentApplications(user.id)
      });
    }
    const property = getProperty(data, data.stay.propertyId);
    if (!property) return sendJson(response, 500, { error: "The active resident stay references an unknown property." });
    const configuredPlan = property.rates.find(rate => rate.id === data.stay.planId);
    if (!configuredPlan) return sendJson(response, 500, { error: "The resident stay references a rate option that no longer exists." });
    const plan = { ...configuredPlan, price: data.stay.contractedPrice };
    return sendJson(response, 200, {
      ...data.stay,
      hasActiveStay: true,
      nextDueAmount: data.stay.contractedPrice,
      property: { id: property.id, name: property.name, location: property.location, amenities: property.amenities, houseRules: property.houseRules },
      plan,
      notices: data.notices.filter(notice => notice.propertyId === property.id && notice.status === "published" && ["all-residents", "current-residents"].includes(notice.audience)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      serviceRequests: data.serviceRequests.filter(item => item.stayId === data.stay.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(ticket => serviceRequestView(ticket, data))
    });
  }

  if (method === "POST" && pathname === "/api/stay-requests") {
    const body = await readBody(request);
    const publicData = await database.loadBusiness();
    const property = getProperty(publicData, cleanText(body.propertyId, 100));
    if (!property) return sendJson(response, 404, { error: "PG not found." });
    if (!property.published || property.capacity <= property.occupied) return sendJson(response, 409, { error: "This PG is not accepting public stay requests right now." });
    const rate = property.rates.find(item => item.id === body.rateId && item.enabled);
    if (!rate) return sendJson(response, 400, { error: "Choose an available stay and food option for this PG." });
    if (!validDate(body.moveIn)) return sendJson(response, 400, { error: "Enter a valid move-in date in YYYY-MM-DD format." });
    if (body.moveIn < new Date().toISOString().slice(0, 10)) return sendJson(response, 400, { error: "Move-in date cannot be in the past." });
    if (body.stayLength !== undefined && (!Number.isInteger(body.stayLength) || body.stayLength < rate.minimumStay || body.stayLength > 365)) return sendJson(response, 400, { error: `Stay length must be between ${rate.minimumStay} and 365 ${rate.period === "day" ? "days" : "months"}.` });
    const stayLength = body.stayLength || rate.minimumStay;
    const requestRecord = {
      id: randomUUID(),
      name: user.fullName,
      phone: user.phone,
      email: user.email,
      propertyId: property.id,
      property: property.name,
      rateId: rate.id,
      rateLabel: rate.label,
      foodIncluded: rate.foodIncluded,
      billingPeriod: rate.period,
      pricePerPeriod: rate.price,
      deposit: rate.deposit,
      stayLength,
      estimatedTotal: rate.price * stayLength,
      moveIn: body.moveIn,
      status: "New enquiry",
      residentUserId: user.id,
      approvalStatus: "pending",
      assignedRoom: null,
      assignedBed: null,
      ownerNote: "",
      createdAt: new Date().toISOString()
    };
    publicData.stayRequests.unshift(requestRecord);
    const leads = await database.loadLeads(property.organizationId);
    leads.unshift({
      id: requestRecord.id,
      name: user.fullName,
      phone: user.phone,
      property: property.name,
      propertyId: property.id,
      source: "Public PG page",
      status: "New enquiry",
      moveIn: body.moveIn,
      rateId: rate.id,
      added: requestRecord.createdAt
    });
    await database.saveApplicationData(publicData, leads, property.organizationId);
    return sendJson(response, 201, { ...requestRecord, residentUserId: undefined });
  }

  if (method === "GET" && pathname === "/api/occupier/applications") {
    return sendJson(response, 200, await database.loadResidentApplications(user.id));
  }

  if (method === "GET" && pathname === "/api/stay-requests") {
    const propertyId = cleanText(url.searchParams.get("propertyId") || "", 100);
    const requests = data.stayRequests
      .filter(item => !propertyId || item.propertyId === propertyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sendJson(response, 200, requests);
  }

  const stayRequestMatch = pathname.match(/^\/api\/stay-requests\/([0-9a-f-]+)$/i);
  const stayApprovalMatch = pathname.match(/^\/api\/stay-requests\/([0-9a-f-]+)\/approval$/i);
  if (stayApprovalMatch && method === "PATCH") {
    if (user.status !== "active") return sendJson(response, 403, { error: "Owner approval is required before reviewing resident stays." });
    const body = await readBody(request);
    if (!["approve", "reject"].includes(body.decision)) return sendJson(response, 400, { error: "Choose approve or reject." });
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return sendJson(response, 400, { error: "Owner note must be 500 characters or fewer." });
    const room = cleanText(body.room, 40);
    const bed = cleanText(body.bed, 40);
    const result = await database.decideStayRequest({
      requestId: stayApprovalMatch[1],
      organizationId: user.organizationId,
      ownerId: user.id,
      stayId: randomUUID(),
      decision: body.decision,
      room,
      bed,
      note: cleanText(body.note, 500)
    });
    const leads = await database.loadLeads(user.organizationId);
    const lead = leads.find(item => item.id === stayApprovalMatch[1]);
    if (lead) lead.status = body.decision === "approve" ? "Booking" : "Lost";
    await database.saveLeads(leads, user.organizationId);
    return sendJson(response, 200, result);
  }

  if (stayRequestMatch && method === "PATCH") {
    const stayRequest = data.stayRequests.find(item => item.id === stayRequestMatch[1]);
    if (!stayRequest) return sendJson(response, 404, { error: "Stay request not found." });
    const body = await readBody(request);
    if (!LEAD_STATUSES.includes(body.status)) return sendJson(response, 400, { error: "Choose a valid stay request status." });
    if (body.status === "Booking" && stayRequest.approvalStatus !== "approved") return sendJson(response, 409, { error: "Approve the resident stay before moving it to Booking." });
    stayRequest.status = body.status;
    const leads = await database.loadLeads(user.organizationId);
    const lead = leads.find(item => item.id === stayRequest.id);
    if (lead) lead.status = body.status;
    await database.saveApplicationData(data, leads, user.organizationId);
    return sendJson(response, 200, stayRequest);
  }

  if (method === "POST" && pathname === "/api/occupier/service-requests") {
    if (!data.stay) return sendJson(response, 403, { error: "Your stay must be approved before raising service requests." });
    const body = await readBody(request);
    const category = cleanText(body.category, 60);
    const message = cleanText(body.message, 1000);
    const subject = typeof body.subject === "string" ? body.subject.trim() : category;
    const priority = body.priority || "normal";
    if (!["Maintenance", "Housekeeping", "Food & meals", "Wi-Fi", "Other"].includes(category) || !subject || subject.length > 120 || !message || typeof body.message !== "string" || body.message.trim().length > 1000) return sendJson(response, 400, { error: "Choose a valid category, add a short subject and describe the issue (maximum 1,000 characters)." });
    if (!["low", "normal", "high"].includes(priority)) return sendJson(response, 400, { error: "Choose low, normal or high priority." });
    if (body.accessPermission !== undefined && typeof body.accessPermission !== "boolean") return sendJson(response, 400, { error: "Room-entry permission must be true or false." });
    const createdAt = new Date().toISOString();
    const requestRecord = {
      id: randomUUID(),
      ticketNumber: `SR-${randomUUID().slice(0, 8).toUpperCase()}`,
      stayId: data.stay.id,
      propertyId: data.stay.propertyId,
      residentName: data.stay.resident.name,
      room: data.stay.room,
      category,
      subject,
      message,
      priority,
      accessPermission: body.accessPermission === true,
      status: "submitted",
      assignedStaffId: null,
      createdAt,
      updatedAt: createdAt,
      updates: [{
        id: randomUUID(),
        actorRole: "resident",
        actorName: data.stay.resident.name,
        fromStatus: null,
        toStatus: "submitted",
        message: "Request submitted.",
        createdAt
      }]
    };
    data.serviceRequests.unshift(requestRecord);
    await saveBusiness();
    return sendJson(response, 201, serviceRequestView(requestRecord, data));
  }

  if (method === "GET" && pathname === "/api/leads") return sendJson(response, 200, await database.loadLeads(user.organizationId));
  if (method === "POST" && pathname === "/api/leads") {
    const body = await readBody(request);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const property = getProperty(data, cleanText(body.propertyId || body.property, 100));
    if (!name || name.length > 100 || !phone || phone.length > 30 || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15 || !property) return sendJson(response, 400, { error: "Enter a valid name, phone number and property." });
    const lead = {
      id: randomUUID(),
      name,
      phone,
      property: property.name,
      propertyId: property.id,
      source: cleanText(body.source, 40) || "Manual entry",
      status: "New enquiry",
      moveIn: cleanText(body.moveIn, 30) || "Not specified",
      added: new Date().toISOString()
    };
    const leads = await database.loadLeads(user.organizationId);
    leads.unshift(lead);
    await database.saveLeads(leads, user.organizationId);
    return sendJson(response, 201, lead);
  }

  const leadMatch = pathname.match(/^\/api\/leads\/([0-9a-f-]+)$/i);
  if (method === "PATCH" && leadMatch) {
    const body = await readBody(request);
    if (!LEAD_STATUSES.includes(body.status)) return sendJson(response, 400, { error: "Choose a valid lead status." });
    const leads = await database.loadLeads(user.organizationId);
    const lead = leads.find(item => item.id === leadMatch[1]);
    if (!lead) return sendJson(response, 404, { error: "Lead not found." });
    lead.status = body.status;
    const stayRequest = data.stayRequests.find(item => item.id === lead.id);
    if (stayRequest) stayRequest.status = body.status;
    await database.saveApplicationData(data, leads, user.organizationId);
    return sendJson(response, 200, lead);
  }

  return sendJson(response, 404, { error: "API route not found." });
}

function serveStatic(request, response, url) {
  let pathname;
  try {
    pathname = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400);
    return response.end("Invalid URL path");
  }
  const filePath = path.resolve(ROOT, `.${pathname}`);
  const relativePath = path.relative(ROOT, filePath);
  const pathSegments = relativePath.split(path.sep);
  const hiddenOrPrivatePath = pathSegments.some(segment => segment.startsWith(".") || segment.toLowerCase() === "node_modules");
  if ((!filePath.startsWith(`${ROOT}${path.sep}`) && filePath !== path.join(ROOT, "index.html")) || hiddenOrPrivatePath || pathSegments[0].toLowerCase() === "data") {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  if (["server.js", "database.js", "auth.js", "package.json", "package-lock.json"].includes(path.basename(filePath).toLowerCase()) ||
      pathSegments.some(segment => segment.toLowerCase() === "migrations") || path.extname(filePath).toLowerCase() === ".sql") {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  fs.readFile(filePath, (error, contents) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500);
      return response.end(error.code === "ENOENT" ? "Not found" : "Unable to read file");
    }
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(contents);
  });
}

// Writes replace the current relational snapshot, so serialize API requests to avoid lost updates.
let apiRequestQueue = Promise.resolve();
const server = http.createServer(async (request, response) => {
  let url;
  try {
    url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  } catch {
    return sendJson(response, 400, { error: "Invalid request URL." });
  }
  if (url.pathname.startsWith("/api/")) {
    const operation = apiRequestQueue.then(() => handleApi(request, response, url));
    apiRequestQueue = operation.catch(() => {});
    try {
      await operation;
    } catch (error) {
      if (!response.headersSent) sendJson(response, error.statusCode || error.status || 500, { error: error.message || "Internal server error." });
    }
    return;
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" });
    return response.end("Method not allowed");
  }
  if (url.pathname === "/staff/activate" || url.pathname === "/password-reset") {
    serveStatic(request, response, new URL("/index.html", url.origin));
    return;
  }
  serveStatic(request, response, url);
});

database.initializeDatabase().then(async () => {
  server.listen(PORT, () => {
    console.log(`PG platform running at http://localhost:${PORT} using MySQL.`);
  });
}).catch(async error => {
  console.error(`MySQL startup failed: ${error.message}`);
  try {
    await database.closeDatabase();
  } catch (closeError) {
    console.error(`Could not close the MySQL pool: ${closeError.message}`);
  }
  process.exitCode = 1;
});
