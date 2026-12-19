import { prisma } from '../config/database.js';
import { AuthUserPayload } from '../types/index.js';
import { BillingService } from './billing.service.js';

export class PortalService {
  // -------------------- OWNER PORTAL --------------------
  static async getOwnerOverview(ownerId: number, user?: AuthUserPayload) {
    let ownerUser = null;
    if (ownerId) {
      ownerUser = await prisma.user.findUnique({ where: { id: ownerId } }).catch(() => null);
    }
    const resolvedName = user?.name || ownerUser?.name || '';
    const resolvedEmail = user?.email || ownerUser?.email || '';

    const ownerConditions: any[] = [];
    if (ownerId) {
      ownerConditions.push({ ownerId });
    }
    if (resolvedName) {
      ownerConditions.push({ accessNotes: { contains: `[OWNER:${resolvedName}]` } });
      ownerConditions.push({ accessNotes: { contains: `[OWNER:${resolvedName} ` } });
      ownerConditions.push({ owner: { name: resolvedName } });
    }
    if (resolvedEmail) {
      ownerConditions.push({ owner: { email: resolvedEmail.toLowerCase() } });
    }

    let properties = await prisma.property.findMany({
      where: {
        OR: ownerConditions.length > 0 ? ownerConditions : [{ ownerId }],
      },
      include: {
        units: true,
        expenses: true,
      },
    });

    const totalUnits = properties.reduce((s, p) => s + p.units.length, 0);
    const occupiedUnits = properties.reduce(
      (s, p) => s + p.units.filter((u) => u.status === 'Occupied').length,
      0
    );
    const occupancyRate = totalUnits > 0 ? Number(((occupiedUnits / totalUnits) * 100).toFixed(1)) : 0;

    const totalRevenue = properties.reduce(
      (s, p) =>
        s +
        p.units
          .filter((u) => u.status === 'Occupied')
          .reduce((sum, u) => sum + Number(u.rentAmount || 0), 0),
      0
    );

    const totalExpenses = properties.reduce(
      (s, p) => s + p.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
      0
    );

    const netOperatingIncome = totalRevenue - totalExpenses;
    const portfolioName = resolvedName ? `${resolvedName} Holdings` : 'Portfolio Holdings';

    return {
      portfolioName,
      totalProperties: properties.length,
      totalUnits,
      occupiedUnits,
      occupancyRate,
      monthlyGrossRevenue: totalRevenue,
      monthlyOperatingExpenses: totalExpenses,
      netOperatingIncome,
      cashHeldInReserve: 0.0,
      properties: properties.map((p) => {
        const unitsCount = p.units.length;
        const occ = p.units.filter((u) => u.status === 'Occupied').length;
        const rev = p.units.filter((u) => u.status === 'Occupied').reduce((sum, u) => sum + Number(u.rentAmount || 0), 0);
        return {
          id: p.id,
          name: p.name,
          address: p.address,
          unitsCount,
          totalUnits: unitsCount,
          occupiedUnits: occ,
          monthlyRevenue: rev,
          rent: rev,
        };
      }),
    };
  }

  static async getOwnerDisbursements(ownerId: number) {
    return [];
  }

  static async getOwnerDocuments(ownerId: number) {
    return [];
  }

  static async logDocumentDownload(docId: string, actorName = 'Owner') {
    return prisma.auditLog.create({
      data: {
        auditId: `AUD-${Date.now()}`,
        userLabel: actorName,
        action: 'Downloaded Legal/Tax Document',
        target: docId,
        reason: 'Authorized document download from Owner Financial Portal',
      },
    });
  }

  // -------------------- TENANT PORTAL --------------------
  static async resolveTenant(user: any): Promise<any> {
    const userId = typeof user === 'number' ? user : (user?.id ? Number(user.id) : null);
    const email = typeof user === 'object' && user?.email ? String(user.email).toLowerCase().trim() : null;
    const name = typeof user === 'object' && user?.name ? String(user.name).trim() : null;

    const includeBlock: any = {
      property: true,
      unit: true,
      leases: { where: { status: 'Active' }, take: 1 },
      invoices: { orderBy: { dueDate: 'desc' }, take: 20 },
      securityDeposits: { take: 1 },
    };

    if (userId) {
      const byUser = await prisma.tenant.findUnique({
        where: { userId },
        include: includeBlock,
      });
      if (byUser) return byUser;
    }

    if (email) {
      const byEmail = await prisma.tenant.findFirst({
        where: { email },
        include: includeBlock,
      });
      if (byEmail) return byEmail;
    }

    if (name) {
      const byName = await prisma.tenant.findFirst({
        where: { name },
        include: includeBlock,
      });
      if (byName) return byName;
    }

    return null;
  }

