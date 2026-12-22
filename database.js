const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const MIGRATIONS_DIR = path.join(__dirname, "migrations");
let pool;

function requiredConfiguration() {
  const config = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || ""
  };
  const missing = ["host", "database", "user"].filter(key => !config[key]);
  if (process.env.DB_PASSWORD === undefined) missing.push("password");
  if (missing.length) {
    const settingNames = { host: "DB_HOST", database: "DB_NAME", user: "DB_USER", password: "DB_PASSWORD" };
    throw new Error(`Missing MySQL configuration (${missing.map(key => settingNames[key]).join(", ")}). Copy .env.example to .env and set your local database credentials.`);
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error("DB_PORT must be a valid TCP port.");
  }
  return config;
}

function sqlDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("A persisted timestamp is invalid.");
  return date.toISOString().slice(0, 23).replace("T", " ");
}

function isoDateTime(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return `${String(value).replace(" ", "T")}Z`;
}

async function transaction(callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function applyMigrations() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) NOT NULL PRIMARY KEY,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);
  const files = fs.readdirSync(MIGRATIONS_DIR).filter(file => file.endsWith(".sql")).sort();
  for (const file of files) {
    const [applied] = await pool.execute("SELECT version FROM schema_migrations WHERE version = ?", [file]);
    if (applied.length) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map(part => part.trim()).filter(Boolean)) {
      if (await migrationChangeAlreadyApplied(statement)) continue;
      await pool.query(statement);
    }
    await pool.execute("INSERT INTO schema_migrations (version) VALUES (?)", [file]);
  }
}

async function migrationChangeAlreadyApplied(statement) {
  const addColumn = statement.match(/^ALTER TABLE\s+`?([a-z_]+)`?\s+ADD COLUMN\s+`?([a-z_]+)`?/i);
  const dropColumn = statement.match(/^ALTER TABLE\s+`?([a-z_]+)`?\s+DROP COLUMN\s+`?([a-z_]+)`?/i);
  const addConstraint = statement.match(/^ALTER TABLE\s+`?([a-z_]+)`?[\s\S]*?ADD CONSTRAINT\s+`?([a-z_]+)`?/i);
  const alterIndex = statement.match(/^ALTER TABLE\s+`?([a-z_]+)`?[\s\S]*?ADD (?:UNIQUE )?INDEX\s+`?([a-z_]+)`?/i);
  const createIndex = statement.match(/^CREATE (?:UNIQUE )?INDEX\s+`?([a-z_]+)`?\s+ON\s+`?([a-z_]+)`?/i);
  if (addColumn || dropColumn) {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?",
      [addColumn?.[1] || dropColumn[1], addColumn?.[2] || dropColumn[2]]
    );
    const exists = Number(rows[0].count) > 0;
    return addColumn ? exists : !exists;
  }
  if (addConstraint) {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS count FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = ? AND constraint_name = ?",
      [addConstraint[1], addConstraint[2]]
    );
    return Number(rows[0].count) > 0;
  }
  if (alterIndex || createIndex) {
    const tableName = alterIndex?.[1] || createIndex[2];
    const indexName = alterIndex?.[2] || createIndex[1];
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS count FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?",
      [tableName, indexName]
    );
    return Number(rows[0].count) > 0;
  }
  return false;
}

