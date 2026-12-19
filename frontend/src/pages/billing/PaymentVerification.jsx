import { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2, XCircle, RotateCcw, AlertTriangle, Clock,
  DollarSign, User, Building2, Calendar, FileText, Check, X,
  ArrowRight, ShieldAlert, History, Copy, Plus, Filter, Search, Lock
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Modal from '../../components/ui/Modal';
import apiClient from '../../services/apiClient';
import { formatUsd } from '../../utils/formatters';
import { updateAdminPortalState } from '../../data/adminPortalStore';
import toast from 'react-hot-toast';

export default function PaymentVerification({ mode = 'pending' }) { // 'pending' | 'reversals' | 'all'
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSub, setSelectedSub] = useState(null);

  // Modals state
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [isReverseOpen, setIsReverseOpen] = useState(false);
  const [isManualPaymentOpen, setIsManualPaymentOpen] = useState(false);

  // Form inputs
  const [confirmForm, setConfirmForm] = useState({ receivedDate: new Date().toISOString().split('T')[0], amount: '' });
  const [rejectReason, setRejectReason] = useState('Payment not received in account');
  const [reverseForm, setReverseForm] = useState({
    reason: 'Bounced Check (NSF)',
    returnedCheckFee: 35,
    notifyTenant: true,
  });

  // Manual payment entry form
  const [manualForm, setManualForm] = useState({
    tenantName: '',
    propertyName: 'Oakridge Properties LLC',
    unitNumber: 'A-101',
    amount: '1500',
    paymentMethod: 'Cash',
    referenceMemo: 'OFFICE CASH RECEIPT',
    autoConfirm: true,
  });

  const fetchSubmissions = async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/payments/submissions');
      const list = res?.data || res;
      setSubmissions(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('[PaymentVerification] Fetch submissions error:', err);
      toast.error('Failed to load payment submissions from database.');
      setSubmissions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubmissions();
  }, []);

  // Filter list by mode and search query
  const filteredList = useMemo(() => {
    let list = submissions;
    if (mode === 'pending') {
      list = list.filter((s) => s.status === 'Pending Verification');
    } else if (mode === 'reversals') {
      list = list.filter((s) => s.status === 'Confirmed' || s.status === 'Rejected' || s.status === 'Reversed');
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((s) =>
        (s.tenantName || '').toLowerCase().includes(q) ||
        (s.paymentNumber || '').toLowerCase().includes(q) ||
        (s.propertyName || '').toLowerCase().includes(q) ||
        (s.unitNumber || '').toLowerCase().includes(q) ||
        (s.paymentMethod || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [submissions, mode, searchQuery]);

  // Actions
  const handleConfirm = async () => {
    if (!selectedSub) return;
    let confirmedSub = null;
    const finalAmount = Number(selectedSub.amount) || 0;
    try {
      const res = await apiClient.post(`/payments/submissions/${selectedSub.paymentNumber}/confirm`, {
        amount: finalAmount,
        receivedDate: confirmForm.receivedDate,
      });
      confirmedSub = res?.data?.submission || res?.submission;
      toast.success(`Payment ${selectedSub.paymentNumber} confirmed! Balance cleared and receipt issued.`);
    } catch (err) {
      console.error('Confirm payment error:', err);
      return toast.error(`Database Error: ${err?.message || 'Failed to confirm payment on server'}`);
    }

    const receiptNum = confirmedSub?.receiptNumber || `RCT-${Math.floor(1000 + Math.random() * 9000)}`;
    const updated = submissions.map((s) =>
      s.paymentNumber === selectedSub.paymentNumber
        ? {
            ...s,
            ...(confirmedSub || {}),
            status: 'Confirmed',
            confirmedAmount: finalAmount,
            receiptNumber: receiptNum,
            auditHistory: confirmedSub?.auditHistory || [
              ...(s.auditHistory || []),
              { date: new Date().toISOString(), actor: 'Robert King (Admin)', action: 'Payment confirmed by management', status: 'Confirmed' },
            ],
          }
        : s
    );
    setSubmissions(updated);
    localStorage.setItem('custom_payment_submissions', JSON.stringify(updated));

    try {
      updateAdminPortalState((prev) => {
        const newReceipt = {
          id: receiptNum,
          receiptNumber: receiptNum,
          date: confirmForm.receivedDate || new Date().toISOString().slice(0, 10),
          tenantName: selectedSub.tenantName,
          propertyName: selectedSub.propertyName,
          unitNumber: selectedSub.unitNumber,
          method: selectedSub.paymentMethod || 'Online QR',
          amount: finalAmount,
          remainingBalance: 0,
          status: 'Posted',
          invoiceId: selectedSub.invoiceId || 'INV-2026-RENT',
          receivedByStaff: 'Robert King (Admin)',
          allocations: [
            { invoiceId: selectedSub.invoiceId || 'INV-2026-RENT', allocated: finalAmount, label: 'Rent Allocation · Verified Escrow' }
          ],
          auditLog: [
            `${new Date().toLocaleDateString('en-US')} · Payment verified and confirmed by Robert King (Admin)`
          ],
        };
        const prevAudit = prev.receiptsAudit || [];
        const filtered = prevAudit.filter((r) => r.id !== receiptNum);
        return {
          ...prev,
          receiptsAudit: [newReceipt, ...filtered],
        };
      });
    } catch {}

    try {
      window.dispatchEvent(new CustomEvent('pm:payment_verified', { detail: { paymentNumber: selectedSub.paymentNumber, receiptNumber: receiptNum } }));
      window.dispatchEvent(new Event('rentlock_payments_changed'));
    } catch {}
    setIsConfirmOpen(false);
    setSelectedSub(null);
  };

  const handleReject = async () => {
    if (!selectedSub) return;
    try {
      await apiClient.post(`/payments/submissions/${selectedSub.paymentNumber}/reject`, {
        reason: rejectReason,
      });
      toast.success(`Payment ${selectedSub.paymentNumber} rejected. Tenant notified.`);
    } catch (err) {
      console.error('Reject payment error:', err);
      return toast.error(`Database Error: ${err?.message || 'Failed to reject payment on server'}`);
    }

    const updated = submissions.map((s) =>
      s.paymentNumber === selectedSub.paymentNumber
        ? {
            ...s,
            status: 'Rejected',
            rejectionReason: rejectReason,
            auditHistory: [
              ...(s.auditHistory || []),
              { date: new Date().toISOString(), actor: 'Robert King (Admin)', action: `Payment rejected: ${rejectReason}`, status: 'Rejected' },
            ],
          }
        : s
    );
    setSubmissions(updated);
    localStorage.setItem('custom_payment_submissions', JSON.stringify(updated));
    setIsRejectOpen(false);
    setSelectedSub(null);
  };

  const handleReverse = async () => {
    if (!selectedSub) return;
    try {
      await apiClient.post(`/payments/submissions/${selectedSub.paymentNumber}/reverse`, reverseForm);
      toast.success(`Payment ${selectedSub.paymentNumber} reversed (${reverseForm.reason}). Balance restored.`);
    } catch (err) {
      console.error('Reverse payment error:', err);
      return toast.error(`Database Error: ${err?.message || 'Failed to reverse payment on server'}`);
    }

    const updated = submissions.map((s) =>
      s.paymentNumber === selectedSub.paymentNumber
        ? {
            ...s,
            status: 'Reversed',
            reversalReason: reverseForm.reason,
            returnedCheckFee: Number(reverseForm.returnedCheckFee || 0),
            auditHistory: [
              ...(s.auditHistory || []),
              { date: new Date().toISOString(), actor: 'Robert King (Admin)', action: `Payment reversed: ${reverseForm.reason} (Fee: $${reverseForm.returnedCheckFee})`, status: 'Reversed' },
            ],
          }
        : s
    );
    setSubmissions(updated);
    localStorage.setItem('custom_payment_submissions', JSON.stringify(updated));
    setIsReverseOpen(false);
    setSelectedSub(null);
  };

  const handleUndoRejection = async (sub) => {
    try {
      await apiClient.post(`/payments/submissions/${sub.paymentNumber}/undo-rejection`, {});
      toast.success(`Rejection undone for ${sub.paymentNumber}. Returned to Pending Verification.`);
    } catch (err) {
      console.error('Undo rejection error:', err);
      return toast.error(`Database Error: ${err?.message || 'Failed to undo rejection on server'}`);
    }

    const updated = submissions.map((s) =>
      s.paymentNumber === sub.paymentNumber
        ? {
            ...s,
            status: 'Pending Verification',
            rejectionReason: null,
            auditHistory: [
              ...(s.auditHistory || []),
              { date: new Date().toISOString(), actor: 'Robert King (Admin)', action: 'Rejection reversed by management · Pending Re-Verification', status: 'Pending Verification' },
            ],
          }
        : s
    );
    setSubmissions(updated);
    localStorage.setItem('custom_payment_submissions', JSON.stringify(updated));
  };

  const handleCreateManualPayment = async () => {
    if (!manualForm.tenantName || !manualForm.amount) {
      return toast.error('Tenant name and amount are required.');
    }

    const payNum = `PMT-${Math.floor(100000 + Math.random() * 900000)}`;
    const newSub = {
      id: payNum,
      paymentNumber: payNum,
      tenantName: manualForm.tenantName,
      propertyName: manualForm.propertyName,
      unitNumber: manualForm.unitNumber,
      amount: Number(manualForm.amount),
      paymentMethod: manualForm.paymentMethod,
      paymentDate: new Date().toISOString(),
      referenceMemo: manualForm.referenceMemo,
      status: manualForm.autoConfirm ? 'Confirmed' : 'Pending Verification',
      confirmedAmount: manualForm.autoConfirm ? Number(manualForm.amount) : undefined,
      receiptNumber: manualForm.autoConfirm ? `CSH-${Math.floor(1000 + Math.random() * 9000)}` : undefined,
      submittedAt: new Date().toISOString(),
      auditHistory: [
        {
          date: new Date().toISOString(),
          actor: 'Robert King (Admin)',
          action: manualForm.autoConfirm ? 'Manual offline payment recorded & posted' : 'Manual payment recorded, awaiting check clearance',
          status: manualForm.autoConfirm ? 'Confirmed' : 'Pending Verification',
        },
      ],
    };

    try {
      await apiClient.post('/payments/submissions', newSub);
      const updated = [newSub, ...submissions];
      setSubmissions(updated);
      localStorage.setItem('custom_payment_submissions', JSON.stringify(updated));
      if (manualForm.autoConfirm) {
        try {
          window.dispatchEvent(new CustomEvent('pm:payment_verified', { detail: { paymentNumber: payNum, receiptNumber: newSub.receiptNumber } }));
          window.dispatchEvent(new Event('rentlock_payments_changed'));
        } catch {}
      }
      setIsManualPaymentOpen(false);
      toast.success(`Payment ${payNum} successfully recorded in database!`);
    } catch (err) {
      console.error('Failed to save payment submission to database:', err);
      toast.error(`Database Error: ${err?.message || 'Failed to record payment in database'}`);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* TOP CONTROL BAR */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search tenant, unit, payment #..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-4 py-2 text-xs font-semibold rounded-xl border border-gray-200 bg-white focus:border-indigo-600 focus:ring-1 focus:ring-indigo-400 outline-none w-64 shadow-xs"
            />
          </div>
          <span className="text-xs text-gray-400 font-bold">
            Showing {filteredList.length} records
          </span>
        </div>

        <Button
          variant="primary"
          icon={Plus}
          onClick={() => setIsManualPaymentOpen(true)}
          className="py-2 px-4 text-xs font-bold shadow-md shadow-indigo-100"
        >
          Record Manual Payment
        </Button>
      </div>

      {/* LIST OR EMPTY STATE */}
      {filteredList.length === 0 ? (
        <Card padding="p-12" className="text-center">
          <CheckCircle2 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-gray-800">
            {mode === 'pending' ? 'No pending payment verifications' : 'No records found'}
          </h3>
          <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
            {mode === 'pending'
              ? 'When tenants submit payments via Zelle, Cash App, Check, or Cash, they will appear here for review and confirmation.'
              : 'Cleared and reversed payment history will be retained here for full audit trail.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredList.map((sub) => {
            const isPending = sub.status === 'Pending Verification';
            const isConfirmed = sub.status === 'Confirmed';
            const isRejected = sub.status === 'Rejected';
            const isReversed = sub.status === 'Reversed';

            return (
              <Card
                key={sub.paymentNumber}
                padding="p-0"
                className="overflow-hidden border-gray-200/80 shadow-xs hover:border-indigo-200 transition-all"
              >
                {/* CARD HEADER (MATCHING SPEC PAGE 5) */}
                <div className="p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 border-b border-gray-100 bg-gray-50/40">
                  <div className="flex items-center gap-3.5">
                    <span
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-xs text-white shadow-xs ${
                        sub.paymentMethod?.toLowerCase().includes('zelle')
                          ? 'bg-purple-600'
                          : sub.paymentMethod?.toLowerCase().includes('cash app')
                          ? 'bg-emerald-500'
                          : sub.paymentMethod?.toLowerCase().includes('cash')
                          ? 'bg-teal-600'
                          : sub.paymentMethod?.toLowerCase().includes('check')
                          ? 'bg-blue-600'
                          : 'bg-indigo-600'
                      }`}
                    >
                      {sub.paymentMethod?.slice(0, 5) || 'PAY'}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                          Rent Payment Submitted
                        </span>
                        <Badge
                          variant={
                            isConfirmed
                              ? 'success'
                              : isPending
                              ? 'warning'
                              : 'danger'
                          }
                          className="text-[9px] py-0.5 px-2 font-bold"
                        >
                          {sub.status}
                        </Badge>
                      </div>
                      <p className="text-xl font-black text-gray-900 mt-0.5">
                        {formatUsd(sub.amount, 2)}
                      </p>
                    </div>
                  </div>

                  {/* ACTION BUTTONS (MATCHING SPEC PAGE 5 & 8) */}
                  <div className="flex items-center gap-2 w-full lg:w-auto justify-end">
                    {isPending && (
                      <>
                        <Button
                          variant="success"
                          icon={Check}
                          onClick={() => {
                            setSelectedSub(sub);
                            setConfirmForm({ receivedDate: new Date().toISOString().split('T')[0], amount: String(sub.amount) });
                            setIsConfirmOpen(true);
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-4 shadow-sm"
                        >
                          Confirm Payment
                        </Button>
                        <Button
                          variant="danger"
                          icon={X}
                          onClick={() => {
                            setSelectedSub(sub);
                            setIsRejectOpen(true);
                          }}
                          className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs py-2 px-4 shadow-sm"
                        >
                          Reject Payment
                        </Button>
                      </>
                    )}

                    {isConfirmed && (
                      <Button
                        variant="danger"
                        icon={RotateCcw}
                        onClick={() => {
                          setSelectedSub(sub);
                          setIsReverseOpen(true);
                        }}
                        className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs py-2 px-3.5"
                      >
                        Reverse Payment (NSF / Bounce)
                      </Button>
                    )}

                    {isRejected && (
                      <Button
                        variant="secondary"
                        icon={RotateCcw}
                        onClick={() => handleUndoRejection(sub)}
                        className="bg-white hover:bg-gray-100 border border-gray-300 font-bold text-xs py-2 px-3.5"
                      >
                        Undo Rejection
                      </Button>
                    )}
                  </div>
                </div>

                {/* CARD BODY DETAILS GRID */}
                <div className="p-5 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-0.5">
                      Tenant
                    </span>
                    <p className="font-bold text-gray-800">{sub.tenantName}</p>
                    <p className="text-[11px] text-gray-400 truncate">{sub.tenantEmail || '—'}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-0.5">
                      Property &amp; Unit
                    </span>
                    <p className="font-bold text-gray-800">{sub.propertyName}</p>
                    <p className="text-[11px] text-indigo-600 font-semibold">{sub.unitNumber}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-0.5">
                      Payment Method &amp; Date
                    </span>
                    <p className="font-bold text-gray-800">{sub.paymentMethod}</p>
                    <p className="text-[11px] text-gray-400">
                      {new Date(sub.paymentDate).toLocaleDateString()}
                    </p>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-0.5">
                      Payment Reference (Memo)
                    </span>
                    <p className="font-black text-indigo-900 truncate">{sub.referenceMemo || '—'}</p>
                    <p className="text-[10px] text-gray-400"># {sub.paymentNumber}</p>
                  </div>
                </div>

                {/* NOTICE / AUDIT BANNER */}
                {isPending && (
                  <div className="px-5 py-2.5 bg-blue-50/50 border-t border-blue-100/50 text-[11px] text-blue-900 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Clock className="w-3.5 h-3.5 text-blue-600" />
                      Verify that the funds have been received in your bank/drawer before confirming this payment.
                    </span>
                    <span className="font-bold text-emerald-700 bg-emerald-100/60 px-2 py-0.5 rounded">
                      Late fee on hold
                    </span>
                  </div>
                )}

                {isRejected && sub.rejectionReason && (
                  <div className="px-5 py-2.5 bg-rose-50/60 border-t border-rose-100 text-[11px] text-rose-800 flex items-center justify-between">
                    <span>
                      <strong>Rejection Reason:</strong> {sub.rejectionReason}
                    </span>
                    <span className="text-gray-400">Tenant notified via in-app alert</span>
                  </div>
                )}

                {isReversed && sub.reversalReason && (
                  <div className="px-5 py-2.5 bg-amber-50/60 border-t border-amber-100 text-[11px] text-amber-900 flex items-center justify-between">
                    <span>
                      <strong>Reversal Reason:</strong> {sub.reversalReason} · Returned-Check Fee: <strong>${sub.returnedCheckFee || 35}</strong>
                    </span>
                    <span className="font-bold text-rose-600">Balance restored to tenant</span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* MODAL 1: CONFIRM PAYMENT (MATCHING SPEC PAGE 5) */}
      <Modal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        title="Confirm Payment Verification"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIsConfirmOpen(false)}>Cancel</Button>
            <Button variant="success" icon={Check} onClick={handleConfirm} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
              ✓ Confirm &amp; Post Payment
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-gray-600 leading-relaxed">
            Confirming this payment will mark the rent balance as paid, credit the tenant's ledger, and issue an official receipt.
          </p>

          <div className="p-3 bg-gray-50 rounded-xl space-y-2">
            <div className="flex justify-between">
              <span className="text-gray-500">Tenant</span>
              <strong className="text-gray-800">{selectedSub?.tenantName}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Property / Unit</span>
              <strong className="text-gray-800">{selectedSub?.propertyName} ({selectedSub?.unitNumber})</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Payment Method</span>
              <strong className="text-indigo-600">{selectedSub?.paymentMethod}</strong>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                Confirmed Amount ($)
              </label>
              <span className="text-[10px] text-gray-500 font-medium flex items-center gap-1">
                <Lock className="w-3 h-3 text-gray-400" /> Non-editable (Tenant Submitted)
              </span>
            </div>
            <div className="relative">
              <input
                type="text"
                readOnly
                disabled
                value={selectedSub?.amount !== undefined ? selectedSub.amount : (confirmForm.amount || 0)}
                className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-gray-200 bg-gray-100 text-gray-700 cursor-not-allowed select-none outline-none"
              />
              <Lock className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-2.5" />
            </div>
            <p className="text-[10px] text-gray-400 mt-1">
              Amount is fixed to the payment submitted by the resident and cannot be modified.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
              Actual Date Funds Received
            </label>
            <input
              type="date"
              value={confirmForm.receivedDate}
              onChange={(e) => setConfirmForm((p) => ({ ...p, receivedDate: e.target.value }))}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none focus:border-emerald-500"
            />
          </div>
        </div>
      </Modal>

      {/* MODAL 2: REJECT PAYMENT (MATCHING SPEC PAGE 5) */}
      <Modal
        isOpen={isRejectOpen}
        onClose={() => setIsRejectOpen(false)}
        title="Reject Payment Notification"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIsRejectOpen(false)}>Cancel</Button>
            <Button variant="danger" icon={X} onClick={handleReject} className="bg-rose-600 hover:bg-rose-700 text-white font-bold">
              Reject Payment
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-gray-600 leading-relaxed">
            Rejecting this payment will alert the tenant that the funds were not received. The outstanding balance will remain due and late fees will be recalculated.
          </p>

          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
              Reason for Rejection *
            </label>
            <select
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none focus:border-rose-500"
            >
              <option value="Payment not received in account">Payment not received in account</option>
              <option value="Invalid transaction reference code">Invalid transaction reference code</option>
              <option value="Incorrect payment amount sent">Incorrect payment amount sent</option>
              <option value="Check returned / Non-sufficient funds">Check returned / Non-sufficient funds</option>
              <option value="Duplicate submission">Duplicate submission</option>
            </select>
          </div>
        </div>
      </Modal>

      {/* MODAL 3: REVERSE A CONFIRMED PAYMENT (MATCHING SPEC PAGE 8) */}
      <Modal
        isOpen={isReverseOpen}
        onClose={() => setIsReverseOpen(false)}
        title="Reverse a Confirmed Payment"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIsReverseOpen(false)}>Cancel</Button>
            <Button variant="danger" icon={RotateCcw} onClick={handleReverse} className="bg-rose-600 hover:bg-rose-700 text-white font-bold">
              Reverse Payment
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-gray-600 leading-relaxed">
            Reverse a previously confirmed payment (e.g., bounced check, NSF, incorrect amount, duplicate).
          </p>

          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
              Reason for Reversal *
            </label>
            <select
              value={reverseForm.reason}
              onChange={(e) => setReverseForm((p) => ({ ...p, reason: e.target.value }))}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none focus:border-rose-500"
            >
              <option value="Bounced Check (NSF)">Bounced Check / Insufficient Funds (NSF)</option>
              <option value="Returned payment">Returned payment</option>
              <option value="Incorrect payment amount">Incorrect payment amount</option>
              <option value="Duplicate payment">Duplicate payment</option>
              <option value="Payment confirmed by mistake">Payment confirmed by mistake</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3 p-3 bg-gray-50 rounded-xl">
            <div>
              <span className="text-[10px] text-gray-400 uppercase font-bold">Restore Rent Balance</span>
              <p className="font-black text-gray-800 text-sm mt-0.5">{formatUsd(selectedSub?.amount || 1500, 2)}</p>
            </div>
            <div>
              <span className="text-[10px] text-gray-400 uppercase font-bold">Returned-Check Fee</span>
              <input
                type="number"
                value={reverseForm.returnedCheckFee}
                onChange={(e) => setReverseForm((p) => ({ ...p, returnedCheckFee: e.target.value }))}
                className="w-full text-xs font-bold px-2 py-1 rounded border border-gray-200 mt-0.5"
              />
            </div>
          </div>

          <div className="p-3 bg-rose-50/70 border border-rose-200/60 rounded-xl flex items-center justify-between font-bold">
            <span className="text-rose-900">New Outstanding Balance:</span>
            <span className="text-base text-rose-700">
              {formatUsd(Number(selectedSub?.amount || 1500) + Number(reverseForm.returnedCheckFee || 0), 2)}
            </span>
          </div>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={reverseForm.notifyTenant}
              onChange={(e) => setReverseForm((p) => ({ ...p, notifyTenant: e.target.checked }))}
              className="rounded text-rose-600 focus:ring-rose-500"
            />
            <span className="text-xs text-gray-700 font-medium">Notify tenant of this reversal and updated balance</span>
          </label>
        </div>
      </Modal>

      {/* MODAL 4: RECORD MANUAL PAYMENT (MATCHING SPEC PAGE 6) */}
      <Modal
        isOpen={isManualPaymentOpen}
        onClose={() => setIsManualPaymentOpen(false)}
        title="Record Manual / Offline Payment"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIsManualPaymentOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={Plus} onClick={handleCreateManualPayment} className="font-bold">
              Record Payment
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
              Tenant Name *
            </label>
            <input
              type="text"
              placeholder="e.g. John Martinez"
              value={manualForm.tenantName}
              onChange={(e) => setManualForm((p) => ({ ...p, tenantName: e.target.value }))}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Property
              </label>
              <input
                type="text"
                value={manualForm.propertyName}
                onChange={(e) => setManualForm((p) => ({ ...p, propertyName: e.target.value }))}
                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Unit Number
              </label>
              <input
                type="text"
                value={manualForm.unitNumber}
                onChange={(e) => setManualForm((p) => ({ ...p, unitNumber: e.target.value }))}
                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Amount Received ($) *
              </label>
              <input
                type="number"
                value={manualForm.amount}
                onChange={(e) => setManualForm((p) => ({ ...p, amount: e.target.value }))}
                className="w-full text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Payment Method
              </label>
              <select
                value={manualForm.paymentMethod}
                onChange={(e) => setManualForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none"
              >
                <option value="Cash">Cash (Office Drawer)</option>
                <option value="Personal Check">Personal Check</option>
                <option value="Money Order">Money Order</option>
                <option value="Zelle">Zelle</option>
                <option value="Cash App">Cash App</option>
                <option value="Bank Wire">Bank Wire</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
              Check # / Reference Memo
            </label>
            <input
              type="text"
              placeholder="e.g. Check #1042 or Cash in Office"
              value={manualForm.referenceMemo}
              onChange={(e) => setManualForm((p) => ({ ...p, referenceMemo: e.target.value }))}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 outline-none"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={manualForm.autoConfirm}
              onChange={(e) => setManualForm((p) => ({ ...p, autoConfirm: e.target.checked }))}
              className="rounded text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-xs text-gray-700 font-medium">Immediately post as Confirmed &amp; issue receipt</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
