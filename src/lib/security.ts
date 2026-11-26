/**
 * Core Security Utilities for GIGADROP
 * Provides XSS sanitization, rate limiting, magic-byte file verification,
 * constant-time secret comparison, and input validation.
 */
import crypto from 'crypto';

// HTML Escaping to prevent Stored & Reflected XSS
export function escapeHtml(str: unknown): string {
  if (typeof str !== 'string') {
    if (str === null || str === undefined) return '';
    return String(str);
  }
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

// Strict email format validation
export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  const emailRegex =
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  return emailRegex.test(email.trim()) && email.length <= 254;
}

// Safe URL validator (allows only http: and https:)
export function isValidHttpUrl(urlString: string): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  try {
    const url = new URL(urlString);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Safe media URL validator (allows internal /uploads/... paths or http/https URLs)
export function isSafeMediaUrl(urlString: unknown): boolean {
  if (!urlString || typeof urlString !== 'string') return false;
  const trimmed = urlString.trim();
  if (trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..') && !trimmed.startsWith('//') && !/[<>"'`]/.test(trimmed);
  }
  return isValidHttpUrl(trimmed);
}

// Phone Number Sanitizer
export function sanitizePhone(phone: string): string {
  if (!phone || typeof phone !== 'string') return '';
  return phone.replace(/[^0-9+\s-]/g, '').slice(0, 25);
}

/**
 * Verifies guest order ownership by phone number without allowing short suffix brute-forcing.
 * Requires at least 8 digits and compares the trailing 9 digits (Egyptian mobile core).
 */
export function verifyPhoneOwnership(
  orderPhone: string | null | undefined,
  candidatePhone: string | null | undefined
): boolean {
  if (!orderPhone || !candidatePhone) return false;
  const orderDigits = String(orderPhone).replace(/\D/g, '');
  const candidateDigits = String(candidatePhone).replace(/\D/g, '');
  if (candidateDigits.length < 8 || orderDigits.length < 8) return false;
  if (orderDigits === candidateDigits) return true;
  const compareLen = Math.min(9, orderDigits.length, candidateDigits.length);
  if (compareLen < 8) return false;
  return orderDigits.slice(-compareLen) === candidateDigits.slice(-compareLen);
}

/**
 * Constant-time string comparison using SHA-256 digests to prevent timing attacks
 * on webhook secrets and authentication tokens.
 */
export function timingSafeCompare(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false;
  }
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Validates binary magic bytes of an image buffer to prevent MIME-spoofing
 * and polyglot script uploads (JPEG, PNG, GIF, WEBP, AVIF).
 */
export function verifyImageMagicBytes(buffer: Buffer): {
  valid: boolean;
  detectedMime?: string;
} {
  if (!buffer || buffer.length < 12) {
    return { valid: false };
  }

  // Reject polyglot files containing executable HTML/script/PHP tags in header
  const headerAscii = buffer.subarray(0, Math.min(512, buffer.length)).toString('latin1').toLowerCase();
  if (
    headerAscii.includes('<script') ||
    headerAscii.includes('<?php') ||
    headerAscii.includes('<html') ||
    headerAscii.includes('<svg') ||
    headerAscii.includes('javascript:')
  ) {
    return { valid: false };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, detectedMime: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, detectedMime: 'image/png' };
  }

  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return { valid: true, detectedMime: 'image/gif' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { valid: true, detectedMime: 'image/webp' };
  }

  // AVIF: ....ftypavif or ....ftypavis or ....ftypmif1
  const boxType = buffer.subarray(4, 12).toString('ascii');
  if (
    boxType.startsWith('ftypavif') ||
    boxType.startsWith('ftypavis') ||
    boxType.startsWith('ftypmif1')
  ) {
    return { valid: true, detectedMime: 'image/avif' };
  }

  return { valid: false };
}

// In-Memory Sliding-Window Rate Limiter
interface RateLimitRecord {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitRecord>();

// Clean up stale rate limit entries periodically
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    rateLimitStore.forEach((record, key) => {
      if (now > record.resetAt) {
        rateLimitStore.delete(key);
      }
    });
  }, 60000).unref?.();
}

/**
 * Checks if a key exceeds the specified rate limit
 * @param key Identifier (e.g. `ip:endpoint` or `user:action`)
 * @param limit Max allowed requests within window
 * @param windowMs Time window in milliseconds (default: 60s)
 */
export function checkRateLimit(
  key: string,
  limit: number = 60,
  windowMs: number = 60000
): { allowed: boolean; remaining: number; resetInMs: number } {
  const now = Date.now();
  const existing = rateLimitStore.get(key);

  if (!existing || now > existing.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, resetInMs: windowMs };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      resetInMs: Math.max(0, existing.resetAt - now),
    };
  }

  existing.count++;
  return {
    allowed: true,
    remaining: limit - existing.count,
    resetInMs: Math.max(0, existing.resetAt - now),
  };
}

/**
 * Extracts Client IP for rate limiting from request headers
 */
export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return '127.0.0.1';
}
