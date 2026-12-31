const { test, expect } = require("@playwright/test");

test("resident visitor dashboard renders filters, monitoring, notifications and empty states", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role:"resident", status:"active", fullName:"Sample Resident", email:"resident@example.com" }, csrfToken:"test"
  } }));
  await page.route("**/api/occupier/stay", route => route.fulfill({ json: {
    hasActiveStay:true, id:"stay-1", room:"A-12", property:{ name:"The Amber House", amenities:[], houseRules:[] },
    plan:{ label:"Monthly", foodIncluded:false }, resident:{ name:"Sample Resident" }, notices:[]
  } }));
  await page.route("**/api/visitors**", route => {
    const url = new URL(route.request().url());
    const checkedIn = url.searchParams.get("status") === "checked_in";
    const visitor = {
      id:"visitor-1", propertyId:"property-1", propertyName:"The Amber House", residentId:"resident-1",
      residentName:"Sample Resident", room:"A-12", visitorName:"Asha", phone:"9876543210",
      visitDate:"2026-12-30", expectedTime:"11:00", validityMinutes:180, status:checkedIn ? "checked_in" : "approved",
      checkedInAt:"2026-12-30T11:05:00Z"
    };
    return route.fulfill({ json: checkedIn ? [visitor] : [visitor] });
  });
  await page.route("**/api/visitor-notifications", route => route.fulfill({ json: [
    { id:"notice-1", type:"approved", message:"Your visitor request was approved.", createdAt:"2026-12-30T10:00:00Z" }
  ] }));
  await page.goto("/?page=Visitors");
  await expect(page.locator(".visitor-dashboard")).toBeVisible();
  await expect(page.locator("#visitorFilters")).toBeVisible();
  await expect(page.locator(".visitor-monitor")).toContainText("Currently checked in");
  await expect(page.locator(".visitor-notifications")).toContainText("Your visitor request was approved.");
  await expect(page.locator(".visitor-row")).toContainText("Asha");
  await expect(page.locator("#visitorQrPass")).toBeAttached();
});

test("staff walk-in resident stay options show the resident name", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role:"staff", status:"active", fullName:"Sample Staff", email:"staff@example.com" }, csrfToken:"test"
  } }));
  await page.route("**/api/residents", route => route.fulfill({ json: [
    {
      id:"stay-1", resident:{ id:"resident-1", name:"Sample Resident", phone:"9876543210" },
      propertyId:"property-1", property:"Livzo Pink House", room:"101", bed:"A", status:"active"
    }
  ] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [] }));
  await page.route("**/api/visitors**", route => route.fulfill({ json: [] }));
  await page.route("**/api/visitor-notifications", route => route.fulfill({ json: [] }));
  await page.goto("/?page=Visitors");
  const residentStay = page.getByLabel("Resident / stay");
  await expect(residentStay.locator('option[value="stay-1"]')).toHaveText("Sample Resident · Livzo Pink House · Room 101");
  await expect(residentStay).not.toContainText("[object Object]");
});

test("staff electricity property selects list assigned properties", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role:"staff", status:"active", fullName:"Sample Staff", email:"staff@example.com", staffId:"staff-1" }, csrfToken:"test"
  } }));
  await page.route("**/api/properties", route => route.fulfill({ json: [
    { id:"property-1", name:"Livzo Pink House" }
  ] }));
  await page.route("**/api/electricity/**", route => route.fulfill({ json: [] }));
  await page.route("**/api/residents", route => route.fulfill({ json: [] }));
  await page.goto("/?page=Electricity");
  await expect(page.locator("#electricityMeterForm").getByLabel("Property").locator('option[value="property-1"]')).toHaveText("Livzo Pink House");
  await expect(page.locator("#electricityTariffForm").getByLabel("Property").locator('option[value="property-1"]')).toHaveText("Livzo Pink House");
});

test("owner visitor pass displays a 4-digit code without a QR image", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role:"owner", status:"active", fullName:"Test Owner", email:"owner@example.com" }, csrfToken:"test"
  } }));
  await page.route("**/api/dashboard**", route => route.fulfill({ json: {
    organizationName:"Test Organization", stats:[], collection:[], collectionLabels:[], tasks:[], properties:[], activity:[],
    collectionTotal:0, filters:{ month:"2026-12", year:2026 },
    summary:{ totalProperties:1, totalBeds:0, occupiedBeds:0, availableBeds:0, rentCollected:0 },
    analytics:{ monthly:[], propertyPerformance:[], tenantPayments:[], upcomingCheckIns:[], openRequests:[], recentTransactions:[] }
  } }));
  await page.route("**/api/leads", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties", route => route.fulfill({ json: [{ id:"property-1", name:"Livzo Pink House" }] }));
  await page.route("**/api/residents", route => route.fulfill({ json: [] }));
  await page.route("**/api/visitor-blacklist", route => route.fulfill({ json: [] }));
  await page.route("**/api/properties/property-1/visitor-policy", route => route.fulfill({ json: {
    visitingStart:"08:00", visitingEnd:"20:00", maxDurationMinutes:180, requirePhotoId:false, allowWalkIn:true
  } }));
  await page.route("**/api/visitors**", route => route.fulfill({ json: [{
    id:"visitor-1", propertyId:"property-1", propertyName:"Livzo Pink House", residentId:"resident-1",
    residentName:"Sample Resident", room:"101", visitorName:"Asha", phone:"9876543210",
    visitDate:"2026-12-30", expectedTime:"11:00", validityMinutes:180, status:"approved"
  }] }));
  await page.route("**/api/visitors/visitor-1/pass", route => route.fulfill({ json: {
    passCode:"1234", visitor:{
      id:"visitor-1", visitorName:"Asha", visitDate:"2026-12-30", expectedTime:"11:00"
    }
  } }));
  await page.goto("/?page=Visitors");
  await page.getByRole("button", { name:"View visitor code" }).click();
  await expect(page.locator("#visitorQrPass")).toContainText("1234");
  await expect(page.locator("#visitorQrPass")).not.toContainText("Raw QR token");
  await expect(page.locator("#visitorQrPass img")).toHaveCount(0);
});

test("staff verifies a visitor with a 4-digit code", async ({ page }) => {
  await page.route("**/api/auth/session", route => route.fulfill({ json: {
    user: { role:"staff", status:"active", fullName:"Sample Staff", email:"staff@example.com", staffId:"staff-1" }, csrfToken:"test"
  } }));
  await page.route("**/api/properties", route => route.fulfill({ json: [{ id:"property-1", name:"Livzo Pink House" }] }));
  await page.route("**/api/residents", route => route.fulfill({ json: [] }));
  await page.route("**/api/visitors**", route => route.fulfill({ json: [] }));
  await page.route("**/api/visitors/verify", route => route.fulfill({ json: {
    id:"visitor-1", visitorName:"Asha", residentName:"Sample Resident", room:"101", status:"approved"
  } }));
  await page.route("**/api/visitor-notifications", route => route.fulfill({ json: [] }));
  await page.goto("/?page=Visitors");
  await page.getByLabel("Visitor code").fill("1234");
  await page.getByRole("button", { name:"Verify code" }).click();
  await expect(page.locator("#visitorVerification")).toContainText("Asha");
  await expect(page.locator("#visitorVerification")).toContainText("Check in");
});
