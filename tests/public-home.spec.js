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

test("custom amenities become shared choices while each property retains its selections", async ({ page }) => {
  let savedProperty = {
    ...property, id: "pg-amenities", capacity: 12, occupied: 0, active: true, published: false,
    amenities: ["- Housekeeping", "Laundry", "Roof garden"], houseRules: []
  };
  let catalog = ["Wi-Fi", "Housekeeping", "Laundry Service", "Shared Gym"];
  let ownerName = "Test Owner";
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: ownerName, email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/amenities", route => route.fulfill({ json: catalog }));
  await page.route("**/api/properties", route => route.fulfill({ json: [savedProperty] }));
  await page.route("**/api/properties/pg-amenities", route => {
    if (route.request().method() === "PATCH") {
      const { catalogChanges, ...profile } = route.request().postDataJSON();
      savedProperty = { ...savedProperty, ...profile };
      for (const change of catalogChanges) {
        if (change.type === "add" && !catalog.includes(change.name)) catalog.push(change.name);
        if (change.type === "remove") catalog = catalog.filter(name => name !== change.name);
        if (change.type === "rename") catalog = catalog.map(name => name === change.name ? change.value : name);
      }
    }
    return route.fulfill({ json: savedProperty });
  });
  await page.route("**/api/properties/pg-amenities/pricing", route => route.fulfill({ json: { rates: [] } }));
  await page.route("**/api/properties/pg-amenities/notices", route => route.fulfill({ json: [] }));
  await page.goto("/?page=Rates%20%26%20notices");

  const form = page.locator("#propertySettingsForm");
  await expect(page.getByRole("heading", { name: "Make every detail feel right." })).toBeVisible();
  await expect(page.locator("#ratesPagePropertyName")).toHaveText("The Amber House");
  await expect(page.locator("#ratesPagePublishStatus")).toHaveText("Private draft");
  await page.getByRole("button", { name: /Stay & pricing/ }).click();
  await expect(page.locator("#ratesPricing")).toBeInViewport();
  await page.getByRole("button", { name: /Resident notices/ }).click();
  await expect(page.locator("#ratesNotices")).toBeInViewport();
  await page.locator("#ratesProfile").scrollIntoViewIfNeeded();
  await expect(form.getByLabel("Housekeeping", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Laundry Service", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Shared Gym", { exact: true })).not.toBeChecked();
  await expect(form.locator(".amenity-option").filter({ hasText: "Shared Gym" }).locator(".icon-gym")).toBeVisible();
  await expect(form.getByLabel("Other amenities")).toHaveValue("");
  await expect(form.getByLabel("Roof garden", { exact: true })).toBeChecked();
  await expect(form.locator(".amenity-option").filter({ hasText: "Roof garden" }).locator(".amenity-scope")).toHaveText("PG only");
  await form.getByLabel("Laundry Service", { exact: true }).uncheck();
  await form.getByLabel("Wi-Fi", { exact: true }).check();
  await form.getByLabel("Other amenities").fill("Roof garden\nMusic room\nWi-Fi");
  await form.getByRole("button", { name: "Add to amenities" }).click();
  await expect(form.getByLabel("Music room", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Roof garden", { exact: true })).toBeChecked();
  await expect(form.locator(".amenity-option").filter({ hasText: "Roof garden" }).locator(".icon-garden")).toBeVisible();
  await expect(form.getByLabel("Other amenities")).toHaveValue("");
  await expect(form.getByLabel("Wi-Fi", { exact: true })).toHaveCount(1);
  const save = page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith("/api/properties/pg-amenities"));
  await form.getByRole("button", { name: "Save PG profile" }).click();
  const savedAmenities = (await save).postDataJSON().amenities;
  expect(savedAmenities).toHaveLength(4);
  expect(savedAmenities).toEqual(expect.arrayContaining(["- Housekeeping", "Roof garden", "Wi-Fi", "Music room"]));
  await expect(form.getByLabel("Housekeeping", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Wi-Fi", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Roof garden", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Music room", { exact: true })).toBeChecked();
  await form.getByLabel("Music room", { exact: true }).uncheck();
  const secondSave = page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith("/api/properties/pg-amenities"));
  await form.getByRole("button", { name: "Save PG profile" }).click();
  expect((await secondSave).postDataJSON().amenities).not.toContain("Music room");
  await expect(form.getByLabel("Music room", { exact: true })).not.toBeChecked();
  await page.reload();
  await expect(form.getByLabel("Music room", { exact: true })).not.toBeChecked();
  ownerName = "Another Owner";
  savedProperty = { ...savedProperty, amenities: [] };
  await page.reload();
  await expect(form.getByLabel("Music room", { exact: true })).not.toBeChecked();
  await form.getByLabel("Music room", { exact: true }).check();
  await expect(form.getByLabel("Roof garden", { exact: true })).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("editing and removing shared amenities changes only the current property", async ({ page }) => {
  let catalog = ["Wi-Fi", "Laundry Service"];
  let currentOwner = 0;
  const properties = [0, 1].map(() => ({
    ...property, id: "pg-edit", capacity: 12, occupied: 0, active: true, published: false,
    amenities: ["Wi-Fi", "Laundry"], houseRules: []
  }));
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: `Owner ${currentOwner}`, email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/amenities", route => route.fulfill({ json: catalog }));
  await page.route("**/api/properties", route => route.fulfill({ json: [properties[currentOwner]] }));
  await page.route("**/api/properties/pg-edit", route => {
    if (route.request().method() === "PATCH") {
      const { catalogChanges, ...profile } = route.request().postDataJSON();
      properties[currentOwner] = { ...properties[currentOwner], ...profile };
      for (const change of catalogChanges) {
        if (change.type === "remove") catalog = catalog.filter(name => name !== change.name);
        if (change.type === "rename") catalog = catalog.map(name => name === change.name ? change.value : name);
        if (change.type === "add" && !catalog.includes(change.name)) catalog.push(change.name);
      }
    }
    return route.fulfill({ json: properties[currentOwner] });
  });
  await page.route("**/api/properties/pg-edit/pricing", route => route.fulfill({ json: { rates: [] } }));
  await page.route("**/api/properties/pg-edit/notices", route => route.fulfill({ json: [] }));
  await page.goto("/?page=Rates%20%26%20notices");

  const form = page.locator("#propertySettingsForm");
  await form.getByRole("button", { name: "Edit Laundry Service" }).click();
  await form.getByLabel("Amenity name").fill("Wi-Fi");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("already exists");
  await form.getByLabel("Amenity name").fill("Laundry room");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByLabel("Laundry room", { exact: true })).toBeChecked();
  await expect(form.locator(".amenity-option").filter({ hasText: "Laundry room" }).locator(".icon-laundry")).toBeVisible();
  await form.getByRole("button", { name: "Remove Wi-Fi" }).click();
  await expect(page.locator("#confirmDialog")).toContainText("other properties keep theirs");
  await page.locator("#confirmDialogAccept").click();
  const firstSave = page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith("/api/properties/pg-edit"));
  await form.getByRole("button", { name: "Save PG profile" }).click();
  const firstPayload = (await firstSave).postDataJSON();
  expect(firstPayload.amenities).toEqual(["Laundry room"]);
  expect(firstPayload.catalogChanges).toEqual([
    { type: "remove", name: "Wi-Fi" },
    { type: "rename", name: "Laundry Service", value: "Laundry room" }
  ]);
  await expect(form.getByLabel("Laundry room", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Wi-Fi", { exact: true })).toHaveCount(0);

  currentOwner = 1;
  await page.reload();
  await expect(form.getByLabel("Other amenities")).toHaveValue("");
  await expect(form.getByLabel("Wi-Fi", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Laundry", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Laundry room", { exact: true })).not.toBeChecked();
  const secondSave = page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith("/api/properties/pg-edit"));
  await form.getByRole("button", { name: "Save PG profile" }).click();
  const secondPayload = (await secondSave).postDataJSON();
  expect(secondPayload.amenities).toEqual(["Wi-Fi", "Laundry"]);
  expect(secondPayload.catalogChanges).toEqual([]);
  await page.reload();
  await expect(form.getByLabel("Wi-Fi", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Laundry", { exact: true })).toBeChecked();
  await expect(form.getByLabel("Other amenities")).toHaveValue("");
  await form.getByRole("button", { name: "Edit Laundry", exact: true }).click();
  await form.getByLabel("Amenity name").fill("Laundry corner");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await form.getByRole("button", { name: "Remove Wi-Fi" }).click();
  await expect(page.locator("#confirmDialog")).toContainText("from this PG");
  await page.locator("#confirmDialogAccept").click();
  const thirdSave = page.waitForRequest(request => request.method() === "PATCH" && request.url().endsWith("/api/properties/pg-edit"));
  await form.getByRole("button", { name: "Save PG profile" }).click();
  const thirdPayload = (await thirdSave).postDataJSON();
  expect(thirdPayload.amenities).toEqual(["Laundry corner"]);
  expect(thirdPayload.catalogChanges).toEqual([]);
  await expect(form.getByLabel("Laundry corner", { exact: true })).toBeChecked();
  expect(catalog).toEqual(["Laundry room"]);
  const box = await form.getByLabel("Other amenities").boundingBox();
  expect(box.height).toBeLessThanOrEqual(50);
  await expect(page.getByRole("heading", { name: "Make every detail feel right." })).toBeVisible();
});

test("listings display matching amenity icons and a fallback for custom names", async ({ page }) => {
  const listing = { ...property, amenities: ["Wi-Fi", "Laundry", "Roof garden", "Art studio"] };
  await page.route("**/api/public/properties**", route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith("/test-place") ? listing : [listing]
  }));
  await page.goto("/#home");
  const card = page.locator(".public-property-card .amenity-list");
  await expect(card.locator("span").filter({ hasText: "Wi-Fi" }).locator(".icon-wifi")).toBeVisible();
  await expect(card.locator("span").filter({ hasText: "Laundry" }).locator(".icon-laundry")).toBeVisible();
  await expect(card.locator("span").filter({ hasText: "Roof garden" }).locator(".icon-garden")).toBeVisible();
  await expect(card.locator("span").filter({ hasText: "Art studio" }).locator(".icon-plus")).toBeVisible();
  await page.getByRole("button", { name: "See prices & details" }).click();
  const details = page.locator(".public-detail-header .amenity-list");
  await expect(details.locator(".icon-wifi")).toBeVisible();
  await expect(details.locator(".icon-laundry")).toBeVisible();
  await expect(details.locator(".icon-garden")).toBeVisible();
  await expect(details.locator(".icon-plus")).toBeVisible();
});

test("property switcher, quick guide and profile use existing workspace actions", async ({ page }) => {
  const properties = [
    { id: "pg-one", name: "Willow House", location: "Baner", city: "Pune", description: "", capacity: 12, occupied: 4, rates: [], active: true, published: false },
    { id: "pg-two", name: "The Courtyard", location: "Kothrud", city: "Pune", description: "", capacity: 18, occupied: 7, rates: [], active: true, published: true }
  ];
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: { ...dashboard, organizationName: "Willow Living" } }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: properties }));
  await page.route("**/api/properties/*/rooms", route => route.fulfill({ json: [] }));
  await page.goto("/");

  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator('.nav-link[data-page="Overview"]')).toHaveAttribute("aria-current", "page");
  await expect(page.locator('.nav-link[data-page="Room details"]')).toBeHidden();
  await expect(page.locator('.nav-link[data-page="Rent & payments"]')).toBeHidden();
  await expect(page.locator('.nav-link[data-page="Maintenance"]')).toBeHidden();
  await expect(page.locator("#residentServicesToggle")).toBeHidden();
  await expect(page.locator("#residentServicesMenu")).toBeHidden();
  await page.locator("#workspaceSwitcher").click();
  await expect(page.locator("#workspaceMenu")).toBeVisible();
  await expect(page.locator("#workspaceMenu")).toContainText("Willow House");
  await page.locator('[data-workspace-property="pg-two"]').click();
  await expect(page.locator("#selectedPropertyName")).toHaveText("The Courtyard");
  await expect(page.locator('.nav-link[data-page="Properties"]')).toHaveAttribute("aria-current", "page");

  await page.locator("#helpButton").click();
  await expect(page.locator("#helpDialog")).toHaveJSProperty("open", true);
  await expect(page.locator("#helpGuideLinks button")).toHaveCount(4);
  await page.locator("#helpDialog").evaluate(dialog => dialog.close());
  await page.locator("#profileButton").click();
  await expect(page.locator("#accountDialog")).toHaveJSProperty("open", true);
  await page.locator("#accountDialog").evaluate(dialog => dialog.close());

  await page.locator('.nav-link[data-page="Find a PG"]').click();
  await expect(page.getByRole("heading", { name: "Find a PG that feels right." })).toBeVisible();
  await expect(page.locator(".public-property-card")).toHaveCount(1);
  await expect(page.locator(".public-search-highlights")).toContainText("Clear pricing");
  await page.locator("#publicSearchForm input[name='city']").fill("Empty");
  await page.locator("#publicSearchForm").getByRole("button", { name: "Search PGs" }).click();
  await expect(page.locator(".public-search-empty")).toContainText("Try another area or city");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator("#menuButton").click();
  await page.locator("#workspaceSwitcher").click();
  await expect(page.locator("#workspaceSwitcher")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#workspaceSwitcher")).toHaveAttribute("aria-expanded", "false");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("owner sidebar scrolls as one full-height area including the help section", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.goto("/");

  const sidebar = page.locator("#sidebar");
  const scrollMetrics = await sidebar.evaluate(element => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    overflowY: getComputedStyle(element).overflowY,
    navigationOverflowY: getComputedStyle(element.querySelector(".primary-nav")).overflowY
  }));
  expect(scrollMetrics.overflowY).toBe("auto");
  expect(scrollMetrics.navigationOverflowY).toBe("visible");
  expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);
  await sidebar.evaluate(element => { element.scrollTop = element.scrollHeight; });

  const sidebarBounds = await sidebar.boundingBox();
  const helpBounds = await page.locator("#sidebar .help-card").boundingBox();
  const profileBounds = await page.locator("#profileButton").boundingBox();
  expect(helpBounds.y).toBeGreaterThanOrEqual(sidebarBounds.y);
  expect(helpBounds.y + helpBounds.height).toBeLessThanOrEqual(sidebarBounds.y + sidebarBounds.height);
  expect(profileBounds.y + profileBounds.height).toBeLessThanOrEqual(sidebarBounds.y + sidebarBounds.height);
  await expect(page.locator("#helpButton")).toBeVisible();
  expect(await sidebar.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
});

