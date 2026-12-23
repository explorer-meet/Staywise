const { test, expect } = require("@playwright/test");

const pageIssues = new WeakMap();
const baseUrl = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT || "3101"}`;
const appOrigin = new URL(baseUrl).origin;

test.beforeEach(async ({ page }) => {
  const issues = [];
  pageIssues.set(page, issues);
  page.on("pageerror", error => issues.push(`Page error: ${error.message}`));
  page.on("console", message => {
    if (message.type() !== "error") return;
    if (/^Failed to load resource:/i.test(message.text())) return;
    const source = message.location().url;
    if (!source || new URL(source).origin === appOrigin) issues.push(`Console error: ${message.text()}`);
  });
  page.on("requestfailed", request => {
    if (new URL(request.url()).origin !== appOrigin) return;
    const failure = request.failure()?.errorText;
    if (failure && failure !== "net::ERR_ABORTED") issues.push(`Request failed: ${request.method()} ${request.url()} (${failure})`);
  });
  page.on("response", response => {
    if (new URL(response.url()).origin === appOrigin && response.status() >= 500) {
      issues.push(`Server error: ${response.status()} ${response.request().method()} ${response.url()}`);
    } else if (new URL(response.url()).origin === appOrigin && response.status() >= 400 && !new URL(response.url()).pathname.startsWith("/api/")) {
      issues.push(`Failed asset or route: ${response.status()} ${response.url()}`);
    }
  });
});

test.afterEach(async ({ page }, testInfo) => {
  const issues = pageIssues.get(page) || [];
  if (!issues.length) return;
  await testInfo.attach("browser-and-network-diagnostics", {
    body: Buffer.from(issues.join("\n")),
    contentType: "text/plain"
  });
  if (testInfo.status === testInfo.expectedStatus) {
    throw new Error(`Unexpected browser or network issues:\n${issues.join("\n")}`);
  }
});

module.exports = { test, expect };
