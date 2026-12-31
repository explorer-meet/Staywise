const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, randomInt } = require("node:crypto");
const mysql = require("mysql2/promise");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const MIGRATIONS_DIR = path.join(__dirname, "migrations");
const BASE_RATE_IDS = ["day-with-food", "day-without-food", "month-with-food", "month-without-food"];
let pool;

function rateOptions(sharingTypes) {
  return [...new Set(sharingTypes)].sort((a, b) => a - b).flatMap(sharingType =>
    [false, true].flatMap(airConditioned => BASE_RATE_IDS.map(baseId => {
      const prefix = `${sharingType === 1 ? "" : `${sharingType}-`}${airConditioned ? "ac-" : ""}`;
      return {
        id: `${prefix}${baseId}`,
        sharingType,
        label: `${baseId.startsWith("day-") ? "Day stay" : "Monthly stay"} · ${airConditioned ? "AC" : "Non-AC"}`,
        foodIncluded: baseId.endsWith("with-food"),
        airConditioned,
        period: baseId.startsWith("day-") ? "day" : "month"
      };
    }))
  );
}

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
  await insertRows(connection, "pricing_options", ["property_id", "rate_id", "label", "period", "food_included", "air_conditioned", "enabled", "price", "deposit", "minimum_stay", "food_details"],
    properties.flatMap(property => property.rates.map(rate => [property.id, rate.id, rate.label, rate.period, rate.foodIncluded, rate.airConditioned || false, rate.enabled, rate.price, rate.deposit, rate.minimumStay, rate.foodDetails || ""])));

  const notices = data.notices.filter(notice => propertyIdSet.has(notice.propertyId));
  await scopedDelete("notices");
  await insertRows(connection, "notices", ["id", "property_id", "title", "body", "audience", "status", "created_at", "updated_at"],
    notices.map(notice => [notice.id, notice.propertyId, notice.title, notice.body, notice.audience, notice.status, sqlDateTime(notice.createdAt), sqlDateTime(notice.updatedAt)]));
  const messMenus = (data.messMenus || []).filter(menu => propertyIdSet.has(menu.propertyId));
  await scopedDelete("mess_menus");
  await insertRows(connection, "mess_menus", ["property_id", "menu_date", "occasion", "breakfast", "lunch", "evening_snacks", "dinner", "updated_at"],
    messMenus.map(menu => [menu.propertyId, menu.date, menu.occasion, menu.breakfast, menu.lunch, menu.eveningSnacks, menu.dinner, sqlDateTime(menu.updatedAt)]));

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
        (SELECT COUNT(*) FROM stays WHERE stays.property_id = properties.id AND stays.status = 'active') AS active_occupancy,
        (SELECT users.status FROM users WHERE users.organization_id = properties.organization_id AND users.role = 'owner' LIMIT 1) AS owner_status
       FROM properties ORDER BY display_order, id`
    );
  }
  const propertyIds = propertyRows.map(property => property.id);
  const propertyFilter = propertyIds.length ? `WHERE property_id IN ${sqlIn(propertyIds)}` : "WHERE 1 = 0";
  const propertyParams = propertyIds;
  const [[amenityRows], [ruleRows], [rateRows], [noticeRows], [messMenuRows], [staffPropertyRows], [roomSharingRows]] = await Promise.all([
    pool.query(`SELECT property_id, amenity FROM property_amenities ${propertyFilter} ORDER BY property_id, sort_order`, propertyParams),
    pool.query(`SELECT property_id, rule_text FROM property_house_rules ${propertyFilter} ORDER BY property_id, sort_order`, propertyParams),
    pool.query(`SELECT * FROM pricing_options ${propertyFilter} ORDER BY property_id, rate_id`, propertyParams),
    pool.query(`SELECT * FROM notices ${propertyFilter} ORDER BY updated_at DESC`, propertyParams),
    pool.query(`SELECT * FROM mess_menus ${propertyFilter} ORDER BY menu_date`, propertyParams),
    pool.query(`SELECT staff_id, property_id FROM staff_properties ${propertyFilter} ORDER BY staff_id, property_id`, propertyParams),
    pool.query(
      `SELECT property_rooms.property_id, COUNT(property_room_beds.id) AS bed_count
       FROM property_rooms
       LEFT JOIN property_room_beds ON property_room_beds.room_id = property_rooms.id
       ${propertyFilter.replace("property_id", "property_rooms.property_id")}
       GROUP BY property_rooms.id, property_rooms.property_id`,
      propertyParams
    )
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
      status: row.status, type: row.payment_type, recordedBy: row.recorded_by,
      transactionReference: row.transaction_reference, paymentMethod: row.payment_method || "manual",
      billingPeriod: row.billing_period, gatewayReference: row.gateway_reference,
      failureReason: row.failure_reason, isDemo: Boolean(row.is_demo),
      createdAt: isoDateTime(row.created_at), updatedAt: isoDateTime(row.updated_at)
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
  const properties = propertyRows.map(row => {
    const storedRateRows = rateRows.filter(item => item.property_id === row.id);
    const storedRates = new Map(storedRateRows.map(rate => [rate.rate_id, {
      id: rate.rate_id, sharingType: Number(rate.rate_id.match(/^([1-9]\d*)-/)?.[1] || 1),
      label: rate.label, foodIncluded: Boolean(rate.food_included), airConditioned: Boolean(rate.air_conditioned), period: rate.period,
      enabled: Boolean(rate.enabled), price: Number(rate.price), deposit: Number(rate.deposit),
      minimumStay: Number(rate.minimum_stay), foodDetails: rate.food_details
    }]));
    const sharingTypes = [...new Set(roomSharingRows
      .filter(room => room.property_id === row.id && Number(room.bed_count) > 0)
      .map(room => Number(room.bed_count)))].sort((a, b) => a - b);
    const storedSharingTypes = [...new Set([...storedRates.values()].map(rate => rate.sharingType))];
    const allSharingTypes = [...new Set([...sharingTypes, ...storedSharingTypes])];
    return {
      id: row.id, organizationId: row.organization_id, slug: row.slug, name: row.name, location: row.location, city: row.city, description: row.description,
      occupied: Number(row.active_occupancy), capacity: Number(row.capacity), image: row.image, published: Boolean(row.published), active: Boolean(row.is_active),
      archived: Boolean(row.archived_at), ownerActive: row.owner_status === "active",
      roomInventoryConfigured: Boolean(row.room_inventory_configured),
      sharingTypes,
      amenities: amenityRows.filter(item => item.property_id === row.id).map(item => item.amenity),
      houseRules: ruleRows.filter(item => item.property_id === row.id).map(item => item.rule_text),
      rates: rateOptions(allSharingTypes).map(option => ({
        ...option,
        enabled: storedRates.get(option.id)?.enabled || false,
        price: storedRates.get(option.id)?.price || 0,
        deposit: storedRates.get(option.id)?.deposit || 0,
        minimumStay: storedRates.get(option.id)?.minimumStay || 1,
        foodDetails: storedRates.get(option.id)?.foodDetails || ""
      }))
    };
  });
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
    messMenus: messMenuRows.map(row => ({
      propertyId: row.property_id, date: String(row.menu_date).slice(0, 10), occasion: row.occasion,
      breakfast: row.breakfast, lunch: row.lunch, eveningSnacks: row.evening_snacks,
      dinner: row.dinner, updatedAt: isoDateTime(row.updated_at)
    })),
    stay,
    stayRequests: stayRequestRows.map(row => ({
      id: row.id, name: row.name, phone: row.phone, email: row.email,
      propertyId: row.property_id, property: row.property_name, rateId: row.rate_id,
      sharingType: Number(row.rate_id.match(/^([1-9]\d*)-/)?.[1] || 1), rateLabel: row.rate_label,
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

async function listAmenityCatalog() {
  const [rows] = await pool.query("SELECT name FROM amenity_catalog ORDER BY name");
  return rows.map(row => row.name);
}

async function saveBusiness(data, organizationId, catalogChanges = []) {
  if (!organizationId) throw new Error("An organization is required to save PG business data.");
  await transaction(async connection => {
    await persistOrganizationBusiness(connection, data, organizationId);
    for (const change of catalogChanges.filter(item => item.type !== "add")) {
      const [result] = await connection.execute("DELETE FROM amenity_catalog WHERE BINARY name = BINARY ?", [change.name]);
      if (!result.affectedRows) throw Object.assign(new Error("The shared amenity list changed. Reload the page and try again."), { statusCode: 409 });
    }
    for (const change of catalogChanges.filter(item => item.type === "rename")) {
      try {
        await connection.execute("INSERT INTO amenity_catalog (name) VALUES (?)", [change.value]);
      } catch (error) {
        if (error.code === "ER_DUP_ENTRY") throw Object.assign(new Error("An amenity with that name already exists."), { statusCode: 409 });
        throw error;
      }
    }
    for (const change of catalogChanges.filter(item => item.type === "add")) {
      await connection.execute("INSERT INTO amenity_catalog (name) VALUES (?) ON DUPLICATE KEY UPDATE name = name", [change.name]);
    }
  });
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

async function listOwnerPropertyRooms(propertyId, organizationId) {
  const [rooms] = await pool.execute(
    `SELECT property_rooms.id, property_rooms.room_label
     FROM property_rooms
     JOIN properties ON properties.id = property_rooms.property_id
     WHERE property_rooms.property_id = ? AND properties.organization_id = ?
     ORDER BY property_rooms.room_label`,
    [propertyId, organizationId]
  );
  if (!rooms.length) {
    const [owned] = await pool.execute("SELECT id FROM properties WHERE id = ? AND organization_id = ?", [propertyId, organizationId]);
    if (!owned.length) return null;
  }
  const [beds] = rooms.length ? await pool.query(
    `SELECT property_room_beds.id, property_room_beds.room_id, property_room_beds.bed_label,
       property_room_beds.status,
       (SELECT stays.id FROM stays
        WHERE stays.property_id = property_rooms.property_id
          AND stays.room = property_rooms.room_label
          AND stays.bed = property_room_beds.bed_label
          AND stays.status = 'active'
        ORDER BY stays.start_date DESC LIMIT 1) AS active_stay_id,
       (SELECT residents.full_name FROM stays
        JOIN residents ON residents.id = stays.resident_id
        WHERE stays.property_id = property_rooms.property_id
          AND stays.room = property_rooms.room_label
          AND stays.bed = property_room_beds.bed_label
          AND stays.status = 'active'
        ORDER BY stays.start_date DESC LIMIT 1) AS resident_name
     FROM property_room_beds
     JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
     WHERE property_rooms.property_id = ?
     ORDER BY property_rooms.room_label, property_room_beds.bed_label`,
    [propertyId]
  ) : [[]];
  return rooms.map(room => ({
    id: room.id,
    name: room.room_label,
    beds: beds.filter(bed => bed.room_id === room.id).map(bed => ({
      id: bed.id,
      label: bed.bed_label,
      status: bed.active_stay_id ? "occupied" : bed.status,
      residentName: bed.resident_name || null,
      stayId: bed.active_stay_id || null
    }))
  }));
}

async function createOwnerPropertyRoom(input) {
  return transaction(async connection => {
    const [owned] = await connection.execute(
      "SELECT id FROM properties WHERE id = ? AND organization_id = ? FOR UPDATE",
      [input.propertyId, input.organizationId]
    );
    if (!owned.length) return false;
    await connection.execute(
      "INSERT INTO property_rooms (id, property_id, room_label) VALUES (?, ?, ?)",
      [input.id, input.propertyId, input.name]
    );
    await connection.execute("UPDATE properties SET room_inventory_configured = TRUE WHERE id = ?", [input.propertyId]);
    return true;
  });
}

async function getOwnerPropertyConfiguredBedCount(propertyId, organizationId) {
  const [rows] = await pool.execute(
    `SELECT COUNT(property_room_beds.id) AS bed_count
     FROM properties
     LEFT JOIN property_rooms ON property_rooms.property_id = properties.id
     LEFT JOIN property_room_beds ON property_room_beds.room_id = property_rooms.id
     WHERE properties.id = ? AND properties.organization_id = ?`,
    [propertyId, organizationId]
  );
  return rows[0] ? Number(rows[0].bed_count) : null;
}

async function addOwnerRoomBeds(input) {
  return transaction(async connection => {
    const [rooms] = await connection.execute(
      `SELECT property_rooms.id, property_rooms.property_id, properties.capacity
       FROM property_rooms
       JOIN properties ON properties.id = property_rooms.property_id
       WHERE property_rooms.id = ? AND property_rooms.property_id = ?
         AND properties.organization_id = ?
       FOR UPDATE`,
      [input.roomId, input.propertyId, input.organizationId]
    );
    if (!rooms.length) return false;
    const [countRows] = await connection.execute(
      `SELECT COUNT(*) AS bed_count FROM property_room_beds
       JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
       WHERE property_rooms.property_id = ?`,
      [input.propertyId]
    );
    const [propertyRows] = await connection.execute(
      "SELECT capacity FROM properties WHERE id = ? FOR UPDATE",
      [input.propertyId]
    );
    const currentCount = Number(countRows[0].bed_count);
    if (currentCount + input.beds.length > Number(propertyRows[0].capacity)) {
      throw new Error(`This property has capacity for ${Number(propertyRows[0].capacity) - currentCount} more configured beds.`);
    }
    for (const bed of input.beds) {
      await connection.execute(
        "INSERT INTO property_room_beds (id, room_id, bed_label) VALUES (?, ?, ?)",
        [bed.id, input.roomId, bed.label]
      );
    }
    await connection.execute(
      "UPDATE properties SET room_inventory_configured = TRUE WHERE id = ?",
      [input.propertyId]
    );
    return true;
  });
}

async function setOwnerRoomBedStatus(input) {
  const [beds] = await pool.execute(
    `SELECT property_room_beds.id, property_room_beds.status,
       EXISTS(SELECT 1 FROM stays
         JOIN property_rooms ON property_rooms.property_id = stays.property_id
         WHERE property_rooms.id = property_room_beds.room_id
           AND property_rooms.room_label = stays.room
           AND property_room_beds.bed_label = stays.bed
           AND stays.status = 'active') AS occupied
     FROM property_room_beds
     JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
     JOIN properties ON properties.id = property_rooms.property_id
     WHERE property_room_beds.id = ? AND properties.organization_id = ?`,
    [input.bedId, input.organizationId]
  );
  if (!beds.length) return false;
  if (beds[0].occupied) {
    const error = new Error("An occupied bed cannot be changed. End or transfer its active stay first.");
    error.statusCode = 409;
    throw error;
  }
  await pool.execute("UPDATE property_room_beds SET status = ? WHERE id = ?", [input.status, input.bedId]);
  return true;
}

async function deleteOwnerRoomBed(bedId, organizationId) {
  return transaction(async connection => {
    const [beds] = await connection.execute(
      `SELECT property_room_beds.id, property_rooms.property_id,
         property_rooms.room_label, property_room_beds.bed_label
       FROM property_room_beds
       JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
       JOIN properties ON properties.id = property_rooms.property_id
       WHERE property_room_beds.id = ? AND properties.organization_id = ?
       FOR UPDATE`,
      [bedId, organizationId]
    );
    if (!beds.length) return false;
    const bed = beds[0];
    const [stays] = await connection.execute(
      "SELECT id FROM stays WHERE property_id = ? AND room = ? AND bed = ? LIMIT 1",
      [bed.property_id, bed.room_label, bed.bed_label]
    );
    if (stays.length) {
      const error = new Error("This bed has stay history and cannot be deleted.");
      error.statusCode = 409;
      throw error;
    }
    await connection.execute("DELETE FROM property_room_beds WHERE id = ?", [bedId]);
    return true;
  });
}

async function deleteOwnerPropertyRoom(roomId, organizationId) {
  return transaction(async connection => {
    const [rooms] = await connection.execute(
      `SELECT property_rooms.id, property_rooms.property_id, property_rooms.room_label
       FROM property_rooms
       JOIN properties ON properties.id = property_rooms.property_id
       WHERE property_rooms.id = ? AND properties.organization_id = ?
       FOR UPDATE`,
      [roomId, organizationId]
    );
    if (!rooms.length) return false;
    const [stays] = await connection.execute(
      "SELECT id FROM stays WHERE property_id = ? AND room = ? LIMIT 1",
      [rooms[0].property_id, rooms[0].room_label]
    );
    if (stays.length) {
      const error = new Error("This room has stay history and cannot be deleted.");
      error.statusCode = 409;
      throw error;
    }
    await connection.execute("DELETE FROM property_rooms WHERE id = ?", [roomId]);
    return true;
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
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3), ?, UTC_TIMESTAMP(3), ?)`,
    [session.id, session.userId, session.tokenHash, session.csrfToken, session.expiresAt, session.userAgent]
  );
}

async function findAuthSession(tokenHash) {
  const [rows] = await pool.execute(
    `${authUserSelect.replace("SELECT users.*", "SELECT users.*, auth_sessions.csrf_token")}
     JOIN auth_sessions ON auth_sessions.user_id = users.id
     WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > UTC_TIMESTAMP(3)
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
      "UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND used_at IS NULL",
      [user.id]
    );
    await connection.execute(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(3), ?)`,
      [input.id, user.id, input.tokenHash, input.expiresAt]
    );
    return { userId: user.id, email: user.email };
  });
}

async function getPasswordResetToken(tokenHash) {
  const [rows] = await pool.execute(
    `SELECT id, expires_at FROM password_reset_tokens
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)
     LIMIT 1`,
    [tokenHash]
  );
  return rows[0] ? { id: rows[0].id, expiresAt: isoDateTime(rows[0].expires_at) } : null;
}

async function resetPasswordWithToken(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT id, user_id FROM password_reset_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)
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
      "UPDATE users SET password_hash = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [input.passwordHash, reset.user_id]
    );
    await connection.execute(
      "UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND used_at IS NULL",
      [reset.user_id]
    );
    await connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", [reset.user_id]);
    return { userId: reset.user_id };
  });
}

