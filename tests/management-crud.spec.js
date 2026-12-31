const { test, expect } = require("./qa-test");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mysql = require("mysql2/promise");
const auth = require("../auth");

const ownerPassword = "E2eOwner!23456";
const ownerEmail = `e2e-management-${randomUUID()}@staywise.test`;
const ownerId = randomUUID();
const residentId = randomUUID();
const residentProfileId = randomUUID();
const organizationId = randomUUID();
const foreignOrganizationId = randomUUID();
const propertyId = randomUUID();
const emptyPropertyId = randomUUID();
const foreignPropertyId = randomUUID();
const stayId = randomUUID();
const paymentId = randomUUID();
const expenseId = randomUUID();
const rateId = "month-without-food";
let connection;
let createdPaymentId;
let createdExpenseId;

function localDatabaseConfig() {
  const host = String(process.env.DB_HOST || "").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1"].includes(host) || !process.env.DB_NAME) {
    throw new Error("Playwright fixtures require a configured loopback MySQL database.");
  }
  return {
    host,
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || "",
    timezone: "Z",
    dateStrings: true,
    charset: "utf8mb4"
  };
}

test.beforeAll(async () => {
  connection = await mysql.createConnection(localDatabaseConfig());
  await connection.beginTransaction();
  try {
    await connection.execute("INSERT INTO organizations (id, name) VALUES (?, ?)", [organizationId, "E2E Management Org"]);
    await connection.execute("INSERT INTO organizations (id, name) VALUES (?, ?)", [foreignOrganizationId, "E2E Foreign Org"]);
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, 'E2E Management Owner', ?, ?, '', ?, 'owner', 'active', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [ownerId, ownerEmail, auth.normalizeEmail(ownerEmail), await auth.hashPassword(ownerPassword), organizationId]
    );
    await connection.execute(
      `INSERT INTO properties (id, organization_id, slug, name, location, city, capacity)
       VALUES (?, ?, ?, 'E2E Managed Property', 'Test address', 'Test City', 10)`,
      [propertyId, organizationId, `management-${propertyId}`]
    );
    await connection.execute(
      `INSERT INTO properties (id, organization_id, slug, name, location, city, capacity)
       VALUES (?, ?, ?, 'E2E Empty Property', 'Unused address', 'Test City', 10)`,
      [emptyPropertyId, organizationId, `empty-${emptyPropertyId}`]
    );
    await connection.execute(
      `INSERT INTO properties (id, organization_id, slug, name, location, city, capacity)
       VALUES (?, ?, ?, 'E2E Foreign Property', 'Foreign address', 'Test City', 10)`,
      [foreignPropertyId, foreignOrganizationId, `foreign-${foreignPropertyId}`]
    );
    await connection.execute(
      `INSERT INTO pricing_options
       (property_id, rate_id, label, period, food_included, enabled, price, deposit, minimum_stay, food_details)
       VALUES (?, ?, 'Monthly stay', 'month', FALSE, TRUE, 15000, 0, 1, '')`,
      [propertyId, rateId]
    );
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, created_at, updated_at)
       VALUES (?, 'E2E Resident', ?, ?, '5551234567', ?, 'resident', 'active', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [residentId, `resident-${residentId}@staywise.test`, `resident-${residentId}@staywise.test`, await auth.hashPassword(ownerPassword)]
    );
    await connection.execute(
      "INSERT INTO residents (id, full_name, phone, user_id) VALUES (?, 'E2E Resident', '5551234567', ?)",
      [residentProfileId, residentId]
    );
    await connection.execute(
      `INSERT INTO stays (id, resident_id, property_id, room, bed, status, plan_id, contracted_price, start_date, next_due_date)
       VALUES (?, ?, ?, 'A1', '1', 'active', ?, 15000, CURRENT_DATE, DATE_ADD(CURRENT_DATE, INTERVAL 1 MONTH))`,
      [stayId, residentProfileId, propertyId, rateId]
    );
    await connection.execute(
      `INSERT INTO stay_payment_history (id, stay_id, label, payment_date, amount, status, payment_type)
       VALUES (?, ?, 'Initial rent', CURRENT_DATE, 15000, 'Pending', 'rent')`,
      [paymentId, stayId]
    );
    await connection.execute(
      `INSERT INTO property_expenses (id, organization_id, property_id, category, description, amount, expense_date)
       VALUES (?, ?, ?, 'Utilities', 'Initial utility bill', 5000, CURRENT_DATE)`,
      [expenseId, organizationId, propertyId]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
});