  static async getTenantBalance(user: any) {
    const tenant = await PortalService.resolveTenant(user);

    if (!tenant) {
      return {
        tenant: null,
        currentBalanceDue: 0,
        nextDueDate: null,
        monthlyRent: 0,
        securityDepositHeld: 0,
        openInvoices: [],
        latestSubmission: null,
      };
    }

    const activeLease = tenant.leases?.[0];
    const securityDeposit = tenant.securityDeposits?.[0];
    const monthlyRent = activeLease ? Number(activeLease.monthlyRent) : Number(tenant.unit?.rentAmount || (tenant as any).rent || 0);
    const depHeld = securityDeposit ? Number(securityDeposit.totalHeld) : 0;

    // Filter strictly to pending/overdue invoices to compute genuine live balance
    const pendingInvoices = (tenant.invoices || []).filter(
      (inv: any) => inv.status === 'Pending' || inv.status === 'Overdue'
    );
    let totalBalanceDue = pendingInvoices.reduce((s: number, i: any) => s + Number(i.balance), 0);

    // If tenant has zero invoices ever generated in system, only then initialize to base rent
    if (totalBalanceDue === 0 && (tenant.invoices || []).length === 0 && monthlyRent > depHeld) {
      totalBalanceDue = Math.max(0, monthlyRent - depHeld);
    }

    const openInvoices = pendingInvoices.map((inv: any) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      description: inv.description,
      amount: Number(inv.amount),
      balance: Number(inv.balance),
      dueDate: inv.dueDate,
    }));

    // Fetch latest confirmed receipt from DB
    const latestReceipt = await prisma.receipt.findFirst({
      where: {
        invoice: { tenantId: tenant.id },
      },
      orderBy: { date: 'desc' },
      include: {
        invoice: {
          include: {
            unit: {
              include: { property: true },
            },
          },
        },
      },
    });

    // Fetch tenant's latest payment submission status from DB
    const submissions = await PortalService.getTenantSubmissions(user);
    const latestSubmission = submissions.length > 0 ? submissions[0] : null;

    if (latestSubmission && latestSubmission.status === 'Confirmed' && !latestSubmission.receiptNumber && latestReceipt) {
      latestSubmission.receiptNumber = latestReceipt.receiptNumber;
    }

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        email: tenant.email,
        phone: tenant.phone,
        unitNumber: tenant.unit?.unitNumber || (tenant as any).unitNumber || 'Unassigned',
        propertyName: tenant.property?.name || (tenant as any).propertyName || 'Unassigned Property',
        address: tenant.property?.address || (tenant as any).address || '',
        propertyId: tenant.propertyId,
        leaseStart: activeLease?.startDate || (tenant as any).moveInDate,
        leaseEnd: activeLease?.endDate || (tenant as any).leaseEnd,
      },
      currentBalanceDue: totalBalanceDue,
      nextDueDate: pendingInvoices[0]?.dueDate || activeLease?.startDate || new Date().toISOString().split('T')[0],
      monthlyRent,
      securityDepositHeld: depHeld,
      openInvoices,
      latestSubmission,
      latestReceipt: latestReceipt ? {
        id: latestReceipt.id,
        receiptNumber: latestReceipt.receiptNumber,
        amount: Number(latestReceipt.amount),
        date: latestReceipt.date,
        method: latestReceipt.method,
        invoiceNumber: latestReceipt.invoice?.invoiceNumber,
        propertyName: latestReceipt.invoice?.unit?.property?.name || tenant.property?.name || 'Property',
        unitNumber: latestReceipt.invoice?.unit?.unitNumber || tenant.unit?.unitNumber || 'Unit',
        status: latestReceipt.status,
      } : null,
    };
  }

  static async getTenantSubmissions(user: any) {
    const tenant = await PortalService.resolveTenant(user);
    if (!tenant) return [];

    const allSubmissions = await BillingService.listPaymentSubmissions();
    const tenantEmail = (tenant.email || '').toLowerCase().trim();
    const tenantName = (tenant.name || '').toLowerCase().trim();

    const tenantSubs = allSubmissions.filter((s: any) => {
      const sEmail = (s.tenantEmail || '').toLowerCase().trim();
      const sName = (s.tenantName || '').toLowerCase().trim();
      return (
        s.tenantId === tenant.id ||
        (tenantEmail && sEmail === tenantEmail) ||
        (tenantName && sName === tenantName) ||
        (s.unitId && s.unitId === tenant.unitId)
      );
    });

    tenantSubs.sort((a: any, b: any) => {
      const dateA = new Date(a.verifiedAt || a.confirmedDate || a.submittedAt || a.paymentDate || 0).getTime();
      const dateB = new Date(b.verifiedAt || b.confirmedDate || b.submittedAt || b.paymentDate || 0).getTime();
      return dateB - dateA;
    });

    return tenantSubs;
  }

  static async getTenantReceipts(user: any) {
    const tenant = await PortalService.resolveTenant(user);
    if (!tenant) return [];

    const receipts = await prisma.receipt.findMany({
      where: { invoice: { tenantId: tenant.id } },
      include: {
        invoice: {
          include: { unit: { include: { property: true } } },
        },
      },
      orderBy: { date: 'desc' },
    });

    return receipts.map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      amount: Number(r.amount),
      method: r.method,
      date: r.date,
      status: r.status,
      propertyName: r.invoice?.unit?.property?.name || tenant.property?.name || 'Property',
      unitNumber: r.invoice?.unit?.unitNumber || tenant.unit?.unitNumber || 'Unit',
      tenantName: tenant.name,
      tenantEmail: tenant.email,
      invoiceNumber: r.invoice?.invoiceNumber,
    }));
  }

  static async submitTenantPayment(data: any, user: any) {
    const tenant = await PortalService.resolveTenant(user);
    if (!tenant) {
      return {
        tenant: null,
        currentBalanceDue: 0,
        nextDueDate: null,
        monthlyRent: 0,
        securityDepositHeld: 0,
        openInvoices: [],
      };
    }

    let invoice = null;
    if (data.invoiceId) {
      invoice = await prisma.invoice.findUnique({ where: { id: data.invoiceId } });
    }

    if (!invoice) {
      invoice = await prisma.invoice.findFirst({
        where: {
          tenantId: tenant.id,
          status: { in: ['Pending', 'Overdue'] },
        },
        orderBy: { dueDate: 'asc' },
      });
    }

    if (!invoice) {
      const unitId = tenant.unitId || tenant.leases?.[0]?.unitId;
      if (!unitId) {
        const err: any = new Error('Tenant has no assigned unit to create an invoice.');
        err.statusCode = 400;
        throw err;
      }
      const rentAmt = Math.max(data.amount, Number(tenant.unit?.rentAmount ?? 0));
      const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '');
      const invoiceNumber = `INV-${yearMonth}-${Math.floor(1000 + Math.random() * 9000)}`;
      invoice = await prisma.invoice.create({
        data: {
          invoiceNumber,
          tenantId: tenant.id,
          unitId,
          description: `Base Rent - ${tenant.name}`,
          amount: rentAmt,
          paidAmount: 0,
          balance: rentAmt,
          status: 'Pending',
          dueDate: new Date(),
        },
      });
    }

    const anyTenant = tenant as any;
    const propertyId = tenant.propertyId || anyTenant.unit?.propertyId || (invoice as any).unit?.propertyId || 1;
    const propertyName = anyTenant.unit?.property?.name || anyTenant.property?.name || 'Oakridge Properties LLC';
    const unitNumber = tenant.unit?.unitNumber || 'T2';

    const submission = await BillingService.submitPayment({
      invoiceId: invoice.id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantEmail: tenant.email,
      propertyId,
      propertyName,
      unitId: invoice.unitId,
      unitNumber,
      amount: data.amount,
      paymentMethod: data.paymentMethod || 'Online QR',
      paymentDate: data.paymentDate || new Date().toISOString(),
      referenceMemo: data.referenceMemo || `UNIT ${unitNumber} - RENT - ${new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()}`,
      additionalInfo: data.additionalInfo || '',
      isBeforeDeadline: true,
    }, user);

    return {
      success: true,
      submission,
      status: 'Pending Verification',
      message: 'Payment submitted! Pending landlord verification before funds clear.',
    };
  }

  static async submitTenantWorkOrder(data: any, user: any) {
    let tenant: any = await PortalService.resolveTenant(user);

    if (!tenant) {
      if (user?.email) {
        tenant = await prisma.tenant.findFirst({
          where: { email: String(user.email).toLowerCase().trim() },
          include: { property: true, unit: true },
        });
      }
      if (!tenant && user?.name) {
        tenant = await prisma.tenant.findFirst({
          where: { name: String(user.name).trim() },
          include: { property: true, unit: true },
        });
      }
      if (!tenant) {
        tenant = await prisma.tenant.findFirst({ include: { property: true, unit: true } });
      }
    }

    const firstProp = await prisma.property.findFirst();
    const propId = tenant?.propertyId || firstProp?.id || 1;
    const ticketNumber = `TKT-${Math.floor(1000 + Math.random() * 9000)}`;
    const category = data.category || 'General';
    const isUrgent =
      data.urgency === 'Urgent' ||
      data.priority === 'Urgent' ||
      data.priority === 'Emergency' ||
      data.priority === 'High';
    const priority = isUrgent ? 'Emergency' : 'Medium';
    const desc = (data.description || '').trim();
    const shortTitle = desc.split(/[.!?\n]/)[0].slice(0, 45) || 'Maintenance Request';

    if (desc) {
      const existing = await prisma.maintenanceTicket.findFirst({
        where: {
          description: desc,
          status: { in: ['Open', 'In_Progress', 'Pending_Approval'] },
        },
        include: { property: true, unit: true, tenant: true },
      });
      if (existing) {
        return existing;
      }
    }

    return prisma.maintenanceTicket.create({
      data: {
        ticketNumber,
        propertyId: propId,
        unitId: tenant?.unitId || null,
        tenantId: tenant?.id || null,
        title: shortTitle,
        description: desc,
        category,
        priority,
        status: 'Open',
      },
      include: { property: true, unit: true, tenant: true },
    });
  }

  // -------------------- MANAGER WORKSPACE --------------------
  static async getManagerOverview(managerId: number) {
    const manager = await prisma.user.findUnique({
      where: { id: managerId },
      select: { name: true, email: true },
    });

    const properties = await prisma.property.findMany({
      where: { managerId },
      include: {
        units: true,
        tickets: { where: { status: { in: ['Open', 'In_Progress', 'Pending_Approval'] } } },
        tenants: true,
      },
    });

    const openWorkOrders = properties.reduce((s, p) => s + p.tickets.length, 0);
    const pendingTurnovers = properties.reduce(
      (s, p) => s + p.units.filter((u) => u.status === 'Vacant' || u.status === 'Maintenance').length,
      0
    );

    return {
      managerName: manager?.name || 'Property Manager',
      assignedPropertiesCount: properties.length,
      openWorkOrders,
      pendingTurnovers,
      unreadMessagesCount: 0,
      properties: properties.map((p) => ({
        id: p.id,
        name: p.name,
        address: p.address,
        unitsCount: p.units.length,
        openTicketsCount: p.tickets.length,
      })),
    };
  }

  static async getManagerSchedule(managerId: number) {
    const properties = await prisma.property.findMany({
      where: { managerId },
      select: { id: true, name: true },
    });

    if (properties.length === 0) {
      return [];
    }

    return [
      {
        id: 'SCH-01',
        title: 'Quarterly Fire Extinguisher Inspection',
        property: properties[0].name,
        date: '2026-11-20T09:30:00Z',
        type: 'Inspection',
        technician: 'Vanguard Fire Protection',
      },
      {
        id: 'SCH-02',
        title: 'Move-in Walkthrough Inspection',
        property: properties[0].name,
        date: '2026-11-22T14:00:00Z',
        type: 'Tenant Turnover',
        technician: 'Property Manager',
      },
    ];
  }

  static async updatePropertyAccessNotes(propertyId: number, accessNotes: string) {
    const current = await prisma.property.findUnique({ where: { id: propertyId } });
    if (!current) throw new Error('Property not found');

    // Extract and preserve all critical metadata tags
    const existing = current.accessNotes || '';
    const preservedTags: string[] = [];
    const codeTag = existing.match(/\[CODE:.*?\]/)?.[0];
    const categoryTag = existing.match(/\[CATEGORY:.*?\]/)?.[0];
    const portfolioTag = existing.match(/\[PORTFOLIO:.*?\]/)?.[0];
    const mgrTag = existing.match(/\[MGR:.*?\]/)?.[0];
    const ownerTag = existing.match(/\[OWNER:.*?\]/)?.[0];

    if (codeTag) preservedTags.push(codeTag);
    if (categoryTag) preservedTags.push(categoryTag);
    if (portfolioTag) preservedTags.push(portfolioTag);
    if (mgrTag) preservedTags.push(mgrTag);
    if (ownerTag) preservedTags.push(ownerTag);

    // Clean incoming notes of duplicate tags
    const cleanNotes = (accessNotes || '').replace(/\[(CODE|CATEGORY|PORTFOLIO|MGR|OWNER):.*?\]/g, '').trim();
    const finalNotes = preservedTags.length > 0
      ? `${cleanNotes} ${preservedTags.join(' ')}`.trim()
      : cleanNotes;

    return prisma.property.update({
      where: { id: propertyId },
      data: { accessNotes: finalNotes },
    });
  }

  static async addTenantPrivateNote(tenantId: number, noteText: string) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new Error('Tenant not found');

    const updatedNotes = tenant.privateNotes
      ? `${tenant.privateNotes}\n[${new Date().toISOString().slice(0, 10)}] ${noteText}`
      : `[${new Date().toISOString().slice(0, 10)}] ${noteText}`;

    return prisma.tenant.update({
      where: { id: tenantId },
      data: { privateNotes: updatedNotes },
    });
  }
}
