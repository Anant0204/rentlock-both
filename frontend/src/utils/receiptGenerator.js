import { jsPDF } from 'jspdf';

/**
 * RentLock Official Payment Receipt Generator & Downloader
 * Creates an authentic, professional PDF rent payment receipt.
 */

export function createReceiptPdf(receipt = {}) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const receiptNumber = receipt.receiptNumber || receipt.id || `RCT-${Math.floor(1000 + Math.random() * 9000)}`;
  const tenantName = receipt.tenantName || 'Resident';
  const tenantEmail = receipt.tenantEmail || '';
  const tenantPhone = receipt.tenantPhone || '';
  const propertyName = receipt.propertyName || 'Property Residence';
  const unitNumber = receipt.unitNumber || 'Unit';
  const address = receipt.address || '';
  const amountNum = Number(receipt.confirmedAmount || receipt.amount || 0);
  const amountStr = amountNum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const paymentMethod = receipt.paymentMethod || receipt.method || 'Online QR Code';
  const referenceMemo = receipt.referenceMemo || `UNIT ${unitNumber} - RENT`;
  const verifiedBy = receipt.verifiedBy || 'Robert King (Management Office)';
  const rawDate = receipt.verifiedAt || receipt.confirmedDate || receipt.date || receipt.submittedAt || new Date().toISOString();
  const dateObj = new Date(rawDate);
  const formattedDate = dateObj.toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const formattedTime = dateObj.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Page width = 210mm, margins = 15mm => usable width = 180mm

  // 1. Header Banner
  doc.setFillColor(67, 56, 202); // Deep Indigo (#4338CA)
  doc.roundedRect(15, 14, 180, 24, 3, 3, 'F');

  // Brand Name
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('RentLock Property Management', 22, 24);

  // Subtitle
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(224, 231, 255);
  doc.text('OFFICIAL RENT PAYMENT RECEIPT & SETTLEMENT VOUCHER', 22, 31);

  // Status Badge in Header (Right Side)
  doc.setFillColor(236, 253, 245);
  doc.roundedRect(138, 20, 50, 12, 2, 2, 'F');
  doc.setDrawColor(16, 185, 129);
  doc.setLineWidth(0.4);
  doc.roundedRect(138, 20, 50, 12, 2, 2, 'S');
  doc.setTextColor(5, 150, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('PAID & CONFIRMED', 163, 27.5, { align: 'center' });

  // 2. Receipt Meta Bar (Receipt #, Issue Date)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(15, 43, 180, 14, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('RECEIPT NUMBER:', 20, 51.5);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(5, 150, 105);
  doc.text(receiptNumber, 54, 51.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('SETTLED DATE:', 110, 51.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(`${formattedDate}, ${formattedTime}`, 137, 51.5);

  // 3. Resident Info & Property Info Cards (Side by Side)
  const cardY = 62;
  const cardW = 87;
  const cardH = 35;

  // Tenant Card (Left)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(15, cardY, cardW, cardH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('RECEIVED FROM (TENANT)', 20, cardY + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(tenantName, 20, cardY + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  let leftY = cardY + 20;
  if (tenantEmail) {
    doc.text(tenantEmail, 20, leftY);
    leftY += 5;
  }
  if (tenantPhone) {
    doc.text(tenantPhone, 20, leftY);
  }

  // Property Card (Right)
  const rightX = 108;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rightX, cardY, cardW, cardH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PROPERTY & RESIDENCE', rightX + 5, cardY + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(propertyName, rightX + 5, cardY + 14);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(67, 56, 202);
  doc.text(`Unit: ${unitNumber}`, rightX + 5, cardY + 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  if (address) {
    doc.text(address, rightX + 5, cardY + 26);
  }

  // 4. Line Items Table
  const tableY = 103;
  // Header
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(226, 232, 240);
  doc.rect(15, tableY, 180, 8, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('LINE ITEM / DESCRIPTION', 20, tableY + 5.5);
  doc.text('PAYMENT METHOD', 85, tableY + 5.5);
  doc.text('REFERENCE MEMO', 125, tableY + 5.5);
  doc.text('AMOUNT PAID', 190, tableY + 5.5, { align: 'right' });

  // Row 1
  const rowY = tableY + 8;
  doc.setFillColor(255, 255, 255);
  doc.rect(15, rowY, 180, 15, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Monthly Rent Payment', 20, rowY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Cleared & credited to tenant account', 20, rowY + 11);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(paymentMethod, 85, rowY + 8);

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(referenceMemo, 125, rowY + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`$${amountStr}`, 190, rowY + 8.5, { align: 'right' });

  // 5. Total Settlement Box
  const totalY = rowY + 20;
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(15, totalY, 180, 22, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(6, 95, 70);
  doc.text('TOTAL AMOUNT CLEARED & CREDITED', 22, totalY + 9);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(4, 120, 87);
  doc.text('Current Account Balance: $0.00 (Settled in Full)', 22, totalY + 16);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(5, 150, 105);
  doc.text(`$${amountStr} USD`, 190, totalY + 14, { align: 'right' });

  // 6. Management Verification Box
  const verY = totalY + 27;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(219, 234, 254);
  doc.roundedRect(15, verY, 180, 18, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 64, 175);
  doc.text('MANAGEMENT VERIFICATION AUDIT', 20, verY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 64, 175);
  doc.text(`Verified By: ${verifiedBy}`, 20, verY + 12);
  doc.text(`Verification Timestamp: ${formattedDate} at ${formattedTime}`, 95, verY + 12);

  // 7. Official Seal / Checkmark Stamp Box
  const stampY = verY + 23;
  doc.setDrawColor(203, 213, 225);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.roundedRect(15, stampY, 180, 20, 2, 2, 'S');
  doc.setLineDashPattern([], 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('DIGITAL TRANSACTION RECORD · RENTLOCK AUDIT CLEARANCE', 105, stampY + 7, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Funds have cleared the operating depository and satisfied the lease rent commitment for this billing period.', 105, stampY + 13, { align: 'center' });

  // 8. Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('This official receipt was generated securely by RentLock Tenant Portal. It represents legally binding proof of payment.', 105, 280, { align: 'center' });
  doc.text('Sunrise LLC / Oakridge Properties · Powered by RentLock Enterprise Platform', 105, 284, { align: 'center' });

  return doc;
}

/**
 * Downloads the authentic PDF document
 */
export function downloadReceiptPdf(receipt = {}) {
  const doc = createReceiptPdf(receipt);
  const receiptNumber = receipt.receiptNumber || receipt.id || `RCT-${Math.floor(1000 + Math.random() * 9000)}`;
  doc.save(`RentLock-Receipt-${receiptNumber}.pdf`);
}

/**
 * Opens PDF in browser print window
 */
export function printReceiptPdf(receipt = {}) {
  const doc = createReceiptPdf(receipt);
  doc.autoPrint();
  const blobUrl = doc.output('bloburl');
  window.open(blobUrl, '_blank');
}

// Backward-compatible alias
export const downloadReceiptHtml = downloadReceiptPdf;
export const printReceiptDocument = printReceiptPdf;
