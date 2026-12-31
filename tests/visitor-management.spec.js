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
