const crypto = require("node:crypto");
const { promisify } = require("node:util");
const database = require("./database");

const scrypt = promisify(crypto.scrypt);
const SESSION_COOKIE = "staywise_session";
const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt}$${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [algorithm, cost, blockSize, parallelization, salt, keyHex] = String(storedHash || "").split("$");
  if (algorithm !== "scrypt" || cost !== "16384" || blockSize !== "8" || parallelization !== "1" || !salt || !/^[a-f0-9]{128}$/i.test(keyHex || "")) {
    return false;
  }
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, salt, expected.length, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(expected, actual);
}

function readCookie(request) {
  const cookies = String(request.headers.cookie || "").split(";");
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() === SESSION_COOKIE) return cookie.slice(separator + 1).trim();
  }
  return "";
}

async function getSession(request) {
  const token = readCookie(request);
  if (!token) return null;
  const tokenHash = sha256(token);
  const session = await database.findAuthSession(tokenHash);
  return session ? { ...session, tokenHash } : null;
}

function setSessionCookie(response, token, secure) {
  const flags = [`${SESSION_COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${SESSION_LIFETIME_MS / 1000}`];
  if (secure) flags.push("Secure");
  response.setHeader("Set-Cookie", flags.join("; "));
}

function clearSessionCookie(response, secure) {
  const flags = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (secure) flags.push("Secure");
  response.setHeader("Set-Cookie", flags.join("; "));
}

async function startSession(user, request, response) {
  const previousSession = await getSession(request);
  if (previousSession) await database.deleteAuthSession(previousSession.tokenHash);
  const token = crypto.randomBytes(32).toString("base64url");
  const csrfToken = crypto.randomBytes(32).toString("hex");
  const secure = process.env.NODE_ENV === "production" || Boolean(request.socket.encrypted);
  await database.createAuthSession({
    id: crypto.randomUUID(),
    userId: user.id,
    tokenHash: sha256(token),
    csrfToken,
    expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
    userAgent: String(request.headers["user-agent"] || "").slice(0, 255)
  });
  setSessionCookie(response, token, secure);
  return { user, csrfToken };
}

async function endSession(response, session) {
  if (session) await database.deleteAuthSession(session.tokenHash);
  const secure = process.env.NODE_ENV === "production";
  clearSessionCookie(response, secure);
}

function hasValidCsrfToken(session, request) {
  const supplied = request.headers["x-csrf-token"];
  if (typeof supplied !== "string") return false;
  const expectedBytes = Buffer.from(session.csrfToken);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && crypto.timingSafeEqual(expectedBytes, suppliedBytes);
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const forwardedProtocol = process.env.TRUST_PROXY === "true" && request.headers["x-forwarded-proto"] === "https";
    const protocol = request.socket.encrypted || forwardedProtocol ? "https:" : "http:";
    return new URL(origin).origin === new URL(`${protocol}//${request.headers.host}`).origin;
  } catch {
    return false;
  }
}

module.exports = {
  SESSION_LIFETIME_MS,
  normalizeEmail,
  hashPassword,
  verifyPassword,
  sha256,
  getSession,
  startSession,
  endSession,
  hasValidCsrfToken,
  sameOrigin
};
