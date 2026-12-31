const { test, expect } = require("./qa-test");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mysql = require("mysql2/promise");
const auth = require("../auth");

const ownerPassword = "E2eOwner!23456";
const ownerEmail = `e2e-owner-${randomUUID()}@staywise.test`;
const secondOwnerEmail = `e2e-owner-${randomUUID()}@staywise.test`;
const ownerId = randomUUID();
const secondOwnerId = randomUUID();
const organizationId = randomUUID();
const secondOrganizationId = randomUUID();
const pendingOwnerId = randomUUID();
const pendingOrganizationId = randomUUID();
const rejectedOwnerId = randomUUID();
const rejectedOrganizationId = randomUUID();
const propertyId = randomUUID();
const secondPropertyId = randomUUID();
const retainedTicket = {
  id: randomUUID(),
  number: `HIST-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`,
  propertyId: randomUUID(),
  stayId: `history-stay-${randomUUID()}`,
  residentProfileId: `history-resident-${randomUUID()}`,
  residentUserId: randomUUID(),
  residentEmail: `e2e-history-resident-${randomUUID()}@staywise.test`,
  rateId: `history-rate-${randomUUID()}`,
  updateId: randomUUID()
};
const passwordRoleFixtures = {
  staff: { id: randomUUID(), staffId: `password-staff-${randomUUID()}`, email: `e2e-password-staff-${randomUUID()}@staywise.test` },
  resident: { id: randomUUID(), residentId: `password-resident-${randomUUID()}`, email: `e2e-password-resident-${randomUUID()}@staywise.test` },
  admin: { id: randomUUID(), email: `e2e-password-admin-${randomUUID()}@staywise.test` }
};
let connection;
let staffEmail;
let invitationId;
let invitationUrl;
let directoryProfileStaffId;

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

async function createOwnerFixture(userId, orgId, property, email, organizationName) {
  await connection.execute("INSERT INTO organizations (id, name) VALUES (?, ?)", [orgId, organizationName]);
  await connection.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, '', ?, 'owner', 'active', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
    [userId, "E2E Owner", email, auth.normalizeEmail(email), await auth.hashPassword(ownerPassword), orgId]
  );
  await connection.execute(
    `INSERT INTO properties (id, organization_id, slug, name, location, city)
     VALUES (?, ?, ?, ?, 'Local test address', 'Test City')`,
    [property.id, orgId, property.slug, property.name]
  );
}

async function createPendingOwnerFixture(userId, orgId, email, organizationName) {
  await connection.execute("INSERT INTO organizations (id, name) VALUES (?, ?)", [orgId, organizationName]);
  await connection.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, '', ?, 'owner', 'pending_review', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
    [userId, "Pending E2E Owner", email, auth.normalizeEmail(email), await auth.hashPassword(ownerPassword), orgId]
  );
  await connection.execute(
    `INSERT INTO owner_verification_requests (id, user_id, organization_id, status, submitted_at)
     VALUES (?, ?, ?, 'pending', UTC_TIMESTAMP(3))`,
    [randomUUID(), userId, orgId]
  );
}

async function createPasswordRoleFixtures() {
  const passwordHash = await auth.hashPassword(ownerPassword);
  const staff = passwordRoleFixtures.staff;
  await connection.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, 'E2E Password Staff', ?, ?, '', ?, 'staff', 'active', ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
    [staff.id, staff.email, auth.normalizeEmail(staff.email), passwordHash, secondOrganizationId]
  );
  await connection.execute(
    "INSERT INTO staff (id, name, role, active, user_id) VALUES (?, 'E2E Password Staff', 'Property assistant', TRUE, ?)",
    [staff.staffId, staff.id]
  );
  await connection.execute("INSERT INTO staff_properties (staff_id, property_id) VALUES (?, ?)", [staff.staffId, secondPropertyId]);

  const resident = passwordRoleFixtures.resident;
  await connection.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, 'E2E Password Resident', ?, ?, '', ?, 'resident', 'active', NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
    [resident.id, resident.email, auth.normalizeEmail(resident.email), passwordHash]
  );
  await connection.execute(
    "INSERT INTO residents (id, full_name, phone, user_id) VALUES (?, 'E2E Password Resident', '', ?)",
    [resident.residentId, resident.id]
  );

  const admin = passwordRoleFixtures.admin;
  await connection.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, 'E2E Password Admin', ?, ?, '', ?, 'admin', 'active', NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
    [admin.id, admin.email, auth.normalizeEmail(admin.email), passwordHash]
  );
}