test.afterAll(async () => {
  if (!connection) return;
  try {
    await connection.beginTransaction();
    try {
      await connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", [ownerId]);
      await connection.execute("DELETE FROM property_expenses WHERE id = ?", [expenseId]);
      if (createdExpenseId) await connection.execute("DELETE FROM property_expenses WHERE id = ?", [createdExpenseId]);
      await connection.execute("DELETE FROM stay_payment_history WHERE id = ?", [paymentId]);
      if (createdPaymentId) await connection.execute("DELETE FROM stay_payment_history WHERE id = ?", [createdPaymentId]);
      await connection.execute("DELETE FROM stays WHERE id = ?", [stayId]);
      await connection.execute("DELETE FROM residents WHERE id = ?", [residentProfileId]);
      await connection.execute("DELETE FROM notices WHERE property_id = ? AND title = 'Mess menu updated'", [propertyId]);
      await connection.execute("DELETE FROM mess_menus WHERE property_id = ?", [propertyId]);
      await connection.execute("DELETE FROM pricing_options WHERE property_id = ?", [propertyId]);
      await connection.execute("DELETE FROM properties WHERE id IN (?, ?, ?)", [propertyId, emptyPropertyId, foreignPropertyId]);
      await connection.execute("DELETE FROM users WHERE id IN (?, ?)", [ownerId, residentId]);
      await connection.execute("DELETE FROM organizations WHERE id IN (?, ?)", [organizationId, foreignOrganizationId]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    await connection.end();
  }
});

test("owner can publish weekly mess menus and residents can see menu notices", async ({ page }) => {
  await page.goto("/?auth=login");
  await page.locator("#authForm").getByLabel("Email address").fill(ownerEmail);
  await page.locator('#authForm input[name="password"]').fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#dashboardInsights")).toBeVisible();
  await page.locator('.nav-link[data-page="Mess menu"]').click();
  await expect(page.locator("#messMenuForm")).toBeVisible();
  await expect(page.locator("#messMenuProperty option")).toHaveCount(2);
  await page.locator("#messMenuProperty").selectOption(propertyId);
  const skipCutoffForm = page.locator("#mealSkipCutoffForm");
  await skipCutoffForm.locator('[name="breakfast"]').fill("00:00");
  await skipCutoffForm.locator('[name="lunch"]').fill("11:00");
  await skipCutoffForm.locator('[name="eveningSnacks"]').fill("16:00");
  await skipCutoffForm.locator('[name="dinner"]').fill("19:00");
  await skipCutoffForm.getByRole("button", { name: "Save cut-offs" }).click();
  await expect(page.locator("#toast")).toContainText("Meal opt-out cutoff times saved");
  const menuDate = new Date();
  menuDate.setUTCDate(menuDate.getUTCDate() + 1);
  const dateValue = menuDate.toISOString().slice(0, 10);
  const weekStart = new Date(menuDate);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  const weekStartValue = weekStart.toISOString().slice(0, 10);
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
  const weekEndValue = weekEnd.toISOString().slice(0, 10);
  const form = page.locator("#messMenuForm");
  await form.locator('[name="menuDate"]').fill(dateValue);
  await form.locator('[name="occasion"]').fill("E2E festival special");
  await form.locator('[name="breakfast"]').fill("E2E breakfast");
  await form.locator('[name="lunch"]').fill("E2E special lunch");
  await form.locator('[name="eveningSnacks"]').fill("E2E snacks");
  await form.locator('[name="dinner"]').fill("E2E dinner");
  await form.locator('[name="repeat"]').selectOption("week");
  await form.getByRole("button", { name: /Save menu/ }).click();
  await expect(page.locator("#toast")).toContainText("A resident notice was published");
  await expect(page.locator("#messMenuSchedule")).toContainText("E2E special lunch");
  await page.locator('[data-menu-view="weekly"]').click();
  await expect(page.locator("#messMenuSchedule")).toContainText("E2E festival special");
  await page.locator(`[data-edit-menu-date="${dateValue}"]`).click();
  await form.locator('[name="lunch"]').fill("E2E updated lunch");
  await form.locator('[name="repeat"]').selectOption("date");
  await form.getByRole("button", { name: /Save menu/ }).click();
  await expect(page.locator("#toast")).toContainText("A resident notice was published");
  await expect(page.locator("#messMenuSchedule")).toContainText("E2E updated lunch");
  const [savedMenus] = await connection.execute(
    "SELECT COUNT(*) AS count FROM mess_menus WHERE property_id = ? AND menu_date BETWEEN ? AND ?",
    [propertyId, weekStartValue, weekEndValue]
  );
  expect(Number(savedMenus[0].count)).toBe(7);
  const residentContext = await page.context().browser().newContext();
  const residentPage = await residentContext.newPage();
  await residentPage.goto("/?auth=login");
  await residentPage.locator("#authForm").getByLabel("Email address").fill(`resident-${residentId}@staywise.test`);
  await residentPage.locator('#authForm input[name="password"]').fill(ownerPassword);
  await residentPage.getByRole("button", { name: "Sign in" }).click();
  await expect(residentPage.locator("#app")).toBeVisible();
  await residentPage.locator("#residentServicesToggle").click();
  await residentPage.locator('.nav-link[data-page="Food"]').click();
  await expect(residentPage.locator("#moduleContent")).toContainText("E2E updated lunch");
  const mealSkipForm = residentPage.locator("#residentMealSkipForm");
  await mealSkipForm.locator('[name="date"]').fill(dateValue);
  await mealSkipForm.locator('[name="meals"][value="breakfast"]').check();
  await mealSkipForm.locator('[name="meals"][value="eveningSnacks"]').check();
  await mealSkipForm.getByRole("button", { name: "Submit meal skip request" }).click();
  await expect(residentPage.locator("#residentMealSkipConfirmation")).toContainText("Breakfast, Evening snacks");
  const duplicateSkipResponse = await residentPage.evaluate(async date => {
    const response = await fetch("/api/occupier/meal-skips", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ date, meals: ["breakfast"] })
    });
    return response.status;
  }, dateValue);
  expect(duplicateSkipResponse).toBe(409);
  await residentPage.setViewportSize({ width: 390, height: 844 });
  expect(await residentPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await residentPage.setViewportSize({ width: 1280, height: 900 });
  const lateCutoffResponse = await residentPage.evaluate(async () => {
    const response = await fetch("/api/occupier/meal-skips", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ date: new Date().toISOString().slice(0, 10), meals: ["breakfast"] })
    });
    return { status: response.status, body: await response.json() };
  });
  expect(lateCutoffResponse.status).toBe(409);
  expect(lateCutoffResponse.body.error).toContain("cutoff time has passed");
  await page.locator('.nav-link[data-page="Mess menu"]').click();
  await page.locator("#mealSkipDateFilter").fill(dateValue);
  await page.locator("#mealSkipMealFilter").selectOption("breakfast");
  await expect(page.locator("#mealSkipRequestRows tr")).toHaveCount(1);
  await expect(page.locator("#mealSkipRequestRows")).toContainText("E2E Resident");
  await expect(page.locator("#mealSkipRequestRows")).toContainText("A1");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  const residentMenuMeals = residentPage.locator(".resident-mess-menu-day").first().locator(".resident-mess-meals");
  await expect(residentMenuMeals.locator(".resident-mess-meal")).toHaveCount(4);
  await expect(residentMenuMeals.locator(".resident-mess-meal strong")).toHaveText(["Breakfast", "Lunch", "Evening snacks", "Dinner"]);
  await residentPage.locator('.nav-link[data-page="Resident app"]').click();
  await expect(residentPage.locator("#moduleContent")).toContainText("Mess menu updated");
  await residentContext.close();
});