async function updateAuthPassword(input) {
  return transaction(async connection => {
    const [result] = await connection.execute(
      "UPDATE users SET password_hash = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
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
       VALUES (?, ?, ?, ?, ?, ?, 'owner', 'pending_review', ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      [account.id, account.fullName, account.email, account.emailNormalized, account.phone, account.passwordHash, account.organizationId]
    );
    await connection.execute(
      `INSERT INTO owner_verification_requests (id, user_id, organization_id, status, submitted_at)
       VALUES (?, ?, ?, 'pending', UTC_TIMESTAMP(3))`,
      [account.verificationId, account.id, account.organizationId]
    );
  });
  return findAuthUserById(account.id);
}

async function createResidentAccount(account) {
  await transaction(async connection => {
    await connection.execute(
      `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'resident', 'active', NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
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
       WHERE code_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)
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
       VALUES (?, ?, ?, ?, ?, ?, 'staff', 'active', ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      [account.id, account.fullName, account.email, account.emailNormalized, account.phone, account.passwordHash, invite.organization_id]
    );
    await connection.execute(
      "INSERT INTO staff (id, name, role, active, user_id) VALUES (?, ?, ?, TRUE, ?)",
      [account.staffId, account.fullName, account.staffRole, account.id]
    );
    await connection.execute("INSERT INTO staff_properties (staff_id, property_id) VALUES (?, ?)", [account.staffId, invite.property_id]);
    await connection.execute(
      "UPDATE organization_invitations SET used_by = ?, used_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [account.id, invite.id]
    );
  });
  return findAuthUserById(account.id);
}

async function createPlatformAdminAccount(account) {
  await pool.execute(
    `INSERT INTO users (id, full_name, email, email_normalized, phone, password_hash, role, status, organization_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'admin', 'active', NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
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
    deliveryStatus: "not_sent",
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
       WHERE invitation_status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)`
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
       VALUES (?, ?, ?, 'staff', ?, ?, UTC_TIMESTAMP(3), ?, ?, ?, ?, ?, ?, 'pending')`,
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
     WHERE organization_id = ? AND invitation_status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)`,
    [organizationId]
  );
  const [staffRows] = await pool.execute(
    `SELECT staff.id, staff.name, staff.role, staff.active, users.email, users.phone, users.created_at,
      (SELECT MIN(used_at) FROM organization_invitations WHERE used_by = users.id) AS invitation_accepted_at,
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
        designation: row.role, active: Boolean(row.active), joinedAt: isoDateTime(row.created_at),
        invitationAcceptedAt: isoDateTime(row.invitation_accepted_at), properties: []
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

async function getOwnerStaffProfile(id, organizationId) {
  const directory = await listOwnerStaff(organizationId);
  return directory.staff.find(member => member.id === id) || null;
}

async function getOwnerStaffInvitation(id, organizationId) {
  await pool.execute(
    `UPDATE organization_invitations SET invitation_status = 'expired'
     WHERE id = ? AND organization_id = ? AND invitation_status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)`,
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
       WHERE invitation_status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)`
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
       SET code_hash = ?, created_at = UTC_TIMESTAMP(3), expires_at = ?,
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
       WHERE id = ? AND organization_id = ? AND invitation_status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)`,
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
       SET invitation_status = 'revoked', revoked_at = UTC_TIMESTAMP(3)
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
      "UPDATE users SET full_name = ?, phone = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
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
     WHERE code_hash = ? AND invitation_status = 'pending' AND expires_at <= UTC_TIMESTAMP(3)`,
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
      `SELECT *, expires_at <= UTC_TIMESTAMP(3) AS is_expired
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
       VALUES (?, ?, ?, ?, ?, ?, 'staff', 'active', ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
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
       SET invitation_status = 'accepted', used_by = ?, used_at = UTC_TIMESTAMP(3)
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
      `SELECT verification.id, verification.organization_id, organizations.name AS organization_name
       FROM owner_verification_requests verification
       JOIN organizations ON organizations.id = verification.organization_id
       WHERE verification.user_id = ? AND verification.status = 'pending'
       ORDER BY verification.submitted_at DESC LIMIT 1 FOR UPDATE`,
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
      "UPDATE owner_verification_requests SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(3), review_note = ? WHERE id = ?",
      [verificationStatus, reviewerId, note, rows[0].id]
    );
    await connection.execute("UPDATE users SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [userStatus, userId]);
    await recordPlatformAdminAction(connection, {
      actorId: reviewerId, targetType: "owner", targetId: userId,
      organizationId: rows[0].organization_id, targetName: rows[0].organization_name,
      action: `owner_${decision === "approve" ? "approved" : "rejected"}`,
      previousStatus: "pending_review", newStatus: userStatus, note
    });
  });
  const reviewed = await findAuthUserById(userId);
  if (!reviewed) return null;
  const { passwordHash, ...safeReviewed } = reviewed;
  return safeReviewed;
}

async function recordPlatformAdminAction(connection, action) {
  await connection.execute(
    `INSERT INTO platform_admin_audit_log
     (id, actor_id, target_type, target_id, organization_id, target_name, action, previous_status, new_status, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(), action.actorId, action.targetType, action.targetId, action.organizationId,
      action.targetName, action.action, action.previousStatus, action.newStatus, action.note || ""
    ]
  );
}

async function listPlatformOwners({ page = 1, pageSize = 10, status = "all", search = "" } = {}) {
  const filters = ["owner.role = 'owner'"];
  const params = [];
  if (status !== "all") {
    filters.push("owner.status = ?");
    params.push(status);
  }
  if (search) {
    filters.push("(owner.full_name LIKE ? OR owner.email LIKE ? OR organizations.name LIKE ?)");
    const searchTerm = `%${search}%`;
    params.push(searchTerm, searchTerm, searchTerm);
  }
  const where = filters.join(" AND ");
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM users owner
     JOIN organizations ON organizations.id = owner.organization_id
     WHERE ${where}`,
    params
  );
  const total = Number(countRows[0].total);
  const offset = (page - 1) * pageSize;
  const [rows] = await pool.execute(
    `SELECT owner.id, owner.full_name, owner.email, owner.phone, owner.status, owner.created_at,
      organizations.id AS organization_id, organizations.name AS organization_name,
      (SELECT COUNT(*) FROM properties WHERE properties.organization_id = organizations.id AND properties.archived_at IS NULL) AS property_count,
      (SELECT COUNT(*) FROM properties WHERE properties.organization_id = organizations.id AND properties.archived_at IS NULL AND properties.is_active = TRUE) AS active_property_count,
      (SELECT COUNT(*) FROM properties WHERE properties.organization_id = organizations.id AND properties.archived_at IS NOT NULL) AS archived_property_count,
      (SELECT verification.status FROM owner_verification_requests verification
       WHERE verification.user_id = owner.id ORDER BY verification.submitted_at DESC LIMIT 1) AS review_status
     FROM users owner
     JOIN organizations ON organizations.id = owner.organization_id
     WHERE ${where}
     ORDER BY CASE owner.status WHEN 'pending_review' THEN 0 WHEN 'active' THEN 1 WHEN 'suspended' THEN 2 ELSE 3 END,
       owner.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return {
    items: rows.map(row => ({
      userId: row.id, fullName: row.full_name, email: row.email, phone: row.phone,
      status: row.status, reviewStatus: row.review_status || "",
      organizationId: row.organization_id, organizationName: row.organization_name,
      propertyCount: Number(row.property_count), activePropertyCount: Number(row.active_property_count),
      archivedPropertyCount: Number(row.archived_property_count), createdAt: isoDateTime(row.created_at)
    })),
    page, pageSize, total, pageCount: Math.ceil(total / pageSize)
  };
}

async function listPlatformProperties({ page = 1, pageSize = 10, status = "all", search = "" } = {}) {
  const filters = [];
  const params = [];
  if (status === "active") filters.push("properties.archived_at IS NULL AND properties.is_active = TRUE");
  if (status === "inactive") filters.push("properties.archived_at IS NULL AND properties.is_active = FALSE");
  if (status === "archived") filters.push("properties.archived_at IS NOT NULL");
  if (search) {
    filters.push(`(properties.name LIKE ? OR properties.location LIKE ? OR properties.city LIKE ?
      OR organizations.name LIKE ? OR owner.full_name LIKE ? OR owner.email LIKE ?)`);
    const searchTerm = `%${search}%`;
    params.push(searchTerm, searchTerm, searchTerm, searchTerm, searchTerm, searchTerm);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM properties
     JOIN organizations ON organizations.id = properties.organization_id
     LEFT JOIN users owner ON owner.organization_id = organizations.id AND owner.role = 'owner'
     ${where}`,
    params
  );
  const total = Number(countRows[0].total);
  const offset = (page - 1) * pageSize;
  const [rows] = await pool.execute(
    `SELECT properties.id, properties.organization_id, properties.name, properties.location, properties.city,
      properties.is_active, properties.published, properties.archived_at, properties.created_at, properties.capacity,
      (SELECT COUNT(*) FROM stays WHERE stays.property_id = properties.id AND stays.status = 'active') AS active_stays,
      organizations.name AS organization_name, owner.full_name AS owner_name, owner.email AS owner_email
     FROM properties
     JOIN organizations ON organizations.id = properties.organization_id
     LEFT JOIN users owner ON owner.organization_id = organizations.id AND owner.role = 'owner'
     ${where}
     ORDER BY properties.created_at DESC, properties.id
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return {
    items: rows.map(row => ({
      id: row.id, organizationId: row.organization_id, name: row.name,
      location: row.location, city: row.city, active: Boolean(row.is_active),
      published: Boolean(row.published), archived: Boolean(row.archived_at),
      capacity: Number(row.capacity), activeStays: Number(row.active_stays),
      organizationName: row.organization_name, ownerName: row.owner_name || "",
      ownerEmail: row.owner_email || "", createdAt: isoDateTime(row.created_at)
    })),
    page, pageSize, total, pageCount: Math.ceil(total / pageSize)
  };
}

async function listPlatformAdminActivity({ page = 1, pageSize = 20 } = {}) {
  const [countRows] = await pool.query("SELECT COUNT(*) AS total FROM platform_admin_audit_log");
  const total = Number(countRows[0].total);
  const offset = (page - 1) * pageSize;
  const [rows] = await pool.execute(
    `SELECT audit.*, users.full_name AS actor_name
     FROM platform_admin_audit_log audit
     LEFT JOIN users ON users.id = audit.actor_id
     ORDER BY audit.created_at DESC, audit.id DESC
     LIMIT ? OFFSET ?`,
    [pageSize, offset]
  );
  return {
    items: rows.map(row => ({
      id: row.id, actor: row.actor_name || "Former administrator",
      targetType: row.target_type, targetId: row.target_id, targetName: row.target_name,
      organizationId: row.organization_id, action: row.action,
      previousStatus: row.previous_status, newStatus: row.new_status,
      note: row.note, createdAt: isoDateTime(row.created_at)
    })),
    page, pageSize, total, pageCount: Math.ceil(total / pageSize)
  };
}

async function setPlatformOwnerActive(userId, actorId, active, note = "") {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT users.id, users.status, users.organization_id, organizations.name AS organization_name
       FROM users JOIN organizations ON organizations.id = users.organization_id
       WHERE users.id = ? AND users.role = 'owner' FOR UPDATE`,
      [userId]
    );
    if (!rows.length) throw staffInvitationError("PG owner account not found.", 404);
    const owner = rows[0];
    if (!["active", "suspended"].includes(owner.status)) {
      throw staffInvitationError("Only approved PG owner accounts can be activated or deactivated.", 409);
    }
    const nextStatus = active ? "active" : "suspended";
    if (owner.status === nextStatus) throw staffInvitationError(`This PG owner is already ${active ? "active" : "deactivated"}.`, 409);
    await connection.execute(
      "UPDATE users SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [nextStatus, userId]
    );
    if (!active) await connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", [userId]);
    await recordPlatformAdminAction(connection, {
      actorId, targetType: "owner", targetId: userId, organizationId: owner.organization_id,
      targetName: owner.organization_name, action: active ? "owner_activated" : "owner_deactivated",
      previousStatus: owner.status, newStatus: nextStatus, note
    });
    return { userId, status: nextStatus };
  });
}

async function setPlatformPropertyActive(propertyId, actorId, active, note = "") {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT id, organization_id, name, is_active, archived_at
       FROM properties WHERE id = ? FOR UPDATE`,
      [propertyId]
    );
    if (!rows.length) throw staffInvitationError("PG listing not found.", 404);
    const property = rows[0];
    if (property.archived_at) throw staffInvitationError("Archived PG listings cannot be reactivated.", 409);
    const previousStatus = property.is_active ? "active" : "inactive";
    const nextStatus = active ? "active" : "inactive";
    if (previousStatus === nextStatus) throw staffInvitationError(`This PG listing is already ${nextStatus}.`, 409);
    if (!active) {
      const [[occupancy]] = await connection.execute(
        "SELECT COUNT(*) AS active_stays FROM stays WHERE property_id = ? AND status = 'active'",
        [propertyId]
      );
      if (Number(occupancy.active_stays)) {
        throw staffInvitationError("Active resident stays must be completed or transferred before this PG can be deactivated.", 409);
      }
      await connection.execute("UPDATE properties SET is_active = FALSE, published = FALSE WHERE id = ?", [propertyId]);
    } else {
      await connection.execute("UPDATE properties SET is_active = TRUE WHERE id = ?", [propertyId]);
    }
    await recordPlatformAdminAction(connection, {
      actorId, targetType: "property", targetId: propertyId, organizationId: property.organization_id,
      targetName: property.name, action: `property_${active ? "activated" : "deactivated"}`,
      previousStatus, newStatus: nextStatus, note
    });
    return { id: propertyId, status: nextStatus };
  });
}

async function archivePlatformProperty(propertyId, actorId, note = "") {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT id, organization_id, name, is_active, archived_at
       FROM properties WHERE id = ? FOR UPDATE`,
      [propertyId]
    );
    if (!rows.length) throw staffInvitationError("PG listing not found.", 404);
    const property = rows[0];
    if (property.archived_at) throw staffInvitationError("This PG listing is already archived.", 409);
    const [[occupancy]] = await connection.execute(
      "SELECT COUNT(*) AS active_stays FROM stays WHERE property_id = ? AND status = 'active'",
      [propertyId]
    );
    if (Number(occupancy.active_stays)) {
      throw staffInvitationError("Active resident stays must be completed or transferred before archiving this PG.", 409);
    }
    await connection.execute(
      "UPDATE properties SET is_active = FALSE, published = FALSE, archived_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [propertyId]
    );
    await recordPlatformAdminAction(connection, {
      actorId, targetType: "property", targetId: propertyId, organizationId: property.organization_id,
      targetName: property.name, action: "property_archived",
      previousStatus: property.is_active ? "active" : "inactive", newStatus: "archived", note
    });
    return { id: propertyId, status: "archived" };
  });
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

