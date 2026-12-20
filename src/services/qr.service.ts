import crypto from 'crypto';
import QRCode from 'qrcode';
import { env } from '../config/env';

// QR text is EVT1.<code>.<sig> so forged codes fail before hitting the DB
const PREFIX = 'EVT1';

export function generateTicketCode() {
  return crypto.randomBytes(12).toString('hex');
}

function sign(code: string) {
  return crypto.createHmac('sha256', env.ticketSecret).update(code).digest('base64url').slice(0, 22);
}

export function buildQrPayload(code: string) {
  return `${PREFIX}.${code}.${sign(code)}`;
}

export function parseQrPayload(payload: string): string | null {
  const parts = payload.trim().split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, code, sig] = parts;
  const expected = sign(code);
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? code : null;
}

export async function generateQrDataUrl(code: string) {
  return QRCode.toDataURL(buildQrPayload(code), { errorCorrectionLevel: 'M', margin: 2, width: 320 });
}