test("owner can correct records, manage stays and safely manage properties", async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  const acceptConfirmation = async () => {
    await expect(page.locator("#confirmDialog")).toBeVisible();
    await page.locator("#confirmDialogAccept").click();
  };
  await page.goto("/?auth=login");
  await page.locator("#authForm").getByLabel("Email address").fill(ownerEmail);
  const loginPassword = page.locator('#authForm input[name="password"]');
  const passwordToggle = page.locator('#authForm [data-toggle-password="password"]');
  await expect(loginPassword).toHaveAttribute("type", "password");
  await expect(passwordToggle).toHaveAttribute("aria-label", "Show password");
  await expect(passwordToggle).toHaveText("");
  const passwordControlBounds = await page.locator("#authForm .password-control").evaluate(control => {
    const input = control.querySelector("input").getBoundingClientRect();
    const toggle = control.querySelector("[data-toggle-password]").getBoundingClientRect();
    return { inputRight: input.right, inputTop: input.top, inputBottom: input.bottom, toggleRight: toggle.right, toggleTop: toggle.top, toggleBottom: toggle.bottom };
  });
  expect(passwordControlBounds.toggleRight).toBeLessThanOrEqual(passwordControlBounds.inputRight);
  expect(passwordControlBounds.toggleTop).toBeGreaterThanOrEqual(passwordControlBounds.inputTop);
  expect(passwordControlBounds.toggleBottom).toBeLessThanOrEqual(passwordControlBounds.inputBottom);
  await passwordToggle.click();
  await expect(loginPassword).toHaveAttribute("type", "text");
  await expect(passwordToggle).toHaveAttribute("aria-label", "Hide password");
  await passwordToggle.click();
  await expect(loginPassword).toHaveAttribute("type", "password");
  await loginPassword.fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#dashboardInsights")).toContainText("Financial snapshot");
  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
    await page.setViewportSize({ width, height });
    if (width <= 840) {
      await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
    }
    const dimensions = await page.evaluate(() => ({
      viewport: window.innerWidth,
      page: document.documentElement.scrollWidth,
      scrollX: window.scrollX,
      sidebarRight: Math.round(document.getElementById("sidebar").getBoundingClientRect().right),
      sidebarOpen: document.getElementById("sidebar").classList.contains("open"),
      overflow: [...document.querySelectorAll("body *")].map(element => {
        const bounds = element.getBoundingClientRect();
        return { tag: element.tagName, className: typeof element.className === "string" ? element.className : "", right: Math.round(bounds.right), width: Math.round(bounds.width) };
      }).filter(element => element.width > 0 && element.right > window.innerWidth + 1).slice(0, 5)
    }));
    expect(dimensions.page, `Horizontal overflow at ${width}px: ${JSON.stringify(dimensions.overflow)}`).toBeLessThanOrEqual(width);
    if (width <= 840) {
      expect(dimensions.sidebarOpen).toBe(false);
      expect(dimensions.sidebarRight, `Closed sidebar should be fully off-screen at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("owner-dashboard-desktop.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("owner-dashboard-mobile.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 768, height: 1024 });
  const menuButton = page.locator("#menuButton");
  await expect(menuButton).toBeVisible();
  await expect(page.locator(".mobile-bottom-nav")).toBeVisible();
  await menuButton.click();
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".sidebar .nav-link[data-page='Overview']")).toBeFocused();
  await expect(page.locator("#sidebar")).toHaveAttribute("aria-hidden", "false");
  await page.keyboard.press("Escape");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menuButton).toBeFocused();
  expect(await menuButton.evaluate(button => getComputedStyle(button).outlineStyle)).not.toBe("none");
  expect(await page.locator("#sidebar").evaluate(sidebar => sidebar.inert)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(await page.locator("#sidebar").evaluate(sidebar => sidebar.inert)).toBe(false);
  const [currentMonthRow] = await connection.execute("SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m') AS period");
  const [dueMonthRow] = await connection.execute("SELECT DATE_FORMAT(next_due_date, '%Y-%m') AS period FROM stays WHERE id = ?", [stayId]);
  const currentDashboardResponse = await page.evaluate(async ({ month, propertyId }) => {
    const response = await fetch(`/api/dashboard?month=${month}&year=${month.slice(0, 4)}&propertyId=${encodeURIComponent(propertyId)}`);
    return { status: response.status, dashboard: await response.json() };
  }, { month: currentMonthRow[0].period, propertyId });
  expect(currentDashboardResponse.status).toBe(200);
  expect(currentDashboardResponse.dashboard.summary).toMatchObject({
    totalProperties: 1,
    totalBeds: 10,
    occupiedBeds: 1,
    activeTenants: 1,
    expenses: 5000
  });
  expect(currentDashboardResponse.dashboard.analytics.monthly.find(period => period.key === currentMonthRow[0].period).expenses).toBe(5000);
  const dueDashboard = await page.evaluate(async ({ month, propertyId }) => {
    const response = await fetch(`/api/dashboard?month=${month}&year=${month.slice(0, 4)}&propertyId=${encodeURIComponent(propertyId)}`);
    return { status: response.status, dashboard: await response.json() };
  }, { month: dueMonthRow[0].period, propertyId });
  expect(dueDashboard.status).toBe(200);
  expect(dueDashboard.dashboard.summary.outstandingRent).toBe(15000);
  const foreignDashboardStatus = await page.evaluate(async property => {
    const response = await fetch(`/api/dashboard?propertyId=${encodeURIComponent(property)}`);
    return response.status;
  }, foreignPropertyId);
  expect(foreignDashboardStatus).toBe(404);
  const invalidDashboardStatus = await page.evaluate(async () => {
    const response = await fetch("/api/dashboard?month=2025-13&year=2025");
    return response.status;
  });
  expect(invalidDashboardStatus).toBe(400);
  await page.locator('.nav-link[data-page="Analytics"]').click();
  await expect(page.locator("#analyticsOutstandingChart")).toBeVisible();
  await page.locator("#analyticsProperty").selectOption(propertyId);
  await expect.poll(() => page.evaluate(() => new URLSearchParams(window.location.search).get("propertyId"))).toBe(propertyId);
  await expect(page.locator("#analyticsOutstandingChart")).toBeVisible();
  await page.locator('.nav-link[data-page="Overview"]').click();
  await expect(page.locator("#dashboardProperty")).toHaveValue(propertyId);
  const foreignDelete = await page.evaluate(async property => {
    const response = await fetch(`/api/properties/${encodeURIComponent(property)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: "{}"
    });
    return response.status;
  }, foreignPropertyId);
  expect(foreignDelete).toBe(404);
  const [foreignPreserved] = await connection.execute("SELECT id FROM properties WHERE id = ?", [foreignPropertyId]);
  expect(foreignPreserved).toHaveLength(1);

  await page.locator('.nav-link[data-page="Residents"]').click();
  const blockedDeactivation = await page.evaluate(async property => {
    const response = await fetch(`/api/properties/${encodeURIComponent(property)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ active: false })
    });
    return response.status;
  }, propertyId);
  expect(blockedDeactivation).toBe(409);
  await page.locator(`[data-stay-edit="${stayId}"]`).click();
  const stayForm = page.locator("#residentStayEditForm");
  await stayForm.getByLabel("Resident name").fill("Updated E2E Resident");
  await stayForm.getByLabel("Room").fill("B2");
  await stayForm.getByLabel("Bed").fill("2");
  await stayForm.getByLabel("Contracted amount").fill("16000");
  await stayForm.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("#residentStayEditDialog")).toBeHidden();
  const [updatedStay] = await connection.execute(
    "SELECT room, bed, contracted_price FROM stays WHERE id = ?",
    [stayId]
  );
  expect(updatedStay[0]).toMatchObject({ room: "B2", bed: "2", contracted_price: 16000 });
  const [updatedResident] = await connection.execute("SELECT full_name FROM residents WHERE id = ?", [residentProfileId]);
  expect(updatedResident[0].full_name).toBe("Updated E2E Resident");

  await page.locator('.nav-link[data-page="Properties"]').click();
  await page.locator("#propertySelect").selectOption(propertyId);
  await page.getByRole("button", { name: "Add room", exact: true }).click();
  await page.locator("[data-room-create-form] input[name='name']").fill("B2");
  await page.locator("[data-room-create-form]").getByRole("button", { name: "Create room" }).click();
  await expect(page.locator("[data-room-select]")).toContainText("B2");
  await page.locator("[data-bed-form-toggle]").click();
  await page.locator("[data-bed-create-form] input[name='labels']").fill("2, 3, 4");
  await page.locator("[data-bed-create-form]").getByRole("button", { name: "Add beds" }).click();
  await expect(page.locator(".room-bed-card.bed-occupied")).toContainText("Updated E2E Resident");
  await expect(page.locator(".room-bed-card.bed-available").filter({ hasText: "Bed 3" })).toBeVisible();
  await expect(page.locator(".room-bed-panel .room-bed-heading")).toContainText("3 sharing");
  await expect(page.locator(".room-inventory-summary")).toContainText("3 sharing");
  await page.locator('[data-room-sharing-filter="3"]').click();
  await expect(page.locator('[data-room-sharing-filter="3"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".room-selector-item")).toHaveCount(1);
  await page.locator('[data-room-sharing-filter="all"]').click();
  await expect(page.locator('[data-room-sharing-filter="all"]')).toHaveAttribute("aria-pressed", "true");
  const [occupiedInventoryBed] = await connection.execute(
    `SELECT property_room_beds.id FROM property_room_beds
     JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
     WHERE property_rooms.property_id = ? AND property_rooms.room_label = 'B2'
       AND property_room_beds.bed_label = '2'`,
    [propertyId]
  );
  const occupiedBedStatus = await page.evaluate(async bedId => {
    const response = await fetch(`/api/property-beds/${encodeURIComponent(bedId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ status: "maintenance" })
    });
    return response.status;
  }, occupiedInventoryBed[0].id);
  expect(occupiedBedStatus).toBe(409);
  await page.getByLabel("Bed 3 status").selectOption("maintenance");
  await expect(page.locator(".room-bed-card.bed-maintenance").filter({ hasText: "Bed 3" })).toBeVisible();
  const capacityConflict = await page.evaluate(async property => {
    const response = await fetch(`/api/properties/${encodeURIComponent(property)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ capacity: 1 })
    });
    return response.status;
  }, propertyId);
  expect(capacityConflict).toBe(409);
  await page.locator('.nav-link[data-page="Residents"]').click();

  await page.locator('.nav-link[data-page="Payments"]').click();
  const paymentCreateForm = page.locator("#recordPaymentForm");
  await expect(paymentCreateForm.locator('[name="amount"]')).toHaveCSS("min-height", "44px");
  await expect(paymentCreateForm.locator('[name="stayId"]')).toHaveCSS("min-height", "44px");
  await expect(paymentCreateForm.locator('[name="amount"]')).toHaveCSS("border-radius", "10px");
  await expect(paymentCreateForm.locator('[name="stayId"]')).toHaveCSS("font-size", "14px");
  await paymentCreateForm.getByLabel("Resident stay").selectOption(stayId);
  await paymentCreateForm.getByLabel("Amount").fill("700");
  await paymentCreateForm.getByLabel("Reference / note").fill("New test payment");
  await paymentCreateForm.getByRole("button", { name: "Save payment" }).click();
  await expect(page.locator("#moduleContent")).toContainText("New test payment");
  const [createdPayments] = await connection.execute(
    "SELECT id FROM stay_payment_history WHERE stay_id = ? AND label = 'New test payment'",
    [stayId]
  );
  expect(createdPayments).toHaveLength(1);
  createdPaymentId = createdPayments[0].id;

  const expenseCreateForm = page.locator("#recordExpenseForm");
  await expenseCreateForm.getByLabel("Property").selectOption(propertyId);
  await expenseCreateForm.getByLabel("Category").fill("Repairs");
  await expenseCreateForm.getByLabel("Description").fill("New test expense");
  await expenseCreateForm.getByLabel("Amount").fill("900");
  await expenseCreateForm.getByRole("button", { name: "Save expense" }).click();
  await expect(page.locator("#moduleContent")).toContainText("New test expense");
  const [createdExpenses] = await connection.execute(
    "SELECT id FROM property_expenses WHERE organization_id = ? AND description = 'New test expense'",
    [organizationId]
  );
  expect(createdExpenses).toHaveLength(1);
  createdExpenseId = createdExpenses[0].id;

  await page.locator(`[data-payment-edit="${paymentId}"]`).click();
  const paymentForm = page.locator("#paymentEditForm");
  await paymentForm.getByLabel("Reference / note").fill("Corrected receipt");
  await paymentForm.getByLabel("Amount").fill("16000");
  await paymentForm.getByLabel("Status").selectOption("Paid");
  await paymentForm.getByLabel("Correction reason").fill("Correcting the recorded amount using the signed receipt.");
  await paymentForm.getByRole("button", { name: "Save correction" }).click();
  await expect(page.locator("#paymentEditDialog")).toBeHidden();
  const [updatedPayment] = await connection.execute(
    "SELECT label, amount, status FROM stay_payment_history WHERE id = ?",
    [paymentId]
  );
  expect(updatedPayment[0]).toMatchObject({ label: "Corrected receipt", amount: 16000, status: "Paid" });
  const [paymentAudit] = await connection.execute(
    "SELECT reason, old_amount, new_amount FROM payment_audit_log WHERE payment_id = ?",
    [paymentId]
  );
  expect(paymentAudit[0]).toMatchObject({
    reason: "Correcting the recorded amount using the signed receipt.",
    old_amount: 15000,
    new_amount: 16000
  });

  await page.locator(`[data-expense-edit="${expenseId}"]`).click();
  const expenseForm = page.locator("#expenseEditForm");
  await expenseForm.getByLabel("Description").fill("Corrected utility bill");
  await expenseForm.getByLabel("Amount").fill("6000");
  await expenseForm.getByRole("button", { name: "Save correction" }).click();
  await expect(page.locator("#expenseEditDialog")).toBeHidden();
  const [updatedExpense] = await connection.execute(
    "SELECT description, amount FROM property_expenses WHERE id = ?",
    [expenseId]
  );
  expect(updatedExpense[0]).toMatchObject({ description: "Corrected utility bill", amount: 6000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  const expenseTableMetrics = await page.locator(".expense-table").evaluate(table => ({
    tableWidth: table.scrollWidth,
    viewportWidth: table.parentElement.clientWidth,
    tabIndex: table.parentElement.tabIndex
  }));
  expect(expenseTableMetrics.tableWidth).toBeGreaterThan(expenseTableMetrics.viewportWidth);
  expect(expenseTableMetrics.tabIndex).toBe(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.locator('.nav-link[data-page="Residents"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  const residentTableMetrics = await page.locator(".resident-table").evaluate(table => ({
    tableWidth: table.scrollWidth,
    viewportWidth: table.parentElement.clientWidth,
    tabIndex: table.parentElement.tabIndex
  }));
  expect(residentTableMetrics.tableWidth).toBeGreaterThan(residentTableMetrics.viewportWidth);
  expect(residentTableMetrics.tabIndex).toBe(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator(`[data-stay-end="${stayId}"]`).click();
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await page.locator("#confirmDialogCancel").click();
  await expect(page.locator(`[data-stay-edit="${stayId}"]`)).toHaveCount(1);
  await page.locator(`[data-stay-end="${stayId}"]`).click();
  await acceptConfirmation();
  await expect(page.locator(`[data-stay-edit="${stayId}"]`)).toHaveCount(0);
  const [endedStay] = await connection.execute("SELECT status FROM stays WHERE id = ?", [stayId]);
  expect(endedStay[0].status).toBe("ended");
  const [retainedPayment] = await connection.execute("SELECT id FROM stay_payment_history WHERE id = ?", [paymentId]);
  expect(retainedPayment).toHaveLength(1);

  await page.locator('.nav-link[data-page="Properties"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const propertySearch = page.locator("#propertySearch");
  await propertySearch.fill("E2E Empty Property");
  await expect(page.locator("#propertySearchCount")).toContainText("1 matching");
  await expect(page.locator("#propertySelect option")).toHaveCount(1);
  await expect(page.locator("#propertySelect")).toHaveValue(emptyPropertyId);
  await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get("propertySearch"))).toBe("E2E Empty Property");
  await propertySearch.fill("property does not exist");
  await expect(page.locator("#propertySelect")).toBeDisabled();
  await expect(page.locator(".property-filter-empty")).toHaveCount(0);
  await expect(page.locator("#propertySearchCount")).toContainText("0 matching");
  await propertySearch.fill("");
  await page.locator("#propertySelect").selectOption(propertyId);
  await expect(page.locator("#selectedPropertyName")).toHaveText("E2E Managed Property");
  await expect(page.locator(".room-bed-card.bed-available").filter({ hasText: "Bed 2" })).toBeVisible();
  await expect(page.locator(".room-bed-card.bed-maintenance").filter({ hasText: "Bed 3" })).toBeVisible();
  await page.locator(".property-detail-panel [data-property-settings]").click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Rates & notices");
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator(".stay-pricing-card")).toHaveCount(2);
  await expect(page.locator('#ratesForm [data-sharing-type="4"]')).toHaveCount(0);
  const dailyMealToggle = page.locator('[data-meal-toggle="day"]');
  await expect(dailyMealToggle).not.toBeChecked();
  await expect(dailyMealToggle.locator("xpath=..")).toHaveText("Meals");
  await expect(dailyMealToggle.locator("xpath=..").locator("small")).toHaveCount(0);
  const dailyAcToggle = page.locator('[data-ac-toggle="day"]');
  await expect(dailyAcToggle).not.toBeChecked();
  await expect(page.locator('[data-rate-id="3-day-without-food"]')).toBeVisible();
  await expect(page.locator('[data-rate-id="3-ac-day-without-food"]')).toBeHidden();
  const dailyNoMealRate = page.locator('[data-rate-id="3-day-without-food"]');
  await expect(dailyNoMealRate.locator('[name="price"]')).toHaveAttribute("placeholder", "0");
  await expect(dailyNoMealRate.locator('[name="deposit"]')).toHaveCSS("min-height", "44px");
  await expect(dailyNoMealRate.locator('[name="minimumStay"]')).toHaveCSS("min-height", "44px");
  await dailyNoMealRate.locator('[name="price"]').fill("9000");
  await dailyNoMealRate.locator('[name="enabled"]').check();
  await dailyMealToggle.locator("xpath=..").click();
  await expect(dailyMealToggle).toBeChecked();
  const dailyMealRate = page.locator('[data-rate-id="3-day-with-food"]');
  await dailyMealRate.locator('[name="price"]').fill("11000");
  await dailyMealRate.locator('[name="enabled"]').check();
  await dailyMealRate.locator("details").evaluate(details => { details.open = true; });
  await dailyMealRate.locator('[name="foodDetails"]').fill("Breakfast and dinner");
  await dailyAcToggle.check();
  await expect(page.locator('[data-rate-id="3-day-without-food"]')).toBeHidden();
  const dailyAcRate = page.locator('[data-rate-id="3-ac-day-with-food"]');
  await expect(dailyAcRate).toBeVisible();
  await dailyAcRate.locator('[name="price"]').fill("13000");
  await dailyAcRate.locator('[name="enabled"]').check();
  await dailyAcRate.locator('[name="foodDetails"]').fill("Breakfast and dinner");
  await dailyAcToggle.uncheck();
  await expect(dailyNoMealRate).toBeVisible();
  await expect(dailyNoMealRate.locator('[name="price"]')).toHaveValue("9000");
  await dailyMealToggle.locator("xpath=..").click();
  await expect(dailyMealToggle).not.toBeChecked();
  await expect(dailyMealRate.locator('[name="price"]')).toHaveValue("11000");
  const monthlyMealToggle = page.locator('[data-meal-toggle="month"]');
  await expect(monthlyMealToggle).not.toBeChecked();
  const monthlyThreeShareRate = page.locator('[data-rate-id="3-month-without-food"]');
  await monthlyThreeShareRate.locator('[name="price"]').fill("21000");
  await monthlyThreeShareRate.locator('[name="enabled"]').check();
  const monthlyAcToggle = page.locator('[data-ac-toggle="month"]');
  await monthlyAcToggle.check();
  const monthlyAcRate = page.locator('[data-rate-id="3-ac-month-without-food"]');
  await expect(monthlyAcRate).toBeVisible();
  await monthlyAcRate.locator('[name="price"]').fill("24000");
  await monthlyAcRate.locator('[name="enabled"]').check();
  await monthlyAcToggle.uncheck();
  await expect(monthlyThreeShareRate).toBeVisible();
  await expect(monthlyThreeShareRate.locator('[name="price"]')).toHaveValue("21000");
  await page.locator("#ratesForm").getByRole("button", { name: "Save pricing" }).click();
  await expect(page.locator("#toast")).toContainText("Pricing saved");
  const [savedRateRows] = await connection.execute(
    "SELECT rate_id, price, enabled, air_conditioned FROM pricing_options WHERE property_id = ?",
    [propertyId]
  );
  expect(savedRateRows).toHaveLength(16);
  expect(savedRateRows).toContainEqual(expect.objectContaining({ rate_id: "3-day-without-food", price: 9000, enabled: 1, air_conditioned: 0 }));
  expect(savedRateRows).toContainEqual(expect.objectContaining({ rate_id: "3-day-with-food", price: 11000, enabled: 1 }));
  expect(savedRateRows).toContainEqual(expect.objectContaining({ rate_id: "3-month-without-food", price: 21000, enabled: 1 }));
  expect(savedRateRows).toContainEqual(expect.objectContaining({ rate_id: "3-ac-day-with-food", price: 13000, enabled: 1, air_conditioned: 1 }));
  expect(savedRateRows).toContainEqual(expect.objectContaining({ rate_id: "3-ac-month-without-food", price: 24000, enabled: 1, air_conditioned: 1 }));
  const publishProperty = await page.evaluate(async property => {
    const response = await fetch(`/api/properties/${encodeURIComponent(property)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ published: true })
    });
    return response.status;
  }, propertyId);
  expect(publishProperty).toBe(200);
  await page.locator('.nav-link[data-page="Find a PG"]').click();
  await page.locator("#publicSearchForm input[name='q']").fill("E2E Managed Property");
  await page.locator("#publicSearchForm").getByRole("button", { name: "Search PGs" }).click();
  await page.locator('[data-view-property]').click();
  await expect(page.locator("#publicSharingType")).toBeVisible();
  await page.locator("#publicSharingType").selectOption("3");
  await expect(page.locator(".public-rates")).toContainText("Monthly Stay");
  await expect(page.locator(".public-rates")).toContainText("₹21,000");
  await expect(page.locator(".public-rates")).toContainText("AC");
  await expect(page.locator(".public-rates")).toContainText("Non-AC");
  await expect(page.locator(".public-rate input[type='number']")).toHaveCount(0);
  await page.locator('.nav-link[data-page="Properties"]').click();
  await page.locator("#propertySelect").selectOption(propertyId);
  await page.locator(".property-detail-panel [data-property-toggle]").click();
  await acceptConfirmation();
  await expect(page.locator(".property-detail-panel [data-property-toggle]")).toHaveAttribute("aria-label", "Activate E2E Managed Property");
  const [deactivated] = await connection.execute("SELECT is_active, published FROM properties WHERE id = ?", [propertyId]);
  expect(Boolean(deactivated[0].is_active)).toBe(false);
  expect(Boolean(deactivated[0].published)).toBe(false);
  const unavailableListing = await page.request.get(`/api/public/properties/management-${propertyId}`);
  expect(unavailableListing.status()).toBe(404);
  await page.locator(".property-detail-panel [data-property-delete]").click();
  await acceptConfirmation();
  await expect(page.locator("#toast")).toContainText("linked business or historical records");
  const [preservedProperty] = await connection.execute("SELECT id FROM properties WHERE id = ?", [propertyId]);
  expect(preservedProperty).toHaveLength(1);

  await page.locator("#propertySelect").selectOption(emptyPropertyId);
  await page.locator(".property-detail-panel [data-property-delete]").click();
  await acceptConfirmation();
  await expect(page.locator("#propertySelect option")).toHaveCount(1);
  const [deletedProperty] = await connection.execute("SELECT id FROM properties WHERE id = ?", [emptyPropertyId]);
  expect(deletedProperty).toHaveLength(0);
  expect(pageErrors).toEqual([]);
});