async function loadPlatformDashboard({ month, year }) {
  const yearStart = `${year}-01-01`;
  const nextYearStart = `${year + 1}-01-01`;
  const [summaryRows, collectionRows, expenseRows] = await Promise.all([
    pool.execute(
      `SELECT
        (SELECT COUNT(*) FROM organizations) AS organizations,
        (SELECT COUNT(*) FROM users WHERE role = 'owner') AS owners,
        (SELECT COUNT(*) FROM users WHERE role = 'owner' AND status = 'active') AS active_owners,
        (SELECT COUNT(*) FROM users WHERE role = 'owner' AND status = 'suspended') AS deactivated_owners,
        (SELECT COUNT(*) FROM users WHERE role = 'owner' AND status = 'rejected') AS rejected_owners,
        (SELECT COUNT(*) FROM owner_verification_requests WHERE status = 'pending') AS pending_owner_reviews,
        (SELECT COUNT(*) FROM properties WHERE archived_at IS NULL) AS properties,
        (SELECT COUNT(*) FROM properties WHERE archived_at IS NULL AND is_active = TRUE) AS active_properties,
        (SELECT COUNT(*) FROM properties WHERE archived_at IS NULL AND is_active = FALSE) AS inactive_properties,
        (SELECT COUNT(*) FROM properties WHERE archived_at IS NOT NULL) AS archived_properties,
        (SELECT COALESCE(SUM(capacity), 0) FROM properties WHERE archived_at IS NULL) AS total_beds,
        (SELECT COUNT(*) FROM stays JOIN properties ON properties.id = stays.property_id WHERE stays.status = 'active' AND properties.archived_at IS NULL) AS occupied_beds,
        (SELECT COUNT(DISTINCT resident_id) FROM stays WHERE status = 'active') AS active_tenants,
        (SELECT COUNT(DISTINCT staff.user_id)
         FROM staff JOIN users ON users.id = staff.user_id
         WHERE staff.active = TRUE AND users.status = 'active') AS active_staff,
        (SELECT COALESCE(SUM(contracted_price), 0)
         FROM stays
         WHERE status = 'active' AND DATE_FORMAT(next_due_date, '%Y-%m') = ?
           AND NOT EXISTS (
             SELECT 1 FROM stay_payment_history payments
             WHERE payments.stay_id = stays.id AND payments.payment_type = 'rent'
               AND payments.status = 'Paid'
               AND (payments.billing_period = ? OR
                 (payments.billing_period IS NULL AND DATE_FORMAT(payments.payment_date, '%Y-%m') = ?))
           )) AS outstanding_rent,
        (SELECT COUNT(*) FROM service_requests WHERE status NOT IN ('resolved', 'closed')) AS open_requests,
        (SELECT COUNT(*) FROM service_requests
         WHERE category = 'Maintenance' AND status NOT IN ('resolved', 'closed')) AS maintenance_alerts`,
      [month, month, month]
    ),
    pool.execute(
      `SELECT DATE_FORMAT(payments.payment_date, '%Y-%m') AS period, SUM(payments.amount) AS amount
       FROM stay_payment_history payments
       WHERE payments.status = 'Paid' AND payments.payment_type = 'rent'
         AND payments.payment_date >= ? AND payments.payment_date < ?
       GROUP BY DATE_FORMAT(payments.payment_date, '%Y-%m')`,
      [yearStart, nextYearStart]
    ),
    pool.execute(
      `SELECT DATE_FORMAT(expense_date, '%Y-%m') AS period, SUM(amount) AS amount
       FROM property_expenses
       WHERE expense_date >= ? AND expense_date < ?
       GROUP BY DATE_FORMAT(expense_date, '%Y-%m')`,
      [yearStart, nextYearStart]
    )
  ]);
  const summary = summaryRows[0][0];
  const collections = new Map(collectionRows[0].map(row => [row.period, Number(row.amount)]));
  const expenses = new Map(expenseRows[0].map(row => [row.period, Number(row.amount)]));
  const periods = Array.from({ length: 12 }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, "0")}`;
    return {
      key,
      label: new Date(Date.UTC(year, index, 15)).toLocaleDateString("en-IN", { month: "short" }),
      revenue: collections.get(key) || 0,
      expenses: expenses.get(key) || 0
    };
  });
  const selectedPeriod = periods.find(period => period.key === month);
  return {
    scope: "platform",
    filters: { month, year },
    summary: {
      organizations: Number(summary.organizations),
      owners: Number(summary.owners),
      activeOwners: Number(summary.active_owners),
      deactivatedOwners: Number(summary.deactivated_owners),
      rejectedOwners: Number(summary.rejected_owners),
      pendingOwnerReviews: Number(summary.pending_owner_reviews),
      properties: Number(summary.properties),
      activeProperties: Number(summary.active_properties),
      inactiveProperties: Number(summary.inactive_properties),
      archivedProperties: Number(summary.archived_properties),
      totalBeds: Number(summary.total_beds),
      occupiedBeds: Number(summary.occupied_beds),
      activeTenants: Number(summary.active_tenants),
      activeStaff: Number(summary.active_staff),
      rentCollected: selectedPeriod?.revenue || 0,
      outstandingRent: Number(summary.outstanding_rent),
      expenses: selectedPeriod?.expenses || 0,
      openRequests: Number(summary.open_requests),
      maintenanceAlerts: Number(summary.maintenance_alerts)
    },
    monthly: periods
  };
}

async function recordPayment(payment) {
  await transaction(async connection => {
    const [stays] = await connection.execute(
      `SELECT stays.id, stays.contracted_price, stays.next_due_date FROM stays
       JOIN properties ON properties.id = stays.property_id
       WHERE stays.id = ? AND stays.status = 'active' AND properties.organization_id = ? FOR UPDATE`,
      [payment.stayId, payment.organizationId]
    );
    const stay = stays[0];
    if (!stay) {
      const error = new Error("Active resident stay not found.");
      error.statusCode = 404;
      throw error;
    }
    const billingPeriod = String(payment.date).slice(0, 7);
    await connection.execute(
      `INSERT INTO stay_payment_history
        (id, stay_id, label, payment_date, amount, status, payment_type, recorded_by,
         transaction_reference, payment_method, billing_period)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payment.id, payment.stayId, payment.label, payment.date, payment.amount,
        payment.status, payment.type, payment.recordedBy, `MAN-${payment.id}`,
        payment.paymentMethod || "manual", billingPeriod
      ]
    );
    if (payment.type === "rent" && payment.status === "Paid" && String(stay.next_due_date).slice(0, 7) === billingPeriod) {
      const [[paid]] = await connection.execute(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM stay_payment_history
         WHERE stay_id = ? AND payment_type = 'rent' AND status = 'Paid'
           AND (billing_period = ? OR (billing_period IS NULL AND DATE_FORMAT(payment_date, '%Y-%m') = ?))`,
        [payment.stayId, billingPeriod, billingPeriod]
      );
      if (Number(paid.total) >= Number(stay.contracted_price)) {
        await connection.execute("UPDATE stays SET next_due_date = ? WHERE id = ?", [addOneMonth(stay.next_due_date), payment.stayId]);
      }
    }
  });
}

function addOneMonth(value) {
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  const nextMonthStart = new Date(Date.UTC(year, month, 1));
  const lastDayOfNextMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const nextDay = Math.min(day, lastDayOfNextMonth);
  return `${nextMonthStart.getUTCFullYear()}-${String(nextMonthStart.getUTCMonth() + 1).padStart(2, "0")}-${String(nextDay).padStart(2, "0")}`;
}

function paymentRowView(row) {
  return {
    id: row.id,
    stayId: row.stay_id,
    label: row.label,
    date: row.payment_date,
    amount: Number(row.amount),
    status: row.status,
    type: row.payment_type,
    recordedBy: row.recorded_by,
    transactionReference: row.transaction_reference,
    paymentMethod: row.payment_method || "manual",
    billingPeriod: row.billing_period,
    gatewayReference: row.gateway_reference,
    failureReason: row.failure_reason,
    isDemo: Boolean(row.is_demo),
    createdAt: isoDateTime(row.created_at),
    updatedAt: isoDateTime(row.updated_at)
  };
}

async function createDemoPayment(input) {
  try {
    return await transaction(async connection => {
      const [existingRows] = await connection.execute(
        `SELECT payments.*, residents.user_id
         FROM stay_payment_history payments
         JOIN stays ON stays.id = payments.stay_id
         JOIN residents ON residents.id = stays.resident_id
         WHERE payments.idempotency_key = ? FOR UPDATE`,
        [input.idempotencyKey]
      );
      if (existingRows.length) {
        const existing = existingRows[0];
        if (existing.user_id !== input.residentUserId || existing.stay_id !== input.stayId) {
          throw staffInvitationError("This payment request key is already in use.", 409);
        }
        return { payment: paymentRowView(existing), created: false };
      }

      const [stayRows] = await connection.execute(
        `SELECT stays.id, stays.property_id, stays.contracted_price, stays.next_due_date,
          pricing_options.period
         FROM stays
         JOIN residents ON residents.id = stays.resident_id
         JOIN pricing_options ON pricing_options.property_id = stays.property_id AND pricing_options.rate_id = stays.plan_id
         WHERE stays.id = ? AND residents.user_id = ? AND stays.status = 'active'
         FOR UPDATE`,
        [input.stayId, input.residentUserId]
      );
      const stay = stayRows[0];
      if (!stay) throw staffInvitationError("Your active resident stay was not found.", 404);
      if (stay.period !== "month") {
        throw staffInvitationError("Demo rent payments are available for monthly stays only. Contact your property owner to record daily-plan payments.", 409);
      }

      const billingPeriod = String(stay.next_due_date).slice(0, 7);
      const [[currentPeriodRow]] = await connection.query(
        "SELECT DATE_FORMAT(CURRENT_DATE(), '%Y-%m') AS current_period"
      );
      if (billingPeriod > currentPeriodRow.current_period) {
        throw staffInvitationError("This rent period is not due yet.", 409);
      }
      const [periodRows] = await connection.execute(
        `SELECT id, status FROM stay_payment_history
         WHERE stay_id = ? AND payment_type = 'rent'
           AND (billing_period = ? OR (billing_period IS NULL AND DATE_FORMAT(payment_date, '%Y-%m') = ?))
           AND status IN ('Paid', 'Pending')
         LIMIT 1 FOR UPDATE`,
        [stay.id, billingPeriod, billingPeriod]
      );
      if (periodRows.some(row => row.status.toLowerCase() === "paid")) {
        throw staffInvitationError("This rent period is already marked paid.", 409);
      }
      if (periodRows.some(row => row.status.toLowerCase() === "pending")) {
        throw staffInvitationError("A rent payment is already pending for this period. Cancel or resolve it before retrying.", 409);
      }

      await connection.execute(
        `INSERT INTO stay_payment_history
          (id, stay_id, label, payment_date, amount, status, payment_type, recorded_by,
           transaction_reference, payment_method, billing_period, idempotency_key, is_demo)
         VALUES (?, ?, ?, CURRENT_DATE(), ?, 'Pending', 'rent', ?, ?, 'DEMO', ?, ?, TRUE)`,
        [
          input.id, stay.id, `Demo rent payment - ${billingPeriod}`, Number(stay.contracted_price),
          input.residentUserId, input.transactionReference, billingPeriod, input.idempotencyKey
        ]
      );
      const finalStatus = {
        success: "Paid",
        failed: "Failed",
        pending: "Pending",
        cancelled: "Cancelled"
      }[input.outcome];
      const failureReason = input.outcome === "failed" ? "Simulated failure in local demo mode." : null;
      await connection.execute(
        `UPDATE stay_payment_history SET status = ?, failure_reason = ? WHERE id = ?`,
        [finalStatus, failureReason, input.id]
      );
      if (input.outcome === "success") {
        await connection.execute(
          "UPDATE stays SET next_due_date = ? WHERE id = ? AND status = 'active'",
          [addOneMonth(stay.next_due_date), stay.id]
        );
      }
      const [paymentRows] = await connection.execute(
        "SELECT * FROM stay_payment_history WHERE id = ?",
        [input.id]
      );
      return { payment: paymentRowView(paymentRows[0]), created: true };
    });
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw error;
    const [rows] = await pool.execute(
      `SELECT payments.*, residents.user_id
       FROM stay_payment_history payments
       JOIN stays ON stays.id = payments.stay_id
       JOIN residents ON residents.id = stays.resident_id
       WHERE payments.idempotency_key = ?`,
      [input.idempotencyKey]
    );
    if (rows[0] && rows[0].user_id === input.residentUserId && rows[0].stay_id === input.stayId) {
      return { payment: paymentRowView(rows[0]), created: false };
    }
    throw error;
  }
}

async function cancelDemoPayment(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT payments.id, payments.status
       FROM stay_payment_history payments
       JOIN stays ON stays.id = payments.stay_id
       JOIN residents ON residents.id = stays.resident_id
       WHERE payments.id = ? AND residents.user_id = ? AND payments.is_demo = TRUE
       FOR UPDATE`,
      [input.paymentId, input.residentUserId]
    );
    if (!rows.length) throw staffInvitationError("Pending demo payment not found.", 404);
    if (rows[0].status !== "Pending") throw staffInvitationError("Only a pending demo payment can be cancelled.", 409);
    await connection.execute(
      "UPDATE stay_payment_history SET status = 'Cancelled' WHERE id = ?",
      [input.paymentId]
    );
  });
}

async function settleResidentPayment(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT payments.*, residents.user_id, stays.next_due_date, pricing_options.period
       FROM stay_payment_history payments
       JOIN stays ON stays.id = payments.stay_id
       JOIN residents ON residents.id = stays.resident_id
       JOIN pricing_options ON pricing_options.property_id = stays.property_id AND pricing_options.rate_id = stays.plan_id
       WHERE payments.id = ? AND residents.user_id = ? AND stays.status = 'active'
       FOR UPDATE`,
      [input.paymentId, input.residentUserId]
    );
    if (!rows.length) throw staffInvitationError("Pending payment not found.", 404);
    const existing = rows[0];
    if (existing.status === "Paid") return { payment: paymentRowView(existing), settled: false };
    if (existing.status !== "Pending") {
      throw staffInvitationError("Only a pending payment can be paid from the resident portal.", 409);
    }

    const duePeriod = String(existing.next_due_date).slice(0, 7);
    const paymentPeriod = existing.billing_period || String(existing.payment_date).slice(0, 7);
    const settlesCurrentMonthlyRent = existing.payment_type === "rent" &&
      existing.period === "month" && paymentPeriod === duePeriod;
    if (settlesCurrentMonthlyRent) {
      const [paidRows] = await connection.execute(
        `SELECT id FROM stay_payment_history
         WHERE stay_id = ? AND payment_type = 'rent' AND status = 'Paid' AND id <> ?
           AND (billing_period = ? OR (billing_period IS NULL AND DATE_FORMAT(payment_date, '%Y-%m') = ?))
         LIMIT 1 FOR UPDATE`,
        [existing.stay_id, existing.id, duePeriod, duePeriod]
      );
      if (paidRows.length) {
        throw staffInvitationError("This rent period is already marked paid. Contact the property owner to reconcile the pending record.", 409);
      }
    }

    if (!existing.idempotency_key) {
      const [idempotencyRows] = await connection.execute(
        "SELECT id FROM stay_payment_history WHERE idempotency_key = ? FOR UPDATE",
        [input.idempotencyKey]
      );
      if (idempotencyRows.length && idempotencyRows[0].id !== existing.id) {
        throw staffInvitationError("This payment request key is already in use.", 409);
      }
    }

    const [[dateRow]] = await connection.query("SELECT CURRENT_DATE() AS payment_date");
    const paidDate = dateRow.payment_date;
    await connection.execute(
      `INSERT INTO payment_audit_log
        (id, payment_id, changed_by, reason, old_label, new_label, old_payment_date, new_payment_date,
         old_amount, new_amount, old_status, new_status, old_payment_type, new_payment_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Paid', ?, ?)`,
      [
        input.auditId, existing.id, input.residentUserId,
        "Resident settled this existing payment in local DEMO mode; no money was transferred.",
        existing.label, existing.label, existing.payment_date, paidDate,
        Number(existing.amount), Number(existing.amount), existing.status,
        existing.payment_type, existing.payment_type
      ]
    );
    await connection.execute(
      `UPDATE stay_payment_history
       SET payment_date = ?, status = 'Paid', payment_method = 'DEMO',
         idempotency_key = COALESCE(idempotency_key, ?), failure_reason = NULL, is_demo = TRUE
       WHERE id = ?`,
      [paidDate, input.idempotencyKey, existing.id]
    );
    if (settlesCurrentMonthlyRent) {
      await connection.execute(
        "UPDATE stays SET next_due_date = ? WHERE id = ? AND status = 'active'",
        [addOneMonth(existing.next_due_date), existing.stay_id]
      );
    }
    const [updatedRows] = await connection.execute(
      "SELECT * FROM stay_payment_history WHERE id = ?",
      [existing.id]
    );
    return { payment: paymentRowView(updatedRows[0]), settled: true };
  });
}

async function listResidentPayments(residentUserId) {
  const [rows] = await pool.execute(
    `SELECT payments.*, stays.room, stays.bed, properties.name AS property_name
     FROM stay_payment_history payments
     JOIN stays ON stays.id = payments.stay_id
     JOIN residents ON residents.id = stays.resident_id
     JOIN properties ON properties.id = stays.property_id
     WHERE residents.user_id = ?
     ORDER BY payments.payment_date DESC, payments.created_at DESC`,
    [residentUserId]
  );
  return rows.map(row => ({
    ...paymentRowView(row),
    property: row.property_name,
    room: row.room,
    bed: row.bed
  }));
}

async function getPaymentDetail(paymentId, scope) {
  const scopeFilter = scope.residentUserId ? "residents.user_id = ?" : "properties.organization_id = ?";
  const scopeValue = scope.residentUserId || scope.organizationId;
  const [rows] = await pool.execute(
    `SELECT payments.*, stays.room, stays.bed, stays.contracted_price, stays.start_date, stays.next_due_date,
      residents.id AS resident_id, residents.full_name AS resident_name,
      residents.phone AS resident_phone, resident_user.email AS resident_email,
      properties.organization_id, properties.name AS property_name, properties.location AS property_location,
      properties.city AS property_city, organizations.name AS organization_name,
      owner_user.id AS owner_id, owner_user.full_name AS owner_name, owner_user.email AS owner_email,
      owner_user.phone AS owner_phone
     FROM stay_payment_history payments
     JOIN stays ON stays.id = payments.stay_id
     JOIN residents ON residents.id = stays.resident_id
     LEFT JOIN users resident_user ON resident_user.id = residents.user_id
     JOIN properties ON properties.id = stays.property_id
     JOIN organizations ON organizations.id = properties.organization_id
     LEFT JOIN users owner_user ON owner_user.organization_id = properties.organization_id
       AND owner_user.role = 'owner' AND owner_user.status = 'active'
     WHERE payments.id = ? AND ${scopeFilter}
     ORDER BY owner_user.created_at
     LIMIT 1`,
    [paymentId, scopeValue]
  );
  const row = rows[0];
  if (!row) return null;
  const [auditRows] = await pool.execute(
    `SELECT audit.*, users.full_name AS changed_by_name
     FROM payment_audit_log audit
     LEFT JOIN users ON users.id = audit.changed_by
     WHERE audit.payment_id = ?
     ORDER BY audit.created_at DESC`,
    [paymentId]
  );
  return {
    payment: paymentRowView(row),
    resident: { id: row.resident_id, name: row.resident_name, phone: row.resident_phone, email: row.resident_email || "" },
    stay: {
      id: row.stay_id, room: row.room, bed: row.bed, contractedPrice: Number(row.contracted_price),
      startDate: row.start_date, nextDueDate: row.next_due_date
    },
    property: {
      id: row.property_id, organizationId: row.organization_id, name: row.property_name,
      location: row.property_location, city: row.property_city
    },
    organization: { name: row.organization_name },
    owner: { id: row.owner_id, name: row.owner_name || "Property owner", email: row.owner_email || "", phone: row.owner_phone || "" },
    auditHistory: auditRows.map(audit => ({
      id: audit.id, changedBy: audit.changed_by_name || "Former user", reason: audit.reason,
      oldLabel: audit.old_label, newLabel: audit.new_label,
      oldDate: audit.old_payment_date, newDate: audit.new_payment_date,
      oldAmount: Number(audit.old_amount), newAmount: Number(audit.new_amount),
      oldStatus: audit.old_status, newStatus: audit.new_status,
      oldType: audit.old_payment_type, newType: audit.new_payment_type,
      createdAt: isoDateTime(audit.created_at)
    }))
  };
}

async function recordExpense(expense) {
  await pool.execute(
    `INSERT INTO property_expenses
      (id, organization_id, property_id, category, description, amount, expense_date, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [expense.id, expense.organizationId, expense.propertyId, expense.category, expense.description, expense.amount, expense.date, expense.recordedBy]
  );
}

async function updateOwnerExpense(input) {
  await transaction(async connection => {
    const [rows] = await connection.execute(
      "SELECT id FROM property_expenses WHERE id = ? AND organization_id = ? FOR UPDATE",
      [input.id, input.organizationId]
    );
    if (!rows.length) throw staffInvitationError("Expense not found.", 404);
    await connection.execute(
      `UPDATE property_expenses
       SET property_id = ?, category = ?, description = ?, amount = ?, expense_date = ?
       WHERE id = ? AND organization_id = ?`,
      [input.propertyId, input.category, input.description, input.amount, input.date, input.id, input.organizationId]
    );
  });
}

async function updateOwnerPayment(input) {
  await transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT payments.* FROM stay_payment_history payments
       JOIN stays ON stays.id = payments.stay_id
       JOIN properties ON properties.id = stays.property_id
       WHERE payments.id = ? AND properties.organization_id = ? FOR UPDATE`,
      [input.id, input.organizationId]
    );
    if (!rows.length) throw staffInvitationError("Payment not found.", 404);
    const existing = rows[0];
    if (existing.is_demo) throw staffInvitationError("Demo transactions are immutable. Record a separate adjustment if needed.", 409);
    const changed = existing.label !== input.label ||
      String(existing.payment_date).slice(0, 10) !== input.date ||
      Number(existing.amount) !== input.amount ||
      existing.status !== input.status ||
      existing.payment_type !== input.type;
    if (!changed) return;
    await connection.execute(
      `INSERT INTO payment_audit_log
        (id, payment_id, changed_by, reason, old_label, new_label, old_payment_date, new_payment_date,
         old_amount, new_amount, old_status, new_status, old_payment_type, new_payment_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.auditId, input.id, input.changedBy, input.reason,
        existing.label, input.label, existing.payment_date, input.date,
        Number(existing.amount), input.amount, existing.status, input.status,
        existing.payment_type, input.type
      ]
    );
    await connection.execute(
      `UPDATE stay_payment_history payments
       JOIN stays ON stays.id = payments.stay_id
       JOIN properties ON properties.id = stays.property_id
       SET payments.label = ?, payments.payment_date = ?, payments.amount = ?,
         payments.status = ?, payments.payment_type = ?
       WHERE payments.id = ? AND properties.organization_id = ?`,
      [input.label, input.date, input.amount, input.status, input.type, input.id, input.organizationId]
    );
  });
}

async function updateOwnerStay(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT stays.id, stays.resident_id, stays.property_id, stays.status, stays.room, stays.bed,
        properties.capacity, residents.user_id
       FROM stays
       JOIN properties ON properties.id = stays.property_id
       JOIN residents ON residents.id = stays.resident_id
       WHERE stays.id = ? AND properties.organization_id = ?
       FOR UPDATE`,
      [input.id, input.organizationId]
    );
    const stay = rows[0];
    if (!stay) throw staffInvitationError("Resident stay not found.", 404);
    if (stay.status !== "active") throw staffInvitationError("Historical stays cannot be edited.", 409);

    const [occupied] = await connection.execute(
      `SELECT id FROM stays
       WHERE property_id = ? AND room = ? AND bed = ? AND status = 'active' AND id <> ?
       LIMIT 1 FOR UPDATE`,
      [stay.property_id, input.room, input.bed, input.id]
    );
    if (occupied.length) throw staffInvitationError("That room and bed are already occupied.", 409);
    const [configuredBeds] = await connection.execute(
      `SELECT property_room_beds.status FROM property_room_beds
       JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
       WHERE property_rooms.property_id = ? AND property_rooms.room_label = ?
         AND property_room_beds.bed_label = ? LIMIT 1`,
      [stay.property_id, input.room, input.bed]
    );
    if (configuredBeds.length && configuredBeds[0].status !== "available") {
      throw staffInvitationError("That bed is not available for assignment.", 409);
    }
    const [[occupancy]] = await connection.execute(
      "SELECT COUNT(*) AS active_stays FROM stays WHERE property_id = ? AND status = 'active'",
      [stay.property_id]
    );
    if (Number(occupancy.active_stays) > Number(stay.capacity)) {
      throw staffInvitationError("This property's occupied stays exceed its capacity.", 409);
    }

    await connection.execute(
      `UPDATE stays SET room = ?, bed = ?, plan_id = ?, contracted_price = ?, start_date = ?, next_due_date = ?
       WHERE id = ?`,
      [input.room, input.bed, input.planId, input.contractedPrice, input.startDate, input.nextDueDate, input.id]
    );
    await connection.execute(
      "UPDATE residents SET full_name = ?, phone = ? WHERE id = ?",
      [input.name, input.phone, stay.resident_id]
    );
    if (stay.user_id) {
      await connection.execute(
        "UPDATE users SET full_name = ?, phone = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
        [input.name, input.phone, stay.user_id]
      );
    }
  });
}

