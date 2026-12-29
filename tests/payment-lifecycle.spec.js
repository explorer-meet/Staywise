const { test, expect } = require("./qa-test");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mysql = require("mysql2/promise");
const auth = require("../auth");

const password = "E2ePayments!12345";
const ownerId = randomUUID();
const ownerEmail = `e2e-payment-owner-${ownerId}@staywise.test`;
const secondOwnerId = randomUUID();
const secondOwnerEmail = `e2e-payment-owner-${secondOwnerId}@staywise.test`;
const residentId = randomUUID();
const residentEmail = `e2e-payment-resident-${residentId}@staywise.test`;
const secondResidentId = randomUUID();
const secondResidentEmail = `e2e-payment-resident-${secondResidentId}@staywise.test`;
const residentProfileId = randomUUID();
const organizationId = randomUUID();
const secondOrganizationId = randomUUID();
const propertyId = randomUUID();
const stayId = randomUUID();
const ownerPendingPaymentId = randomUUID();
const rateId = "month-without-food";
let connection;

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

async function createUser(id, name, email, role, orgId = null) {
  await connection.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, '5551234567', ?, ?, 'active', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
    [id, name, email, auth.normalizeEmail(email), await auth.hashPassword(password), role, orgId]
  );
}

test.beforeAll(async () => {
  connection = await mysql.createConnection(localDatabaseConfig());
  await connection.beginTransaction();
  try {
    await connection.execute("INSERT INTO organizations (id, name) VALUES (?, 'Payment E2E Organization')", [organizationId]);
    await connection.execute("INSERT INTO organizations (id, name) VALUES (?, 'Foreign Payment Organization')", [secondOrganizationId]);
    await createUser(ownerId, "Payment E2E Owner", ownerEmail, "owner", organizationId);
    await createUser(secondOwnerId, "Other Payment Owner", secondOwnerEmail, "owner", secondOrganizationId);
    await createUser(residentId, "Payment E2E Resident", residentEmail, "resident");
    await createUser(secondResidentId, "Other Payment Resident", secondResidentEmail, "resident");
    await connection.execute(
      `INSERT INTO properties (id, organization_id, slug, name, location, city, capacity)
       VALUES (?, ?, ?, 'Payment Test PG', '101 Test Road', 'Test City', 8)`,
      [propertyId, organizationId, `payment-${propertyId}`]
    );
    await connection.execute(
      `INSERT INTO pricing_options
       (property_id, rate_id, label, period, food_included, enabled, price, deposit, minimum_stay, food_details)
       VALUES (?, ?, 'Monthly room', 'month', FALSE, TRUE, 12500, 0, 1, '')`,
      [propertyId, rateId]
    );
    await connection.execute(
      "INSERT INTO residents (id, full_name, phone, user_id) VALUES (?, 'Payment E2E Resident', '5551234567', ?)",
      [residentProfileId, residentId]
    );
    await connection.execute(
      `INSERT INTO stays (id, resident_id, property_id, room, bed, status, plan_id, contracted_price, start_date, next_due_date)
       VALUES (?, ?, ?, 'P1', 'Bed A', 'active', ?, 12500, CURRENT_DATE, CURRENT_DATE)`,
      [stayId, residentProfileId, propertyId, rateId]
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
      await connection.execute("DELETE FROM auth_sessions WHERE user_id IN (?, ?, ?, ?)", [ownerId, secondOwnerId, residentId, secondResidentId]);
      await connection.execute("DELETE FROM stays WHERE id = ?", [stayId]);
      await connection.execute("DELETE FROM residents WHERE id = ?", [residentProfileId]);
      await connection.execute("DELETE FROM pricing_options WHERE property_id = ?", [propertyId]);
      await connection.execute("DELETE FROM properties WHERE id = ?", [propertyId]);
      await connection.execute("DELETE FROM users WHERE id IN (?, ?, ?, ?)", [ownerId, secondOwnerId, residentId, secondResidentId]);
      await connection.execute("DELETE FROM organizations WHERE id IN (?, ?)", [organizationId, secondOrganizationId]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    await connection.end();
  }
});

async function signIn(page, email) {
  await page.goto("/?auth=login");
  const form = page.locator("#authForm");
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#app")).toBeVisible();
}

test("DEMO rent lifecycle, idempotency, receipts and tenant/owner authorization", async ({ page, browser }, testInfo) => {
  const keys = [];
  const settlementKeys = [];
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("request", request => {
    if (request.url().endsWith("/api/occupier/payments") && request.method() === "POST") {
      keys.push(JSON.parse(request.postData()).idempotencyKey);
    }
    if (request.url().endsWith(`/api/occupier/payments/${ownerPendingPaymentId}/pay`) && request.method() === "POST") {
      settlementKeys.push(JSON.parse(request.postData()).idempotencyKey);
    }
  });
  await connection.execute(
    `INSERT INTO stay_payment_history
      (id, stay_id, label, payment_date, amount, status, payment_type, recorded_by, transaction_reference, payment_method)
     VALUES (?, ?, 'Owner-recorded pending charge', CURRENT_DATE(), 1800, 'Pending', 'other', ?, ?, 'manual')`,
    [ownerPendingPaymentId, stayId, ownerId, `MAN-${ownerPendingPaymentId}`]
  );
  await signIn(page, residentEmail);
  await expect(page.locator("#demoRentPaymentForm")).toBeVisible();
  await expect(page.locator("#moduleContent")).toContainText("No gateway is configured");
  const ownerPendingRow = page.locator(".payment-history-row").filter({ hasText: "Owner-recorded pending charge" });
  await expect(ownerPendingRow.locator("[data-pay-existing-payment]")).toHaveText("Pay now (DEMO)");
  await ownerPendingRow.locator("[data-pay-existing-payment]").click();
  await expect(ownerPendingRow.locator(".payment-status")).toHaveText("Paid");
  await expect(ownerPendingRow).toContainText("DEMO / SIMULATED");
  const [[settledOwnerPayment]] = await connection.execute(
    "SELECT status, payment_method, is_demo, idempotency_key FROM stay_payment_history WHERE id = ?",
    [ownerPendingPaymentId]
  );
  expect(settledOwnerPayment.status).toBe("Paid");
  expect(settledOwnerPayment.payment_method).toBe("DEMO");
  expect(Boolean(settledOwnerPayment.is_demo)).toBe(true);
  expect(settledOwnerPayment.idempotency_key).toBe(settlementKeys[0]);
  const [[settlementAuditCount]] = await connection.execute(
    "SELECT COUNT(*) AS count FROM payment_audit_log WHERE payment_id = ? AND new_status = 'Paid'",
    [ownerPendingPaymentId]
  );
  expect(Number(settlementAuditCount.count)).toBe(1);
  const settledReceipt = await page.evaluate(async paymentId => {
    const response = await fetch(`/api/occupier/payments/${paymentId}/receipt.pdf`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, body: String.fromCharCode(...bytes) };
  }, ownerPendingPaymentId);
  expect(settledReceipt.status).toBe(200);
  expect(settledReceipt.body).toContain("DEMO ONLY - NO MONEY WAS TRANSFERRED");
  const repeatedSettlement = await page.evaluate(async ({ paymentId, key, csrf }) => {
    const response = await fetch(`/api/occupier/payments/${paymentId}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ idempotencyKey: key })
    });
    return { status: response.status, body: await response.json() };
  }, {
    paymentId: ownerPendingPaymentId,
    key: settlementKeys[0],
    csrf: await page.evaluate(() => state.csrfToken)
  });
  expect(repeatedSettlement.status).toBe(200);
  expect(repeatedSettlement.body.settled).toBe(false);
  const [[settledRowCount]] = await connection.execute("SELECT COUNT(*) AS count FROM stay_payment_history WHERE id = ?", [ownerPendingPaymentId]);
  expect(Number(settledRowCount.count)).toBe(1);
  const [[initialStay]] = await connection.execute("SELECT next_due_date FROM stays WHERE id = ?", [stayId]);
  const initialDueDate = String(initialStay.next_due_date).slice(0, 10);
  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
    await page.setViewportSize({ width, height });
    if (width <= 840) {
      await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
    }
    const formBounds = await page.locator("#demoRentPaymentForm").boundingBox();
    expect(formBounds.x).toBeGreaterThanOrEqual(0);
    expect(formBounds.x + formBounds.width).toBeLessThanOrEqual(width);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, `Tenant payment screen overflows at ${width}px`).toBeLessThanOrEqual(width);
    if (width === 390) await page.screenshot({ path: testInfo.outputPath("tenant-payment-mobile.png"), fullPage: true, animations: "disabled" });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  const form = page.locator("#demoRentPaymentForm");
  await form.locator("[name='outcome']").selectOption("failed");
  await form.getByRole("button", { name: "Pay rent (DEMO)" }).click();
  await expect(page.locator(".payment-history")).toContainText("Failed");
  const [[dueAfterFailure]] = await connection.execute("SELECT next_due_date FROM stays WHERE id = ?", [stayId]);
  expect(String(dueAfterFailure.next_due_date).slice(0, 10)).toBe(initialDueDate);

  await page.locator("#demoRentPaymentForm [name='outcome']").selectOption("pending");
  await page.locator("#demoRentPaymentForm").getByRole("button", { name: "Pay rent (DEMO)" }).click();
  await expect(page.locator("[data-cancel-demo-payment]")).toBeVisible();
  const [[dueWhilePending]] = await connection.execute("SELECT next_due_date FROM stays WHERE id = ?", [stayId]);
  expect(String(dueWhilePending.next_due_date).slice(0, 10)).toBe(initialDueDate);
  await page.locator("[data-cancel-demo-payment]").click();
  await expect(page.locator(".payment-history")).toContainText("Cancelled");

  await page.locator("#demoRentPaymentForm [name='outcome']").selectOption("success");
  await page.locator("#demoRentPaymentForm").getByRole("button", { name: "Pay rent (DEMO)" }).click();
  await expect(page.locator(".payment-history .payment-status.paid").first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("tenant-payment-history-mobile.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 1280, height: 900 });
  const [[paidPayment]] = await connection.execute(
    "SELECT id, transaction_reference, idempotency_key, amount, billing_period FROM stay_payment_history WHERE stay_id = ? AND status = 'Paid' AND is_demo = TRUE AND billing_period IS NOT NULL",
    [stayId]
  );
  expect(paidPayment.amount).toBe(12500);
  expect(paidPayment.transaction_reference).toMatch(/^DEMO-/);
  expect(paidPayment.billing_period).toMatch(/^\d{4}-\d{2}$/);
  expect(keys).toHaveLength(3);

  const [[advancedStay]] = await connection.execute(
    "SELECT next_due_date > CURRENT_DATE AS advanced FROM stays WHERE id = ?",
    [stayId]
  );
  expect(Boolean(advancedStay.advanced)).toBe(true);

  const duplicate = await page.evaluate(async ({ key, csrf }) => {
    const response = await fetch("/api/occupier/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ idempotencyKey: key, outcome: "success" })
    });
    return { status: response.status, body: await response.json() };
  }, { key: keys[2], csrf: await page.evaluate(() => state.csrfToken) });
  expect(duplicate.status).toBe(200);
  expect(duplicate.body.created).toBe(false);
  expect(duplicate.body.payment.id).toBe(paidPayment.id);
  const [[paymentCount]] = await connection.execute("SELECT COUNT(*) AS count FROM stay_payment_history WHERE stay_id = ?", [stayId]);
  expect(Number(paymentCount.count)).toBe(4);
  const [storedStatuses] = await connection.execute(
    "SELECT status FROM stay_payment_history WHERE stay_id = ? AND is_demo = TRUE ORDER BY created_at",
    [stayId]
  );
  expect(storedStatuses.map(row => row.status).sort()).toEqual(["Cancelled", "Failed", "Paid", "Paid"]);

  const residentReceipt = await page.evaluate(async paymentId => {
    const response = await fetch(`/api/occupier/payments/${paymentId}/receipt.pdf`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get("content-type"), body: String.fromCharCode(...bytes) };
  }, paidPayment.id);
  expect(residentReceipt.status).toBe(200);
  expect(residentReceipt.type).toBe("application/pdf");
  expect(residentReceipt.body).toContain("%PDF-1.4");
  expect(residentReceipt.body).toContain("DEMO ONLY - NO MONEY WAS TRANSFERRED");
  expect(residentReceipt.body).toContain("Payment E2E Resident");
  expect(residentReceipt.body).toContain("Payment Test PG");
  expect(residentReceipt.body).toContain("INR 12,500");
  const [receiptDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(`.payment-history a[href="/api/occupier/payments/${paidPayment.id}/receipt.pdf"]`).click()
  ]);
  expect(receiptDownload.suggestedFilename()).toMatch(/^receipt-.*\.pdf$/);
  expect(await receiptDownload.path()).toBeTruthy();
  const [[failedPayment]] = await connection.execute(
    "SELECT id FROM stay_payment_history WHERE stay_id = ? AND status = 'Failed' AND is_demo = TRUE",
    [stayId]
  );
  const failedReceiptStatus = await page.evaluate(async paymentId =>
    (await fetch(`/api/occupier/payments/${paymentId}/receipt.pdf`)).status, failedPayment.id);
  expect(failedReceiptStatus).toBe(409);

  const ownerPage = await browser.newPage();
  await signIn(ownerPage, ownerEmail);
  await ownerPage.locator('.nav-link[data-page="Payments"]').click();
  await expect(ownerPage.locator(".finance-metrics")).toContainText("Successful payments");
  await expect(ownerPage.locator("#paymentRows")).toContainText(paidPayment.transaction_reference);
  await expect(ownerPage.locator("#paymentRows")).toContainText(`MAN-${ownerPendingPaymentId}`);
  await ownerPage.locator("#rentMonthFilter").fill(paidPayment.billing_period);
  await expect(ownerPage.locator("#rentReportCollected")).toContainText("12,500");
  await expect(ownerPage.locator("#rentTenantRows")).toContainText("Payment E2E Resident");
  await ownerPage.locator("#rentTenantStatus").selectOption("Paid");
  await expect(ownerPage.locator("#rentTenantRows")).toContainText("Paid");
  await ownerPage.locator("#rentTenantSearch").fill("no matching tenant");
  await expect(ownerPage.locator("#rentTenantRows")).toContainText("No tenants match these filters");
  await ownerPage.locator("#rentTenantSearch").fill("");
  await ownerPage.locator("#rentTenantStatus").selectOption("");
  await ownerPage.locator("#paymentMonthFilter").fill(paidPayment.billing_period);
  await expect(ownerPage.locator("#paymentRows")).toContainText(paidPayment.transaction_reference);
  const manualPaymentForm = ownerPage.locator("#recordPaymentForm");
  await manualPaymentForm.locator('[name="type"]').selectOption("other");
  await manualPaymentForm.locator('[name="amount"]').fill("700");
  await manualPaymentForm.locator('[name="status"]').selectOption("Pending");
  await manualPaymentForm.locator('[name="paymentMethod"]').selectOption("upi");
  await manualPaymentForm.locator('[name="label"]').fill("Rent tracker method check");
  await manualPaymentForm.getByRole("button", { name: "Save payment" }).click();
  const manualMethodRow = ownerPage.locator("#paymentRows tr").filter({ hasText: "Rent tracker method check" });
  await expect(manualMethodRow).toContainText("upi");
  await expect(manualMethodRow).toContainText("MAN-");
  const [[savedMethod]] = await connection.execute(
    "SELECT payment_method FROM stay_payment_history WHERE stay_id = ? AND label = 'Rent tracker method check'",
    [stayId]
  );
  expect(savedMethod.payment_method).toBe("upi");
  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
    await ownerPage.setViewportSize({ width, height });
    if (width <= 840) {
      await expect.poll(() => ownerPage.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
    }
    const scrollWidth = await ownerPage.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, `Owner payment list overflows at ${width}px`).toBeLessThanOrEqual(width);
    if (width === 390) {
      const tableMetrics = await ownerPage.locator("#paymentRows").evaluate(row => {
        const table = row.closest("table");
        const wrapper = table.parentElement;
        return { tableWidth: table.scrollWidth, viewportWidth: wrapper.clientWidth, tabIndex: wrapper.tabIndex };
      });
      expect(tableMetrics.tableWidth).toBeGreaterThan(tableMetrics.viewportWidth);
      expect(tableMetrics.tabIndex).toBe(0);
      await ownerPage.screenshot({ path: testInfo.outputPath("owner-payments-mobile.png"), fullPage: true, animations: "disabled" });
    }
  }
  await ownerPage.setViewportSize({ width: 1280, height: 900 });
  const immutableEdit = await ownerPage.evaluate(async ({ paymentId, csrf }) => {
    const response = await fetch(`/api/payments/${paymentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({
        label: "Attempted edit",
        amount: 1,
        date: new Date().toISOString().slice(0, 10),
        type: "rent",
        status: "Paid",
        reason: "Must not edit a completed demo transaction."
      })
    });
    return response.status;
  }, { paymentId: paidPayment.id, csrf: await ownerPage.evaluate(() => state.csrfToken) });
  expect(immutableEdit).toBe(409);
  await ownerPage.locator("#paymentStatusFilter").selectOption("Failed");
  await expect(ownerPage.locator("#paymentRows tr")).toHaveCount(1);
  await expect(ownerPage.locator("#paymentRows")).toContainText("Failed");
  await ownerPage.locator("#paymentStatusFilter").selectOption("");
  const paidRow = ownerPage.locator("#paymentRows tr").filter({ hasText: paidPayment.transaction_reference });
  await paidRow.getByRole("button", { name: "Details" }).click();
  await expect(ownerPage.locator("#paymentDetailDialog")).toContainText("Simulated locally. No money was transferred.");
  const ownerReceipt = await ownerPage.evaluate(async paymentId => {
    const response = await fetch(`/api/owner/payments/${paymentId}/receipt.pdf`);
    return { status: response.status, type: response.headers.get("content-type") };
  }, paidPayment.id);
  expect(ownerReceipt).toEqual({ status: 200, type: "application/pdf" });

  const otherResidentPage = await browser.newPage();
  await signIn(otherResidentPage, secondResidentEmail);
  const residentDenied = await otherResidentPage.evaluate(async paymentId => {
    const response = await fetch(`/api/occupier/payments/${paymentId}/receipt.pdf`);
    return response.status;
  }, paidPayment.id);
  expect(residentDenied).toBe(404);
  const paymentDenied = await otherResidentPage.evaluate(async ({ paymentId, csrf }) => {
    const response = await fetch(`/api/occupier/payments/${paymentId}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ idempotencyKey: crypto.randomUUID() })
    });
    return response.status;
  }, { paymentId: ownerPendingPaymentId, csrf: await otherResidentPage.evaluate(() => state.csrfToken) });
  expect(paymentDenied).toBe(403);

  const otherOwnerPage = await browser.newPage();
  await signIn(otherOwnerPage, secondOwnerEmail);
  const ownerDenied = await otherOwnerPage.evaluate(async paymentId => {
    const response = await fetch(`/api/owner/payments/${paymentId}`);
    return response.status;
  }, paidPayment.id);
  expect(ownerDenied).toBe(404);
  expect(pageErrors).toEqual([]);
  await ownerPage.close();
  await otherResidentPage.close();
  await otherOwnerPage.close();
});