async function insertRows(connection, table, columns, rows) {
  if (!rows.length) return;
  const placeholders = columns.map(() => "?").join(", ");
  const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`;
  for (const row of rows) await connection.execute(sql, row);
}

function sqlIn(values) {
  return `(${values.map(() => "?").join(", ")})`;
}

async function persistOrganizationBusiness(connection, data, organizationId) {
  const properties = data.properties.filter(property => property.organizationId === organizationId);
  const propertyIds = properties.map(property => property.id);
  const propertyIdSet = new Set(propertyIds);
  const organizationName = data.organizationName;
  await connection.execute(
    "INSERT INTO organizations (id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE id = VALUES(id)",
    [organizationId, organizationName]
  );
  for (const [displayOrder, property] of properties.entries()) {
    await connection.execute(
      `INSERT INTO properties
        (id, organization_id, slug, name, location, city, description, occupied, capacity, image, published, display_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE slug = VALUES(slug), name = VALUES(name), location = VALUES(location),
       city = VALUES(city), description = VALUES(description),
       capacity = VALUES(capacity), image = VALUES(image), published = VALUES(published), display_order = VALUES(display_order)`,
      [property.id, organizationId, property.slug, property.name, property.location, property.city, property.description, property.occupied, property.capacity, property.image, property.published, displayOrder]
    );
  }
  if (!propertyIds.length) return propertyIds;

  const scopedDelete = async table => connection.query(`DELETE FROM ${table} WHERE property_id IN ${sqlIn(propertyIds)}`, propertyIds);
  await scopedDelete("property_amenities");
  await scopedDelete("property_house_rules");
  await scopedDelete("pricing_options");
  await insertRows(connection, "property_amenities", ["property_id", "sort_order", "amenity"],
    properties.flatMap(property => property.amenities.map((amenity, sortOrder) => [property.id, sortOrder, amenity])));
  await insertRows(connection, "property_house_rules", ["property_id", "sort_order", "rule_text"],
    properties.flatMap(property => property.houseRules.map((rule, sortOrder) => [property.id, sortOrder, rule])));
  await insertRows(connection, "pricing_options", ["property_id", "rate_id", "label", "period", "food_included", "enabled", "price", "deposit", "minimum_stay", "food_details"],
    properties.flatMap(property => property.rates.map(rate => [property.id, rate.id, rate.label, rate.period, rate.foodIncluded, rate.enabled, rate.price, rate.deposit, rate.minimumStay, rate.foodDetails || ""])));

  const notices = data.notices.filter(notice => propertyIdSet.has(notice.propertyId));
  await scopedDelete("notices");
  await insertRows(connection, "notices", ["id", "property_id", "title", "body", "audience", "status", "created_at", "updated_at"],
    notices.map(notice => [notice.id, notice.propertyId, notice.title, notice.body, notice.audience, notice.status, sqlDateTime(notice.createdAt), sqlDateTime(notice.updatedAt)]));

  const stays = (data.stays || (data.stay ? [data.stay] : [])).filter(stay => propertyIdSet.has(stay.propertyId));
  for (const stay of stays) {
    const residentId = stay.resident.id || `resident-${stay.id}`;
    await connection.execute(
      `INSERT INTO residents (id, full_name, phone, user_id) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), phone = VALUES(phone),
       user_id = COALESCE(VALUES(user_id), user_id)`,
      [residentId, stay.resident.name, stay.resident.phone || "", stay.resident.userId || null]
    );
    await connection.execute(
      `INSERT INTO stays (id, resident_id, property_id, room, bed, status, plan_id, contracted_price, start_date, next_due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE resident_id = VALUES(resident_id), property_id = VALUES(property_id),
       room = VALUES(room), bed = VALUES(bed), status = VALUES(status), plan_id = VALUES(plan_id),
       contracted_price = VALUES(contracted_price), start_date = VALUES(start_date), next_due_date = VALUES(next_due_date)`,
      [stay.id, residentId, stay.propertyId, stay.room, stay.bed, stay.status, stay.planId, stay.contractedPrice, stay.startDate, stay.nextDueDate]
    );
  }
  const staff = data.staff.filter(member => member.propertyIds.some(propertyId => propertyIdSet.has(propertyId)));
  const staffIds = staff.map(member => member.id);
  for (const member of staff) {
    await connection.execute(
      `INSERT INTO staff (id, name, role, active, user_id) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), role = VALUES(role), active = VALUES(active),
       user_id = COALESCE(VALUES(user_id), user_id)`,
      [member.id, member.name, member.role, member.active, member.userId || null]
    );
  }
  await connection.query(`DELETE FROM staff_properties WHERE property_id IN ${sqlIn(propertyIds)}`, propertyIds);
  if (staffIds.length) {
    await insertRows(connection, "staff_properties", ["staff_id", "property_id"],
      staff.flatMap(member => member.propertyIds.filter(propertyId => propertyIdSet.has(propertyId)).map(propertyId => [member.id, propertyId])));
  }

  await scopedDelete("stay_requests");
  await insertRows(connection, "stay_requests", ["id", "name", "phone", "email", "property_id", "property_name", "rate_id", "rate_label", "food_included", "billing_period", "price_per_period", "deposit", "stay_length", "estimated_total", "move_in", "status", "created_at", "resident_user_id", "approval_status", "assigned_room", "assigned_bed", "owner_note", "approved_at", "approved_by"],
    data.stayRequests.filter(item => propertyIdSet.has(item.propertyId)).map(item => [
      item.id, item.name, item.phone, item.email || "", item.propertyId, item.property, item.rateId, item.rateLabel,
      item.foodIncluded, item.billingPeriod, item.pricePerPeriod, item.deposit, item.stayLength, item.estimatedTotal,
      item.moveIn, item.status, sqlDateTime(item.createdAt), item.residentUserId || null, item.approvalStatus || "pending",
      item.assignedRoom || null, item.assignedBed || null, item.ownerNote || "", item.approvedAt ? sqlDateTime(item.approvedAt) : null,
      item.approvedBy || null
    ]));

  await connection.query(
    `DELETE updates FROM service_request_updates updates
     JOIN service_requests tickets ON tickets.id = updates.service_request_id
     WHERE tickets.property_id IN ${sqlIn(propertyIds)}`,
    propertyIds
  );
  await scopedDelete("service_requests");
  const tickets = data.serviceRequests.filter(ticket => propertyIdSet.has(ticket.propertyId));
  await insertRows(connection, "service_requests", ["id", "ticket_number", "stay_id", "property_id", "resident_name", "room", "category", "subject", "message", "priority", "access_permission", "status", "assigned_staff_id", "created_at", "updated_at"],
    tickets.map(ticket => [ticket.id, ticket.ticketNumber, ticket.stayId, ticket.propertyId, ticket.residentName, ticket.room, ticket.category, ticket.subject, ticket.message, ticket.priority, ticket.accessPermission, ticket.status, ticket.assignedStaffId, sqlDateTime(ticket.createdAt), sqlDateTime(ticket.updatedAt)]));
  await insertRows(connection, "service_request_updates", ["id", "service_request_id", "actor_role", "actor_name", "from_status", "to_status", "message", "created_at"],
    tickets.flatMap(ticket => ticket.updates.map(update => [update.id, ticket.id, update.actorRole, update.actorName, update.fromStatus, update.toStatus, update.message, sqlDateTime(update.createdAt)])));
  return propertyIds;
}

async function initializeDatabase() {
  const config = requiredConfiguration();
  pool = mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    timezone: "Z",
    dateStrings: true,
    decimalNumbers: true,
    charset: "utf8mb4"
  });
  await pool.query("SELECT 1");
  await applyMigrations();
}

async function loadBusiness(options = {}) {
  let propertyRows;
  if (options.staffUserId) {
    [propertyRows] = await pool.execute(
      `SELECT DISTINCT properties.*,
        (SELECT COUNT(*) FROM stays occupancy WHERE occupancy.property_id = properties.id AND occupancy.status = 'active') AS active_occupancy
       FROM properties
       JOIN staff_properties ON staff_properties.property_id = properties.id
       JOIN staff ON staff.id = staff_properties.staff_id
       WHERE staff.user_id = ? AND staff.active = TRUE
       ORDER BY properties.display_order, properties.id`,
      [options.staffUserId]
    );
  } else if (options.residentUserId) {
    [propertyRows] = await pool.execute(
      `SELECT DISTINCT properties.*,
        (SELECT COUNT(*) FROM stays occupancy WHERE occupancy.property_id = properties.id AND occupancy.status = 'active') AS active_occupancy
       FROM properties
       JOIN stays ON stays.property_id = properties.id
       JOIN residents ON residents.id = stays.resident_id
       WHERE residents.user_id = ? AND stays.status = 'active'
       ORDER BY properties.display_order, properties.id`,
      [options.residentUserId]
    );
  } else if (options.organizationId) {
    [propertyRows] = await pool.execute(
      `SELECT properties.*,
        (SELECT COUNT(*) FROM stays WHERE stays.property_id = properties.id AND stays.status = 'active') AS active_occupancy
       FROM properties WHERE organization_id = ? ORDER BY display_order, id`,
      [options.organizationId]
    );
  } else {
    [propertyRows] = await pool.query(
      `SELECT properties.*,
        (SELECT COUNT(*) FROM stays WHERE stays.property_id = properties.id AND stays.status = 'active') AS active_occupancy
       FROM properties ORDER BY display_order, id`
    );
  }
  const propertyIds = propertyRows.map(property => property.id);
  const propertyFilter = propertyIds.length ? `WHERE property_id IN ${sqlIn(propertyIds)}` : "WHERE 1 = 0";
  const propertyParams = propertyIds;
  const [[amenityRows], [ruleRows], [rateRows], [noticeRows], [staffPropertyRows]] = await Promise.all([
    pool.query(`SELECT property_id, amenity FROM property_amenities ${propertyFilter} ORDER BY property_id, sort_order`, propertyParams),
    pool.query(`SELECT property_id, rule_text FROM property_house_rules ${propertyFilter} ORDER BY property_id, sort_order`, propertyParams),
    pool.query(`SELECT * FROM pricing_options ${propertyFilter} ORDER BY property_id, rate_id`, propertyParams),
    pool.query(`SELECT * FROM notices ${propertyFilter} ORDER BY updated_at DESC`, propertyParams),
    pool.query(`SELECT staff_id, property_id FROM staff_properties ${propertyFilter} ORDER BY staff_id, property_id`, propertyParams)
  ]);
  const staffIds = [...new Set(staffPropertyRows.map(row => row.staff_id))];
  const [staffRows] = staffIds.length
    ? await pool.query(`SELECT * FROM staff WHERE id IN ${sqlIn(staffIds)} ORDER BY name`, staffIds)
    : [[]];
  let stayRows = [];
  if (propertyIds.length) {
    const residentFilter = options.residentUserId ? " AND residents.user_id = ?" : "";
    const stayParameters = options.residentUserId ? [...propertyIds, options.residentUserId] : propertyIds;
    [stayRows] = await pool.query(
      `SELECT stays.*, residents.full_name, residents.phone, residents.user_id
       FROM stays JOIN residents ON residents.id = stays.resident_id
       WHERE stays.property_id IN ${sqlIn(propertyIds)}${residentFilter}
       ORDER BY stays.start_date DESC`,
      stayParameters
    );
  }
  const stayIds = stayRows.map(stay => stay.id);
  const stayFilter = stayIds.length ? `WHERE stay_id IN ${sqlIn(stayIds)}` : "WHERE 1 = 0";
  const [[paymentRows], [stayRequestRows], [ticketRows]] = await Promise.all([
    pool.query(`SELECT * FROM stay_payment_history ${stayFilter} ORDER BY payment_date DESC`, stayIds),
    pool.query(`SELECT * FROM stay_requests ${propertyFilter} ORDER BY created_at DESC`, propertyParams),
    pool.query(`SELECT * FROM service_requests ${propertyFilter} ORDER BY created_at DESC`, propertyParams)
  ]);
  const ticketIds = ticketRows.map(ticket => ticket.id);
  const updateFilter = ticketIds.length ? `WHERE service_request_id IN ${sqlIn(ticketIds)}` : "WHERE 1 = 0";
  const [updateRows] = await pool.query(`SELECT * FROM service_request_updates ${updateFilter} ORDER BY created_at, id`, ticketIds);
  const staffPropertyMap = new Map();
  for (const row of staffPropertyRows) {
    if (!staffPropertyMap.has(row.staff_id)) staffPropertyMap.set(row.staff_id, []);
    staffPropertyMap.get(row.staff_id).push(row.property_id);
  }
  const paymentsByStay = new Map();
  for (const row of paymentRows) {
    if (!paymentsByStay.has(row.stay_id)) paymentsByStay.set(row.stay_id, []);
    paymentsByStay.get(row.stay_id).push({
      id: row.id, label: row.label, date: row.payment_date, amount: Number(row.amount),
      status: row.status, type: row.payment_type, recordedBy: row.recorded_by
    });
  }
  const updatesByTicket = new Map();
  for (const row of updateRows) {
    if (!updatesByTicket.has(row.service_request_id)) updatesByTicket.set(row.service_request_id, []);
    updatesByTicket.get(row.service_request_id).push({
      id: row.id, actorRole: row.actor_role, actorName: row.actor_name,
      fromStatus: row.from_status, toStatus: row.to_status, message: row.message, createdAt: isoDateTime(row.created_at)
    });
  }
  const properties = propertyRows.map(row => ({
    id: row.id, organizationId: row.organization_id, slug: row.slug, name: row.name, location: row.location, city: row.city, description: row.description,
    occupied: Number(row.active_occupancy), capacity: Number(row.capacity), image: row.image, published: Boolean(row.published),
    amenities: amenityRows.filter(item => item.property_id === row.id).map(item => item.amenity),
    houseRules: ruleRows.filter(item => item.property_id === row.id).map(item => item.rule_text),
    rates: rateRows.filter(item => item.property_id === row.id).map(rate => ({
      id: rate.rate_id, label: rate.label, foodIncluded: Boolean(rate.food_included), period: rate.period,
      enabled: Boolean(rate.enabled), price: Number(rate.price), deposit: Number(rate.deposit),
      minimumStay: Number(rate.minimum_stay), foodDetails: rate.food_details
    }))
  }));
  const [organizationRows] = options.organizationId
    ? await pool.execute("SELECT name FROM organizations WHERE id = ?", [options.organizationId])
    : [[]];
  const stays = stayRows.map(stayRow => ({
    id: stayRow.id,
    resident: { id: stayRow.resident_id, userId: stayRow.user_id, name: stayRow.full_name, phone: stayRow.phone },
    propertyId: stayRow.property_id, room: stayRow.room, bed: stayRow.bed, status: stayRow.status,
    planId: stayRow.plan_id, contractedPrice: Number(stayRow.contracted_price), nextDueAmount: Number(stayRow.contracted_price),
    startDate: stayRow.start_date, nextDueDate: stayRow.next_due_date,
    paymentHistory: paymentsByStay.get(stayRow.id) || []
  }));
  const stay = stays.find(item => item.status === "active") || stays[0] || null;
  const staff = staffRows.map(member => ({
    id: member.id, userId: member.user_id, name: member.name, role: member.role,
    propertyIds: staffPropertyMap.get(member.id) || [], active: Boolean(member.active)
  }));
  const serviceRequests = ticketRows.map(row => ({
    id: row.id, ticketNumber: row.ticket_number, stayId: row.stay_id, propertyId: row.property_id,
    residentName: row.resident_name, room: row.room, category: row.category, subject: row.subject,
    message: row.message, priority: row.priority, accessPermission: Boolean(row.access_permission),
    status: row.status, assignedStaffId: row.assigned_staff_id,
    createdAt: isoDateTime(row.created_at), updatedAt: isoDateTime(row.updated_at),
    updates: updatesByTicket.get(row.id) || []
  }));
  return {
    properties,
    organizationId: options.organizationId || null,
    organizationName: organizationRows[0]?.name || "",
    stays,
    notices: noticeRows.map(row => ({
      id: row.id, propertyId: row.property_id, title: row.title, body: row.body, audience: row.audience,
      status: row.status, createdAt: isoDateTime(row.created_at), updatedAt: isoDateTime(row.updated_at)
    })),
    stay,
    stayRequests: stayRequestRows.map(row => ({
      id: row.id, name: row.name, phone: row.phone, email: row.email,
      propertyId: row.property_id, property: row.property_name, rateId: row.rate_id, rateLabel: row.rate_label,
      foodIncluded: Boolean(row.food_included), billingPeriod: row.billing_period,
      pricePerPeriod: Number(row.price_per_period), deposit: Number(row.deposit), stayLength: Number(row.stay_length),
      estimatedTotal: Number(row.estimated_total), moveIn: row.move_in, status: row.status,
      residentUserId: row.resident_user_id, approvalStatus: row.approval_status || "pending",
      assignedRoom: row.assigned_room, assignedBed: row.assigned_bed, ownerNote: row.owner_note || "",
      approvedAt: isoDateTime(row.approved_at), approvedBy: row.approved_by, createdAt: isoDateTime(row.created_at)
    })),
    serviceRequests,
    staff,
  };
}

async function loadLeads(organizationId) {
  const [rows] = organizationId
    ? await pool.execute("SELECT leads.* FROM leads JOIN properties ON properties.id = leads.property_id WHERE properties.organization_id = ? ORDER BY leads.display_order", [organizationId])
    : await pool.query("SELECT * FROM leads ORDER BY display_order");
  return rows.map(row => ({
    id: row.id, name: row.name, phone: row.phone, property: row.property_name, propertyId: row.property_id,
    source: row.source, status: row.status, moveIn: row.move_in, ...(row.rate_id ? { rateId: row.rate_id } : {}), added: row.added
  }));
}

async function persistOrganizationLeads(connection, leads, organizationId) {
  const [propertyRows] = await connection.execute("SELECT id FROM properties WHERE organization_id = ?", [organizationId]);
  const propertyIds = propertyRows.map(row => row.id);
  if (!propertyIds.length) return;
  await connection.query(`DELETE FROM leads WHERE property_id IN ${sqlIn(propertyIds)}`, propertyIds);
  const propertyIdSet = new Set(propertyIds);
  const scopedLeads = leads.filter(lead => propertyIdSet.has(lead.propertyId));
  await insertRows(connection, "leads", ["id", "name", "phone", "property_name", "property_id", "source", "status", "move_in", "rate_id", "added", "display_order"],
    scopedLeads.map((lead, index) => [lead.id, lead.name, lead.phone, lead.property, lead.propertyId, lead.source, lead.status, lead.moveIn, lead.rateId || null, lead.added, index]));
}

async function saveBusiness(data, organizationId) {
  if (!organizationId) throw new Error("An organization is required to save PG business data.");
  await transaction(connection => persistOrganizationBusiness(connection, data, organizationId));
}

async function saveLeads(leads, organizationId) {
  if (!organizationId) throw new Error("An organization is required to save lead data.");
  await transaction(connection => persistOrganizationLeads(connection, leads, organizationId));
}

async function saveApplicationData(data, leads, organizationId) {
  if (!organizationId) throw new Error("An organization is required to save application data.");
  await transaction(async connection => {
    await persistOrganizationBusiness(connection, data, organizationId);
    await persistOrganizationLeads(connection, leads, organizationId);
  });
}

function mapAuthUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    status: row.status,
    organizationId: row.organization_id,
    staffId: row.staff_id || null,
    staffActive: row.staff_id ? Boolean(row.staff_active) : null,
    residentId: row.resident_id || null
  };
}

const authUserSelect = `SELECT users.*, staff.id AS staff_id, staff.active AS staff_active, residents.id AS resident_id
  FROM users
  LEFT JOIN staff ON staff.user_id = users.id
  LEFT JOIN residents ON residents.user_id = users.id`;

async function findAuthUserByEmail(emailNormalized) {
  const [rows] = await pool.execute(`${authUserSelect} WHERE users.email_normalized = ? LIMIT 1`, [emailNormalized]);
  return rows[0] ? { ...mapAuthUser(rows[0]), passwordHash: rows[0].password_hash } : null;
}

async function findAuthUserById(userId) {
  const [rows] = await pool.execute(`${authUserSelect} WHERE users.id = ? LIMIT 1`, [userId]);
  return mapAuthUser(rows[0]);
}

async function createAuthSession(session) {
  await pool.execute(
    `INSERT INTO auth_sessions (id, user_id, token_hash, csrf_token, created_at, expires_at, last_seen_at, user_agent)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(3), ?, CURRENT_TIMESTAMP(3), ?)`,
    [session.id, session.userId, session.tokenHash, session.csrfToken, session.expiresAt, session.userAgent]
  );
}

async function findAuthSession(tokenHash) {
  const [rows] = await pool.execute(
    `${authUserSelect.replace("SELECT users.*", "SELECT users.*, auth_sessions.csrf_token")}
     JOIN auth_sessions ON auth_sessions.user_id = users.id
     WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > CURRENT_TIMESTAMP(3)
     LIMIT 1`,
    [tokenHash]
  );
  if (!rows[0]) return null;
  return { user: mapAuthUser(rows[0]), csrfToken: rows[0].csrf_token };
}

async function deleteAuthSession(tokenHash) {
  await pool.execute("DELETE FROM auth_sessions WHERE token_hash = ?", [tokenHash]);
}

async function createPasswordResetToken(input) {
  return transaction(async connection => {
    const [users] = await connection.execute(
      "SELECT id, email FROM users WHERE email_normalized = ? LIMIT 1 FOR UPDATE",
      [input.emailNormalized]
    );
    if (!users.length) return null;
    const user = users[0];
    await connection.execute(
      "UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP(3) WHERE user_id = ? AND used_at IS NULL",
      [user.id]
    );
    await connection.execute(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP(3), ?)`,
      [input.id, user.id, input.tokenHash, input.expiresAt]
    );
    return { userId: user.id, email: user.email };
  });
}