async function endOwnerStay(id, organizationId) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT stays.id, stays.status FROM stays
       JOIN properties ON properties.id = stays.property_id
       WHERE stays.id = ? AND properties.organization_id = ? FOR UPDATE`,
      [id, organizationId]
    );
    if (!rows.length) throw staffInvitationError("Resident stay not found.", 404);
    if (rows[0].status !== "active") throw staffInvitationError("This stay is already historical.", 409);
    await connection.execute("UPDATE stays SET status = 'ended' WHERE id = ?", [id]);
  });
}

async function setOwnerPropertyActive(id, organizationId, active) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      "SELECT id, is_active, archived_at FROM properties WHERE id = ? AND organization_id = ? FOR UPDATE",
      [id, organizationId]
    );
    if (!rows.length) throw staffInvitationError("Property not found.", 404);
    if (rows[0].archived_at) throw staffInvitationError("Archived PG listings cannot be reactivated.", 409);
    if (!active) {
      const [[occupancy]] = await connection.execute(
        "SELECT COUNT(*) AS active_stays FROM stays WHERE property_id = ? AND status = 'active'",
        [id]
      );
      if (Number(occupancy.active_stays)) throw staffInvitationError("End or transfer all active stays before deactivating this property.", 409);
      await connection.execute("UPDATE properties SET is_active = FALSE, published = FALSE WHERE id = ?", [id]);
    } else {
      await connection.execute("UPDATE properties SET is_active = TRUE WHERE id = ?", [id]);
    }
  });
}

async function deleteEmptyOwnerProperty(id, organizationId) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      "SELECT id FROM properties WHERE id = ? AND organization_id = ? FOR UPDATE",
      [id, organizationId]
    );
    if (!rows.length) throw staffInvitationError("Property not found.", 404);
    const dependencyTables = [
      ["stays", "property_id"],
      ["stay_requests", "property_id"],
      ["leads", "property_id"],
      ["service_requests", "property_id"],
      ["property_expenses", "property_id"],
      ["organization_invitations", "property_id"],
      ["staff_properties", "property_id"]
    ];
    for (const [table, column] of dependencyTables) {
      const [dependent] = await connection.execute(
        `SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`,
        [id]
      );
      if (dependent.length) {
        throw staffInvitationError("This property has linked business or historical records. Deactivate it instead to preserve that history.", 409);
      }
    }
    await connection.execute("DELETE FROM notices WHERE property_id = ?", [id]);
    await connection.execute("DELETE FROM properties WHERE id = ? AND organization_id = ?", [id, organizationId]);
  });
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
    const [configuredBeds] = await connection.execute(
      `SELECT property_room_beds.status FROM property_room_beds
       JOIN property_rooms ON property_rooms.id = property_room_beds.room_id
       WHERE property_rooms.property_id = ? AND property_rooms.room_label = ?
         AND property_room_beds.bed_label = ? LIMIT 1`,
      [request.property_id, input.room, input.bed]
    );
    if (configuredBeds.length && configuredBeds[0].status !== "available") {
      const error = new Error("That bed is not available for assignment.");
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
       assigned_bed = ?, owner_note = ?, approved_at = UTC_TIMESTAMP(3), approved_by = ? WHERE id = ?`,
      [input.room, input.bed, input.note, input.ownerId, input.requestId]
    );
    return { approvalStatus: "approved", stayId, nextDueDate };
  });
}

const MEAL_KEYS = ["breakfast", "lunch", "eveningSnacks", "dinner"];
const DEFAULT_MEAL_CUTOFFS = {
  breakfast: "07:00",
  lunch: "11:00",
  eveningSnacks: "16:00",
  dinner: "19:00"
};

async function listOwnerMealSkips(organizationId, propertyId, filters = {}) {
  const [propertyRows] = await pool.execute(
    "SELECT id FROM properties WHERE id = ? AND organization_id = ?",
    [propertyId, organizationId]
  );
  if (!propertyRows.length) {
    const error = new Error("Property not found.");
    error.statusCode = 404;
    throw error;
  }
  const [cutoffRows] = await pool.execute(
    "SELECT meal_key, TIME_FORMAT(cutoff_time, '%H:%i') AS cutoff_time FROM meal_skip_cutoffs WHERE property_id = ?",
    [propertyId]
  );
  const cutoffs = { ...DEFAULT_MEAL_CUTOFFS };
  for (const row of cutoffRows) cutoffs[row.meal_key] = row.cutoff_time;
  const conditions = ["requests.property_id = ?"];
  const parameters = [propertyId];
  if (filters.date) {
    conditions.push("requests.meal_date = ?");
    parameters.push(filters.date);
  }
  if (filters.meal) {
    conditions.push("requests.meal_key = ?");
    parameters.push(filters.meal);
  }
  const [rows] = await pool.execute(
    `SELECT requests.id, requests.stay_id, requests.meal_key,
       DATE_FORMAT(requests.meal_date, '%Y-%m-%d') AS meal_date,
       DATE_FORMAT(requests.requested_at, '%Y-%m-%dT%H:%i:%sZ') AS requested_at,
       residents.full_name AS resident_name, stays.room, stays.bed
     FROM meal_skip_requests requests
     JOIN stays ON stays.id = requests.stay_id
     JOIN residents ON residents.id = stays.resident_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY requests.meal_date, FIELD(requests.meal_key, 'breakfast', 'lunch', 'eveningSnacks', 'dinner'), residents.full_name`,
    parameters
  );
  return {
    cutoffs,
    requests: rows.map(row => ({
      id: row.id,
      stayId: row.stay_id,
      meal: row.meal_key,
      date: row.meal_date,
      requestedAt: row.requested_at,
      resident: row.resident_name,
      room: row.room,
      bed: row.bed
    }))
  };
}

async function saveOwnerMealSkipCutoffs(organizationId, propertyId, cutoffs) {
  await transaction(async connection => {
    const [propertyRows] = await connection.execute(
      "SELECT id FROM properties WHERE id = ? AND organization_id = ? FOR UPDATE",
      [propertyId, organizationId]
    );
    if (!propertyRows.length) {
      const error = new Error("Property not found.");
      error.statusCode = 404;
      throw error;
    }
    for (const meal of MEAL_KEYS) {
      await connection.execute(
        `INSERT INTO meal_skip_cutoffs (property_id, meal_key, cutoff_time, updated_at)
         VALUES (?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE cutoff_time = VALUES(cutoff_time), updated_at = VALUES(updated_at)`,
        [propertyId, meal, cutoffs[meal]]
      );
    }
  });
}

async function listResidentMealSkips(residentUserId, stayId) {
  const [cutoffRows] = await pool.execute(
    "SELECT meal_key, TIME_FORMAT(cutoff_time, '%H:%i') AS cutoff_time FROM meal_skip_cutoffs WHERE property_id = (SELECT property_id FROM stays WHERE id = ? AND status = 'active')",
    [stayId]
  );
  const cutoffs = { ...DEFAULT_MEAL_CUTOFFS };
  for (const row of cutoffRows) cutoffs[row.meal_key] = row.cutoff_time;
  const [rows] = await pool.execute(
    `SELECT requests.id, requests.meal_key,
       DATE_FORMAT(requests.meal_date, '%Y-%m-%d') AS meal_date,
       DATE_FORMAT(requests.requested_at, '%Y-%m-%dT%H:%i:%sZ') AS requested_at
     FROM meal_skip_requests requests
     JOIN stays ON stays.id = requests.stay_id
     JOIN residents ON residents.id = stays.resident_id
     WHERE requests.stay_id = ? AND residents.user_id = ?
       AND requests.meal_date >= CURRENT_DATE()
     ORDER BY requests.meal_date, FIELD(requests.meal_key, 'breakfast', 'lunch', 'eveningSnacks', 'dinner')`,
    [stayId, residentUserId]
  );
  return {
    cutoffs,
    requests: rows.map(row => ({ id: row.id, meal: row.meal_key, date: row.meal_date, requestedAt: row.requested_at }))
  };
}

async function createResidentMealSkips(input) {
  return transaction(async connection => {
    const [stayRows] = await connection.execute(
      `SELECT stays.id, stays.property_id, stays.room
       FROM stays
       JOIN residents ON residents.id = stays.resident_id
       WHERE stays.id = ? AND residents.user_id = ? AND stays.status = 'active'
       FOR UPDATE`,
      [input.stayId, input.residentUserId]
    );
    const stay = stayRows[0];
    if (!stay) {
      const error = new Error("An active resident stay is required to request a meal skip.");
      error.statusCode = 403;
      throw error;
    }
    const [[clock]] = await connection.query(
      "SELECT DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS today, TIME_FORMAT(CURRENT_TIME(), '%H:%i') AS db_clock"
    );
    if (input.date < clock.today) {
      const error = new Error("Choose today or a future date.");
      error.statusCode = 400;
      throw error;
    }
    const results = [];
    for (const request of input.meals) {
      const [cutoffRows] = await connection.execute(
        "SELECT TIME_FORMAT(cutoff_time, '%H:%i') AS cutoff_time FROM meal_skip_cutoffs WHERE property_id = ? AND meal_key = ?",
        [stay.property_id, request.meal]
      );
      const cutoff = cutoffRows[0]?.cutoff_time || DEFAULT_MEAL_CUTOFFS[request.meal];
      if (input.date === clock.today && clock.db_clock >= cutoff) {
        const error = new Error(`The ${request.label} cutoff time has passed (${cutoff}).`);
        error.statusCode = 409;
        throw error;
      }
      results.push({ ...request, cutoff });
    }
    try {
      for (const request of results) {
        await connection.execute(
          `INSERT INTO meal_skip_requests (id, property_id, stay_id, meal_key, meal_date, requested_at)
           VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
          [request.id, stay.property_id, stay.id, request.meal, input.date]
        );
      }
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      const conflict = new Error("One or more selected meals already have a skip request for that date. No new requests were saved.");
      conflict.statusCode = 409;
      throw conflict;
    }
    return results.map(request => ({
      id: request.id,
      propertyId: stay.property_id,
      stayId: stay.id,
      room: stay.room,
      date: input.date,
      meal: request.meal,
      requestedAt: new Date().toISOString(),
      cutoff: request.cutoff
    }));
  });
}

async function checkConnection() {
  await pool.query("SELECT 1");
  return true;
}

async function closeDatabase() {
  if (pool) await pool.end();
}

function profileMap(row) {
  return {
    residentId: row.resident_id,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email || "",
    contactPhone: row.contact_phone || "",
    emergencyName: row.emergency_name || "",
    emergencyPhone: row.emergency_phone || "",
    emergencyRelation: row.emergency_relation || "",
    occupation: row.occupation || "",
    employer: row.employer || "",
    guarantorName: row.guarantor_name || "",
    guarantorPhone: row.guarantor_phone || "",
    guarantorRelation: row.guarantor_relation || "",
    guarantorAddress: row.guarantor_address || "",
    preferredLanguage: row.preferred_language || "",
    address: row.address || "",
    propertyId: row.property_id || null,
    propertyName: row.property_name || "",
    room: row.room || "",
    stayId: row.stay_id || null,
    stayStatus: row.stay_status || "",
    updatedAt: isoDateTime(row.updated_at)
  };
}

async function listResidentProfiles({ organizationId, residentUserId, propertyId, staffPropertyIds = [] }) {
  const clauses = [];
  const params = [];
  if (organizationId && !residentUserId) { clauses.push("p.organization_id = ?"); params.push(organizationId); }
  if (residentUserId) { clauses.push("r.user_id = ?"); params.push(residentUserId); }
  if (propertyId) { clauses.push("s.property_id = ?"); params.push(propertyId); }
  if (staffPropertyIds.length) { clauses.push(`s.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT r.id AS resident_id,r.full_name,r.phone,r.user_id,
      rp.contact_phone,rp.email,rp.emergency_name,rp.emergency_phone,rp.emergency_relation,
      rp.occupation,rp.employer,rp.guarantor_name,rp.guarantor_phone,rp.guarantor_relation,
      rp.guarantor_address,rp.preferred_language,rp.address,rp.updated_at,
      s.id AS stay_id,s.property_id,s.room,s.status AS stay_status,pr.name AS property_name
     FROM residents r
     LEFT JOIN resident_profiles rp ON rp.resident_id=r.id
     LEFT JOIN stays s ON s.resident_id=r.id AND s.status='active'
     LEFT JOIN properties pr ON pr.id=s.property_id
     LEFT JOIN properties p ON p.id=s.property_id
     WHERE ${clauses.length ? clauses.join(" AND ") : "1 = 1"}
     ORDER BY r.full_name`,
    params
  );
  return rows.map(profileMap);
}

async function getResidentProfile(residentId, organizationId) {
  const [rows] = await pool.execute(
    `SELECT r.id AS resident_id,r.full_name,r.phone,r.user_id,
      rp.contact_phone,rp.email,rp.emergency_name,rp.emergency_phone,rp.emergency_relation,
      rp.occupation,rp.employer,rp.guarantor_name,rp.guarantor_phone,rp.guarantor_relation,
      rp.guarantor_address,rp.preferred_language,rp.address,rp.updated_at,
      s.id AS stay_id,s.property_id,s.room,s.status AS stay_status,pr.name AS property_name
     FROM residents r LEFT JOIN resident_profiles rp ON rp.resident_id=r.id
     LEFT JOIN stays s ON s.resident_id=r.id AND s.status='active'
     LEFT JOIN properties pr ON pr.id=s.property_id
     LEFT JOIN properties p ON p.id=s.property_id
     WHERE r.id=? AND (p.organization_id=? OR ? IS NULL) LIMIT 1`,
    [residentId, organizationId, organizationId]
  );
  return profileMap(rows[0]);
}

async function saveResidentProfile(input) {
  return transaction(async connection => {
    await connection.execute(
      `INSERT INTO resident_profiles
       (resident_id,contact_phone,email,emergency_name,emergency_phone,emergency_relation,occupation,employer,guarantor_name,guarantor_phone,guarantor_relation,guarantor_address,preferred_language,address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE contact_phone=VALUES(contact_phone),email=VALUES(email),emergency_name=VALUES(emergency_name),
       emergency_phone=VALUES(emergency_phone),emergency_relation=VALUES(emergency_relation),occupation=VALUES(occupation),
       employer=VALUES(employer),guarantor_name=VALUES(guarantor_name),guarantor_phone=VALUES(guarantor_phone),
       guarantor_relation=VALUES(guarantor_relation),guarantor_address=VALUES(guarantor_address),
       preferred_language=VALUES(preferred_language),address=VALUES(address),updated_at=UTC_TIMESTAMP(3)`,
      [input.residentId,input.contactPhone,input.email,input.emergencyName,input.emergencyPhone,input.emergencyRelation,input.occupation,input.employer,input.guarantorName,input.guarantorPhone,input.guarantorRelation,input.guarantorAddress,input.preferredLanguage,input.address]
    );
    await connection.execute(
      "INSERT INTO resident_profile_audit (id,resident_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'profile_updated', ?, ?, 'Resident profile updated')",
      [randomUUID(),input.residentId,input.actorUserId,input.actorRole]
    );
  });
}

async function listResidentDocuments({ organizationId, residentId, propertyId, status, staffPropertyIds = [] }) {
  const clauses = [];
  const params = [];
  if (organizationId) { clauses.push("d.organization_id=?"); params.push(organizationId); }
  if (residentId) { clauses.push("d.resident_id=?"); params.push(residentId); }
  if (propertyId) { clauses.push("d.property_id=?"); params.push(propertyId); }
  if (status) { clauses.push("d.status=?"); params.push(status); }
  if (staffPropertyIds.length) { clauses.push(`d.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT d.*,r.full_name AS resident_name,p.name AS property_name
     FROM resident_documents d JOIN residents r ON r.id=d.resident_id JOIN properties p ON p.id=d.property_id
     WHERE ${clauses.length ? clauses.join(" AND ") : "1 = 1"} ORDER BY d.created_at DESC`,
    params
  );
  return rows.map(row => ({
    id:row.id,residentId:row.resident_id,residentName:row.resident_name,propertyId:row.property_id,
    propertyName:row.property_name,stayId:row.stay_id,documentType:row.document_type,title:row.title,
    originalName:row.original_name,mimeType:row.mime_type,fileSize:row.file_size,expiryDate:row.expiry_date,
    status:row.status,rejectionReason:row.rejection_reason,verifiedAt:isoDateTime(row.verified_at),
    createdAt:isoDateTime(row.created_at),updatedAt:isoDateTime(row.updated_at)
  }));
}

async function createResidentDocument(input) {
  return transaction(async connection => {
    const id = randomUUID();
    await connection.execute(
      `INSERT INTO resident_documents
       (id,organization_id,property_id,stay_id,resident_id,document_type,title,original_name,stored_name,mime_type,file_size,file_path,expiry_date,status,uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [id,input.organizationId,input.propertyId,input.stayId,input.residentId,input.documentType,input.title,input.originalName,input.storedName,input.mimeType,input.fileSize,input.filePath,input.expiryDate,input.uploadedBy]
    );
    await connection.execute(
      "INSERT INTO resident_profile_audit (id,resident_id,document_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'document_uploaded', ?, ?, 'Document uploaded')",
      [randomUUID(),input.residentId,id,input.uploadedBy,input.actorRole]
    );
    const [recipients] = await connection.execute(
      `SELECT u.id,u.role FROM users u WHERE u.organization_id=? AND u.role='owner'
       UNION
       SELECT u.id,u.role FROM users u JOIN staff s ON s.user_id=u.id JOIN staff_properties sp ON sp.staff_id=s.id
       WHERE u.organization_id=? AND u.role='staff' AND sp.property_id=?`,
      [input.organizationId,input.organizationId,input.propertyId]
    );
    for (const recipient of recipients) {
      await connection.execute(
        "INSERT INTO resident_document_notifications (id,organization_id,resident_id,document_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, ?, ?, 'document_uploaded', ?)",
        [randomUUID(),input.organizationId,input.residentId,id,recipient.id,recipient.role,`A new ${input.documentType.replace(/_/g," ")} document was uploaded for verification.`]
      );
    }
    return id;
  });
}

async function getResidentDocument(id, organizationId) {
  const [rows] = await pool.execute(
    `SELECT d.*,r.full_name AS resident_name,p.name AS property_name
     FROM resident_documents d JOIN residents r ON r.id=d.resident_id JOIN properties p ON p.id=d.property_id
     WHERE d.id=? AND (d.organization_id=? OR ? IS NULL) LIMIT 1`,
    [id, organizationId, organizationId]
  );
  const row = rows[0];
  if (!row) return null;
  return { id:row.id,organizationId:row.organization_id,propertyId:row.property_id,propertyName:row.property_name,
    stayId:row.stay_id,residentId:row.resident_id,residentName:row.resident_name,documentType:row.document_type,
    title:row.title,originalName:row.original_name,storedName:row.stored_name,mimeType:row.mime_type,
    fileSize:row.file_size,filePath:row.file_path,expiryDate:row.expiry_date,status:row.status,
    rejectionReason:row.rejection_reason,verifiedBy:row.verified_by,verifiedAt:isoDateTime(row.verified_at),
    uploadedBy:row.uploaded_by,createdAt:isoDateTime(row.created_at),updatedAt:isoDateTime(row.updated_at) };
}

async function verifyResidentDocument(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute("SELECT * FROM resident_documents WHERE id=? AND (organization_id=? OR ? IS NULL) FOR UPDATE", [input.id,input.organizationId,input.organizationId]);
    if (!rows[0]) throw Object.assign(new Error("Document not found."), { statusCode:404 });
    await connection.execute(
      "UPDATE resident_documents SET status=?, rejection_reason=?, verified_by=?, verified_at=UTC_TIMESTAMP(3), updated_at=UTC_TIMESTAMP(3) WHERE id=?",
      [input.status,input.reason,input.actorUserId,input.id]
    );
    await connection.execute(
      "INSERT INTO resident_profile_audit (id,resident_id,document_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [randomUUID(),rows[0].resident_id,input.id,`document_${input.status}`,input.actorUserId,input.actorRole,input.reason || `Document ${input.status}`]
    );
    const [residentRows] = await connection.execute("SELECT user_id FROM residents WHERE id=?", [rows[0].resident_id]);
    if (residentRows[0]?.user_id) {
      await connection.execute(
        "INSERT INTO resident_document_notifications (id,organization_id,resident_id,document_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, ?, 'resident', ?, ?)",
        [randomUUID(),input.organizationId,rows[0].resident_id,input.id,residentRows[0].user_id,`document_${input.status}`,input.status === "approved" ? "Your document was approved." : input.status === "rejected" ? `Your document was rejected. ${input.reason}` : "Your document has expired."]
      );
    }
  });
}

async function listResidentDocumentNotifications(userId) {
  const [rows] = await pool.execute(
    "SELECT * FROM resident_document_notifications WHERE recipient_user_id=? ORDER BY created_at DESC LIMIT 30",
    [userId]
  );
  return rows.map(row => ({ id:row.id,type:row.type,message:row.message,createdAt:isoDateTime(row.created_at) }));
}

async function createExpiryResidentNotifications({ userId, role, organizationId }) {
  return transaction(async connection => {
    let recipientClauses = ["u.id=?"];
    let recipientParams = [userId];
    if (role === "staff") {
      recipientClauses = ["u.id=?", "sp.staff_id=(SELECT id FROM staff WHERE user_id=?)"];
      recipientParams = [userId,userId];
    }
    const [docs] = await connection.execute(
      `SELECT d.id,d.organization_id,d.resident_id,d.title,d.expiry_date,r.user_id AS resident_user_id,
       p.organization_id AS property_org
       FROM resident_documents d JOIN residents r ON r.id=d.resident_id
       JOIN properties p ON p.id=d.property_id
       WHERE d.expiry_date BETWEEN UTC_DATE() AND DATE_ADD(UTC_DATE(),INTERVAL 30 DAY)
       AND d.status IN ('pending','approved') AND p.organization_id=?`,
      [organizationId]
    );
    for (const doc of docs) {
      const recipients = role === "resident"
        ? doc.resident_user_id === userId ? [userId] : []
        : role === "staff"
          ? await (async () => {
            const [staffRows] = await connection.execute(
              "SELECT 1 FROM staff s JOIN staff_properties sp ON sp.staff_id=s.id JOIN users u ON u.id=s.user_id WHERE u.id=? AND sp.property_id=(SELECT property_id FROM resident_documents WHERE id=?)",
              [userId,doc.id]
            );
            return staffRows.length ? [userId] : [];
          })()
          : [userId];
      for (const recipient of recipients) {
        const [existing] = await connection.execute(
          "SELECT id FROM resident_document_notifications WHERE recipient_user_id=? AND document_id=? AND type='document_expiring' LIMIT 1",
          [recipient,doc.id]
        );
        if (!existing.length) {
          await connection.execute(
            "INSERT INTO resident_document_notifications (id,organization_id,resident_id,document_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, ?, ?, 'document_expiring', ?)",
            [randomUUID(),doc.organization_id,doc.resident_id,doc.id,recipient,role,`Document "${doc.title}" expires on ${doc.expiry_date}.`]
          );
        }
      }
    }
  });
}

async function deleteResidentDocument(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute("SELECT * FROM resident_documents WHERE id=? AND (organization_id=? OR ? IS NULL) FOR UPDATE", [input.id,input.organizationId,input.organizationId]);
    if (!rows[0]) throw Object.assign(new Error("Document not found."), { statusCode:404 });
    await connection.execute("DELETE FROM resident_documents WHERE id=?", [input.id]);
    await connection.execute(
      "INSERT INTO resident_profile_audit (id,resident_id,document_id,action,actor_user_id,actor_role,details) VALUES (?, ?, NULL, 'document_deleted', ?, ?, 'Document deleted')",
      [randomUUID(),rows[0].resident_id,input.actorUserId,input.actorRole]
    );
    return rows[0].file_path;
  });
}

