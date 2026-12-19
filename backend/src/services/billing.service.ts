import { prisma } from '../config/database.js';

export class BillingService {
  static async listInvoices(query: any) {
    const where: any = {};

    if (query.tenantId) {
      where.tenantId = parseInt(query.tenantId, 10);
    }
    if (query.propertyId) {
      where.unit = { propertyId: parseInt(query.propertyId, 10) };
    }
    if (query.status) {
      where.status = query.status;
    }

    const page = Math.max(1, parseInt(query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit || '50', 10)));
    const skip = (page - 1) * limit;

    const [total, items] = await Promise.all([
      prisma.invoice.count({ where }),
      prisma.invoice.findMany({
        where,
        skip,
        take: limit,
        include: {
          tenant: { select: { id: true, name: true, email: true } },
          unit: {
            select: {
              id: true,
              unitNumber: true,
              property: { select: { id: true, name: true } },
            },
          },
          receipts: true,
        },
        orderBy: { dueDate: 'desc' },
      }),
    ]);

    const enriched = items.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      tenantId: inv.tenantId,
      tenantName: inv.tenant.name,
      tenantEmail: inv.tenant.email,
      unitId: inv.unitId,
      unitNumber: inv.unit.unitNumber,
      propertyId: inv.unit.property.id,
      propertyName: inv.unit.property.name,
      description: inv.description,
      amount: Number(inv.amount),
      paidAmount: Number(inv.paidAmount),
      paid: Number(inv.paidAmount),
      balance: Number(inv.balance),
      dueDate: inv.dueDate,
      issueDate: inv.issueDate,
      status: inv.status,
      paymentMethod: inv.paymentMethod,
      paidAt: inv.paidAt,
      referenceNotes: inv.referenceNotes,
      createdAt: inv.createdAt,
    }));

    return { items: enriched, total, page, limit };
  }

  static async getInvoiceById(id: number) {
    const inv = await prisma.invoice.findUnique({
      where: { id },
      include: {
        tenant: true,
        unit: { include: { property: true } },
        receipts: true,
      },
    });

    if (!inv) throw new Error('Invoice not found');
    return inv;
  }

  static async createInvoice(data: any) {
    const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '');
    const invoiceNumber = `INV-${yearMonth}-${Math.floor(1000 + Math.random() * 9000)}`;

    return prisma.invoice.create({
      data: {
        invoiceNumber,
        tenantId: data.tenantId,
        unitId: data.unitId,
        description: data.description,
        amount: data.amount,
        paidAmount: 0,
        balance: data.amount,
        dueDate: new Date(data.dueDate),
        status: 'Pending',
      },
      include: { tenant: true, unit: true },
    });
  }

  static async payInvoice(id: number, data: any) {
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: { tenant: true, unit: { include: { property: true } } },
    });

    if (!invoice) throw new Error('Invoice not found');
    if (invoice.status === 'Paid') throw new Error('Invoice has already been settled in full.');

    const payAmt = Math.min(Number(invoice.balance), data.amountPaid);
    const newPaid = Number(invoice.paidAmount) + payAmt;
    const newBalance = Math.max(0, Number(invoice.amount) - newPaid);
    const newStatus = newBalance === 0 ? 'Paid' : 'Pending';

    // Issue Receipt Entity
    const isCash = data.paymentMethod.includes('Cash');
    const receiptNumber = isCash
      ? `CSH-${Math.floor(8000 + Math.random() * 1000)}`
      : `RCT-${Math.floor(8000 + Math.random() * 1000)}`;

    const [updatedInvoice, receipt] = await prisma.$transaction([
      prisma.invoice.update({
        where: { id },
        data: {
          paidAmount: newPaid,
          balance: newBalance,
          status: newStatus,
          paymentMethod: data.paymentMethod,
          paidAt: newBalance === 0 ? new Date() : undefined,
          referenceNotes: data.referenceNotes,
        },
      }),
      prisma.receipt.create({
        data: {
          receiptNumber,
          invoiceId: id,
          amount: payAmt,
          method: data.paymentMethod,
          status: 'Posted',
          cashDrawerRef: isCash ? (data.referenceNotes || 'CR-OFFICE-01') : undefined,
          auditNotes: `Posted payment for ${invoice.invoiceNumber}`,
        },
      }),
    ]);

    return { invoice: updatedInvoice, receipt };
  }

  static async voidInvoice(id: number, voidReason: string) {
    const invoice = await prisma.invoice.findUnique({ where: { id } });
    if (!invoice) throw new Error('Invoice not found');

    return prisma.invoice.update({
      where: { id },
      data: {
        status: 'Cancelled',
        referenceNotes: `Voided: ${voidReason}`,
      },
    });
  }

  static async listReceipts(query: any) {
    const where: any = {};
    if (query.status) where.status = query.status;

    const receipts = await prisma.receipt.findMany({
      where,
      include: {
        invoice: {
          include: {
            tenant: { select: { id: true, name: true, email: true } },
            unit: { include: { property: { select: { id: true, name: true } } } },
          },
        },
      },
      orderBy: { date: 'desc' },
    });

    return receipts.map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      invoiceId: r.invoiceId,
      invoiceNumber: r.invoice.invoiceNumber,
      tenantName: r.invoice.tenant.name,
      propertyName: r.invoice.unit.property.name,
      unitNumber: r.invoice.unit.unitNumber,
      date: r.date,
      amount: Number(r.amount),
      method: r.method,
      status: r.status,
      cashDrawerRef: r.cashDrawerRef,
      auditNotes: r.auditNotes,
    }));
  }

  static async reverseReceipt(id: number, reason: string) {
    const receipt = await prisma.receipt.findUnique({
      where: { id },
      include: { invoice: true },
    });

    if (!receipt) throw new Error('Receipt not found');
    if (receipt.status === 'Voided') throw new Error('Receipt is already voided');

    // Restore invoice balance
    const restoredBal = Number(receipt.invoice.balance) + Number(receipt.amount);
    const restoredPaid = Math.max(0, Number(receipt.invoice.paidAmount) - Number(receipt.amount));

    await prisma.$transaction([
      prisma.receipt.update({
        where: { id },
        data: {
          status: 'Voided',
          auditNotes: `Voided: ${reason}`,
        },
      }),
      prisma.invoice.update({
        where: { id: receipt.invoiceId },
        data: {
          balance: restoredBal,
          paidAmount: restoredPaid,
          status: 'Pending',
        },
      }),
    ]);

    return { success: true, message: 'Receipt successfully reversed and invoice balance restored.' };
  }

  static async getLedger(query: any) {
    const invoices = await prisma.invoice.findMany({
      include: {
        tenant: { select: { name: true } },
        unit: { include: { property: { select: { name: true } } } },
      },
      orderBy: { issueDate: 'desc' },
      take: 100,
    });

    const adjustments = await prisma.ledgerAdjustment.findMany({
      include: {
        tenant: { select: { name: true } },
        property: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const rows = [
      ...invoices.map((inv) => ({
        id: `INV-${inv.id}`,
        date: inv.paidAt || inv.dueDate,
        tenantName: inv.tenant.name,
        propertyName: inv.unit.property.name,
        unitNumber: inv.unit.unitNumber,
        description: inv.description,
        debit: Number(inv.amount),
        credit: Number(inv.paidAmount),
        balance: Number(inv.balance),
        status: inv.status,
      })),
      ...adjustments.map((adj) => ({
        id: `ADJ-${adj.id}`,
        date: adj.createdAt,
        tenantName: adj.tenant.name,
        propertyName: adj.property.name,
        unitNumber: 'All',
        description: `${adj.type}: ${adj.reason}`,
        debit: adj.type.includes('Debit') ? Number(adj.amount) : 0,
        credit: adj.type.includes('Credit') || adj.type.includes('Waiver') ? Number(adj.amount) : 0,
        balance: 0,
        status: 'Posted',
      })),
    ];

    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  static async createAdjustment(data: any) {
    return prisma.ledgerAdjustment.create({
      data: {
        tenantId: data.tenantId,
        propertyId: data.propertyId,
        type: data.type,
        amount: data.amount,
        reason: data.reason,
      },
      include: { tenant: true, property: true },
    });
  }

  static async listSecurityDeposits(query: any) {
    const where: any = {};
    if (query.propertyId) where.propertyId = parseInt(query.propertyId, 10);
    if (query.status) where.status = query.status;

    const deposits = await prisma.securityDeposit.findMany({
      where,
      include: {
        tenant: { select: { id: true, name: true, email: true } },
        property: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return deposits.map((d) => ({
      id: d.id,
      depositNumber: d.depositNumber,
      tenantId: d.tenantId,
      tenantName: d.tenant.name,
      propertyId: d.propertyId,
      propertyName: d.property.name,
      escrowAccountId: d.escrowAccountId,
      originalAmount: Number(d.originalAmount),
      accruedInterest: Number(d.accruedInterest),
      totalHeld: Number(d.totalHeld),
      deductionAmount: Number(d.deductionAmount),
      deductionReason: d.deductionReason,
      refundedAmount: Number(d.refundedAmount),
      status: d.status,
      createdAt: d.createdAt,
    }));
  }

  static async deductDeposit(id: number, data: any) {
    const deposit = await prisma.securityDeposit.findUnique({ where: { id } });
    if (!deposit) throw new Error('Security deposit record not found');

    const totalHeld = Math.max(0, Number(deposit.originalAmount) - data.proposedDeduction);

    return prisma.securityDeposit.update({
      where: { id },
      data: {
        deductionAmount: data.proposedDeduction,
        deductionReason: data.deductionReason,
        totalHeld,
        status: 'Disposition Due',
      },
    });
  }

  static async refundDeposit(id: number, data: any) {
    const deposit = await prisma.securityDeposit.findUnique({ where: { id } });
    if (!deposit) throw new Error('Security deposit record not found');

    return prisma.securityDeposit.update({
      where: { id },
      data: {
        refundedAmount: deposit.totalHeld,
        status: 'Refunded',
      },
    });
  }

  // -------------------- PAYMENT SUBMISSIONS & VERIFICATION (PAGES 1-8 OF SPEC) --------------------
  public static submissionsCache = new Map<string, any>();

  static async listPaymentSubmissions(query: any = {}) {
    const filterStatus = query.status;
    const auditEntries = await prisma.auditLog.findMany({
      where: {
        action: { in: ['PAYMENT_SUBMISSION', 'PAYMENT_CONFIRMATION', 'PAYMENT_REJECTION', 'PAYMENT_REVERSAL', 'PAYMENT_UNDO_REJECTION'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });

    const submissionsMap = new Map<string, any>();

    for (const entry of auditEntries) {
      if (!entry.reason) continue;
      try {
        const payload = JSON.parse(entry.reason);
        const subId = payload.paymentNumber || payload.id || entry.target;
        if (!subId) continue;

        if (!submissionsMap.has(subId)) {
          submissionsMap.set(subId, payload);
        } else {
          const existing = submissionsMap.get(subId);
          if (existing && existing.status !== payload.status && (payload.status === 'Confirmed' || payload.status === 'Rejected')) {
            submissionsMap.set(subId, { ...existing, ...payload });
          }
        }
      } catch {}
    }

    let list = Array.from(submissionsMap.values());
    if (filterStatus && filterStatus !== 'All' && filterStatus !== 'all') {
      list = list.filter((s) => (s.status || '').toLowerCase() === filterStatus.toLowerCase());
    }

    return list;
  }

  static async submitPayment(data: any, user?: any) {
    const paymentNumber = data.paymentNumber || `PMT-${Math.floor(100000 + Math.random() * 900000)}`;
    const submissionDate = data.paymentDate || new Date().toISOString();
    const submission = {
      id: paymentNumber,
      paymentNumber,
      invoiceId: data.invoiceId ? Number(data.invoiceId) : null,
      tenantId: data.tenantId ? Number(data.tenantId) : user?.id,
      tenantName: data.tenantName || user?.name || 'Tenant',
      tenantEmail: data.tenantEmail || user?.email || '',
      propertyId: data.propertyId ? Number(data.propertyId) : null,
      propertyName: data.propertyName || 'Property',
      unitId: data.unitId ? Number(data.unitId) : null,
      unitNumber: data.unitNumber || 'Unit',
      amount: Number(data.amount) || 0,
      paymentMethod: data.paymentMethod || 'Online QR',
      paymentDate: submissionDate,
      referenceMemo: data.referenceMemo || `UNIT ${data.unitNumber || ''} - RENT - ${new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()}`,
      additionalInfo: data.additionalInfo || '',
      status: 'Pending Verification',
      submittedAt: new Date().toISOString(),
      lateFeeOnHold: Boolean(data.isBeforeDeadline !== false),
      auditHistory: [
        {
          date: new Date().toISOString(),
          actor: user?.name ? `${user.name} (${user.role || 'Tenant'})` : 'Tenant',
          action: 'Payment submitted by tenant',
          status: 'Pending Verification',
        },
      ],
    };

    try {
      await prisma.auditLog.create({
        data: {
          auditId: `AUD-SUB-${Date.now()}`,
          userId: user?.id,
          userLabel: user?.name ? `${user.name} (${user.role || 'Tenant'})` : 'Tenant',
          action: 'PAYMENT_SUBMISSION',
          target: paymentNumber,
          beforeAfter: 'Status: Pending Verification',
          reason: JSON.stringify(submission),
        },
      });
    } catch (err: any) {
      console.warn('[BillingService] Audit log create notice:', err?.message);
    }

    BillingService.submissionsCache.set(paymentNumber, submission);
    return submission;
  }

  static async confirmPayment(paymentId: string, data: any = {}, adminUser?: any) {
    const submissions = await BillingService.listPaymentSubmissions();
    const sub = submissions.find((s) => s.paymentNumber === paymentId || s.id === paymentId);
    if (!sub) throw new Error('Payment submission not found');

    // Amount is fixed and locked to the exact amount submitted by the resident
    const confirmedAmount = Number(sub.amount);
    const confirmedDate = data.receivedDate || new Date().toISOString();

    let updatedInvoice = null;
    let receiptRecord = null;
    let targetInvoiceId = sub.invoiceId ? Number(sub.invoiceId) : null;
    let targetTenantId = sub.tenantId ? Number(sub.tenantId) : null;

    if (!targetTenantId && sub.tenantEmail) {
      const t = await prisma.tenant.findFirst({ where: { email: sub.tenantEmail } });
      if (t) targetTenantId = t.id;
    }

    // Auto-link to open invoice if not already attached
    if (!targetInvoiceId && targetTenantId) {
      const openInv = await prisma.invoice.findFirst({
        where: {
          tenantId: targetTenantId,
          status: { in: ['Pending', 'Overdue'] },
        },
        orderBy: { dueDate: 'asc' },
      });
      if (openInv) targetInvoiceId = openInv.id;
    }

    // If tenant has no invoice at all, create an invoice so a verified receipt is permanently recorded in MySQL
    if (!targetInvoiceId && targetTenantId) {
      const tenantRecord = await prisma.tenant.findUnique({
        where: { id: targetTenantId },
        include: { unit: true },
      });
      const targetUnitId = sub.unitId ? Number(sub.unitId) : tenantRecord?.unitId;
      if (targetUnitId) {
        const invNumber = `INV-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`;
        const createdInv = await prisma.invoice.create({
          data: {
            invoiceNumber: invNumber,
            tenantId: targetTenantId,
            unitId: targetUnitId,
            description: sub.referenceMemo || `Rent Payment - ${new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' })}`,
            amount: confirmedAmount,
            paidAmount: 0,
            balance: confirmedAmount,
            dueDate: new Date(),
            status: 'Pending',
          },
        }).catch((err: any) => {
          console.warn('[BillingService] Auto-create invoice error on payment confirm:', err?.message);
          return null;
        });
        if (createdInv) {
          targetInvoiceId = createdInv.id;
        }
      }
    }

    if (targetInvoiceId) {
      try {
        const payRes = await BillingService.payInvoice(targetInvoiceId, {
          amountPaid: confirmedAmount,
          paymentMethod: sub.paymentMethod || 'Online QR',
          referenceNotes: `Manual Verification: ${paymentId} (${sub.referenceMemo || ''})`,
        });
        updatedInvoice = payRes.invoice;
        receiptRecord = payRes.receipt;
      } catch (err: any) {
        console.warn('[BillingService] Invoice update notice on confirm:', err?.message);
      }
    }

    const finalReceiptNumber = receiptRecord?.receiptNumber || sub.receiptNumber || `RCT-${Math.floor(1000 + Math.random() * 9000)}`;

    const updatedSub = {
      ...sub,
      invoiceId: targetInvoiceId || sub.invoiceId,
      status: 'Confirmed',
      confirmedAmount,
      confirmedDate,
      verifiedBy: adminUser?.name || 'Robert King (Admin)',
      verifiedAt: new Date().toISOString(),
      receiptNumber: finalReceiptNumber,
      auditHistory: [
        ...(sub.auditHistory || []),
        {
          date: new Date().toISOString(),
          actor: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: 'Payment confirmed by management',
          status: 'Confirmed',
        },
      ],
    };

    try {
      await prisma.auditLog.create({
        data: {
          auditId: `AUD-CONF-${Date.now()}`,
          userId: adminUser?.id,
          userLabel: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: 'PAYMENT_CONFIRMATION',
          target: paymentId,
          beforeAfter: 'Pending Verification -> Confirmed',
          reason: JSON.stringify(updatedSub),
        },
      });
    } catch (err: any) {
      console.warn('[BillingService] Confirm audit notice:', err?.message);
    }

    BillingService.submissionsCache.set(paymentId, updatedSub);
    if (sub.paymentNumber) BillingService.submissionsCache.set(sub.paymentNumber, updatedSub);
    if (sub.id) BillingService.submissionsCache.set(sub.id, updatedSub);
    return { success: true, submission: updatedSub, invoice: updatedInvoice, receipt: receiptRecord };
  }

  static async rejectPayment(paymentId: string, reason: string, adminUser?: any) {
    const submissions = await BillingService.listPaymentSubmissions();
    const sub = submissions.find((s) => s.paymentNumber === paymentId || s.id === paymentId);
    if (!sub) throw new Error('Payment submission not found');

    const updatedSub = {
      ...sub,
      status: 'Rejected',
      rejectionReason: reason || 'Payment not received in account',
      rejectedBy: adminUser?.name || 'Robert King (Admin)',
      rejectedAt: new Date().toISOString(),
      auditHistory: [
        ...(sub.auditHistory || []),
        {
          date: new Date().toISOString(),
          actor: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: `Payment rejected: ${reason}`,
          status: 'Rejected',
        },
      ],
    };

    try {
      await prisma.auditLog.create({
        data: {
          auditId: `AUD-REJ-${Date.now()}`,
          userId: adminUser?.id,
          userLabel: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: 'PAYMENT_REJECTION',
          target: paymentId,
          beforeAfter: 'Pending Verification -> Rejected',
          reason: JSON.stringify(updatedSub),
        },
      });
    } catch (err: any) {
      console.warn('[BillingService] Reject audit notice:', err?.message);
    }

    BillingService.submissionsCache.set(paymentId, updatedSub);
    return { success: true, submission: updatedSub };
  }

  static async reversePayment(paymentId: string, data: any = {}, adminUser?: any) {
    const submissions = await BillingService.listPaymentSubmissions();
    const sub = submissions.find((s) => s.paymentNumber === paymentId || s.id === paymentId);
    if (!sub) throw new Error('Payment submission not found');

    const reason = data.reason || 'Bounced Check (NSF)';
    const returnedCheckFee = Number(data.returnedCheckFee || 0);

    if (sub.invoiceId) {
      try {
        const inv = await prisma.invoice.findUnique({ where: { id: sub.invoiceId } });
        if (inv) {
          const restoredBalance = Number(inv.balance) + Number(sub.confirmedAmount || sub.amount) + returnedCheckFee;
          const restoredPaid = Math.max(0, Number(inv.paidAmount) - Number(sub.confirmedAmount || sub.amount));
          await prisma.invoice.update({
            where: { id: sub.invoiceId },
            data: {
              balance: restoredBalance,
              paidAmount: restoredPaid,
              status: 'Pending',
              referenceNotes: `Reversed: ${reason} (${paymentId}) + Fee $${returnedCheckFee}`,
            },
          });
        }
      } catch (err: any) {
        console.warn('[BillingService] Reverse invoice restore notice:', err?.message);
      }
    }

    const updatedSub = {
      ...sub,
      status: 'Reversed',
      reversalReason: reason,
      returnedCheckFee,
      reversedBy: adminUser?.name || 'Robert King (Admin)',
      reversedAt: new Date().toISOString(),
      auditHistory: [
        ...(sub.auditHistory || []),
        {
          date: new Date().toISOString(),
          actor: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: `Payment reversed: ${reason} (NSF Fee: $${returnedCheckFee})`,
          status: 'Reversed',
        },
      ],
    };

    try {
      await prisma.auditLog.create({
        data: {
          auditId: `AUD-REV-${Date.now()}`,
          userId: adminUser?.id,
          userLabel: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: 'PAYMENT_REVERSAL',
          target: paymentId,
          beforeAfter: 'Confirmed -> Reversed',
          reason: JSON.stringify(updatedSub),
        },
      });
    } catch (err: any) {
      console.warn('[BillingService] Reverse audit notice:', err?.message);
    }

    BillingService.submissionsCache.set(paymentId, updatedSub);
    return { success: true, submission: updatedSub };
  }

  static async undoRejection(paymentId: string, adminUser?: any) {
    const submissions = await BillingService.listPaymentSubmissions();
    const sub = submissions.find((s) => s.paymentNumber === paymentId || s.id === paymentId);
    if (!sub) throw new Error('Payment submission not found');

    const updatedSub = {
      ...sub,
      status: 'Pending Verification',
      rejectionReason: null,
      undoneBy: adminUser?.name || 'Robert King (Admin)',
      undoneAt: new Date().toISOString(),
      auditHistory: [
        ...(sub.auditHistory || []),
        {
          date: new Date().toISOString(),
          actor: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: 'Rejection undone, reopened for verification',
          status: 'Pending Verification',
        },
      ],
    };

    try {
      await prisma.auditLog.create({
        data: {
          auditId: `AUD-UNDO-${Date.now()}`,
          userId: adminUser?.id,
          userLabel: adminUser?.name ? `${adminUser.name} (${adminUser.role || 'Admin'})` : 'Robert King (Admin)',
          action: 'PAYMENT_UNDO_REJECTION',
          target: paymentId,
          beforeAfter: 'Rejected -> Pending Verification',
          reason: JSON.stringify(updatedSub),
        },
      });
    } catch (err: any) {
      console.warn('[BillingService] Undo rejection audit notice:', err?.message);
    }

    BillingService.submissionsCache.set(paymentId, updatedSub);
    return { success: true, submission: updatedSub };
  }
}