async function getPasswordResetToken(tokenHash) {
  const [rows] = await pool.execute(
    `SELECT id, expires_at FROM password_reset_tokens
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
     LIMIT 1`,
    [tokenHash]
  );
  return rows[0] ? { id: rows[0].id, expiresAt: isoDateTime(rows[0].expires_at) } : null;
}

async function resetPasswordWithToken(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT id, user_id FROM password_reset_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
       LIMIT 1 FOR UPDATE`,
      [input.tokenHash]
    );
    if (!rows.length) {
      const error = new Error("This reset link is invalid, expired or already used.");
      error.statusCode = 410;
      throw error;
    }
    const reset = rows[0];
    await connection.execute(
      "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [input.passwordHash, reset.user_id]
    );
    await connection.execute(
      "UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP(3) WHERE user_id = ? AND used_at IS NULL",
      [reset.user_id]
    );
    await connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", [reset.user_id]);
    return { userId: reset.user_id };
  });
}

async function updateAuthPassword(input) {
  return transaction(async connection => {
    const [result] = await connection.execute(
      "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [input.passwordHash, input.userId]
    );
    if (!result.affectedRows) throw new Error("Account was not found.");
    await connection.execute(
      "DELETE FROM auth_sessions WHERE user_id = ? AND token_hash <> ?",
      [input.userId, input.currentSessionTokenHash]
    );
  });
}

async function createOwnerAccount(account) {
  await transaction(async connection => {
    await connection.execute("INSERT INTO organizations (id, name) VALUES (?, ?)", [account.organizationId, account.organizationName]);
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'owner', 'pending_review', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [account.id, account.fullName, account.email, account.emailNormalized, account.phone, account.passwordHash, account.organizationId]
    );
    await connection.execute(
      `INSERT INTO owner_verification_requests (id, user_id, organization_id, status, submitted_at)
       VALUES (?, ?, ?, 'pending', CURRENT_TIMESTAMP(3))`,
      [account.verificationId, account.id, account.organizationId]
    );
  });
  return findAuthUserById(account.id);
}

async function createResidentAccount(account) {
  await transaction(async connection => {
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'resident', 'active', NULL, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [account.id, account.fullName, account.email, account.emailNormalized, account.phone, account.passwordHash]
    );
    await connection.execute(
      "INSERT INTO residents (id, full_name, phone, user_id) VALUES (?, ?, ?, ?)",
      [account.residentId, account.fullName, account.phone, account.id]
    );
  });
  return findAuthUserById(account.id);
}

async function createStaffAccount(account) {
  await transaction(async connection => {
    const [invites] = await connection.execute(
      `SELECT * FROM organization_invitations
       WHERE code_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
       FOR UPDATE`,
      [account.invitationCodeHash]
    );
    const invite = invites[0];
    if (!invite) {
      const error = new Error("This invitation is invalid, expired, or already used.");
      error.statusCode = 400;
      throw error;
    }
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'staff', 'active', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [account.id, account.fullName, account.email, account.emailNormalized, account.phone, account.passwordHash, invite.organization_id]
    );
    await connection.execute(
      "INSERT INTO staff (id, name, role, active, user_id) VALUES (?, ?, ?, TRUE, ?)",
      [account.staffId, account.fullName, account.staffRole, account.id]
    );
    await connection.execute("INSERT INTO staff_properties (staff_id, property_id) VALUES (?, ?)", [account.staffId, invite.property_id]);
    await connection.execute(
      "UPDATE organization_invitations SET used_by = ?, used_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [account.id, invite.id]
    );
  });
  return findAuthUserById(account.id);
}

async function createPlatformAdminAccount(account) {
  await pool.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'admin', 'active', NULL, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
    [account.id, account.fullName, account.email, account.emailNormalized, account.phone, account.passwordHash]
  );
  return findAuthUserById(account.id);
}

function staffInvitationError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function mapStaffInvitation(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.staff_name,
    email: row.staff_email,
    phone: row.staff_phone,
    designation: row.staff_designation,
    propertyId: row.property_id,
    propertyName: row.property_name,
    organizationName: row.organization_name,
    status: row.invitation_status,
    createdAt: isoDateTime(row.created_at),
    expiresAt: isoDateTime(row.expires_at),
    acceptedAt: isoDateTime(row.used_at),
    revokedAt: isoDateTime(row.revoked_at)
  };
}

async function createStaffInvitation(invitation) {
  await transaction(async connection => {
    await connection.execute(
      `UPDATE organization_invitations SET invitation_status = 'expired'
       WHERE invitation_status = 'pending' AND expires_at <= CURRENT_TIMESTAMP(3)`
    );
    const [existingUsers] = await connection.execute(
      "SELECT id FROM users WHERE email_normalized = ? LIMIT 1",
      [invitation.emailNormalized]
    );
    if (existingUsers.length) throw staffInvitationError("This email address is already registered.", 409);
    const [existingInvitations] = await connection.execute(
      "SELECT id FROM organization_invitations WHERE pending_email_normalized = ? LIMIT 1 FOR UPDATE",
      [invitation.emailNormalized]
    );
    if (existingInvitations.length) throw staffInvitationError("A pending invitation already exists for this email address.", 409);
    await connection.execute(
      `INSERT INTO organization_invitations
        (id, organization_id, property_id, role, code_hash, created_by, created_at, expires_at,
         staff_name, staff_email, email_normalized, staff_phone, staff_designation, invitation_status)
       VALUES (?, ?, ?, 'staff', ?, ?, CURRENT_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        invitation.id, invitation.organizationId, invitation.propertyId, invitation.codeHash,
        invitation.createdBy, invitation.expiresAt, invitation.name, invitation.email,
        invitation.emailNormalized, invitation.phone, invitation.designation
      ]
    );
  });
}