test("staff management invitation form aligns role and property controls", async ({ page }) => {
  const property = { id: "staff-pg", name: "The Courtyard", location: "Baner", city: "Pune", description: "", capacity: 12, occupied: 4, rates: [], active: true, published: true };
  const invitation = { id: "invite-1", name: "Test Staff", email: "staff@example.com", designation: "Property manager", propertyName: property.name, expiresAt: "2027-01-01T00:00:00.000Z", status: "pending", deliveryStatus: "not_sent" };
  await page.setViewportSize({ width: 1536, height: 960 });
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [property] }));
  await page.route("**/api/owner/staff-management", route => route.fulfill({ json: { invitations: [invitation], staff: [] } }));
  await page.route("**/api/owner/staff-invitations/invite-1/email-preview", route => route.fulfill({ json: {
    to: invitation.email,
    subject: `Activate your Staywise staff account for ${property.name}`,
    message: "Hello Test Staff, you are invited to join the property team.",
    invitationUrl: "http://localhost:3000/staff/activate?token=test-token"
  } }));
  await page.route("**/api/owner/staff-invitations/invite-1/resend", route => route.fulfill({ json: { invitation } }));
  await page.goto("/?page=Staff%20workspace");

  const form = page.locator("#staffInviteForm");
  await expect(form).toBeVisible();
  await expect(page.getByText("Invite a teammate", { exact: true })).toBeVisible();
  const inviteFieldBoxes = await Promise.all(["Full name", "Email address", "Mobile number", "Role / designation", "Property"].map(label => form.getByLabel(label).boundingBox()));
  expect(new Set(inviteFieldBoxes.map(bounds => Math.round(bounds.y))).size).toBe(1);
  const submitBounds = await form.getByRole("button", { name: /Create invitation/ }).boundingBox();
  expect(Math.abs(submitBounds.y - inviteFieldBoxes[0].y)).toBeLessThanOrEqual(1);
  const roleBounds = await form.getByLabel("Role / designation").boundingBox();
  const propertyBounds = await form.getByLabel("Property").boundingBox();
  expect(Math.abs(roleBounds.y - propertyBounds.y)).toBeLessThanOrEqual(1);
  expect(roleBounds.height).toBe(propertyBounds.height);
  const propertyDropdown = form.locator("#inviteProperty");
  await expect(propertyDropdown).toHaveCSS("appearance", "none");
  await expect(propertyDropdown).toHaveCSS("background-image", /data:image\/svg\+xml/);
  await propertyDropdown.hover();
  await expect(propertyDropdown).toHaveCSS("border-color", "rgb(189, 141, 162)");
  await expect(propertyDropdown).toHaveCSS("background-color", "rgb(255, 248, 245)");
  await expect(propertyDropdown.locator("option:checked")).toHaveCSS("background-color", "rgb(243, 229, 222)");
  await page.getByRole("button", { name: "Preview email" }).click();
  await expect(page.locator("#staffEmailPreview")).toBeVisible();
  await expect(page.locator("#staffEmailPreview")).toContainText("Local email preview");
  await expect(page.locator("#staffEmailPreview")).toContainText("Copy activation link");
  await expect.poll(() => page.locator("#staffEmailPreview").evaluate(preview => {
    const bounds = preview.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
  })).toBe(true);
  await page.getByRole("button", { name: "Resend", exact: true }).click();
  await expect(page.locator("#staffEmailPreview")).toContainText("Local email preview");
  await expect(page.locator("#staffEmailPreview")).toContainText("Copy activation link");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("owner overview summary cards show live inventory and navigate to their sections", async ({ page }) => {
  const properties = [
    { id: "pg-1", name: "The Courtyard", location: "Indiranagar", city: "Bengaluru", description: "", capacity: 72, occupied: 42, rates: [], active: true, published: true },
    { id: "pg-2", name: "West Wing", location: "Koramangala", city: "Bengaluru", description: "", capacity: 84, occupied: 51, rates: [], active: true, published: true },
    { id: "pg-3", name: "Maple House", location: "HSR Layout", city: "Bengaluru", description: "", capacity: 60, occupied: 33, rates: [], active: true, published: false }
  ];
  await page.route("**/api/auth/session", route => route.fulfill({ json: { user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test" } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: {
    ...dashboard,
    collection: Array.from({ length: 12 }, (_, index) => (index + 1) * 1000),
    collectionLabels: Array.from({ length: 12 }, (_, index) => `M${index + 1}`),
    properties: properties.map(({ id, name, location, capacity, occupied }) => ({ id, name, location, capacity, occupied })),
    activity: [
      { name: "Aarav", initials: "A", action: "sent an enquiry", detail: "Cedar House · Website", time: "1h ago", amount: "Booking", color: "mint" },
      { name: "Diya", initials: "D", action: "sent an enquiry", detail: "Maple Residency · Website", time: "2h ago", amount: "Lost", color: "peach" },
      { name: "Mira", initials: "M", action: "sent an enquiry", detail: "The Fern · Manual entry", time: "3h ago", amount: "New enquiry", color: "lavender" }
    ],
    summary: { totalProperties: 1, totalBeds: 216, occupiedBeds: 126, availableBeds: 90, rentCollected: 107100 },
    filters: { month: "2026-12", year: 2026 },
    analytics: { monthly: [], propertyPerformance: [], tenantPayments: [], upcomingCheckIns: [], openRequests: [], recentTransactions: [] }
  } }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: properties }));
  await page.route("**/api/finance", route => route.fulfill({ json: {
    payments: [],
    summary: { totalCollected: 107100, collectedThisMonth: 107100, rentDueThisMonth: 0, depositsHeld: 0, pendingAmount: 0, pendingPaymentCount: 0, successfulPaymentCount: 3, failedPaymentCount: 0, expensesThisMonth: 0 }
  } }));
  await page.route("**/api/residents", route => route.fulfill({ json: [] }));

  await page.goto("/");
  await expect(page.getByRole("button", { name: "View 3 properties" })).toBeVisible();
  await expect(page.locator(".overview-property-stat")).not.toContainText("View property list");
  await expect(page.locator("#statsGrid .overview-card-scene")).toHaveCount(4);
  await expect(page.locator("#statsGrid .overview-card-scene svg").first()).toBeVisible();
  const summaryAccents = await page.locator("#statsGrid > .stat-card").evaluateAll(cards => cards.map(card => getComputedStyle(card, "::before").background));
  expect(new Set(summaryAccents).size).toBe(4);
  await expect(page.locator("#propertyInventorySummary")).toContainText("126 occupied");
  await expect(page.locator("#propertyInventorySummary")).toContainText("90 available");
  await expect(page.locator("#propertyInventorySummary")).toContainText("216 total beds");
  await expect(page.locator(".portfolio-summary-bar")).toHaveCSS("gap", "0px");
  await expect(page.locator(".portfolio-summary-occupied")).toHaveCSS("background-color", "rgb(50, 128, 90)");
  await expect(page.locator(".portfolio-summary-available")).toHaveCSS("background-color", "rgb(196, 77, 86)");
  await expect(page.locator(".property-status-occupied").first()).toHaveCSS("background-color", "rgb(50, 128, 90)");
  await expect(page.locator(".property-status-available").first()).toHaveCSS("background-color", "rgb(196, 77, 86)");
  await expect(page.locator(".occupied-count .property-bed-icon .icon").first()).toBeVisible();
  await expect(page.locator(".occupied-count .property-bed-icon").first()).toHaveCSS("color", "rgb(50, 128, 90)");
  await expect(page.locator(".available-count .property-bed-icon").first()).toHaveCSS("color", "rgb(196, 77, 86)");
  await expect(page.locator(".activity-result-booking")).toHaveCSS("color", "rgb(40, 107, 71)");
  await expect(page.locator(".activity-result-lost")).toHaveCSS("color", "rgb(161, 63, 73)");
  await expect(page.locator(".activity-result-new-enquiry")).toHaveCSS("color", "rgb(70, 101, 150)");
  await expect(page.locator(".activity-result-tone-mint")).toHaveCount(1);
  await expect(page.locator(".activity-card")).toHaveCSS("min-height", "0px");
  const overviewOrder = await page.locator("#pageContent").evaluate(content => {
    const children = [...content.children];
    return ["statsGrid", "dashboardInsights", "leadPreview"].map(id => children.indexOf(content.querySelector(`#${id}`)));
  });
  expect(overviewOrder[0]).toBeLessThan(overviewOrder[1]);
  expect(overviewOrder[1]).toBeLessThan(overviewOrder[2]);
  await expect(page.locator("html")).toHaveCSS("scrollbar-width", "thin");
  await expect(page.locator("#sidebar")).toHaveCSS("scrollbar-width", "thin");
  await expect(page.locator(".property-row").filter({ hasText: "The Courtyard" })).toContainText("42");
  await expect(page.locator(".property-row").filter({ hasText: "The Courtyard" })).toContainText("Beds occupied");
  await expect(page.locator(".property-row").filter({ hasText: "The Courtyard" })).toContainText("30");
  await expect(page.locator(".property-row").filter({ hasText: "The Courtyard" })).toContainText("Beds available");
  await expect(page.locator("#statsGrid .stat-top > span:first-child").first()).toHaveCSS("font-size", "15px");
  await page.locator("#collectionPeriod").selectOption("12");
  await expect(page.locator("#collectionPeriod")).toHaveValue("12");
  await page.locator("#collectionPeriod").selectOption("6");
  await expect(page.locator("#collectionPeriod")).toHaveValue("6");
  await expect(page.locator("#globalMonthPicker")).toBeVisible();
  await expect(page.locator("#globalMonthPicker")).toHaveValue("2026-12");
  const titlePositions = await page.locator("#statsGrid > .stat-card").evaluateAll(cards => cards.map(card => ({
    cardTop: Math.round(card.getBoundingClientRect().top),
    titleTop: Math.round(card.querySelector(".stat-top").getBoundingClientRect().top),
    cardHeight: Math.round(card.getBoundingClientRect().height)
  })));
  expect(new Set(titlePositions.map(position => position.titleTop)).size, `Overview card titles should align: ${JSON.stringify(titlePositions)}`).toBe(1);
  for (const width of [1280, 1024, 840, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const overlaps = await page.locator("#statsGrid > .stat-card").evaluateAll(cards => cards.flatMap(card => {
      const scene = card.querySelector(".overview-card-scene").getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      const content = [...card.children].filter(child => !child.classList.contains("overview-card-scene"));
      return content.flatMap(child => {
        const rect = child.getBoundingClientRect();
        const overlapsScene = rect.left < scene.right && rect.right > scene.left && rect.top < scene.bottom && rect.bottom > scene.top;
        const outsideCard = rect.left < bounds.left || rect.right > bounds.right || rect.top < bounds.top || rect.bottom > bounds.bottom;
        return overlapsScene || outsideCard ? [`${card.className}: ${child.className}`] : [];
      });
    }));
    expect(overlaps, `Overview content should fit without overlapping illustrations at ${width}px`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#statsGrid .stat-top > span:first-child").first()).toHaveCSS("font-size", "13px");
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator(".overview-property-stat")).not.toContainText("→");
  await expect(page.locator(".bed-inventory-stat")).toContainText("216");
  await expect(page.locator(".bed-inventory-stat")).toContainText("126");
  await expect(page.locator(".bed-inventory-stat")).toContainText("90");
  await expect(page.locator(".occupied-dot")).toHaveCSS("background-color", "rgb(50, 128, 90)");
  await expect(page.locator(".available-dot")).toHaveCSS("background-color", "rgb(196, 77, 86)");
  await page.locator(".bed-inventory-stat").click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Properties");
  await page.locator('.nav-link[data-page="Overview"]').click();
  await page.locator(".overview-occupancy-stat").click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Properties");
  await page.locator('.nav-link[data-page="Overview"]').click();
  await page.locator(".overview-collections-stat").click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Payments");
  await page.locator('.nav-link[data-page="Overview"]').click();
  await page.getByRole("button", { name: "View 3 properties" }).click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Properties");
  await expect(page.getByRole("heading", { name: "The Courtyard" })).toBeVisible();
});

test("owner overview attention panel expands to a compact color-coded task list", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: {
    ...dashboard,
    tasks: [
      { title: "Review stay request from Asha", detail: "The Amber House", tag: "Stay approval", tone: "lavender", due: "2h ago", page: "Bookings & leads" },
      { title: "Follow up with Ravi", detail: "The Amber House · New enquiry", tag: "Lead follow-up", tone: "peach", due: "1d ago", page: "Bookings & leads" },
      { title: "Repair the kitchen tap", detail: "The Amber House · Meera", tag: "Service request", tone: "mint", due: "3h ago", page: "Operations" }
    ]
  } }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.goto("/");

  const cards = page.locator("#taskList .task-item");
  await expect(cards).toHaveCount(3);
  await expect(page.locator("#taskCardToggle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#taskList")).toBeHidden();
  await expect(page.locator("#collectionChart.chart-empty .chart-empty-state")).toBeVisible();
  await expect(page.locator("#collectionChart")).toContainText("No collections yet");
  expect((await page.locator(".collection-card").boundingBox()).height).toBeLessThan(230);
  expect((await page.locator(".tasks-card").boundingBox()).height).toBeLessThan((await page.locator(".collection-card").boundingBox()).height);
  await page.locator("#taskCardToggle").click();
  await expect(page.locator("#taskCardToggle")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#taskList")).toBeVisible();
  for (const [index, color] of ["rgb(242, 239, 252)", "rgb(255, 245, 233)", "rgb(237, 248, 240)"].entries()) {
    const card = cards.nth(index);
    await expect(card.locator(".task-tag")).toHaveCSS("background-color", color);
    expect((await card.boundingBox()).height).toBeLessThanOrEqual(90);
    await expect(card.locator("details")).toHaveCount(0);
  }

  const leadCard = cards.nth(1);
  await expect(leadCard).toContainText("The Amber House · New enquiry");
  await expect(leadCard).toContainText("Added 1d ago");
  const openButton = leadCard.getByRole("button", { name: "Open" });
  await expect(openButton).toHaveCSS("background-image", /linear-gradient/);
  await openButton.click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Bookings & leads");
});

