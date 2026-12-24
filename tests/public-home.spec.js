const { test, expect } = require("@playwright/test");

const property = {
  id: "test-place",
  name: "The Amber House",
  city: "Pune",
  location: "Baner",
  description: "A welcoming place to stay.",
  image: "maple",
  availableBeds: 3,
  amenities: ["Wi-Fi"],
  rates: [{ id: "month-with-food", period: "month", price: 8000, foodIncluded: true, foodDetails: "Meals included", deposit: 2000, minimumStay: 1 }],
  houseRules: [],
  notices: []
};
const dashboard = {
  organizationName: "Test PG", stats: [], collection: [], collectionLabels: [], tasks: [], properties: [], activity: [], collectionTotal: 0,
  filters: { month: "2026-01", year: 2026 },
  summary: {},
  analytics: { monthly: [], propertyPerformance: [], tenantPayments: [], upcomingCheckIns: [], openRequests: [], recentTransactions: [] }
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: { user: null, csrfToken: null } }));
  await page.route("**/api/public/properties**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/test-place")) return route.fulfill({ json: property });
    if (url.searchParams.get("city") === "Empty") return route.fulfill({ json: [] });
    if (url.searchParams.get("city") === "Error") return route.fulfill({ status: 500, json: { error: "Search unavailable." } });
    return route.fulfill({ json: [property] });
  });
});

test("public home supports search, listing details and account navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  await expect(page.getByText("1 place available")).toBeVisible();
  await page.getByRole("button", { name: "See prices & details" }).click();
  await expect(page.getByRole("heading", { name: "The Amber House" })).toBeVisible();
  await expect(page.getByText("Resident account required")).toBeVisible();
  await page.getByRole("button", { name: "All PGs" }).click();
  await page.getByPlaceholder("Where do you want to stay?").fill("Empty");
  await page.getByRole("button", { name: "Search stays" }).click();
  await expect(page.getByText("0 places available")).toBeVisible();
  await page.getByPlaceholder("Where do you want to stay?").fill("Error");
  await page.getByRole("button", { name: "Search stays" }).click();
  await expect(page.getByRole("alert")).toContainText("Search unavailable.");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Staywise" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Staywise" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Sign in to Staywise" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  await page.getByRole("button", { name: "See prices & details" }).click();
  await page.getByRole("button", { name: "Sign in / register" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Staywise" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Staywise" })).toBeVisible();
});

test("sign-in and home fit a narrow screen and owner registration remains accessible", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#authForm").getByLabel("Email address")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Go to home page" }).click();
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Get started as an owner" }).click();
  await expect(page.getByLabel("Business or organization name")).toBeVisible();
  await expect(page.locator(".auth-surround")).toHaveAttribute("aria-hidden", "true");
  await page.reload();
  await expect(page.getByLabel("Business or organization name")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the home button returns from the sign-in and registration cards", async ({ page }) => {
  for (const [url, width] of [["/?auth=login", 1280], ["/?auth=register&role=owner", 375]]) {
    await page.setViewportSize({ width, height: 812 });
    await page.goto(url);
    const home = page.getByRole("button", { name: "Go to home page" });
    await expect(home).toBeVisible();
    await home.click();
    await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("sign-in decoration keeps the form usable on desktop and mobile", async ({ page }) => {
  await page.goto("/?auth=login");
  await expect(page.locator(".auth-surround")).toHaveAttribute("aria-hidden", "true");
  const form = page.locator("#authForm");
  await form.getByLabel("Email address").fill("resident@example.com");
  await expect(form.getByLabel("Email address")).toHaveValue("resident@example.com");
  await page.setViewportSize({ width: 320, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await form.getByLabel("Password", { exact: true }).fill("ExamplePassword123");
  await expect(form.getByLabel("Password", { exact: true })).toHaveValue("ExamplePassword123");
  await form.getByRole("button", { name: "Show password" }).click();
  await expect(form.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await form.getByRole("button", { name: "Hide password" }).click();
  await expect(form.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await expect(page.locator(".auth-surround")).toHaveAttribute("aria-hidden", "true");
  await page.locator("#authForm").getByLabel("Full name").fill("Test Resident");
  await expect(page.locator("#authForm").getByLabel("Full name")).toHaveValue("Test Resident");
});

test("listings without rates remain viewable without suggesting a zero price", async ({ page }) => {
  await page.route("**/api/public/properties**", route => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith("/test-place") ? { ...property, rates: [] } : [{ ...property, rates: [] }] }));
  await page.goto("/#home");
  await expect(page.getByText("Rates unavailable")).toBeVisible();
  await page.getByRole("button", { name: "See prices & details" }).click();
  await expect(page.getByText("Rates are not available for this stay yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request this stay" })).toBeDisabled();
});

test("amenity shortcuts search the selected city and clear search restores all stays", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("Where do you want to stay?").fill("Pune");
  const search = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === "/api/public/properties" && url.searchParams.get("q") === "Wi-Fi" && url.searchParams.get("city") === "Pune";
  });
  await page.getByRole("button", { name: "Wi-Fi", exact: true }).click();
  await search;
  await expect(page.getByPlaceholder("PG, neighbourhood or amenity")).toHaveValue("Wi-Fi");
  const reset = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === "/api/public/properties" && url.searchParams.has("q") && !url.searchParams.get("q") && !url.searchParams.get("city");
  });
  await page.getByRole("button", { name: "Clear search" }).click();
  await reset;
  await expect(page.getByPlaceholder("Where do you want to stay?")).toHaveValue("");
  await expect(page.getByText("1 place available")).toBeVisible();
});