async function listOwnerStaff(organizationId) {
  await pool.execute(
    `UPDATE organization_invitations SET invitation_status = 'expired'
     WHERE organization_id = ? AND invitation_status = 'pending' AND expires_at <= CURRENT_TIMESTAMP(3)`,
    [organizationId]
  );
  const [staffRows] = await pool.execute(
    `SELECT staff.id, staff.name, staff.role, staff.active, users.email, users.phone,
      staff_properties.property_id, properties.name AS property_name
     FROM staff
     JOIN users ON users.id = staff.user_id
     LEFT JOIN staff_properties ON staff_properties.staff_id = staff.id
     LEFT JOIN properties ON properties.id = staff_properties.property_id
     WHERE users.organization_id = ?
     ORDER BY staff.name, properties.name`,
    [organizationId]
  );
  const staffById = new Map();
  for (const row of staffRows) {
    if (!staffById.has(row.id)) {
      staffById.set(row.id, {
        id: row.id, name: row.name, email: row.email, phone: row.phone,
        designation: row.role, active: Boolean(row.active), properties: []
      });
    }
    if (row.property_id) staffById.get(row.id).properties.push({ id: row.property_id, name: row.property_name });
  }
  const [invitationRows] = await pool.execute(
    `SELECT invitations.*, properties.name AS property_name, organizations.name AS organization_name
     FROM organization_invitations invitations
     JOIN properties ON properties.id = invitations.property_id
     JOIN organizations ON organizations.id = invitations.organization_id
     WHERE invitations.organization_id = ? AND invitations.email_normalized IS NOT NULL
     ORDER BY invitations.created_at DESC`,
    [organizationId]
  );
  return {
    staff: [...staffById.values()],
    invitations: invitationRows.map(mapStaffInvitation)
  };
}

