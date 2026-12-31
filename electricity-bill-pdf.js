function ascii(value) {
  return String(value == null ? "" : value).normalize("NFKD").replace(/[^\x20-\x7E]/g, "?");
}
function pdfString(value) { return ascii(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)"); }
function text(x, y, size, value, color = "0.12 0.17 0.27") {
  return `q ${color} rg BT /F1 ${size} Tf ${x} ${y} Td (${pdfString(value)}) Tj ET Q`;
}
function line(x1, y1, x2, y2) { return `q 0.88 0.90 0.93 RG 0.7 w ${x1} ${y1} m ${x2} ${y2} l S Q`; }
function generateElectricityBillPdf(bill, receipt = false) {
  const tariff = bill.tariffSnapshot || {};
  const content = [
    "q 0.08 0.13 0.25 rg 0 758 595 84 re f Q",
    text(42,803,20,receipt ? "STAYWISE ELECTRICITY RECEIPT" : "STAYWISE ELECTRICITY BILL","1 1 1"),
    text(42,780,10,"PG MANAGEMENT","0.76 0.82 0.93"),
    text(42,718,9,"RESIDENT"),
    text(42,699,12,bill.residentName),
    text(42,681,9,`${bill.propertyName} · Room ${bill.roomName || "Common area"}`),
    text(336,718,9,"BILLING PERIOD"),
    text(336,699,12,bill.billingPeriod),
    text(336,681,9,`Status: ${bill.billStatus.toUpperCase()}`),
    line(42,660,553,660),
    text(42,635,9,"METER"),
    text(42,617,11,bill.meterName),
    text(42,600,9,`Serial ${bill.serialNumber} · Factor ${bill.meterFactor}`),
    text(336,635,9,"READINGS"),
    text(336,617,11,`${bill.previousReading} -> ${bill.currentReading}`),
    text(336,600,9,`${bill.consumption} consumed units`),
    line(42,580,553,580),
    text(42,555,9,"TARIFF"),
    text(42,537,11,tariff.tariffType === "slab" ? "Slab tariff" : "Flat tariff"),
    text(42,520,9,tariff.tariffType === "slab" ? `${(tariff.slabs || []).length} slabs` : `Flat rate ${tariff.flatRate || 0} / unit`),
    text(336,555,9,"SHARING"),
    text(336,537,11,bill.allocationType),
    text(336,520,9,bill.allocationPercentage == null ? "Resident-wise allocation" : `${bill.allocationPercentage}% allocation`),
    line(42,500,553,500),
    text(42,475,9,"FIXED CHARGE"),
    text(410,475,10,`INR ${bill.fixedCharge}`),
    text(42,455,9,"ADDITIONAL CHARGE"),
    text(410,455,10,`INR ${bill.additionalCharge}`),
    text(42,435,9,"CONSUMPTION CHARGE"),
    text(410,435,10,`INR ${(Number(bill.chargeAmount) - Number(bill.fixedCharge) - Number(bill.additionalCharge)).toFixed(2)}`),
    line(42,415,553,415),
    text(42,390,12,"FINAL PAYABLE"),
    text(410,390,14,`INR ${bill.chargeAmount}`,"0.08 0.45 0.34"),
    text(42,365,9,"PAID AMOUNT"),
    text(410,365,10,`INR ${bill.paidAmount}`),
    text(42,345,9,"OUTSTANDING"),
    text(410,345,10,`INR ${bill.outstandingAmount}`),
    text(42,320,9,"DUE DATE"),
    text(410,320,10,bill.dueDate || "Not recorded"),
    line(42,295,553,295),
    text(42,270,9,"PAYMENT REFERENCE"),
    text(42,252,10,bill.paymentReference || "Not recorded"),
    text(42,225,8,receipt ? "This receipt is generated from the stored paid electricity bill." : "This bill is generated from the stored immutable electricity billing snapshot."),
    text(42,205,8,"Original bills and approved adjustments are retained for audit."),
    text(42,80,8,"AUTHORIZED SIGNATURE"),
    line(42,95,176,95)
  ].join("\n");
  const stream = Buffer.from(content, "ascii");
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",`<< /Length ${stream.length} >>\nstream\n${stream.toString("ascii")}\nendstream`];
  let document="%PDF-1.4\n", offsets=[0];
  for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(document,"ascii"));document+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
  const xrefOffset=Buffer.byteLength(document,"ascii");document+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for(const offset of offsets.slice(1))document+=`${String(offset).padStart(10,"0")} 00000 n \n`;
  document+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(document,"ascii");
}
module.exports={generateElectricityBillPdf};