test.beforeAll(async () => {
  connection = await mysql.createConnection(localDatabaseConfig());
  await connection.beginTransaction();
  try {
    await createOwnerFixture(ownerId, organizationId, {
      id: propertyId, slug: `e2e-${propertyId}`, name: "E2E Property One"
    }, ownerEmail, "E2E Organization One");
    await createOwnerFixture(secondOwnerId, secondOrganizationId, {
      id: secondPropertyId, slug: `e2e-${secondPropertyId}`, name: "E2E Property Two"
    }, secondOwnerEmail, "E2E Organization Two");
    await createPendingOwnerFixture(pendingOwnerId, pendingOrganizationId, `e2e-pending-${pendingOwnerId}@staywise.test`, "E2E Pending Organization");
    await createPendingOwnerFixture(rejectedOwnerId, rejectedOrganizationId, `e2e-rejected-${rejectedOwnerId}@staywise.test`, "E2E Rejected Organization");
    await createPasswordRoleFixtures();
    await connection.execute(
      `INSERT INTO properties (id, organization_id, slug, name, location, city)
       VALUES (?, ?, ?, 'E2E History Property', 'Local test address', 'Test City')`,
      [retainedTicket.propertyId, secondOrganizationId, `history-${retainedTicket.propertyId}`]
    );
    await connection.execute(
      "INSERT INTO staff_properties (staff_id, property_id) VALUES (?, ?)",
      [passwordRoleFixtures.staff.staffId, retainedTicket.propertyId]
    );
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, 'E2E History Resident', ?, ?, '', ?, 'resident', 'active', NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      [retainedTicket.residentUserId, retainedTicket.residentEmail, auth.normalizeEmail(retainedTicket.residentEmail), await auth.hashPassword(ownerPassword)]
    );
    await connection.execute(
      "INSERT INTO residents (id, full_name, phone, user_id) VALUES (?, 'E2E History Resident', '', ?)",
      [retainedTicket.residentProfileId, retainedTicket.residentUserId]
    );
    await connection.execute(
      `INSERT INTO pricing_options
       (property_id, rate_id, label, period, food_included, enabled, price, deposit, minimum_stay, food_details)
       VALUES (?, ?, 'History test rate', 'month', FALSE, TRUE, 1000, 0, 1, '')`,
      [retainedTicket.propertyId, retainedTicket.rateId]
    );
    await connection.execute(
      `INSERT INTO stays
       (id, resident_id, property_id, room, bed, status, plan_id, contracted_price, start_date, next_due_date)
       VALUES (?, ?, ?, 'History Room', 'Bed 1', 'active', ?, 1000, CURRENT_DATE(), CURRENT_DATE())`,
      [retainedTicket.stayId, retainedTicket.residentProfileId, retainedTicket.propertyId, retainedTicket.rateId]
    );
    await connection.execute(
      `INSERT INTO service_requests
       (id, ticket_number, stay_id, property_id, resident_name, room, category, subject, message,
        priority, access_permission, status, assigned_staff_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'E2E History Resident', 'History Room', 'Maintenance',
        'Completed maintenance history', 'Keep this completed request available to the assigned worker.',
        'normal', FALSE, 'closed', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [retainedTicket.id, retainedTicket.number, retainedTicket.stayId, retainedTicket.propertyId, passwordRoleFixtures.staff.staffId]
    );
    await connection.execute(
      `INSERT INTO service_request_updates
       (id, service_request_id, actor_role, actor_name, from_status, to_status, message, created_at)
       VALUES (?, ?, 'resident', 'E2E History Resident', 'resolved', 'closed',
        'Resident confirmed the completed work.', CURRENT_TIMESTAMP(3))`,
      [retainedTicket.updateId, retainedTicket.id]
    );
    const directoryPasswordHash = await auth.hashPassword(ownerPassword);
    for (let index = 0; index < 11; index++) {
      const directoryUserId = randomUUID();
      const directoryStaffId = `directory-${randomUUID()}`;
      if (index === 0) directoryProfileStaffId = directoryStaffId;
      const email = `directory-${index}-${directoryUserId}@staywise.test`;
      const name = `Directory Staff ${String(index).padStart(2, "0")}`;
      await connection.execute(
        `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, '5550100100', ?, 'staff', 'active', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
        [directoryUserId, name, email, auth.normalizeEmail(email), directoryPasswordHash, organizationId]
      );
      await connection.execute(
        "INSERT INTO staff (id, name, role, active, user_id) VALUES (?, ?, 'Property assistant', TRUE, ?)",
        [directoryStaffId, name, directoryUserId]
      );
      await connection.execute("INSERT INTO staff_properties (staff_id, property_id) VALUES (?, ?)", [directoryStaffId, propertyId]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
});

test("completed service requests remain visible to the assigned worker and PG owner", async ({ browser }) => {
  const staffPage = await browser.newPage();
  await signInAs(staffPage, passwordRoleFixtures.staff.email, ownerPassword);
  const staffTicket = staffPage.locator(".staff-ticket").filter({ hasText: retainedTicket.number });
  await expect(staffTicket).toContainText("Completed maintenance history");
  await expect(staffTicket).toContainText("Closed");
  await expect(staffTicket).toContainText("retained in request history");
  await expect(staffTicket.locator("textarea")).toHaveCount(0);

  const ownerPage = await browser.newPage();
  await signInAsOwner(ownerPage, secondOwnerEmail);
  await ownerPage.locator('.nav-link[data-page="Operations"]').click();
  await expect(ownerPage.locator("#ticketStatusFilter")).toHaveValue("all");
  await expect(ownerPage.locator(".owner-ticket")).toContainText(retainedTicket.number);
  await expect(ownerPage.locator(".owner-ticket")).toContainText("Closed");
  await staffPage.close();
  await ownerPage.close();
});

test.afterAll(async () => {
  if (!connection) return;
  try {
    const [staffRows] = await connection.execute(
      "SELECT staff.id, staff.user_id FROM staff JOIN users ON users.id = staff.user_id WHERE users.organization_id IN (?, ?)",
      [organizationId, secondOrganizationId]
    );
    const staffIds = staffRows.map(row => row.id);
    const userIds = [ownerId, secondOwnerId, pendingOwnerId, rejectedOwnerId, retainedTicket.residentUserId, ...Object.values(passwordRoleFixtures).map(account => account.id), ...staffRows.map(row => row.user_id)];
    const organizationIds = [organizationId, secondOrganizationId, pendingOrganizationId, rejectedOrganizationId];
    await connection.beginTransaction();
    try {
      if (userIds.length) {
        await connection.query(`DELETE FROM auth_sessions WHERE user_id IN (${userIds.map(() => "?").join(",")})`, userIds);
      }
      await connection.execute("DELETE FROM service_request_updates WHERE service_request_id = ?", [retainedTicket.id]);
      await connection.execute("DELETE FROM service_requests WHERE id = ?", [retainedTicket.id]);
      await connection.execute("DELETE FROM stays WHERE id = ?", [retainedTicket.stayId]);
      await connection.execute("DELETE FROM residents WHERE id = ?", [retainedTicket.residentProfileId]);
      await connection.execute("DELETE FROM pricing_options WHERE property_id = ? AND rate_id = ?", [retainedTicket.propertyId, retainedTicket.rateId]);
      await connection.execute("DELETE FROM staff_properties WHERE staff_id = ? AND property_id = ?", [passwordRoleFixtures.staff.staffId, retainedTicket.propertyId]);
      await connection.execute("DELETE FROM properties WHERE id = ?", [retainedTicket.propertyId]);
      await connection.query(
        `DELETE FROM platform_admin_audit_log WHERE organization_id IN (${organizationIds.map(() => "?").join(",")})
         OR target_id IN (${userIds.map(() => "?").join(",")})`,
        [...organizationIds, ...userIds]
      );
      await connection.query(
        `DELETE FROM owner_verification_requests WHERE organization_id IN (${organizationIds.map(() => "?").join(",")})`,
        organizationIds
      );
      await connection.execute("DELETE FROM organization_invitations WHERE organization_id IN (?, ?)", [organizationId, secondOrganizationId]);
      await connection.execute("DELETE FROM residents WHERE user_id = ?", [passwordRoleFixtures.resident.id]);
      if (staffIds.length) {
        await connection.query(`DELETE FROM staff_properties WHERE staff_id IN (${staffIds.map(() => "?").join(",")})`, staffIds);
        await connection.query(`DELETE FROM staff WHERE id IN (${staffIds.map(() => "?").join(",")})`, staffIds);
      }
      await connection.query(`DELETE FROM users WHERE id IN (${userIds.map(() => "?").join(",")})`, userIds);
      await connection.execute("DELETE FROM properties WHERE id IN (?, ?)", [propertyId, secondPropertyId]);
      await connection.query(`DELETE FROM organizations WHERE id IN (${organizationIds.map(() => "?").join(",")})`, organizationIds);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    await connection.end();
  }
});

async function signInAsOwner(page, email = ownerEmail) {
  await page.goto("/?auth=login");
  const form = page.locator("#authForm");
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password", { exact: true }).fill(ownerPassword);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#authView")).toBeHidden();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Overview");
}

