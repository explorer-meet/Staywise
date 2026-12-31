const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const QRCode = require("qrcode");
const database = require("./database");
const auth = require("./auth");
const { generatePaymentReceiptPdf } = require("./payment-receipt");
const { generateElectricityBillPdf } = require("./electricity-bill-pdf");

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
function rateVariants(sharingTypes) {
  return [...new Set(sharingTypes)].sort((a, b) => a - b).flatMap(sharingType =>
    [false, true].flatMap(airConditioned => RATE_IDS.map(baseId => {
      const prefix = `${sharingType === 1 ? "" : `${sharingType}-`}${airConditioned ? "ac-" : ""}`;
      return {
        id: `${prefix}${baseId}`,
        sharingType,
        baseId,
        period: baseId.startsWith("day-") ? "day" : "month",
        foodIncluded: baseId.endsWith("with-food"),
        airConditioned
      };
    }))
  );
}

function propertyPricingSharingTypes(property) {
  const sharingTypes = property.roomInventoryConfigured
    ? property.sharingTypes
    : [...new Set(property.rates.map(rate => rate.sharingType))].sort((a, b) => a - b);
  return sharingTypes.filter(sharingType => sharingType !== 4);
}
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

function sendPaymentReceipt(response, detail) {
  const pdf = generatePaymentReceiptPdf(detail);
  const receiptId = String(detail.payment.transactionReference || detail.payment.id).replace(/[^a-zA-Z0-9-]/g, "");
  response.writeHead(200, {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="receipt-${receiptId}.pdf"`,
    "Content-Length": pdf.length,
    "Cache-Control": "private, no-store"
  });
  response.end(pdf);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 6 * 1024 * 1024) {
        reject(Object.assign(new Error("Request body exceeds 6 MB."), { status: 413 }));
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

function mysqlUtcDateTime(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 23).replace("T", " ");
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

function validateRatePlans(rates, sharingTypes) {
  const variants = rateVariants(sharingTypes);
  if (!variants.length) return "Add room beds in Properties before configuring sharing-wise prices.";
  if (!Array.isArray(rates) || rates.length !== variants.length) {
    return "Provide prices for all stay, meal, AC and room-sharing options.";
  }
  const ids = new Set();
  for (const rate of rates) {
    const variant = variants.find(option => option.id === rate?.id);
    if (!variant || ids.has(rate.id) || rate.sharingType !== variant.sharingType) return "Rate option identifiers are invalid or duplicated.";
    ids.add(rate.id);
    if (typeof rate.enabled !== "boolean") return `Set whether ${rate.id} is available.`;
    if (!Number.isSafeInteger(rate.price) || rate.price < 0 || rate.price > 1000000 || (rate.enabled && rate.price < 1)) return `Enter a valid price for ${rate.id} (₹1–₹10,00,000 when available).`;
    if (!Number.isSafeInteger(rate.deposit) || rate.deposit < 0 || rate.deposit > 500000) return `Enter a valid deposit for ${rate.id} (₹0–₹5,00,000).`;
    if (!Number.isInteger(rate.minimumStay) || rate.minimumStay < 1 || rate.minimumStay > 365) return `Minimum stay for ${rate.id} must be 1–365 days/months.`;
    if (rate.foodIncluded !== variant.foodIncluded) return `Food inclusion does not match ${rate.id}.`;
    if (rate.airConditioned !== variant.airConditioned) return `AC status does not match ${rate.id}.`;
    if (rate.period !== variant.period) return `Billing period does not match ${rate.id}.`;
    if (rate.enabled && rate.foodIncluded && !cleanText(rate.foodDetails, 200)) return `Describe the included meals for ${rate.id}.`;
  }
  if (ids.size !== variants.length) return "All configured sharing, stay, meal and AC options must be present.";
  if (!rates.some(rate => rate.enabled)) return "At least one rate option must be available.";
  return null;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function hashVisitorToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function visitorPassValidity(visitor) {
  const start = new Date(`${visitor.visitDate}T${visitor.expectedTime}:00`);
  const end = new Date(start.getTime() + visitor.validityMinutes * 60000);
  const checkStart = new Date(start.getTime() - 30 * 60000);
  const now = new Date();
  const reason = now < checkStart ? "This pass is not yet valid." : now > end ? "This pass is expired." : null;
  return { start, end, checkStart, now, valid: !reason, reason };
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
  const sharingTypes = propertyPricingSharingTypes(property);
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
    sharingTypes,
    rates: property.rates.filter(rate => rate.enabled && sharingTypes.includes(rate.sharingType)),
    notices: data.notices
      .filter(notice => notice.propertyId === property.id && notice.status === "published" && ["all-residents", "prospective-residents"].includes(notice.audience))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, title, body, audience, updatedAt }) => ({ id, title, body, audience, updatedAt }))
  };
}

const authAttempts = new Map();
const passwordResetAttempts = new Map();

function isAuthRateLimited(request, scope = "global") {
  const key = `${request.socket.remoteAddress || "unknown"}:${scope}`;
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
  if (pathname === "/api/auth/change-password") return null;
  if (pathname.startsWith("/api/admin/")) return "admin";
  if (pathname.startsWith("/api/occupier/")) return "resident";
  if (pathname.startsWith("/api/owner/")) return "owner";
  if (pathname.startsWith("/api/staff/")) return "staff";
  if (pathname === "/api/staff") return "owner";
  if (pathname === "/api/residents") return null;
  if (pathname === "/api/visitors" || pathname.startsWith("/api/visitors/") ||
      pathname === "/api/visitor-notifications" || pathname === "/api/visitor-blacklist") return null;
  if (pathname === "/api/resident-profiles" || pathname.startsWith("/api/resident-profiles/") ||
      pathname === "/api/resident-documents" || pathname.startsWith("/api/resident-documents/") ||
      pathname === "/api/resident-document-notifications") return null;
  if (pathname === "/api/electricity" || pathname.startsWith("/api/electricity/")) return null;
  if (pathname === "/api/dashboard-notifications") return null;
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

function dateMonthKey(value) {
  const dateOnly = String(value || "").slice(0, 10);
  return validDate(dateOnly) ? dateOnly.slice(0, 7) : dateKey(value);
}

function monthWindow(offset = 0) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return { key: dateKey(date), label: date.toLocaleDateString("en-IN", { month: "short" }) };
}

function parseDashboardFilters(url) {
  const defaultMonth = monthWindow().key;
  const month = url.searchParams.get("month") || defaultMonth;
  const yearValue = url.searchParams.get("year");
  const year = yearValue === null ? Number(month.slice(0, 4)) : Number(yearValue);
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const propertyId = url.searchParams.get("propertyId") || "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      !Number.isInteger(year) || year < 2000 || year > 2100 ||
      Number(month.slice(0, 4)) !== year ||
      (from && !validDate(from)) || (to && !validDate(to)) ||
      (from && to && from > to) || propertyId.length > 100) {
    return null;
  }
  return { month, year, from, to, propertyId };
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

function financialData(data, expenses = [], currentMonth = monthWindow().key) {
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
  const paidThisMonth = payments.filter(payment => payment.status.toLowerCase() === "paid" && dateMonthKey(payment.date) === currentMonth);
  const rentCollectedThisMonth = paidThisMonth.filter(payment => payment.type === "rent")
    .reduce((total, payment) => total + payment.amount, 0);
  const paidForCurrentRentPeriod = payment => payment.type === "rent" &&
    payment.status.toLowerCase() === "paid" &&
    (payment.billingPeriod ? payment.billingPeriod === currentMonth : dateMonthKey(payment.date) === currentMonth);
  const unpaidDue = data.stays.filter(stay =>
    stay.status === "active" &&
    dateMonthKey(stay.nextDueDate) === currentMonth &&
    !stay.paymentHistory.some(paidForCurrentRentPeriod)
  );
  const pendingPayments = payments.filter(payment => payment.status.toLowerCase() === "pending");
  const failedPayments = payments.filter(payment => payment.status.toLowerCase() === "failed");
  return {
    payments,
    expenses,
    summary: {
      totalCollected: payments.filter(payment => payment.status.toLowerCase() === "paid").reduce((total, payment) => total + payment.amount, 0),
      collectedThisMonth: paidThisMonth.reduce((total, payment) => total + payment.amount, 0),
      rentCollectedThisMonth,
      paymentCountThisMonth: paidThisMonth.length,
      depositsHeld: payments.filter(payment => payment.type === "deposit" && payment.status.toLowerCase() === "paid").reduce((total, payment) => total + payment.amount, 0),
      rentDueThisMonth: unpaidDue.reduce((total, stay) => total + stay.contractedPrice, 0),
      pendingAmount: pendingPayments.reduce((total, payment) => total + payment.amount, 0),
      pendingPaymentCount: pendingPayments.length,
      failedPaymentCount: failedPayments.length,
      successfulPaymentCount: payments.filter(payment => payment.status.toLowerCase() === "paid").length,
      expensesThisMonth: expenses.filter(expense => dateMonthKey(expense.date) === currentMonth).reduce((total, expense) => total + expense.amount, 0)
    }
  };
}

function dashboardData(data, leads, finance, filters) {
  const capacity = data.properties.reduce((total, property) => total + property.capacity, 0);
  const activeStays = data.stays.filter(stay => stay.status === "active");
  const occupied = activeStays.length;
  const availableBeds = Math.max(0, capacity - occupied);
  const activeStaff = data.staff.filter(member => member.active).length;
  const selectedMonth = filters.month;
  const selectedYear = filters.year;
  const currentMonthRent = payment => payment.type === "rent" &&
    payment.status.toLowerCase() === "paid" &&
    (payment.billingPeriod ? payment.billingPeriod === selectedMonth : dateMonthKey(payment.date) === selectedMonth);
  const rentOutstanding = stay => stay.status === "active" &&
    dateMonthKey(stay.nextDueDate) === selectedMonth &&
    !stay.paymentHistory.some(currentMonthRent);
  const outstandingRent = activeStays.filter(rentOutstanding).reduce((total, stay) => total + stay.contractedPrice, 0);
  const expensesThisMonth = finance.expenses
    .filter(expense => dateMonthKey(expense.date) === selectedMonth)
    .reduce((total, expense) => total + expense.amount, 0);
  const rentCollectedThisMonth = finance.summary.rentCollectedThisMonth;
  const netRentAfterExpenses = rentCollectedThisMonth - expensesThisMonth;
  const monthStart = `${selectedYear}-01`;
  const monthEnd = `${selectedYear}-12`;
  const rangeStart = filters.from || `${selectedYear}-01-01`;
  const rangeEnd = filters.to || `${selectedYear}-12-31`;
  const inRange = value => String(value || "").slice(0, 10) >= rangeStart && String(value || "").slice(0, 10) <= rangeEnd;
  const monthly = Array.from({ length: 12 }, (_, index) => {
    const key = `${selectedYear}-${String(index + 1).padStart(2, "0")}`;
    const payments = finance.payments.filter(payment =>
      payment.status.toLowerCase() === "paid" && String(payment.date).slice(0, 7) === key
    );
    return {
      key,
      label: new Date(Date.UTC(selectedYear, index, 15)).toLocaleDateString("en-IN", { month: "short" }),
      revenue: payments.reduce((total, payment) => total + payment.amount, 0),
      rent: payments.filter(payment => payment.type === "rent").reduce((total, payment) => total + payment.amount, 0),
      expenses: finance.expenses.filter(expense => String(expense.date).slice(0, 7) === key)
        .reduce((total, expense) => total + expense.amount, 0)
    };
  });
  const roomKeys = new Set(activeStays.map(stay => `${stay.propertyId}:${stay.room}`));
  const openRequests = data.serviceRequests.filter(ticket => !["resolved", "closed"].includes(ticket.status));
  const maintenanceAlerts = openRequests.filter(ticket => ticket.category === "Maintenance");
  const paidInRange = finance.payments.filter(payment => payment.status.toLowerCase() === "paid" && inRange(payment.date));
  const expensesInRange = finance.expenses.filter(expense => inRange(expense.date));
  const rangeRent = paidInRange.filter(payment => payment.type === "rent").reduce((total, payment) => total + payment.amount, 0);
  const rangeCollections = paidInRange.reduce((total, payment) => total + payment.amount, 0);
  const rangeExpenses = expensesInRange.reduce((total, expense) => total + expense.amount, 0);
  const today = new Date().toISOString().slice(0, 10);
  const checkInLimit = new Date(`${today}T00:00:00.000Z`);
  checkInLimit.setUTCDate(checkInLimit.getUTCDate() + 30);
  const checkInLimitDate = checkInLimit.toISOString().slice(0, 10);
  const upcomingCheckIns = activeStays
    .filter(stay => String(stay.startDate).slice(0, 10) >= today && String(stay.startDate).slice(0, 10) <= checkInLimitDate)
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)))
    .slice(0, 6)
    .map(stay => ({
      name: stay.resident.name,
      property: getProperty(data, stay.propertyId)?.name || "Property",
      room: stay.room,
      bed: stay.bed,
      date: stay.startDate
    }));
  const propertyPerformance = data.properties.map(property => {
    const propertyStays = activeStays.filter(stay => stay.propertyId === property.id);
    const propertyPayments = finance.payments.filter(payment => payment.propertyId === property.id);
    const propertyExpenses = finance.expenses.filter(expense => expense.propertyId === property.id);
    const collected = propertyPayments.filter(payment =>
      payment.type === "rent" && payment.status.toLowerCase() === "paid" &&
      String(payment.date).slice(0, 7) >= monthStart && String(payment.date).slice(0, 7) <= monthEnd
    ).reduce((total, payment) => total + payment.amount, 0);
    const expenses = propertyExpenses.filter(expense =>
      String(expense.date).slice(0, 7) >= monthStart && String(expense.date).slice(0, 7) <= monthEnd
    ).reduce((total, expense) => total + expense.amount, 0);
    return {
      id: property.id,
      name: property.name,
      totalBeds: property.capacity,
      occupiedBeds: propertyStays.length,
      availableBeds: Math.max(0, property.capacity - propertyStays.length),
      occupancy: property.capacity ? Math.round(propertyStays.length / property.capacity * 100) : 0,
      activeTenants: propertyStays.length,
      rentCollected: collected,
      expenses,
      outstandingRent: propertyStays.filter(rentOutstanding).reduce((total, stay) => total + stay.contractedPrice, 0)
    };
  });
  const tenantPayments = activeStays.map(stay => {
    const rentPayments = stay.paymentHistory.filter(payment => payment.type === "rent");
    const collected = rentPayments.filter(payment => currentMonthRent(payment))
      .reduce((total, payment) => total + payment.amount, 0);
    const latest = stay.paymentHistory[0];
    return {
      name: stay.resident.name,
      property: getProperty(data, stay.propertyId)?.name || "Property",
      room: stay.room,
      rent: stay.contractedPrice,
      collected,
      outstanding: rentOutstanding(stay) ? stay.contractedPrice : 0,
      nextDueDate: stay.nextDueDate,
      lastPaymentDate: latest?.date || null
    };
  }).sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name)).slice(0, 10);
  const recentTransactions = finance.payments.filter(payment => inRange(payment.date)).slice(0, 8);
  const currency = amount => new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0
  }).format(amount);
  const occupancyRate = capacity ? `${((occupied / capacity) * 100).toFixed(1)}%` : "0%";
  const stats = [
    { label: "Properties", value: String(data.properties.length), change: "In selected portfolio", icon: "building", tone: "blue" },
    { label: "Rooms in active stays", value: String(roomKeys.size), change: "Room inventory is not tracked", icon: "door", tone: "lavender" },
    { label: "Total beds", value: String(capacity), change: "Configured property capacity", icon: "bed", tone: "blue" },
    { label: "Occupied beds", value: String(occupied), change: `${occupancyRate} occupancy`, icon: "bed", tone: "mint" },
    { label: "Available beds", value: String(availableBeds), change: "Capacity less active stays", icon: "door", tone: "blue" },
    { label: "Active tenants", value: String(activeStays.length), change: "Current active stays", icon: "users", tone: "mint" },
    { label: "Active staff", value: String(activeStaff), change: "Assigned to your properties", icon: "users", tone: "lavender" },
    { label: "Rent collected", value: currency(rentCollectedThisMonth), change: selectedMonth, icon: "wallet", tone: "mint" },
    { label: "Outstanding rent", value: currency(outstandingRent), change: "Current due month only", icon: "wallet", tone: outstandingRent ? "peach" : "mint" },
    { label: "Expenses", value: currency(expensesThisMonth), change: selectedMonth, icon: "wallet", tone: "peach" },
    { label: "Net rent after expenses", value: currency(netRentAfterExpenses), change: "Paid rent minus recorded expenses", icon: "chart", tone: netRentAfterExpenses >= 0 ? "mint" : "peach" },
    { label: "Occupancy rate", value: occupancyRate, change: `${occupied} of ${capacity} beds`, icon: "chart", tone: "lavender" }
  ];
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
  const collection = monthly.map(period => period.rent);
  return {
    organizationName: data.organizationName,
    stats,
    collection,
    collectionLabels: monthly.map(period => period.label),
    collectionTotal: rentCollectedThisMonth,
    filters: { month: selectedMonth, year: selectedYear, from: filters.from, to: filters.to, propertyId: filters.propertyId || "" },
    summary: {
      totalProperties: data.properties.length,
      totalBeds: capacity,
      occupiedBeds: occupied,
      availableBeds,
      activeTenants: activeStays.length,
      activeStaff,
      occupancyRate,
      rentCollected: rentCollectedThisMonth,
      outstandingRent,
      expenses: expensesThisMonth,
      netRentAfterExpenses,
      rangeCollections,
      rangeRent,
      rangeExpenses,
      rangeNetRentAfterExpenses: rangeRent - rangeExpenses,
      openRequests: openRequests.length,
      maintenanceAlerts: maintenanceAlerts.length
    },
    analytics: {
      monthly,
      propertyPerformance,
      tenantPayments,
      recentTransactions,
      upcomingCheckIns,
      openRequests: openRequests.slice(0, 8).map(ticket => ({
        ...ticket,
        propertyName: getProperty(data, ticket.propertyId)?.name || "Property"
      })),
      maintenanceAlerts: maintenanceAlerts.slice(0, 8).map(ticket => ({
        ...ticket,
        propertyName: getProperty(data, ticket.propertyId)?.name || "Property"
      }))
    },
    dataCoverage: {
      roomInventory: false,
      checkoutDates: false,
      historicalOccupancy: false,
      previousRentBalances: false
    },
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
    if (!auth.sameOrigin(request)) return sendJson(response, 403, { error: "Cross-origin account requests are not allowed." });
    const body = await readBody(request);
    if (pathname === "/api/auth/login") {
      const email = auth.normalizeEmail(body.email);
      if (isAuthRateLimited(request, `login:${auth.sha256(email)}`)) {
        return sendJson(response, 429, { error: "Too many account requests. Try again in 15 minutes." });
      }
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

    if (isAuthRateLimited(request, "registration")) {
      return sendJson(response, 429, { error: "Too many account requests. Try again in 15 minutes." });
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
    if (!validPassword(body.password)) return sendJson(response, 400, { error: "Password must contain 12–128 characters." });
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
        .filter(property => property.ownerActive && !property.archived && property.active && property.published && property.capacity > property.occupied && property.rates.some(rate => rate.enabled))
        .filter(property => !city || property.city.toLowerCase().includes(city))
        .filter(property => !query || normalize(`${property.name} ${property.city} ${property.location} ${property.amenities.join(" ")}`).includes(query))
        .map(property => publicProperty(property, publicData));
      return sendJson(response, 200, properties);
    }
    const propertyMatch = pathname.match(/^\/api\/public\/properties\/([a-z0-9-]+)$/i);
    const property = getProperty(publicData, propertyMatch[1]);
    if (!property || !property.ownerActive || property.archived || !property.active || !property.published || property.capacity <= property.occupied || !property.rates.some(rate => rate.enabled)) return sendJson(response, 404, { error: "This PG is not available for public discovery." });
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
  if (role && user.role !== role) return sendJson(response, 403, { error: "Your account does not have access to this workspace." });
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
    const draftPaths = pathname === "/api/dashboard" || pathname === "/api/dashboard-notifications" || pathname === "/api/properties" || pathname === "/api/amenities" ||
      /^\/api\/properties\/[a-z0-9-]+(?:\/(?:pricing|notices|rooms(?:\/[0-9a-f-]+\/beds)?))?$/i.test(pathname) ||
      /^\/api\/properties\/[a-z0-9-]+\/(?:mess-menus|meal-skips)$/i.test(pathname) ||
      /^\/api\/property-(?:rooms|beds)\/[0-9a-f-]+$/i.test(pathname) ||
      /^\/api\/notices\/[0-9a-f-]+$/i.test(pathname);
    if (!draftPaths) return sendJson(response, 403, { error: "Your owner account is awaiting platform review. You can prepare private PG drafts until approved." });
  }

  if (user.role === "staff" && !user.staffActive) {
    await database.deleteAuthSession(session.tokenHash);
    return sendJson(response, 403, { error: "This staff account is inactive." });
  }
  const data = user.role === "admin"
    ? { properties: [], notices: [], messMenus: [], stays: [], stay: null, stayRequests: [], serviceRequests: [], staff: [] }
    : await database.loadBusiness(user.role === "resident"
      ? { residentUserId: user.id }
      : user.role === "staff"
        ? { staffUserId: user.id, organizationId: user.organizationId }
        : { organizationId: user.organizationId });
  const saveBusiness = (catalogChanges = []) => database.saveBusiness(data, user.organizationId || data.properties[0]?.organizationId, catalogChanges);

  if (method === "GET" && pathname === "/api/amenities") {
    return sendJson(response, 200, await database.listAmenityCatalog());
  }

  if (method === "GET" && pathname === "/api/dashboard") {
    const filters = parseDashboardFilters(url);
    if (!filters) return sendJson(response, 400, { error: "Choose a valid month, year and date range." });
    const properties = filters.propertyId
      ? data.properties.filter(property => String(property.id) === filters.propertyId)
      : data.properties;
    if (filters.propertyId && !properties.length) return sendJson(response, 404, { error: "Property not found in your portfolio." });
    const propertyIds = new Set(properties.map(property => property.id));
    const scopedData = filters.propertyId ? {
      ...data,
      properties,
      stays: data.stays.filter(stay => propertyIds.has(stay.propertyId)),
      stayRequests: data.stayRequests.filter(request => propertyIds.has(request.propertyId)),
      serviceRequests: data.serviceRequests.filter(ticket => propertyIds.has(ticket.propertyId)),
      notices: data.notices.filter(notice => propertyIds.has(notice.propertyId)),
      staff: data.staff.filter(member => member.propertyIds.some(id => propertyIds.has(id)))
    } : data;
    const [ownerLeads, expenses] = await Promise.all([
      database.loadLeads(user.organizationId),
      database.loadExpenses(user.organizationId)
    ]);
    const scopedLeads = filters.propertyId ? ownerLeads.filter(lead => propertyIds.has(lead.propertyId)) : ownerLeads;
    const scopedExpenses = filters.propertyId ? expenses.filter(expense => propertyIds.has(expense.propertyId)) : expenses;
    const finance = financialData(scopedData, scopedExpenses, filters.month);
    return sendJson(response, 200, dashboardData(scopedData, scopedLeads, finance, filters));
  }

  if (method === "GET" && pathname === "/api/admin/dashboard") {
    const filters = parseDashboardFilters(url);
    if (!filters || filters.from || filters.to || filters.propertyId) {
      return sendJson(response, 400, { error: "Choose a valid month and year for the platform dashboard." });
    }
    return sendJson(response, 200, await database.loadPlatformDashboard(filters));
  }
  if (method === "GET" && ["/api/admin/organizations", "/api/admin/properties"].includes(pathname)) {
    const page = Number(url.searchParams.get("page") || 1);
    const status = cleanText(url.searchParams.get("status") || "all", 30);
    const search = cleanText(url.searchParams.get("search") || "", 100);
    if (!Number.isInteger(page) || page < 1) return sendJson(response, 400, { error: "Choose a valid page number." });
    const allowedStatuses = pathname.endsWith("/organizations")
      ? ["all", "active", "pending_review", "suspended", "rejected"]
      : ["all", "active", "inactive", "archived"];
    if (!allowedStatuses.includes(status)) return sendJson(response, 400, { error: "Choose a valid status filter." });
    const filters = { page, pageSize: 10, status, search };
    const result = pathname.endsWith("/organizations")
      ? await database.listPlatformOwners(filters)
      : await database.listPlatformProperties(filters);
    return sendJson(response, 200, result);
  }
  if (method === "GET" && pathname === "/api/admin/activity") {
    const page = Number(url.searchParams.get("page") || 1);
    if (!Number.isInteger(page) || page < 1) return sendJson(response, 400, { error: "Choose a valid activity page." });
    return sendJson(response, 200, await database.listPlatformAdminActivity({ page, pageSize: 20 }));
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

  if (method === "GET" && pathname === "/api/dashboard-notifications") {
    const organizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    const [electricity, visitors, documents] = await Promise.all([
      database.listElectricityNotifications({ userId:user.id, organizationId }),
      database.listVisitorNotifications(user.id),
      database.listResidentDocumentNotifications(user.id)
    ]);
    const notifications = [
      ...electricity.map(item => ({ ...item, source:"Electricity" })),
      ...visitors.map(item => ({ id:item.id, type:item.type, message:item.message, createdAt:item.createdAt, source:"Visitors" })),
      ...documents.map(item => ({ id:item.id, type:item.type, message:item.message, createdAt:item.createdAt, source:"Documents" }))
    ].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
    return sendJson(response,200,notifications);
  }

  if (pathname.startsWith("/api/electricity")) {
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response,403,{error:"Electricity access is not available for this account."});
    const residentElectricityRoute = user.role==="resident" && (
      (method==="GET" && pathname=== "/api/electricity/bills") ||
      (method==="GET" && pathname=== "/api/electricity/disputes") ||
      (method==="GET" && pathname=== "/api/electricity/notifications") ||
      (method==="POST" && /^\/api\/electricity\/bills\/[a-z0-9-]+\/dispute$/i.test(pathname)) ||
      (method==="POST" && pathname=== "/api/electricity/disputes") ||
      (method==="POST" && /^\/api\/electricity\/disputes\/[a-z0-9-]+\/responses$/i.test(pathname)) ||
      (method==="GET" && /^\/api\/electricity\/bills\/[a-z0-9-]+\/(?:pdf|receipt\.pdf)$/i.test(pathname)) ||
      (method==="GET" && /^\/api\/electricity\/disputes\/[a-z0-9-]+\/evidence\/[a-z0-9-]+$/i.test(pathname))
    );
    if(user.role==="resident"&&!residentElectricityRoute)return sendJson(response,403,{error:"This electricity action is not available to residents."});
    const staffPropertyIds = user.role === "staff" ? data.staff.find(item => item.id === user.staffId && item.active)?.propertyIds || [] : [];
    if(method==="GET"&&pathname=== "/api/electricity/notifications"){
      const organizationId=user.role==="resident"?getProperty(data,data.stay?.propertyId)?.organizationId:user.organizationId;
      return sendJson(response,200,await database.listElectricityNotifications({userId:user.id,organizationId}));
    }
    if(method==="GET"&&pathname=== "/api/electricity/disputes"){
      const residentId=user.role==="resident"?user.residentId:"";
      const staffId=user.role==="staff"?user.staffId:"";
      const organizationId=user.role==="resident"?getProperty(data,data.stay?.propertyId)?.organizationId:user.organizationId;
      return sendJson(response,200,await database.listElectricityDisputes({organizationId,residentId,staffId,status:cleanText(url.searchParams.get("status")||"",20),staffPropertyIds}));
    }
    if(method==="POST"&&pathname=== "/api/electricity/disputes"){
      if(user.role!=="resident")return sendJson(response,403,{error:"Only residents can submit electricity disputes."});
      const body=await readBody(request),billId=cleanText(body.billId,36),category=cleanText(body.category,40),description=cleanText(body.description,3000);
      const categories=["incorrect_meter_reading","incorrect_tariff","wrong_consumption_calculation","incorrect_sharing","additional_charges"];
      if(!billId||!categories.includes(category)||!description)return sendJson(response,400,{error:"Choose a dispute category and enter a detailed description."});
      const organizationId=getProperty(data,data.stay?.propertyId)?.organizationId;
      const accessible=await database.listElectricityBills({organizationId,residentId:user.residentId});
      if(!accessible.some(b=>b.id===billId))return sendJson(response,403,{error:"Bill not found or outside your access."});
      const evidence=[];
      if(Array.isArray(body.evidence)){
        for(const item of body.evidence.slice(0,5)){
          const mime=cleanText(item.mime,100),name=cleanText(item.name,255),base64=typeof item.base64==="string"?item.base64:"";
          if(!["application/pdf","image/jpeg","image/png"].includes(mime)||!name||!base64)continue;
          const buffer=Buffer.from(base64,"base64");
          if(!buffer.length||buffer.length>5*1024*1024)return sendJson(response,400,{error:"Evidence files must be 1 byte to 5 MB."});
          const dir=path.join(__dirname,"uploads","electricity-disputes");await fs.promises.mkdir(dir,{recursive:true});
          const storedName=`${randomUUID()}${path.extname(name).toLowerCase()||(".pdf")}`,storedPath=path.join(dir,storedName);
          await fs.promises.writeFile(storedPath,buffer);
          evidence.push({originalName:name,storedPath,mimeType:mime,fileSize:buffer.length});
        }
      }
      const id=await database.createElectricityDispute({organizationId,billId,residentId:user.residentId,submittedBy:user.id,actorRole:user.role,category,description,evidence});
      return sendJson(response,201,{id,message:"Dispute submitted."});
    }
    const disputeAssignMatch=pathname.match(/^\/api\/electricity\/disputes\/([a-z0-9-]+)\/assign$/i);
    if(disputeAssignMatch&&method==="PATCH"){
      if(user.role!=="owner")return sendJson(response,403,{error:"Only owners can assign disputes."});
      const body=await readBody(request),staffId=cleanText(body.staffId,100);
      if(!staffId)return sendJson(response,400,{error:"Choose a staff member."});
      const member=data.staff.find(s=>s.id===staffId&&s.active);
      if(!member)return sendJson(response,400,{error:"Staff member not found or inactive."});
      const disputes=await database.listElectricityDisputes({organizationId:user.organizationId});
      const dispute=disputes.find(d=>d.id===disputeAssignMatch[1]);
      if(!dispute||!member.propertyIds.includes(dispute.propertyId))return sendJson(response,403,{error:"Dispute not found or staff is outside the property access."});
      await database.assignElectricityDispute({organizationId:user.organizationId,disputeId:disputeAssignMatch[1],staffId,assignedBy:user.id,actorRole:user.role});
      return sendJson(response,200,{message:"Dispute assigned."});
    }
    const disputeResponseMatch=pathname.match(/^\/api\/electricity\/disputes\/([a-z0-9-]+)\/responses$/i);
    if(disputeResponseMatch&&method==="POST"){
      const body=await readBody(request),comment=cleanText(body.comment,3000);
      if(!comment)return sendJson(response,400,{error:"Enter a response comment."});
      const organizationId=user.role==="resident"?getProperty(data,data.stay?.propertyId)?.organizationId:user.organizationId;
      const disputes=await database.listElectricityDisputes({organizationId,residentId:user.role==="resident"?user.residentId:"",staffId:user.role==="staff"?user.staffId:"",staffPropertyIds});
      const dispute=disputes.find(d=>d.id===disputeResponseMatch[1]);
      if(!dispute)return sendJson(response,403,{error:"Dispute not found or outside your access."});
      await database.respondElectricityDispute({organizationId:user.organizationId,disputeId:dispute.id,responderUserId:user.id,actorRole:user.role,comment});
      return sendJson(response,200,{message:"Response added."});
    }
    const disputeResolveMatch=pathname.match(/^\/api\/electricity\/disputes\/([a-z0-9-]+)\/resolve$/i);
    if(disputeResolveMatch&&method==="PATCH"){
      if(!["owner","staff"].includes(user.role))return sendJson(response,403,{error:"Only owners and authorized staff can resolve disputes."});
      const body=await readBody(request),status=cleanText(body.status,20),reason=cleanText(body.reason,3000),revisedAmount=Number(body.revisedAmount);
      if(!["approved","rejected","partially_approved"].includes(status)||!reason)return sendJson(response,400,{error:"Choose a valid outcome and enter a resolution reason."});
      if(status!=="rejected"&&(!Number.isFinite(revisedAmount)||revisedAmount<0))return sendJson(response,400,{error:"Enter a valid revised bill amount."});
      const disputes=await database.listElectricityDisputes({organizationId:user.organizationId,staffId:user.role==="staff"?user.staffId:"",staffPropertyIds});
      const dispute=disputes.find(d=>d.id===disputeResolveMatch[1]);
      if(!dispute)return sendJson(response,403,{error:"Dispute not found or outside your access."});
      const result=await database.resolveElectricityDispute({organizationId:user.organizationId,disputeId:dispute.id,status,reason,revisedAmount:status==="rejected"?null:revisedAmount,reviewedBy:user.id,actorRole:user.role});
      return sendJson(response,200,{...result,message:`Dispute ${status}.`});
    }
    const evidenceMatch=pathname.match(/^\/api\/electricity\/disputes\/([a-z0-9-]+)\/evidence\/([a-z0-9-]+)$/i);
    if(evidenceMatch&&method==="GET"){
      const organizationId=user.role==="resident"?getProperty(data,data.stay?.propertyId)?.organizationId:user.organizationId;
      const disputes=await database.listElectricityDisputes({organizationId,residentId:user.role==="resident"?user.residentId:"",staffId:user.role==="staff"?user.staffId:"",staffPropertyIds});
      const dispute=disputes.find(d=>d.id===evidenceMatch[1]),evidence=dispute?.evidence.find(e=>e.id===evidenceMatch[2]);
      if(!evidence)return sendJson(response,403,{error:"Evidence not found or outside your access."});
      response.writeHead(200,{"Content-Type":evidence.mimeType,"Content-Disposition":`inline; filename="${evidence.originalName.replace(/["\r\n]/g,"_")}"`,"Cache-Control":"private, no-store"});
      return response.end(await fs.promises.readFile(evidence.storedPath));
    }
    const billPdfMatch=pathname.match(/^\/api\/electricity\/bills\/([a-z0-9-]+)\/(pdf|receipt\.pdf)$/i);
    if(billPdfMatch&&method==="GET"){
      const organizationId=user.role==="resident"?getProperty(data,data.stay?.propertyId)?.organizationId:user.organizationId;
      const residentId=user.role==="resident"?user.residentId:"";
      const bills=await database.listElectricityBills({organizationId,residentId,staffPropertyIds});
      const bill=bills.find(b=>b.id===billPdfMatch[1]);
      if(!bill)return sendJson(response,403,{error:"Bill not found or outside your access."});
      const receipt=billPdfMatch[2]==="receipt.pdf";
      if(receipt&&bill.billStatus!=="paid")return sendJson(response,400,{error:"A payment receipt is available only for paid bills."});
      const pdf=generateElectricityBillPdf(bill,receipt),filename=receipt?`receipt-${bill.id}.pdf`:`electricity-bill-${bill.id}.pdf`;
      response.writeHead(200,{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="${filename}"`,"Content-Length":pdf.length,"Cache-Control":"private, no-store"});
      return response.end(pdf);
    }
    if (method==="GET" && pathname===("/api/electricity/rooms")) {
      const propertyIds = user.role==="staff" ? staffPropertyIds : data.properties.map(p=>p.id);
      const rooms = [];
      for (const propertyId of propertyIds) {
        const propertyRooms = await database.listOwnerPropertyRooms(propertyId,user.organizationId);
        rooms.push(...propertyRooms.map(room=>({ id:room.id,name:room.name,propertyId })));
      }
      return sendJson(response,200,rooms);
    }
    if (method === "GET" && pathname === "/api/electricity/meters") {
      return sendJson(response,200,await database.listElectricityMeters({ organizationId:user.organizationId,propertyId:cleanText(url.searchParams.get("propertyId") || "",100),roomId:cleanText(url.searchParams.get("roomId") || "",36),status:cleanText(url.searchParams.get("status") || "",20),meterType:cleanText(url.searchParams.get("meterType") || "",20),staffPropertyIds }));
    }
    if (method === "POST" && pathname === "/api/electricity/meters") {
      const body = await readBody(request);
      const property = getProperty(data,cleanText(body.propertyId,100));
      if (!property || (user.role === "staff" && !staffPropertyIds.includes(property.id))) return sendJson(response,403,{error:"Property not found or outside your assigned access."});
      const meterName=cleanText(body.meterName,100),serialNumber=cleanText(body.serialNumber,100),meterType=cleanText(body.meterType,20),installationDate=cleanText(body.installationDate,10);
      const status=cleanText(body.status,20)||"active";
      const initialReading=Number(body.initialReading),meterFactor=Number(body.meterFactor);
      if (!meterName || !serialNumber || !["individual","shared","common"].includes(meterType) || !["active","inactive","retired"].includes(status) || !validDate(installationDate) || !Number.isFinite(initialReading) || initialReading<0 || !Number.isFinite(meterFactor) || meterFactor<=0) return sendJson(response,400,{error:"Enter valid meter details, date, status, reading and factor."});
      const roomId=cleanText(body.roomId,36)||null;
      const rooms=await database.listOwnerPropertyRooms(property.id,user.organizationId);
      if (roomId&&!rooms.some(room=>room.id===roomId)) return sendJson(response,400,{error:"Choose a valid room for this property."});
      if (meterType==="individual"&&!roomId) return sendJson(response,400,{error:"Individual meters require a room."});
      if (meterType==="common"&&roomId) return sendJson(response,400,{error:"Common-area meters must not be assigned to a room."});
      const id=await database.createElectricityMeter({organizationId:user.organizationId,propertyId:property.id,roomId,meterName,serialNumber,meterType,status,installationDate,initialReading,meterFactor,createdBy:user.id,actorRole:user.role});
      return sendJson(response,201,{id,message:"Meter configured."});
    }
    const readingMatch=pathname.match(/^\/api\/electricity\/meters\/([a-z0-9-]+)\/readings$/i);
    if (readingMatch && method==="POST") {
      const body=await readBody(request),readingDate=cleanText(body.readingDate,10),currentReading=Number(body.currentReading),meterFactor=Number(body.meterFactor);
      const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===readingMatch[1]);
      if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      if (!validDate(readingDate)||!Number.isFinite(currentReading)||currentReading<0||!Number.isFinite(meterFactor)||meterFactor<=0) return sendJson(response,400,{error:"Enter a valid reading date, reading and factor."});
      if (readingDate > new Date().toISOString().slice(0,10)) return sendJson(response,400,{error:"Future-dated readings are not allowed."});
      const existing=await database.listElectricityReadings(readingMatch[1]);
      if (existing.some(r=>r.readingDate===readingDate)) return sendJson(response,409,{error:"A reading already exists for this meter and date."});
      const previous=Number(meter.currentReading),lower=currentReading<previous;
      const recent=existing.slice(0,5),average=recent.length?recent.reduce((sum,r)=>sum+r.consumption,0)/recent.length:0;
      const consumption=lower?0:(currentReading-previous)*meterFactor;
      const suspicious=(lower||consumption>Math.max(50,average*3))&&!body.verificationConfirmed;
      if (suspicious) return sendJson(response,409,{error:lower?"This reading is lower than the previous reading. Confirm verification to save it.":"This reading has unusually high consumption. Confirm verification to save it.",suspicious:true});
      let proofPath=null,proofMime=null,proofOriginalName=null;
      if (typeof body.proofBase64==="string" && body.proofBase64) {
        const proofMimeType=cleanText(body.proofMime,100);
        if (!["application/pdf","image/jpeg","image/png"].includes(proofMimeType)) return sendJson(response,400,{error:"Reading proof must be PDF, JPEG or PNG."});
        const proofBuffer=Buffer.from(body.proofBase64,"base64");
        if (!proofBuffer.length||proofBuffer.length>5*1024*1024) return sendJson(response,400,{error:"Reading proof must be between 1 byte and 5 MB."});
        const uploadDir=path.join(__dirname,"uploads","electricity-readings");
        await fs.promises.mkdir(uploadDir,{recursive:true});
        const originalName=cleanText(body.proofName,255)||"meter-proof";
        const storedName=`${randomUUID()}${path.extname(originalName).toLowerCase()||(".pdf")}`;
        proofPath=path.join(uploadDir,storedName);proofMime=proofMimeType;proofOriginalName=originalName;
        await fs.promises.writeFile(proofPath,proofBuffer);
      }
      const abnormalReason=lower?"Lower than previous reading":consumption>Math.max(50,average*3)?"Unusually high consumption":"";
      const result=await database.createElectricityReading({meterId:readingMatch[1],organizationId:user.organizationId,currentReading,meterFactor,readingDate,recordedBy:user.id,actorRole:user.role,verificationConfirmed:Boolean(body.verificationConfirmed),proofPath,proofMime,proofOriginalName,verificationStatus:abnormalReason?(body.verificationConfirmed?"verified":"suspicious"):"pending",suspicious:Boolean(abnormalReason),abnormalReason});
      return sendJson(response,201,result);
    }
    const replaceMatch=pathname.match(/^\/api\/electricity\/meters\/([a-z0-9-]+)\/replace$/i);
    if (replaceMatch && method==="POST") {
      const body=await readBody(request),meterName=cleanText(body.meterName,100),serialNumber=cleanText(body.serialNumber,100),effectiveDate=cleanText(body.effectiveDate,10),initialReading=Number(body.initialReading),meterFactor=Number(body.meterFactor);
      const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===replaceMatch[1]);
      if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      if (!meterName||!serialNumber||!validDate(effectiveDate)||!Number.isFinite(initialReading)||initialReading<0||!Number.isFinite(meterFactor)||meterFactor<=0) return sendJson(response,400,{error:"Enter valid replacement meter details."});
      const id=await database.replaceElectricityMeter({oldMeterId:replaceMatch[1],organizationId:user.organizationId,meterName,serialNumber,effectiveDate,initialReading,meterFactor,createdBy:user.id,actorRole:user.role});
      return sendJson(response,201,{id,message:"Meter replaced."});
    }
    if (method==="GET" && pathname===("/api/electricity/tariffs")) {
      const tariffs=await database.listElectricityTariffs(user.organizationId,cleanText(url.searchParams.get("propertyId")||"",100));
      return sendJson(response,200,user.role==="staff"?tariffs.filter(t=>staffPropertyIds.includes(t.propertyId)):tariffs);
    }
    const statusMatch=pathname.match(/^\/api\/electricity\/meters\/([a-z0-9-]+)\/status$/i);
    if (statusMatch && method==="PATCH") {
      const body=await readBody(request),status=cleanText(body.status,20),effectiveDate=cleanText(body.effectiveDate,10);
      if (!["active","inactive","retired"].includes(status)||!validDate(effectiveDate)) return sendJson(response,400,{error:"Choose a valid meter status and effective date."});
      const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===statusMatch[1]);
      if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      await database.updateElectricityMeterStatus({meterId:statusMatch[1],organizationId:user.organizationId,status,effectiveDate,actorUserId:user.id,actorRole:user.role});
      return sendJson(response,200,{status,message:"Meter status updated."});
    }
    if (method==="GET" && pathname===("/api/electricity/audit")) {
      const meterId=cleanText(url.searchParams.get("meterId")||"",36);
      if (meterId) {
        const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===meterId);
        if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      }
      return sendJson(response,200,await database.listElectricityAudit(meterId,user.organizationId));
    }
    if (method==="POST" && pathname===("/api/electricity/tariffs")) {
      const body=await readBody(request),property=getProperty(data,cleanText(body.propertyId,100)),tariffName=cleanText(body.tariffName,100),tariffType=cleanText(body.tariffType,10),effectiveFrom=cleanText(body.effectiveFrom,10),flatRate=Number(body.flatRate),fixedCharge=Number(body.fixedCharge),additionalCharge=Number(body.additionalCharge),slabs=Array.isArray(body.slabs)?body.slabs:[];
      if (!property||(user.role==="staff"&&!staffPropertyIds.includes(property.id))) return sendJson(response,403,{error:"Property not found or outside your assigned access."});
      if (!tariffName||!["flat","slab"].includes(tariffType)||!validDate(effectiveFrom)||!Number.isFinite(flatRate)||flatRate<0||!Number.isFinite(fixedCharge)||fixedCharge<0||!Number.isFinite(additionalCharge)||additionalCharge<0||(tariffType==="slab"&&(!slabs.length||slabs.some(s=>!Number.isFinite(Number(s.from))||!Number.isFinite(Number(s.rate))||Number(s.rate)<0)))) return sendJson(response,400,{error:"Enter valid tariff details and slab rates."});
      const id=await database.createElectricityTariff({organizationId:user.organizationId,propertyId:property.id,tariffName,tariffType,effectiveFrom,effectiveTo:cleanText(body.effectiveTo,10)||null,flatRate,fixedCharge,additionalCharge,slabs:slabs.map(s=>({from:Number(s.from),to:s.to===""||s.to==null?null:Number(s.to),rate:Number(s.rate)})),createdBy:user.id,actorRole:user.role});
      return sendJson(response,201,{id,message:"Tariff configured."});
    }
    if (method==="POST" && pathname===("/api/electricity/allocations")) {
      const body=await readBody(request),allocationType=cleanText(body.allocationType,20),effectiveFrom=cleanText(body.effectiveFrom,10);
      const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===cleanText(body.meterId,36));
      if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      if (!["individual","equal","percentage","custom"].includes(allocationType)||!validDate(effectiveFrom)) return sendJson(response,400,{error:"Choose a valid allocation type and effective date."});
      const id=await database.createElectricityAllocation({meterId:cleanText(body.meterId,36),stayId:cleanText(body.stayId,100),residentId:cleanText(body.residentId,100),allocationType,percentage:Number(body.percentage)||null,customAmount:Number(body.customAmount)||null,effectiveFrom,effectiveTo:cleanText(body.effectiveTo,10)||null,createdBy:user.id});
      return sendJson(response,201,{id,message:"Sharing rule saved."});
    }
    if (method==="GET" && pathname===("/api/electricity/readings")) {
      const meterId=cleanText(url.searchParams.get("meterId")||"",36);
      const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===meterId);
      if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      return sendJson(response,200,await database.listElectricityReadings(meterId));
    }
    if (method==="GET" && pathname===("/api/electricity/bills")) {
      const residentOrganizationId=user.role==="resident"?getProperty(data,data.stay?.propertyId)?.organizationId:user.organizationId;
      const residentId=user.role==="resident"?user.residentId:cleanText(url.searchParams.get("residentId")||"",100);
      const bills=await database.listElectricityBills({organizationId:residentOrganizationId,propertyId:cleanText(url.searchParams.get("propertyId")||"",100),roomId:cleanText(url.searchParams.get("roomId")||"",36),residentId,period:cleanText(url.searchParams.get("period")||"",10),status:cleanText(url.searchParams.get("status")||"",20),staffPropertyIds});
      return sendJson(response,200,bills);
    }
    const billStatusMatch=pathname.match(/^\/api\/electricity\/bills\/([a-z0-9-]+)\/status$/i);
    if (billStatusMatch && method==="PATCH") {
      if (!["owner","staff"].includes(user.role)) return sendJson(response,403,{error:"Only owners and authorized staff can manage bill status."});
      const body=await readBody(request),status=cleanText(body.status,20);
      if (!["draft","due","disputed","paid"].includes(status)) return sendJson(response,400,{error:"Choose a valid bill status."});
      const accessible=await database.listElectricityBills({organizationId:user.organizationId,staffPropertyIds});
      const bill=accessible.find(item=>item.id===billStatusMatch[1]);
      if (!bill || (user.role==="staff"&&!staffPropertyIds.includes(bill.propertyId))) return sendJson(response,403,{error:"Bill not found or outside your assigned access."});
      await database.updateElectricityBill({billId:billStatusMatch[1],organizationId:user.organizationId,status,paidAmount:Number(body.paidAmount)||0,paymentReference:cleanText(body.paymentReference,100),paymentDate:cleanText(body.paymentDate,10)||null,dueDate:cleanText(body.dueDate,10)||null,actorUserId:user.id,actorRole:user.role,details:`Bill status changed to ${status}`});
      return sendJson(response,200,{status,message:"Bill status updated."});
    }
    const billDisputeMatch=pathname.match(/^\/api\/electricity\/bills\/([a-z0-9-]+)\/dispute$/i);
    if (billDisputeMatch && method==="POST") {
      return sendJson(response,410,{error:"Use the complete dispute submission endpoint."});
    }
    const billCorrectionMatch=pathname.match(/^\/api\/electricity\/bills\/([a-z0-9-]+)\/corrections$/i);
    if (billCorrectionMatch && method==="POST") {
      if (!["owner","staff"].includes(user.role)) return sendJson(response,403,{error:"Only owners and authorized staff can request bill corrections."});
      const body=await readBody(request),correctedAmount=Number(body.correctedAmount),reason=cleanText(body.reason,1000);
      if (!Number.isFinite(correctedAmount)||correctedAmount<0||!reason) return sendJson(response,400,{error:"Enter a valid corrected amount and mandatory reason."});
      const accessible=await database.listElectricityBills({organizationId:user.organizationId,staffPropertyIds});
      const bill=accessible.find(item=>item.id===billCorrectionMatch[1]);
      if (!bill || (user.role==="staff"&&!staffPropertyIds.includes(bill.propertyId))) return sendJson(response,403,{error:"Bill not found or outside your assigned access."});
      const id=await database.createElectricityBillCorrection({organizationId:user.organizationId,originalBillId:billCorrectionMatch[1],correctedAmount,reason,requestedBy:user.id,actorRole:user.role,affectedReadingId:cleanText(body.affectedReadingId,36)||null});
      return sendJson(response,201,{id,message:"Bill correction request submitted."});
    }
    if (method==="GET" && pathname===("/api/electricity/bill-corrections")) {
      return sendJson(response,200,await database.listElectricityBillCorrections({organizationId:user.organizationId,status:cleanText(url.searchParams.get("status")||"",20),staffPropertyIds}));
    }
    const billCorrectionReviewMatch=pathname.match(/^\/api\/electricity\/bill-corrections\/([a-z0-9-]+)\/review$/i);
    if (billCorrectionReviewMatch && method==="PATCH") {
      if (!["owner","staff"].includes(user.role)) return sendJson(response,403,{error:"Only owners and authorized staff can review bill corrections."});
      const body=await readBody(request),status=cleanText(body.status,20),reviewReason=cleanText(body.reviewReason,1000);
      if (!["approved","rejected"].includes(status)||(!reviewReason&&status==="rejected")) return sendJson(response,400,{error:"Choose approved or rejected and provide a rejection reason."});
      const accessible=await database.listElectricityBillCorrections({organizationId:user.organizationId,staffPropertyIds});
      if (!accessible.some(c=>c.id===billCorrectionReviewMatch[1])) return sendJson(response,403,{error:"Bill correction not found or outside your assigned access."});
      if (status==="approved") await database.approveElectricityBillCorrection({correctionId:billCorrectionReviewMatch[1],organizationId:user.organizationId,reviewedBy:user.id,actorRole:user.role,reviewReason});
      else await database.rejectElectricityBillCorrection({correctionId:billCorrectionReviewMatch[1],organizationId:user.organizationId,reviewedBy:user.id,actorRole:user.role,reviewReason});
      return sendJson(response,200,{status,message:`Bill correction ${status}.`});
    }
    if (method==="GET" && pathname===("/api/electricity/reading-history")) {
      const history=await database.listElectricityReadingHistory({organizationId:user.organizationId,propertyId:cleanText(url.searchParams.get("propertyId")||"",100),roomId:cleanText(url.searchParams.get("roomId")||"",36),meterId:cleanText(url.searchParams.get("meterId")||"",36),readingDate:cleanText(url.searchParams.get("date")||"",10),status:cleanText(url.searchParams.get("status")||"",20),staffPropertyIds});
      return sendJson(response,200,history);
    }
    const correctionCreateMatch=pathname.match(/^\/api\/electricity\/readings\/([a-z0-9-]+)\/corrections$/i);
    if (correctionCreateMatch && method==="POST") {
      const body=await readBody(request),corrected=Number(body.correctedCurrentReading),reason=cleanText(body.reason,1000);
      if (!Number.isFinite(corrected)||corrected<0||!reason) return sendJson(response,400,{error:"Enter a valid corrected reading and mandatory reason."});
      const reading=await database.getElectricityReading(correctionCreateMatch[1],user.organizationId);
      if (!reading || (user.role==="staff"&&!staffPropertyIds.includes(reading.propertyId))) return sendJson(response,403,{error:"Reading not found or outside your assigned access."});
      const id=await database.createElectricityCorrection({organizationId:user.organizationId,originalReadingId:reading.id,correctedCurrentReading:corrected,reason,requestedBy:user.id,actorRole:user.role});
      return sendJson(response,201,{id,message:"Correction request submitted."});
    }
    if (method==="GET" && pathname===("/api/electricity/corrections")) {
      return sendJson(response,200,await database.listElectricityCorrections({organizationId:user.organizationId,meterId:cleanText(url.searchParams.get("meterId")||"",36),status:cleanText(url.searchParams.get("status")||"",20),propertyId:cleanText(url.searchParams.get("propertyId")||"",100),roomId:cleanText(url.searchParams.get("roomId")||"",36),readingDate:cleanText(url.searchParams.get("date")||"",10),staffPropertyIds}));
    }
    const correctionReviewMatch=pathname.match(/^\/api\/electricity\/corrections\/([a-z0-9-]+)\/review$/i);
    if (correctionReviewMatch && method==="PATCH") {
      const body=await readBody(request),status=cleanText(body.status,20),reviewReason=cleanText(body.reviewReason,1000);
      if (!["approved","rejected"].includes(status)||(!reviewReason&&status==="rejected")) return sendJson(response,400,{error:"Choose approved or rejected and provide a rejection reason."});
      const accessibleCorrections=await database.listElectricityCorrections({organizationId:user.organizationId,staffPropertyIds});
      if (!accessibleCorrections.some(c=>c.id===correctionReviewMatch[1])) return sendJson(response,403,{error:"Correction request not found or outside your assigned access."});
      if (status==="approved") await database.approveElectricityCorrection({correctionId:correctionReviewMatch[1],organizationId:user.organizationId,reviewedBy:user.id,actorRole:user.role,reviewReason});
      else await database.rejectElectricityCorrection({correctionId:correctionReviewMatch[1],organizationId:user.organizationId,reviewedBy:user.id,actorRole:user.role,reviewReason});
      return sendJson(response,200,{status,message:`Correction ${status}.`});
    }
    const proofMatch=pathname.match(/^\/api\/electricity\/readings\/([a-z0-9-]+)\/proof$/i);
    if (proofMatch && method==="GET") {
      const reading=await database.getElectricityReading(proofMatch[1],user.organizationId);
      if (!reading||!reading.proofPath) return sendJson(response,404,{error:"Reading proof not found."});
      if (user.role==="staff"&&!staffPropertyIds.includes(reading.propertyId)) return sendJson(response,403,{error:"Reading proof is outside your assigned access."});
      response.writeHead(200,{"Content-Type":reading.proofMime||"application/octet-stream","Content-Disposition":`inline; filename="${(reading.proofOriginalName||"meter-proof").replace(/["\r\n]/g,"_")}"`,"Cache-Control":"private, no-store"});
      fs.createReadStream(reading.proofPath).on("error",()=>sendJson(response,404,{error:"Stored reading proof could not be read."})).pipe(response);
      return;
    }
    const verifyReadingMatch=pathname.match(/^\/api\/electricity\/readings\/([a-z0-9-]+)\/verify$/i);
    if (verifyReadingMatch && method==="PATCH") {
      const body=await readBody(request),status=cleanText(body.status,20),reason=cleanText(body.reason,500);
      if (!["verified","rejected"].includes(status)||(!reason&&status==="rejected")) return sendJson(response,400,{error:"Choose verified or rejected and provide a rejection reason."});
      const reading=await database.getElectricityReading(verifyReadingMatch[1],user.organizationId);
      if (!reading || (user.role==="staff"&&!staffPropertyIds.includes(reading.propertyId))) return sendJson(response,403,{error:"Reading not found or outside your assigned access."});
      await database.verifyElectricityReading({readingId:reading.id,status,reason,verifiedBy:user.id,actorRole:user.role});
      return sendJson(response,200,{status,message:`Reading ${status}.`});
    }
    if (method==="POST" && pathname===("/api/electricity/billing")) {
      const body=await readBody(request),meterId=cleanText(body.meterId,36),tariffId=cleanText(body.tariffId,36),stayId=cleanText(body.stayId,100),residentId=cleanText(body.residentId,100),period=cleanText(body.period,10);
      const meter=(await database.listElectricityMeters({organizationId:user.organizationId,staffPropertyIds})).find(item=>item.id===meterId);
      if (!meter || (user.role==="staff"&&!staffPropertyIds.includes(meter.propertyId))) return sendJson(response,403,{error:"Meter not found or outside your assigned access."});
      if (!meterId||!tariffId||!stayId||!residentId||!validDate(period)) return sendJson(response,400,{error:"Choose meter, tariff, resident and billing period."});
      const readings=await database.listElectricityReadings(meterId),latest=readings[0]||{previousReading:meter.currentReading,currentReading:meter.currentReading,meterFactor:meter.meterFactor,consumption:0},tariffs=await database.listElectricityTariffs(user.organizationId),tariff=tariffs.find(t=>t.id===tariffId);
      if (!tariff) return sendJson(response,404,{error:"Tariff not found."});
      if (tariff.propertyId!==meter.propertyId || (user.role==="staff"&&!staffPropertyIds.includes(tariff.propertyId))) return sendJson(response,403,{error:"Tariff does not belong to this meter property."});
      let charge=0;
      if (tariff.tariffType==="flat") charge=latest.consumption*tariff.flatRate;
      else { let remaining=latest.consumption,previous=0; for(const slab of tariff.slabs){const upper=slab.to===null?Infinity:slab.to,units=Math.max(0,Math.min(remaining,upper-previous));charge+=units*slab.rate;remaining-=units;previous=upper;if(remaining<=0)break;} }
      const allocations=await database.listElectricityAllocations(meterId),allocation=allocations.find(a=>a.stayId===stayId&&a.residentId===residentId),allocationType=allocation?.allocationType||"individual";
      let allocationPercentage=100;
      if (allocationType==="percentage") allocationPercentage=Number(allocation.percentage||0);
      if (allocationType==="equal") allocationPercentage=100/Math.max(1,allocations.filter(a=>a.effectiveTo===null).length);
      const fixedCharge=tariff.fixedCharge*allocationPercentage/100,additionalCharge=tariff.additionalCharge*allocationPercentage/100;
      const chargeAmount=allocationType==="custom" ? Number(allocation?.customAmount||0) : charge*allocationPercentage/100+fixedCharge+additionalCharge;
      const snapshot={tariffType:tariff.tariffType,flatRate:tariff.flatRate,slabs:tariff.slabs,fixedCharge:tariff.fixedCharge,additionalCharge:tariff.additionalCharge};
      const dueDate=new Date(`${period}T00:00:00Z`);dueDate.setUTCDate(dueDate.getUTCDate()+10);
      const id=await database.createElectricityBillingSnapshot({organizationId:user.organizationId,propertyId:tariff.propertyId,meterId,stayId,residentId,tariffId,billingPeriod:period,previousReading:latest.previousReading,currentReading:latest.currentReading,meterFactor:latest.meterFactor,consumption:latest.consumption,allocationType,allocationPercentage,tariffSnapshot:snapshot,fixedCharge,additionalCharge,chargeAmount,billStatus:"due",dueDate:dueDate.toISOString().slice(0,10),createdBy:user.id});
      await database.createElectricityBillNotification({organizationId:user.organizationId,residentId,billId:id,message:`A new electricity bill is available for ${period}.`});
      return sendJson(response,201,{id,chargeAmount,consumption:latest.consumption,allocationType,allocationPercentage});
    }
    return sendJson(response,404,{error:"Electricity API route not found."});
  }

  if (method === "GET" && pathname === "/api/resident-profiles") {
    const propertyId = cleanText(url.searchParams.get("propertyId") || "", 100);
    let residentUserId = null;
    let staffPropertyIds = [];
    if (user.role === "resident") residentUserId = user.id;
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member) return sendJson(response, 403, { error: "Your staff profile is inactive." });
      staffPropertyIds = member.propertyIds;
    }
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "Resident profiles are not available to this account." });
    const profiles = await database.listResidentProfiles({ organizationId:user.organizationId, residentUserId, propertyId, staffPropertyIds });
    return sendJson(response, 200, profiles);
  }

  const residentProfileMatch = pathname.match(/^\/api\/resident-profiles\/([a-z0-9-]+)$/i);
  if (residentProfileMatch) {
    const profile = await database.getResidentProfile(residentProfileMatch[1], user.organizationId);
    if (!profile) return sendJson(response, 404, { error: "Resident profile not found." });
    if (user.role === "resident" && profile.residentId !== user.residentId) return sendJson(response, 403, { error: "You can only manage your own profile." });
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member?.propertyIds.includes(profile.propertyId)) return sendJson(response, 403, { error: "This resident is outside your assigned property access." });
    }

    const residentProfileAuditMatch = pathname.match(/^\/api\/resident-profiles\/([a-z0-9-]+)\/audit$/i);
    if (method === "GET" && residentProfileAuditMatch) {
      if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "Profile audit history is not available." });
      const profile = await database.getResidentProfile(residentProfileAuditMatch[1], user.organizationId);
      if (!profile) return sendJson(response, 404, { error: "Resident profile not found." });
      if (user.role === "resident" && profile.residentId !== user.residentId) return sendJson(response, 403, { error: "You can only view your own profile history." });
      if (user.role === "staff") {
        const member = data.staff.find(item => item.id === user.staffId && item.active);
        if (!member?.propertyIds.includes(profile.propertyId)) return sendJson(response, 403, { error: "This resident is outside your assigned property access." });
      }
      return sendJson(response, 200, await database.listResidentAudit(profile.residentId, user.organizationId));
    }
    if (method === "GET") return sendJson(response, 200, profile);
    if (method === "PUT") {
      if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "You cannot update this profile." });
      const body = await readBody(request);
      const fields = ["contactPhone","email","emergencyName","emergencyPhone","emergencyRelation","occupation","employer","guarantorName","guarantorPhone","guarantorRelation","guarantorAddress","preferredLanguage","address"];
      const input = {};
      for (const field of fields) input[field] = cleanText(body[field], field === "address" || field === "guarantorAddress" ? 500 : field === "email" ? 254 : 150);
      if (input.email && !validEmail(input.email)) return sendJson(response, 400, { error: "Enter a valid email address." });
      await database.saveResidentProfile({ residentId:profile.residentId, ...input, actorUserId:user.id, actorRole:user.role });
      return sendJson(response, 200, await database.getResidentProfile(profile.residentId, user.organizationId));
    }
  }

  if (method === "GET" && pathname === "/api/resident-documents") {
    const propertyId = cleanText(url.searchParams.get("propertyId") || "", 100);
    const residentId = cleanText(url.searchParams.get("residentId") || "", 100);
    const status = cleanText(url.searchParams.get("status") || "", 20);
    let staffPropertyIds = [];
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member) return sendJson(response, 403, { error: "Your staff profile is inactive." });
      staffPropertyIds = member.propertyIds;
    }
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "Resident documents are not available to this account." });
    const ownResidentId = user.role === "resident" ? user.residentId : null;
    if (user.role === "resident" && !ownResidentId) return sendJson(response, 200, []);
    const residentOrganizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    const documents = await database.listResidentDocuments({
      organizationId:residentOrganizationId,
      residentId:user.role === "resident" ? ownResidentId : residentId,
      propertyId,
      status,
      staffPropertyIds
    });
    return sendJson(response, 200, documents);
  }

  if (method === "GET" && pathname === "/api/resident-document-notifications") {
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error:"Document notifications are not available." });
    const notificationOrganizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    await database.createExpiryResidentNotifications({ userId:user.id, role:user.role, organizationId:notificationOrganizationId });
    return sendJson(response, 200, await database.listResidentDocumentNotifications(user.id));
  }

  if (method === "POST" && pathname === "/api/resident-documents") {
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "You cannot upload resident documents." });
    const body = await readBody(request);
    const residentId = cleanText(body.residentId, 100);
    const stayId = cleanText(body.stayId, 100);
    const stay = data.stays.find(item => item.id === stayId && item.status === "active");
    if (!stay || stay.resident.id !== residentId) return sendJson(response, 404, { error: "The resident stay was not found." });
    if (user.role === "resident" && stay.resident.id !== user.residentId) return sendJson(response, 403, { error: "You can only upload documents for your own stay." });
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member?.propertyIds.includes(stay.propertyId)) return sendJson(response, 403, { error: "This resident is outside your assigned property access." });
    }
    const allowedTypes = ["identity_proof","address_proof","rental_agreement","guarantor_document"];
    const documentType = cleanText(body.documentType, 30);
    const title = cleanText(body.title, 150);
    const originalName = cleanText(body.fileName, 255);
    const mimeType = cleanText(body.mimeType, 100);
    const base64 = typeof body.base64 === "string" ? body.base64 : "";
    const allowedMime = ["application/pdf","image/jpeg","image/png"];
    if (!allowedTypes.includes(documentType) || !title || !originalName || !allowedMime.includes(mimeType) || !base64) return sendJson(response, 400, { error: "Choose a supported document type and PDF/JPEG/PNG file." });
    let buffer;
    try { buffer = Buffer.from(base64, "base64"); } catch { return sendJson(response, 400, { error: "The uploaded file is invalid." }); }
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) return sendJson(response, 400, { error: "Document files must be between 1 byte and 5 MB." });
    const uploadDir = path.join(__dirname, "uploads", "resident-documents");
    await fs.promises.mkdir(uploadDir, { recursive:true });
    const storedName = `${randomUUID()}${path.extname(originalName).toLowerCase() || (mimeType === "application/pdf" ? ".pdf" : mimeType === "image/png" ? ".png" : ".jpg")}`;
    const filePath = path.join(uploadDir, storedName);
    await fs.promises.writeFile(filePath, buffer);
    const expiryDate = cleanText(body.expiryDate, 10);
    if (expiryDate && !validDate(expiryDate)) {
      await fs.promises.unlink(filePath).catch(() => {});
      return sendJson(response, 400, { error: "Choose a valid expiry date." });
    }
    const documentOrganizationId = user.role === "resident"
      ? getProperty(data, stay.propertyId)?.organizationId
      : user.organizationId;
    const replaceDocumentId = cleanText(body.replaceDocumentId, 36);
    if (replaceDocumentId) {
      const existing = await database.getResidentDocument(replaceDocumentId, documentOrganizationId);
      if (!existing || existing.residentId !== residentId || existing.propertyId !== stay.propertyId) {
        await fs.promises.unlink(filePath).catch(() => {});
        return sendJson(response, 404, { error:"The document to replace was not found." });
      }
      const oldPath = await database.deleteResidentDocument({ id:existing.id, organizationId:documentOrganizationId, actorUserId:user.id, actorRole:user.role });
      await fs.promises.unlink(oldPath).catch(() => {});
    }
    const id = await database.createResidentDocument({
      organizationId:documentOrganizationId,propertyId:stay.propertyId,stayId,residentId,
      documentType,title,originalName,storedName,mimeType,fileSize:buffer.length,filePath,expiryDate:expiryDate || null,
      uploadedBy:user.id,actorRole:user.role
    });
    return sendJson(response, 201, { id, status:"pending", message:"Document uploaded for verification." });
  }

  const residentDocumentMatch = pathname.match(/^\/api\/resident-documents\/([a-z0-9-]+)$/i);
  const residentDocumentDownloadMatch = pathname.match(/^\/api\/resident-documents\/([a-z0-9-]+)\/download$/i);
  const residentDocumentVerifyMatch = pathname.match(/^\/api\/resident-documents\/([a-z0-9-]+)\/verify$/i);
  if (method === "GET" && residentDocumentDownloadMatch) {
    const documentOrganizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    const document = await database.getResidentDocument(residentDocumentDownloadMatch[1], documentOrganizationId);
    if (!document) return sendJson(response, 404, { error: "Document not found." });
    if (user.role === "resident" && document.residentId !== user.residentId) return sendJson(response, 403, { error: "You can only download your own documents." });
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member?.propertyIds.includes(document.propertyId)) return sendJson(response, 403, { error: "This document is outside your assigned property access." });
    }
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "You cannot download this document." });
    response.writeHead(200, { "Content-Type":document.mimeType, "Content-Disposition":`inline; filename="${document.originalName.replace(/["\r\n]/g,"_")}"`, "Cache-Control":"private, no-store" });
    fs.createReadStream(document.filePath).on("error", () => sendJson(response, 404, { error:"Stored document could not be read." })).pipe(response);
    return;
  }
  if (method === "PATCH" && residentDocumentVerifyMatch) {
    if (!["owner","staff"].includes(user.role)) return sendJson(response, 403, { error: "Only owners and authorized staff can verify documents." });
    const document = await database.getResidentDocument(residentDocumentVerifyMatch[1], user.organizationId);
    if (!document) return sendJson(response, 404, { error: "Document not found." });
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member?.propertyIds.includes(document.propertyId)) return sendJson(response, 403, { error: "This document is outside your assigned property access." });
    }
    const body = await readBody(request);
    const status = cleanText(body.status, 20);
    const reason = cleanText(body.reason, 500);
    if (!["approved","rejected","expired"].includes(status) || (status === "rejected" && !reason)) return sendJson(response, 400, { error: "Choose approved, rejected or expired and provide a rejection reason when rejected." });
    await database.verifyResidentDocument({ id:document.id, organizationId:user.organizationId, status, reason, actorUserId:user.id, actorRole:user.role });
    return sendJson(response, 200, { status, message:`Document ${status}.` });
  }
  if (method === "DELETE" && residentDocumentMatch) {
    const documentOrganizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    const document = await database.getResidentDocument(residentDocumentMatch[1], documentOrganizationId);
    if (!document) return sendJson(response, 404, { error: "Document not found." });
    if (user.role === "resident" && document.residentId !== user.residentId) return sendJson(response, 403, { error: "You can only delete your own documents." });
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member?.propertyIds.includes(document.propertyId)) return sendJson(response, 403, { error: "This document is outside your assigned property access." });
    }
    if (!["owner","staff","resident"].includes(user.role)) return sendJson(response, 403, { error: "You cannot delete this document." });
    const filePath = await database.deleteResidentDocument({ id:document.id, organizationId:documentOrganizationId, actorUserId:user.id, actorRole:user.role });
    await fs.promises.unlink(filePath).catch(() => {});
    return sendJson(response, 200, { deleted:true });
  }

  if (method === "GET" && pathname === "/api/visitors") {
    const propertyId = cleanText(url.searchParams.get("propertyId") || "", 100);
    const date = cleanText(url.searchParams.get("date") || "", 10);
    const status = cleanText(url.searchParams.get("status") || "", 30);
    const search = cleanText(url.searchParams.get("search") || "", 100);
    const allowedStatuses = ["pending","approved","rejected","checked_in","checked_out"];
    if (status && !allowedStatuses.includes(status)) return sendJson(response, 400, { error: "Choose a valid visitor status." });
    if (date && !validDate(date)) return sendJson(response, 400, { error: "Choose a valid visitor date." });
    let residentId = null;
    let staffPropertyIds = [];
    if (user.role === "resident") {
      residentId = data.stays.find(stay => stay.status === "active")?.resident.id || null;
      if (!residentId) return sendJson(response, 200, []);
    }
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member) return sendJson(response, 403, { error: "Your staff profile is inactive." });
      staffPropertyIds = member.propertyIds;
    }
    if (user.role === "admin") return sendJson(response, 403, { error: "Platform admins cannot manage visitor requests." });
    const organizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    if (!organizationId) return sendJson(response, 400, { error: "The active stay property organization could not be resolved." });
    const visitors = await database.listVisitors({
      organizationId,
      propertyId,
      status,
      search,
      date,
      residentId,
      staffPropertyIds
    });
    return sendJson(response, 200, visitors);
  }

  if (method === "POST" && pathname === "/api/visitors") {
    if (!["resident","staff"].includes(user.role)) return sendJson(response, 403, { error: "Only residents and authorized staff can register visitors." });
    const body = await readBody(request);
    const stayId = cleanText(body.stayId, 100);
    const stay = data.stays.find(item => item.id === stayId && item.status === "active");
    if (!stay) return sendJson(response, 404, { error: "The resident stay was not found or is no longer active." });
    if (user.role === "resident" && stay.resident.id !== data.stays.find(item => item.status === "active")?.resident.id) {
      return sendJson(response, 403, { error: "You can only register visitors for your own active stay." });
    }
    if (user.role === "staff") {
      const member = data.staff.find(item => item.id === user.staffId && item.active);
      if (!member?.propertyIds.includes(stay.propertyId)) return sendJson(response, 403, { error: "This stay is outside your assigned property access." });
    }
    const visitorName = cleanText(body.visitorName, 100);
    const phone = cleanText(body.phone, 30);
    const purpose = cleanText(body.purpose, 500);
    const visitDate = cleanText(body.visitDate, 10);
    const expectedTime = cleanText(body.expectedTime, 5);
    if (!visitorName || !phone || !purpose || !validDate(visitDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(expectedTime)) {
      return sendJson(response, 400, { error: "Enter visitor name, phone, purpose, a valid visit date and expected time." });
    }
    const policy = await database.getVisitorPolicy(stay.propertyId);
    if (expectedTime < policy.visitingStart || expectedTime > policy.visitingEnd) return sendJson(response, 400, { error: `Visiting hours for this property are ${policy.visitingStart}–${policy.visitingEnd}.` });
    if (policy.requirePhotoId && (!cleanText(body.photoIdType, 60) || !cleanText(body.photoIdNumber, 100))) return sendJson(response, 400, { error: "Photo ID type and number are required by this property." });
    const organizationId = getProperty(data, stay.propertyId)?.organizationId || user.organizationId;
    if (!organizationId) return sendJson(response, 400, { error: "The active stay property organization could not be resolved." });
    const id = await database.createVisitor({
      organizationId,
      propertyId: stay.propertyId,
      stayId,
      residentId: stay.resident.id,
      room: stay.room,
      visitorName,
      phone,
      photoIdType: cleanText(body.photoIdType, 60),
      photoIdNumber: cleanText(body.photoIdNumber, 100),
      vehicleDetails: cleanText(body.vehicleDetails, 100),
      purpose,
      visitDate,
      expectedTime,
      validityMinutes: policy.maxDurationMinutes,
      registeredByUserId: user.id,
      actorRole: user.role
    });
    return sendJson(response, 201, { id, status:"pending", message:"Visitor request submitted." });
  }

  const visitorDecisionMatch = pathname.match(/^\/api\/visitors\/([a-z0-9-]+)\/decision$/i);
  if (method === "PATCH" && visitorDecisionMatch) {
    if (!["owner","staff"].includes(user.role)) return sendJson(response, 403, { error: "Only owners and authorized staff can decide visitor requests." });
    const body = await readBody(request);
    const decision = cleanText(body.decision, 10);
    if (!["approved","rejected"].includes(decision)) return sendJson(response, 400, { error: "Choose approved or rejected." });
    const reason = cleanText(body.reason, 500);
    if (decision === "rejected" && !reason) return sendJson(response, 400, { error: "A rejection reason is required." });
    const staffPropertyIds = user.role === "staff"
      ? data.staff.find(item => item.id === user.staffId && item.active)?.propertyIds || []
      : [];
    const accessibleVisitors = await database.listVisitors({
      organizationId:user.organizationId,
      staffPropertyIds:user.role==="staff"?staffPropertyIds:[]
    });
    if (!accessibleVisitors.some(item => item.id === visitorDecisionMatch[1])) {
      return sendJson(response,403,{error:"Visitor request not found or outside your assigned property access."});
    }
    const token = decision === "approved" ? randomBytes(24).toString("base64url") : null;
    const tokenHash = token ? hashVisitorToken(token) : null;
    const issuedAt = decision === "approved" ? mysqlUtcDateTime() : null;
    await database.decideVisitor({ id:visitorDecisionMatch[1], organizationId:user.organizationId, decision, actorUserId:user.id, actorRole:user.role, reason, tokenHash, passIssuedAt:issuedAt });
    let visitor = null, qrDataUrl = null;
    if (decision === "approved") {
      visitor = await database.verifyVisitorPass(tokenHash);
      qrDataUrl = await QRCode.toDataURL(JSON.stringify({ token, visitorId:visitor.id, propertyId:visitor.propertyId, visitDate:visitor.visitDate, expectedTime:visitor.expectedTime }));
    }
    return sendJson(response, 200, { decision, passToken:token, qrDataUrl });
  }

  const visitorPassMatch = pathname.match(/^\/api\/visitors\/([a-z0-9-]+)\/pass$/i);
  if (method === "GET" && visitorPassMatch) {
    if (!["owner","resident"].includes(user.role)) return sendJson(response, 403, { error: "Approved visitor passes are available to owners and the linked resident." });
    const organizationId = user.role === "resident"
      ? getProperty(data, data.stay?.propertyId)?.organizationId
      : user.organizationId;
    if (!organizationId) return sendJson(response,400,{error:"The active stay property organization could not be resolved."});
    const visitors = await database.listVisitors({ organizationId });
    const visitor = visitors.find(item => item.id === visitorPassMatch[1]);
    if (!visitor) return sendJson(response, 404, { error: "Visitor request not found." });
    if (user.role === "resident") {
      const residentId = data.stays.find(stay => stay.status === "active")?.resident.id;
      if (visitor.residentId !== residentId) return sendJson(response, 403, { error: "This pass belongs to another resident." });
    }
    if (visitor.status !== "approved") return sendJson(response, 409, { error: "A QR pass is available only for approved requests." });
    const token = randomBytes(24).toString("base64url");
    const issuedAt = mysqlUtcDateTime();
    await database.issueVisitorPass({ id:visitor.id, organizationId, tokenHash:hashVisitorToken(token), passIssuedAt:issuedAt });
    const qrDataUrl = await QRCode.toDataURL(JSON.stringify({ token, visitorId:visitor.id, propertyId:visitor.propertyId, visitDate:visitor.visitDate, expectedTime:visitor.expectedTime }));
    return sendJson(response, 200, { passToken:token, qrDataUrl, visitor });
  }

  if (method === "POST" && pathname === "/api/visitors/verify") {
    if (user.role !== "staff") return sendJson(response, 403, { error: "Only staff can verify visitor passes." });
    const body = await readBody(request);
    let payload;
    try { payload = JSON.parse(cleanText(body.payload, 2000)); } catch { payload = { token:cleanText(body.payload || body.token, 100) }; }
    const token = cleanText(payload.token || body.token, 100);
    if (!token) return sendJson(response, 400, { error: "A QR pass token is required." });
    const visitor = await database.verifyVisitorPass(hashVisitorToken(token));
    if (!visitor) return sendJson(response, 404, { error: "Invalid visitor pass." });
    if (visitor.status === "rejected") return sendJson(response, 409, { error: "This visitor request was rejected." });
    if (visitor.status === "checked_out") return sendJson(response, 409, { error: "This pass has already been used and checked out." });
    if (!["approved","checked_in"].includes(visitor.status)) return sendJson(response, 409, { error: "This pass is not approved." });
    const member = data.staff.find(item => item.id === user.staffId && item.active);
    if (!member?.propertyIds.includes(visitor.propertyId)) return sendJson(response, 403, { error: "This pass belongs to a property outside your access." });
    return sendJson(response, 200, visitor);
  }

  const visitorEntryMatch = pathname.match(/^\/api\/visitors\/([a-z0-9-]+)\/(check-in|check-out)$/i);
  if (method === "POST" && visitorEntryMatch) {
    if (user.role !== "staff") return sendJson(response, 403, { error: "Only staff can record visitor entry and exit." });
    const body = await readBody(request);
    let payload;
    try { payload = JSON.parse(cleanText(body.payload, 2000)); } catch { payload = { token:cleanText(body.payload || body.token, 100) }; }
    const token = cleanText(payload.token || body.token, 100);
    if (!token) return sendJson(response, 400, { error: "A QR pass token is required." });
    const visitor = await database.verifyVisitorPass(hashVisitorToken(token));
    if (!visitor) return sendJson(response, 404, { error: "Visitor pass not found." });
    if (visitor.id !== visitorEntryMatch[1]) return sendJson(response, 409, { error: "The scanned pass does not match this visitor request." });
    if (visitorEntryMatch[2] === "check-in") {
      const validity = visitorPassValidity(visitor);
      if (!validity.valid) {
        return sendJson(response, 409, {
          error: validity.reason === "This pass is not yet valid."
            ? "Check-in opens 30 minutes before the expected visit time."
            : validity.reason
        });
      }
    }
    const member = data.staff.find(item => item.id === user.staffId && item.active);
    if (!member?.propertyIds.includes(visitor.propertyId)) return sendJson(response, 403, { error: "This visitor belongs to a property outside your access." });
    await database.updateVisitorEntry({ id:visitorEntryMatch[1], organizationId:user.organizationId, action:visitorEntryMatch[2].replace("-", "_"), actorUserId:user.id, actorRole:user.role, details:`Visitor ${visitorEntryMatch[2].replace("-", " ")}` });
    return sendJson(response, 200, { status:visitorEntryMatch[2] === "check-in" ? "checked_in" : "checked_out" });
  }

  if (method === "GET" && pathname === "/api/visitor-notifications") {
    if (user.role === "staff") await database.createOverdueVisitorNotifications(user.id);
    return sendJson(response, 200, await database.listVisitorNotifications(user.id));
  }

  const visitorAuditMatch = pathname.match(/^\/api\/visitors\/([a-z0-9-]+)\/audit$/i);
  if (method === "GET" && visitorAuditMatch) {
    if (!["owner","staff"].includes(user.role)) return sendJson(response, 403, { error: "Visitor audit logs are available to owners and staff." });
    return sendJson(response, 200, await database.listVisitorAudit(visitorAuditMatch[1], user.organizationId));
  }

  if (method === "GET" && pathname === "/api/visitor-blacklist") {
    if (user.role !== "owner") return sendJson(response, 403, { error: "Only owners can view the visitor blacklist." });
    return sendJson(response, 200, await database.listVisitorBlacklist(user.organizationId));
  }
  if (method === "POST" && pathname === "/api/visitor-blacklist") {
    if (user.role !== "owner") return sendJson(response, 403, { error: "Only owners can blacklist visitors." });
    const body = await readBody(request);
    const visitorName = cleanText(body.visitorName, 100);
    const phone = cleanText(body.phone, 30);
    const reason = cleanText(body.reason, 500);
    if (!visitorName || !phone || !reason) return sendJson(response, 400, { error: "Visitor name, phone and blacklist reason are required." });
    await database.addVisitorBlacklist({ organizationId:user.organizationId, visitorName, phone, reason, actorUserId:user.id });
    return sendJson(response, 201, { message:"Visitor added to blacklist." });
  }

  const visitorPolicyMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/visitor-policy$/i);
  if (visitorPolicyMatch) {
    const property = getProperty(data, visitorPolicyMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") return sendJson(response, 200, await database.getVisitorPolicy(property.id));
    if (method === "PUT") {
      if (user.role !== "owner") return sendJson(response, 403, { error: "Only owners can configure visitor policies." });
      const body = await readBody(request);
      const visitingStart = cleanText(body.visitingStart, 5);
      const visitingEnd = cleanText(body.visitingEnd, 5);
      const maxDurationMinutes = Number(body.maxDurationMinutes);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(visitingStart) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(visitingEnd) || visitingStart >= visitingEnd ||
          !Number.isInteger(maxDurationMinutes) || maxDurationMinutes < 30 || maxDurationMinutes > 1440) {
        return sendJson(response, 400, { error: "Enter valid visiting hours and a duration between 30 and 1,440 minutes." });
      }
      await database.saveVisitorPolicy({ propertyId:property.id, visitingStart, visitingEnd, maxDurationMinutes, requirePhotoId:Boolean(body.requirePhotoId), allowWalkIn:Boolean(body.allowWalkIn) });
      return sendJson(response, 200, await database.getVisitorPolicy(property.id));
    }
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

  const expenseMatch = pathname.match(/^\/api\/expenses\/([0-9a-f-]+)$/i);
  if (expenseMatch && method === "PATCH") {
    const body = await readBody(request);
    const property = getProperty(data, cleanText(body.propertyId, 100));
    const category = cleanText(body.category, 60);
    const description = cleanText(body.description, 500);
    const amount = Number(body.amount);
    const expenseDate = cleanText(body.date, 10);
    if (!property || !category || !description || !Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !validDate(expenseDate)) {
      return sendJson(response, 400, { error: "Choose a property and enter an expense category, description, valid amount and date." });
    }
    await database.updateOwnerExpense({
      id: expenseMatch[1], organizationId: user.organizationId, propertyId: property.id,
      category, description, amount, date: expenseDate
    });
    return sendJson(response, 200, { id: expenseMatch[1], propertyId: property.id, property: property.name, category, description, amount, date: expenseDate });
  }

  const paymentEditMatch = pathname.match(/^\/api\/payments\/([a-z0-9-]+)$/i);
  if (paymentEditMatch && method === "PATCH") {
    const body = await readBody(request);
    const label = cleanText(body.label, 100);
    const amount = Number(body.amount);
    const paymentDate = cleanText(body.date, 10);
    const type = cleanText(body.type, 20);
    const status = cleanText(body.status, 20);
    const reason = cleanText(body.reason, 500);
    if (!label || !Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !validDate(paymentDate) ||
        !["rent", "deposit", "other"].includes(type) || !["Paid", "Pending"].includes(status) || reason.length < 3) {
      return sendJson(response, 400, { error: "Enter valid payment details and a correction reason (3–500 characters)." });
    }
    if (status === "Paid" && paymentDate > new Date().toISOString().slice(0, 10)) {
      return sendJson(response, 400, { error: "A paid transaction cannot be dated in the future." });
    }
    await database.updateOwnerPayment({
      id: paymentEditMatch[1], organizationId: user.organizationId, label,
      amount, date: paymentDate, type, status, reason, changedBy: user.id, auditId: randomUUID()
    });
    return sendJson(response, 200, { id: paymentEditMatch[1], label, amount, date: paymentDate, type, status });
  }

  const ownerPaymentReceiptMatch = pathname.match(/^\/api\/owner\/payments\/([a-z0-9-]+)\/receipt\.pdf$/i);
  if (ownerPaymentReceiptMatch && method === "GET") {
    const detail = await database.getPaymentDetail(ownerPaymentReceiptMatch[1], { organizationId: user.organizationId });
    if (!detail) return sendJson(response, 404, { error: "Payment receipt not found." });
    if (detail.payment.status.toLowerCase() !== "paid") return sendJson(response, 409, { error: "A receipt is available only for a completed payment." });
    return sendPaymentReceipt(response, detail);
  }
  const ownerPaymentDetailMatch = pathname.match(/^\/api\/owner\/payments\/([a-z0-9-]+)$/i);
  if (ownerPaymentDetailMatch && method === "GET") {
    const detail = await database.getPaymentDetail(ownerPaymentDetailMatch[1], { organizationId: user.organizationId });
    if (!detail) return sendJson(response, 404, { error: "Payment not found." });
    return sendJson(response, 200, detail);
  }

  const residentStayMatch = pathname.match(/^\/api\/residents\/([a-z0-9-]+)$/i);
  const endResidentStayMatch = pathname.match(/^\/api\/residents\/([a-z0-9-]+)\/end$/i);
  if (residentStayMatch && method === "PATCH") {
    const current = data.stays.find(stay => stay.id === residentStayMatch[1]);
    if (!current) return sendJson(response, 404, { error: "Resident stay not found." });
    if (current.status !== "active") return sendJson(response, 409, { error: "Historical stays cannot be edited." });
    const body = await readBody(request);
    const name = cleanText(body.name, 100);
    const phone = cleanText(body.phone, 30);
    const room = cleanText(body.room, 40);
    const bed = cleanText(body.bed, 40);
    const planId = cleanText(body.planId, 100);
    const contractedPrice = Number(body.contractedPrice);
    const startDate = cleanText(body.startDate, 10);
    const nextDueDate = cleanText(body.nextDueDate, 10);
    const property = getProperty(data, current.propertyId);
    if (name.length < 2 || !room || !bed || !planId || !Number.isSafeInteger(contractedPrice) || contractedPrice < 0 ||
        contractedPrice > 100000000 || !validDate(startDate) || !validDate(nextDueDate) ||
        (phone && (phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15))) {
      return sendJson(response, 400, { error: "Enter a valid resident name, phone, room, bed, plan, price and dates." });
    }
    if (!property?.rates.some(rate => rate.id === planId)) return sendJson(response, 400, { error: "Choose a rate plan belonging to this property." });
    await database.updateOwnerStay({
      id: current.id, organizationId: user.organizationId, name, phone, room, bed,
      planId, contractedPrice, startDate, nextDueDate
    });
    Object.assign(current, {
      resident: { ...current.resident, name, phone }, room, bed, planId, contractedPrice, startDate, nextDueDate
    });
    return sendJson(response, 200, current);
  }
  if (endResidentStayMatch && method === "POST") {
    await database.endOwnerStay(endResidentStayMatch[1], user.organizationId);
    const stay = data.stays.find(item => item.id === endResidentStayMatch[1]);
    if (stay) stay.status = "ended";
    return sendJson(response, 200, { id: endResidentStayMatch[1], status: "ended" });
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
    const paymentMethod = cleanText(body.paymentMethod || "manual", 30);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000 || !validDate(paymentDate) ||
        !["rent", "deposit", "other"].includes(type) || !["Paid", "Pending"].includes(status) ||
        !["cash", "upi", "bank_transfer", "card", "other", "manual"].includes(paymentMethod)) {
      return sendJson(response, 400, { error: "Enter a valid payment amount, date, type, status and payment method." });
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
      paymentMethod,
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
  const platformOwnerStatusMatch = pathname.match(/^\/api\/admin\/organizations\/([0-9a-f-]+)\/status$/i);
  if (user.role === "admin" && method === "PATCH" && platformOwnerStatusMatch) {
    const body = await readBody(request);
    if (typeof body.active !== "boolean") return sendJson(response, 400, { error: "Choose whether the PG owner account should be active." });
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return sendJson(response, 400, { error: "Activity note must be 500 characters or fewer." });
    const result = await database.setPlatformOwnerActive(platformOwnerStatusMatch[1], user.id, body.active, cleanText(body.note, 500));
    return sendJson(response, 200, result);
  }
  const platformPropertyStatusMatch = pathname.match(/^\/api\/admin\/properties\/([a-z0-9-]+)\/status$/i);
  if (user.role === "admin" && method === "PATCH" && platformPropertyStatusMatch) {
    const body = await readBody(request);
    if (typeof body.active !== "boolean") return sendJson(response, 400, { error: "Choose whether the PG listing should be active." });
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return sendJson(response, 400, { error: "Activity note must be 500 characters or fewer." });
    const result = await database.setPlatformPropertyActive(platformPropertyStatusMatch[1], user.id, body.active, cleanText(body.note, 500));
    return sendJson(response, 200, result);
  }
  const platformPropertyArchiveMatch = pathname.match(/^\/api\/admin\/properties\/([a-z0-9-]+)\/archive$/i);
  if (user.role === "admin" && method === "POST" && platformPropertyArchiveMatch) {
    const body = await readBody(request);
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return sendJson(response, 400, { error: "Activity note must be 500 characters or fewer." });
    const result = await database.archivePlatformProperty(platformPropertyArchiveMatch[1], user.id, cleanText(body.note, 500));
    return sendJson(response, 200, result);
  }

  if (user.role === "owner" && method === "GET" && pathname === "/api/owner/staff-management") {
    return sendJson(response, 200, await database.listOwnerStaff(user.organizationId));
  }

  if (user.role === "owner" && method === "POST" && pathname === "/api/owner/staff-invitations") {
    if (user.status !== "active") return sendJson(response, 403, { error: "Owner approval is required before inviting staff." });
    if (!localEmailPreviewEnabled) return sendJson(response, 503, { error: "Staff invitation email delivery is not configured; no invitation was created." });
    const body = await readBody(request);
    const property = getProperty(data, cleanText(body.propertyId, 100));
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (typeof body.name !== "string" || body.name.length > 100) return sendJson(response, 400, { error: "Please enter your full name." });
    if (typeof body.email !== "string" || body.email.length > 254) return sendJson(response, 400, { error: "Please enter a valid email address." });
    if (typeof body.phone !== "string" || body.phone.length > 30) {
      return sendJson(response, 400, { error: "Enter a valid phone number." });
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
    if (!validPhone(phone)) return sendJson(response, 400, { error: "Enter a valid phone number." });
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
      localEmailPreviewAvailable: true,
      deliveryStatus: "not_sent"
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
      if (!localEmailPreviewEnabled) return sendJson(response, 503, { error: "Staff invitation email delivery is not configured; no resend was attempted." });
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
        localEmailPreviewAvailable: true,
        deliveryStatus: "not_sent"
      });
    }
    if (action === "revoke" && method === "PATCH") {
      await database.revokeStaffInvitation(invitationId, user.organizationId);
      localInvitationEmails.delete(invitationId);
      return sendJson(response, 200, { id: invitationId, status: "revoked" });
    }
  }

  const ownerStaffMatch = pathname.match(/^\/api\/owner\/staff\/([a-z0-9-]+)$/i);
  if (method === "GET" && ownerStaffMatch) {
    const member = await database.getOwnerStaffProfile(ownerStaffMatch[1], user.organizationId);
    if (!member) return sendJson(response, 404, { error: "Staff member not found." });
    const assigned = data.serviceRequests
      .filter(ticket => ticket.assignedStaffId === member.id)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const completed = assigned.filter(ticket => ["resolved", "closed"].includes(ticket.status)).length;
    return sendJson(response, 200, {
      staff: member,
      workSummary: { open: assigned.length - completed, completed },
      recentRequests: assigned.slice(0, 5).map(ticket => ({
        id: ticket.id,
        ticketNumber: ticket.ticketNumber,
        subject: ticket.subject,
        status: ticket.status,
        propertyName: getProperty(data, ticket.propertyId)?.name || "Property",
        updatedAt: ticket.updatedAt
      }))
    });
  }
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
  const propertyRoomsMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/rooms$/i);
  const roomBedsMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/rooms\/([0-9a-f-]+)\/beds$/i);
  const roomInventoryMatch = pathname.match(/^\/api\/property-rooms\/([0-9a-f-]+)$/i);
  const bedInventoryMatch = pathname.match(/^\/api\/property-beds\/([0-9a-f-]+)$/i);
  if (user.role === "owner" && method === "GET" && propertyRoomsMatch) {
    const rooms = await database.listOwnerPropertyRooms(propertyRoomsMatch[1], user.organizationId);
    if (!rooms) return sendJson(response, 404, { error: "Property not found in your portfolio." });
    return sendJson(response, 200, rooms);
  }
  if (user.role === "owner" && method === "POST" && propertyRoomsMatch) {
    const body = await readBody(request);
    const name = cleanText(body.name, 40);
    if (!name) return sendJson(response, 400, { error: "Enter a room name (maximum 40 characters)." });
    try {
      const created = await database.createOwnerPropertyRoom({
        id: randomUUID(), propertyId: propertyRoomsMatch[1], organizationId: user.organizationId, name
      });
      if (!created) return sendJson(response, 404, { error: "Property not found in your portfolio." });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return sendJson(response, 409, { error: "A room with that name already exists in this property." });
      throw error;
    }
    return sendJson(response, 201, { created: true });
  }
  if (user.role === "owner" && method === "POST" && roomBedsMatch) {
    const body = await readBody(request);
    if (!Array.isArray(body.beds) || body.beds.length < 1 || body.beds.length > 100) {
      return sendJson(response, 400, { error: "Add between 1 and 100 bed labels." });
    }
    const beds = body.beds.map(label => cleanText(label, 40));
    if (beds.some(label => !label) || new Set(beds.map(label => label.toLocaleLowerCase())).size !== beds.length) {
      return sendJson(response, 400, { error: "Bed labels must be non-empty and unique." });
    }
    try {
      const created = await database.addOwnerRoomBeds({
        roomId: roomBedsMatch[2], propertyId: roomBedsMatch[1], organizationId: user.organizationId,
        beds: beds.map(label => ({ id: randomUUID(), label }))
      });
      if (!created) return sendJson(response, 404, { error: "Room not found in this property." });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return sendJson(response, 409, { error: "A bed with one of those labels already exists in this room." });
      throw error;
    }
    return sendJson(response, 201, { created: beds.length });
  }
  if (user.role === "owner" && roomInventoryMatch && method === "DELETE") {
    const deleted = await database.deleteOwnerPropertyRoom(roomInventoryMatch[1], user.organizationId);
    if (!deleted) return sendJson(response, 404, { error: "Room not found in your portfolio." });
    return sendJson(response, 200, { deleted: true });
  }
  if (user.role === "owner" && bedInventoryMatch && method === "PATCH") {
    const body = await readBody(request);
    if (!["available", "reserved", "maintenance"].includes(body.status)) {
      return sendJson(response, 400, { error: "Bed status must be available, reserved or maintenance." });
    }
    const updated = await database.setOwnerRoomBedStatus({
      bedId: bedInventoryMatch[1], organizationId: user.organizationId, status: body.status
    });
    if (!updated) return sendJson(response, 404, { error: "Bed not found in your portfolio." });
    return sendJson(response, 200, { updated: true });
  }
  if (user.role === "owner" && bedInventoryMatch && method === "DELETE") {
    const deleted = await database.deleteOwnerRoomBed(bedInventoryMatch[1], user.organizationId);
    if (!deleted) return sendJson(response, 404, { error: "Bed not found in your portfolio." });
    return sendJson(response, 200, { deleted: true });
  }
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
      roomInventoryConfigured: false,
      sharingTypes: [],
      rates: []
    };
    if (typeof body.imageBase64 === "string" && body.imageBase64) {
      const mime=cleanText(body.imageMime,100);
      if(!["image/jpeg","image/png","image/webp"].includes(mime))return sendJson(response,400,{error:"Property image must be JPEG, PNG or WebP."});
      const buffer=Buffer.from(body.imageBase64,"base64");
      if(!buffer.length||buffer.length>5*1024*1024)return sendJson(response,400,{error:"Property image must be between 1 byte and 5 MB."});
      const dir=path.join(__dirname,"uploads","property-images");await fs.promises.mkdir(dir,{recursive:true});
      const originalName=cleanText(body.imageName,255)||"property-image";
      const storedName=`${randomUUID()}${path.extname(originalName).toLowerCase()||(".jpg")}`;
      await fs.promises.writeFile(path.join(dir,storedName),buffer);
      property.image=`/uploads/property-images/${storedName}`;
    }
    data.properties.push(property);
    await saveBusiness();
    return sendJson(response, 201, property);
  }
  const propertyMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)$/i);
  if (propertyMatch && method === "DELETE") {
    await database.deleteEmptyOwnerProperty(propertyMatch[1], user.organizationId);
    return sendJson(response, 200, { deleted: true });
  }
  if (propertyMatch && ["GET", "PATCH"].includes(method)) {
    const property = getProperty(data, propertyMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") return sendJson(response, 200, property);
    if (property.archived) return sendJson(response, 409, { error: "Archived PG listings are read-only and cannot be republished." });
    const body = await readBody(request);
    if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 100)) return sendJson(response, 400, { error: "Property name is required (maximum 100 characters)." });
    if (body.location !== undefined && (typeof body.location !== "string" || !body.location.trim() || body.location.trim().length > 160)) return sendJson(response, 400, { error: "Property location is required (maximum 160 characters)." });
    if (body.city !== undefined && (typeof body.city !== "string" || !body.city.trim() || body.city.trim().length > 80)) return sendJson(response, 400, { error: "Property city is required (maximum 80 characters)." });
    if (body.description !== undefined && (typeof body.description !== "string" || body.description.trim().length > 1000)) return sendJson(response, 400, { error: "Description must be at most 1,000 characters." });
    if (body.capacity !== undefined && (!Number.isInteger(body.capacity) || body.capacity < property.occupied || body.capacity > 10000)) return sendJson(response, 400, { error: `Capacity must be between current occupancy (${property.occupied}) and 10,000.` });
    if (body.capacity !== undefined) {
      const configuredBeds = await database.getOwnerPropertyConfiguredBedCount(property.id, user.organizationId);
      if (configuredBeds === null) return sendJson(response, 404, { error: "Property not found in your portfolio." });
      if (body.capacity < configuredBeds) return sendJson(response, 409, { error: `Capacity cannot be lower than the ${configuredBeds} beds configured in room inventory.` });
    }
    if (body.published !== undefined && typeof body.published !== "boolean") return sendJson(response, 400, { error: "Published must be true or false." });
    if (body.active !== undefined && typeof body.active !== "boolean") return sendJson(response, 400, { error: "Active must be true or false." });
    if (user.status === "pending_review" && body.published === true) return sendJson(response, 403, { error: "Your owner account must be approved before publishing a PG." });
    if (body.published === true && property.active === false && body.active !== true) return sendJson(response, 409, { error: "Activate this property before publishing it." });
    if (body.published === true && !property.rates.some(rate => rate.enabled)) return sendJson(response, 409, { error: "Enable and save at least one rate before publishing this PG." });
    if (body.amenities !== undefined && (!Array.isArray(body.amenities) || body.amenities.length > 30 || body.amenities.some(item => typeof item !== "string" || !item.trim() || item.trim().length > 60))) return sendJson(response, 400, { error: "Provide up to 30 non-empty amenities (maximum 60 characters each)." });
    if (body.catalogChanges !== undefined && (!Array.isArray(body.catalogChanges) || body.catalogChanges.length > 100 ||
      body.catalogChanges.some(change => !change || typeof change !== "object" || !["add", "rename", "remove"].includes(change.type) ||
        typeof change.name !== "string" || !change.name.trim() || change.name.trim().length > 60 ||
        (change.type === "rename" && (typeof change.value !== "string" || !change.value.trim() || change.value.trim().length > 60))))) {
      return sendJson(response, 400, { error: "Provide valid shared amenity changes (maximum 60 characters per name)." });
    }
    if (body.houseRules !== undefined && (!Array.isArray(body.houseRules) || body.houseRules.length > 30 || body.houseRules.some(item => typeof item !== "string" || !item.trim() || item.trim().length > 200))) return sendJson(response, 400, { error: "Provide up to 30 non-empty house rules (maximum 200 characters each)." });
    if (body.imageBase64 !== undefined && body.imageBase64) {
      const mime=cleanText(body.imageMime,100);
      if(!["image/jpeg","image/png","image/webp"].includes(mime))return sendJson(response,400,{error:"Property image must be JPEG, PNG or WebP."});
      const buffer=Buffer.from(body.imageBase64,"base64");
      if(!buffer.length||buffer.length>5*1024*1024)return sendJson(response,400,{error:"Property image must be between 1 byte and 5 MB."});
      const dir=path.join(__dirname,"uploads","property-images");await fs.promises.mkdir(dir,{recursive:true});
      const originalName=cleanText(body.imageName,255)||"property-image";
      const storedName=`${randomUUID()}${path.extname(originalName).toLowerCase()||(".jpg")}`;
      await fs.promises.writeFile(path.join(dir,storedName),buffer);
      property.image=`/uploads/property-images/${storedName}`;
    }
    for (const key of ["name", "location", "city", "description"]) if (body[key] !== undefined) property[key] = body[key].trim();
    if (body.capacity !== undefined) property.capacity = body.capacity;
    if (body.published !== undefined) property.published = body.published;
    if (body.active !== undefined) {
      await database.setOwnerPropertyActive(property.id, user.organizationId, body.active);
      property.active = body.active;
      if (!body.active) property.published = false;
    }
    const previousAmenities = property.amenities;
    if (body.amenities !== undefined) property.amenities = body.amenities.map(item => cleanText(item, 60));
    if (body.houseRules !== undefined) property.houseRules = body.houseRules.map(item => cleanText(item, 200));
    const catalogChanges = body.catalogChanges !== undefined
      ? body.catalogChanges.map(change => ({ type: change.type, name: change.name.trim(), ...(change.type === "rename" ? { value: change.value.trim() } : {}) }))
      : body.amenities === undefined ? [] : property.amenities
        .filter(name => !previousAmenities.some(previous => previous.toLowerCase() === name.toLowerCase()))
        .map(name => ({ type: "add", name }));
    await saveBusiness(catalogChanges);
    return sendJson(response, 200, property);
  }

  const pricingMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/pricing$/i);
  if (pricingMatch && ["GET", "PUT"].includes(method)) {
    const property = getProperty(data, pricingMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    const sharingTypes = propertyPricingSharingTypes(property);
    if (method === "GET") {
      return sendJson(response, 200, {
        propertyId: property.id, sharingTypes,
        rates: property.rates.filter(rate => sharingTypes.includes(rate.sharingType))
      });
    }
    if (property.archived) return sendJson(response, 409, { error: "Archived PG listings are read-only." });
    const body = await readBody(request);
    const error = validateRatePlans(body.rates, sharingTypes);
    if (error) return sendJson(response, 400, { error });
    const variants = rateVariants(sharingTypes);
    const updatedRates = body.rates.map(rate => {
      const variant = variants.find(option => option.id === rate.id);
      return {
      id: rate.id,
      sharingType: variant.sharingType,
      label: `${variant.period === "day" ? "Day stay" : "Monthly stay"} · ${variant.airConditioned ? "AC" : "Non-AC"}`,
      period: variant.period,
      foodIncluded: variant.foodIncluded,
      airConditioned: variant.airConditioned,
      enabled: rate.enabled,
      price: rate.price,
      deposit: rate.deposit,
      minimumStay: rate.minimumStay,
      foodDetails: variant.foodIncluded ? cleanText(rate.foodDetails, 200) : ""
      };
    });
    const updatedById = new Map(updatedRates.map(rate => [rate.id, rate]));
    property.rates = [
      ...property.rates.filter(rate => !updatedById.has(rate.id)),
      ...updatedRates
    ];
    await saveBusiness();
    return sendJson(response, 200, { propertyId: property.id, sharingTypes, rates: updatedRates });
  }

  const propertyMessMenusMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/mess-menus$/i);
  if (propertyMessMenusMatch) {
    if (user.role !== "owner") return sendJson(response, 403, { error: "Only property owners can manage mess menus." });
    const property = getProperty(data, propertyMessMenusMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") {
      return sendJson(response, 200, data.messMenus.filter(menu => menu.propertyId === property.id).sort((a, b) => a.date.localeCompare(b.date)));
    }
    if (method === "POST") {
      const body = await readBody(request);
      if (!Array.isArray(body.menus) || body.menus.length < 1 || body.menus.length > 31) {
        return sendJson(response, 400, { error: "Provide menus for 1 to 31 dates." });
      }
      const seenDates = new Set();
      const normalizedMenus = [];
      for (const menu of body.menus) {
        if (!menu || typeof menu !== "object" || Array.isArray(menu) || !validDate(menu.date) || seenDates.has(menu.date)) {
          return sendJson(response, 400, { error: "Each menu needs a unique, valid date." });
        }
        seenDates.add(menu.date);
        const fields = ["breakfast", "lunch", "eveningSnacks", "dinner"];
        if (fields.some(field => menu[field] !== undefined && typeof menu[field] !== "string")) {
          return sendJson(response, 400, { error: "Meal details must be text." });
        }
        if (fields.some(field => typeof menu[field] === "string" && menu[field].length > 500)) {
          return sendJson(response, 400, { error: "Each meal description must be 500 characters or fewer." });
        }
        if (menu.occasion !== undefined && typeof menu.occasion !== "string") {
          return sendJson(response, 400, { error: "Occasion must be text." });
        }
        if (typeof menu.occasion === "string" && menu.occasion.length > 120) {
          return sendJson(response, 400, { error: "Occasion must be 120 characters or fewer." });
        }
        const nextMenu = {
          propertyId: property.id,
          date: menu.date,
          occasion: cleanText(menu.occasion, 120),
          breakfast: cleanText(menu.breakfast, 500),
          lunch: cleanText(menu.lunch, 500),
          eveningSnacks: cleanText(menu.eveningSnacks, 500),
          dinner: cleanText(menu.dinner, 500),
          updatedAt: new Date().toISOString()
        };
        if (!fields.some(field => nextMenu[field].length) && !nextMenu.occasion) {
          return sendJson(response, 400, { error: "Add at least one meal or an occasion." });
        }
        normalizedMenus.push(nextMenu);
      }
      for (const nextMenu of normalizedMenus) {
        const existingIndex = data.messMenus.findIndex(menu => menu.propertyId === property.id && menu.date === nextMenu.date);
        if (existingIndex < 0) data.messMenus.push(nextMenu);
        else data.messMenus[existingIndex] = nextMenu;
      }
      const dateDescription = normalizedMenus.length === 1
        ? new Date(`${normalizedMenus[0].date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })
        : `${normalizedMenus.length} menu dates`;
      const now = new Date().toISOString();
      data.notices.push({
        id: randomUUID(),
        propertyId: property.id,
        title: "Mess menu updated",
        body: `The mess menu for ${dateDescription} has been updated. Open Food in your resident app to see breakfast, lunch, evening snacks and dinner.`,
        audience: "current-residents",
        status: "published",
        createdAt: now,
        updatedAt: now
      });
      await saveBusiness();
      return sendJson(response, 200, { menus: normalizedMenus, updatedCount: normalizedMenus.length, residentNoticePublished: true });
    }
    return sendJson(response, 405, { error: "Method not allowed." });
  }

  const propertyMealSkipsMatch = pathname.match(/^\/api\/properties\/([a-z0-9-]+)\/meal-skips$/i);
  if (propertyMealSkipsMatch) {
    if (user.role !== "owner") return sendJson(response, 403, { error: "Only property owners can view meal-skip requests." });
    const property = getProperty(data, propertyMealSkipsMatch[1]);
    if (!property) return sendJson(response, 404, { error: "Property not found." });
    if (method === "GET") {
      const date = url.searchParams.get("date") || "";
      const meal = url.searchParams.get("meal") || "";
      if ((date && !validDate(date)) || (meal && !["breakfast", "lunch", "eveningSnacks", "dinner"].includes(meal))) {
        return sendJson(response, 400, { error: "Choose a valid date and meal filter." });
      }
      return sendJson(response, 200, await database.listOwnerMealSkips(user.organizationId, property.id, { date, meal }));
    }
    if (method === "PUT") {
      const body = await readBody(request);
      const meals = ["breakfast", "lunch", "eveningSnacks", "dinner"];
      if (meals.some(meal => typeof body.cutoffs?.[meal] !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.cutoffs[meal]))) {
        return sendJson(response, 400, { error: "Set a valid cutoff time for each meal." });
      }
      await database.saveOwnerMealSkipCutoffs(user.organizationId, property.id, body.cutoffs);
      return sendJson(response, 200, { propertyId: property.id, cutoffs: body.cutoffs });
    }
    return sendJson(response, 405, { error: "Method not allowed." });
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
      .filter(property => property.ownerActive && !property.archived && property.active && property.published && property.capacity > property.occupied)
      .filter(property => !city || property.city.toLowerCase().includes(city))
      .filter(property => !query || normalize(`${property.name} ${property.city} ${property.location} ${property.amenities.join(" ")}`).includes(query))
      .map(property => publicProperty(property, data));
    return sendJson(response, 200, properties);
  }

  const publicPropertyMatch = pathname.match(/^\/api\/public\/properties\/([a-z0-9-]+)$/i);
  if (method === "GET" && publicPropertyMatch) {
    const property = getProperty(data, publicPropertyMatch[1]);
    if (!property || !property.ownerActive || property.archived || !property.active || !property.published || property.capacity <= property.occupied) return sendJson(response, 404, { error: "This PG is not available for public discovery." });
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
      .filter(ticket => ticket.assignedStaffId === member.id && member.propertyIds.includes(ticket.propertyId))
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
  if (method === "GET" && pathname === "/api/occupier/payments") {
    return sendJson(response, 200, await database.listResidentPayments(user.id));
  }
  const occupierPaymentReceiptMatch = pathname.match(/^\/api\/occupier\/payments\/([a-z0-9-]+)\/receipt\.pdf$/i);
  if (occupierPaymentReceiptMatch && method === "GET") {
    const detail = await database.getPaymentDetail(occupierPaymentReceiptMatch[1], { residentUserId: user.id });
    if (!detail) return sendJson(response, 404, { error: "Payment receipt not found." });
    if (detail.payment.status.toLowerCase() !== "paid") return sendJson(response, 409, { error: "A receipt is available only for a completed payment." });
    return sendPaymentReceipt(response, detail);
  }
  if (method === "POST" && pathname === "/api/occupier/payments") {
    if (!localEmailPreviewEnabled || !isLoopbackRequest(request)) {
      return sendJson(response, 503, { error: "No payment gateway is configured. Simulated payments are available only in local development." });
    }
    if (!data.stay || data.stay.status !== "active") {
      return sendJson(response, 403, { error: "An active resident stay is required to make a rent payment." });
    }
    const body = await readBody(request);
    const idempotencyKey = cleanText(body.idempotencyKey, 64);
    const outcome = cleanText(body.outcome, 20);
    if (!/^[a-zA-Z0-9._:-]{16,64}$/.test(idempotencyKey) ||
        !["success", "failed", "pending", "cancelled"].includes(outcome)) {
      return sendJson(response, 400, { error: "Choose a valid demo outcome and retry the request with its idempotency key." });
    }
    const result = await database.createDemoPayment({
      id: randomUUID(),
      residentUserId: user.id,
      stayId: data.stay.id,
      idempotencyKey,
      outcome,
      transactionReference: `DEMO-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`
    });
    return sendJson(response, result.created ? 201 : 200, result);
  }
  const occupierPaymentPayMatch = pathname.match(/^\/api\/occupier\/payments\/([a-z0-9-]+)\/pay$/i);
  if (occupierPaymentPayMatch && method === "POST") {
    if (!localEmailPreviewEnabled || !isLoopbackRequest(request)) {
      return sendJson(response, 503, { error: "No payment gateway is configured. Simulated payments are available only in local development." });
    }
    if (!data.stay || data.stay.status !== "active") {
      return sendJson(response, 403, { error: "An active resident stay is required to pay a pending payment." });
    }
    const body = await readBody(request);
    const idempotencyKey = cleanText(body.idempotencyKey, 64);
    if (!/^[a-zA-Z0-9._:-]{16,64}$/.test(idempotencyKey)) {
      return sendJson(response, 400, { error: "Retry the payment with a valid idempotency key." });
    }
    const result = await database.settleResidentPayment({
      paymentId: occupierPaymentPayMatch[1],
      residentUserId: user.id,
      idempotencyKey,
      auditId: randomUUID()
    });
    return sendJson(response, 200, result);
  }
  const occupierPaymentCancelMatch = pathname.match(/^\/api\/occupier\/payments\/([a-z0-9-]+)\/cancel$/i);
  if (occupierPaymentCancelMatch && method === "POST") {
    await database.cancelDemoPayment({
      paymentId: occupierPaymentCancelMatch[1],
      residentUserId: user.id
    });
    return sendJson(response, 200, { id: occupierPaymentCancelMatch[1], status: "Cancelled" });
  }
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

  if (pathname === "/api/occupier/meal-skips") {
    if (!data.stay || data.stay.status !== "active") {
      return sendJson(response, 403, { error: "An active resident stay is required to manage meal skips." });
    }
    if (method === "GET") {
      return sendJson(response, 200, await database.listResidentMealSkips(user.id, data.stay.id));
    }
    if (method === "POST") {
      const body = await readBody(request);
      const mealLabels = {
        breakfast: "Breakfast",
        lunch: "Lunch",
        eveningSnacks: "Evening snacks",
        dinner: "Dinner"
      };
      const date = cleanText(body.date, 10);
      const meals = Array.isArray(body.meals) ? [...new Set(body.meals)] : [];
      if (!meals.length || meals.length > 4 || meals.some(meal => !mealLabels[meal]) || !validDate(date)) {
        return sendJson(response, 400, { error: "Choose a valid meal and date." });
      }
      const requests = await database.createResidentMealSkips({
        residentUserId: user.id,
        stayId: data.stay.id,
        date,
        meals: meals.map(meal => ({ id: randomUUID(), meal, label: mealLabels[meal] }))
      });
      return sendJson(response, 201, { requests });
    }
    return sendJson(response, 405, { error: "Method not allowed." });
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
    const billingPeriod = dateMonthKey(data.stay.nextDueDate);
    const isInBillingPeriod = payment => payment.type === "rent" &&
      (payment.billingPeriod === billingPeriod || (!payment.billingPeriod && dateMonthKey(payment.date) === billingPeriod));
    const paidForPeriod = data.stay.paymentHistory.some(payment => isInBillingPeriod(payment) && payment.status.toLowerCase() === "paid");
    const pendingForPeriod = data.stay.paymentHistory.some(payment => isInBillingPeriod(payment) && payment.status.toLowerCase() === "pending");
    const currentPeriod = monthWindow().key;
    const canPayPeriod = billingPeriod <= currentPeriod;
    return sendJson(response, 200, {
      ...data.stay,
      hasActiveStay: true,
      nextDueAmount: data.stay.contractedPrice,
      billing: {
        period: billingPeriod,
        baseRent: data.stay.contractedPrice,
        payableAmount: paidForPeriod ? 0 : data.stay.contractedPrice,
        outstandingAmount: paidForPeriod || !canPayPeriod ? 0 : data.stay.contractedPrice,
        previousOutstanding: null,
        additionalChargesConfigured: false,
        lateFeesConfigured: false,
        discountsConfigured: false,
        status: paidForPeriod ? "paid" : pendingForPeriod ? "pending" : "due",
        canPay: configuredPlan.period === "month" && canPayPeriod && !paidForPeriod && !pendingForPeriod,
        paymentMethod: "DEMO"
      },
      property: { id: property.id, name: property.name, location: property.location, amenities: property.amenities, houseRules: property.houseRules },
      plan,
      messMenus: data.messMenus.filter(menu => menu.propertyId === property.id && menu.date >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 31),
      notices: data.notices.filter(notice => notice.propertyId === property.id && notice.status === "published" && ["all-residents", "current-residents"].includes(notice.audience)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      serviceRequests: data.serviceRequests.filter(item => item.stayId === data.stay.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(ticket => serviceRequestView(ticket, data))
    });
  }

  if (method === "POST" && pathname === "/api/stay-requests") {
    const body = await readBody(request);
    const publicData = await database.loadBusiness();
    const property = getProperty(publicData, cleanText(body.propertyId, 100));
    if (!property) return sendJson(response, 404, { error: "PG not found." });
    if (!property.active || !property.published || property.capacity <= property.occupied) return sendJson(response, 409, { error: "This PG is not accepting public stay requests right now." });
    const sharingType = body.sharingType === undefined ? 1 : Number(body.sharingType);
    const rate = property.rates.find(item => item.id === body.rateId && item.sharingType === sharingType && item.enabled);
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
      sharingType: rate.sharingType,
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
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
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
