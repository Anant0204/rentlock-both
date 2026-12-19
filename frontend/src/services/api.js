import apiClient from './apiClient';

// Helper to create an API connected service
const createConnectedService = (endpoint) => ({
  getAll: async (params = {}) => {
    const res = await apiClient.get(endpoint, params);
    const items = res?.items || res;
    return Array.isArray(items) ? items : [];
  },

  getById: async (id) => {
    const res = await apiClient.get(`${endpoint}/${id}`);
    return res?.data || res;
  },

  create: async (data) => {
    const res = await apiClient.post(endpoint, data);
    return res?.data || res;
  },

  update: async (id, data) => {
    const res = await apiClient.put(`${endpoint}/${id}`, data);
    return res?.data || res;
  },

  delete: async (id) => {
    await apiClient.delete(`${endpoint}/${id}`);
    return { success: true, id };
  },
});

export const propertyService = createConnectedService('/properties');
export const unitService = createConnectedService('/units');
export const tenantService = createConnectedService('/tenants');
export const leaseService = createConnectedService('/leases');
export const invoiceService = createConnectedService('/invoices');
export const expenseService = createConnectedService('/expenses');
export const complaintService = createConnectedService('/maintenance');
export const ownerService = createConnectedService('/owners');
export const managerService = createConnectedService('/managers');

export const reportService = {
  getSummary: async () => apiClient.get('/reports/summary'),
  getRevenueByMonth: async () => apiClient.get('/reports/revenue-by-month'),
  getOccupancy: async () => apiClient.get('/reports/occupancy'),
  getExpenseByCategory: async () => apiClient.get('/reports/expenses-by-category'),
  getCollectionEfficiency: async () => apiClient.get('/reports/collection-efficiency'),
};

export const authService = {
  login: async (email, password, role) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanRole = role === 'super_admin' ? 'admin' : (role || 'admin');

    const isDeactivated = (u) => {
      if (!u) return false;
      return (
        u.archived === true ||
        u.status === 'Archived' ||
        u.status === 'Inactive' ||
        u.status === 'Deactivated' ||
        u.isActive === false
      );
    };

    // Attempt real API authentication with backend server
    try {
      const authRes = await apiClient.post('/auth/login', {
        email: cleanEmail || `${cleanRole}@rentlock.com`,
        password: password || '',
        role: cleanRole,
      });

      if (authRes && authRes.user && authRes.tokens) {
        if (isDeactivated(authRes.user)) {
          throw new Error(`Account Deactivated: ${cleanEmail} is currently deactivated. Login is disabled.`);
        }

        localStorage.setItem('pm_token', authRes.tokens.accessToken);
        localStorage.setItem('pm_refresh_token', authRes.tokens.refreshToken);
        if (authRes.permissions) {
          localStorage.setItem('pm_user_permissions', JSON.stringify(authRes.permissions));
        }
        return {
          user: authRes.user,
          token: authRes.tokens.accessToken,
          refreshToken: authRes.tokens?.refreshToken,
          permissions: authRes.permissions,
        };
      }
      throw new Error('Invalid authentication response from server');
    } catch (apiErr) {
      console.error('Backend /auth/login connection or credential error:', apiErr);
      throw apiErr;
    }
  },

  logout: async () => {
    const token = localStorage.getItem('pm_token');
    localStorage.removeItem('pm_token');
    localStorage.removeItem('pm_refresh_token');
    localStorage.removeItem('pm_user_permissions');
    localStorage.removeItem('pm_user');

    if (token) {
      try {
        await apiClient.post('/auth/logout');
      } catch {
        // Silently catch and never re-trigger errors
      }
    }
    return { success: true };
  },

  getCurrentProfile: async () => {
    try {
      return await apiClient.get('/auth/me');
    } catch {
      const saved = localStorage.getItem('pm_user');
      return saved ? JSON.parse(saved) : null;
    }
  },

  changePassword: async (currentPassword, newPassword) => {
    const res = await apiClient.post('/auth/change-password', { currentPassword, newPassword });
    try {
      const userStr = localStorage.getItem('pm_user');
      if (userStr) {
        const u = JSON.parse(userStr);
        if (u && u.email) {
          const emailLower = u.email.trim().toLowerCase();
          const mgrs = JSON.parse(localStorage.getItem('custom_managers') || '[]');
          let updatedMgr = false;
          const newMgrs = mgrs.map((m) => {
            if (m.email && m.email.trim().toLowerCase() === emailLower) {
              updatedMgr = true;
              return { ...m, password: newPassword };
            }
            return m;
          });
          if (updatedMgr) localStorage.setItem('custom_managers', JSON.stringify(newMgrs));

          const owners = JSON.parse(localStorage.getItem('custom_owners') || '[]');
          let updatedOwner = false;
          const newOwners = owners.map((o) => {
            if (o.email && o.email.trim().toLowerCase() === emailLower) {
              updatedOwner = true;
              return { ...o, password: newPassword };
            }
            return o;
          });
          if (updatedOwner) localStorage.setItem('custom_owners', JSON.stringify(newOwners));
        }
      }
    } catch {
      // ignore local sync errors
    }
    return res;
  },
};