test("booking guidance can be read on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByText("Is my stay confirmed when I send a request?").click();
  await expect(page.getByText("Not yet. The PG owner reviews your request", { exact: false })).toBeVisible();
  await expect(page.getByText("Compare available day-wise and monthly rates", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("about, why us and contact links navigate to their sections", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Home navigation", exact: true });
  await nav.getByRole("link", { name: "Why us" }).click();
  await expect(page.locator("#why-us").getByRole("heading", { name: "More clarity. More peace of mind." })).toBeVisible();
  await nav.getByRole("link", { name: "About", exact: true }).click();
  await expect(page.locator("#about").getByRole("heading", { name: "A better stay starts with belonging." })).toBeVisible();
  await nav.getByRole("link", { name: "Contact", exact: true }).click();
  await expect(page.locator("#contact")).toContainText("Sample contact address only");
  await page.locator("#contact").getByRole("button", { name: "Explore FAQs" }).click();
  await expect(page.locator("#home-faq")).toBeInViewport();
});

test("footer privacy and terms links open reloadable draft documents", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto("/");
  const footer = page.getByRole("navigation", { name: "Footer navigation" });
  await footer.getByRole("link", { name: "Privacy Policy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy Policy." })).toBeVisible();
  await expect(page.getByText("Draft for review.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Privacy Policy." })).toBeVisible();
  await page.getByRole("link", { name: "Terms of Service" }).click();
  await expect(page.getByRole("heading", { name: "Terms of Service." })).toBeVisible();
  await expect(page.getByText("Draft for review.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Back to home" }).click();
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  await page.getByRole("navigation", { name: "Footer navigation" }).getByRole("link", { name: "Terms of Service" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Terms of Service." })).toBeVisible();
});

test("mobile menu offers section navigation and registration", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto("/");
  await page.getByLabel("Open navigation menu").click();
  const nav = page.getByRole("navigation", { name: "Mobile home navigation" });
  await nav.getByRole("link", { name: "Contact" }).click();
  await expect(page.locator("#contact")).toBeInViewport();
  await expect(nav).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel("Open navigation menu").click();
  await nav.getByRole("button", { name: "Get started" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
});

test("owner registration shows owner-specific guidance and switches back to resident content", async ({ page }) => {
  await page.goto("/?auth=register&role=owner");
  await expect(page.locator(".auth-surround")).toHaveAttribute("aria-hidden", "true");
  await expect(page.getByRole("heading", { name: "Create your owner account" })).toBeVisible();
  await expect(page.getByText("Showcase your spaces")).toBeVisible();
  await expect(page.getByText("Publishing becomes available after your account is approved.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Business or organization name")).toBeVisible();
  await expect(page.getByRole("button", { name: "PG owner", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Resident", exact: true }).click();
  await expect(page.locator(".auth-surround")).toHaveAttribute("aria-hidden", "true");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await expect(page.getByText("A place that fits")).toBeVisible();
  await expect(page.locator("#authForm").getByLabel("Phone number")).toHaveValue("");
  await expect(page.locator("#authForm .phone-prefix")).toHaveText("+91");
  await expect(page.getByLabel("Business or organization name")).toHaveCount(0);
  await page.getByRole("button", { name: "PG owner", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Create your owner account" })).toBeVisible();
});

test("owner registration still submits the owner account details", async ({ page }) => {
  await page.route("**/api/auth/register", route => route.fulfill({ status: 400, json: { error: "Test registration response" } }));
  await page.goto("/?auth=register&role=owner");
  const form = page.locator("#authForm");
  await form.getByLabel("Full name").fill("Test Owner");
  await form.getByLabel("Email address").fill("owner@example.com");
  const phone = form.getByLabel("Phone number");
  await expect(phone).toHaveValue("");
  await expect(form.locator(".phone-prefix")).toHaveText("+91");
  await expect(form.locator(".phone-help")).toHaveCount(0);
  await phone.fill("123456789");
  await form.getByLabel("Business or organization name").fill("Test PG");
  await form.getByLabel("Password", { exact: true }).fill("ExamplePassword123");
  await form.getByRole("button", { name: "Create account" }).click();
  expect(await phone.evaluate(input => input.checkValidity())).toBe(false);
  await phone.fill("");
  await phone.pressSequentially("98a7654321099");
  await expect(phone).toHaveValue("9876543210");
  await phone.fill("");
  await phone.evaluate(input => {
    const data = new DataTransfer();
    data.setData("text", "+91 9876543210");
    input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(phone).toHaveValue("9876543210");
  const request = page.waitForRequest(request => request.url().endsWith("/api/auth/register") && request.method() === "POST");
  await form.getByRole("button", { name: "Create account" }).click();
  expect((await request).postDataJSON()).toMatchObject({ role: "owner", organizationName: "Test PG", phone: "+91 9876543210" });
  await expect(page.getByRole("alert")).toContainText("Test registration response");
  await expect(page.getByRole("heading", { name: "Create your owner account" })).toBeVisible();
});

test("the default prefix alone is not a valid registration phone number", async ({ request }) => {
  const response = await request.post("/api/auth/register", {
    data: { fullName: "Test Resident", email: "resident@example.com", phone: "+91", password: "ExamplePassword123", role: "resident" }
  });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toContain("valid email and phone number");
});

test("password reset returns to login and clears the previous workspace", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: { user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test" } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.route("**/api/auth/password-reset/test-token", route => route.fulfill({ json: { ok: true } }));
  await page.goto("/");
  await expect(page.locator("#app")).toBeVisible();
  await page.evaluate(() => {
    history.pushState(null, "", "/password-reset?token=test-token");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  const form = page.locator("#passwordResetForm");
  await form.getByLabel("New password", { exact: true }).fill("ExamplePassword123");
  await form.getByLabel("Confirm new password", { exact: true }).fill("ExamplePassword123");
  await form.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/\?auth=login$/);
  await expect(page.getByRole("heading", { name: "Sign in to Staywise" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
  await expect(page.locator("#app")).toBeHidden();
});

test("direct recovery and activation routes retain phone input behavior", async ({ page }) => {
  await page.route("**/api/auth/password-reset/test-token", route => route.fulfill({ json: { ok: true } }));
  for (const route of ["/password-reset?token=test-token", "/staff/activate"]) {
    await page.goto(route);
    if (route.startsWith("/password-reset")) {
      const form = page.locator("#passwordResetForm");
      await form.getByLabel("New password", { exact: true }).fill("ExamplePassword123");
      await form.getByLabel("Confirm new password", { exact: true }).fill("ExamplePassword123");
      await form.getByRole("button", { name: "Save new password" }).click();
    } else {
      await page.getByRole("button", { name: "Return to sign in" }).click();
    }
    await page.getByRole("button", { name: "Create an account" }).click();
    const phone = page.locator("#authForm").getByLabel("Phone number");
    await phone.pressSequentially("98a76543210");
    await expect(phone).toHaveValue("9876543210");
  }
});

for (const role of ["owner", "resident", "admin", "staff"]) {
  test(`${role} workspace uses the shared palette on desktop and mobile`, async ({ page }) => {
    await page.route("**/api/auth/session", route => route.fulfill({ json: { user: { role, status: "active", fullName: "Test User", email: "user@example.com" }, csrfToken: "test" } }));
    await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
    await page.route("**/api/leads", route => route.fulfill({ json: [] }));
    await page.route("**/api/properties", route => route.fulfill({ json: [] }));
    await page.route("**/api/occupier/stay", route => route.fulfill({ json: { hasActiveStay: false, applications: [] } }));
    await page.route("**/api/occupier/payments", route => route.fulfill({ json: [] }));
    await page.route("**/api/admin/dashboard**", route => route.fulfill({ json: { summary: { owners: 0, pendingOwnerReviews: 0, activeOwners: 0, deactivatedOwners: 0, rejectedOwners: 0, properties: 0, archivedProperties: 0, activeProperties: 0, inactiveProperties: 0 } } }));
    await page.route("**/api/admin/organizations**", route => route.fulfill({ json: { items: [], page: 1, pageCount: 1, pageSize: 10, total: 0 } }));
    await page.route("**/api/staff/service-requests", route => route.fulfill({ json: [] }));
    await page.goto(role === "resident" ? "/?page=Resident%20app" : "/");
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("#pageContent h1")).toBeVisible();
    if (role !== "owner") {
      await expect(page.locator("#moduleContent")).not.toContainText("Loading");
      await expect(page.locator("#moduleContent")).not.toContainText("Couldn’t load");
      await expect(page.locator("#moduleContent .empty-state").first()).toHaveCSS("font-size", "14px");
    }
    await expect(page.locator("#sidebar")).toHaveCSS("background-color", "rgb(70, 46, 67)");
    await expect(page.locator(".main-content")).toHaveCSS("background-color", "rgb(251, 246, 239)");
    await expect(page.locator("#app .nav-link.active")).toHaveCSS("color", "rgb(255, 255, 255)");
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator("#menuButton").click();
    await expect(page.locator("#sidebar")).toHaveClass(/open/);
    await expect(page.locator("#app .nav-link.active")).toBeVisible();
  });
}

test("staff invitations require a phone while edits preserve saved numbers", async ({ page }) => {
  const member = { id: "staff-1", name: "Test Staff", email: "staff@example.com", phone: "+44 1234567890", designation: "Manager", active: true, properties: [{ id: "test-place", name: "The Amber House" }] };
  const memberWithoutPhone = { ...member, id: "staff-2", name: "Other Staff", phone: "" };
  const indianMember = { ...member, id: "staff-3", name: "Indian Staff", phone: "+91 9876543210" };
  await page.route("**/api/auth/session", route => route.fulfill({ json: { user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test" } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.request().method() === "POST"
    ? route.fulfill({ status: 400, json: { error: "Test enquiry response" } })
    : route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [property] }));
  await page.route("**/api/owner/staff-management", route => route.fulfill({ json: { invitations: [], staff: [member, memberWithoutPhone, indianMember] } }));
  await page.route("**/api/owner/staff-invitations", route => route.fulfill({ status: 400, json: { error: "Test invitation response" } }));
  await page.route("**/api/owner/staff/staff-*", route => route.fulfill({ status: 400, json: { error: "Test edit response" } }));
  await page.goto("/?page=Staff%20workspace");
  const lead = page.locator("#leadForm");
  await expect(lead.locator(".phone-prefix")).toHaveText("+91");
  await expect(lead.locator('[name="phone"]')).toHaveValue("");
  await page.locator("#leadModal").evaluate(dialog => dialog.showModal());
  await lead.locator('[name="name"]').fill("Test Prospect");
  await lead.locator('[name="phone"]').fill("9876543210");
  const leadRequest = page.waitForRequest(request => request.url().endsWith("/api/leads") && request.method() === "POST");
  await lead.getByRole("button", { name: "Save enquiry" }).click();
  expect((await leadRequest).postDataJSON().phone).toBe("+91 9876543210");
  await page.locator("#cancelLead").click();
  const form = page.locator("#staffInviteForm");
  await expect(form.locator(".phone-prefix")).toHaveText("+91");
  await expect(form.getByLabel("Mobile number")).toHaveValue("");
  await form.getByLabel("Full name").fill("New Staff");
  await form.getByLabel("Email address").fill("newstaff@example.com");
  await form.getByLabel("Role / designation").fill("Manager");
  await form.getByRole("button", { name: "Create invitation" }).click();
  await expect(form.locator('[data-error-for="phone"]')).toContainText("10-digit mobile number");
  await form.getByLabel("Mobile number").fill("123");
  await form.getByRole("button", { name: "Create invitation" }).click();
  await expect(form.locator('[data-error-for="phone"]')).toContainText("10-digit mobile number");
  await form.getByLabel("Mobile number").fill("9876543210");
  const inviteWithPhone = page.waitForRequest(request => request.url().endsWith("/api/owner/staff-invitations") && request.method() === "POST");
  await form.getByRole("button", { name: "Create invitation" }).click();
  expect((await inviteWithPhone).postDataJSON().phone).toBe("+91 9876543210");
  await page.locator('[data-staff-edit="staff-1"]').click();
  const edit = page.locator("#staffEditForm");
  await expect(edit.locator('[name="phone"]')).toHaveValue("");
  await expect(edit.locator("#staffLegacyPhoneMessage")).toContainText(member.phone);
  const update = page.waitForRequest(request => request.url().endsWith("/api/owner/staff/staff-1") && request.method() === "PATCH");
  await edit.getByRole("button", { name: "Save changes" }).click();
  expect((await update).postDataJSON().phone).toBe(member.phone);
  await expect(page.locator("#staffEditFeedback")).toContainText("Test edit response");
  await edit.getByLabel("Remove the saved number").check();
  await expect(edit.locator('[name="phone"]')).toBeDisabled();
  const removeUpdate = page.waitForRequest(request => request.url().endsWith("/api/owner/staff/staff-1") && request.method() === "PATCH");
  await edit.getByRole("button", { name: "Save changes" }).click();
  expect((await removeUpdate).postDataJSON().phone).toBe("");
  await expect(page.locator("#staffEditFeedback")).toContainText("Test edit response");
  await page.locator("#cancelStaffEdit").click();
  await page.locator('[data-staff-edit="staff-2"]').click();
  await expect(edit.locator('[name="phone"]')).toHaveValue("");
  const blankUpdate = page.waitForRequest(request => request.url().endsWith("/api/owner/staff/staff-2") && request.method() === "PATCH");
  await edit.getByRole("button", { name: "Save changes" }).click();
  expect((await blankUpdate).postDataJSON().phone).toBe("");
  await expect(page.locator("#staffEditFeedback")).toContainText("Test edit response");
  await page.locator("#cancelStaffEdit").click();
  await page.locator('[data-staff-edit="staff-3"]').click();
  await expect(edit.locator('[name="phone"]')).toHaveValue("9876543210");
  const indianUpdate = page.waitForRequest(request => request.url().endsWith("/api/owner/staff/staff-3") && request.method() === "PATCH");
  await edit.getByRole("button", { name: "Save changes" }).click();
  expect((await indianUpdate).postDataJSON().phone).toBe(indianMember.phone);
});

test("account, home, and workspace text remains legible", async ({ page }) => {
  const fontSize = locator => locator.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  await page.goto("/?auth=register&role=owner");
  expect(await fontSize(page.locator(".auth-intro"))).toBeGreaterThanOrEqual(14);
  expect(await fontSize(page.getByLabel("Email address").first())).toBeGreaterThanOrEqual(16);
  expect(await fontSize(page.getByRole("button", { name: "PG owner", exact: true }))).toBeGreaterThanOrEqual(14);
  await page.goto("/");
  expect(await fontSize(page.locator(".hero-description"))).toBeGreaterThanOrEqual(14);
  expect(await fontSize(page.getByRole("button", { name: "Search stays" }))).toBeGreaterThanOrEqual(14);
  await page.getByRole("button", { name: "See prices & details" }).click();
  expect(await fontSize(page.locator(".public-rate-copy strong").first())).toBeGreaterThanOrEqual(14);
  await page.goto("/?auth=forgot");
  expect(await fontSize(page.locator("#passwordResetRequestForm label"))).toBeGreaterThanOrEqual(14);

  await page.route("**/api/auth/session", route => route.fulfill({ json: { user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test" } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.goto("/");
  await expect(page.locator("#app")).toBeVisible();
  expect(await fontSize(page.locator("#app .nav-link").filter({ hasText: "Properties" }))).toBeGreaterThanOrEqual(14);
  expect(await fontSize(page.locator("#app .empty-inline").first())).toBeGreaterThanOrEqual(14);
});