async function listResidentAudit(residentId, organizationId) {
  const [rows] = await pool.execute(
    `SELECT a.* FROM resident_profile_audit a JOIN residents r ON r.id=a.resident_id
     JOIN stays s ON s.resident_id=r.id AND s.status='active' JOIN properties p ON p.id=s.property_id
     WHERE a.resident_id=? AND p.organization_id=? ORDER BY a.created_at DESC`,
    [residentId, organizationId]
  );
  return rows.map(row => ({ id:row.id,documentId:row.document_id,action:row.action,actorRole:row.actor_role,details:row.details,createdAt:isoDateTime(row.created_at) }));
}

function visitorMap(row) {
  if (!row) return null;
  return {
    id: row.id,
    organizationId: row.organization_id,
    propertyId: row.property_id,
    propertyName: row.property_name,
    stayId: row.stay_id,
    residentId: row.resident_id,
    residentName: row.resident_name,
    room: row.room,
    visitorName: row.visitor_name,
    phone: row.phone,
    photoIdType: row.photo_id_type,
    photoIdNumber: row.photo_id_number,
    vehicleDetails: row.vehicle_details,
    purpose: row.purpose,
    visitDate: row.visit_date instanceof Date ? row.visit_date.toISOString().slice(0, 10) : String(row.visit_date).slice(0, 10),
    expectedTime: String(row.expected_time).slice(0, 5),
    validityMinutes: row.validity_minutes,
    status: row.status,
    rejectionReason: row.rejection_reason,
    passCode: row.pass_code || null,
    passIssuedAt: isoDateTime(row.pass_issued_at),
    passUsedAt: isoDateTime(row.pass_used_at),
    checkedInAt: isoDateTime(row.checked_in_at),
    checkedOutAt: isoDateTime(row.checked_out_at),
    createdAt: isoDateTime(row.created_at),
    updatedAt: isoDateTime(row.updated_at)
  };
}

async function listVisitors({ organizationId, propertyId, status, search, date, residentId, staffPropertyIds = [] }) {
  const clauses = ["v.organization_id = ?"];
  const params = [organizationId];
  if (propertyId) { clauses.push("v.property_id = ?"); params.push(propertyId); }
  if (status) { clauses.push("v.status = ?"); params.push(status); }
  if (date) { clauses.push("v.visit_date = ?"); params.push(date); }
  if (residentId) { clauses.push("v.resident_id = ?"); params.push(residentId); }
  if (staffPropertyIds.length) { clauses.push(`v.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  if (search) {
    clauses.push("(v.visitor_name LIKE ? OR v.phone LIKE ? OR r.full_name LIKE ? OR v.room LIKE ? OR p.name LIKE ?)");
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const [rows] = await pool.execute(
    `SELECT v.*, p.name AS property_name, r.full_name AS resident_name
     FROM visitor_requests v JOIN properties p ON p.id = v.property_id
     JOIN residents r ON r.id = v.resident_id
     WHERE ${clauses.join(" AND ")}
     ORDER BY v.visit_date DESC, v.expected_time DESC, v.created_at DESC`,
    params
  );
  return rows.map(visitorMap);
}

async function createVisitor(input) {
  return transaction(async connection => {
    const [duplicate] = await connection.execute(
      `SELECT id FROM visitor_requests WHERE stay_id = ? AND phone = ? AND visit_date = ? AND expected_time = ? AND status IN ('pending','approved','checked_in') LIMIT 1`,
      [input.stayId, input.phone, input.visitDate, input.expectedTime]
    );
    if (duplicate.length) throw Object.assign(new Error("This visitor is already registered for the same stay date and time."), { statusCode: 409 });
    const [blacklisted] = await connection.execute(
      "SELECT id FROM visitor_blacklist WHERE organization_id = ? AND phone = ? LIMIT 1",
      [input.organizationId, input.phone]
    );
    if (blacklisted.length) throw Object.assign(new Error("This visitor is blacklisted and cannot be registered."), { statusCode: 409 });
    const id = randomUUID();
    await connection.execute(
      `INSERT INTO visitor_requests
       (id,organization_id,property_id,stay_id,resident_id,room,visitor_name,phone,photo_id_type,photo_id_number,vehicle_details,purpose,visit_date,expected_time,validity_minutes,status,registered_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [id,input.organizationId,input.propertyId,input.stayId,input.residentId,input.room,input.visitorName,input.phone,input.photoIdType,input.photoIdNumber,input.vehicleDetails,input.purpose,input.visitDate,input.expectedTime,input.validityMinutes,input.registeredByUserId]
    );
    await connection.execute(
      "INSERT INTO visitor_audit_logs (id,visitor_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'registered', ?, ?, 'Visitor request registered')",
      [randomUUID(), id, input.registeredByUserId, input.actorRole]
    );
    const [residentRows] = await connection.execute("SELECT user_id FROM residents WHERE id = ?", [input.residentId]);
    if (residentRows[0]?.user_id) {
      await connection.execute(
        "INSERT INTO visitor_notifications (id,organization_id,visitor_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, 'resident','submitted','Your visitor request was submitted and is pending approval.')",
        [randomUUID(), input.organizationId, id, residentRows[0].user_id]
      );
    }
    await insertStaffVisitorNotifications(connection, input.organizationId, input.propertyId, id, "submitted", `${input.visitorName} submitted a visitor request for ${input.visitDate}.`);
    return id;
  });
}

async function decideVisitor({ id, organizationId, decision, actorUserId, actorRole, reason, passCode, passIssuedAt }) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      "SELECT * FROM visitor_requests WHERE id = ? AND organization_id = ? FOR UPDATE",
      [id, organizationId]
    );
    const visitor = rows[0];
    if (!visitor) throw Object.assign(new Error("Visitor request not found."), { statusCode: 404 });
    if (visitor.status !== "pending") throw Object.assign(new Error("Only pending visitor requests can be decided."), { statusCode: 409 });
    if (decision === "approved") {
      await connection.execute(
        "UPDATE visitor_requests SET status='approved', approved_by_user_id=?, pass_code=?, pass_issued_at=?, updated_at=UTC_TIMESTAMP(3) WHERE id=?",
        [actorUserId, passCode, passIssuedAt, id]
      );
    } else {
      await connection.execute(
        "UPDATE visitor_requests SET status='rejected', approved_by_user_id=?, rejection_reason=?, updated_at=UTC_TIMESTAMP(3) WHERE id=?",
        [actorUserId, reason, id]
      );
    }
    await connection.execute(
      "INSERT INTO visitor_audit_logs (id,visitor_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, ?, ?, ?)",
      [randomUUID(),id,decision,actorUserId,actorRole,reason || `Visitor request ${decision}`]
    );
    const [residentRows] = await connection.execute("SELECT user_id FROM residents WHERE id = ?", [visitor.resident_id]);
    if (residentRows[0]?.user_id) {
      await connection.execute(
        "INSERT INTO visitor_notifications (id,organization_id,visitor_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, 'resident', ?, ?)",
        [randomUUID(),organizationId,id,residentRows[0].user_id,decision,decision === "approved" ? "Your visitor request was approved. A 4-digit visitor code is now available." : `Your visitor request was rejected. ${reason}`]
      );
    }
    await insertStaffVisitorNotifications(connection, organizationId, visitor.property_id, id, decision, `Visitor request ${decision}: ${visitor.visitor_name}.`);
    return visitor;
  });
}

async function verifyVisitorPass(passCode) {
  const [rows] = await pool.execute(
    `SELECT v.*, p.name AS property_name, r.full_name AS resident_name
     FROM visitor_requests v JOIN properties p ON p.id=v.property_id JOIN residents r ON r.id=v.resident_id
     WHERE v.pass_code=? LIMIT 1`,
    [passCode]
  );
  return visitorMap(rows[0]);
}

async function issueVisitorPass({ id, organizationId, passCode, passIssuedAt }) {
  const [result] = await pool.execute(
    "UPDATE visitor_requests SET pass_code=?, pass_issued_at=?, pass_used_at=NULL, updated_at=UTC_TIMESTAMP(3) WHERE id=? AND organization_id=? AND status='approved'",
    [passCode, passIssuedAt, id, organizationId]
  );
  if (!result.affectedRows) throw Object.assign(new Error("An approved visitor pass could not be issued."), { statusCode: 409 });
}

async function generateUniqueVisitorPassCode() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const passCode = String(randomInt(1000, 10000));
    const [rows] = await pool.execute(
      "SELECT id FROM visitor_requests WHERE pass_code=? LIMIT 1",
      [passCode]
    );
    if (!rows.length) return passCode;
  }
  throw Object.assign(new Error("A unique visitor code could not be generated. Try again."), { statusCode: 409 });
}

async function updateVisitorEntry({ id, organizationId, action, actorUserId, actorRole, details }) {
  return transaction(async connection => {
    const [rows] = await connection.execute("SELECT * FROM visitor_requests WHERE id=? AND organization_id=? FOR UPDATE", [id, organizationId]);
    const visitor = rows[0];
    if (!visitor) throw Object.assign(new Error("Visitor pass not found."), { statusCode: 404 });
    if (action === "check_in") {
      if (visitor.status !== "approved" || visitor.pass_used_at) throw Object.assign(new Error("This pass is not available for check-in."), { statusCode: 409 });
      await connection.execute("UPDATE visitor_requests SET status='checked_in', pass_used_at=UTC_TIMESTAMP(3), checked_in_at=UTC_TIMESTAMP(3), updated_at=UTC_TIMESTAMP(3) WHERE id=?", [id]);
    } else {
      if (visitor.status !== "checked_in") throw Object.assign(new Error("This visitor is not currently checked in."), { statusCode: 409 });
      await connection.execute("UPDATE visitor_requests SET status='checked_out', checked_out_at=UTC_TIMESTAMP(3), updated_at=UTC_TIMESTAMP(3) WHERE id=?", [id]);
    }
    await connection.execute(
      "INSERT INTO visitor_audit_logs (id,visitor_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, ?, ?, ?)",
      [randomUUID(),id,action,actorUserId,actorRole,details]
    );
    const [residentRows] = await connection.execute("SELECT user_id FROM residents WHERE id = ?", [visitor.resident_id]);
    if (residentRows[0]?.user_id) {
      await connection.execute(
        "INSERT INTO visitor_notifications (id,organization_id,visitor_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, 'resident', ?, ?)",
        [randomUUID(),organizationId,id,residentRows[0].user_id,action === "check_in" ? "arrived" : "checked_out",action === "check_in" ? `${visitor.visitor_name} has arrived and checked in.` : `${visitor.visitor_name} has checked out.`]
      );
    }
    await insertStaffVisitorNotifications(connection, organizationId, visitor.property_id, id, action, `${visitor.visitor_name} ${action === "check_in" ? "checked in" : "checked out"}.`);
    return visitor;
  });
}

async function listVisitorNotifications(userId) {
  const [rows] = await pool.execute(
    "SELECT * FROM visitor_notifications WHERE recipient_user_id=? ORDER BY created_at DESC LIMIT 50",
    [userId]
  );
  return rows.map(row => ({ id:row.id, visitorId:row.visitor_id, type:row.type, message:row.message, readAt:isoDateTime(row.read_at), createdAt:isoDateTime(row.created_at) }));
}

async function insertStaffVisitorNotifications(connection, organizationId, propertyId, visitorId, type, message) {
  const [staffRows] = await connection.execute(
    `SELECT DISTINCT staff.user_id FROM staff JOIN users ON users.id=staff.user_id
     JOIN staff_properties ON staff_properties.staff_id=staff.id
     WHERE staff_properties.property_id=? AND staff.active=TRUE AND users.status='active'`,
    [propertyId]
  );
  for (const staff of staffRows) {
    await connection.execute(
      "INSERT INTO visitor_notifications (id,organization_id,visitor_id,recipient_user_id,recipient_role,type,message) VALUES (?, ?, ?, ?, 'staff', ?, ?)",
      [randomUUID(),organizationId,visitorId,staff.user_id,type,message]
    );
  }
}

