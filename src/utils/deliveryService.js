/**
 * Cross-Device QR Delivery Service Abstraction.
 * Enforces architectural honesty: browser IndexedDB / blob: URLs are local-only
 * and cannot be scanned from a guest phone unless uploaded to a configured
 * LAN Companion Server or Cloud Delivery API endpoint.
 */

export function generateSessionToken() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function isValidDeliveryEndpoint(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

/**
 * Publishes a rendered strip PNG Blob + session metadata to an operator-configured
 * LAN Companion or Cloud Delivery API (`POST <endpointUrl>`).
 * Never fabricates a working share link when offline or unconfigured.
 */
export async function publishToDeliveryBackend({
  endpointUrl,
  pngBlob,
  sessionToken,
  expirationHours = 24,
  maxDownloads = 10,
  eventMeta = null,
  guestMessage = '',
}) {
  if (!isValidDeliveryEndpoint(endpointUrl)) {
    throw new Error(
      'No valid delivery backend URL is configured. Set a LAN Companion or Cloud API endpoint in Operator Settings.'
    );
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Device appears offline. Cross-device QR delivery requires LAN or internet connectivity.');
  }
  if (!pngBlob || pngBlob.size <= 0) {
    throw new Error('Rendered photo strip image is empty.');
  }

  const token = sessionToken || generateSessionToken();
  const form = new FormData();
  form.append('file', pngBlob, `retrobooth-${token}.png`);
  form.append('token', token);
  form.append('expirationHours', String(expirationHours));
  form.append('maxDownloads', String(maxDownloads));
  if (eventMeta) form.append('eventMeta', JSON.stringify(eventMeta));
  if (guestMessage) form.append('guestMessage', guestMessage);

  const response = await fetch(endpointUrl.trim(), {
    method: 'POST',
    body: form,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Delivery server returned HTTP ${response.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
  }

  const data = await response.json().catch(() => ({}));
  const downloadUrl = data.downloadUrl || data.url;
  if (!downloadUrl || typeof downloadUrl !== 'string') {
    throw new Error('Delivery server response did not include a guest `downloadUrl`.');
  }

  return {
    token,
    downloadUrl,
    expiresAt: data.expiresAt || Date.now() + expirationHours * 3600 * 1000,
    maxDownloads,
  };
}
