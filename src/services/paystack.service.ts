import crypto from 'crypto';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

export interface InitializeInput {
  email: string;
  amountKobo: number;
  reference: string;
  metadata?: Record<string, unknown>;
  callbackUrl?: string;
}

export interface PaystackVerifyData {
  status: 'success' | 'failed' | 'abandoned' | string;
  reference: string;
  amount: number; // kobo
  currency: string;
  channel?: string;
  paid_at?: string;
}

// tests swap this out with setPaystackClient
export interface PaystackClient {
  initialize(input: InitializeInput): Promise<{ authorization_url: string; access_code: string; reference: string }>;
  verify(reference: string): Promise<PaystackVerifyData>;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${env.paystack.baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.paystack.secretKey}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
  if (!res.ok || !body.status) throw new AppError(502, `Paystack error: ${body.message ?? res.statusText}`);
  return body.data as T;
}

const httpClient: PaystackClient = {
  initialize: (input) =>
    call('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email,
        amount: input.amountKobo,
        reference: input.reference,
        currency: 'NGN',
        callback_url: input.callbackUrl || env.paystack.callbackUrl || undefined,
        metadata: input.metadata,
      }),
    }),
  verify: (reference) => call(`/transaction/verify/${encodeURIComponent(reference)}`),
};

let client: PaystackClient = httpClient;
export const paystack = {
  initialize: (i: InitializeInput) => client.initialize(i),
  verify: (r: string) => client.verify(r),
};
export function setPaystackClient(c: PaystackClient) {
  client = c;
}

// HMAC-SHA512 of the raw body, keyed with the secret key
export function isValidPaystackSignature(rawBody: Buffer | string, signature: string | undefined) {
  if (!signature) return false;
  const hash = crypto.createHmac('sha512', env.paystack.secretKey).update(rawBody).digest('hex');
  return hash.length === signature.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(signature));
}

export const toKobo = (naira: number) => Math.round(naira * 100);