async function createOverdueVisitorNotifications(userId) {
  await pool.execute(
    `INSERT INTO visitor_notifications (id,organization_id,visitor_id,recipient_user_id,recipient_role,type,message)
     SELECT UUID(), v.organization_id, v.id, ?, 'staff', 'overdue',
            CONCAT(v.visitor_name,' is overdue and still checked in.')
     FROM visitor_requests v JOIN staff_properties sp ON sp.property_id=v.property_id
     JOIN staff ON staff.id=sp.staff_id JOIN users ON users.id=staff.user_id
     WHERE staff.user_id=? AND staff.active=TRUE AND users.status='active'
       AND v.status='checked_in'
       AND TIMESTAMP(v.visit_date,v.expected_time) + INTERVAL v.validity_minutes MINUTE < UTC_TIMESTAMP(3)
       AND NOT EXISTS (
         SELECT 1 FROM visitor_notifications n WHERE n.visitor_id=v.id AND n.recipient_user_id=? AND n.type='overdue'
       )`,
    [userId,userId,userId]
  );
}

async function listVisitorBlacklist(organizationId) {
  const [rows] = await pool.execute(
    "SELECT * FROM visitor_blacklist WHERE organization_id=? ORDER BY blacklisted_at DESC",
    [organizationId]
  );
  return rows.map(row => ({ id:row.id, visitorName:row.visitor_name, phone:row.phone, reason:row.reason, blacklistedAt:isoDateTime(row.blacklisted_at) }));
}

async function addVisitorBlacklist(input) {
  const id = randomUUID();
  await pool.execute(
    "INSERT INTO visitor_blacklist (id,organization_id,visitor_name,phone,reason,blacklisted_by_user_id) VALUES (?, ?, ?, ?, ?, ?)",
    [id,input.organizationId,input.visitorName,input.phone,input.reason,input.actorUserId]
  );
  return id;
}

async function getVisitorPolicy(propertyId) {
  const [rows] = await pool.execute("SELECT * FROM visitor_policies WHERE property_id=? LIMIT 1", [propertyId]);
  const row = rows[0];
  return row ? { propertyId, visitingStart:String(row.visiting_start).slice(0,5), visitingEnd:String(row.visiting_end).slice(0,5), maxDurationMinutes:row.max_duration_minutes, requirePhotoId:Boolean(row.require_photo_id), allowWalkIn:Boolean(row.allow_walk_in) }
    : { propertyId, visitingStart:"08:00", visitingEnd:"20:00", maxDurationMinutes:180, requirePhotoId:true, allowWalkIn:true };
}

async function saveVisitorPolicy(input) {
  await pool.execute(
    `INSERT INTO visitor_policies (property_id,visiting_start,visiting_end,max_duration_minutes,require_photo_id,allow_walk_in)
     VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE visiting_start=VALUES(visiting_start), visiting_end=VALUES(visiting_end),
     max_duration_minutes=VALUES(max_duration_minutes), require_photo_id=VALUES(require_photo_id), allow_walk_in=VALUES(allow_walk_in), updated_at=UTC_TIMESTAMP(3)`,
    [input.propertyId,input.visitingStart,input.visitingEnd,input.maxDurationMinutes,input.requirePhotoId,input.allowWalkIn]
  );
}

async function listVisitorAudit(visitorId, organizationId) {
  const [rows] = await pool.execute(
    `SELECT a.* FROM visitor_audit_logs a JOIN visitor_requests v ON v.id=a.visitor_id
     WHERE a.visitor_id=? AND v.organization_id=? ORDER BY a.created_at DESC`,
    [visitorId, organizationId]
  );
  return rows.map(row => ({ id:row.id, action:row.action, actorRole:row.actor_role, details:row.details, createdAt:isoDateTime(row.created_at) }));
}