async function getOwnerStaffInvitation(id, organizationId) {
  await pool.execute(
    `UPDATE organization_invitations SET invitation_status = 'expired'
     WHERE id = ? AND organization_id = ? AND invitation_status = 'pending' AND expires_at <= CURRENT_TIMESTAMP(3)`,
    [id, organizationId]
  );
  const [rows] = await pool.execute(
    `SELECT invitations.*, properties.name AS property_name, organizations.name AS organization_name
     FROM organization_invitations invitations
     JOIN properties ON properties.id = invitations.property_id
     JOIN organizations ON organizations.id = invitations.organization_id
     WHERE invitations.id = ? AND invitations.organization_id = ? AND invitations.email_normalized IS NOT NULL
     LIMIT 1`,
    [id, organizationId]
  );
  return mapStaffInvitation(rows[0]);
}

async function resendStaffInvitation(invitation) {
  await transaction(async connection => {
    await connection.execute(
      `UPDATE organization_invitations SET invitation_status = 'expired'
       WHERE invitation_status = 'pending' AND expires_at <= CURRENT_TIMESTAMP(3)`
    );
    const [rows] = await connection.execute(
      "SELECT * FROM organization_invitations WHERE id = ? AND organization_id = ? FOR UPDATE",
      [invitation.id, invitation.organizationId]
    );
    const existing = rows[0];
    if (!existing || !existing.email_normalized) throw staffInvitationError("Invitation not found.", 404);
    if (existing.invitation_status === "accepted") throw staffInvitationError("This invitation has already been accepted.", 409);
    const [existingUsers] = await connection.execute(
      "SELECT id FROM users WHERE email_normalized = ? LIMIT 1",
      [existing.email_normalized]
    );
    if (existingUsers.length) throw staffInvitationError("This email address is already registered.", 409);
    const [otherInvitations] = await connection.execute(
      "SELECT id FROM organization_invitations WHERE pending_email_normalized = ? AND id <> ? LIMIT 1 FOR UPDATE",
      [existing.email_normalized, existing.id]
    );
    if (otherInvitations.length) throw staffInvitationError("A pending invitation already exists for this email address.", 409);
    await connection.execute(
      `UPDATE organization_invitations
       SET code_hash = ?, created_at = CURRENT_TIMESTAMP(3), expires_at = ?,
         invitation_status = 'pending', revoked_at = NULL, used_by = NULL, used_at = NULL
       WHERE id = ? AND organization_id = ?`,
      [invitation.codeHash, invitation.expiresAt, invitation.id, invitation.organizationId]
    );
  });
}