test("recent enquiries use readable status colors and refined source/action styling", async ({ page }) => {
  const leads = [
    { id: "lead-booking", name: "Purva", phone: "9876523285", property: "Basera", source: "Public PG page", rateId: null, moveIn: "2026-12-25", status: "Booking" },
    { id: "lead-lost", name: "Srushti", phone: "8979685978", property: "Basera", source: "Public PG page", rateId: null, moveIn: "2026-12-25", status: "Lost" },
    { id: "lead-new", name: "Siya", phone: "9180055545", property: "Basera", source: "Manual entry", rateId: null, moveIn: "2026-12-25", status: "New enquiry" }
  ];
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: leads }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.goto("/");

  const preview = page.locator("#leadPreview");
  await expect(preview.locator(".lead-row")).toHaveCount(3);
  await expect(preview.locator(".status-pill.booking")).toHaveCSS("background-color", "rgb(232, 245, 236)");
  await expect(preview.locator(".status-pill.lost")).toHaveCSS("background-color", "rgb(255, 240, 240)");
  await expect(preview.locator(".status-pill.new-enquiry")).toHaveCSS("background-color", "rgb(237, 243, 252)");
  await expect(preview.locator(".source-public-pg-page").first()).toHaveCSS("background-color", "rgb(237, 244, 251)");
  await expect(preview.locator(".source-manual-entry")).toHaveCSS("background-color", "rgb(244, 239, 248)");
  await expect(preview.locator(".lead-action.status-action-booking")).toHaveCSS("color", "rgb(40, 107, 71)");
  await expect(preview.locator(".lead-table thead th").first()).toHaveCSS("background-color", "rgb(251, 245, 243)");
  await expect(preview.getByRole("button", { name: /Open lead inbox/ })).toBeVisible();
  await preview.getByRole("button", { name: "View" }).click();
  await expect(page.locator("#leadDetailsDialog")).toBeVisible();
  await expect(page.locator(".lead-details-identity")).toContainText("Purva");
  await expect(page.locator("#leadDetailsContent")).toContainText("9876523285");
  await expect(page.locator("#leadDetailsContent")).toContainText("Basera");
  await page.getByRole("button", { name: "Close lead details" }).click();
  await expect(page.locator("#leadDetailsDialog")).not.toBeVisible();
  await expect(page.locator('[data-page="Mess menu"] .nav-icon svg')).toBeVisible();
  await expect(page.locator('[data-page="Food"] .nav-icon svg')).toHaveCount(1);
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

test("sample workspace preview shows fictional entries and functional page and property filters", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Preview workspace" }).first().click();
  await expect(page.getByText("SAMPLE DATA · NOT SAVED")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Cedar House" })).toBeVisible();
  await page.getByRole("combobox", { name: "Filter sample entries by property" }).selectOption("Maple Residency");
  await expect(page.getByRole("cell", { name: "Cedar House" })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "Maple Residency" })).toBeVisible();
  await page.getByRole("button", { name: "Residents" }).click();
  await expect(page.locator("h1.sample-preview-title")).toHaveText("Residents");
  await expect(page.getByRole("cell", { name: "Diya Nair" })).toBeVisible();
  await page.getByRole("button", { name: "Exit preview" }).click();
  await expect(page.getByRole("heading", { name: "Find a place to belong." })).toBeVisible();
});

