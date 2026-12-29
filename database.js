const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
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
  checkConnection,
  closeDatabase
};
