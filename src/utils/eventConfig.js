/**
 * Persistent Event Branding, Glam Booth & Operator Kiosk Configuration.
 */

const EVENT_CONFIG_KEY = 'retrobooth_event_config_v1';

export const DEFAULT_EVENT_CONFIG = {
  eventName: 'RetroBooth Studio Event',
  clientNames: '',
  eventDate: '',
  hashtag: '',
  footerText: '',
  logoDataUrl: null,
  glamModeDefault: false,
  kioskEnabled: false,
  attractTitle: 'TAP TO START',
  attractSubtitle: 'Step inside, strike 4 poses, and take home instant prints!',
  inactivityTimeoutSec: 90,
  operatorPin: '1234',
  defaultPrintFormat: '4x6-duo',
  retentionDays: 30,
  deliveryEndpointUrl: '',
  deliveryExpirationHours: 24,
  deliveryMaxDownloads: 10,
};

export function loadEventConfig() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_EVENT_CONFIG };
    const raw = localStorage.getItem(EVENT_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_EVENT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_EVENT_CONFIG,
      ...parsed,
    };
  } catch (e) {
    return { ...DEFAULT_EVENT_CONFIG };
  }
}

export function saveEventConfig(partial) {
  const merged = {
    ...loadEventConfig(),
    ...partial,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EVENT_CONFIG_KEY, JSON.stringify(merged));
    }
  } catch (e) {
    throw new Error('Failed to save event configuration (storage quota may be full if logo is very large).');
  }
  return merged;
}

export function verifyOperatorPin(inputPin, configuredPin = '1234') {
  return String(inputPin || '').trim() === String(configuredPin || '1234').trim();
}
