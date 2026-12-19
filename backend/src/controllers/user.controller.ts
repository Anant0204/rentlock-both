import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database.js';
import { hashPassword } from '../utils/password.js';
import { sendSuccess } from '../utils/response.js';
import { AuthService } from '../services/auth.service.js';

export class UserController {
  static async listOwners(_req: Request, res: Response, next: NextFunction) {
    try {
      const owners = await prisma.user.findMany({
        where: { role: 'owner' },
        include: {
          ownedProperties: { select: { id: true, name: true, city: true } },
        },
      });

      const enriched = owners.map((o) => {
        const propNames = (o.ownedProperties || []).map((p) => p.name);
        return {
          id: o.id,
          name: o.name,
          email: o.email,
          phone: o.phone || '',
          role: o.role,
          ownerType: 'Individual',
          entityName: o.name,
          mailingAddress: '',
          distributionMethod: 'Direct Deposit (ACH)',
          bankAccountMasked: 'Chase (****4821)',
          properties: propNames,
          ownedProperties: o.ownedProperties,
          totalUnits: (o.ownedProperties || []).length,
          sharePercentage: 100,
          distributionsYtd: 0,
          netIncome: 0,
          status: 'Active',
          archived: false,
          hasLogin: true,
          password: '••••••••',
          createdAt: o.createdAt,
        };
      });

      return sendSuccess(res, enriched);
    } catch (error) {
      return next(error);
    }
  }

  static async createOwner(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, email, phone, password } = req.body;
      const cleanEmail = (email || '').toLowerCase().trim();
      const existing = cleanEmail ? await prisma.user.findUnique({ where: { email: cleanEmail } }) : null;

      if (!existing && (!password || !String(password).trim())) {
        const err: any = new Error('Please enter a password.');
        err.statusCode = 400;
        throw err;
      }

      const passwordHash = password && String(password).trim()
        ? await hashPassword(String(password).trim())
        : existing!.passwordHash;

      const user = await prisma.user.upsert({
        where: { email: cleanEmail },
        update: {
          name: name || undefined,
          phone: phone || undefined,
          passwordHash,
          role: 'owner',
        },
        create: {
          name,
          email: cleanEmail,
          phone,
          passwordHash,
          role: 'owner',
        },
      });

