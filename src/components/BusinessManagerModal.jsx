import React, { useState, useEffect } from 'react';
import {
  Briefcase,
  Calendar,
  Plus,
  Trash2,
  X,
  AlertTriangle,
  Check,
  BarChart3,
  Wallet,
  FileText,
} from 'lucide-react';
import {
  PAYMENT_METHODS,
  PACKAGE_TEMPLATES,
  formatPhpCurrency,
  calculateQuotationAndBalance,
  detectBookingOverlap,
  computeBusinessAnalytics,
} from '../utils/businessStore.js';
import {
  getAllStoreRecords,
  putStoreRecord,
  deleteStoreRecord,
  getAllProjects,
} from '../utils/storage.js';

const EMPTY_BOOKING = {
  id: '',
  customerName: '',
  contactInfo: '',
  eventName: '',
  eventType: 'Wedding',
  eventDate: '',
  startTime: '17:00',
  durationHours: 3,
  setupMinutes: 60,
  extraHours: 0,
  extraHourRate: 0,
  venue: '',
  operatorName: '',
  packageId: 'classic-print',
  packageName: 'Classic Print Booth Package',
  basePackageAmount: 0,
  addOns: [],
  discount: 0,
  depositPaid: 0,
  additionalPayments: 0,
  refunds: 0,
  paymentMethod: 'gcash',
  referenceNumber: '',
  paymentDate: '',
  status: 'confirmed',
  notes: '',
};