async function revokeStaffInvitation(id, organizationId) {
  return transaction(async connection => {
    await connection.execute(
      `UPDATE organization_invitations SET invitation_status = 'expired'
       WHERE id = ? AND organization_id = ? AND invitation_status = 'pending' AND expires_at <= CURRENT_TIMESTAMP(3)`,
      [id, organizationId]
    );
    const [rows] = await connection.execute(
      `SELECT id FROM organization_invitations
       WHERE id = ? AND organization_id = ? AND invitation_status = 'pending' FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows.length) throw staffInvitationError("No pending invitation was found.", 404);
    await connection.execute(
      `UPDATE organization_invitations
       SET invitation_status = 'revoked', revoked_at = CURRENT_TIMESTAMP(3)
       WHERE id = ? AND organization_id = ?`,
      [id, organizationId]
    );
  });
}

async function setOwnerStaffActive(id, organizationId, active) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT users.id AS user_id FROM staff
       JOIN users ON users.id = staff.user_id
       WHERE staff.id = ? AND users.organization_id = ? FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows.length) throw staffInvitationError("Staff member not found.", 404);
    await connection.execute("UPDATE staff SET active = ? WHERE id = ?", [active, id]);
    if (!active) await connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", [rows[0].user_id]);
  });
}

async function updateOwnerStaff(input) {
  return transaction(async connection => {
    const [staffRows] = await connection.execute(
      `SELECT staff.id, staff.user_id FROM staff
       JOIN users ON users.id = staff.user_id
       WHERE staff.id = ? AND users.organization_id = ? FOR UPDATE`,
      [input.id, input.organizationId]
    );
    if (!staffRows.length) throw staffInvitationError("Staff member not found.", 404);
    const uniquePropertyIds = [...new Set(input.propertyIds)];
    if (!uniquePropertyIds.length) throw staffInvitationError("Assign the staff member to at least one property.");
    const [properties] = await connection.query(
      `SELECT id FROM properties WHERE organization_id = ? AND id IN ${sqlIn(uniquePropertyIds)}`,
      [input.organizationId, ...uniquePropertyIds]
    );
    if (properties.length !== uniquePropertyIds.length) throw staffInvitationError("Choose only properties in your organization.");
    const [openRequests] = await connection.query(
      `SELECT id FROM service_requests
       WHERE assigned_staff_id = ? AND property_id NOT IN ${sqlIn(uniquePropertyIds)}
         AND status NOT IN ('resolved', 'closed')
       LIMIT 1`,
      [input.id, ...uniquePropertyIds]
    );
    if (openRequests.length) throw staffInvitationError("Reassign this staff member’s open service requests before removing property access.", 409);
    await connection.execute(
      "UPDATE users SET full_name = ?, phone = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [input.name, input.phone, staffRows[0].user_id]
    );
    await connection.execute("UPDATE staff SET name = ?, role = ? WHERE id = ?", [input.name, input.designation, input.id]);
    await connection.execute("DELETE FROM staff_properties WHERE staff_id = ?", [input.id]);
    await insertRows(connection, "staff_properties", ["staff_id", "property_id"], uniquePropertyIds.map(propertyId => [input.id, propertyId]));
  });
}

async function deleteOwnerStaff(id, organizationId) {
  return transaction(async connection => {
    const [staffRows] = await connection.execute(
      `SELECT staff.user_id FROM staff
       JOIN users ON users.id = staff.user_id
       WHERE staff.id = ? AND users.organization_id = ? FOR UPDATE`,
      [id, organizationId]
    );
    if (!staffRows.length) throw staffInvitationError("Staff member not found.", 404);
    const userId = staffRows[0].user_id;
    const [openRequests] = await connection.execute(
      "SELECT id FROM service_requests WHERE assigned_staff_id = ? AND status NOT IN ('resolved', 'closed') LIMIT 1",
      [id]
    );
    if (openRequests.length) throw staffInvitationError("Reassign this staff member’s open service requests before removing their account.", 409);
    await connection.execute("UPDATE organization_invitations SET used_by = NULL WHERE used_by = ?", [userId]);
    await connection.execute("DELETE FROM staff WHERE id = ?", [id]);
    await connection.execute("DELETE FROM users WHERE id = ?", [userId]);
  });
}

async function getStaffInvitationByToken(codeHash) {
  await pool.execute(
    `UPDATE organization_invitations SET invitation_status = 'expired'
     WHERE code_hash = ? AND invitation_status = 'pending' AND expires_at <= CURRENT_TIMESTAMP(3)`,
    [codeHash]
  );
  const [rows] = await pool.execute(
    `SELECT invitations.*, properties.name AS property_name, organizations.name AS organization_name
     FROM organization_invitations invitations
     JOIN properties ON properties.id = invitations.property_id
     JOIN organizations ON organizations.id = invitations.organization_id
     WHERE invitations.code_hash = ? LIMIT 1`,
    [codeHash]
  );
  return mapStaffInvitation(rows[0]);
}

async function activateStaffInvitation(activation) {
  const result = await transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT *, expires_at <= CURRENT_TIMESTAMP(3) AS is_expired
       FROM organization_invitations WHERE code_hash = ? FOR UPDATE`,
      [activation.codeHash]
    );
    const invitation = rows[0];
    if (!invitation) return { error: staffInvitationError("This invitation link is invalid.", 404) };
    if (invitation.invitation_status !== "pending") {
      const message = {
        accepted: "This invitation has already been used.",
        expired: "This invitation has expired.",
        revoked: "This invitation has been revoked."
      }[invitation.invitation_status] || "This invitation link is invalid.";
      return { error: staffInvitationError(message, 410) };
    }
    if (Boolean(invitation.is_expired)) {
      await connection.execute(
        "UPDATE organization_invitations SET invitation_status = 'expired' WHERE id = ?",
        [invitation.id]
      );
      return { error: staffInvitationError("This invitation has expired.", 410) };
    }
    const [existingUsers] = await connection.execute(
      "SELECT id FROM users WHERE email_normalized = ? LIMIT 1",
      [invitation.email_normalized]
    );
    if (existingUsers.length) return { error: staffInvitationError("This email address is already registered.", 409) };
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'staff', 'active', ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
      [
        activation.userId, invitation.staff_name, invitation.staff_email, invitation.email_normalized,
        invitation.staff_phone, activation.passwordHash, invitation.organization_id
      ]
    );
    await connection.execute(
      "INSERT INTO staff (id, name, role, active, user_id) VALUES (?, ?, ?, TRUE, ?)",
      [activation.staffId, invitation.staff_name, invitation.staff_designation, activation.userId]
    );
    await connection.execute(
      "INSERT INTO staff_properties (staff_id, property_id) VALUES (?, ?)",
      [activation.staffId, invitation.property_id]
    );
    await connection.execute(
      `UPDATE organization_invitations
       SET invitation_status = 'accepted', used_by = ?, used_at = CURRENT_TIMESTAMP(3)
       WHERE id = ? AND invitation_status = 'pending'`,
      [activation.userId, invitation.id]
    );
    return { userId: activation.userId, invitationId: invitation.id };
  });
  if (result.error) throw result.error;
  return { user: await findAuthUserById(result.userId), invitationId: result.invitationId };
}