async function listElectricityMeters({ organizationId, propertyId, roomId, status, meterType, staffPropertyIds = [] }) {
  const clauses = ["m.organization_id=?"];
  const params = [organizationId];
  if (propertyId) { clauses.push("m.property_id=?"); params.push(propertyId); }
  if (roomId) { clauses.push("m.room_id=?"); params.push(roomId); }
  if (status) { clauses.push("m.status=?"); params.push(status); }
  if (meterType) { clauses.push("m.meter_type=?"); params.push(meterType); }
  if (staffPropertyIds.length) { clauses.push(`m.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT m.*,p.name AS property_name,pr.room_label,
      (SELECT COUNT(*) FROM electricity_meter_readings r WHERE r.meter_id=m.id) AS reading_count
     FROM electricity_meters m JOIN properties p ON p.id=m.property_id
     LEFT JOIN property_rooms pr ON pr.id=m.room_id
     WHERE ${clauses.join(" AND ")} ORDER BY p.name,pr.room_label,m.meter_name`,
    params
  );
  return rows.map(row => ({ id:row.id,propertyId:row.property_id,propertyName:row.property_name,roomId:row.room_id,roomName:row.room_label,
    meterName:row.meter_name,serialNumber:row.serial_number,meterType:row.meter_type,status:row.status,
    installationDate:String(row.installation_date).slice(0,10),initialReading:Number(row.initial_reading),
    meterFactor:Number(row.meter_factor),currentReading:Number(row.current_reading),retiredAt:isoDateTime(row.retired_at),
    replacementMeterId:row.replacement_meter_id,readingCount:Number(row.reading_count),createdAt:isoDateTime(row.created_at) }));
}

async function createElectricityMeter(input) {
  return transaction(async connection => {
    const id = randomUUID();
    await connection.execute(
      `INSERT INTO electricity_meters
       (id,organization_id,property_id,room_id,meter_name,serial_number,meter_type,status,installation_date,initial_reading,meter_factor,current_reading,retired_at,created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id,input.organizationId,input.propertyId,input.roomId || null,input.meterName,input.serialNumber,input.meterType,input.status,input.installationDate,input.initialReading,input.meterFactor,input.initialReading,input.status==="retired"?input.installationDate:null,input.createdBy]
    );
    await connection.execute(
      "INSERT INTO electricity_meter_audit (id,meter_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'meter_installed', ?, ?, ?)",
      [randomUUID(),id,input.createdBy,input.actorRole,`Meter ${input.meterName} installed`]
    );
    return id;
  });
}

async function createElectricityReading(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute("SELECT * FROM electricity_meters WHERE id=? AND organization_id=? FOR UPDATE", [input.meterId,input.organizationId]);
    const meter = rows[0];
    if (!meter) throw Object.assign(new Error("Meter not found."), { statusCode:404 });
    const previous = Number(meter.current_reading);
    const current = Number(input.currentReading);
    if (current < previous && !input.verificationConfirmed) throw Object.assign(new Error("Current reading cannot be lower than the previous reading without verification."), { statusCode:400 });
    const factor = Number(input.meterFactor || meter.meter_factor);
    const consumption = current < previous ? 0 : (current - previous) * factor;
    await connection.execute(
      "INSERT INTO electricity_meter_readings (id,meter_id,previous_reading,current_reading,meter_factor,consumption,reading_date,recorded_by,proof_path,proof_mime,proof_original_name,verification_status,suspicious,abnormal_reason,submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))",
      [randomUUID(),input.meterId,previous,current,factor,consumption,input.readingDate,input.recordedBy,input.proofPath || null,input.proofMime || null,input.proofOriginalName || null,input.verificationStatus || "pending",input.suspicious ? 1 : 0,input.abnormalReason || ""]
    );
    await connection.execute("UPDATE electricity_meters SET current_reading=?, meter_factor=?, updated_at=UTC_TIMESTAMP(3) WHERE id=?", [current,factor,input.meterId]);
    await connection.execute(
      "INSERT INTO electricity_meter_audit (id,meter_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'reading_updated', ?, ?, ?)",
      [randomUUID(),input.meterId,input.recordedBy,input.actorRole,`Reading updated to ${current} with factor ${factor}`]
    );
    return { previousReading:previous,currentReading:current,meterFactor:factor,consumption };
  });
}

async function replaceElectricityMeter(input) {
  return transaction(async connection => {
    const [oldRows] = await connection.execute("SELECT * FROM electricity_meters WHERE id=? AND organization_id=? FOR UPDATE", [input.oldMeterId,input.organizationId]);
    if (!oldRows[0]) throw Object.assign(new Error("Existing meter not found."), { statusCode:404 });
    const newId = randomUUID();
    await connection.execute(
      `INSERT INTO electricity_meters
       (id,organization_id,property_id,room_id,meter_name,serial_number,meter_type,status,installation_date,initial_reading,meter_factor,current_reading,created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      [newId,input.organizationId,oldRows[0].property_id,oldRows[0].room_id,input.meterName,input.serialNumber,oldRows[0].meter_type,input.effectiveDate,input.initialReading,input.meterFactor,input.initialReading,input.createdBy]
    );
    await connection.execute(
      "UPDATE electricity_meters SET status='retired', retired_at=?, replacement_meter_id=? WHERE id=?",
      [input.effectiveDate,newId,input.oldMeterId]
    );
    await connection.execute(
      "INSERT INTO electricity_meter_audit (id,meter_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'meter_replaced', ?, ?, ?)",
      [randomUUID(),input.oldMeterId,input.createdBy,input.actorRole,`Replaced by meter ${input.meterName} effective ${input.effectiveDate}`]
    );
    return newId;
  });
}

async function createElectricityTariff(input) {
  return transaction(async connection => {
    const id = randomUUID();
    await connection.execute(
      `INSERT INTO electricity_tariffs
       (id,organization_id,property_id,tariff_name,tariff_type,flat_rate,fixed_charge,additional_charge,effective_from,effective_to,status,created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      [id,input.organizationId,input.propertyId,input.tariffName,input.tariffType,input.flatRate,input.fixedCharge,input.additionalCharge,input.effectiveFrom,input.effectiveTo || null,input.createdBy]
    );
    for (const [index,slab] of input.slabs.entries()) {
      await connection.execute(
        "INSERT INTO electricity_tariff_slabs (id,tariff_id,slab_from,slab_to,rate,sort_order) VALUES (?, ?, ?, ?, ?, ?)",
        [randomUUID(),id,slab.from,slab.to || null,slab.rate,index]
      );
    }
    await connection.execute(
      "INSERT INTO electricity_meter_audit (id,tariff_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'tariff_created', ?, ?, ?)",
      [randomUUID(),id,input.createdBy,input.actorRole,`Tariff ${input.tariffName} created`]
    );
    return id;
  });
}

async function listElectricityTariffs(organizationId, propertyId) {
  const clauses = ["t.organization_id=?"];
  const params = [organizationId];
  if (propertyId) { clauses.push("t.property_id=?"); params.push(propertyId); }
  const [rows] = await pool.execute(
    `SELECT t.*,p.name AS property_name FROM electricity_tariffs t JOIN properties p ON p.id=t.property_id
     WHERE ${clauses.join(" AND ")} ORDER BY t.effective_from DESC`,
    params
  );
  const [slabRows] = await pool.execute("SELECT * FROM electricity_tariff_slabs ORDER BY tariff_id,sort_order");
  const slabsByTariff = new Map();
  for (const row of slabRows) {
    if (!slabsByTariff.has(row.tariff_id)) slabsByTariff.set(row.tariff_id, []);
    slabsByTariff.get(row.tariff_id).push({ from:Number(row.slab_from),to:row.slab_to === null ? null:Number(row.slab_to),rate:Number(row.rate) });
  }
  return rows.map(row => ({ id:row.id,propertyId:row.property_id,propertyName:row.property_name,tariffName:row.tariff_name,
    tariffType:row.tariff_type,flatRate:Number(row.flat_rate),fixedCharge:Number(row.fixed_charge),additionalCharge:Number(row.additional_charge),
    effectiveFrom:String(row.effective_from).slice(0,10),effectiveTo:row.effective_to ? String(row.effective_to).slice(0,10) : null,
    status:row.status,slabs:slabsByTariff.get(row.id) || [] }));
}

async function createElectricityAllocation(input) {
  const id = randomUUID();
  await pool.execute(
    `INSERT INTO electricity_meter_allocations
     (id,meter_id,stay_id,resident_id,allocation_type,percentage,custom_amount,effective_from,effective_to,created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id,input.meterId,input.stayId,input.residentId,input.allocationType,input.percentage || null,input.customAmount || null,input.effectiveFrom,input.effectiveTo || null,input.createdBy]
  );
  return id;
}

async function listElectricityAllocations(meterId) {
  const [rows] = await pool.execute(
    `SELECT a.*,r.full_name AS resident_name,s.room FROM electricity_meter_allocations a
     JOIN residents r ON r.id=a.resident_id JOIN stays s ON s.id=a.stay_id
     WHERE a.meter_id=? ORDER BY a.effective_from DESC`,
    [meterId]
  );
  return rows.map(row => ({ id:row.id,meterId:row.meter_id,stayId:row.stay_id,residentId:row.resident_id,residentName:row.resident_name,
    room:row.room,allocationType:row.allocation_type,percentage:row.percentage === null ? null:Number(row.percentage),
    customAmount:row.custom_amount === null ? null:Number(row.custom_amount),effectiveFrom:String(row.effective_from).slice(0,10),
    effectiveTo:row.effective_to ? String(row.effective_to).slice(0,10) : null }));
}

async function createElectricityBillingSnapshot(input) {
  const id = randomUUID();
  await pool.execute(
    `INSERT INTO electricity_billing_snapshots
     (id,organization_id,property_id,meter_id,stay_id,resident_id,tariff_id,billing_period,previous_reading,current_reading,meter_factor,consumption,allocation_type,allocation_percentage,tariff_snapshot,fixed_charge,additional_charge,charge_amount,bill_version_key,bill_status,due_date,outstanding_amount,created_by,source_correction_id,recalculation_of_bill_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id,input.organizationId,input.propertyId,input.meterId,input.stayId,input.residentId,input.tariffId,input.billingPeriod,
     input.previousReading,input.currentReading,input.meterFactor,input.consumption,input.allocationType,input.allocationPercentage || null,
     JSON.stringify(input.tariffSnapshot),input.fixedCharge,input.additionalCharge,input.chargeAmount,input.billVersionKey || "original",
     input.billStatus || "due",input.dueDate || null,input.chargeAmount,input.createdBy || null,input.sourceCorrectionId || null,input.recalculationOfBillId || null]
  );
  return id;
}

async function listElectricityBills({ organizationId, propertyId, roomId, residentId, period, status, staffPropertyIds = [] }) {
  const clauses = ["b.organization_id=?"];
  const params = [organizationId];
  if (propertyId) { clauses.push("b.property_id=?"); params.push(propertyId); }
  if (roomId) { clauses.push("m.room_id=?"); params.push(roomId); }
  if (residentId) { clauses.push("b.resident_id=?"); params.push(residentId); }
  if (period) { clauses.push("b.billing_period=?"); params.push(period); }
  if (status) { clauses.push("b.bill_status=?"); params.push(status); }
  if (staffPropertyIds.length) { clauses.push(`b.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT b.*,m.meter_name,m.serial_number,m.room_id,pr.room_label,p.name AS property_name,
       r.full_name AS resident_name,s.room AS stay_room
     FROM electricity_billing_snapshots b JOIN electricity_meters m ON m.id=b.meter_id
     JOIN properties p ON p.id=b.property_id LEFT JOIN property_rooms pr ON pr.id=m.room_id
     JOIN residents r ON r.id=b.resident_id JOIN stays s ON s.id=b.stay_id
     WHERE ${clauses.join(" AND ")} ORDER BY b.billing_period DESC,b.created_at DESC`,
    params
  );
  return rows.map(row => ({
    id:row.id,organizationId:row.organization_id,propertyId:row.property_id,propertyName:row.property_name,
    meterId:row.meter_id,meterName:row.meter_name,serialNumber:row.serial_number,roomId:row.room_id,
    roomName:row.room_label || row.stay_room,stayId:row.stay_id,residentId:row.resident_id,
    residentName:row.resident_name,billingPeriod:String(row.billing_period).slice(0,10),
    previousReading:Number(row.previous_reading),currentReading:Number(row.current_reading),
    meterFactor:Number(row.meter_factor),consumption:Number(row.consumption),allocationType:row.allocation_type,
    allocationPercentage:row.allocation_percentage === null ? null:Number(row.allocation_percentage),
    tariffSnapshot:typeof row.tariff_snapshot==="string"?JSON.parse(row.tariff_snapshot):row.tariff_snapshot,
    fixedCharge:Number(row.fixed_charge),additionalCharge:Number(row.additional_charge),
    chargeAmount:Number(row.charge_amount),billStatus:row.bill_status,dueDate:row.due_date ? String(row.due_date).slice(0,10) : null,
    paidAmount:Number(row.paid_amount),outstandingAmount:Number(row.outstanding_amount),
    paymentReference:row.payment_reference,paymentDate:row.payment_date ? String(row.payment_date).slice(0,10) : null,
    disputeReason:row.dispute_reason,disputedAt:isoDateTime(row.disputed_at),billVersionKey:row.bill_version_key,
    sourceCorrectionId:row.source_correction_id,recalculationOfBillId:row.recalculation_of_bill_id,
    createdAt:isoDateTime(row.created_at)
  }));
}

async function updateElectricityBill(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute("SELECT * FROM electricity_billing_snapshots WHERE id=? AND organization_id=? FOR UPDATE", [input.billId,input.organizationId]);
    if (!rows[0]) throw Object.assign(new Error("Electricity bill not found."), { statusCode:404 });
    const bill = rows[0];
    const nextStatus = input.status || bill.bill_status;
    const paidAmount = input.paidAmount === undefined ? Number(bill.paid_amount) : Number(input.paidAmount);
    const outstanding = Math.max(0, Number(bill.charge_amount) - paidAmount);
    await connection.execute(
      `UPDATE electricity_billing_snapshots SET bill_status=?, due_date=?, paid_amount=?, outstanding_amount=?,
       payment_reference=?, payment_date=?, updated_at=UTC_TIMESTAMP(3) WHERE id=?`,
      [nextStatus,input.dueDate || bill.due_date,paidAmount,outstanding,input.paymentReference || bill.payment_reference,input.paymentDate || bill.payment_date,input.billId]
    );
    await connection.execute(
      "INSERT INTO electricity_bill_audit (id,bill_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, ?, ?, ?)",
      [randomUUID(),input.billId,input.action || "bill_status_updated",input.actorUserId,input.actorRole,input.details || `Bill status changed to ${nextStatus}`]
    );
  });
}

async function disputeElectricityBill(input) {
  await pool.execute(
    "UPDATE electricity_billing_snapshots SET bill_status='disputed', dispute_reason=?, disputed_by=?, disputed_at=UTC_TIMESTAMP(3), updated_at=UTC_TIMESTAMP(3) WHERE id=? AND organization_id=? AND resident_id=?",
    [input.reason,input.actorUserId,input.billId,input.organizationId,input.residentId]
  );
  await pool.execute(
    "INSERT INTO electricity_bill_audit (id,bill_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'bill_disputed', ?, ?, ?)",
    [randomUUID(),input.billId,input.actorUserId,input.actorRole,input.reason]
  );
}

async function createElectricityDispute(input) {
  return transaction(async connection => {
    const [billRows] = await connection.execute(
      "SELECT id,organization_id,resident_id,charge_amount,bill_status FROM electricity_billing_snapshots WHERE id=? AND organization_id=? AND resident_id=? FOR UPDATE",
      [input.billId,input.organizationId,input.residentId]
    );
    if (!billRows[0]) throw Object.assign(new Error("Electricity bill not found or outside your access."), { statusCode:404 });
    const id=randomUUID();
    await connection.execute(
      `INSERT INTO electricity_disputes
       (id,organization_id,bill_id,resident_id,submitted_by,category,description,status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [id,input.organizationId,input.billId,input.residentId,input.submittedBy,input.category,input.description]
    );
    for(const evidence of input.evidence || []) {
      await connection.execute(
        "INSERT INTO electricity_dispute_evidence (id,dispute_id,original_name,stored_path,mime_type,file_size,uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [randomUUID(),id,evidence.originalName,evidence.storedPath,evidence.mimeType,evidence.fileSize,input.submittedBy]
      );
    }
    await connection.execute(
      "INSERT INTO electricity_dispute_history (id,dispute_id,actor_user_id,actor_role,action,details) VALUES (?, ?, ?, ?, 'submitted', ?)",
      [randomUUID(),id,input.submittedBy,input.actorRole,input.description]
    );
    await connection.execute(
      "UPDATE electricity_billing_snapshots SET bill_status='disputed', dispute_reason=?, disputed_by=?, disputed_at=UTC_TIMESTAMP(3), updated_at=UTC_TIMESTAMP(3) WHERE id=?",
      [input.description,input.submittedBy,input.billId]
    );
    const [owners]=await connection.execute("SELECT id FROM users WHERE organization_id=? AND role='owner' AND status='active'",[input.organizationId]);
    for(const owner of owners) await connection.execute(
      "INSERT INTO electricity_notifications (id,organization_id,recipient_user_id,recipient_role,type,message,bill_id,dispute_id) VALUES (?, ?, ?, 'owner', 'dispute_submitted', ?, ?, ?)",
      [randomUUID(),input.organizationId,owner.id,`New electricity dispute submitted for bill ${input.billId}.`,input.billId,id]
    );
    return id;
  });
}

async function listElectricityDisputes({ organizationId, residentId, staffId, propertyId, status, staffPropertyIds=[] }) {
  const clauses=["d.organization_id=?"], params=[organizationId];
  if(residentId){clauses.push("d.resident_id=?");params.push(residentId);}
  if(staffId){clauses.push("d.assigned_staff_id=?");params.push(staffId);}
  if(status){clauses.push("d.status=?");params.push(status);}
  if(propertyId){clauses.push("b.property_id=?");params.push(propertyId);}
  if(staffPropertyIds.length){clauses.push(`b.property_id IN ${sqlIn(staffPropertyIds)}`);params.push(...staffPropertyIds);}
  const [rows]=await pool.execute(
    `SELECT d.*,b.property_id,b.billing_period,b.charge_amount,b.resident_id AS bill_resident_id,
      r.full_name AS resident_name,p.name AS property_name,u.full_name AS submitted_by_name,
      s.name AS assigned_staff_name
     FROM electricity_disputes d JOIN electricity_billing_snapshots b ON b.id=d.bill_id
     JOIN residents r ON r.id=d.resident_id JOIN properties p ON p.id=b.property_id
     JOIN users u ON u.id=d.submitted_by LEFT JOIN staff s ON s.id=d.assigned_staff_id
     WHERE ${clauses.join(" AND ")} ORDER BY d.submitted_at DESC`,
    params
  );
  const ids=rows.map(r=>r.id);
  let evidence=[],responses=[],history=[];
  if(ids.length){
    const inIds=sqlIn(ids); const idParams=ids;
    const [e]=await pool.execute(`SELECT * FROM electricity_dispute_evidence WHERE dispute_id IN ${inIds} ORDER BY uploaded_at`,idParams); evidence=e;
    const [q]=await pool.execute(`SELECT q.*,u.full_name AS responder_name FROM electricity_dispute_responses q JOIN users u ON u.id=q.responder_user_id WHERE q.dispute_id IN ${inIds} ORDER BY q.created_at`,idParams); responses=q;
    const [h]=await pool.execute(`SELECT h.*,u.full_name AS actor_name FROM electricity_dispute_history h LEFT JOIN users u ON u.id=h.actor_user_id WHERE h.dispute_id IN ${inIds} ORDER BY h.created_at`,idParams); history=h;
  }
  const evidenceBy=new Map(),responseBy=new Map(),historyBy=new Map();
  evidence.forEach(e=>{if(!evidenceBy.has(e.dispute_id))evidenceBy.set(e.dispute_id,[]);evidenceBy.get(e.dispute_id).push({id:e.id,originalName:e.original_name,storedPath:e.stored_path,mimeType:e.mime_type,fileSize:e.file_size,uploadedAt:isoDateTime(e.uploaded_at)});});
  responses.forEach(q=>{if(!responseBy.has(q.dispute_id))responseBy.set(q.dispute_id,[]);responseBy.get(q.dispute_id).push({id:q.id,responderRole:q.responder_role,responderName:q.responder_name,comment:q.comment,createdAt:isoDateTime(q.created_at)});});
  history.forEach(h=>{if(!historyBy.has(h.dispute_id))historyBy.set(h.dispute_id,[]);historyBy.get(h.dispute_id).push({id:h.id,actorRole:h.actor_role,actorName:h.actor_name,action:h.action,details:h.details,createdAt:isoDateTime(h.created_at)});});
  return rows.map(row=>({id:row.id,billId:row.bill_id,organizationId:row.organization_id,residentId:row.resident_id,residentName:row.resident_name,
    propertyId:row.property_id,propertyName:row.property_name,billingPeriod:String(row.billing_period).slice(0,10),originalAmount:Number(row.charge_amount),
    category:row.category,description:row.description,status:row.status,assignedStaffId:row.assigned_staff_id,assignedStaffName:row.assigned_staff_name,
    assignedAt:isoDateTime(row.assigned_at),reviewedBy:row.reviewed_by,reviewedAt:isoDateTime(row.reviewed_at),
    resolutionReason:row.resolution_reason,revisedAmount:row.revised_amount===null?null:Number(row.revised_amount),adjustmentAmount:Number(row.adjustment_amount),
    revisedBillId:row.revised_bill_id,resolvedAt:isoDateTime(row.resolved_at),submittedAt:isoDateTime(row.submitted_at),
    submittedByName:row.submitted_by_name,evidence:evidenceBy.get(row.id)||[],responses:responseBy.get(row.id)||[],history:historyBy.get(row.id)||[]}));
}

async function assignElectricityDispute(input) {
  return transaction(async connection=>{
    const [rows]=await connection.execute("SELECT * FROM electricity_disputes WHERE id=? AND organization_id=? FOR UPDATE",[input.disputeId,input.organizationId]);
    if(!rows[0])throw Object.assign(new Error("Dispute not found."),{statusCode:404});
    await connection.execute("UPDATE electricity_disputes SET assigned_staff_id=?,assigned_by=?,assigned_at=UTC_TIMESTAMP(3),status=IF(status='pending','under_review',status),updated_at=UTC_TIMESTAMP(3) WHERE id=?",[input.staffId,input.assignedBy,input.disputeId]);
    await connection.execute("INSERT INTO electricity_dispute_history (id,dispute_id,actor_user_id,actor_role,action,details) VALUES (?, ?, ?, ?, 'assigned', ?)",[randomUUID(),input.disputeId,input.assignedBy,input.actorRole,`Assigned to staff ${input.staffId}`]);
    const [staffRows]=await connection.execute("SELECT user_id FROM staff WHERE id=? AND active=TRUE",[input.staffId]);
    if(staffRows[0]?.user_id)await connection.execute("INSERT INTO electricity_notifications (id,organization_id,recipient_user_id,recipient_role,type,message,dispute_id) VALUES (?, ?, ?, 'staff', 'dispute_assigned', ?, ?)",[randomUUID(),input.organizationId,staffRows[0].user_id,`Electricity dispute ${input.disputeId} assigned to you.`,input.disputeId]);
    return true;
  });
}

async function respondElectricityDispute(input) {
  await pool.execute("INSERT INTO electricity_dispute_responses (id,dispute_id,responder_user_id,responder_role,comment) VALUES (?, ?, ?, ?, ?)",[randomUUID(),input.disputeId,input.responderUserId,input.actorRole,input.comment]);
  await pool.execute("INSERT INTO electricity_dispute_history (id,dispute_id,actor_user_id,actor_role,action,details) VALUES (?, ?, ?, ?, 'response_added', ?)",[randomUUID(),input.disputeId,input.responderUserId,input.actorRole,input.comment]);
  await pool.execute("UPDATE electricity_disputes SET status=IF(status='pending','under_review',status),updated_at=UTC_TIMESTAMP(3) WHERE id=? AND organization_id=?",[input.disputeId,input.organizationId]);
  const [d]=await pool.execute("SELECT submitted_by FROM electricity_disputes WHERE id=? AND organization_id=?",[input.disputeId,input.organizationId]);
  if(d[0])await pool.execute("INSERT INTO electricity_notifications (id,organization_id,recipient_user_id,recipient_role,type,message,dispute_id) VALUES (?, ?, ?, 'resident', 'dispute_response', ?, ?)",[randomUUID(),input.organizationId,d[0].submitted_by,`A new response was added to electricity dispute ${input.disputeId}.`,input.disputeId]);
}

async function resolveElectricityDispute(input) {
  return transaction(async connection=>{
    const [rows]=await connection.execute(
      `SELECT d.*,b.* FROM electricity_disputes d JOIN electricity_billing_snapshots b ON b.id=d.bill_id
       WHERE d.id=? AND d.organization_id=? FOR UPDATE`,
      [input.disputeId,input.organizationId]
    );
    const dispute=rows[0]; if(!dispute)throw Object.assign(new Error("Dispute not found."),{statusCode:404});
    if(["approved","rejected","partially_approved"].includes(dispute.status))throw Object.assign(new Error("Dispute already resolved."),{statusCode:409});
    let revisedBillId=null,adjustment=0;
    if(input.status==="approved"||input.status==="partially_approved"){
      const revised=Number(input.revisedAmount);
      if(!Number.isFinite(revised)||revised<0)throw Object.assign(new Error("A valid revised amount is required."),{statusCode:400});
      revisedBillId=randomUUID(); adjustment=Math.max(0,Number(dispute.charge_amount)-revised);
      const version=`dispute-${input.disputeId}`;
      await connection.execute(
        `INSERT INTO electricity_billing_snapshots
         (id,organization_id,property_id,meter_id,stay_id,resident_id,tariff_id,billing_period,previous_reading,current_reading,meter_factor,consumption,allocation_type,allocation_percentage,tariff_snapshot,fixed_charge,additional_charge,charge_amount,bill_version_key,bill_status,due_date,paid_amount,outstanding_amount,payment_reference,payment_date,created_by,recalculation_of_bill_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
        [revisedBillId,dispute.organization_id,dispute.property_id,dispute.meter_id,dispute.stay_id,dispute.resident_id,dispute.tariff_id,dispute.billing_period,
         dispute.previous_reading,dispute.current_reading,dispute.meter_factor,dispute.consumption,dispute.allocation_type,dispute.allocation_percentage,
         dispute.tariff_snapshot,dispute.fixed_charge,dispute.additional_charge,revised,version,dispute.bill_status==="disputed"?"due":dispute.bill_status,dispute.due_date,
         dispute.paid_amount,Math.max(0,revised-Number(dispute.paid_amount)),dispute.payment_reference,dispute.payment_date,input.reviewedBy,dispute.bill_id]
      );
      await connection.execute(
        "INSERT INTO electricity_billing_adjustments (id,organization_id,dispute_id,original_bill_id,revised_bill_id,original_amount,revised_amount,adjustment_amount,resolution_status,reason,created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [randomUUID(),input.organizationId,input.disputeId,dispute.bill_id,revisedBillId,dispute.charge_amount,revised,adjustment,input.status,input.reason,input.reviewedBy]
      );
    }

    await connection.execute(
      `UPDATE electricity_disputes SET status=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP(3),resolution_reason=?,revised_amount=?,adjustment_amount=?,revised_bill_id=?,resolved_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3) WHERE id=?`,
      [input.status,input.reviewedBy,input.reason,input.status==="rejected"?null:input.revisedAmount,adjustment,revisedBillId,input.disputeId]
    );
    await connection.execute("INSERT INTO electricity_dispute_history (id,dispute_id,actor_user_id,actor_role,action,details) VALUES (?, ?, ?, ?, 'resolved', ?)",[randomUUID(),input.disputeId,input.reviewedBy,input.actorRole,input.reason]);
    await connection.execute("INSERT INTO electricity_notifications (id,organization_id,recipient_user_id,recipient_role,type,message,dispute_id,bill_id) VALUES (?, ?, ?, 'resident', 'dispute_resolved', ?, ?, ?)",[randomUUID(),input.organizationId,dispute.submitted_by,`Electricity dispute ${input.disputeId} resolved: ${input.status}.`,input.disputeId,dispute.bill_id]);
    if(revisedBillId)await connection.execute("INSERT INTO electricity_notifications (id,organization_id,recipient_user_id,recipient_role,type,message,bill_id,dispute_id) VALUES (?, ?, ?, 'resident', 'revised_bill_available', ?, ?, ?)",[randomUUID(),input.organizationId,dispute.submitted_by,`A revised electricity bill is available for dispute ${input.disputeId}.`,revisedBillId,input.disputeId]);
    return { revisedBillId,adjustmentAmount:adjustment };
  });
}

async function createElectricityBillNotification(input) {
  const [resident]=await pool.execute("SELECT user_id FROM residents WHERE id=?",[input.residentId]);
  if(!resident[0]?.user_id)return;
  await pool.execute(
    "INSERT INTO electricity_notifications (id,organization_id,recipient_user_id,recipient_role,type,message,bill_id) VALUES (?, ?, ?, 'resident', 'bill_generated', ?, ?)",
    [randomUUID(),input.organizationId,resident[0].user_id,input.message,input.billId]
  );
}

async function listElectricityNotifications({ userId, organizationId }) {
  const [rows]=await pool.execute("SELECT * FROM electricity_notifications WHERE recipient_user_id=? AND organization_id=? ORDER BY created_at DESC LIMIT 50",[userId,organizationId]);
  return rows.map(r=>({id:r.id,type:r.type,message:r.message,billId:r.bill_id,disputeId:r.dispute_id,readAt:isoDateTime(r.read_at),createdAt:isoDateTime(r.created_at)}));
}

async function createElectricityBillCorrection(input) {
  const [billRows] = await pool.execute("SELECT charge_amount FROM electricity_billing_snapshots WHERE id=? AND organization_id=? LIMIT 1", [input.originalBillId,input.organizationId]);
  if (!billRows[0]) throw Object.assign(new Error("Original bill not found."), { statusCode:404 });
  const id = randomUUID();
  await pool.execute(
    `INSERT INTO electricity_bill_corrections
     (id,organization_id,original_bill_id,original_amount,corrected_amount,reason,requested_by,status,affected_meter_reading_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [id,input.organizationId,input.originalBillId,billRows[0].charge_amount,input.correctedAmount,input.reason,input.requestedBy,input.affectedReadingId || null]
  );
  await pool.execute(
    "INSERT INTO electricity_bill_audit (id,bill_id,correction_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'bill_correction_requested', ?, ?, ?)",
    [randomUUID(),input.originalBillId,id,input.requestedBy,input.actorRole,input.reason]
  );
  return id;
}

async function listElectricityBillCorrections({ organizationId, status, staffPropertyIds = [] }) {
  const clauses = ["c.organization_id=?"];
  const params = [organizationId];
  if (status) { clauses.push("c.status=?"); params.push(status); }
  if (staffPropertyIds.length) { clauses.push(`b.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT c.*,b.property_id,b.billing_period,b.resident_id,r.full_name AS resident_name,p.name AS property_name,u.full_name AS requested_by_name
     FROM electricity_bill_corrections c JOIN electricity_billing_snapshots b ON b.id=c.original_bill_id
     JOIN residents r ON r.id=b.resident_id JOIN properties p ON p.id=b.property_id JOIN users u ON u.id=c.requested_by
     WHERE ${clauses.join(" AND ")} ORDER BY c.requested_at DESC`,
    params
  );
  return rows.map(row => ({ id:row.id,originalBillId:row.original_bill_id,correctedBillId:row.corrected_bill_id,
    originalAmount:Number(row.original_amount),correctedAmount:Number(row.corrected_amount),reason:row.reason,
    requestedByName:row.requested_by_name,requestedAt:isoDateTime(row.requested_at),status:row.status,
    reviewedAt:isoDateTime(row.reviewed_at),reviewReason:row.review_reason,propertyId:row.property_id,
    propertyName:row.property_name,residentId:row.resident_id,residentName:row.resident_name,
    billingPeriod:String(row.billing_period).slice(0,10),affectedReadingId:row.affected_meter_reading_id }));
}

async function approveElectricityBillCorrection(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT c.*,b.* FROM electricity_bill_corrections c JOIN electricity_billing_snapshots b ON b.id=c.original_bill_id
       WHERE c.id=? AND c.organization_id=? AND c.status='pending' FOR UPDATE`,
      [input.correctionId,input.organizationId]
    );
    const row = rows[0];
    if (!row) throw Object.assign(new Error("Bill correction not found or already reviewed."), { statusCode:409 });
    const newId = randomUUID();
    const versionKey = `correction-${input.correctionId}`;
    await connection.execute(
      `INSERT INTO electricity_billing_snapshots
       (id,organization_id,property_id,meter_id,stay_id,resident_id,tariff_id,billing_period,previous_reading,current_reading,meter_factor,consumption,allocation_type,allocation_percentage,tariff_snapshot,fixed_charge,additional_charge,charge_amount,bill_version_key,bill_status,due_date,outstanding_amount,created_by,source_correction_id,recalculation_of_bill_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId,row.organization_id,row.property_id,row.meter_id,row.stay_id,row.resident_id,row.tariff_id,row.billing_period,row.previous_reading,
       row.current_reading,row.meter_factor,row.consumption,row.allocation_type,row.allocation_percentage,row.tariff_snapshot,row.fixed_charge,
       row.additional_charge,row.corrected_amount,versionKey,row.bill_status,row.due_date,row.corrected_amount,input.reviewedBy,input.correctionId,row.original_bill_id]
    );
    await connection.execute(
      "UPDATE electricity_bill_corrections SET status='approved', corrected_bill_id=?, reviewed_by=?, reviewed_at=UTC_TIMESTAMP(3), review_reason=? WHERE id=?",
      [newId,input.reviewedBy,input.reviewReason,input.correctionId]
    );
    await connection.execute(
      "INSERT INTO electricity_bill_audit (id,bill_id,correction_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'bill_correction_approved', ?, ?, ?)",
      [randomUUID(),row.original_bill_id,input.correctionId,input.reviewedBy,input.actorRole,input.reviewReason || "Bill correction approved"]
    );
    return { correctedBillId:newId };
  });
}

async function rejectElectricityBillCorrection(input) {
  await pool.execute(
    "UPDATE electricity_bill_corrections SET status='rejected', reviewed_by=?, reviewed_at=UTC_TIMESTAMP(3), review_reason=? WHERE id=? AND organization_id=? AND status='pending'",
    [input.reviewedBy,input.reviewReason,input.correctionId,input.organizationId]
  );
  await pool.execute(
    "INSERT INTO electricity_bill_audit (id,bill_id,correction_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'bill_correction_rejected', ?, ?, ?)",
    [randomUUID(),null,input.correctionId,input.reviewedBy,input.actorRole,input.reviewReason]
  );
}

async function listElectricityReadings(meterId) {
  const [rows] = await pool.execute(
    "SELECT * FROM electricity_meter_readings WHERE meter_id=? ORDER BY reading_date DESC, created_at DESC",
    [meterId]
  );
  return rows.map(row => ({ id:row.id,meterId:row.meter_id,previousReading:Number(row.previous_reading),
    currentReading:Number(row.current_reading),meterFactor:Number(row.meter_factor),consumption:Number(row.consumption),
    readingDate:String(row.reading_date).slice(0,10),createdAt:isoDateTime(row.created_at),
    submittedAt:isoDateTime(row.submitted_at),proofPath:row.proof_path,proofMime:row.proof_mime,
    proofOriginalName:row.proof_original_name,verificationStatus:row.verification_status,
    suspicious:Boolean(row.suspicious),abnormalReason:row.abnormal_reason,recordedBy:row.recorded_by }));
}

async function getElectricityReading(readingId, organizationId) {
  const [rows] = await pool.execute(
    `SELECT r.*,m.organization_id,m.property_id,m.room_id,p.name AS property_name,pr.room_label
     FROM electricity_meter_readings r JOIN electricity_meters m ON m.id=r.meter_id
     JOIN properties p ON p.id=m.property_id LEFT JOIN property_rooms pr ON pr.id=m.room_id
     WHERE r.id=? AND m.organization_id=? LIMIT 1`,
    [readingId,organizationId]
  );
  const row = rows[0];
  if (!row) return null;
  return { id:row.id,meterId:row.meter_id,organizationId:row.organization_id,propertyId:row.property_id,
    propertyName:row.property_name,roomId:row.room_id,roomName:row.room_label,
    previousReading:Number(row.previous_reading),currentReading:Number(row.current_reading),
    meterFactor:Number(row.meter_factor),consumption:Number(row.consumption),readingDate:String(row.reading_date).slice(0,10),
    recordedBy:row.recorded_by,submittedAt:isoDateTime(row.submitted_at),proofPath:row.proof_path,
    proofMime:row.proof_mime,proofOriginalName:row.proof_original_name,
    verificationStatus:row.verification_status,suspicious:Boolean(row.suspicious),abnormalReason:row.abnormal_reason };
}

async function verifyElectricityReading(input) {
  await pool.execute(
    "UPDATE electricity_meter_readings SET verification_status=?, abnormal_reason=?, verified_by=?, verified_at=UTC_TIMESTAMP(3) WHERE id=?",
    [input.status,input.reason,input.verifiedBy,input.readingId]
  );
  await pool.execute(
    "INSERT INTO electricity_reading_audit (id,reading_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'reading_verified', ?, ?, ?)",
    [randomUUID(),input.readingId,input.verifiedBy,input.actorRole,input.reason || `Reading ${input.status}`]
  );
}

async function listElectricityReadingHistory({ organizationId, propertyId, roomId, meterId, readingDate, status, staffPropertyIds = [] }) {
  const clauses = ["m.organization_id=?"];
  const params = [organizationId];
  if (propertyId) { clauses.push("m.property_id=?"); params.push(propertyId); }
  if (roomId) { clauses.push("m.room_id=?"); params.push(roomId); }
  if (meterId) { clauses.push("r.meter_id=?"); params.push(meterId); }
  if (readingDate) { clauses.push("r.reading_date=?"); params.push(readingDate); }
  if (status) { clauses.push("r.verification_status=?"); params.push(status); }
  if (staffPropertyIds.length) { clauses.push(`m.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT r.*,m.meter_name,m.serial_number,m.property_id,m.room_id,p.name AS property_name,pr.room_label,
       u.full_name AS recorded_by_name
     FROM electricity_meter_readings r JOIN electricity_meters m ON m.id=r.meter_id
     JOIN properties p ON p.id=m.property_id LEFT JOIN property_rooms pr ON pr.id=m.room_id
     JOIN users u ON u.id=r.recorded_by
     WHERE ${clauses.join(" AND ")} ORDER BY r.reading_date DESC,r.created_at DESC`,
    params
  );
  return rows.map(row => ({ id:row.id,meterId:row.meter_id,meterName:row.meter_name,serialNumber:row.serial_number,
    propertyId:row.property_id,propertyName:row.property_name,roomId:row.room_id,roomName:row.room_label,
    previousReading:Number(row.previous_reading),currentReading:Number(row.current_reading),meterFactor:Number(row.meter_factor),
    consumption:Number(row.consumption),readingDate:String(row.reading_date).slice(0,10),
    recordedBy:row.recorded_by,recordedByName:row.recorded_by_name,submittedAt:isoDateTime(row.submitted_at),
    proofPath:row.proof_path,proofMime:row.proof_mime,proofOriginalName:row.proof_original_name,
    verificationStatus:row.verification_status,suspicious:Boolean(row.suspicious),abnormalReason:row.abnormal_reason }));
}

async function createElectricityCorrection(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT r.*,m.organization_id,m.property_id FROM electricity_meter_readings r JOIN electricity_meters m ON m.id=r.meter_id
       WHERE r.id=? AND m.organization_id=? FOR UPDATE`,
      [input.originalReadingId,input.organizationId]
    );
    const original = rows[0];
    if (!original) throw Object.assign(new Error("Original reading not found."), { statusCode:404 });
    if (Number(input.correctedCurrentReading) < Number(original.previous_reading)) throw Object.assign(new Error("Corrected reading cannot be lower than the previous reading."), { statusCode:400 });
    const id = randomUUID();
    await connection.execute(
      `INSERT INTO electricity_reading_corrections
       (id,organization_id,meter_id,original_reading_id,original_current_reading,corrected_current_reading,correction_reason,requested_by,status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [id,input.organizationId,original.meter_id,input.originalReadingId,original.current_reading,input.correctedCurrentReading,input.reason,input.requestedBy]
    );
    await connection.execute(
      "INSERT INTO electricity_reading_audit (id,reading_id,correction_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'correction_requested', ?, ?, ?)",
      [randomUUID(),input.originalReadingId,id,input.requestedBy,input.actorRole,input.reason]
    );
    return id;
  });
}

async function listElectricityCorrections({ organizationId, meterId, status, propertyId, roomId, readingDate, staffPropertyIds = [] }) {
  const clauses = ["c.organization_id=?"];
  const params = [organizationId];
  if (meterId) { clauses.push("c.meter_id=?"); params.push(meterId); }
  if (status) { clauses.push("c.status=?"); params.push(status); }
  if (propertyId) { clauses.push("m.property_id=?"); params.push(propertyId); }
  if (roomId) { clauses.push("m.room_id=?"); params.push(roomId); }
  if (readingDate) { clauses.push("r.reading_date=?"); params.push(readingDate); }
  if (staffPropertyIds.length) { clauses.push(`m.property_id IN ${sqlIn(staffPropertyIds)}`); params.push(...staffPropertyIds); }
  const [rows] = await pool.execute(
    `SELECT c.*,m.meter_name,m.property_id,p.name AS property_name,pr.room_label,
       r.reading_date,r.previous_reading,r.current_reading AS original_recorded_current,
       u.full_name AS requested_by_name
     FROM electricity_reading_corrections c JOIN electricity_meters m ON m.id=c.meter_id
     JOIN properties p ON p.id=m.property_id LEFT JOIN property_rooms pr ON pr.id=m.room_id
     JOIN electricity_meter_readings r ON r.id=c.original_reading_id
     JOIN users u ON u.id=c.requested_by
     WHERE ${clauses.join(" AND ")} ORDER BY c.requested_at DESC`,
    params
  );
  return rows.map(row => ({ id:row.id,meterId:row.meter_id,meterName:row.meter_name,propertyId:row.property_id,
    propertyName:row.property_name,roomName:row.room_label,originalReadingId:row.original_reading_id,
    readingDate:String(row.reading_date).slice(0,10),previousReading:Number(row.previous_reading),
    originalCurrentReading:Number(row.original_current_reading),originalRecordedCurrent:Number(row.original_recorded_current),
    correctedCurrentReading:Number(row.corrected_current_reading),reason:row.correction_reason,
    requestedByName:row.requested_by_name,requestedAt:isoDateTime(row.requested_at),status:row.status,
    reviewedAt:isoDateTime(row.reviewed_at),reviewReason:row.review_reason,
    affectedBillIds:row.affected_bill_ids ? JSON.parse(row.affected_bill_ids) : [] }));
}

async function approveElectricityCorrection(input) {
  return transaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT c.*,r.previous_reading,r.meter_factor,r.reading_date,m.property_id
       FROM electricity_reading_corrections c JOIN electricity_meter_readings r ON r.id=c.original_reading_id
       JOIN electricity_meters m ON m.id=c.meter_id
       WHERE c.id=? AND c.organization_id=? AND c.status='pending' FOR UPDATE`,
      [input.correctionId,input.organizationId]
    );
    const correction = rows[0];
    if (!correction) throw Object.assign(new Error("Correction request not found or already reviewed."), { statusCode:409 });
    const affected = await connection.execute(
      `SELECT * FROM electricity_billing_snapshots
       WHERE meter_id=? AND billing_period<=? AND source_correction_id IS NULL
       ORDER BY billing_period ASC`,
      [correction.meter_id,correction.reading_date]
    );
    const affectedBills = affected[0].filter(bill => Number(bill.current_reading) >= Number(correction.original_current_reading));
    const recalculatedIds = [];
    const delta = Number(correction.corrected_current_reading) - Number(correction.original_current_reading);
    for (const bill of affectedBills) {
      const originalCurrent = Number(correction.original_current_reading);
      const billPrevious = Number(bill.previous_reading);
      const billCurrent = Number(bill.current_reading);
      const correctedPrevious = billCurrent === originalCurrent
        ? billPrevious
        : billPrevious + delta;
      const correctedConsumption = billCurrent === originalCurrent
        ? (Number(correction.corrected_current_reading) - billPrevious) * Number(bill.meter_factor)
        : (billCurrent - correctedPrevious) * Number(bill.meter_factor);
      const tariff = JSON.parse(bill.tariff_snapshot);
      let energyCharge = 0;
      if (tariff.tariffType === "flat") energyCharge = correctedConsumption * Number(tariff.flatRate);
      else {
        let remaining = correctedConsumption, previous = 0;
        for (const slab of tariff.slabs || []) {
          const upper = slab.to === null ? Infinity : Number(slab.to);
          const units = Math.max(0, Math.min(remaining, upper - previous));
          energyCharge += units * Number(slab.rate);
          remaining -= units;
          previous = upper;
          if (remaining <= 0) break;
        }
      }
      const allocationPercentage = Number(bill.allocation_percentage || 100);
      const fixedCharge = Number(tariff.fixedCharge || 0) * allocationPercentage / 100;
      const additionalCharge = Number(tariff.additionalCharge || 0) * allocationPercentage / 100;
      const chargeAmount = energyCharge * allocationPercentage / 100 + fixedCharge + additionalCharge;
      const newId = randomUUID();
      await connection.execute(
        `INSERT INTO electricity_billing_snapshots
         (id,organization_id,property_id,meter_id,stay_id,resident_id,tariff_id,billing_period,previous_reading,current_reading,meter_factor,consumption,allocation_type,allocation_percentage,tariff_snapshot,fixed_charge,additional_charge,charge_amount,source_correction_id,recalculation_of_bill_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId,bill.organization_id,bill.property_id,bill.meter_id,bill.stay_id,bill.resident_id,bill.tariff_id,bill.billing_period,
         bill.previous_reading,billCurrent===originalCurrent?correction.corrected_current_reading:billCurrent,bill.meter_factor,correctedConsumption,bill.allocation_type,
         bill.allocation_percentage,bill.tariff_snapshot,fixedCharge,additionalCharge,chargeAmount,input.correctionId,bill.id]
      );
      await connection.execute(
        "INSERT INTO electricity_correction_bill_links (id,correction_id,original_bill_id,recalculated_bill_id) VALUES (?, ?, ?, ?)",
        [randomUUID(),input.correctionId,bill.id,newId]
      );
      recalculatedIds.push(bill.id);
    }
    await connection.execute(
      "UPDATE electricity_reading_corrections SET status='approved', reviewed_by=?, reviewed_at=UTC_TIMESTAMP(3), review_reason=?, affected_bill_ids=? WHERE id=?",
      [input.reviewedBy,input.reviewReason || "",JSON.stringify(recalculatedIds),input.correctionId]
    );
    await connection.execute(
      "INSERT INTO electricity_reading_audit (id,reading_id,correction_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'correction_approved', ?, ?, ?)",
      [randomUUID(),correction.original_reading_id,input.correctionId,input.reviewedBy,input.actorRole,input.reviewReason || "Correction approved"]
    );
    return { recalculatedBillCount:recalculatedIds.length };
  });
}