      return sendSuccess(res, user, 'Owner created successfully', 201);
    } catch (error) {
      return next(error);
    }
  }

  static async updateOwner(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseInt(req.params.id, 10);
      const { name, email, phone, password } = req.body;

      const dataToUpdate: any = {};
      if (name) dataToUpdate.name = name;
      if (email) dataToUpdate.email = email.toLowerCase().trim();
      if (phone !== undefined) dataToUpdate.phone = phone;
      if (password && password.trim().length >= 4) {
        dataToUpdate.passwordHash = await hashPassword(password.trim());
      }

      const updated = await prisma.user.update({
        where: { id },
        data: dataToUpdate,
      });

      return sendSuccess(res, updated, 'Owner profile updated successfully');
    } catch (error) {
      return next(error);
    }
  }

  static async deleteOwner(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseInt(req.params.id, 10);
      await prisma.broadcast.deleteMany({ where: { sentByUserId: id } }).catch(() => {});
      await prisma.userPermission.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.property.updateMany({ where: { ownerId: id }, data: { ownerId: null } }).catch(() => {});

      await prisma.user.delete({ where: { id } });
      return sendSuccess(res, { id }, 'Owner deleted successfully');
    } catch (error) {
      return next(error);
    }
  }

  static async listManagers(_req: Request, res: Response, next: NextFunction) {
    try {
      const managers = await prisma.user.findMany({
        where: { role: 'manager' },
        include: {
          managedProperties: { select: { id: true, name: true, city: true } },
          permissions: true,
        },
      });

      const deactivatedSet = await AuthService.getDeactivatedEmailSet();
      const enriched = managers.map((m) => {
        const isDeactivated = deactivatedSet.has((m.email || '').trim().toLowerCase());
        const propNames = (m.managedProperties || []).map((p) => p.name);
        return {
          id: m.id,
          name: m.name,
          email: m.email,
          phone: m.phone || '+1 (718) 555-0192',
          role: m.role,
          title: 'Senior Property Manager',
          spendingCap: 1000,
          spendingLimit: 1000,
          properties: propNames,
          managedProperties: m.managedProperties,
          permissions: m.permissions,
          employmentType: 'Full-Time',
          shift: 'Day (8 AM–5 PM)',
          status: isDeactivated ? 'Deactivated' : 'Active',
          activeWorkOrders: 0,
          attendance: 100,
          rating: 5.0,
          archived: isDeactivated,
          createdAt: m.createdAt,
        };
      });

      return sendSuccess(res, enriched);
    } catch (error) {
      return next(error);
    }
  }

  static async syncManagerProperties(managerId: number, propList: any[]) {
    try {
      const normalized = (propList || [])
        .map((p) => {
          if (typeof p === 'object' && p !== null) return String(p.name || p.id || '').trim();
          return String(p || '').trim();
        })
        .filter(Boolean);

      const matchingProps = await prisma.property.findMany({
        where: {
          OR: [
            { name: { in: normalized } },
            { id: { in: normalized.map((n) => parseInt(n, 10)).filter((n) => !isNaN(n)) } },
          ],
        },
        select: { id: true, name: true },
      });

      const matchingIds = matchingProps.map((p) => p.id);

      // Remove this manager from any properties that are not in the new list
      await prisma.property.updateMany({
        where: {
          managerId,
          id: { notIn: matchingIds.length > 0 ? matchingIds : [-1] },
        },
        data: { managerId: null },
      });

      // Assign this manager to all matching properties
      if (matchingIds.length > 0) {
        await prisma.property.updateMany({
          where: {
            id: { in: matchingIds },
          },
          data: { managerId },
        });
      }
    } catch (err: any) {
      console.warn('[API] syncManagerProperties notice:', err.message);
    }
  }

  static async createManager(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, email, phone, password, properties, assignedProperties } = req.body;
      const cleanEmail = (email || '').toLowerCase().trim();
      const existing = cleanEmail ? await prisma.user.findUnique({ where: { email: cleanEmail } }) : null;

      if (!existing && (!password || !String(password).trim())) {
        const err: any = new Error('Please enter a password.');
        err.statusCode = 400;
        throw err;
      }

      const passwordHash = password && String(password).trim()
        ? await hashPassword(String(password).trim())
        : existing!.passwordHash;

      const user = await prisma.user.upsert({
        where: { email: cleanEmail },
        update: {
          name: name || undefined,
          phone: phone || undefined,
          passwordHash,
          role: 'manager',
        },
        create: {
          name,
          email: cleanEmail,
          phone,
          passwordHash,
          role: 'manager',
        },
      });

      const propList = assignedProperties || properties;
      if (Array.isArray(propList)) {
        await UserController.syncManagerProperties(user.id, propList);
      }

      return sendSuccess(res, user, 'Manager registered successfully', 201);
    } catch (error) {
      return next(error);
    }
  }

  static async updateManager(req: Request, res: Response, next: NextFunction) {
    try {
      const rawId = req.params.id;
      const numericId = parseInt(rawId, 10);
      const { name, email, phone, password, properties, assignedProperties } = req.body;
      const cleanEmail = email ? email.toLowerCase().trim() : undefined;

      let user = null;
      if (!isNaN(numericId)) {
        user = await prisma.user.findUnique({ where: { id: numericId } });
      }
      if (!user && cleanEmail) {
        user = await prisma.user.findUnique({ where: { email: cleanEmail } });
      }

      const dataToUpdate: any = {};
      if (name) dataToUpdate.name = name;
      if (cleanEmail) dataToUpdate.email = cleanEmail;
      if (phone) dataToUpdate.phone = phone;
      if (password && String(password).trim()) {
        dataToUpdate.passwordHash = await hashPassword(String(password).trim());
      }

      if (user) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: dataToUpdate,
        });
      } else if (cleanEmail) {
        if (!password || !String(password).trim()) {
          const err: any = new Error('Please enter a password.');
          err.statusCode = 400;
          throw err;
        }
        user = await prisma.user.create({
          data: {
            name: name || 'Property Manager',
            email: cleanEmail,
            phone: phone || undefined,
            passwordHash: await hashPassword(String(password).trim()),
            role: 'manager',
          },
        });
      }

      const propList = assignedProperties || properties;
      if (user && Array.isArray(propList)) {
        await UserController.syncManagerProperties(user.id, propList);
      }

      if (req.body.archived === true || req.body.status === 'Archived' || req.body.status === 'Deactivated') {
        const targetEmail = cleanEmail || user?.email;
        if (targetEmail) await AuthService.deactivateUser(targetEmail);
      } else if (req.body.archived === false || req.body.status === 'Active') {
        const targetEmail = cleanEmail || user?.email;
        if (targetEmail) await AuthService.activateUser(targetEmail);
      }

      return sendSuccess(res, user, 'Manager updated successfully');
    } catch (error) {
      return next(error);
    }
  }

  static async deleteManager(req: Request, res: Response, next: NextFunction) {
    try {
      const rawId = req.params.id;
      const numericId = parseInt(rawId, 10);
      const queryEmail = req.query.email ? String(req.query.email).toLowerCase().trim() : undefined;

      let targetUser = null;
      if (!isNaN(numericId) && numericId > 0) {
        targetUser = await prisma.user.findUnique({ where: { id: numericId } });
      }
      if (!targetUser && queryEmail) {
        targetUser = await prisma.user.findUnique({ where: { email: queryEmail } });
      }

      const userId = targetUser?.id || (!isNaN(numericId) && numericId > 0 ? numericId : null);

      if (userId) {
        // Safe dissociation: unassign properties managed by this manager rather than deleting them
        await prisma.property.updateMany({
          where: { managerId: userId },
          data: { managerId: null },
        }).catch(() => {});

        await prisma.userPermission.deleteMany({ where: { userId } }).catch(() => {});
        await prisma.broadcast.deleteMany({ where: { sentByUserId: userId } }).catch(() => {});

        if (targetUser) {
          await prisma.user.delete({ where: { id: userId } }).catch(() => {});
        }
      }

      const emailToClear = targetUser?.email || queryEmail;
      if (emailToClear) {
        await AuthService.activateUser(emailToClear);
      }

      return sendSuccess(res, { id: userId }, 'Manager deleted successfully');
    } catch (error) {
      return next(error);
    }
  }

  // -------------------- ADMIN USERS MANAGEMENT --------------------
  private static async getPrimaryAdminId(): Promise<number | null> {
    const primary = await prisma.user.findFirst({
      where: { role: 'admin' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return primary?.id ?? null;
  }

  static async listAdmins(_req: Request, res: Response, next: NextFunction) {
    try {
      const admins = await prisma.user.findMany({
        where: { role: 'admin' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          createdAt: true,
        },
      });

      const primaryAdminId = admins[0]?.id ?? null;
      const deactivatedSet = await AuthService.getDeactivatedEmailSet();
      const enriched = admins.map((a) => {
        const isDeactivated = deactivatedSet.has((a.email || '').trim().toLowerCase());
        return {
          ...a,
          isPrimary: a.id === primaryAdminId,
          status: isDeactivated ? 'Deactivated' : 'Active',
          archived: isDeactivated,
        };
      });

      return sendSuccess(res, enriched);
    } catch (error) {
      return next(error);
    }
  }

  static async createAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const primaryAdminId = await UserController.getPrimaryAdminId();
      if (primaryAdminId && req.user?.id !== primaryAdminId) {
        const err: any = new Error('Only the Primary Admin can add new Admin accounts.');
        err.statusCode = 403;
        throw err;
      }

      const { name, email, phone, password } = req.body;
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '').trim();

      if (cleanName.length < 2) {
        const err: any = new Error('Admin full name must be at least 2 characters.');
        err.statusCode = 400;
        throw err;
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        const err: any = new Error('Valid email address is required.');
        err.statusCode = 400;
        throw err;
      }
      if (cleanPassword.length < 6) {
        const err: any = new Error('Please enter a password (minimum 6 characters).');
        err.statusCode = 400;
        throw err;
      }

      const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
      if (existing) {
        const err: any = new Error('An account with this email already exists.');
        err.statusCode = 409;
        throw err;
      }

      const passwordHash = await hashPassword(cleanPassword);
      const created = await prisma.user.create({
        data: {
          name: cleanName,
          email: cleanEmail,
          phone: phone ? String(phone).trim() : null,
          passwordHash,
          role: 'admin',
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          createdAt: true,
        },
      });

      await prisma.auditLog.create({
        data: {
          auditId: `AUD-ADM-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          userId: req.user?.id,
          userLabel: req.user?.name ? `${req.user.name} (Admin)` : 'Admin',
          action: 'ADMIN_CREATED',
          target: `${created.name} (${created.email})`,
          beforeAfter: 'Created new Admin account with full system access',
          reason: 'Added by existing administrator',
        },
      }).catch(() => {});

      return sendSuccess(res, { ...created, status: 'Active', archived: false }, 'Admin account created successfully', 201);
    } catch (error) {
      return next(error);
    }
  }

  static async updateAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const primaryAdminId = await UserController.getPrimaryAdminId();
      if (primaryAdminId && req.user?.id !== primaryAdminId) {
        const err: any = new Error('Only the Primary Admin can edit or deactivate Admin accounts.');
        err.statusCode = 403;
        throw err;
      }

      const id = parseInt(req.params.id, 10);
      if (isNaN(id) || id <= 0) {
        const err: any = new Error('Invalid admin ID.');
        err.statusCode = 400;
        throw err;
      }

      const target = await prisma.user.findUnique({ where: { id } });
      if (!target || target.role !== 'admin') {
        const err: any = new Error('Admin user not found.');
        err.statusCode = 404;
        throw err;
      }

      const { name, email, phone, password, status, archived } = req.body;
      const wantsDeactivate = archived === true || status === 'Deactivated' || status === 'Archived';
      const wantsActivate = archived === false || status === 'Active';

      if (wantsDeactivate && (req.user?.id === id || id === primaryAdminId)) {
        const err: any = new Error('The Primary Admin account cannot be deactivated.');
        err.statusCode = 400;
        throw err;
      }

      if (wantsDeactivate) {
        const allAdmins = await prisma.user.findMany({ where: { role: 'admin' }, select: { id: true, email: true } });
        const deactivatedSet = await AuthService.getDeactivatedEmailSet();
        const activeAdmins = allAdmins.filter((a) => !deactivatedSet.has(a.email.toLowerCase()));
        if (activeAdmins.length <= 1 && activeAdmins.some((a) => a.id === id)) {
          const err: any = new Error('Cannot deactivate the last active admin account.');
          err.statusCode = 400;
          throw err;
        }
      }

      const dataToUpdate: any = {};
      if (name && String(name).trim().length >= 2) dataToUpdate.name = String(name).trim();
      if (email && String(email).trim().includes('@')) dataToUpdate.email = String(email).trim().toLowerCase();
      if (phone !== undefined) dataToUpdate.phone = phone ? String(phone).trim() : null;
      if (password && String(password).trim()) {
        if (String(password).trim().length < 6) {
          const err: any = new Error('Password must be at least 6 characters.');
          err.statusCode = 400;
          throw err;
        }
        dataToUpdate.passwordHash = await hashPassword(String(password).trim());
      }

      const updated = await prisma.user.update({
        where: { id },
        data: dataToUpdate,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          createdAt: true,
        },
      });

      if (wantsDeactivate) {
        await AuthService.deactivateUser(updated.email);
      } else if (wantsActivate) {
        await AuthService.activateUser(updated.email);
      }

      const isDeactivated = await AuthService.isUserDeactivated(updated.email);

      await prisma.auditLog.create({
        data: {
          auditId: `AUD-ADM-UPD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          userId: req.user?.id,
          userLabel: req.user?.name ? `${req.user.name} (Admin)` : 'Admin',
          action: 'ADMIN_UPDATED',
          target: `${updated.name} (${updated.email})`,
          beforeAfter: `Status: ${isDeactivated ? 'Deactivated' : 'Active'}`,
          reason: 'Updated admin account details',
        },
      }).catch(() => {});

      return sendSuccess(
        res,
        { ...updated, status: isDeactivated ? 'Deactivated' : 'Active', archived: isDeactivated },
        'Admin account updated successfully'
      );
    } catch (error) {
      return next(error);
    }
  }

  static async deleteAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const primaryAdminId = await UserController.getPrimaryAdminId();
      if (primaryAdminId && req.user?.id !== primaryAdminId) {
        const err: any = new Error('Only the Primary Admin can delete Admin accounts.');
        err.statusCode = 403;
        throw err;
      }

      const id = parseInt(req.params.id, 10);
      if (isNaN(id) || id <= 0) {
        const err: any = new Error('Invalid admin ID.');
        err.statusCode = 400;
        throw err;
      }

      if (req.user?.id === id || id === primaryAdminId) {
        const err: any = new Error('The Primary Admin account cannot be deleted.');
        err.statusCode = 400;
        throw err;
      }

      const target = await prisma.user.findUnique({ where: { id } });
      if (!target || target.role !== 'admin') {
        const err: any = new Error('Admin user not found.');
        err.statusCode = 404;
        throw err;
      }

      const allAdmins = await prisma.user.findMany({ where: { role: 'admin' }, select: { id: true, email: true } });
      const deactivatedSet = await AuthService.getDeactivatedEmailSet();
      const activeAdmins = allAdmins.filter((a) => !deactivatedSet.has(a.email.toLowerCase()));
      if (activeAdmins.length <= 1 && activeAdmins.some((a) => a.id === id)) {
        const err: any = new Error('Cannot delete the last active admin account.');
        err.statusCode = 400;
        throw err;
      }

      await prisma.userPermission.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.broadcast.deleteMany({ where: { sentByUserId: id } }).catch(() => {});
      await prisma.user.delete({ where: { id } });
      await AuthService.activateUser(target.email);

      await prisma.auditLog.create({
        data: {
          auditId: `AUD-ADM-DEL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          userId: req.user?.id,
          userLabel: req.user?.name ? `${req.user.name} (Admin)` : 'Admin',
          action: 'ADMIN_DELETED',
          target: `${target.name} (${target.email})`,
          beforeAfter: 'Admin account removed',
          reason: 'Deleted by administrator',
        },
      }).catch(() => {});

      return sendSuccess(res, { id }, 'Admin account deleted successfully');
    } catch (error) {
      return next(error);
    }
  }
}