async function updateStaffServiceRequest(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT requests.* FROM service_requests requests
       JOIN staff ON staff.id = requests.assigned_staff_id
       JOIN staff_properties ON staff_properties.staff_id = staff.id AND staff_properties.property_id = requests.property_id
       WHERE requests.id = ? AND requests.assigned_staff_id = ? AND staff.active = TRUE
       FOR UPDATE`,
      [input.requestId, input.staffId]
    );
    if (!rows.length) throw staffInvitationError("Only active staff assigned to this request can update it.", 403);
    const request = rows[0];
    if (request.status !== input.fromStatus) throw staffInvitationError("This request has changed. Refresh and try again.", 409);
    const createdAt = new Date();
    await connection.execute(
      "UPDATE service_requests SET status = ?, updated_at = ? WHERE id = ?",
      [input.toStatus, sqlDateTime(createdAt), input.requestId]
    );
    await connection.execute(
      `INSERT INTO service_request_updates
       (id, service_request_id, actor_role, actor_name, from_status, to_status, message, created_at)
       VALUES (?, ?, 'staff', ?, ?, ?, ?, ?)`,
      [
        input.updateId, input.requestId, input.staffName, input.fromStatus,
        input.toStatus, input.message, sqlDateTime(createdAt)
      ]
    );
    return { createdAt: createdAt.toISOString() };
  });
}

async function listPendingOwnerRegistrations() {
  const [rows] = await pool.query(
    `SELECT verification.id, users.id AS user_id, users.full_name, users.email, users.phone,
      organizations.name AS organization_name, verification.submitted_at
     FROM owner_verification_requests verification
     JOIN users ON users.id = verification.user_id
     JOIN organizations ON organizations.id = verification.organization_id
     WHERE verification.status = 'pending'
     ORDER BY verification.submitted_at`
  );
  return rows.map(row => ({
    id: row.id, userId: row.user_id, fullName: row.full_name, email: row.email, phone: row.phone,
    organizationName: row.organization_name, submittedAt: isoDateTime(row.submitted_at)
  }));
}

async function reviewOwnerRegistration(userId, reviewerId, decision, note) {
  await transaction(async connection => {
    const [rows] = await connection.execute(
      "SELECT id FROM owner_verification_requests WHERE user_id = ? AND status = 'pending' ORDER BY submitted_at DESC LIMIT 1 FOR UPDATE",
      [userId]
    );
    if (!rows[0]) {
      const error = new Error("No pending owner registration was found.");
      error.statusCode = 404;
      throw error;
    }
    const verificationStatus = decision === "approve" ? "approved" : "rejected";
    const userStatus = decision === "approve" ? "active" : "rejected";
    await connection.execute(
      "UPDATE owner_verification_requests SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP(3), review_note = ? WHERE id = ?",
      [verificationStatus, reviewerId, note, rows[0].id]
    );
    await connection.execute("UPDATE users SET status = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [userStatus, userId]);
  });
  return findAuthUserById(userId);
}

async function loadResidentApplications(userId) {
  const [rows] = await pool.execute(
    `SELECT stay_requests.*, properties.name AS current_property_name
     FROM stay_requests JOIN properties ON properties.id = stay_requests.property_id
     WHERE stay_requests.resident_user_id = ?
     ORDER BY stay_requests.created_at DESC`,
    [userId]
  );
  return rows.map(row => ({
    id: row.id, propertyId: row.property_id, property: row.current_property_name,
    rateLabel: row.rate_label, foodIncluded: Boolean(row.food_included), billingPeriod: row.billing_period,
    pricePerPeriod: Number(row.price_per_period), deposit: Number(row.deposit), stayLength: Number(row.stay_length),
    estimatedTotal: Number(row.estimated_total), moveIn: row.move_in, status: row.status,
    approvalStatus: row.approval_status, assignedRoom: row.assigned_room, assignedBed: row.assigned_bed,
    ownerNote: row.owner_note, createdAt: isoDateTime(row.created_at)
  }));
}

async function loadExpenses(organizationId) {
  const [rows] = await pool.execute(
    `SELECT expenses.*, properties.name AS property_name
     FROM property_expenses expenses
     JOIN properties ON properties.id = expenses.property_id
     WHERE expenses.organization_id = ?
     ORDER BY expenses.expense_date DESC, expenses.created_at DESC`,
    [organizationId]
  );
  return rows.map(row => ({
    id: row.id, organizationId: row.organization_id, propertyId: row.property_id,
    property: row.property_name, category: row.category, description: row.description,
    amount: Number(row.amount), date: row.expense_date, recordedBy: row.recorded_by
  }));
}

async function recordPayment(payment) {
  const [stays] = await pool.execute(
    `SELECT stays.id FROM stays
     JOIN properties ON properties.id = stays.property_id
     WHERE stays.id = ? AND stays.status = 'active' AND properties.organization_id = ?`,
    [payment.stayId, payment.organizationId]
  );
  if (!stays.length) {
    const error = new Error("Active resident stay not found.");
    error.statusCode = 404;
    throw error;
  }
  await pool.execute(
    `INSERT INTO stay_payment_history
      (id, stay_id, label, payment_date, amount, status, payment_type, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [payment.id, payment.stayId, payment.label, payment.date, payment.amount, payment.status, payment.type, payment.recordedBy]
  );
}

