import { useState, useEffect } from 'react';
import {
  CreditCard, DollarSign, QrCode, Upload, Trash2, Save,
  CheckCircle2, AlertCircle, Building2, Smartphone, FileCheck
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import apiClient from '../../services/apiClient';
import toast from 'react-hot-toast';

export default function PropertyPaymentMethodsTab({ propertyId, propertyName, propertyAddress }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const cleanName = propertyName || 'Property Management';
  const cleanAddress = propertyAddress || (propertyName ? `${propertyName} Leasing Office` : 'Leasing Office');
  const emailSlug = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');

  const defaultMethods = {
    zelle: {
      isEnabled: true,
      recipientName: `${cleanName} LLC`,
      zelleEmailOrPhone: `zelle@${emailSlug || 'rentlock'}.pm`,
      qrCodeUrl: '',
      instructions: 'Send rent via Zelle from your banking app. Include your payment reference in the Zelle memo before sending.',
    },
    cashApp: {
      isEnabled: true,
      recipientName: `${cleanName} LLC`,
      cashtag: `$${emailSlug || 'rentlock'}`,
      qrCodeUrl: '',
      instructions: 'Send rent via Cash App to the $Cashtag or scan the QR code. Include your payment reference in the "For" note.',
    },
    cash: {
      isEnabled: true,
      payTo: `${cleanName} LLC`,
      paymentLocation: cleanAddress,
      officeHours: 'Mon – Fri: 9:00 AM – 5:00 PM',
      instructions: 'Bring the exact rent amount during office hours. A receipt will be issued immediately upon payment. Include your payment reference.',
    },
    check: {
      isEnabled: true,
      payableTo: `${cleanName} LLC`,
      mailAddress: cleanAddress,
      memoRequired: 'Rent - Unit [Unit] - [Month]',
      instructions: `Write a personal or cashier's check payable to ${cleanName} LLC. Include your unit and payment reference on the check memo.`,
    },
    moneyOrder: {
      isEnabled: true,
      payableTo: `${cleanName} LLC`,
      mailAddress: cleanAddress,
      instructions: `Purchase a USPS, Western Union, or MoneyGram money order payable to ${cleanName} LLC. Write your unit and payment reference on the memo line.`,
    },
    other: {
      isEnabled: true,
      methodTitle: 'Other / Bank Transfer / Online QR',
      recipientName: `${cleanName} LLC`,
      paymentId: `pay@${emailSlug || 'rentlock'}.pm`,
      qrCodeUrl: '',
      instructions: 'Use any approved alternative payment method (ACH, Wire, Venmo, or Online QR). Include your payment reference before submitting.',
    },
  };

  const normalizeMethods = (raw) => {
    const src = raw || {};
    const legacyQr = src.onlineQr;
    return {
      zelle: {
        ...defaultMethods.zelle,
        ...(src.zelle || {}),
        qrCodeUrl: src.zelle?.qrCodeUrl || legacyQr?.qrCodeUrl || '',
      },
      cashApp: {
        ...defaultMethods.cashApp,
        ...(src.cashApp || {}),
      },
      cash: {
        ...defaultMethods.cash,
        ...(src.cash || {}),
      },
      check: {
        ...defaultMethods.check,
        ...(src.check || {}),
      },
      moneyOrder: {
        ...defaultMethods.moneyOrder,
        ...(src.moneyOrder || {}),
      },
      other: {
        ...defaultMethods.other,
        ...(src.other || (legacyQr ? { ...legacyQr, methodTitle: 'Other / Online QR' } : {})),
      },
    };
  };

  const [methods, setMethods] = useState(() => {
    try {
      const saved = localStorage.getItem(`property_payment_methods_${propertyId}`);
      if (saved) {
        return normalizeMethods(JSON.parse(saved));
      }
    } catch {}
    return defaultMethods;
  });

  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    apiClient.get(`/properties/${propertyId}/payment-methods`)
      .then((res) => {
        const data = res?.data || res;
        if (data && typeof data === 'object') {
          const sanitized = normalizeMethods(data);
          setMethods(sanitized);
          localStorage.setItem(`property_payment_methods_${propertyId}`, JSON.stringify(sanitized));
        }
      })
      .catch((err) => {
        console.warn('[PaymentMethods] Fetch noticed:', err?.message);
      })
      .finally(() => setLoading(false));
  }, [propertyId]);

  const updateMethodField = (methodKey, field, value) => {
    setMethods((prev) => ({
      ...prev,
      [methodKey]: {
        ...prev[methodKey],
        [field]: value,
      },
    }));
  };

  const toggleMethod = async (methodKey) => {
    const willBeEnabled = !methods[methodKey]?.isEnabled;
    const updated = {
      ...methods,
      [methodKey]: {
        ...methods[methodKey],
        isEnabled: willBeEnabled,
      },
    };
    setMethods(updated);
    localStorage.setItem(`property_payment_methods_${propertyId}`, JSON.stringify(updated));
    localStorage.setItem('rentlock_payment_methods_broadcast', JSON.stringify({
      propertyId: String(propertyId),
      methods: updated,
      timestamp: Date.now(),
    }));

    try {
      window.dispatchEvent(new CustomEvent('rentlock_payment_methods_updated', {
        detail: { propertyId: String(propertyId), methods: updated }
      }));
    } catch {}

    const labelMap = {
      zelle: 'Zelle',
      cashApp: 'Cash App',
      cash: 'Cash Payment',
      check: 'Check / Personal Check',
      moneyOrder: 'Money Order',
      other: 'Other / Online QR',
    };
    const methodName = labelMap[methodKey] || methodKey;

    try {
      await apiClient.put(`/properties/${propertyId}/payment-methods`, updated);
      toast.success(`${methodName} turned ${willBeEnabled ? 'ON' : 'OFF'} for ${propertyName}!`, { id: `pm-toggle-${methodKey}` });
    } catch (err) {
      console.warn('[PaymentMethods] Auto-save notice:', err?.message);
      toast.success(`${methodName} turned ${willBeEnabled ? 'ON' : 'OFF'}!`, { id: `pm-toggle-${methodKey}` });
    }
  };

  const handleQrUpload = (methodKey, file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      updateMethodField(methodKey, 'qrCodeUrl', e.target.result);
      toast.success('Payment QR Code attached!');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveChanges = async () => {
    setSaving(true);
    try {
      await apiClient.put(`/properties/${propertyId}/payment-methods`, methods);
      localStorage.setItem(`property_payment_methods_${propertyId}`, JSON.stringify(methods));
      localStorage.setItem('rentlock_payment_methods_broadcast', JSON.stringify({
        propertyId: String(propertyId),
        methods,
        timestamp: Date.now(),
      }));
      try {
        window.dispatchEvent(new CustomEvent('rentlock_payment_methods_updated', {
          detail: { propertyId: String(propertyId), methods }
        }));
      } catch {}
      toast.success(`Payment methods for "${propertyName}" updated successfully!`);
    } catch (err) {
      console.error('[PaymentMethods] Save API error:', err);
      toast.error(`Error saving payment methods: ${err?.message || 'Failed to save'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* HEADER SECTION */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-2 border-b border-gray-100">
        <div>
          <h2 className="text-base font-black text-gray-900 tracking-tight flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-indigo-600" />
            Payment Methods ({propertyName})
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Configure rent payment options for tenants. Enable or disable methods and set recipient info &amp; QR codes.
          </p>
        </div>

        <Button
          variant="primary"
          icon={Save}
          loading={saving}
          onClick={handleSaveChanges}
          className="shadow-md shadow-indigo-100 py-2.5 px-5 font-bold text-xs"
        >
          Save Changes
        </Button>
      </div>

      {/* 1. ZELLE */}
      <Card padding="p-5" className="border-gray-200/70 hover:border-purple-100 transition-colors">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-600 text-white font-black text-sm flex items-center justify-center shadow-sm">
              Z
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-800">Zelle</h3>
              <p className="text-xs text-gray-400">Allow tenants to pay rent directly via Zelle bank transfer or QR code.</p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={methods.zelle?.isEnabled || false}
              onChange={() => toggleMethod('zelle')}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
          </label>
        </div>

        {methods.zelle?.isEnabled && (
          <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Recipient Name / Entity Name *
                </label>
                <input
                  type="text"
                  value={methods.zelle?.recipientName || ''}
                  onChange={(e) => updateMethodField('zelle', 'recipientName', e.target.value)}
                  placeholder="e.g. Sunrise Properties LLC"
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-purple-500 focus:ring-1 focus:ring-purple-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Zelle Email or Phone *
                </label>
                <input
                  type="text"
                  value={methods.zelle?.zelleEmailOrPhone || ''}
                  onChange={(e) => updateMethodField('zelle', 'zelleEmailOrPhone', e.target.value)}
                  placeholder="e.g. zelle@sunrise.pm or (555) 123-4567"
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-purple-500 focus:ring-1 focus:ring-purple-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Zelle QR Code (Optional)
                </label>
                <div className="flex items-center gap-3">
                  {methods.zelle?.qrCodeUrl ? (
                    <div className="relative group w-16 h-16 border rounded-xl overflow-hidden bg-gray-50 flex items-center justify-center shrink-0 shadow-xs">
                      <img src={methods.zelle.qrCodeUrl} alt="Zelle QR" className="w-full h-full object-contain" />
                      <button
                        type="button"
                        onClick={() => updateMethodField('zelle', 'qrCodeUrl', '')}
                        className="absolute inset-0 bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Remove QR Code"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : null}
                  <label className="cursor-pointer px-3.5 py-2.5 rounded-xl border border-dashed border-purple-300 hover:border-purple-500 bg-purple-50/40 text-[11px] font-bold text-purple-700 flex items-center gap-2">
                    <Upload className="w-4 h-4 text-purple-600" />
                    <span>{methods.zelle?.qrCodeUrl ? 'Change QR' : 'Upload Zelle QR'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleQrUpload('zelle', e.target.files?.[0])} />
                  </label>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Instructions (shown to tenants)
              </label>
              <textarea
                rows={5}
                value={methods.zelle?.instructions || ''}
                onChange={(e) => updateMethodField('zelle', 'instructions', e.target.value)}
                className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-gray-200 focus:border-purple-500 focus:ring-1 focus:ring-purple-400 outline-none"
              />
            </div>
          </div>
        )}
      </Card>

      {/* 2. CASH APP */}
      <Card padding="p-5" className="border-gray-200/70 hover:border-emerald-100 transition-colors">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white font-black text-sm flex items-center justify-center shadow-sm">
              $
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-800">Cash App</h3>
              <p className="text-xs text-gray-400">Allow tenants to pay rent via $Cashtag or Cash App QR code.</p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={methods.cashApp?.isEnabled || false}
              onChange={() => toggleMethod('cashApp')}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
          </label>
        </div>

        {methods.cashApp?.isEnabled && (
          <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Recipient Name *
                </label>
                <input
                  type="text"
                  value={methods.cashApp?.recipientName || ''}
                  onChange={(e) => updateMethodField('cashApp', 'recipientName', e.target.value)}
                  placeholder="e.g. Sunrise Properties LLC"
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  $Cashtag *
                </label>
                <input
                  type="text"
                  value={methods.cashApp?.cashtag || ''}
                  onChange={(e) => updateMethodField('cashApp', 'cashtag', e.target.value)}
                  placeholder="e.g. $SunriseRent"
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Cash App QR Code (Optional)
                </label>
                <div className="flex items-center gap-3">
                  {methods.cashApp?.qrCodeUrl ? (
                    <div className="relative group w-16 h-16 border rounded-xl overflow-hidden bg-gray-50 flex items-center justify-center shrink-0 shadow-xs">
                      <img src={methods.cashApp.qrCodeUrl} alt="Cash App QR" className="w-full h-full object-contain" />
                      <button
                        type="button"
                        onClick={() => updateMethodField('cashApp', 'qrCodeUrl', '')}
                        className="absolute inset-0 bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Remove QR Code"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : null}
                  <label className="cursor-pointer px-3.5 py-2.5 rounded-xl border border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/40 text-[11px] font-bold text-emerald-700 flex items-center gap-2">
                    <Upload className="w-4 h-4 text-emerald-600" />
                    <span>{methods.cashApp?.qrCodeUrl ? 'Change QR' : 'Upload Cash App QR'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleQrUpload('cashApp', e.target.files?.[0])} />
                  </label>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Instructions (shown to tenants)
              </label>
              <textarea
                rows={5}
                value={methods.cashApp?.instructions || ''}
                onChange={(e) => updateMethodField('cashApp', 'instructions', e.target.value)}
                className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-gray-200 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-400 outline-none"
              />
            </div>
          </div>
        )}
      </Card>

      {/* 2. CASH PAYMENT */}
      <Card padding="p-5" className="border-gray-200/70 hover:border-teal-100 transition-colors">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-600 text-white font-black text-xs flex items-center justify-center shadow-sm">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-800">Cash Payment</h3>
              <p className="text-xs text-gray-400">Allow tenants to deliver physical cash at leasing office.</p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={methods.cash?.isEnabled || false}
              onChange={() => toggleMethod('cash')}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
          </label>
        </div>

        {methods.cash?.isEnabled && (
          <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Pay To (Entity Name)
                </label>
                <input
                  type="text"
                  value={methods.cash?.payTo || ''}
                  onChange={(e) => updateMethodField('cash', 'payTo', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-teal-500 focus:ring-1 focus:ring-teal-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Payment Location / Office Address
                </label>
                <input
                  type="text"
                  value={methods.cash?.paymentLocation || ''}
                  onChange={(e) => updateMethodField('cash', 'paymentLocation', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-teal-500 focus:ring-1 focus:ring-teal-400 outline-none"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Office Hours
                </label>
                <input
                  type="text"
                  value={methods.cash?.officeHours || ''}
                  onChange={(e) => updateMethodField('cash', 'officeHours', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-teal-500 focus:ring-1 focus:ring-teal-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Instructions
                </label>
                <textarea
                  rows={2}
                  value={methods.cash?.instructions || ''}
                  onChange={(e) => updateMethodField('cash', 'instructions', e.target.value)}
                  className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-gray-200 focus:border-teal-500 focus:ring-1 focus:ring-teal-400 outline-none"
                />
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* 3. CHEQUE / PERSONAL CHECK */}
      <Card padding="p-5" className="border-gray-200/70 hover:border-blue-100 transition-colors">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white font-black text-xs flex items-center justify-center shadow-sm">
              <FileCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-800">Cheque / Personal Check</h3>
              <p className="text-xs text-gray-400">Allow tenants to deliver or mail personal or cashier checks.</p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={methods.check?.isEnabled || false}
              onChange={() => toggleMethod('check')}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
          </label>
        </div>

        {methods.check?.isEnabled && (
          <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Make Check Payable To
                </label>
                <input
                  type="text"
                  value={methods.check?.payableTo || ''}
                  onChange={(e) => updateMethodField('check', 'payableTo', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Mail or Drop-off Address
                </label>
                <input
                  type="text"
                  value={methods.check?.mailAddress || ''}
                  onChange={(e) => updateMethodField('check', 'mailAddress', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-400 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Instructions (shown to tenants)
              </label>
              <textarea
                rows={3}
                value={methods.check?.instructions || ''}
                onChange={(e) => updateMethodField('check', 'instructions', e.target.value)}
                className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-gray-200 focus:border-blue-500 focus:ring-1 focus:ring-blue-400 outline-none"
              />
            </div>
          </div>
        )}
      </Card>

      {/* 5. MONEY ORDER */}
      <Card padding="p-5" className="border-gray-200/70 hover:border-amber-100 transition-colors">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600 text-white font-black text-xs flex items-center justify-center shadow-sm">
              MO
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-800">Money Order</h3>
              <p className="text-xs text-gray-400">Allow tenants to pay via USPS, Western Union, or MoneyGram money order.</p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={methods.moneyOrder?.isEnabled || false}
              onChange={() => toggleMethod('moneyOrder')}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
          </label>
        </div>

        {methods.moneyOrder?.isEnabled && (
          <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Make Money Order Payable To
                </label>
                <input
                  type="text"
                  value={methods.moneyOrder?.payableTo || ''}
                  onChange={(e) => updateMethodField('moneyOrder', 'payableTo', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-amber-500 focus:ring-1 focus:ring-amber-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Mail or Drop-off Address
                </label>
                <input
                  type="text"
                  value={methods.moneyOrder?.mailAddress || ''}
                  onChange={(e) => updateMethodField('moneyOrder', 'mailAddress', e.target.value)}
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-amber-500 focus:ring-1 focus:ring-amber-400 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Instructions (shown to tenants)
              </label>
              <textarea
                rows={3}
                value={methods.moneyOrder?.instructions || ''}
                onChange={(e) => updateMethodField('moneyOrder', 'instructions', e.target.value)}
                className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-gray-200 focus:border-amber-500 focus:ring-1 focus:ring-amber-400 outline-none"
              />
            </div>
          </div>
        )}
      </Card>

      {/* 6. OTHER / ONLINE QR / BANK TRANSFER */}
      <Card padding="p-5" className="border-gray-200/70 hover:border-indigo-100 transition-colors">
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white font-black text-xs flex items-center justify-center shadow-sm">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-800">Other (Bank Transfer / Venmo / Online QR)</h3>
              <p className="text-xs text-gray-400">Allow tenants to pay using another approved method, bank transfer, or custom QR code.</p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={methods.other?.isEnabled || false}
              onChange={() => toggleMethod('other')}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
          </label>
        </div>

        {methods.other?.isEnabled && (
          <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Method Title / Label
                </label>
                <input
                  type="text"
                  value={methods.other?.methodTitle || ''}
                  onChange={(e) => updateMethodField('other', 'methodTitle', e.target.value)}
                  placeholder="e.g. Bank Wire / Venmo / Online QR"
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Recipient Name / Account Handle
                </label>
                <input
                  type="text"
                  value={methods.other?.paymentId || ''}
                  onChange={(e) => updateMethodField('other', 'paymentId', e.target.value)}
                  placeholder="e.g. pay@sunrise.pm or Routing / Account Info"
                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-400 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  QR Code (Optional)
                </label>
                <div className="flex items-center gap-3">
                  {methods.other?.qrCodeUrl ? (
                    <div className="relative group w-16 h-16 border rounded-xl overflow-hidden bg-gray-50 flex items-center justify-center shrink-0 shadow-xs">
                      <img src={methods.other.qrCodeUrl} alt="Other Payment QR" className="w-full h-full object-contain" />
                      <button
                        type="button"
                        onClick={() => updateMethodField('other', 'qrCodeUrl', '')}
                        className="absolute inset-0 bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Remove QR Code"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : null}
                  <label className="cursor-pointer px-3.5 py-2.5 rounded-xl border border-dashed border-indigo-300 hover:border-indigo-500 bg-indigo-50/40 text-[11px] font-bold text-indigo-700 flex items-center gap-2">
                    <Upload className="w-4 h-4 text-indigo-600" />
                    <span>{methods.other?.qrCodeUrl ? 'Change QR' : 'Upload QR Image'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleQrUpload('other', e.target.files?.[0])} />
                  </label>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Instructions (shown to tenants)
              </label>
              <textarea
                rows={5}
                value={methods.other?.instructions || ''}
                onChange={(e) => updateMethodField('other', 'instructions', e.target.value)}
                className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-gray-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-400 outline-none"
              />
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