test("empty states do not add decorative icons", async ({ page }) => {
  await page.goto("/");
  const iconContent = await page.evaluate(() => {
    const emptyState = document.createElement("div");
    emptyState.className = "empty-state";
    document.body.append(emptyState);
    const content = getComputedStyle(emptyState, "::before").content;
    emptyState.remove();
    return content;
  });
  expect(iconContent).toBe("none");
});

test("resident page shows an at-a-glance summary and keeps the global month picker active", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const propertyRecord = {
    id: "sample-pg", name: "Sample PG", location: "Baner", city: "Pune", description: "",
    capacity: 10, occupied: 1, rates: [], active: true, published: false
  };
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => {
    const month = new URL(route.request().url()).searchParams.get("month") || "2026-12";
    return route.fulfill({ json: {
      ...dashboard,
      properties: [propertyRecord],
      summary: { totalProperties: 1, totalBeds: 10, occupiedBeds: 1, availableBeds: 9, rentCollected: 0 },
      filters: { month, year: Number(month.slice(0, 4)) },
      analytics: { monthly: [], propertyPerformance: [], tenantPayments: [], upcomingCheckIns: [], openRequests: [], recentTransactions: [] }
    } });
  });
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [propertyRecord] }));
  await page.route("**/api/properties/sample-pg/rooms", route => route.fulfill({ json: [{
    id: "room-1", name: "Room 101", beds: [
      { id: "bed-occupied", label: "A", status: "occupied", residentName: "Sample Resident", stayId: "stay-1" },
      { id: "bed-available", label: "B", status: "available" },
      { id: "bed-reserved", label: "C", status: "reserved" },
      { id: "bed-maintenance", label: "D", status: "maintenance" }
    ]
  }] }));
  await page.route("**/api/residents", route => route.fulfill({ json: [
    {
      id: "stay-1", resident: { name: "Sample Resident", phone: "9876543210" }, propertyId: "sample-pg",
      property: "Sample PG", room: "101", bed: "A", planId: "month-with-food", contractedPrice: 8000,
      startDate: "2026-01-01", nextDueDate: "2027-01-01", status: "active"
    },
    {
      id: "stay-2", resident: { name: "Past Resident", phone: "9876543211" }, propertyId: "sample-pg",
      property: "Sample PG", room: "102", bed: "A", planId: "month-with-food", contractedPrice: 8000,
      startDate: "2025-01-01", nextDueDate: "2025-12-01", status: "ended"
    }
  ] }));
  await page.goto("/");
  await page.locator('.nav-link[data-page="Residents"]').click();
  await expect(page.locator(".resident-summary-card")).toHaveCount(4);
  await expect(page.locator(".resident-summary-active strong")).toHaveText("1");
  await expect(page.locator(".resident-summary-due strong")).toHaveText("0");
  await expect(page.locator(".resident-summary-icon .icon")).toHaveCount(4);
  await expect(page.locator(".resident-summary-active .icon")).toHaveClass(/icon-bed/);
  await expect(page.locator(".resident-summary-card strong").first()).toHaveCSS("text-align", "right");
  expect((await page.locator(".resident-summary-card").first().boundingBox()).height).toBeLessThanOrEqual(70);
  await expect(page.locator(".resident-results-meta")).toContainText("2 matching · 2 total");
  const filterPanelBounds = await page.locator(".resident-filter-panel").boundingBox();
  const resultCountBounds = await page.locator(".resident-results-meta").boundingBox();
  expect(resultCountBounds.y).toBeGreaterThanOrEqual(filterPanelBounds.y);
  expect(resultCountBounds.y + resultCountBounds.height).toBeLessThanOrEqual(filterPanelBounds.y + filterPanelBounds.height);
  const propertyFilterWidth = (await page.locator("#residentPropertyFilter").boundingBox()).width;
  const statusFilterWidth = (await page.locator("#residentStatusFilter").boundingBox()).width;
  const residentSearchWidth = (await page.locator("#residentSearch").boundingBox()).width;
  expect(residentSearchWidth).toBeLessThanOrEqual(520);
  expect(propertyFilterWidth).toBeLessThanOrEqual(220);
  expect(statusFilterWidth).toBeLessThanOrEqual(220);
  const residentTableWidths = await page.locator(".resident-table-wrap").evaluate(wrapper => ({
    wrapper: wrapper.clientWidth,
    table: wrapper.querySelector("table").getBoundingClientRect().width
  }));
  expect(Math.abs(residentTableWidths.table - residentTableWidths.wrapper)).toBeLessThanOrEqual(1);
  await expect(page.locator(".status-pill.active")).toHaveText("Active");
  await expect(page.locator(".status-pill.active")).toHaveCSS("color", "rgb(40, 107, 71)");
  await expect(page.locator(".status-pill.ended")).toHaveText("Ended");
  await expect(page.getByRole("button", { name: "Edit stay for Sample Resident" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Edit stay for Sample Resident" }).locator(".icon")).toBeVisible();
  await expect(page.getByRole("button", { name: "End stay for Sample Resident" }).locator(".icon")).toHaveClass(/icon-logout/);
  await page.getByRole("button", { name: "Edit stay for Sample Resident" }).click();
  const roomFieldBounds = await page.locator('#residentStayEditForm label:has([name="room"])').boundingBox();
  const bedFieldBounds = await page.locator('#residentStayEditForm label:has([name="bed"])').boundingBox();
  expect(Math.abs(roomFieldBounds.y - bedFieldBounds.y)).toBeLessThanOrEqual(1);
  expect(roomFieldBounds.x + roomFieldBounds.width).toBeLessThanOrEqual(bedFieldBounds.x);
  await page.locator("#cancelResidentStayEdit").click();
  await expect(page.locator("#globalMonthPicker")).toBeVisible();
  await expect(page.locator("#globalMonthPicker")).toHaveValue("2026-12");
  await page.locator("#globalMonthPicker").fill("2027-01");
  await expect(page.locator("#globalMonthLabel")).toHaveText("Jan 2027");
  await expect(page.locator(".resident-summary-due strong")).toHaveText("1");
  await page.locator("#residentSearch").fill("no matching resident");
  await expect(page.locator("#residentSearchCount")).toContainText("0 matching");
  await expect(page.locator("#residentSearchEmpty")).toHaveCount(0);
  await page.locator('.nav-link[data-page="Properties"]').click();
  const propertiesLayout = await page.evaluate(() => {
    const bounds = selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      workspace: bounds(".property-workspace"),
      propertyList: bounds(".property-list-panel"),
      details: bounds(".property-detail-panel"),
      inventory: bounds(".property-inventory-panel"),
      inventoryStats: bounds(".room-inventory-stats"),
      sharingFilters: bounds(".room-sharing-filters")
    };
  });
  expect(Math.abs(propertiesLayout.propertyList.x - propertiesLayout.workspace.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(propertiesLayout.details.x - propertiesLayout.workspace.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(propertiesLayout.inventory.x - propertiesLayout.workspace.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(propertiesLayout.inventory.width - propertiesLayout.workspace.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(propertiesLayout.inventoryStats.y - propertiesLayout.sharingFilters.y)).toBeLessThanOrEqual(4);
  for (const [status, color] of [
    ["occupied", "rgb(40, 107, 71)"],
    ["available", "rgb(161, 63, 73)"],
    ["reserved", "rgb(120, 92, 53)"],
    ["maintenance", "rgb(134, 80, 68)"]
  ]) {
    const bedCard = page.locator(`.room-bed-card.bed-${status}`);
    const bedVisual = bedCard.locator(".bed-card-visual");
    await expect(bedVisual).toBeVisible();
    await expect(bedVisual).toHaveCSS("color", color);
    const bedCardBounds = await bedCard.boundingBox();
    const bedVisualBounds = await bedVisual.boundingBox();
    expect(bedCardBounds.height).toBeLessThanOrEqual(85);
    expect(bedCardBounds.width).toBeLessThanOrEqual(220);
    expect(bedVisualBounds.x).toBeLessThanOrEqual(bedCardBounds.x + bedCardBounds.width * 0.6);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#globalMonthPicker")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("resident dashboard prioritizes rent and keeps its actions usable on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const serviceRequests = [
    { id: "ticket-low", ticketNumber: "SR-1001", subject: "Loose wardrobe handle", category: "Maintenance", priority: "low", status: "submitted", room: "A-12", createdAt: "2026-12-25T09:00:00Z", message: "The wardrobe handle needs tightening.", updates: [], accessPermission: false },
    { id: "ticket-normal", ticketNumber: "SR-1002", subject: "Wi-Fi connection drops", category: "Maintenance", priority: "normal", status: "assigned", room: "A-12", createdAt: "2026-12-25T09:00:00Z", message: "The connection drops intermittently.", updates: [], accessPermission: false },
    { id: "ticket-high", ticketNumber: "SR-1003", subject: "Bathroom tap is leaking", category: "Maintenance", priority: "high", status: "in_progress", room: "A-12", createdAt: "2026-12-25T09:00:00Z", message: "Water is leaking from the bathroom tap.", updates: [], accessPermission: false },
    { id: "ticket-urgent", ticketNumber: "SR-1004", subject: "Power outage in room", category: "Maintenance", priority: "urgent", status: "submitted", room: "A-12", createdAt: "2026-12-25T09:00:00Z", message: "There is no power in the room.", updates: [], accessPermission: false }
  ];
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "resident", status: "active", fullName: "Sample Resident", email: "resident@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: dashboard }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.route("**/api/occupier/stay", route => route.fulfill({ json: {
    hasActiveStay: true,
    resident: { name: "Sample Resident" },
    room: "A-12",
    bed: "Bed 2",
    property: { name: "The Amber House", location: "Baner", amenities: ["Wi-Fi", "Laundry"], houseRules: ["Quiet hours after 10 PM"] },
    billing: { baseRent: 12500, outstandingAmount: 12500, status: "pending", canPay: true },
    nextDueDate: "2026-12-31",
    nextDueAmount: 12500,
    plan: { label: "Monthly", period: "month", foodIncluded: true, price: 12500 },
    serviceRequests,
    notices: []
  } }));
  await page.route("**/api/occupier/meal-skips", route => route.fulfill({ json: {
    cutoffs: { breakfast: "07:00", lunch: "11:00", eveningSnacks: "16:00", dinner: "19:00" },
    requests: []
  } }));
  await page.route("**/api/occupier/payments", route => route.fulfill({ json: [] }));
  await page.goto("/?page=Resident%20app");
  await expect(page.locator(".resident-portal")).toBeVisible();
  const residentPageHeading = await page.locator(".page-heading").boundingBox();
  const residentDashboardCard = await page.locator(".resident-portal").boundingBox();
  expect(Math.abs(residentPageHeading.x - residentDashboardCard.x)).toBeLessThanOrEqual(1);
  expect(Math.abs((residentPageHeading.x + residentPageHeading.width) - (residentDashboardCard.x + residentDashboardCard.width))).toBeLessThanOrEqual(1);
  await expect(page.locator('.nav-link[data-page="Room details"]')).toBeVisible();
  await expect(page.locator('.nav-link[data-page="Rent & payments"]')).toBeVisible();
  await expect(page.locator('.nav-link[data-page="Maintenance"]')).toBeVisible();
  await expect(page.locator('.nav-link[data-page="Resident app"]')).toContainText("My Stay");
  await expect(page.locator("#residentServicesToggle")).toBeVisible();
  await expect(page.locator("#residentServicesMenu")).toBeHidden();
  await expect(page.locator(".resident-service-item")).toHaveCount(0);
  await page.locator("#residentServicesToggle").click();
  await expect(page.locator("#residentServicesMenu")).toBeVisible();
  await expect(page.locator("#residentServicesMenu .nav-link")).toHaveText(["Food", "Laundry", "Visitors", "Emergency SOS"]);
  await page.locator('.nav-link[data-page="Food"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Food");
  await expect(page.locator(".resident-service-item")).toHaveCount(1);
  await expect(page.locator(".resident-services-page")).toContainText("Food");
  await expect(page.locator(".resident-service-icon")).toHaveCSS("color", "rgb(201, 130, 59)");
  await expect(page.locator(".resident-services-page")).not.toContainText("Laundry");
  await page.locator('.nav-link[data-page="Laundry"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Laundry");
  await expect(page.locator(".resident-services-page")).toContainText("Laundry");
  await expect(page.locator(".resident-service-icon")).toHaveCSS("color", "rgb(97, 124, 174)");
  await page.locator('.nav-link[data-page="Visitors"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Visitors");
  await expect(page.locator(".resident-services-page")).toContainText("Visitors");
  await expect(page.locator(".resident-service-icon")).toHaveCSS("color", "rgb(78, 138, 100)");
  await page.locator('.nav-link[data-page="Emergency SOS"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Emergency SOS");
  await expect(page.locator(".resident-services-page")).toContainText("local emergency services");
  await expect(page.locator(".resident-service-icon")).toHaveCSS("color", "rgb(182, 72, 72)");
  await expect(page.locator(".resident-service-status")).toHaveCSS("color", "rgb(161, 63, 73)");
  await page.locator('.nav-link[data-page="Resident app"]').click();
  await page.locator('.nav-link[data-page="Room details"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Room details");
  await expect(page.locator("#resident-room-details")).toBeVisible();
  await expect(page.locator("#resident-room-details")).toContainText("Bed 2");
  await expect(page.locator("#resident-room-details .icon-wifi")).toBeVisible();
  await expect(page.locator("#resident-room-details .icon-laundry")).toBeVisible();
  await page.locator('.nav-link[data-page="Rent & payments"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Rent & payments");
  await expect(page.locator(".payment-history")).toBeVisible();
  await page.locator('.nav-link[data-page="Maintenance"]').click();
  await expect(page.locator("#breadcrumbCurrent")).toHaveText("Maintenance");
  await expect(page.locator("#resident-maintenance")).toBeVisible();
  await expect(page.locator(".resident-ticket")).toHaveCount(4);
  const highPriorityTicket = page.locator(".resident-ticket").filter({ hasText: "Bathroom tap is leaking" });
  await expect(highPriorityTicket.locator(".resident-ticket-description")).toBeHidden();
  await expect(highPriorityTicket.locator(".resident-ticket-summary")).toContainText("Bathroom tap is leaking");
  await expect(highPriorityTicket.locator(".priority-pill")).toHaveCSS("color", "rgb(161, 63, 73)");
  await expect(page.locator(".resident-ticket .priority-low")).toHaveCSS("color", "rgb(40, 107, 71)");
  await expect(page.locator(".resident-ticket .priority-normal")).toHaveCSS("color", "rgb(61, 102, 149)");
  await expect(page.locator(".resident-ticket .priority-urgent")).toHaveCSS("color", "rgb(123, 34, 44)");
  await highPriorityTicket.locator(".resident-ticket-summary").click();
  await expect(highPriorityTicket).toHaveAttribute("open", "");
  await expect(highPriorityTicket.locator(".resident-ticket-description")).toContainText("Water is leaking");
  await expect(page.locator("#newServiceRequest")).toBeVisible();
  const requestHeading = await page.locator(".resident-request-heading").boundingBox();
  const requestButton = await page.locator("#newServiceRequest").boundingBox();
  expect(Math.abs((requestHeading.y + requestHeading.height / 2) - (requestButton.y + requestButton.height / 2))).toBeLessThan(3);
  await page.locator("#newServiceRequest").click();
  await expect(page.locator("#serviceRequestModal")).toHaveJSProperty("open", true);
  await expect(page.locator('#serviceRequestForm button[type="submit"]')).toHaveText("Send request");
  const requestCategoryBounds = await page.locator('#serviceRequestForm label:has(select[name="category"])').boundingBox();
  const requestUrgencyBounds = await page.locator('#serviceRequestForm label:has(select[name="priority"])').boundingBox();
  expect(requestCategoryBounds.y).toBeCloseTo(requestUrgencyBounds.y, 0);
  await page.locator("#serviceRequestModal").evaluate(dialog => dialog.close());
  await page.locator('.nav-link[data-page="Resident app"]').click();
  await expect(page.locator(".rent-card")).toContainText("Next rent payment");
  await expect(page.locator("#demoRentPaymentForm")).toBeVisible();
  const summaryCards = await page.locator(".resident-summary-grid article").evaluateAll(cards =>
    cards.map(card => card.getBoundingClientRect().toJSON())
  );
  expect(summaryCards).toHaveLength(3);
  expect(summaryCards[0].y).toBeCloseTo(summaryCards[1].y, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#demoRentPaymentForm")).toBeVisible();
  const mobileForm = await page.locator("#demoRentPaymentForm").boundingBox();
  expect(mobileForm.x).toBeGreaterThanOrEqual(0);
  expect(mobileForm.x + mobileForm.width).toBeLessThanOrEqual(390);
  await page.locator("#menuButton").click();
  await page.locator("#residentServicesToggle").click();
  await expect(page.locator("#residentServicesMenu")).toBeVisible();
  await page.locator('.nav-link[data-page="Food"]').click();
  await expect(page.locator(".resident-services-page")).toContainText("Food");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("lead inbox summarizes the pipeline and color-codes each status", async ({ page }) => {
  const propertyRecord = {
    id: "sample-pg", name: "Sample PG", location: "Baner", city: "Pune", description: "",
    capacity: 10, occupied: 1, rates: [], active: true, published: false
  };
  const leads = ["New enquiry", "Follow-up", "Visit scheduled", "Booking", "Lost"].map((status, index) => ({
    id: `lead-${index}`, name: `Sample Lead ${index}`, phone: "9876543210", property: "Sample PG",
    propertyId: "sample-pg", source: "Website", status, moveIn: "2027-01-12", rateId: ""
  }));
  const stayRequests = [{
    id: "lead-4", rateId: "", stayLength: 1, billingPeriod: "month", pricePerPeriod: 1000,
    estimatedTotal: 1000, deposit: 0, approvalStatus: "rejected"
  }];
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role: "owner", status: "active", fullName: "Test Owner", email: "owner@example.com" }, csrfToken: "test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: {
    ...dashboard,
    properties: [propertyRecord],
    summary: { totalProperties: 1, totalBeds: 10, occupiedBeds: 1, availableBeds: 9, rentCollected: 0 },
    filters: { month: "2026-12", year: 2026 },
    analytics: { monthly: [], propertyPerformance: [], tenantPayments: [], upcomingCheckIns: [], openRequests: [], recentTransactions: [] }
  } }));
  await page.route("**/api/leads", route => route.fulfill({ json: leads }));
  await page.route("**/api/stay-requests", route => route.fulfill({ json: stayRequests }));
  await page.route("**/api/properties", route => route.fulfill({ json: [propertyRecord] }));
  await page.goto("/");
  await page.locator('.nav-link[data-page="Bookings & leads"]').click();
  await expect(page.locator(".lead-inbox-summary")).toContainText("5");
  await expect(page.locator(".lead-inbox-summary")).toContainText("3");
  await expect.poll(() => page.locator(".inbox-table-wrap").evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  for (const [status, color] of [
    ["New enquiry", "rgb(70, 101, 150)"],
    ["Follow-up", "rgb(138, 93, 50)"],
    ["Visit scheduled", "rgb(108, 85, 140)"],
    ["Booking", "rgb(40, 107, 71)"],
    ["Lost", "rgb(161, 63, 73)"]
  ]) {
    const control = page.locator(".lead-status-select").nth(["New enquiry", "Follow-up", "Visit scheduled", "Booking", "Lost"].indexOf(status));
    await expect(control).toHaveValue(status);
    await expect(control).toHaveCSS("color", color);
  }
  await expect(page.locator(".status-pill.lost").first()).toHaveCSS("background-color", "rgb(255, 240, 240)");
  await page.locator("#leadPipelineFilter").selectOption("Lost");
  await expect(page.locator("#leadResultCount")).toContainText("1 matching");
  await expect(page.locator("#leadSearchEmpty")).toHaveCount(0);
  await page.locator("#leadSearch").fill("no matching enquiry");
  await expect(page.locator("#leadResultCount")).toContainText("0 matching");
  await expect(page.locator("#moduleContent .empty-state")).toHaveCount(0);
  await page.locator('.nav-link[data-page="Properties"]').click();
  await page.locator("#propertySearch").fill("no matching property");
  await expect(page.locator("#propertySearchCount")).toContainText("0 matching");
  await expect(page.locator(".property-filter-empty")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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

test("stay length unit sits beside its label and date fields align", async ({ page }) => {
  const dailyProperty = {
    ...property,
    rates: [{ ...property.rates[0], enabled: true, period: "day", sharingType: 1, minimumStay: 1 }]
  };
  await page.route("**/api/public/properties**", route => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: url.pathname.endsWith("/test-place") ? dailyProperty : [dailyProperty] });
  });
  await page.goto("/#home");
  await page.getByRole("button", { name: "See prices & details" }).click();

  const stayLengthLabel = page.locator(".stay-length-label");
  await expect(stayLengthLabel).toHaveText("Stay length (Days)");
  const dateInput = await page.locator("#stayRequestForm input[name='moveIn']").boundingBox();
  const lengthInput = await page.locator("#stayRequestForm input[name='stayLength']").boundingBox();
  expect(Math.abs(dateInput.y - lengthInput.y)).toBeLessThanOrEqual(1);
  expect(dateInput.height).toBe(lengthInput.height);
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