async function signInAs(page, email, password) {
  await page.goto("/?auth=login");
  const form = page.locator("#authForm");
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password", { exact: true }).fill(password);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#authView")).toBeHidden();
}

async function seedSessionCookie(page, userId) {
  await page.goto("/");
  const token = randomUUID().replace(/-/g, "");
  await connection.execute(
    `INSERT INTO auth_sessions (id, user_id, token_hash, csrf_token, created_at, expires_at, last_seen_at, user_agent)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3), DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 DAY), UTC_TIMESTAMP(3), 'Playwright session fixture')`,
    [randomUUID(), userId, auth.sha256(token), auth.sha256(randomUUID())]
  );
  const origin = await page.evaluate(() => window.location.origin);
  await page.context().addCookies([{ name: "staywise_session", value: token, url: origin, httpOnly: true, sameSite: "Strict" }]);
  const sessionUser = await page.evaluate(async () => (await (await fetch("/api/auth/session")).json()).user);
  expect(sessionUser.id).toBe(userId);
}

async function openStaffManagement(page) {
  await page.getByRole("button", { name: /Staff management/ }).click();
  await expect(page.getByRole("heading", { name: "Manage your staff" })).toBeVisible();
}

async function createInvitation(page, email) {
  const form = page.locator("#staffInviteForm");
  const activationLink = page.locator("#staffEmailPreview a[href]");
  const previousHref = await activationLink.count() ? await activationLink.getAttribute("href") : null;
  await form.getByLabel("Full name").fill("E2E Staff Member");
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Mobile number").fill("9876543210");
  await form.getByLabel(/Role \/ designation/).fill("Property coordinator");
  await form.locator("#inviteProperty").selectOption(propertyId);
  await form.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByRole("heading", { name: "Local email preview" })).toBeVisible();
  await expect(page.locator("#staffEmailPreview dl dd").first()).toHaveText(email);
  const invitationRow = page.locator(".staff-directory-row").filter({ hasText: email });
  await expect(invitationRow.locator(".staff-delivery-status")).toHaveText("Email not sent · local preview only");
  await expect.poll(async () => activationLink.getAttribute("href")).not.toBe(previousHref);
  const href = await activationLink.getAttribute("href");
  const id = await invitationRow.locator("[data-invitation-preview]").getAttribute("data-invitation-preview");
  return { href, id };
}

async function getInvitationTokenStatus(page, invitationUrl) {
  const token = new URL(invitationUrl).searchParams.get("token");
  const result = await page.evaluate(async invitationToken => {
    const response = await fetch(`/api/staff-invitations/${encodeURIComponent(invitationToken)}`);
    return { status: response.status, body: await response.json() };
  }, token);
  return result;
}

test("custom amenities are shared across owners without sharing property selections", async ({ page, browser }) => {
  const amenity = `Amenity ${randomUUID()}`;
  const secondContext = await browser.newContext();
  try {
    await signInAsOwner(page);
    await page.goto("/?page=Rates%20%26%20notices");
    const form = page.locator("#propertySettingsForm");
    await form.getByLabel("Other amenities").fill(amenity);
    await form.getByRole("button", { name: "Add to amenities" }).click();
    const firstSave = page.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith(`/api/properties/${propertyId}`));
    await form.getByRole("button", { name: "Save PG profile" }).click();
    expect((await firstSave).status()).toBe(200);
    await expect(form.getByLabel(amenity, { exact: true })).toBeChecked();

    const secondPage = await secondContext.newPage();
    await signInAsOwner(secondPage, secondOwnerEmail);
    await secondPage.goto("/?page=Rates%20%26%20notices");
    const secondForm = secondPage.locator("#propertySettingsForm");
    await expect(secondForm.getByLabel(amenity, { exact: true })).not.toBeChecked();
    await form.getByLabel(amenity, { exact: true }).uncheck();
    const secondSave = page.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith(`/api/properties/${propertyId}`));
    await form.getByRole("button", { name: "Save PG profile" }).click();
    expect((await secondSave).status()).toBe(200);
    await expect(form.getByLabel(amenity, { exact: true })).not.toBeChecked();
    await secondPage.reload();
    await expect(secondForm.getByLabel(amenity, { exact: true })).not.toBeChecked();
  } finally {
    await secondContext.close();
    await connection.execute("DELETE FROM amenity_catalog WHERE name = ?", [amenity]);
  }
});

