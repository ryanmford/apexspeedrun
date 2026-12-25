import crypto from "crypto";
import type express from "express";

function upsertBucketLru(
  buckets: Map<string, number[]>,
  key: string,
  timestamps: number[],
  now: number,
  windowMs: number,
  maxTracked: number,
): void {
  buckets.delete(key);
  buckets.set(key, timestamps);
  if (buckets.size <= maxTracked) return;

  for (const [trackedKey, ts] of buckets) {
    if (trackedKey === key) continue;
    if (ts.length === 0 || ts.every((t) => now - t >= windowMs)) {
      buckets.delete(trackedKey);
      if (buckets.size <= maxTracked) return;
    }
  }

  while (buckets.size > maxTracked) {
    const lruKey = buckets.keys().next().value;
    if (lruKey === undefined) break;
    buckets.delete(lruKey);
  }
}

export function createSlidingWindowRateLimit(opts: {
  windowMs: number;
  maxRequests: number;
  message: string;
  maxTrackedIps?: number;
}) {
  const buckets = new Map<string, number[]>();
  const maxTracked = opts.maxTrackedIps ?? 10_000;
  const retryAfterSec = String(Math.max(1, Math.ceil(opts.windowMs / 1000)));

  return (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const timestamps = (buckets.get(ip) || []).filter(
      (t) => now - t < opts.windowMs,
    );
    if (timestamps.length >= opts.maxRequests) {
      upsertBucketLru(buckets, ip, timestamps, now, opts.windowMs, maxTracked);
      res.setHeader("Retry-After", retryAfterSec);
      return res.status(429).send(opts.message);
    }
    timestamps.push(now);
    upsertBucketLru(buckets, ip, timestamps, now, opts.windowMs, maxTracked);
    return next();
  };
}

export function createTokenBucketChecker(opts: {
  windowMs: number;
  maxRequests: number;
  maxTrackedKeys?: number;
}) {
  const buckets = new Map<string, number[]>();
  const maxTracked = opts.maxTrackedKeys ?? 10_000;
  const retryAfterSec = Math.max(1, Math.ceil(opts.windowMs / 1000));
  return {
    allow(key: string): { allowed: boolean; retryAfterSec: number } {
      const now = Date.now();
      const timestamps = (buckets.get(key) || []).filter(
        (t) => now - t < opts.windowMs,
      );
      if (timestamps.length >= opts.maxRequests) {
        upsertBucketLru(
          buckets,
          key,
          timestamps,
          now,
          opts.windowMs,
          maxTracked,
        );
        return { allowed: false, retryAfterSec };
      }
      timestamps.push(now);
      upsertBucketLru(buckets, key, timestamps, now, opts.windowMs, maxTracked);
      return { allowed: true, retryAfterSec };
    },
  };
}

export function constantTimeTokenMatch(
  provided: string,
  expected: string,
): boolean {
  if (!provided || !expected) return false;
  const h1 = crypto.createHash("sha256").update(provided).digest();
  const h2 = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

export function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}