async function rejectElectricityCorrection(input) {
  await pool.execute(
    "UPDATE electricity_reading_corrections SET status='rejected', reviewed_by=?, reviewed_at=UTC_TIMESTAMP(3), review_reason=? WHERE id=? AND organization_id=? AND status='pending'",
    [input.reviewedBy,input.reviewReason,input.correctionId,input.organizationId]
  );
  const [rows] = await pool.execute("SELECT original_reading_id FROM electricity_reading_corrections WHERE id=?",[input.correctionId]);
  if (rows[0]) await pool.execute(
    "INSERT INTO electricity_reading_audit (id,reading_id,correction_id,action,actor_user_id,actor_role,details) VALUES (?, ?, ?, 'correction_rejected', ?, ?, ?)",
    [randomUUID(),rows[0].original_reading_id,input.correctionId,input.reviewedBy,input.actorRole,input.reviewReason]
  );
}

async function updateElectricityMeterStatus(input) {
  await pool.execute(
    "UPDATE electricity_meters SET status=?, retired_at=?, updated_at=UTC_TIMESTAMP(3) WHERE id=? AND organization_id=?",
    [input.status,input.status==="retired"?input.effectiveDate:null,input.meterId,input.organizationId]
  );
  await pool.execute(
    "INSERT INTO electricity_meter_audit (id,meter_id,action,actor_user_id,actor_role,details) VALUES (?, ?, 'status_updated', ?, ?, ?)",
    [randomUUID(),input.meterId,input.actorUserId,input.actorRole,`Meter status changed to ${input.status} effective ${input.effectiveDate}`]
  );
}

async function listElectricityAudit(meterId, organizationId) {
  const [rows] = await pool.execute(
    `SELECT a.* FROM electricity_meter_audit a JOIN electricity_meters m ON m.id=a.meter_id
     WHERE a.meter_id=? AND m.organization_id=?
     ORDER BY a.created_at DESC`,
    [meterId,organizationId]
  );
  return rows.map(row => ({ id:row.id,action:row.action,actorRole:row.actor_role,details:row.details,createdAt:isoDateTime(row.created_at) }));
}

module.exports = {
  initializeDatabase,
  loadBusiness,
  loadLeads,
  listAmenityCatalog,
  saveBusiness,
  saveLeads,
  saveApplicationData,
  listOwnerPropertyRooms,
  createOwnerPropertyRoom,
  getOwnerPropertyConfiguredBedCount,
  addOwnerRoomBeds,
  setOwnerRoomBedStatus,
  deleteOwnerRoomBed,
  deleteOwnerPropertyRoom,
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
  getOwnerStaffProfile,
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
  listPlatformOwners,
  listPlatformProperties,
  listPlatformAdminActivity,
  setPlatformOwnerActive,
  setPlatformPropertyActive,
  archivePlatformProperty,
  loadResidentApplications,
  loadExpenses,
  loadPlatformDashboard,
  recordPayment,
  createDemoPayment,
  cancelDemoPayment,
  settleResidentPayment,
  listResidentPayments,
  getPaymentDetail,
  recordExpense,
  updateOwnerExpense,
  updateOwnerPayment,
  updateOwnerStay,
  endOwnerStay,
  setOwnerPropertyActive,
  deleteEmptyOwnerProperty,
  decideStayRequest,
  listOwnerMealSkips,
  saveOwnerMealSkipCutoffs,
  listResidentMealSkips,
  createResidentMealSkips,
  listResidentProfiles,
  getResidentProfile,
  saveResidentProfile,
  listResidentDocuments,
  createResidentDocument,
  getResidentDocument,
  verifyResidentDocument,
  listResidentDocumentNotifications,
  createExpiryResidentNotifications,
  deleteResidentDocument,
  listResidentAudit,
  listVisitors,
  createVisitor,
  decideVisitor,
  verifyVisitorPass,
  issueVisitorPass,
  generateUniqueVisitorPassCode,
  updateVisitorEntry,
  listVisitorNotifications,
  createOverdueVisitorNotifications,
  listVisitorBlacklist,
  addVisitorBlacklist,
  getVisitorPolicy,
  saveVisitorPolicy,
  listVisitorAudit,
  listElectricityMeters,
  createElectricityMeter,
  updateElectricityMeterStatus,
  createElectricityReading,
  replaceElectricityMeter,
  createElectricityTariff,
  listElectricityTariffs,
  createElectricityAllocation,
  listElectricityAllocations,
  createElectricityBillingSnapshot,
  listElectricityBills,
  updateElectricityBill,
  disputeElectricityBill,
  createElectricityDispute,
  listElectricityDisputes,
  assignElectricityDispute,
  respondElectricityDispute,
  resolveElectricityDispute,
  listElectricityNotifications,
  createElectricityBillNotification,
  createElectricityBillCorrection,
  listElectricityBillCorrections,
  approveElectricityBillCorrection,
  rejectElectricityBillCorrection,
  listElectricityReadings,
  getElectricityReading,
  verifyElectricityReading,
  listElectricityReadingHistory,
  createElectricityCorrection,
  listElectricityCorrections,
  approveElectricityCorrection,
  rejectElectricityCorrection,
  listElectricityAudit,
  checkConnection,
  closeDatabase
};
