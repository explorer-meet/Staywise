function ascii(value) {
  return String(value == null || value === "" ? "Not recorded" : value)
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "?");
}

function pdfString(value) {
  return ascii(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function text(x, y, size, value, color = "0.12 0.17 0.27") {
  return `q ${color} rg BT /F1 ${size} Tf ${x} ${y} Td (${pdfString(value)}) Tj ET Q`;
}

function line(x1, y1, x2, y2, color = "0.88 0.90 0.93") {
  return `q ${color} RG 0.7 w ${x1} ${y1} m ${x2} ${y2} l S Q`;
}

function rectangle(x, y, width, height, color) {
  return `q ${color} rg ${x} ${y} ${width} ${height} re f Q`;
}

function amount(value) {
  return `INR ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Number(value) || 0)}`;
}

function generatePaymentReceiptPdf(receipt) {
  const payment = receipt.payment;
  const demo = Boolean(payment.isDemo);
  const content = [
    rectangle(0, 758, 595, 84, "0.08 0.13 0.25"),
    text(42, 803, 20, "STAYWISE", "1 1 1"),
    text(42, 780, 10, "PG MANAGEMENT", "0.76 0.82 0.93"),
    text(385, 795, 17, "PAYMENT RECEIPT", "1 1 1"),
    text(385, 777, 9, demo ? "DEMO / SIMULATED PAYMENT" : "OWNER RECORDED PAYMENT", "0.93 0.76 0.42"),
    ...(demo ? [
      rectangle(42, 721, 511, 25, "0.99 0.94 0.86"),
      text(54, 730, 9, "DEMO ONLY - NO MONEY WAS TRANSFERRED", "0.55 0.30 0.08")
    ] : [
      rectangle(42, 721, 511, 25, "0.92 0.95 0.98"),
      text(54, 730, 9, "Manually recorded by the property owner; not gateway verified", "0.23 0.33 0.49")
    ]),
    text(42, 689, 9, "RECEIPT NUMBER", "0.42 0.48 0.57"),
    text(42, 670, 11, `RCPT-${payment.transactionReference || payment.id}`, "0.12 0.17 0.27"),
    text(336, 689, 9, "PAYMENT STATUS", "0.42 0.48 0.57"),
    text(336, 670, 12, payment.status.toUpperCase(), payment.status.toLowerCase() === "paid" ? "0.07 0.48 0.36" : "0.67 0.35 0.18"),
    line(42, 650, 553, 650),
    text(42, 625, 10, "RESIDENT", "0.42 0.48 0.57"),
    text(42, 606, 12, receipt.resident.name),
    text(42, 588, 9, `Phone: ${receipt.resident.phone || "Not recorded"}`),
    text(42, 572, 9, `Email: ${receipt.resident.email || "Not recorded"}`),
    text(336, 625, 10, "PROPERTY", "0.42 0.48 0.57"),
    text(336, 606, 12, receipt.property.name),
    text(336, 588, 9, receipt.property.location),
    text(336, 572, 9, receipt.property.city),
    text(336, 556, 9, `Room ${receipt.stay.room} / Bed ${receipt.stay.bed}`),
    line(42, 538, 553, 538),
    text(42, 514, 9, "PAYMENT DATE", "0.42 0.48 0.57"),
    text(42, 496, 10, payment.date),
    text(210, 514, 9, "PAYMENT METHOD", "0.42 0.48 0.57"),
    text(210, 496, 10, demo ? "DEMO (SIMULATED)" : payment.paymentMethod.toUpperCase()),
    text(400, 514, 9, "BILLING PERIOD", "0.42 0.48 0.57"),
    text(400, 496, 10, payment.billingPeriod || "Not associated"),
    text(42, 473, 9, "TRANSACTION REFERENCE", "0.42 0.48 0.57"),
    text(42, 456, 10, payment.gatewayReference || payment.transactionReference || `Record ${payment.id}`),
    line(42, 436, 553, 436),
    text(42, 411, 9, "DESCRIPTION", "0.42 0.48 0.57"),
    text(410, 411, 9, "AMOUNT", "0.42 0.48 0.57"),
    line(42, 398, 553, 398),
    text(42, 378, 10, payment.type === "rent" ? "Contracted rent" : payment.label),
    text(410, 378, 10, amount(payment.amount)),
    text(42, 355, 9, "Additional charges, late fees and discounts: Not configured"),
    line(42, 337, 553, 337),
    text(42, 311, 12, "AMOUNT PAID"),
    text(410, 311, 14, amount(payment.amount), "0.08 0.45 0.34"),
    text(42, 286, 9, "Previous balance: Not tracked by the current billing model"),
    text(42, 270, 9, demo && payment.status.toLowerCase() === "paid"
      ? "Remaining balance for this demo billing period: INR 0"
      : "Remaining balance: Not tracked by the current billing model"),
    line(42, 248, 553, 248),
    text(42, 224, 9, "PROPERTY OWNER", "0.42 0.48 0.57"),
    text(42, 206, 11, receipt.owner.name),
    text(42, 188, 9, receipt.owner.email || "Contact details not recorded"),
    text(336, 224, 9, "RECORDING NOTE", "0.42 0.48 0.57"),
    text(336, 206, 9, demo ? "Local demo simulation only." : "This receipt reflects the stored payment record."),
    text(336, 190, 9, "No external gateway was used."),
    line(42, 154, 553, 154),
    text(42, 129, 9, "This receipt is generated from the Staywise payment record."),
    text(42, 112, 8, "Retain this receipt for your records. Contact the property owner if details need correction.", "0.42 0.48 0.57"),
    rectangle(42, 57, 134, 1, "0.69 0.73 0.80"),
    text(42, 42, 8, "AUTHORIZED SIGNATURE")
  ].join("\n");

  const stream = Buffer.from(content, "ascii");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${stream.length} >>\nstream\n${stream.toString("ascii")}\nendstream`
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index++) {
    offsets.push(Buffer.byteLength(document, "ascii"));
    document += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(document, "ascii");
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, "0")} 00000 n \n`;
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(document, "ascii");
}

module.exports = { generatePaymentReceiptPdf };
