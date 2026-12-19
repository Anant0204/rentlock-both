import { useState, useRef, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import apiClient from '../../services/apiClient';
import {
  CheckCircle2, Clock, AlertCircle, Copy, HelpCircle,
  Building2, Calendar, FileText, ArrowLeft, Send, Check, Edit3, DollarSign, QrCode, FileCheck,
  Download, Printer
} from 'lucide-react';
import toast from 'react-hot-toast';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../context/AuthContext';
import { formatUsd } from '../../utils/formatters';
import { getTenantPortalState } from '../../data/tenantPortalData';
import { downloadReceiptPdf, printReceiptPdf } from '../../utils/receiptGenerator';

export default function TenantPay() {
  const { user } = useAuth();
  const [portalState, setPortalState] = useState(() => getTenantPortalState());
  const [liveProperty, setLiveProperty] = useState(null);
  const [propertyMethods, setPropertyMethods] = useState(null);
  const [activeMethod, setActiveMethod] = useState('zelle'); // zelle, cashApp, cash, check, moneyOrder, other
  const [isPartial, setIsPartial] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [liveSubmission, setLiveSubmission] = useState(null);
  const [latestReceipt, setLatestReceipt] = useState(null);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [selectedReceiptData, setSelectedReceiptData] = useState(null);
  const [searchParams] = useSearchParams();

  const buildReceiptPayload = (source) => {
    const isSub = source && (source.paymentNumber || source.confirmedAmount !== undefined || source.status);
    const sub = isSub ? source : null;
    const rct = !isSub ? source : null;

    const receiptNum = sub?.receiptNumber || rct?.receiptNumber || latestReceipt?.receiptNumber || `RCT-${Math.floor(1000 + Math.random() * 9000)}`;
    const amt = sub?.confirmedAmount || sub?.amount || rct?.amount || latestReceipt?.amount || liveProperty?.monthlyRent || 0;
    const method = sub?.paymentMethod || rct?.method || latestReceipt?.method || 'Online QR Code';
    const memo = sub?.referenceMemo || `UNIT ${liveProperty?.unitNumber || '1'} - RENT`;
    const vBy = sub?.verifiedBy || 'Robert King (Management)';
    const date = sub?.verifiedAt || sub?.confirmedDate || rct?.date || latestReceipt?.date || sub?.submittedAt || new Date().toISOString();

    return {
      receiptNumber: receiptNum,
      tenantName: user?.name || sub?.tenantName || 'Resident',
      tenantEmail: user?.email || sub?.tenantEmail || '',
      tenantPhone: user?.phone || '',
      propertyName: liveProperty?.name || sub?.propertyName || rct?.propertyName || 'Property Residence',
      unitNumber: liveProperty?.unitNumber || sub?.unitNumber || rct?.unitNumber || 'Unit',
      address: liveProperty?.address || '',
      amount: amt,
      paymentMethod: method,
      referenceMemo: memo,
      verifiedBy: vBy,
      date,
      status: 'Confirmed',
    };
  };

  const handleDownloadReceipt = (source) => {
    const payload = buildReceiptPayload(source || liveSubmission || latestReceipt);
    downloadReceiptPdf(payload);
    toast.success(`Official PDF Receipt ${payload.receiptNumber} downloaded!`);
  };

  const handlePrintReceipt = (source) => {
    const payload = buildReceiptPayload(source || liveSubmission || latestReceipt);
    printReceiptPdf(payload);
  };

  const handleOpenReceiptModal = (source) => {
    const payload = buildReceiptPayload(source || liveSubmission || latestReceipt);
    setSelectedReceiptData(payload);
    setIsReceiptModalOpen(true);
  };

  // Balance & Live Profile Fetch
  useEffect(() => {
    // Clear any stale local storage from previous sessions
    try { localStorage.removeItem('tenant_last_pending_payment'); } catch {}

    const curEmail = (user?.email || '').trim().toLowerCase();
    const query = curEmail ? `?email=${encodeURIComponent(curEmail)}` : '';

    apiClient.get(`/portal/tenant/balance${query}`)
      .then((res) => {
        if (res && res.tenant) {
          const t = res.tenant;
          setPortalState((prev) => ({
            ...prev,
            household: {
              ...prev?.household,
              propertyName: t.propertyName || prev?.household?.propertyName || '',
              unitCode: t.unitNumber || prev?.household?.unitCode || '',
              monthlyRent: Number(res.monthlyRent || prev?.household?.monthlyRent || 0),
            },
            billing: {
              ...prev?.billing,
              monthlyRent: Number(res.monthlyRent || 0),
              balanceDue: Number(res.currentBalanceDue ?? 0),
            },
          }));
          setLiveProperty({
            name: t.propertyName || 'Property',
            unitNumber: t.unitNumber || '',
            address: t.address || '',
            monthlyRent: Number(res.monthlyRent || 0),
            currentBalanceDue: Number(res.currentBalanceDue ?? 0),
            nextDueDate: res.nextDueDate,
            leaseStart: t.leaseStart,
            leaseEnd: t.leaseEnd,
            propertyId: t.propertyId || null,
            invoiceId: res.openInvoices?.[0]?.id || null,
          });

          if (res.latestReceipt) {
            setLatestReceipt(res.latestReceipt);
          }
          if (res.latestSubmission) {
            setLiveSubmission(res.latestSubmission);
            if (searchParams.get('viewReceipt') === 'true' && (res.latestSubmission.status === 'Confirmed' || res.currentBalanceDue === 0)) {
              setSelectedReceiptData(buildReceiptPayload(res.latestSubmission));
              setIsReceiptModalOpen(true);
            }
          }

          // Fetch property's payment methods configuration only when a valid propertyId exists
          const propId = t.propertyId;
          if (propId) {
            try {
              const cached = localStorage.getItem(`property_payment_methods_${propId}`);
              if (cached) setPropertyMethods(JSON.parse(cached));
            } catch {}

            apiClient.get(`/properties/${propId}/payment-methods`)
              .then((mRes) => {
                const mData = mRes?.data || mRes;
                if (mData && typeof mData === 'object') {
                  setPropertyMethods(mData);
                  localStorage.setItem(`property_payment_methods_${propId}`, JSON.stringify(mData));
                }
              })
              .catch(() => {});
          }
        }
      })
      .catch((err) => {
        console.warn('[TenantPay] Balance fetch notice:', err?.message);
      });

    // Fetch tenant live submissions list directly from DB API
    apiClient.get(`/portal/tenant/submissions${query}`)
      .then((sRes) => {
        const list = sRes?.data || sRes;
        if (Array.isArray(list) && list.length > 0) {
          setLiveSubmission(list[0]);
          if (searchParams.get('viewReceipt') === 'true' && list[0].status === 'Confirmed') {
            setSelectedReceiptData(buildReceiptPayload(list[0]));
            setIsReceiptModalOpen(true);
          }
        }
      })
      .catch(() => {});
  }, [user]);

  // Direct payment methods fetch once a real propertyId is resolved
  useEffect(() => {
    const propId = user?.propertyId || liveProperty?.propertyId;
    if (!propId) return;
    apiClient.get(`/properties/${propId}/payment-methods`)
      .then((mRes) => {
        const mData = mRes?.data || mRes;
        if (mData && typeof mData === 'object') {
          setPropertyMethods(mData);
          localStorage.setItem(`property_payment_methods_${propId}`, JSON.stringify(mData));
        }
      })
      .catch((err) => {
        console.warn('[TenantPay] Direct methods fetch notice:', err?.message);
      });
  }, [user?.propertyId, liveProperty?.propertyId]);

  // Real-time listener for payment confirmation by admin
  useEffect(() => {
    const handlePaymentVerified = () => {
      const curEmail = (user?.email || '').trim().toLowerCase();
      const query = curEmail ? `?email=${encodeURIComponent(curEmail)}` : '';
      apiClient.get(`/portal/tenant/balance${query}`).then((res) => {
        if (res) {
          if (res.latestReceipt) setLatestReceipt(res.latestReceipt);
          if (res.latestSubmission) setLiveSubmission(res.latestSubmission);
          setPortalState((prev) => ({
            ...prev,
            billing: {
              ...prev?.billing,
              balanceDue: Number(res.currentBalanceDue ?? 0),
            },
          }));
          setLiveProperty((prev) => ({
            ...prev,
            currentBalanceDue: Number(res.currentBalanceDue ?? 0),
          }));
        }
      }).catch(() => {});

      apiClient.get(`/portal/tenant/submissions${query}`).then((sRes) => {
        const list = sRes?.data || sRes;
        if (Array.isArray(list) && list.length > 0) {
          setLiveSubmission(list[0]);
        }
      }).catch(() => {});
    };

    window.addEventListener('pm:payment_verified', handlePaymentVerified);
    return () => window.removeEventListener('pm:payment_verified', handlePaymentVerified);
  }, [user]);

  // Real-time listener for payment methods toggle (same window + cross-tab)
  useEffect(() => {
    const handleUpdated = (e) => {
      const { propertyId, methods } = e.detail || {};
      const currentPropId = liveProperty?.propertyId;
      if (!propertyId || (currentPropId && String(propertyId) === String(currentPropId))) {
        if (methods) setPropertyMethods(methods);
      }
    };

    const handleStorage = (e) => {
      const currentPropId = liveProperty?.propertyId;
      if ((currentPropId && e.key === `property_payment_methods_${currentPropId}`) || e.key === 'rentlock_payment_methods_broadcast') {
        try {
          const val = JSON.parse(e.newValue);
          const methods = val?.methods || val;
          if (methods) setPropertyMethods(methods);
        } catch {}
      }
    };

    window.addEventListener('rentlock_payment_methods_updated', handleUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('rentlock_payment_methods_updated', handleUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, [liveProperty?.propertyId]);

  const outstandingBalance = liveProperty?.currentBalanceDue ?? portalState.billing.balanceDue ?? 0;
  const [amountInput, setAmountInput] = useState(() => (outstandingBalance || 0).toFixed(2));

  useEffect(() => {
    if (!isPartial) {
      setAmountInput((outstandingBalance || 0).toFixed(2));
    }
  }, [outstandingBalance, isPartial]);

  // Dynamic Payment Reference Memo (e.g. UNIT 4B – RENT – DEC 2026)
  const referenceMemo = useMemo(() => {
    const unit = (liveProperty?.unitNumber || user?.unitNumber || portalState?.household?.unitCode || '').trim();
    const month = new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' }).toUpperCase();
    if (unit) {
      return `${unit.toUpperCase()} – RENT – ${month}`;
    }
    const label = (liveProperty?.name || user?.name || 'RESIDENT').toUpperCase();
    return `${label} – RENT – ${month}`;
  }, [liveProperty, portalState, user]);

  // Copy helper
  const copyToClipboard = (text, label) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast.success(`Copied ${label || 'to clipboard'}!`);
  };

  // Supported payment methods definition (All 6: Zelle, Cash App, Cash, Check, Money Order, Other)
  const ALL_PAYMENT_METHODS = useMemo(() => [
    { id: 'zelle', label: 'Zelle', badge: 'Z', color: 'purple', bg: 'bg-purple-600', text: 'text-purple-600' },
    { id: 'cashApp', label: 'Cash App', badge: '$', color: 'emerald', bg: 'bg-emerald-600', text: 'text-emerald-600' },
    { id: 'cash', label: 'Cash', badge: 'Cash', color: 'teal', bg: 'bg-teal-600', text: 'text-teal-600' },
    { id: 'check', label: 'Check', badge: 'Check', color: 'blue', bg: 'bg-blue-600', text: 'text-blue-600' },
    { id: 'moneyOrder', label: 'Money Order', badge: 'MO', color: 'amber', bg: 'bg-amber-600', text: 'text-amber-600' },
    { id: 'other', label: 'Other', badge: 'Other', color: 'indigo', bg: 'bg-indigo-600', text: 'text-indigo-600' },
  ], []);

  // Filter only enabled methods according to property settings
  const availableMethods = useMemo(() => {
    if (!propertyMethods) return ALL_PAYMENT_METHODS;
    return ALL_PAYMENT_METHODS.filter((m) => {
      const config = propertyMethods[m.id];
      return config ? config.isEnabled !== false : true;
    });
  }, [propertyMethods, ALL_PAYMENT_METHODS]);

  // Ensure activeMethod always points to an available enabled payment method
  useEffect(() => {
    if (availableMethods.length > 0 && !availableMethods.some((m) => m.id === activeMethod)) {
      setActiveMethod(availableMethods[0].id);
    }
  }, [availableMethods, activeMethod]);

  // Submission Handler
  const handleMadePayment = async () => {
    if (availableMethods.length === 0) {
      return toast.error('No payment methods are currently active for this property.');
    }
    const payAmt = parseFloat(amountInput);
    if (!payAmt || payAmt <= 0) {
      return toast.error('Please enter a valid payment amount greater than $0.00');
    }

    const methodLabelMap = {
      zelle: 'Zelle',
      cashApp: 'Cash App',
      cash: 'Cash',
      check: 'Check',
      moneyOrder: 'Money Order',
      other: propertyMethods?.other?.methodTitle || 'Other',
    };

    setIsSubmitting(true);
    const submissionPayload = {
      amount: payAmt,
      paymentMethod: methodLabelMap[activeMethod] || activeMethod.toUpperCase(),
      paymentDate: new Date().toISOString(),
      referenceMemo,
      invoiceId: liveProperty?.invoiceId || null,
      propertyId: liveProperty?.propertyId || null,
      propertyName: liveProperty?.name || 'Property',
      unitNumber: liveProperty?.unitNumber || 'Unassigned',
      tenantName: user?.name || 'Resident',
      tenantEmail: user?.email || 'tenant@rentlock.com',
    };

    try {
      // 1. Send to Backend
      const res = await apiClient.post('/portal/tenant/pay', submissionPayload);
      const subData = res?.submission || res?.data?.submission || {
        ...submissionPayload,
        paymentNumber: `PMT-${Math.floor(100000 + Math.random() * 900000)}`,
        status: 'Pending Verification',
        submittedAt: new Date().toISOString(),
      };

      setLiveSubmission(subData);
      toast.success('Payment submitted! Awaiting landlord verification.');
    } catch (err) {
      console.error('[TenantPay] API submit error:', err);
      toast.error(`Database Error: ${err?.message || 'Failed to submit payment. Please ensure server and database are running.'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Dynamic Property-branded Payment Methods (All 6)
  const propName = liveProperty?.name || 'Property Management';
  const propAddress = liveProperty?.address || '';
  const emailSlug = propName.toLowerCase().replace(/[^a-z0-9]/g, '');

  const currentZelle = {
    recipientName: `${propName} LLC`,
    zelleEmailOrPhone: `zelle@${emailSlug || 'rentlock'}.pm`,
    qrCodeUrl: propertyMethods?.onlineQr?.qrCodeUrl || '',
    instructions: 'Send rent via Zelle from your banking app. Include your payment reference in the Zelle memo before sending.',
    ...(propertyMethods?.zelle || {}),
  };

  const currentCashApp = {
    recipientName: `${propName} LLC`,
    cashtag: `$${emailSlug || 'rentlock'}`,
    qrCodeUrl: '',
    instructions: 'Send rent via Cash App to the $Cashtag or scan the QR code. Include your payment reference in the "For" note.',
    ...(propertyMethods?.cashApp || {}),
  };

  const currentCash = {
    payTo: `${propName} LLC`,
    paymentLocation: propAddress || `${propName} Leasing Office`,
    officeHours: 'Mon – Fri: 9:00 AM – 5:00 PM',
    instructions: 'Bring the exact rent amount during office hours. A receipt will be issued at the time of payment. Include your payment reference.',
    ...(propertyMethods?.cash || {}),
  };

  const currentCheck = {
    payableTo: `${propName} LLC`,
    mailAddress: propAddress || `${propName} Management Office`,
    memoRequired: `Rent – ${liveProperty?.unitNumber || 'Unit'} – ${new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' })}`,
    instructions: `Write a personal or cashier's check payable to ${propName} LLC for the rent amount and deliver or mail it using the details below, then click "I've Made This Payment" to notify your landlord.`,
    ...(propertyMethods?.check || {}),
  };

  const currentMoneyOrder = {
    payableTo: `${propName} LLC`,
    mailAddress: propAddress || `${propName} Management Office`,
    instructions: `Purchase a USPS, Western Union, or MoneyGram money order payable to ${propName} LLC. Include your unit and payment reference on the memo line.`,
    ...(propertyMethods?.moneyOrder || {}),
  };

  const currentOther = {
    methodTitle: 'Other / Bank Transfer / Online QR',
    recipientName: `${propName} LLC`,
    paymentId: `pay@${emailSlug || 'rentlock'}.pm`,
    qrCodeUrl: propertyMethods?.onlineQr?.qrCodeUrl || '',
    instructions: 'Use any approved alternative payment method (ACH, Wire, Venmo, or Online QR). Enter your payment reference in the memo before submitting.',
    ...(propertyMethods?.other || {}),
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16 animate-in fade-in duration-300">
      {/* 1. TOP HEADER & PROPERTY STRIP (MATCHING SPEC PAGE 2) */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <button
            type="button"
            onClick={() => window.history.back()}
            className="p-1 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-900 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-black text-gray-900 tracking-tight">Make a Rent Payment</h1>
        </div>
        <p className="text-xs text-gray-500 ml-7">
          Choose a payment method, follow the instructions, and notify your landlord once you've sent the payment.
        </p>
      </div>

      {/* Property & Lease Strip */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100/50 flex items-center justify-center text-indigo-600 font-bold shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-gray-800">
              {liveProperty?.address || (liveProperty?.name ? `${liveProperty.name} Address` : 'Property Address Not Set')}
            </h3>
            <p className="text-xs text-gray-400 font-medium mt-0.5">
              Unit: <strong className="text-gray-700">{liveProperty?.unitNumber || 'Unassigned'}</strong> · Tenant: <strong className="text-gray-700">{user?.name || 'Resident'}</strong>
            </p>
          </div>
        </div>
        <div className="text-right">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">Lease Term</span>
          <span className="text-xs font-bold text-gray-700">
            {liveProperty?.leaseStart && liveProperty?.leaseEnd
              ? `${new Date(liveProperty.leaseStart).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} – ${new Date(liveProperty.leaseEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
              : (liveProperty?.leaseEnd
                  ? `Until ${new Date(liveProperty.leaseEnd).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                  : 'Active Agreement')}
          </span>
        </div>
      </div>

      {/* 2. MAIN PAYMENT GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* LEFT / CENTER: PAYMENT METHODS SELECTION & DETAILS (2 COLS) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Method Selection Cards (Matching Pages 2-4) */}
          <div className="space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-gray-500">Select a Payment Method</h3>
            {availableMethods.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                No online payment methods are currently active for this property. Please contact management for instructions.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {availableMethods.map((m) => {
                  const isSelected = activeMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMethod(m.id)}
                      className={`relative p-3.5 rounded-2xl border transition-all text-center flex flex-col items-center justify-center gap-2 cursor-pointer ${
                        isSelected
                          ? 'border-indigo-600 bg-indigo-50/30 shadow-sm ring-2 ring-indigo-500/20'
                          : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50'
                      }`}
                    >
                      {isSelected && (
                        <span className="absolute top-2 right-2 w-4 h-4 bg-indigo-600 text-white rounded-full flex items-center justify-center shadow-xs">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                      <span className={`w-9 h-9 rounded-xl ${m.bg} text-white font-black text-xs flex items-center justify-center shadow-xs`}>
                        {m.badge}
                      </span>
                      <span className={`text-xs font-bold ${isSelected ? 'text-indigo-950 font-black' : 'text-gray-600'}`}>
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ACTIVE METHOD BRANDED VIEW */}
          {availableMethods.length === 0 ? (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-8 text-center text-gray-500 space-y-2">
              <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
              <p className="text-sm font-bold text-gray-800">No Payment Methods Configured</p>
              <p className="text-xs text-gray-500">Payments are currently disabled by management for this property.</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            {/* METHOD 1: ZELLE */}
            {activeMethod === 'zelle' && (
              <div>
                <div className="bg-gradient-to-r from-purple-700 via-purple-800 to-indigo-900 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white text-purple-700 font-black text-sm flex items-center justify-center shadow-sm">
                      Z
                    </span>
                    <div>
                      <h4 className="font-black text-sm">Pay via Zelle</h4>
                      <p className="text-[11px] text-purple-100/90">Send instant bank-to-bank payment using Zelle.</p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                    <div className="md:col-span-2 space-y-3">
                      <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                        <div>
                          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Pay To (Entity Name)</p>
                          <p className="text-xs font-black text-gray-800 mt-0.5">{currentZelle.recipientName}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(currentZelle.recipientName, 'Recipient Name')}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-purple-600 hover:bg-white transition-colors"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>

                      {currentZelle.zelleEmailOrPhone && (
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                          <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Zelle Email or Phone</p>
                            <p className="text-xs font-black text-purple-700 mt-0.5">{currentZelle.zelleEmailOrPhone}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(currentZelle.zelleEmailOrPhone, 'Zelle ID')}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-purple-600 hover:bg-white transition-colors"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {currentZelle.qrCodeUrl && (
                      <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-gray-50/70 border border-dashed border-gray-200 text-center">
                        <img src={currentZelle.qrCodeUrl} alt="Zelle QR Code" className="w-28 h-28 object-contain rounded-lg border border-gray-200 bg-white p-1" />
                        <p className="text-[10px] font-bold text-gray-500 mt-1.5">Scan Zelle QR</p>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 bg-purple-50/50 rounded-xl border border-purple-100/60 text-xs text-purple-950 space-y-1.5">
                    <p className="font-bold flex items-center gap-1.5 text-purple-900">
                      <HelpCircle className="w-3.5 h-3.5 text-purple-600" /> Zelle Instructions
                    </p>
                    <p className="text-[11px] text-purple-900/80 leading-relaxed">
                      {currentZelle.instructions}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* METHOD 2: CASH APP */}
            {activeMethod === 'cashApp' && (
              <div>
                <div className="bg-gradient-to-r from-emerald-600 to-green-700 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white text-emerald-700 font-black text-sm flex items-center justify-center shadow-sm">
                      $
                    </span>
                    <div>
                      <h4 className="font-black text-sm">Pay via Cash App</h4>
                      <p className="text-[11px] text-emerald-100/90">Send rent directly to the property $Cashtag or QR code.</p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                    <div className="md:col-span-2 space-y-3">
                      <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                        <div>
                          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Recipient Name</p>
                          <p className="text-xs font-black text-gray-800 mt-0.5">{currentCashApp.recipientName}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(currentCashApp.recipientName, 'Recipient Name')}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-emerald-600 hover:bg-white transition-colors"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>

                      {currentCashApp.cashtag && (
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                          <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">$Cashtag</p>
                            <p className="text-xs font-black text-emerald-700 mt-0.5">{currentCashApp.cashtag}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(currentCashApp.cashtag, '$Cashtag')}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-emerald-600 hover:bg-white transition-colors"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {currentCashApp.qrCodeUrl && (
                      <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-gray-50/70 border border-dashed border-gray-200 text-center">
                        <img src={currentCashApp.qrCodeUrl} alt="Cash App QR Code" className="w-28 h-28 object-contain rounded-lg border border-gray-200 bg-white p-1" />
                        <p className="text-[10px] font-bold text-gray-500 mt-1.5">Scan Cash App QR</p>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-100/60 text-xs text-emerald-950 space-y-1.5">
                    <p className="font-bold flex items-center gap-1.5 text-emerald-900">
                      <HelpCircle className="w-3.5 h-3.5 text-emerald-600" /> Cash App Instructions
                    </p>
                    <p className="text-[11px] text-emerald-900/80 leading-relaxed">
                      {currentCashApp.instructions}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* METHOD 2: CASH */}
            {activeMethod === 'cash' && (
              <div>
                <div className="bg-gradient-to-r from-teal-700 to-cyan-800 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white text-teal-700 font-black text-sm flex items-center justify-center shadow-sm">
                      <DollarSign className="w-5 h-5" />
                    </span>
                    <div>
                      <h4 className="font-black text-sm">Pay with Cash</h4>
                      <p className="text-[11px] text-teal-100/80">Deliver payment in cash directly to management office.</p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Pay To</p>
                      <p className="font-black text-gray-800 mt-0.5">{currentCash.payTo}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-100">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Office Hours</p>
                      <p className="font-bold text-gray-700 mt-0.5 whitespace-pre-line">{currentCash.officeHours}</p>
                    </div>
                    <div className="md:col-span-2 p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-start justify-between">
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Payment Location</p>
                        <p className="font-bold text-gray-800 mt-0.5 whitespace-pre-line">{currentCash.paymentLocation}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(currentCash.paymentLocation, 'Office Address')}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-teal-600 hover:bg-white transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="p-3.5 bg-teal-50/50 rounded-xl border border-teal-100/60 text-xs text-teal-950">
                    <p className="font-bold text-teal-900 mb-1">Cash Payment Instructions</p>
                    <p className="text-[11px] text-teal-900/80 leading-relaxed">{currentCash.instructions}</p>
                  </div>
                </div>
              </div>
            )}

            {/* METHOD 3: CHEQUE / PERSONAL CHECK */}
            {activeMethod === 'check' && (
              <div>
                <div className="bg-gradient-to-r from-blue-700 to-indigo-800 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white text-blue-700 font-black text-sm flex items-center justify-center shadow-sm">
                      <FileCheck className="w-5 h-5" />
                    </span>
                    <div>
                      <h4 className="font-black text-sm">Pay by Cheque / Personal Check</h4>
                      <p className="text-[11px] text-blue-100/80">Mail or drop off cheque to management office.</p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="space-y-3 text-xs">
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Make Check Payable To</p>
                        <p className="font-black text-gray-800 mt-0.5">{currentCheck.payableTo}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(currentCheck.payableTo, 'Payable Entity')}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-white transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-start justify-between">
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Mail or Drop-Off Address</p>
                        <p className="font-bold text-gray-800 mt-0.5 whitespace-pre-line">{currentCheck.mailAddress}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(currentCheck.mailAddress, 'Mailing Address')}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-white transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-100/60">
                      <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Check Memo (Required)</p>
                      <p className="font-black text-blue-950 text-sm mt-0.5">{referenceMemo}</p>
                    </div>

                    <div className="p-3.5 bg-blue-50/50 rounded-xl border border-blue-100/60 text-xs text-blue-950">
                      <p className="font-bold text-blue-900 mb-1">Check Instructions</p>
                      <p className="text-[11px] text-blue-900/80 leading-relaxed">{currentCheck.instructions}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* METHOD 5: MONEY ORDER */}
            {activeMethod === 'moneyOrder' && (
              <div>
                <div className="bg-gradient-to-r from-amber-600 to-orange-700 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white text-amber-700 font-black text-xs flex items-center justify-center shadow-sm">
                      MO
                    </span>
                    <div>
                      <h4 className="font-black text-sm">Pay via Money Order</h4>
                      <p className="text-[11px] text-amber-100/90">Deliver or mail a USPS, Western Union, or MoneyGram money order.</p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="space-y-3 text-xs">
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Make Money Order Payable To</p>
                        <p className="font-black text-gray-800 mt-0.5">{currentMoneyOrder.payableTo}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(currentMoneyOrder.payableTo, 'Payable Entity')}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-white transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-start justify-between">
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Mail or Drop-Off Address</p>
                        <p className="font-bold text-gray-800 mt-0.5 whitespace-pre-line">{currentMoneyOrder.mailAddress}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(currentMoneyOrder.mailAddress, 'Mailing Address')}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-white transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-3.5 bg-amber-50/50 rounded-xl border border-amber-100/60 text-xs text-amber-950">
                      <p className="font-bold text-amber-900 mb-1">Money Order Instructions</p>
                      <p className="text-[11px] text-amber-900/80 leading-relaxed">{currentMoneyOrder.instructions}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* METHOD 6: OTHER / ONLINE QR / BANK TRANSFER */}
            {activeMethod === 'other' && (
              <div>
                <div className="bg-gradient-to-r from-indigo-600 via-indigo-700 to-slate-800 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white text-indigo-700 font-black text-xs flex items-center justify-center shadow-sm">
                      <QrCode className="w-5 h-5" />
                    </span>
                    <div>
                      <h4 className="font-black text-sm">{currentOther.methodTitle || 'Other Payment Method'}</h4>
                      <p className="text-[11px] text-indigo-100/90">Pay using alternative bank transfer, Venmo, or custom QR code.</p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                    <div className="md:col-span-2 space-y-3">
                      <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                        <div>
                          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Pay To (Entity Name)</p>
                          <p className="text-xs font-black text-gray-800 mt-0.5">{currentOther.recipientName}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(currentOther.recipientName, 'Recipient Name')}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-white transition-colors"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>

                      {currentOther.paymentId && (
                        <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-between">
                          <div>
                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Account / Payment Handle</p>
                            <p className="text-xs font-black text-indigo-700 mt-0.5">{currentOther.paymentId}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(currentOther.paymentId, 'Payment Handle')}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-white transition-colors"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {currentOther.qrCodeUrl && (
                      <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-gray-50/70 border border-dashed border-gray-200 text-center">
                        <img src={currentOther.qrCodeUrl} alt="Payment QR Code" className="w-28 h-28 object-contain rounded-lg border border-gray-200 bg-white p-1" />
                        <p className="text-[10px] font-bold text-gray-500 mt-1.5">Scan QR Code</p>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-100/60 text-xs text-indigo-950 space-y-1.5">
                    <p className="font-bold flex items-center gap-1.5 text-indigo-900">
                      <HelpCircle className="w-3.5 h-3.5 text-indigo-600" /> Instructions
                    </p>
                    <p className="text-[11px] text-indigo-900/80 leading-relaxed">
                      {currentOther.instructions}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
          )}

          {/* 3. PAYMENT REFERENCE MEMO CARD (MATCHING SPEC) */}
          <div className="p-4 rounded-2xl bg-indigo-50/40 border border-indigo-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-indigo-600">
                Payment Reference (Memo)
              </p>
              <p className="text-sm font-black text-indigo-950 mt-0.5 tracking-wide">
                {referenceMemo}
              </p>
              <p className="text-[11px] text-indigo-800/70 mt-0.5">
                Include this reference in your transfer memo so management can credit your unit.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyToClipboard(referenceMemo, 'Payment Reference')}
              className="px-3 py-2 rounded-xl bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-600 hover:text-white transition-colors font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Memo</span>
            </button>
          </div>

          {/* 4. AMOUNT INPUT & "I'VE MADE THIS PAYMENT" BUTTON */}
          <Card padding="p-5" className="border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-gray-700">Amount You Are Paying</p>
                <p className="text-[11px] text-gray-400">
                  {outstandingBalance === 0 ? 'All rent paid in full' : `Total rent due: ${formatUsd(outstandingBalance, 2)}`}
                </p>
              </div>
              {outstandingBalance > 0 && (
                <button
                  type="button"
                  onClick={() => setIsPartial(!isPartial)}
                  className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isPartial ? 'Pay Full Balance' : 'Partial Payment'}</span>
                </button>
              )}
            </div>

            {outstandingBalance === 0 ? (
              <div className="p-4 bg-emerald-50/90 rounded-2xl border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-xs">
                    <Check className="w-4 h-4 stroke-[3]" />
                  </span>
                  <div>
                    <span className="text-xs font-black text-emerald-900 block">Zero Balance Due</span>
                    <span className="text-[11px] text-emerald-700">All current invoices are settled in full.</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xl font-black text-emerald-700">$0.00</span>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={Download}
                    onClick={() => handleDownloadReceipt(liveSubmission || latestReceipt)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shrink-0"
                  >
                    Download Receipt
                  </Button>
                </div>
              </div>
            ) : isPartial ? (
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold">$</span>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-400 font-bold text-gray-900 outline-none text-base"
                />
              </div>
            ) : (
              <div className="p-3 bg-gray-50/80 rounded-xl border border-gray-100 flex items-center justify-between">
                <span className="text-xs font-bold text-gray-500">Full Monthly Rent</span>
                <span className="text-lg font-black text-gray-900">{formatUsd(outstandingBalance, 2)}</span>
              </div>
            )}

            {/* BIG ACTION BUTTON (MATCHING SPEC) */}
            <Button
              variant="primary"
              size="lg"
              disabled={availableMethods.length === 0 || outstandingBalance === 0}
              loading={isSubmitting}
              onClick={handleMadePayment}
              className="w-full py-3.5 rounded-xl font-black text-sm bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-100 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Check className="w-5 h-5 stroke-[2.5]" />
              <span>{outstandingBalance === 0 ? '✓ Rent Settled in Full' : "✓ I've Made This Payment"}</span>
            </Button>

            <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100/60 flex items-start gap-2 text-xs text-blue-900">
              <Clock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed">
                <strong>Note:</strong> Payments remain <strong>pending</strong> until your landlord verifies that the funds were received. Your balance will be updated after verification.
              </p>
            </div>
          </Card>

          {/* 5. LIVE PAYMENT STATUS CARD (CONFIRMED / PENDING / REJECTED) FROM DATABASE */}
          {liveSubmission && liveSubmission.status === 'Confirmed' && (
            <Card padding="p-5" className="border-emerald-200 bg-emerald-50/40 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-800">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <h4 className="text-xs font-black uppercase tracking-wider">Payment Confirmed &amp; Verified</h4>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="success" className="bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                    Confirmed
                  </Badge>
                  {liveSubmission.receiptNumber && (
                    <Badge variant="neutral" className="bg-white border border-emerald-300 text-emerald-900 font-mono font-bold text-[10px]">
                      {liveSubmission.receiptNumber}
                    </Badge>
                  )}
                </div>
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">
                Your payment of <strong>{formatUsd(liveSubmission.confirmedAmount || liveSubmission.amount, 2)}</strong> via <strong>{liveSubmission.paymentMethod}</strong> has been confirmed by management. Funds have been posted and your balance is settled.
              </p>
              <div className="pt-3 border-t border-emerald-200/60 flex flex-wrap items-center justify-between gap-3 text-[11px] text-emerald-800">
                <div>
                  <span>Reference: <strong>{liveSubmission.referenceMemo}</strong></span>
                  <span className="mx-2 text-emerald-300">•</span>
                  <span>Verified by: <strong>{liveSubmission.verifiedBy || 'Management'}</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    icon={Download}
                    onClick={() => handleDownloadReceipt(liveSubmission)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                  >
                    Download Receipt
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Printer}
                    onClick={() => handlePrintReceipt(liveSubmission)}
                    className="border-emerald-300 text-emerald-900 hover:bg-emerald-100/60 font-semibold text-xs"
                  >
                    Print
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleOpenReceiptModal(liveSubmission)}
                    className="text-xs font-bold text-emerald-800 hover:text-emerald-950 underline cursor-pointer px-1"
                  >
                    View Voucher
                  </button>
                </div>
              </div>
            </Card>
          )}

          {liveSubmission && liveSubmission.status === 'Pending Verification' && (
            <Card padding="p-5" className="border-amber-200 bg-amber-50/30 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-amber-800">
                  <Clock className="w-4 h-4 animate-spin text-amber-600" />
                  <h4 className="text-xs font-black uppercase tracking-wider">Payment Status: Pending Verification</h4>
                </div>
                <Badge variant="warning" className="bg-amber-100 text-amber-800 font-bold text-[10px]">
                  {liveSubmission.paymentNumber}
                </Badge>
              </div>
              <p className="text-xs text-amber-900/90 leading-relaxed">
                You reported a payment of <strong>{formatUsd(liveSubmission.amount, 2)}</strong> via <strong>{liveSubmission.paymentMethod}</strong> on {new Date(liveSubmission.submittedAt || liveSubmission.paymentDate).toLocaleDateString()}. Management has been notified and is verifying the funds.
              </p>
              <div className="pt-2 border-t border-amber-200/60 flex items-center justify-between text-[11px] text-amber-800/80">
                <span>Reference: <strong>{liveSubmission.referenceMemo}</strong></span>
                <span>Late Fee Status: <strong>On Hold</strong></span>
              </div>
            </Card>
          )}

          {liveSubmission && liveSubmission.status === 'Rejected' && (
            <Card padding="p-5" className="border-rose-200 bg-rose-50/40 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-rose-800">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                  <h4 className="text-xs font-black uppercase tracking-wider">Payment Rejected by Management</h4>
                </div>
                <Badge variant="danger" className="bg-rose-100 text-rose-800 font-bold text-[10px]">
                  Rejected
                </Badge>
              </div>
              <p className="text-xs text-rose-900 leading-relaxed">
                Your payment report of <strong>{formatUsd(liveSubmission.amount, 2)}</strong> was not confirmed: <strong>{liveSubmission.rejectionReason || 'Funds not received in operating account'}</strong>. Please verify your transfer or contact management.
              </p>
            </Card>
          )}
        </div>

        {/* RIGHT SIDEBAR: RENT SUMMARY & HELP (1 COL) (MATCHING SPEC PAGE 2) */}
        <div className="space-y-4">
          <Card padding="p-5" className="border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <span className="text-xs font-bold text-gray-500">Rent Due</span>
              <Badge variant={outstandingBalance === 0 ? "success" : "warning"} className="text-[10px] font-bold">
                {outstandingBalance === 0 ? "Paid in Full" : (liveProperty?.nextDueDate ? (isNaN(new Date(liveProperty.nextDueDate).getTime()) ? liveProperty.nextDueDate : new Date(liveProperty.nextDueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) : '1st of Month')}
              </Badge>
            </div>

            <div>
              <p className={`text-3xl font-black tracking-tight ${outstandingBalance === 0 ? 'text-emerald-600' : 'text-gray-900'}`}>
                {formatUsd(outstandingBalance, 2)}
              </p>
              <p className="text-xs text-gray-400 font-medium mt-1">
                Outstanding Balance: <strong className={outstandingBalance === 0 ? 'text-emerald-600' : 'text-gray-700'}>{formatUsd(outstandingBalance, 2)}</strong>
              </p>
            </div>

            <div className="pt-3 border-t border-gray-100 space-y-2 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>Monthly Rent</span>
                <span className="font-bold">{formatUsd(liveProperty?.monthlyRent || 0, 2)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Late Fee</span>
                <span className="font-bold text-emerald-600">$0.00 (On Hold)</span>
              </div>
              {(outstandingBalance === 0 || liveSubmission?.status === 'Confirmed' || latestReceipt) && (
                <div className="pt-2.5 border-t border-emerald-100 flex items-center justify-between">
                  <span className="text-emerald-700 font-bold flex items-center gap-1 text-[11px]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Official Receipt
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenReceiptModal(liveSubmission || latestReceipt)}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded-lg transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download</span>
                  </button>
                </div>
              )}
            </div>
          </Card>

          {/* Need Help Card */}
          <Card padding="p-5" className="border-gray-200 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-gray-800">
              <HelpCircle className="w-4 h-4 text-indigo-600" />
              <h4 className="text-xs font-bold uppercase tracking-wider">Need Help?</h4>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed">
              Contact your property manager with any questions regarding payments or receipts.
            </p>
            <Button
              variant="secondary"
              icon={Send}
              className="w-full text-xs font-bold py-2 justify-center"
              onClick={() => {
                toast('Opening resident messaging...');
              }}
            >
              Send a Message
            </Button>
          </Card>

          {/* Payment Reference Helper Card */}
          <Card padding="p-4" className="border-gray-200/70 bg-gray-50/50 space-y-2">
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-gray-400" />
              Payment Reference (Memo)
            </p>
            <p className="text-xs font-black text-gray-800 break-all">{referenceMemo}</p>
            <p className="text-[10px] text-gray-400">
              Include this reference in your transfer note so the manager can instantly credit your unit.
            </p>
          </Card>
        </div>
      </div>

      {/* 6. OFFICIAL RENT PAYMENT RECEIPT MODAL */}
      <Modal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        title="Official Rent Payment Receipt"
        size="lg"
        footer={
          <div className="flex flex-wrap items-center justify-between w-full gap-2">
            <Button
              variant="secondary"
              icon={Printer}
              onClick={() => handlePrintReceipt(selectedReceiptData)}
            >
              Print / Save as PDF
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                icon={Download}
                onClick={() => handleDownloadReceipt(selectedReceiptData)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                Download PDF Receipt
              </Button>
              <Button
                variant="secondary"
                onClick={() => setIsReceiptModalOpen(false)}
              >
                Close
              </Button>
            </div>
          </div>
        }
      >
        {selectedReceiptData && (
          <div className="space-y-4 text-xs text-gray-700">
            {/* Modal Header */}
            <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
                  RENTLOCK PROPERTY MANAGEMENT
                </span>
                <h3 className="text-base font-black text-gray-900 mt-0.5">Payment Verified &amp; Settled</h3>
                <p className="text-[11px] text-gray-500">Official Settlement Voucher</p>
              </div>
              <div className="text-right">
                <Badge variant="success" className="bg-emerald-100 text-emerald-800 font-bold text-xs">
                  ✓ Paid in Full
                </Badge>
                <p className="font-mono font-bold text-emerald-700 mt-1 text-xs">
                  {selectedReceiptData.receiptNumber}
                </p>
              </div>
            </div>

            {/* Tenant and Property Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Received From</p>
                <p className="text-sm font-bold text-gray-900 mt-0.5">{selectedReceiptData.tenantName}</p>
                {selectedReceiptData.tenantEmail && (
                  <p className="text-[11px] text-gray-500">{selectedReceiptData.tenantEmail}</p>
                )}
                {selectedReceiptData.tenantPhone && (
                  <p className="text-[11px] text-gray-500">{selectedReceiptData.tenantPhone}</p>
                )}
              </div>
              <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Property &amp; Unit</p>
                <p className="text-sm font-bold text-gray-900 mt-0.5">{selectedReceiptData.propertyName}</p>
                <p className="text-[11px] text-gray-600">Unit: <strong>{selectedReceiptData.unitNumber}</strong></p>
                {selectedReceiptData.address && (
                  <p className="text-[11px] text-gray-500">{selectedReceiptData.address}</p>
                )}
              </div>
            </div>

            {/* Payment Summary Box */}
            <div className="p-4 bg-white rounded-xl border border-gray-200 space-y-2.5">
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Confirmation Date:</span>
                <span className="font-semibold text-gray-900">
                  {new Date(selectedReceiptData.date).toLocaleDateString('en-US', {
                    weekday: 'short',
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Payment Method:</span>
                <span className="font-semibold text-gray-900">{selectedReceiptData.paymentMethod}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Reference Memo:</span>
                <code className="bg-gray-100 text-gray-800 px-2 py-0.5 rounded text-[11px]">
                  {selectedReceiptData.referenceMemo}
                </code>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500">Verified By:</span>
                <span className="font-semibold text-gray-900">{selectedReceiptData.verifiedBy}</span>
              </div>
              <div className="pt-2 border-t border-gray-100 flex justify-between items-center">
                <span className="font-bold text-sm text-gray-800">Total Amount Settled:</span>
                <span className="font-black text-lg text-emerald-600">{formatUsd(selectedReceiptData.amount, 2)}</span>
              </div>
              <div className="flex justify-between items-center text-[11px] text-gray-500">
                <span>Remaining Account Balance:</span>
                <span className="font-bold text-gray-900">$0.00</span>
              </div>
            </div>

            <p className="text-[11px] text-gray-400 text-center italic">
              Official digital receipt. You can download or print this document for your personal lease records.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
