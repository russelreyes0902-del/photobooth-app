import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateQuotationAndBalance,
  detectBookingOverlap,
  computeBusinessAnalytics,
  formatPhpCurrency,
} from '../src/utils/businessStore.js';
import { generateQrMatrix, renderQrSvg } from '../src/utils/qrSvg.js';
import { isValidDeliveryEndpoint, generateSessionToken } from '../src/utils/deliveryService.js';

describe('Phase 6 & 9 Philippine Business Management & QR Delivery Tests', () => {
  it('calculates PHP quotations, overtime, add-ons, GCash deposits, refunds, and status accurately', () => {
    const fin = calculateQuotationAndBalance({
      basePackageAmount: 6500,
      extraHours: 2,
      extraHourRate: 1500,
      addOns: [{ label: 'Magnetic Strips', amount: 1000 }],
      discount: 500,
      depositPaid: 3000,
      additionalPayments: 2000,
      refunds: 0,
    });

    assert.equal(fin.totalAmount, 10000);
    assert.equal(fin.netPaid, 5000);
    assert.equal(fin.outstandingBalance, 5000);
    assert.equal(fin.paymentStatus, 'partial');
    assert.equal(formatPhpCurrency(10000), '₱10,000.00');

    const paidFull = calculateQuotationAndBalance({
      basePackageAmount: 5000,
      depositPaid: 5000,
    });
    assert.equal(paidFull.paymentStatus, 'paid');
    assert.equal(paidFull.outstandingBalance, 0);
  });

  it('detects booking schedule overlaps including setup buffer while ignoring cancelled events', () => {
    const existing = [
      { id: 'b1', customerName: 'Ana', eventDate: '2026-12-20', startTime: '18:00', durationHours: 3, setupMinutes: 60, status: 'confirmed' },
      { id: 'b2', customerName: 'Cancelled', eventDate: '2026-12-20', startTime: '14:00', durationHours: 3, setupMinutes: 60, status: 'cancelled' },
    ];

    // 16:00-19:00 overlaps 18:00 (with 60m setup starting at 17:00)
    const overlap = detectBookingOverlap(
      { id: 'new1', eventDate: '2026-12-20', startTime: '16:00', durationHours: 3, setupMinutes: 60 },
      existing
    );
    assert.equal(overlap.length, 1);
    assert.equal(overlap[0].id, 'b1');

    // 13:00-16:00 ends at 16:00, before b1's 17:00 setup window; b2 is cancelled -> 0 conflicts
    const clear = detectBookingOverlap(
      { id: 'new2', eventDate: '2026-12-20', startTime: '13:00', durationHours: 3, setupMinutes: 60 },
      existing
    );
    assert.equal(clear.length, 0);
  });

  it('derives business analytics strictly from persisted records without fabricated numbers', () => {
    const analytics = computeBusinessAnalytics({
      bookings: [
        { id: '1', packageName: 'Classic Print', basePackageAmount: 5000, depositPaid: 2000, status: 'confirmed' },
        { id: '2', packageName: 'Glam Booth', basePackageAmount: 8000, depositPaid: 8000, status: 'cancelled' },
      ],
      projects: [{ id: 'p1', photos: [{}, {}, null, {}] }],
      printJobs: [{ id: 'j1', copies: 2, status: 'completed' }, { id: 'j2', copies: 4, status: 'failed' }],
    });

    assert.equal(analytics.totalBookings, 1);
    assert.equal(analytics.totalRevenuePhp, 5000);
    assert.equal(analytics.totalCollectedPhp, 2000);
    assert.equal(analytics.totalBalancePhp, 3000);
    assert.equal(analytics.totalSessions, 1);
    assert.equal(analytics.totalPhotosCaptured, 3);
    assert.equal(analytics.totalPrintsCompleted, 2);
  });

  it('generates valid QR matrix with finder patterns and validates delivery endpoints', () => {
    const matrix = generateQrMatrix('https://booth.local/dl/ABC12345');
    assert.ok(matrix.length >= 25);
    // Top-left finder center (3,3) must be dark (1)
    assert.equal(matrix[3][3], 1);
    // Top-right finder center
    assert.equal(matrix[3][matrix.length - 4], 1);
    // Bottom-left finder center
    assert.equal(matrix[matrix.length - 4][3], 1);

    const svg = renderQrSvg('https://booth.local/dl/ABC12345', 200);
    assert.ok(svg.startsWith('<svg') && svg.includes('</svg>'));

    assert.equal(isValidDeliveryEndpoint('https://api.example.com/upload'), true);
    assert.equal(isValidDeliveryEndpoint('http://192.168.1.50:4000/upload'), true);
    assert.equal(isValidDeliveryEndpoint('blob:http://localhost/123'), false);
    assert.equal(generateSessionToken().length, 8);
  });
});