export default function BusinessManagerModal({ isOpen, onClose }) {
  const [activeTab, setActiveTab] = useState('bookings'); // 'bookings' | 'analytics'
  const [bookings, setBookings] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [form, setForm] = useState(EMPTY_BOOKING);
  const [isEditing, setIsEditing] = useState(false);
  const [overlapWarnings, setOverlapWarnings] = useState([]);
  const [addOnLabel, setAddOnLabel] = useState('');
  const [addOnAmount, setAddOnAmount] = useState('');
  const [statusMsg, setStatusMsg] = useState(null);

  const loadAll = async () => {
    try {
      const [bks, projs, prints] = await Promise.all([
        getAllStoreRecords('bookings'),
        getAllProjects(),
        getAllStoreRecords('printJobs'),
      ]);
      const sorted = (bks || []).sort((a, b) => (a.eventDate || '').localeCompare(b.eventDate || ''));
      setBookings(sorted);
      setAnalytics(computeBusinessAnalytics({ bookings: sorted, projects: projs, printJobs: prints }));
    } catch (e) {
      console.warn('Business manager load warning:', e);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAll();
      setIsEditing(false);
      setForm(EMPTY_BOOKING);
      setOverlapWarnings([]);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isEditing && form.eventDate && form.startTime) {
      setOverlapWarnings(detectBookingOverlap(form, bookings));
    } else {
      setOverlapWarnings([]);
    }
  }, [isEditing, form.eventDate, form.startTime, form.durationHours, form.extraHours, form.setupMinutes, form.id, bookings]);

  if (!isOpen) return null;

  const quote = calculateQuotationAndBalance(form);

  const handleSaveBooking = async (e) => {
    e.preventDefault();
    if (!form.customerName.trim() || !form.eventDate) return;

    const record = {
      ...form,
      id: form.id || `bk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      updatedAt: Date.now(),
      createdAt: form.createdAt || Date.now(),
    };

    await putStoreRecord('bookings', record);
    await loadAll();
    setIsEditing(false);
    setForm(EMPTY_BOOKING);
    setStatusMsg('Booking & PHP payment record saved.');
    setTimeout(() => setStatusMsg(null), 2500);
  };

  const handleDeleteBooking = async (id) => {
    if (!window.confirm('Delete this booking record permanently?')) return;
    await deleteStoreRecord('bookings', id);
    await loadAll();
  };

  const handleAddAddOn = () => {
    if (!addOnLabel.trim()) return;
    setForm((prev) => ({
      ...prev,
      addOns: [...(prev.addOns || []), { label: addOnLabel.trim(), amount: Number(addOnAmount) || 0 }],
    }));
    setAddOnLabel('');
    setAddOnAmount('');
  };

  return (
    <div className="fixed inset-0 z-55 flex items-center justify-center p-2 sm:p-5 bg-black/90 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-6xl h-[92vh] max-h-[860px] bg-studio-950 border border-studio-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-studio-900/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center text-white">
              <Briefcase className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Photobooth Business Management (PH)</h2>
              <p className="text-xs text-slate-400">Bookings, PHP (₱) Quotations, GCash/Maya Payment Logs & Event Analytics</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('bookings')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                activeTab === 'bookings' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Bookings ({bookings.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                activeTab === 'analytics' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Analytics</span>
            </button>
            <button onClick={onClose} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 ml-2">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 text-xs">
          {statusMsg && (
            <div className="mb-4 flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold">
              <Check className="w-4 h-4" />
              <span>{statusMsg}</span>
            </div>
          )}

          {activeTab === 'bookings' ? (
            isEditing ? (
              <form onSubmit={handleSaveBooking} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Col 1: Client & Schedule */}
                <div className="p-4 rounded-2xl bg-studio-900 border border-white/10 space-y-3">
                  <h3 className="font-extrabold text-rose-400 uppercase tracking-wider">1. Client & Event Schedule</h3>
                  <input
                    required
                    placeholder="Customer / Client Name *"
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                  <input
                    placeholder="Contact Info (Phone / FB / Email)"
                    value={form.contactInfo}
                    onChange={(e) => setForm({ ...form, contactInfo: e.target.value })}
                    className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      placeholder="Event Name"
                      value={form.eventName}
                      onChange={(e) => setForm({ ...form, eventName: e.target.value })}
                      className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                    <select
                      value={form.eventType}
                      onChange={(e) => setForm({ ...form, eventType: e.target.value })}
                      className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-2 text-white"
                    >
                      <option>Wedding</option>
                      <option>Debut / Birthday</option>
                      <option>Corporate</option>
                      <option>Baptism / Christening</option>
                      <option>School / Prom</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400">Event Date *</label>
                      <input
                        required
                        type="date"
                        value={form.eventDate}
                        onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Start Time</label>
                      <input
                        type="time"
                        value={form.startTime}
                        onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-2 text-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400">Hours</label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={form.durationHours}
                        onChange={(e) => setForm({ ...form, durationHours: Number(e.target.value) })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Setup (min)</label>
                      <input
                        type="number"
                        min={0}
                        value={form.setupMinutes}
                        onChange={(e) => setForm({ ...form, setupMinutes: Number(e.target.value) })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Status</label>
                      <select
                        value={form.status}
                        onChange={(e) => setForm({ ...form, status: e.target.value })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-1.5 py-1.5 text-white"
                      >
                        <option value="inquiry">Inquiry</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                  </div>
                  <input
                    placeholder="Venue / City"
                    value={form.venue}
                    onChange={(e) => setForm({ ...form, venue: e.target.value })}
                    className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                  <input
                    placeholder="Assigned Operator"
                    value={form.operatorName}
                    onChange={(e) => setForm({ ...form, operatorName: e.target.value })}
                    className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                  />

                  {overlapWarnings.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-400" />
                      <div>
                        <span className="font-bold block">Schedule Overlap Detected!</span>
                        <span className="text-[10px]">
                          Overlaps with: {overlapWarnings.map((o) => `${o.customerName} (${o.startTime})`).join(', ')}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Col 2: Package & PHP Quotation */}
                <div className="p-4 rounded-2xl bg-studio-900 border border-white/10 space-y-3">
                  <h3 className="font-extrabold text-accent-cyan uppercase tracking-wider">2. Package & PHP Quotation (₱)</h3>
                  <select
                    value={form.packageId}
                    onChange={(e) => {
                      const pkg = PACKAGE_TEMPLATES.find((p) => p.id === e.target.value);
                      setForm({
                        ...form,
                        packageId: e.target.value,
                        packageName: pkg?.name || 'Custom Package',
                        durationHours: pkg?.defaultHours || form.durationHours,
                      });
                    }}
                    className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                  >
                    {PACKAGE_TEMPLATES.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                    <option value="custom">Custom Package</option>
                  </select>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400">Package Rate (₱)</label>
                      <input
                        type="number"
                        min={0}
                        value={form.basePackageAmount}
                        onChange={(e) => setForm({ ...form, basePackageAmount: Number(e.target.value) })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Discount (₱)</label>
                      <input
                        type="number"
                        min={0}
                        value={form.discount}
                        onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400">Extra Hours</label>
                      <input
                        type="number"
                        min={0}
                        value={form.extraHours}
                        onChange={(e) => setForm({ ...form, extraHours: Number(e.target.value) })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-1.5 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Rate / Extra Hr (₱)</label>
                      <input
                        type="number"
                        min={0}
                        value={form.extraHourRate}
                        onChange={(e) => setForm({ ...form, extraHourRate: Number(e.target.value) })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-1.5 text-white"
                      />
                    </div>
                  </div>

                  {/* Add-ons */}
                  <div className="space-y-1.5 pt-1 border-t border-white/5">
                    <span className="text-[10px] font-bold text-slate-400">Add-ons (Backdrop, Magnetic Strips, Out-of-Town Fee)</span>
                    <div className="flex gap-1.5">
                      <input
                        placeholder="Add-on item"
                        value={addOnLabel}
                        onChange={(e) => setAddOnLabel(e.target.value)}
                        className="flex-1 bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                      />
                      <input
                        type="number"
                        placeholder="₱"
                        value={addOnAmount}
                        onChange={(e) => setAddOnAmount(e.target.value)}
                        className="w-24 bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                      />
                      <button type="button" onClick={handleAddAddOn} className="px-2.5 bg-white/10 rounded-xl text-white font-bold">
                        +
                      </button>
                    </div>
                    {(form.addOns || []).map((a, i) => (
                      <div key={i} className="flex justify-between items-center bg-black/30 px-2.5 py-1 rounded-lg">
                        <span>{a.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-emerald-300">{formatPhpCurrency(a.amount)}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                addOns: prev.addOns.filter((_, idx) => idx !== i),
                              }))
                            }
                            className="text-rose-400"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-1">
                    <div className="flex justify-between font-bold text-white text-sm">
                      <span>Total Quote:</span>
                      <span className="font-mono text-amber-300">{formatPhpCurrency(quote.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Net Paid:</span>
                      <span className="font-mono text-emerald-400">{formatPhpCurrency(quote.netPaid)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] font-bold">
                      <span>Remaining Balance:</span>
                      <span className="font-mono text-rose-400">{formatPhpCurrency(quote.outstandingBalance)}</span>
                    </div>
                  </div>
                </div>

                {/* Col 3: Manual Payment Records */}
                <div className="p-4 rounded-2xl bg-studio-900 border border-white/10 space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <h3 className="font-extrabold text-emerald-400 uppercase tracking-wider">3. Manual Payment Tracking</h3>
                    <div>
                      <label className="text-[10px] text-slate-400">Payment Method</label>
                      <select
                        value={form.paymentMethod}
                        onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                        className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400">Reservation Deposit (₱)</label>
                        <input
                          type="number"
                          min={0}
                          value={form.depositPaid}
                          onChange={(e) => setForm({ ...form, depositPaid: Number(e.target.value) })}
                          className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Additional Payments (₱)</label>
                        <input
                          type="number"
                          min={0}
                          value={form.additionalPayments}
                          onChange={(e) => setForm({ ...form, additionalPayments: Number(e.target.value) })}
                          className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-1.5 text-white"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400">Refunds (₱)</label>
                        <input
                          type="number"
                          min={0}
                          value={form.refunds}
                          onChange={(e) => setForm({ ...form, refunds: Number(e.target.value) })}
                          className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Payment Date</label>
                        <input
                          type="date"
                          value={form.paymentDate}
                          onChange={(e) => setForm({ ...form, paymentDate: e.target.value })}
                          className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                        />
                      </div>
                    </div>
                    <input
                      placeholder="GCash / Maya / Bank Reference No."
                      value={form.referenceNumber}
                      onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                      className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 font-mono text-white"
                    />
                    <textarea
                      rows={3}
                      placeholder="Event notes, setup requests, backdrop choice..."
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-white resize-none"
                    />
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="flex-1 py-2.5 bg-white/5 hover:bg-white/10 rounded-xl font-bold text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="flex-1 py-2.5 bg-gradient-to-r from-rose-500 to-pink-500 text-white rounded-xl font-bold shadow-lg"
                    >
                      Save Booking
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-slate-400">Upcoming & recorded events sorted by date</p>
                  <button
                    onClick={() => {
                      setForm(EMPTY_BOOKING);
                      setIsEditing(true);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-rose-500 to-pink-500 text-white rounded-xl font-bold shadow-lg"
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Booking / Quote</span>
                  </button>
                </div>

                {bookings.length === 0 ? (
                  <div className="p-10 text-center bg-studio-900 rounded-2xl border border-white/5 text-slate-500">
                    <FileText className="w-10 h-10 mx-auto mb-2 opacity-50" />
                    <p className="font-bold text-slate-300">No bookings recorded yet</p>
                    <p className="mt-1">Create your first event booking to track schedules, PHP quotes, and GCash/Maya payments.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {bookings.map((b) => {
                      const fin = calculateQuotationAndBalance(b);
                      return (
                        <div
                          key={b.id}
                          onClick={() => {
                            setForm({ ...EMPTY_BOOKING, ...b });
                            setIsEditing(true);
                          }}
                          className="p-4 rounded-2xl bg-studio-900 border border-white/10 hover:border-rose-500/50 cursor-pointer flex flex-col gap-2 transition-all"
                        >
                          <div className="flex justify-between items-start">
                            <div>
                              <h4 className="font-extrabold text-sm text-white">
                                {b.customerName} {b.eventName ? `— ${b.eventName}` : ''}
                              </h4>
                              <p className="text-[11px] text-slate-400">
                                {b.eventDate} • {b.startTime} ({b.durationHours}h) • {b.venue || 'Venue TBD'}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                fin.paymentStatus === 'paid'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : fin.paymentStatus === 'partial'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {fin.paymentStatus}
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-white/5">
                            <span className="text-[11px] text-slate-300">{b.packageName}</span>
                            <div className="flex items-center gap-3">
                              <span className="font-mono font-bold text-amber-300">{formatPhpCurrency(fin.totalAmount)}</span>
                              {fin.outstandingBalance > 0 && (
                                <span className="font-mono text-[10px] text-rose-400">
                                  Bal: {formatPhpCurrency(fin.outstandingBalance)}
                                </span>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteBooking(b.id);
                                }}
                                className="p-1 text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          ) : (
            /* ANALYTICS TAB (derived strictly from real IndexedDB records) */
            analytics && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Saved Photo Sessions', value: analytics.totalSessions, color: 'text-rose-400' },
                    { label: 'Captured Photos', value: analytics.totalPhotosCaptured, color: 'text-accent-cyan' },
                    { label: 'Print Copies Logged', value: analytics.totalPrintsCompleted, color: 'text-amber-300' },
                    { label: 'Active Bookings', value: analytics.totalBookings, color: 'text-emerald-400' },
                  ].map((stat) => (
                    <div key={stat.label} className="p-4 rounded-2xl bg-studio-900 border border-white/10">
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 block">{stat.label}</span>
                      <span className={`text-2xl font-black font-mono mt-1 block ${stat.color}`}>{stat.value}</span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-4 rounded-2xl bg-studio-900 border border-white/10">
                    <span className="text-[10px] text-slate-400 uppercase block">Total Contracted Revenue</span>
                    <span className="text-xl font-black font-mono text-white mt-1 block">
                      {formatPhpCurrency(analytics.totalRevenuePhp)}
                    </span>
                  </div>
                  <div className="p-4 rounded-2xl bg-studio-900 border border-white/10">
                    <span className="text-[10px] text-slate-400 uppercase block">Collected Payments</span>
                    <span className="text-xl font-black font-mono text-emerald-400 mt-1 block">
                      {formatPhpCurrency(analytics.totalCollectedPhp)}
                    </span>
                  </div>
                  <div className="p-4 rounded-2xl bg-studio-900 border border-white/10">
                    <span className="text-[10px] text-slate-400 uppercase block">Outstanding Balances</span>
                    <span className="text-xl font-black font-mono text-rose-400 mt-1 block">
                      {formatPhpCurrency(analytics.totalBalancePhp)}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-studio-900 border border-white/10">
                  <h4 className="font-bold text-white mb-2 flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-amber-400" />
                    <span>Package Breakdown</span>
                  </h4>
                  {Object.keys(analytics.packageCounts).length === 0 ? (
                    <p className="text-slate-500">No active bookings yet to aggregate package breakdown.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {Object.entries(analytics.packageCounts).map(([pkg, cnt]) => (
                        <div key={pkg} className="flex justify-between items-center bg-black/30 px-3 py-2 rounded-xl">
                          <span className="text-slate-200 font-semibold">{pkg}</span>
                          <span className="font-mono text-rose-300 font-bold">{cnt} booking(s)</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
