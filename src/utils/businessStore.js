/**
 * Philippine Photobooth Commercial Management Utilities (Bookings, Packages, PHP Quotes,
 * Manual Payment Recording, and Derived Event Analytics).
 * Never invents fixed market pricing; all rates default to operator-editable templates (₱0).
 */

export const PAYMENT_METHODS = [
  { id: 'gcash', label: 'GCash' },
  { id: 'maya', label: 'Maya' },
  { id: 'bank_transfer', label: 'Bank Transfer (BPI / BDO / UnionBank)' },
  { id: 'cash', label: 'Cash' },
  { id: 'other', label: 'Other' },
];

export const PACKAGE_TEMPLATES = [
  {
    id: 'digital-booth',
    name: 'Digital Booth Package',
    description: 'Unlimited digital softcopies + GIF + Live Video (no physical prints)',
    defaultHours: 3,
    defaultRatePhp: 0,
  },
  {
    id: 'classic-print',
    name: 'Classic Print Booth Package',
    description: 'Unlimited 2×6 or 4R prints + Custom event template + Guestbook',
    defaultHours: 3,
    defaultRatePhp: 0,
  },
  {
    id: 'premium-glam',
    name: 'Premium Glam Booth Package',
    description: 'Studio lighting & monochrome/warm glam finish + high-res instant prints',
    defaultHours: 3,
    defaultRatePhp: 0,
  },
  {
    id: 'corporate-activation',
    name: 'Corporate Activation Booth',
    description: 'Custom frame branding + logo overlay + analytics summary',
    defaultHours: 4,
    defaultRatePhp: 0,
  },
];

export function formatPhpCurrency(amount) {
  const num = Number(amount) || 0;
  return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Calculates complete quotation & payment balance in Philippine Pesos (PHP).
 */
export function calculateQuotationAndBalance({
  basePackageAmount = 0,
  extraHours = 0,
  extraHourRate = 0,
  addOns = [],
  discount = 0,
  depositPaid = 0,
  additionalPayments = 0,
  refunds = 0,
}) {
  const base = Math.max(0, Number(basePackageAmount) || 0);
  const overtime = Math.max(0, Number(extraHours) || 0) * Math.max(0, Number(extraHourRate) || 0);
  const addOnsTotal = Array.isArray(addOns)
    ? addOns.reduce((sum, item) => sum + Math.max(0, Number(item?.amount) || 0), 0)
    : 0;
  const disc = Math.max(0, Number(discount) || 0);

  const totalAmount = Math.max(0, base + overtime + addOnsTotal - disc);
  const grossPaid = Math.max(0, Number(depositPaid) || 0) + Math.max(0, Number(additionalPayments) || 0);
  const netPaid = Math.max(0, grossPaid - Math.max(0, Number(refunds) || 0));
  const outstandingBalance = Math.max(0, totalAmount - netPaid);

  let paymentStatus = 'unpaid';
  if (totalAmount > 0 && outstandingBalance === 0) paymentStatus = 'paid';
  else if (netPaid > 0 && outstandingBalance > 0) paymentStatus = 'partial';
  else if (totalAmount === 0 && grossPaid === 0) paymentStatus = 'unpaid';

  return {
    base,
    overtime,
    addOnsTotal,
    discount: disc,
    totalAmount,
    netPaid,
    outstandingBalance,
    paymentStatus,
  };
}

/**
 * Converts `YYYY-MM-DD` and `HH:MM` into epoch minutes for reliable overlap detection.
 */
function toEpochMinutes(dateStr, timeStr) {
  if (!dateStr || !timeStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return Math.floor(Date.UTC(y, m - 1, d, hh, mm) / 60000);
}

/**
 * Detects scheduling overlap between a candidate booking and existing bookings (excluding cancelled).
 */
export function detectBookingOverlap(candidate, existingBookings = []) {
  const startA = toEpochMinutes(candidate?.eventDate, candidate?.startTime);
  if (startA === null) return [];

  const durationMinA = Math.max(30, (Number(candidate?.durationHours || 3) + Number(candidate?.extraHours || 0)) * 60);
  const setupMinA = Math.max(0, Number(candidate?.setupMinutes || 60));
  const winStartA = startA - setupMinA;
  const winEndA = startA + durationMinA;

  const conflicts = [];
  for (const existing of existingBookings) {
    if (!existing || existing.id === candidate.id || existing.status === 'cancelled') continue;
    const startB = toEpochMinutes(existing.eventDate, existing.startTime);
    if (startB === null) continue;

    const durationMinB = Math.max(30, (Number(existing.durationHours || 3) + Number(existing.extraHours || 0)) * 60);
    const setupMinB = Math.max(0, Number(existing.setupMinutes || 60));
    const winStartB = startB - setupMinB;
    const winEndB = startB + durationMinB;

    if (winStartA < winEndB && winStartB < winEndA) {
      conflicts.push(existing);
    }
  }
  return conflicts;
}

/**
 * Computes analytics strictly from real persisted projects, print jobs, and bookings.
 */
export function computeBusinessAnalytics({ bookings = [], projects = [], printJobs = [] }) {
  const activeBookings = (bookings || []).filter((b) => b && b.status !== 'cancelled');
  let totalRevenuePhp = 0;
  let totalCollectedPhp = 0;
  let totalBalancePhp = 0;
  const packageCounts = {};

  for (const b of activeBookings) {
    const fin = calculateQuotationAndBalance(b);
    totalRevenuePhp += fin.totalAmount;
    totalCollectedPhp += fin.netPaid;
    totalBalancePhp += fin.outstandingBalance;
    const pkgKey = b.packageName || b.packageId || 'Custom';
    packageCounts[pkgKey] = (packageCounts[pkgKey] || 0) + 1;
  }

  const totalSessions = (projects || []).length;
  const totalPhotosCaptured = (projects || []).reduce(
    (sum, p) => sum + ((p?.photos || []).filter(Boolean).length || 0),
    0
  );
  const totalPrintsCompleted = (printJobs || [])
    .filter((j) => j && j.status !== 'failed')
    .reduce((sum, j) => sum + (Number(j.copies) || 1), 0);

  return {
    totalSessions,
    totalPhotosCaptured,
    totalPrintsCompleted,
    totalBookings: activeBookings.length,
    totalRevenuePhp,
    totalCollectedPhp,
    totalBalancePhp,
    packageCounts,
  };
}
