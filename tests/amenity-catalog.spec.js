const { test, expect } = require("@playwright/test");
const mysql = require("mysql2/promise");

test("catalog changes are atomic and reject stale or duplicate edits", async () => {
  let catalog = new Set(["Gym", "Garden", "Pool"]);
  let pending;
  const connection = {
    async beginTransaction() { pending = new Set(catalog); },
    async commit() { catalog = pending; },
    async rollback() { pending = null; },
    release() {},
    async execute(sql, params) {
      if (sql.startsWith("INSERT INTO organizations")) return [{}];
      if (sql.startsWith("DELETE FROM amenity_catalog")) {
        return [{ affectedRows: pending.delete(params[0]) ? 1 : 0 }];
      }
      if (sql.startsWith("INSERT INTO amenity_catalog")) {
        const duplicate = [...pending].some(name => name.toLowerCase() === params[0].toLowerCase());
        if (duplicate && !sql.includes("ON DUPLICATE KEY UPDATE")) {
          throw Object.assign(new Error("Duplicate amenity"), { code: "ER_DUP_ENTRY" });
        }
        if (!duplicate) pending.add(params[0]);
        return [{}];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
  const pool = {
    async query(sql) {
      if (sql.startsWith("SELECT name FROM amenity_catalog")) return [[...catalog].map(name => ({ name }))];
      return [[]];
    },
    async execute(sql) {
      if (sql.startsWith("SELECT version FROM schema_migrations")) return [[{ version: "applied" }]];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    async getConnection() { return connection; },
    async end() {}
  };
  const originalCreatePool = mysql.createPool;
  const envKeys = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD", "DB_PORT"];
  const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const databasePath = require.resolve("../database");
  const previousModule = require.cache[databasePath];
  try {
    Object.assign(process.env, { DB_HOST: "fixture", DB_NAME: "fixture", DB_USER: "fixture", DB_PASSWORD: "", DB_PORT: "3306" });
    mysql.createPool = () => pool;
    delete require.cache[databasePath];
    const database = require("../database");
    await database.initializeDatabase();
    const data = { properties: [], organizationName: "Fixture" };
    await database.saveBusiness(data, "fixture", [
      { type: "rename", name: "Gym", value: "Garden" },
      { type: "rename", name: "Garden", value: "Fitness" }
    ]);
    expect(await database.listAmenityCatalog()).toEqual(expect.arrayContaining(["Garden", "Fitness", "Pool"]));
    await expect(database.saveBusiness(data, "fixture", [
      { type: "remove", name: "Garden" },
      { type: "rename", name: "Fitness", value: "Pool" }
    ])).rejects.toMatchObject({ statusCode: 409 });
    expect([...catalog]).toEqual(expect.arrayContaining(["Garden", "Fitness", "Pool"]));
    await expect(database.saveBusiness(data, "fixture", [{ type: "remove", name: "missing" }])).rejects.toMatchObject({ statusCode: 409 });
    expect(catalog.size).toBe(3);
    await database.saveBusiness(data, "fixture", [{ type: "remove", name: "Garden" }, { type: "add", name: "Yoga" }]);
    expect([...catalog]).toEqual(expect.arrayContaining(["Fitness", "Pool", "Yoga"]));
    expect(catalog.has("Garden")).toBe(false);
  } finally {
    mysql.createPool = originalCreatePool;
    delete require.cache[databasePath];
    if (previousModule) require.cache[databasePath] = previousModule;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
});