test("shared amenity edits preserve other owners' property selections", async ({ page, browser }) => {
  const suffix = randomUUID();
  const original = `Gym ${suffix}`;
  const renamed = `Fitness ${suffix}`;
  const secondContext = await browser.newContext();
  try {
    await signInAsOwner(page);
    await page.goto("/?page=Rates%20%26%20notices");
    const form = page.locator("#propertySettingsForm");
    await form.getByLabel("Other amenities").fill(original);
    await form.getByRole("button", { name: "Add to amenities" }).click();
    let response = page.waitForResponse(item => item.request().method() === "PATCH" && item.url().endsWith(`/api/properties/${propertyId}`));
    await form.getByRole("button", { name: "Save PG profile" }).click();
    expect((await response).status()).toBe(200);
    await expect(form.getByLabel(original, { exact: true })).toBeChecked();

    const secondPage = await secondContext.newPage();
    await signInAsOwner(secondPage, secondOwnerEmail);
    await secondPage.goto("/?page=Rates%20%26%20notices");
    const secondForm = secondPage.locator("#propertySettingsForm");
    await secondForm.getByLabel(original, { exact: true }).check();
    response = secondPage.waitForResponse(item => item.request().method() === "PATCH" && item.url().endsWith(`/api/properties/${secondPropertyId}`));
    await secondForm.getByRole("button", { name: "Save PG profile" }).click();
    expect((await response).status()).toBe(200);
    await expect(secondForm.getByLabel(original, { exact: true })).toBeChecked();

    await form.getByRole("button", { name: `Edit ${original}` }).click();
    await form.getByLabel("Amenity name").fill(renamed);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    response = page.waitForResponse(item => item.request().method() === "PATCH" && item.url().endsWith(`/api/properties/${propertyId}`));
    await form.getByRole("button", { name: "Save PG profile" }).click();
    expect((await response).status()).toBe(200);
    await expect(form.getByLabel(renamed, { exact: true })).toBeChecked();
    await secondPage.reload();
    await expect(secondForm.getByLabel(original, { exact: true })).toBeChecked();
    await expect(secondForm.getByLabel("Other amenities")).toHaveValue("");

    await form.getByRole("button", { name: `Remove ${renamed}` }).click();
    await page.locator("#confirmDialogAccept").click();
    response = page.waitForResponse(item => item.request().method() === "PATCH" && item.url().endsWith(`/api/properties/${propertyId}`));
    await form.getByRole("button", { name: "Save PG profile" }).click();
    expect((await response).status()).toBe(200);
    await secondPage.reload();
    await expect(secondForm.getByLabel(original, { exact: true })).toBeChecked();
    await expect(secondForm.getByLabel("Other amenities")).toHaveValue("");
    const catalog = await secondPage.evaluate(async () => (await fetch("/api/amenities")).json());
    expect(catalog).not.toContain(original);
    expect(catalog).not.toContain(renamed);
  } finally {
    await secondContext.close();
    await connection.execute("DELETE FROM property_amenities WHERE property_id IN (?, ?) AND amenity IN (?, ?)", [propertyId, secondPropertyId, original, renamed]);
    await connection.execute("DELETE FROM amenity_catalog WHERE name IN (?, ?)", [original, renamed]);
  }
});

