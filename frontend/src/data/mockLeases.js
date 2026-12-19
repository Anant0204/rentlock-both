import apiClient from '../services/apiClient';

export const getLeases = () => {
  const saved = localStorage.getItem('custom_leases');
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch {
      return [];
    }
  }
  return [];
};

export const archiveLease = (id, archived = true) => {
  updateLease(id, { archived, status: archived ? 'Archived' : 'Active' });
};

export const deleteLease = (id) => {
  if (id) {
    apiClient.delete(`/leases/${id}`).catch((err) => {
      console.warn('[API] Delete lease failed:', err.message);
    });
  }

  const saved = localStorage.getItem('custom_leases');
  if (saved) {
    const customItems = JSON.parse(saved);
    const updated = customItems.filter((p) => String(p.id) !== String(id));
    localStorage.setItem('custom_leases', JSON.stringify(updated));
    try {
      window.dispatchEvent(new Event('rentlock_leases_changed'));
    } catch {}
  }
};

export const updateLease = async (id, data) => {
  const saved = localStorage.getItem('custom_leases');
  const customItems = saved ? JSON.parse(saved) : [];
  const index = customItems.findIndex((p) => String(p.id) === String(id));

  const cleanPayload = {
    ...data,
    id: id || data.id,
    propertyId: data.propertyId ? Number(data.propertyId) : undefined,
    propertyName: data.propertyName,
    unitId: data.unitId ? Number(data.unitId) : undefined,
    unitNumber: data.unitNumber,
    tenantId: data.tenantId ? Number(data.tenantId) : undefined,
    tenantName: data.tenantName,
    tenantEmail: data.tenantEmail || data.coSigners?.[0]?.email,
    startDate: data.startDate,
    endDate: data.endDate,
    monthlyRent: Number(data.monthlyRent || data.rent || 0),
    rent: Number(data.monthlyRent || data.rent || 0),
    securityDeposit: Number(data.deposit || data.securityDeposit || 0),
    deposit: Number(data.deposit || data.securityDeposit || 0),
    status: data.status || 'Draft',
    termsText: data.specialClauses || data.termsText || 'Standard Residential Lease Agreement terms apply.',
  };

  if (index > -1) {
    // Existing lease -> send PUT
    await apiClient.put(`/leases/${id}`, cleanPayload);
    customItems[index] = { ...customItems[index], ...data };
  } else {
    // New lease -> send POST
    const res = await apiClient.post('/leases', cleanPayload);
    const newLease = { id: res?.id || id, ...data, backendId: res?.id, leaseNumber: res?.leaseNumber || data.leaseNumber };
    customItems.unshift(newLease);
  }

  localStorage.setItem('custom_leases', JSON.stringify(customItems));
  try {
    window.dispatchEvent(new Event('rentlock_leases_changed'));
  } catch {}
};

export const mockLeases = getLeases();
