const { test, expect } = require("@playwright/test");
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
const propertyId = randomUUID();
const secondPropertyId = randomUUID();
let connection;
let staffEmail;
let invitationId;
let invitationUrl;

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
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
});

test.afterAll(async () => {
  if (!connection) return;
  try {
    const [staffRows] = await connection.execute(
      "SELECT staff.id, staff.user_id FROM staff JOIN users ON users.id = staff.user_id WHERE users.organization_id IN (?, ?)",
      [organizationId, secondOrganizationId]
    );
    const staffIds = staffRows.map(row => row.id);
    const userIds = [ownerId, secondOwnerId, ...staffRows.map(row => row.user_id)];
    await connection.beginTransaction();
    try {
      if (userIds.length) {
        await connection.query(`DELETE FROM auth_sessions WHERE user_id IN (${userIds.map(() => "?").join(",")})`, userIds);
      }
      await connection.execute("DELETE FROM organization_invitations WHERE organization_id IN (?, ?)", [organizationId, secondOrganizationId]);
      if (staffIds.length) {
        await connection.query(`DELETE FROM staff_properties WHERE staff_id IN (${staffIds.map(() => "?").join(",")})`, staffIds);
        await connection.query(`DELETE FROM staff WHERE id IN (${staffIds.map(() => "?").join(",")})`, staffIds);
      }
      await connection.query(`DELETE FROM users WHERE id IN (${userIds.map(() => "?").join(",")})`, userIds);
      await connection.execute("DELETE FROM properties WHERE id IN (?, ?)", [propertyId, secondPropertyId]);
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

async function signInAsOwner(page, email = ownerEmail) {
  await page.goto("/");
  const form = page.locator("#authForm");
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(ownerPassword);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#authView")).toBeHidden();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Overview");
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
  await form.getByLabel(/Role \/ designation/).fill("Property coordinator");
  await form.locator("#inviteProperty").selectOption(propertyId);
  await form.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("heading", { name: "Local email preview" })).toBeVisible();
  await expect.poll(async () => activationLink.getAttribute("href")).not.toBe(previousHref);
  const href = await activationLink.getAttribute("href");
  const invitationRow = page.locator(".staff-directory-row").filter({ hasText: email });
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

test.describe("owner-managed staff invitations", () => {
  test.describe.configure({ mode: "serial" });

  test("owner dashboard can invite staff and keeps invitations private to its organization", async ({ page, browser }) => {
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

    const form = page.locator("#staffInviteForm");
    await page.setViewportSize({ width: 390, height: 844 });
    const formBounds = await form.boundingBox();
    expect(formBounds.width).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 900 });
    const nameInput = form.getByLabel("Full name");
    await form.getByRole("button", { name: /Send invitation/ }).click();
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
    const created = await createInvitation(page, staffEmail);
    invitationId = created.id;
    invitationUrl = created.href;

    await form.getByLabel("Full name").fill("E2E Staff Member");
    await form.getByLabel("Email address").fill(staffEmail);
    await form.getByLabel(/Role \/ designation/).fill("Property coordinator");
    await form.locator("#inviteProperty").selectOption(propertyId);
    await form.getByRole("button", { name: "Send invitation" }).click();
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
    await uninvitedPage.goto("/");
    const uninvitedLogin = uninvitedPage.locator("#authForm");
    await uninvitedLogin.getByLabel("Email address").fill(`uninvited-${randomUUID()}@staywise.test`);
    await uninvitedLogin.getByLabel("Password").fill("Uninvited!1234");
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
    await secondOwnerPage.close();
    expect(pageErrors).toEqual([]);
  });

  test("staff activates once, signs in, is property-scoped, and can be deactivated", async ({ page, browser }) => {
    await page.goto(invitationUrl);
    await expect(page.getByRole("heading", { name: "Activate your account" })).toBeVisible();
    await page.locator('#authView input[name="password"]').fill("short");
    await page.locator('#authView input[name="confirmPassword"]').fill("short");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page.locator("#staffPasswordError")).toHaveText("Password must contain at least 8 characters.");

    await page.locator('#authView input[name="password"]').fill("StaffPass123");
    await page.locator('#authView input[name="confirmPassword"]').fill("Different123");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page.locator("#staffConfirmError")).toHaveText("Passwords do not match.");

    await page.locator('#authView input[name="confirmPassword"]').fill("StaffPass123");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page.getByRole("alert")).toContainText("Your staff account is active");
    const loginForm = page.locator("#authForm");
    await loginForm.getByLabel("Password").fill("StaffPass123");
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
    const staffRow = ownerPage.locator(".staff-management-section").nth(1).locator(".staff-directory-row").filter({ hasText: staffEmail });
    await staffRow.getByRole("button", { name: "Deactivate" }).click();
    await expect(staffRow.getByText("Inactive")).toBeVisible();
    const inactivePage = await browser.newPage();
    await inactivePage.goto("/");
    const inactiveLoginForm = inactivePage.locator("#authForm");
    await inactiveLoginForm.getByLabel("Email address").fill(staffEmail);
    await inactiveLoginForm.getByLabel("Password").fill("StaffPass123");
    await inactiveLoginForm.getByRole("button", { name: "Sign in" }).click();
    await expect(inactivePage.getByRole("alert")).toContainText("incorrect");

    await staffRow.getByRole("button", { name: "Activate" }).click();
    await expect(staffRow.getByText("Active")).toBeVisible();

    await staffRow.getByRole("button", { name: "Edit" }).click();
    const editForm = ownerPage.locator("#staffEditForm");
    await editForm.getByLabel("Full name").fill("Updated E2E Staff");
    await editForm.getByLabel("Mobile number").fill("+1 555 0100");
    await editForm.getByLabel(/Role \/ designation/).fill("Senior coordinator");
    await editForm.getByRole("button", { name: "Save changes" }).click();
    const updatedStaffRow = ownerPage.locator("#staffMemberList .staff-directory-row").filter({ hasText: staffEmail });
    await expect(updatedStaffRow).toContainText("Updated E2E Staff");
    await expect(updatedStaffRow).toContainText("Senior coordinator");
    await expect(updatedStaffRow).toContainText("+1 555 0100");

    ownerPage.once("dialog", dialog => dialog.accept());
    await updatedStaffRow.getByRole("button", { name: "Delete" }).click();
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
    page.once("dialog", dialog => dialog.accept());
    await revokedRow.getByRole("button", { name: "Revoke" }).click();
    await expect(page.locator(".staff-directory-row").filter({ hasText: revokedEmail }).locator(".status-revoked")).toBeVisible();
    const revokedStatus = await getInvitationTokenStatus(page, revoked.href);
    expect(revokedStatus.status).toBe(410);

    const expiredEmail = `e2e-expired-${randomUUID()}@staywise.test`;
    const expired = await createInvitation(page, expiredEmail);
    await connection.execute(
      "UPDATE organization_invitations SET expires_at = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?",
      [expired.id]
    );
    await page.goto(expired.href);
    await expect(page.getByRole("heading", { name: "Invitation unavailable" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("expired");
    await expect(page.getByRole("link", { name: /Open activation page/ })).toHaveCount(0);
    expect(newHref).toContain("/staff/activate?token=");
  });

  test("password recovery uses a local preview and a single-use reset link", async ({ page }) => {
    await page.goto("/");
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

    await page.goto("/");
    const loginForm = page.locator("#authForm");
    await loginForm.getByLabel("Email address").fill(ownerEmail);
    await loginForm.getByLabel("Password").fill("RecoveredOwner!234");
    await loginForm.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  });
});