test.describe("owner-managed staff invitations", () => {
  test.describe.configure({ mode: "serial" });

  test("owner dashboard can invite staff and keeps invitations private to its organization", async ({ page, browser }, testInfo) => {
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await signInAsOwner(page);
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
    await expect(page.locator(".nav-link[data-page='Properties'] svg")).toBeVisible();
    await page.getByRole("button", { name: /Properties/ }).click();
    await expect(page.getByRole("heading", { name: "Properties" })).toBeVisible();
    await expect(page).toHaveURL(/page=Properties/);
    await page.goBack();
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
    await page.goForward();
    await expect(page.getByRole("heading", { name: "Properties" })).toBeVisible();
    await openStaffManagement(page);

    const staffSection = page.locator(".staff-management-section").nth(1);
    await staffSection.locator("#staffRoleFilter").selectOption("Property assistant");
    await expect(staffSection.locator("#staffMemberList .staff-directory-row")).toHaveCount(10);
    await expect(staffSection.locator("#staffPagination")).toContainText("Page 1 of 2");
    await staffSection.locator('[data-staff-page="2"]').click();
    await expect(staffSection.locator("#staffMemberList .staff-directory-row")).toHaveCount(1);
    await staffSection.locator("#staffSearch").fill("Directory Staff 10");
    await expect(staffSection.locator("#staffMemberList .staff-directory-row")).toHaveCount(1);
    await staffSection.locator("#staffSearch").fill("");
    await staffSection.locator("#staffRoleFilter").selectOption("all");
    await expect(staffSection.locator("#staffMemberList .staff-directory-row")).toHaveCount(10);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
    await staffSection.locator("#staffMemberList [data-staff-view]").first().click();
    await expect(page.locator("#staffProfileDialog")).toContainText("Property assistant");
    await expect(page.locator("#staffProfileDialog")).toContainText("Invitation accepted");
    const profileBounds = await page.locator("#staffProfileDialog").boundingBox();
    expect(profileBounds.x).toBeGreaterThanOrEqual(0);
    expect(profileBounds.x + profileBounds.width).toBeLessThanOrEqual(390);
    expect(profileBounds.y).toBeGreaterThanOrEqual(0);
    expect(profileBounds.y + profileBounds.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: testInfo.outputPath("staff-profile-mobile.png"), fullPage: true, animations: "disabled" });
    await page.locator("#staffProfileDialog .modal-close").click();
    await page.setViewportSize({ width: 1280, height: 900 });

    const form = page.locator("#staffInviteForm");
    for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
      await page.setViewportSize({ width, height });
      if (width <= 840) {
        await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
      }
      const formBounds = await form.boundingBox();
      expect(formBounds.x).toBeGreaterThanOrEqual(0);
      expect(formBounds.x + formBounds.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `Staff form overflows at ${width}px`).toBeLessThanOrEqual(width);
      if (width === 390) await page.screenshot({ path: testInfo.outputPath("staff-invitation-mobile.png"), fullPage: true, animations: "disabled" });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const nameInput = form.getByLabel("Full name");
    await form.getByRole("button", { name: /Create invitation/ }).click();
    await expect(nameInput).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator('[data-error-for="name"]')).toContainText("full name");
    expect(await nameInput.evaluate(input => input.checkValidity())).toBe(false);
    const emailInput = form.getByLabel("Email address");
    await emailInput.fill("not-an-email");
    await emailInput.blur();
    await expect(emailInput).toHaveAttribute("aria-invalid", "true");
    await expect(form.locator('[data-error-for="email"]')).toContainText("valid email");
    expect(await emailInput.evaluate(input => input.checkValidity())).toBe(false);
    staffEmail = `e2e-staff-${randomUUID()}@staywise.test`;
    await nameInput.fill("E2E Staff Member");
    await expect(nameInput).toHaveAttribute("aria-invalid", "false");
    await emailInput.fill(staffEmail);
    await expect(emailInput).toHaveAttribute("aria-invalid", "false");
    expect(await emailInput.evaluate(input => input.checkValidity())).toBe(true);
    const phoneInput = form.getByLabel("Mobile number");
    await phoneInput.focus();
    await phoneInput.blur();
    await expect(phoneInput).toHaveAttribute("aria-invalid", "true");
    await phoneInput.fill("9876543210");
    await expect(phoneInput).toHaveAttribute("aria-invalid", "false");
    const created = await createInvitation(page, staffEmail);
    invitationId = created.id;
    invitationUrl = created.href;

    await form.getByLabel("Full name").fill("E2E Staff Member");
    await form.getByLabel("Email address").fill(staffEmail);
    await form.getByLabel("Mobile number").fill("9876543210");
    await form.getByLabel(/Role \/ designation/).fill("Property coordinator");
    await form.locator("#inviteProperty").selectOption(propertyId);
    await form.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.locator("#toast")).toContainText("pending invitation");
    const legacyStaffRegistration = await page.evaluate(async () => {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "staff", fullName: "Uninvited Person", email: `uninvited-${Date.now()}@staywise.test`,
          phone: "1234567890", password: "Uninvited!1234", invitationCode: "a".repeat(32)
        })
      });
      return { status: response.status, body: await response.json() };
    });
    expect(legacyStaffRegistration.status).toBe(400);
    expect(legacyStaffRegistration.body.error).toContain("activated through an owner invitation");

    const uninvitedPage = await browser.newPage();
    await uninvitedPage.goto("/?auth=login");
    const uninvitedLogin = uninvitedPage.locator("#authForm");
    await uninvitedLogin.getByLabel("Email address").fill(`uninvited-${randomUUID()}@staywise.test`);
    await uninvitedLogin.getByLabel("Password", { exact: true }).fill("Uninvited!1234");
    await uninvitedLogin.getByRole("button", { name: "Sign in" }).click();
    await expect(uninvitedPage.getByRole("alert")).toContainText("incorrect");
    await uninvitedPage.close();

    const secondOwnerPage = await browser.newPage();
    await signInAsOwner(secondOwnerPage, secondOwnerEmail);
    const crossOwnerStatus = await secondOwnerPage.evaluate(async id => {
      const response = await fetch(`/api/owner/staff-invitations/${id}/email-preview`);
      return response.status;
    }, invitationId);
    expect(crossOwnerStatus).toBe(404);
    const secondDirectory = await secondOwnerPage.evaluate(async () => {
      const response = await fetch("/api/owner/staff-management");
      return response.json();
    });
    expect(secondDirectory.invitations).toHaveLength(0);
    const privateProfileStatus = await secondOwnerPage.evaluate(async id =>
      (await fetch(`/api/owner/staff/${encodeURIComponent(id)}`)).status, directoryProfileStaffId
    );
    expect(privateProfileStatus).toBe(404);
    await secondOwnerPage.close();
    expect(pageErrors).toEqual([]);
  });

  test("staff activates once, signs in, is property-scoped, and can be deactivated", async ({ page, browser }) => {
    await page.goto(invitationUrl);
    await expect(page.getByRole("heading", { name: "Activate your account" })).toBeVisible();
    await page.locator('#authView input[name="password"]').fill("short");
    await page.locator('#authView input[name="confirmPassword"]').fill("short");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page.locator("#staffPasswordError")).toHaveText("Password must contain at least 12 characters.");

    await page.locator('#authView input[name="password"]').fill("StaffPass123");
    await page.locator('#authView input[name="confirmPassword"]').fill("Different123");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page.locator("#staffConfirmError")).toHaveText("Passwords do not match.");

    await page.locator('#authView input[name="confirmPassword"]').fill("StaffPass123");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page.getByRole("alert")).toContainText("Your staff account is active");
    const loginForm = page.locator("#authForm");
    await loginForm.getByLabel("Password", { exact: true }).fill("StaffPass123");
    await loginForm.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Staff work queue", exact: true })).toBeVisible();
    const ownerRouteStatus = await page.evaluate(async () => {
      const response = await fetch("/api/owner/staff-management");
      return response.status;
    });
    expect(ownerRouteStatus).toBe(403);
    const propertyRouteStatus = await page.evaluate(async () => (await fetch("/api/properties")).status);
    expect(propertyRouteStatus).toBe(403);
    const staffQueueStatus = await page.evaluate(async () => (await fetch("/api/staff/service-requests")).status);
    expect(staffQueueStatus).toBe(200);

    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await page.goto(invitationUrl);
    await expect(page.getByRole("heading", { name: "Invitation unavailable" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("already been used");

    const ownerPage = await browser.newPage();
    await signInAsOwner(ownerPage);
    await openStaffManagement(ownerPage);
    await ownerPage.locator("#staffSearch").fill(staffEmail);
    const staffRow = ownerPage.locator(".staff-management-section").nth(1).locator(".staff-directory-row").filter({ hasText: staffEmail });
    await staffRow.getByRole("button", { name: "Deactivate" }).click();
    await expect(ownerPage.locator("#confirmDialog")).toBeVisible();
    await ownerPage.locator("#confirmDialogAccept").click();
    await expect(staffRow.getByText("Inactive")).toBeVisible();
    const inactivePage = await browser.newPage();
    await inactivePage.goto("/?auth=login");
    const inactiveLoginForm = inactivePage.locator("#authForm");
    await inactiveLoginForm.getByLabel("Email address").fill(staffEmail);
    await inactiveLoginForm.getByLabel("Password", { exact: true }).fill("StaffPass123");
    await inactiveLoginForm.getByRole("button", { name: "Sign in" }).click();
    await expect(inactivePage.getByRole("alert")).toContainText("incorrect");

    await staffRow.getByRole("button", { name: "Activate" }).click();
    await expect(staffRow.getByText("Active")).toBeVisible();
    await staffRow.getByRole("button", { name: "View profile" }).click();
    await expect(ownerPage.locator("#staffProfileDialog")).toContainText("Property coordinator");
    await expect(ownerPage.locator("#staffProfileDialog")).toContainText("Invitation accepted");
    await ownerPage.locator("#staffProfileDialog .modal-close").click();

    await staffRow.getByRole("button", { name: "Edit" }).click();
    const editForm = ownerPage.locator("#staffEditForm");
    await editForm.getByLabel("Full name").fill("Updated E2E Staff");
    await editForm.getByLabel("Mobile number").fill("9876543210");
    await editForm.getByLabel(/Role \/ designation/).fill("Senior coordinator");
    await editForm.getByRole("button", { name: "Save changes" }).click();
    const updatedStaffRow = ownerPage.locator("#staffMemberList .staff-directory-row").filter({ hasText: staffEmail });
    await expect(updatedStaffRow).toContainText("Updated E2E Staff");
    await expect(updatedStaffRow).toContainText("Senior coordinator");
    await expect(updatedStaffRow).toContainText("+91 9876543210");

    await updatedStaffRow.getByRole("button", { name: "Delete" }).click();
    await expect(ownerPage.locator("#confirmDialog")).toBeVisible();
    await ownerPage.locator("#confirmDialogAccept").click();
    await expect(ownerPage.locator("#staffMemberList .staff-directory-row").filter({ hasText: staffEmail })).toHaveCount(0);
    await inactivePage.close();
    await ownerPage.close();
  });

  test("resend invalidates prior links; revoke and expiry block activation", async ({ page }) => {
    await signInAsOwner(page);
    await openStaffManagement(page);

    const resendEmail = `e2e-resend-${randomUUID()}@staywise.test`;
    const original = await createInvitation(page, resendEmail);
    const row = page.locator(".staff-directory-row").filter({ hasText: resendEmail });
    await row.getByRole("button", { name: "Resend" }).click();
    await expect.poll(async () => page.getByRole("link", { name: /Open activation page/ }).getAttribute("href")).not.toBe(original.href);
    const newHref = await page.getByRole("link", { name: /Open activation page/ }).getAttribute("href");
    const oldLinkStatus = await getInvitationTokenStatus(page, original.href);
    expect(oldLinkStatus.status).toBe(404);
    expect((await getInvitationTokenStatus(page, newHref)).status).toBe(200);

    const revokedEmail = `e2e-revoked-${randomUUID()}@staywise.test`;
    const revoked = await createInvitation(page, revokedEmail);
    const revokedRow = page.locator(".staff-directory-row").filter({ hasText: revokedEmail });
    await revokedRow.getByRole("button", { name: "Revoke" }).click();
    await expect(page.locator("#confirmDialog")).toBeVisible();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator(".staff-directory-row").filter({ hasText: revokedEmail }).locator(".status-revoked")).toBeVisible();
    const revokedStatus = await getInvitationTokenStatus(page, revoked.href);
    expect(revokedStatus.status).toBe(410);

    const expiredEmail = `e2e-expired-${randomUUID()}@staywise.test`;
    const expired = await createInvitation(page, expiredEmail);
    await connection.execute(
      "UPDATE organization_invitations SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?",
      [expired.id]
    );
    await page.goto(expired.href);
    await expect(page.getByRole("heading", { name: "Invitation unavailable" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("expired");
    await expect(page.getByRole("link", { name: /Open activation page/ })).toHaveCount(0);
    expect(newHref).toContain("/staff/activate?token=");
  });

  test("password recovery uses a local preview and a single-use reset link", async ({ page }) => {
    await page.goto("/?auth=login");
    await page.getByRole("button", { name: /Forgot password/ }).click();
    const requestForm = page.locator("#passwordResetRequestForm");
    await requestForm.getByLabel("Email address").fill(ownerEmail);
    await requestForm.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator("#passwordResetRequestFeedback")).toContainText("If an account exists");
    await expect(page.locator("#passwordResetRequestFeedback")).toContainText("Local preview only");
    const resetLink = page.getByRole("link", { name: /Open password reset link/ });
    await expect(resetLink).toBeVisible();
    const resetUrl = await resetLink.getAttribute("href");
    const resetToken = new URL(resetUrl).searchParams.get("token");
    const resetValidation = await page.evaluate(async token => {
      const response = await fetch(`/api/auth/password-reset/${encodeURIComponent(token)}`);
      return { status: response.status, body: await response.json() };
    }, resetToken);
    expect(resetValidation.status).toBe(200);
    await page.goto(resetUrl);
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();

    await page.locator('#authView input[name="password"]').fill("RecoveredOwner!234");
    await page.locator('#authView input[name="confirmPassword"]').fill("MismatchOwner!234");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.locator("#resetConfirmError")).toHaveText("Passwords do not match.");
    await page.locator('#authView input[name="confirmPassword"]').fill("RecoveredOwner!234");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.getByRole("alert")).toContainText("Your password was reset.");
    await page.goto(resetUrl);
    await expect(page.getByRole("heading", { name: "Reset link unavailable" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("already used");

    await page.goto("/?auth=login");
    const loginForm = page.locator("#authForm");
    await loginForm.getByLabel("Email address").fill(ownerEmail);
    await loginForm.getByLabel("Password", { exact: true }).fill("RecoveredOwner!234");
    await loginForm.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  });

  test("platform admin manages PG owners and listings with an audit trail", async ({ page }, testInfo) => {
    await signInAs(page, passwordRoleFixtures.admin.email, ownerPassword);
    await expect(page.getByRole("heading", { name: "PG platform control center", exact: true })).toBeVisible();
    await expect(page.locator("#moduleContent")).toContainText("PG network at a glance");
    await expect(page.locator("#moduleContent")).toContainText("Total PG listings");
    await expect(page.locator("#moduleContent")).toContainText("Pending approvals");
    await page.screenshot({ path: testInfo.outputPath("admin-pg-control-center.png"), fullPage: true, animations: "disabled" });
    const [platformDashboard, listedProperties, activeProperties, inactiveProperties] = await Promise.all([
      page.evaluate(async () => (await fetch("/api/admin/dashboard")).json()),
      connection.execute("SELECT COUNT(*) AS count FROM properties WHERE archived_at IS NULL"),
      connection.execute("SELECT COUNT(*) AS count FROM properties WHERE archived_at IS NULL AND is_active = TRUE"),
      connection.execute("SELECT COUNT(*) AS count FROM properties WHERE archived_at IS NULL AND is_active = FALSE")
    ]);
    expect(platformDashboard.summary.properties).toBe(Number(listedProperties[0][0].count));
    expect(platformDashboard.summary.activeProperties).toBe(Number(activeProperties[0][0].count));
    expect(platformDashboard.summary.inactiveProperties).toBe(Number(inactiveProperties[0][0].count));

    await page.locator("#adminOwnerFilters input").fill("E2E");
    await page.locator("#adminOwnerFilters button[type=submit]").click();
    await page.locator('[data-owner-status="pending_review"]').click();
    const approvedOwner = page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Pending Organization" });
    await expect(approvedOwner).toBeVisible();
    const approvalResponsePromise = page.waitForResponse(response =>
      response.url().includes(`/api/admin/owner-registrations/${pendingOwnerId}`) && response.request().method() === "PATCH"
    );
    await approvedOwner.getByRole("button", { name: "Approve" }).click();
    await page.locator("#confirmDialogAccept").click();
    const approvalResponse = await approvalResponsePromise;
    expect(approvalResponse.status()).toBe(200);
    expect(await approvalResponse.json()).not.toHaveProperty("user.passwordHash");
    await expect(page.locator("#toast")).toContainText("PG owner approved.");
    const [approved] = await connection.execute("SELECT status FROM users WHERE id = ?", [pendingOwnerId]);
    expect(approved[0].status).toBe("active");

    await page.locator('[data-owner-status="active"]').click();
    const managedOwner = page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Pending Organization" });
    await managedOwner.getByRole("button", { name: "Deactivate" }).click();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator("#toast")).toContainText("PG owner deactivated.");
    const [deactivated] = await connection.execute("SELECT status FROM users WHERE id = ?", [pendingOwnerId]);
    expect(deactivated[0].status).toBe("suspended");
    await page.locator('[data-owner-status="suspended"]').click();
    const inactiveOwner = page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Pending Organization" });
    await inactiveOwner.getByRole("button", { name: "Activate" }).click();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator("#toast")).toContainText("PG owner activated.");
    const [reactivated] = await connection.execute("SELECT status FROM users WHERE id = ?", [pendingOwnerId]);
    expect(reactivated[0].status).toBe("active");

    await page.locator('[data-owner-status="pending_review"]').click();
    const rejectedOwner = page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Rejected Organization" });
    await rejectedOwner.getByRole("button", { name: "Reject" }).click();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator("#toast")).toContainText("PG owner registration rejected.");
    const [rejected] = await connection.execute("SELECT status FROM users WHERE id = ?", [rejectedOwnerId]);
    expect(rejected[0].status).toBe("rejected");

    await page.locator('[data-admin-view="properties"]').click();
    const propertySearch = page.locator("#adminPropertyFilters input");
    await propertySearch.fill("E2E Property Two");
    await page.locator("#adminPropertyFilters button[type=submit]").click();
    const managedProperty = page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Property Two" });
    await managedProperty.getByRole("button", { name: "Deactivate" }).click();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator("#toast")).toContainText("PG listing deactivated.");
    const [deactivatedProperty] = await connection.execute("SELECT is_active, published FROM properties WHERE id = ?", [secondPropertyId]);
    expect(deactivatedProperty[0]).toMatchObject({ is_active: 0, published: 0 });

    await page.locator('[data-property-status="inactive"]').click();
    const inactiveProperty = page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Property Two" });
    await inactiveProperty.getByRole("button", { name: "Activate" }).click();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator("#toast")).toContainText("PG listing activated.");
    const [reactivatedProperty] = await connection.execute("SELECT is_active FROM properties WHERE id = ?", [secondPropertyId]);
    expect(reactivatedProperty[0].is_active).toBe(1);

    await page.locator('[data-property-status="active"]').click();
    await page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Property Two" }).getByRole("button", { name: "Delete" }).click();
    await page.locator("#confirmDialogAccept").click();
    await expect(page.locator("#toast")).toContainText("PG listing archived.");
    const [archivedProperty] = await connection.execute("SELECT is_active, published, archived_at FROM properties WHERE id = ?", [secondPropertyId]);
    expect(archivedProperty[0]).toMatchObject({ is_active: 0, published: 0 });
    expect(archivedProperty[0].archived_at).toBeTruthy();
    await page.locator('[data-property-status="archived"]').click();
    await expect(page.locator(".admin-directory-table tbody tr").filter({ hasText: "E2E Property Two" })).toContainText("History retained");

    await page.locator('[data-admin-view="activity"]').click();
    await expect(page.locator(".admin-activity-list")).toContainText("Owner Approved");
    await expect(page.locator(".admin-activity-list")).toContainText("Owner Rejected");
    await expect(page.locator(".admin-activity-list")).toContainText("Property Archived");
    const [adminAuditRows] = await connection.execute(
      "SELECT COUNT(*) AS count FROM platform_admin_audit_log WHERE organization_id IN (?, ?, ?, ?)",
      [organizationId, secondOrganizationId, pendingOrganizationId, rejectedOrganizationId]
    );
    expect(Number(adminAuditRows[0].count)).toBeGreaterThanOrEqual(6);
  });

  test("password recovery, change password, and role routes work for every account type", async ({ page, browser }, testInfo) => {
    test.setTimeout(120000);
    const accounts = [
      { role: "owner", email: ownerEmail, userId: ownerId, resetPassword: "ResetOwner!23456", changedPassword: "ChangedOwner!34567", home: "Overview" },
      { role: "staff", email: passwordRoleFixtures.staff.email, userId: passwordRoleFixtures.staff.id, resetPassword: "ResetStaff!23456", changedPassword: "ChangedStaff!34567", home: "Staff workspace" },
      { role: "resident", email: passwordRoleFixtures.resident.email, userId: passwordRoleFixtures.resident.id, resetPassword: "ResetResident!234", changedPassword: "ChangedResident!3456", home: "Find a PG" },
      { role: "admin", email: passwordRoleFixtures.admin.email, userId: passwordRoleFixtures.admin.id, resetPassword: "ResetAdmin!23456", changedPassword: "ChangedAdmin!34567", home: "Platform admin" }
    ];
    let ownerOtherSession;
    for (const account of accounts) {
      if (account.role === "owner") {
        ownerOtherSession = await browser.newPage();
        await seedSessionCookie(ownerOtherSession, account.userId);
      }

      await page.goto("/?auth=login");
      await page.getByRole("button", { name: /Forgot password/ }).click();
      const requestForm = page.locator("#passwordResetRequestForm");
      await requestForm.getByLabel("Email address").fill(account.email);
      await requestForm.getByRole("button", { name: "Continue" }).click();
      await expect(page.locator("#passwordResetRequestFeedback")).toContainText("If an account exists");
      const resetLink = page.getByRole("link", { name: /Open password reset link/ });
      await expect(resetLink).toBeVisible();
      const resetUrl = await resetLink.getAttribute("href");
      const token = new URL(resetUrl).searchParams.get("token");
      const validation = await page.evaluate(async resetToken => {
        const response = await fetch(`/api/auth/password-reset/${encodeURIComponent(resetToken)}`);
        return response.status;
      }, token);
      expect(validation).toBe(200);

      await page.goto(resetUrl);
      await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
      await page.goBack();
      await expect(page.locator("#passwordResetRequestForm")).toBeVisible();
      await page.goForward();
      await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
      await page.locator('#authView input[name="password"]').fill(account.resetPassword);
      await page.locator('#authView input[name="confirmPassword"]').fill(account.resetPassword);
      await page.getByRole("button", { name: "Save new password" }).click();
      await expect(page.getByRole("alert")).toContainText("Your password was reset.");

      if (account.role === "owner") {
        const expiredSession = await ownerOtherSession.evaluate(async () => {
          const response = await fetch("/api/auth/session");
          return (await response.json()).user;
        });
        expect(expiredSession).toBeNull();
        await ownerOtherSession.close();
      }

      await signInAs(page, account.email, account.resetPassword);
      await expect(page.locator("#breadcrumbCurrent")).toHaveText(account.home);
      if (account.role === "admin") {
        await expect(page.getByRole("heading", { name: "PG platform control center", exact: true })).toBeVisible();
        const platformDashboard = await page.evaluate(async () => {
          const response = await fetch("/api/admin/dashboard");
          return { status: response.status, dashboard: await response.json() };
        });
        expect(platformDashboard.status).toBe(200);
        expect(platformDashboard.dashboard.scope).toBe("platform");
        const [organizationCount] = await connection.execute("SELECT COUNT(*) AS count FROM organizations");
        expect(platformDashboard.dashboard.summary.organizations).toBe(Number(organizationCount[0].count));
        for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
          await page.setViewportSize({ width, height });
          if (width <= 840) {
            await expect.poll(() => page.locator("#sidebar").evaluate(sidebar => sidebar.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
          }
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth, `Admin dashboard overflows at ${width}px`).toBeLessThanOrEqual(width);
          if (width === 390) await page.screenshot({ path: testInfo.outputPath("admin-dashboard-mobile.png"), fullPage: true, animations: "disabled" });
        }
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      await page.goto("/?page=Payments");
      await expect(page.locator("#breadcrumbCurrent")).toHaveText(account.role === "owner" ? "Payments" : account.home);
      const ownerDataAccess = await page.evaluate(async () => (await fetch("/api/dashboard")).status);
      expect(ownerDataAccess).toBe(account.role === "owner" ? 200 : 403);
      const platformDataAccess = await page.evaluate(async () => (await fetch("/api/admin/dashboard")).status);
      expect(platformDataAccess).toBe(account.role === "admin" ? 200 : 403);
      await page.goto("/");
      await expect(page.locator("#breadcrumbCurrent")).toHaveText(account.home);

      let secondOwnerSession;
      if (account.role === "owner") {
        secondOwnerSession = await browser.newPage();
        await seedSessionCookie(secondOwnerSession, account.userId);
      }
      await page.locator("#accountButton").click();
      await page.locator("#changePasswordButton").click();
      const changeForm = page.locator("#changePasswordForm");
      await changeForm.getByLabel("Current password").fill(account.role === "staff" ? "Incorrect!23456" : account.resetPassword);
      await changeForm.getByLabel("New password", { exact: true }).fill(account.changedPassword);
      await changeForm.getByLabel("Confirm new password").fill(account.changedPassword);
      await changeForm.getByRole("button", { name: "Update password" }).click();
      if (account.role === "staff") {
        await expect(page.locator("#changePasswordFeedback")).toContainText("current password is incorrect");
        await changeForm.getByLabel("Current password").fill(account.resetPassword);
        await changeForm.getByLabel("Confirm new password").fill(`${account.changedPassword}mismatch`);
        await changeForm.getByRole("button", { name: "Update password" }).click();
        await expect(page.locator("#changePasswordFeedback")).toHaveText("Passwords do not match.");
        await changeForm.getByLabel("Confirm new password").fill(account.changedPassword);
        await changeForm.getByRole("button", { name: "Update password" }).click();
      }
      await expect(page.locator("#toast")).toContainText("Password updated.");
      const currentSession = await page.evaluate(async () => {
        const response = await fetch("/api/auth/session");
        return (await response.json()).user;
      });
      expect(currentSession.role).toBe(account.role);
      if (secondOwnerSession) {
        const invalidatedSession = await secondOwnerSession.evaluate(async () => {
          const response = await fetch("/api/auth/session");
          return (await response.json()).user;
        });
        expect(invalidatedSession).toBeNull();
        await secondOwnerSession.close();
      }

      const [updatedUser] = await connection.execute("SELECT password_hash FROM users WHERE id = ?", [account.userId]);
      expect(await auth.verifyPassword(account.changedPassword, updatedUser[0].password_hash)).toBe(true);
      expect(await auth.verifyPassword(account.resetPassword, updatedUser[0].password_hash)).toBe(false);
      await page.locator("#accountButton").click();
      await page.locator("#signOutButton").click();
      await expect(page.locator("#authForm")).toBeVisible();
    }

    const expiredToken = randomUUID().replace(/-/g, "");
    await connection.execute(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(3), DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND))`,
      [randomUUID(), ownerId, auth.sha256(expiredToken)]
    );
    const rejectedTokens = await page.evaluate(async token => {
      const get = await fetch(`/api/auth/password-reset/${encodeURIComponent(token)}`);
      const post = await fetch(`/api/auth/password-reset/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "ChangedOwner!34567", confirmPassword: "ChangedOwner!34567" })
      });
      return [get.status, post.status];
    }, "not-a-valid-reset-token");
    expect(rejectedTokens).toEqual([410, 410]);
    const expiredResponse = await page.evaluate(async token => {
      const response = await fetch(`/api/auth/password-reset/${encodeURIComponent(token)}`);
      return response.status;
    }, expiredToken);
    expect(expiredResponse).toBe(410);
  });
});
