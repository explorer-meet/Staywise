const { randomUUID } = require("node:crypto");
const readline = require("node:readline");
const auth = require("../auth");
const database = require("../database");

function ask(input, question) {
  return new Promise(resolve => input.question(question, resolve));
}

function askPassword() {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error("Run this command from an interactive terminal to enter the administrator password securely.");
  }
  return new Promise((resolve, reject) => {
    let password = "";
    const input = process.stdin;
    process.stdout.write("Password (12-128 characters): ");
    input.setEncoding("utf8");
    input.setRawMode(true);
    input.resume();
    const finish = (error, value) => {
      input.removeListener("data", onData);
      input.setRawMode(false);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = character => {
      if (character === "\u0003") return finish(new Error("Administrator creation cancelled."));
      if (character === "\r" || character === "\n") return finish(null, password);
      if (character === "\u007f" || character === "\b") {
        if (password.length) {
          password = password.slice(0, -1);
          process.stdout.write("\b \b");
        }
        return;
      }
      if (character >= " " && character.length === 1 && password.length < 128) {
        password += character;
        process.stdout.write("*");
      }
    };
    input.on("data", onData);
  });
}

async function main() {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  let fullName;
  let email;
  let phone;
  try {
    fullName = (await ask(prompt, "Administrator name: ")).trim();
    email = (await ask(prompt, "Administrator email: ")).trim();
    phone = (await ask(prompt, "Administrator phone: ")).trim();
  } finally {
    prompt.close();
  }
  const password = await askPassword();
  if (fullName.length < 2 || fullName.length > 100) throw new Error("Name must be between 2 and 100 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error("Enter a valid email address.");
  const phoneDigits = phone.replace(/\D/g, "").length;
  if (phone.length > 30 || phoneDigits < 7 || phoneDigits > 15) throw new Error("Enter a valid phone number.");
  if (password.length < 12 || password.length > 128) throw new Error("Password must be between 12 and 128 characters.");

  await database.initializeDatabase();
  await database.createPlatformAdminAccount({
    id: randomUUID(),
    fullName,
    email,
    emailNormalized: auth.normalizeEmail(email),
    phone,
    passwordHash: await auth.hashPassword(password)
  });
  console.log("Platform administrator created. Sign in with the supplied email and password.");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(async () => {
  await database.closeDatabase();
});
