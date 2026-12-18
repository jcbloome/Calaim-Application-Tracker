import { createHash } from 'crypto';
import type { NextRequest } from 'next/server';
import admin, { adminDb } from '@/firebase-admin';

const RATE_LIMIT_COLLECTION = 'api_rate_limits';

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number };

/**
 * First X-Forwarded-For hop. Callers can spoof it, so pair per-IP limits with a
 * global cap (see checkIpAndGlobalRateLimit) whenever cost or spam matters.
 */
export function getClientIp(request: NextRequest | Request): string {
  const headers = request.headers;
  const forwarded = String(headers.get('x-forwarded-for') || '')
    .split(',')[0]
    ?.trim();
  return forwarded || String(headers.get('x-real-ip') || '').trim() || 'unknown';
}

/** Stored doc ids are hashed so raw client IPs never land in Firestore. */
function rateLimitDocId(bucket: string, identifier: string): string {
  const digest = createHash('sha256').update(`${bucket}:${identifier}`).digest('hex').slice(0, 40);
  return `${bucket}_${digest}`;
}

/**
 * Fixed-window counter. Fails open if Firestore is unavailable so a
 * database hiccup never blocks legitimate public submissions.
 */
export async function checkRateLimit(params: {
  bucket: string;
  identifier: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const { bucket, identifier, limit, windowSeconds } = params;
  const ref = adminDb.collection(RATE_LIMIT_COLLECTION).doc(rateLimitDocId(bucket, identifier));
  const windowMs = windowSeconds * 1000;

  try {
    return await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = Date.now();
      const data = snap.exists ? snap.data() : null;
      const windowStartMs = Number(data?.windowStartMs || 0);
      const inWindow = windowStartMs > 0 && now - windowStartMs < windowMs;
      const count = inWindow ? Number(data?.count || 0) : 0;

      if (count >= limit) {
        return {
          ok: false as const,
          retryAfterSeconds: Math.max(1, Math.ceil((windowStartMs + windowMs - now) / 1000)),
        };
      }

      const nextWindowStartMs = inWindow ? windowStartMs : now;
      tx.set(ref, {
        bucket,
        count: count + 1,
        windowStartMs: nextWindowStartMs,
        expiresAt: admin.firestore.Timestamp.fromMillis(nextWindowStartMs + windowMs),
      });
      return { ok: true as const, remaining: limit - count - 1 };
    });
  } catch (error) {
    console.error(`[rate-limit] ${bucket} check failed, allowing request:`, error);
    return { ok: true, remaining: limit };
  }
}

export async function checkIpAndGlobalRateLimit(params: {
  request: NextRequest | Request;
  bucket: string;
  perIpLimit: number;
  globalLimit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const { request, bucket, perIpLimit, globalLimit, windowSeconds } = params;
  const perIp = await checkRateLimit({ bucket, identifier: getClientIp(request), limit: perIpLimit, windowSeconds });
  if (!perIp.ok) return perIp;
  return checkRateLimit({ bucket: `${bucket}_global`, identifier: 'all', limit: globalLimit, windowSeconds });
}
