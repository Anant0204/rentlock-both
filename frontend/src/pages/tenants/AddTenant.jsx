import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, User, Building2, ArrowLeft, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '../../components/shared/PageHeader';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Button from '../../components/ui/Button';
import apiClient from '../../services/apiClient';
import { getProperties } from '../../data/mockProperties';
import { getUnits } from '../../data/mockUnits';
import { getTenants, saveTenantLocal, updateTenant } from '../../data/mockTenants';
import { formatUsd } from '../../utils/formatters';

export default function AddTenant() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [propertiesList, setPropertiesList] = useState([]);
  const [unitsList, setUnitsList] = useState([]);

  useEffect(() => {
    apiClient.get('/properties?limit=100').then((res) => {
      const items = res?.items || res;
      if (Array.isArray(items)) {
        setPropertiesList(items.filter((p) => !p.archived));
      }
    }).catch((err) => {
      console.warn('[AddTenant] Failed to load properties from backend:', err?.message);
      toast.error('Failed to load properties from database.');
    });

    apiClient.get('/units?limit=100').then((res) => {
      const items = res?.items || res;
      if (Array.isArray(items)) {
        setUnitsList(items.filter((u) => !u.archived));
      }
    }).catch((err) => {
      console.warn('[AddTenant] Failed to load units from backend:', err?.message);
      toast.error('Failed to load units from database.');
    });
  }, []);

  const [selectedProperty, setSelectedProperty] = useState(() => propertiesList[0]?.name || '');

  useEffect(() => {
    if (propertiesList.length > 0 && (!selectedProperty || !propertiesList.some((p) => p.name === selectedProperty))) {
      setSelectedProperty(propertiesList[0].name);
    }
  }, [propertiesList, selectedProperty]);

  const allPropertyUnits = useMemo(() => {
    const propObj = propertiesList.find((p) => p.name === selectedProperty);
    return unitsList.filter(
      (u) =>
        u.propertyName === selectedProperty || (propObj && String(u.propertyId) === String(propObj.id))
    );
  }, [unitsList, selectedProperty, propertiesList]);

  const [isCustomUnit, setIsCustomUnit] = useState(false);
  const [customUnitNumber, setCustomUnitNumber] = useState('');
  const [selectedUnit, setSelectedUnit] = useState(() => allPropertyUnits[0]?.unitNumber || '');

  useEffect(() => {
    if (allPropertyUnits.length > 0 && (!selectedUnit || (!isCustomUnit && !allPropertyUnits.some((u) => u.unitNumber === selectedUnit)))) {
      setSelectedUnit(allPropertyUnits[0].unitNumber);
    }
  }, [allPropertyUnits, selectedUnit, isCustomUnit]);

  const [form, setForm] = useState({
    name: '',
    mobile: '',
    email: '',
    password: '',
    dob: '',
    smsOptIn: true,
    address: '',
    rent: allPropertyUnits[0]?.rent ? String(allPropertyUnits[0].rent) : (propertiesList.length > 0 ? '2000' : ''),
    deposit: allPropertyUnits[0]?.deposit ? String(allPropertyUnits[0].deposit) : (propertiesList.length > 0 ? '2000' : ''),
    notes: '',
  });

  const handlePropertyChange = (propName) => {
    setSelectedProperty(propName);
    const propObj = propertiesList.find((p) => p.name === propName);
    const nextUnits = unitsList.filter(
      (u) =>
        u.propertyName === propName || (propObj && String(u.propertyId) === String(propObj.id))
    );
    setIsCustomUnit(false);
    setCustomUnitNumber('');
    const firstUnit = nextUnits[0];
    setSelectedUnit(firstUnit?.unitNumber || '');
    if (firstUnit) {
      setForm((prev) => ({
        ...prev,
        rent: String(firstUnit.rent || firstUnit.rentAmount || prev.rent),
        deposit: String(firstUnit.deposit || firstUnit.depositAmount || prev.deposit),
      }));
    }
  };

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      toast.error('Resident full legal name is required.');
      return;
    }
    if (!form.email.trim()) {
      toast.error('Valid email address is required.');
      return;
    }

    const chosenUnit = isCustomUnit ? customUnitNumber.trim() : selectedUnit.trim();
    const cleanUnit = (chosenUnit && chosenUnit !== 'Unassigned' && !chosenUnit.includes('Assign Later'))
      ? chosenUnit
      : '';

    const propObj = propertiesList.find((p) => p.name === selectedProperty) || propertiesList[0];
    const unitObj = unitsList.find(
      (u) =>
        (u.propertyName === selectedProperty || String(u.propertyId) === String(propObj?.id)) &&
        String(u.unitNumber) === String(cleanUnit)
    );

    setIsSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.mobile?.trim() || '+1 (347) 555-0190',
        mobile: form.mobile?.trim() || '+1 (347) 555-0190',
        password: form.password?.trim() || 'demo123',
        propertyId: propObj ? Number(propObj.id) : undefined,
        propertyName: selectedProperty || propObj?.name,
        unitId: unitObj ? Number(unitObj.id) : undefined,
        unitNumber: cleanUnit || undefined,
        status: 'Active',
        rent: Number(form.rent) || 0,
        rentAmount: Number(form.rent) || 0,
        deposit: Number(form.deposit) || 0,
        depositAmount: Number(form.deposit) || 0,
        moveInDate: new Date().toISOString().slice(0, 10),
        privateNotes: form.notes
          ? `${form.notes} [DEPOSIT:${form.deposit || 0}] [RENT:${form.rent || 0}]`
          : `Added via Tenant Onboarding Wizard. [DEPOSIT:${form.deposit || 0}] [RENT:${form.rent || 0}]`,
        createPortalLogin: true,
      };

      const res = await apiClient.post('/tenants', payload);
      const created = res?.data || res;

      const tenantId = created?.id || Date.now();
      saveTenantLocal({
        id: tenantId,
        name: form.name.trim(),
        mobile: form.mobile || '+1 (347) 555-0190',
        email: form.email.trim().toLowerCase(),
        password: form.password?.trim() || 'demo123',
        dob: form.dob || '1992-01-15',
        address: form.address || `${propObj?.address || ''}${cleanUnit ? `, Unit ${cleanUnit}` : ''}`,
        propertyId: propObj?.id || 1,
        propertyName: selectedProperty || 'Sunrise Residency',
        unitId: unitObj?.id || null,
        unitNumber: cleanUnit || 'Unassigned',
        moveInDate: new Date().toISOString().slice(0, 10),
        leaseEnd: '2027-11-30',
        status: 'Active',
        smsOptIn: form.smsOptIn,
        notes: form.notes || 'Added via Tenant Onboarding Wizard.',
        ...created,
        rent: Number(form.rent) || Number(created?.rent) || 0,
        deposit: Number(form.deposit) || Number(created?.deposit) || 0,
        trustDepositHeld: Number(form.deposit) || Number(created?.deposit) || 0,
        dueAmount: Number(form.rent) || Number(created?.rent) || 0,
      });

      toast.success(`${form.name} enrolled and saved to database!`);
      navigate('/tenants');
    } catch (err) {
      console.error('Backend API create tenant failed:', err);
      const errMsg = err?.message || 'Failed to save tenant. Please ensure backend server and XAMPP MySQL are running.';
      toast.error(`Database Error: ${errMsg}`, { duration: 6000 });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        title="Add Tenant / Resident"
        subtitle="U.S. resident enrollment with portal login, lease terms, and unit assignment."
        onBack={() => navigate('/tenants')}
        steps={['Identity', 'Unit & Terms', 'Review & Enroll']}
        currentStep={step}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-6 md:p-8 space-y-6">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-indigo-700 font-bold text-sm">
                <User className="w-4 h-4" /> Step 1: Primary Resident Contact
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="Full Legal Name *" placeholder="e.g. Jordan Alvarez" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <Input label="U.S. Mobile Phone *" placeholder="+1 (347) 555-0190" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
                <Input label="Email Address *" type="email" placeholder="resident@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <Input
                  label="Tenant Login Password *"
                  type="password"
                  placeholder="Set password (e.g. demo123)"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  helperText="Resident will use this password to sign into the Tenant Portal."
                />
                <Input label="Date of Birth" type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
              </div>
              <Input label="Prior U.S. Street Address" placeholder="Street, Apt, City, State, ZIP" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-indigo-700 font-bold text-sm">
                <Building2 className="w-4 h-4" /> Step 2: Property & Unit Assignment
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Property"
                  value={selectedProperty}
                  options={propertiesList.length > 0 ? propertiesList.map((p) => p.name) : ['None Available — Create Property First']}
                  onChange={(e) => handlePropertyChange(e.target.value)}
                />

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-gray-700">Assigned Unit</label>
                    <button
                      type="button"
                      onClick={() => setIsCustomUnit(!isCustomUnit)}
                      className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                    >
                      {isCustomUnit ? '← Pick from list' : '+ Custom Unit #'}
                    </button>
                  </div>
                  {isCustomUnit ? (
                    <Input
                      placeholder="e.g. 101, Unit 2, r-2"
                      value={customUnitNumber}
                      onChange={(e) => {
                        setCustomUnitNumber(e.target.value);
                        setSelectedUnit(e.target.value);
                      }}
                    />
                  ) : (
                    <select
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                      value={selectedUnit}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          setIsCustomUnit(true);
                        } else {
                          setSelectedUnit(val);
                          const picked = allPropertyUnits.find((u) => u.unitNumber === val);
                          if (picked) {
                            setForm((prev) => ({
                              ...prev,
                              rent: String(picked.rent || picked.rentAmount || prev.rent),
                              deposit: String(picked.deposit || picked.depositAmount || prev.deposit),
                            }));
                          }
                        }
                      }}
                    >
                      {allPropertyUnits.length === 0 && (
                        <option value="">No existing units</option>
                      )}
                      {allPropertyUnits.map((u) => (
                        <option key={u.id || u.unitNumber} value={u.unitNumber}>
                          Unit {u.unitNumber} {u.status ? `(${u.status})` : ''}
                        </option>
                      ))}
                      <option value="__custom__">+ Enter New / Custom Unit Number...</option>
                      <option value="Unassigned">Assign Later (Unassigned)</option>
                    </select>
                  )}
                </div>

                <Input label="Target Monthly Rent (USD)" type="number" value={form.rent} onChange={(e) => setForm({ ...form, rent: e.target.value })} />
                <Input label="Security Deposit Held in Trust (USD)" type="number" value={form.deposit} onChange={(e) => setForm({ ...form, deposit: e.target.value })} />
              </div>
              <Input label="Internal Operational Notes (Staff Only)" placeholder="Gate notes, pet details, move-in timing..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4" /> Step 3: Review Resident Enrollment
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-gray-50 border border-gray-200 text-sm">
                <div><p className="text-xs text-gray-500">Name</p><p className="font-bold text-gray-900">{form.name || '—'}</p></div>
                <div><p className="text-xs text-gray-500">Phone / Email</p><p className="font-bold text-gray-900">{form.mobile || '—'} · {form.email || '—'}</p></div>
                <div><p className="text-xs text-gray-500">Login Password</p><p className="font-bold text-gray-900">{form.password ? '•••••••• (Custom)' : 'demo123 (Default)'}</p></div>
                <div><p className="text-xs text-gray-500">Property & Unit</p><p className="font-bold text-indigo-700">{selectedProperty ? `${selectedProperty} · ${isCustomUnit ? customUnitNumber || 'Unassigned' : selectedUnit || 'Unassigned'}` : 'Unassigned'}</p></div>
                <div className="sm:col-span-2"><p className="text-xs text-gray-500">Rent / Trust Deposit</p><p className="font-bold text-gray-900">{form.rent ? formatUsd(form.rent) : '—'} / {form.deposit ? formatUsd(form.deposit) : '—'}</p></div>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
            <Button variant="secondary" icon={ArrowLeft} disabled={step === 1 || isSubmitting} onClick={() => setStep((s) => Math.max(1, s - 1))}>
              Back
            </Button>
            {step < 3 ? (
              <Button icon={ArrowRight} onClick={() => setStep((s) => Math.min(3, s + 1))}>
                Continue
              </Button>
            ) : (
              <Button icon={CheckCircle2} onClick={handleSubmit} disabled={isSubmitting}>
                {isSubmitting ? 'Enrolling Resident...' : 'Complete Enrollment'}
              </Button>
            )}
          </div>
        </Card>

        <Card className="p-6 h-fit space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-bold">
              {form.name ? form.name.slice(0, 2).toUpperCase() : 'NT'}
            </div>
            <div className="overflow-hidden">
              <p className="text-sm font-black text-gray-900 truncate">{form.name || 'New Resident'}</p>
              <p className="text-xs text-gray-500 truncate">{form.email || 'Resident'}</p>
            </div>
          </div>
          <div className="space-y-2.5 text-xs border-t border-gray-100 pt-3">
            <div className="flex justify-between"><span className="text-gray-500">Property</span><span className="font-bold text-gray-800">{selectedProperty || 'Unassigned'}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Unit</span><span className="font-bold text-indigo-600">{selectedUnit || 'Unassigned'}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Monthly Rent</span><span className="font-bold text-gray-900">{form.rent ? formatUsd(form.rent) : '—'}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Trust Deposit</span><span className="font-bold text-gray-900">{form.deposit ? formatUsd(form.deposit) : '—'}</span></div>
          </div>
          <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-100 text-[11px] text-purple-800 leading-relaxed">
            Once enrolled, draft a formal U.S. lease agreement from Leases → Create Lease so recurring invoices and trust deposit rules link cleanly.
          </div>
        </Card>
      </div>
    </div>
  );
}