async function recordExpense(expense) {
  await pool.execute(
    `INSERT INTO property_expenses
      (id, organization_id, property_id, category, description, amount, expense_date, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [expense.id, expense.organizationId, expense.propertyId, expense.category, expense.description, expense.amount, expense.date, expense.recordedBy]
  );
}

async function decideStayRequest(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT stay_requests.*, properties.capacity
       FROM stay_requests JOIN properties ON properties.id = stay_requests.property_id
       WHERE stay_requests.id = ? AND properties.organization_id = ?
       FOR UPDATE`,
      [input.requestId, input.organizationId]
    );
    const request = rows[0];
    if (!request) {
      const error = new Error("Stay request not found.");
      error.statusCode = 404;
      throw error;
    }
    if (request.approval_status !== "pending") {
      const error = new Error("This stay request has already been reviewed.");
      error.statusCode = 409;
      throw error;
    }
    if (input.decision === "reject") {
      await connection.execute(
        `UPDATE stay_requests SET approval_status = 'rejected', owner_note = ?, approved_by = ? WHERE id = ?`,
        [input.note, input.ownerId, input.requestId]
      );
      return { approvalStatus: "rejected" };
    }
    if (!request.resident_user_id) {
      const error = new Error("This request is not linked to a resident account and cannot be approved.");
      error.statusCode = 409;
      throw error;
    }
    if (!input.room || !input.bed) {
      const error = new Error("Room and bed are required to approve a stay.");
      error.statusCode = 400;
      throw error;
    }
    const [occupiedBeds] = await connection.execute(
      "SELECT id FROM stays WHERE property_id = ? AND room = ? AND bed = ? AND status = 'active' LIMIT 1 FOR UPDATE",
      [request.property_id, input.room, input.bed]
    );
    if (occupiedBeds.length) {
      const error = new Error("That room and bed are already occupied.");
      error.statusCode = 409;
      throw error;
    }
    const [residents] = await connection.execute("SELECT id FROM residents WHERE user_id = ? FOR UPDATE", [request.resident_user_id]);
    if (!residents[0]) {
      const error = new Error("The resident account is not linked to a resident record.");
      error.statusCode = 409;
      throw error;
    }
    const [activeStays] = await connection.execute(
      "SELECT id FROM stays WHERE resident_id = ? AND status = 'active' LIMIT 1",
      [residents[0].id]
    );
    if (activeStays.length) {
      const error = new Error("This resident already has an active stay. Close that stay before approving another.");
      error.statusCode = 409;
      throw error;
    }
    const [[occupancy]] = await connection.execute(
      "SELECT COUNT(*) AS active_stays FROM stays WHERE property_id = ? AND status = 'active'",
      [request.property_id]
    );
    if (Number(occupancy.active_stays) >= Number(request.capacity)) {
      const error = new Error("There are no available beds at this property.");
      error.statusCode = 409;
      throw error;
    }
    const moveIn = request.move_in instanceof Date
      ? request.move_in.toISOString().slice(0, 10)
      : String(request.move_in).slice(0, 10);
    const due = new Date(`${moveIn}T00:00:00.000Z`);
    if (request.billing_period === "day") due.setUTCDate(due.getUTCDate() + Number(request.stay_length));
    else due.setUTCMonth(due.getUTCMonth() + 1);
    const nextDueDate = due.toISOString().slice(0, 10);
    const stayId = input.stayId;
    await connection.execute(
      `INSERT INTO stays (id, resident_id, property_id, room, bed, status, plan_id, contracted_price, start_date, next_due_date)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
      [stayId, residents[0].id, request.property_id, input.room, input.bed, request.rate_id, Number(request.price_per_period), moveIn, nextDueDate]
    );
    await connection.execute(
      `UPDATE stay_requests SET approval_status = 'approved', status = 'Booking', assigned_room = ?,
       assigned_bed = ?, owner_note = ?, approved_at = CURRENT_TIMESTAMP(3), approved_by = ? WHERE id = ?`,
      [input.room, input.bed, input.note, input.ownerId, input.requestId]
    );
    return { approvalStatus: "approved", stayId, nextDueDate };
  });
}

async function checkConnection() {
  await pool.query("SELECT 1");
  return true;
}

async function closeDatabase() {
  if (pool) await pool.end();
}

module.exports = {
  initializeDatabase,
  loadBusiness,
  loadLeads,
  saveBusiness,
  saveLeads,
  saveApplicationData,
  findAuthUserByEmail,
  findAuthUserById,
  createAuthSession,
  findAuthSession,
  deleteAuthSession,
  createPasswordResetToken,
  getPasswordResetToken,
  resetPasswordWithToken,
  updateAuthPassword,
  createOwnerAccount,
  createResidentAccount,
  createStaffAccount,
  createPlatformAdminAccount,
  createStaffInvitation,
  listOwnerStaff,
  getOwnerStaffInvitation,
  resendStaffInvitation,
  revokeStaffInvitation,
  setOwnerStaffActive,
  updateOwnerStaff,
  deleteOwnerStaff,
  getStaffInvitationByToken,
  activateStaffInvitation,
  updateStaffServiceRequest,
  listPendingOwnerRegistrations,
  reviewOwnerRegistration,
  loadResidentApplications,
  loadExpenses,
  recordPayment,
  recordExpense,
  decideStayRequest,
  checkConnection,
  closeDatabase
};
