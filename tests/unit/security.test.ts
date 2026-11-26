import {
  escapeHtml,
  isValidEmail,
  isValidHttpUrl,
  isSafeMediaUrl,
  sanitizePhone,
  verifyPhoneOwnership,
  timingSafeCompare,
  verifyImageMagicBytes,
  checkRateLimit,
} from '@/lib/security';

describe('Security Utilities', () => {
  describe('escapeHtml', () => {
    it('escapes dangerous XSS characters correctly', () => {
      const malicious = '<script>alert("XSS")</script>&foo=\'bar\'/';
      const safe = escapeHtml(malicious);
      expect(safe).not.toContain('<script>');
      expect(safe).toContain('&lt;script&gt;');
      expect(safe).toContain('&quot;XSS&quot;');
      expect(safe).toContain('&#39;bar&#39;');
      expect(safe).toContain('&amp;foo=');
    });

    it('handles null, undefined and non-strings safely', () => {
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml(undefined)).toBe('');
      expect(escapeHtml(123)).toBe('123');
    });
  });

  describe('isValidEmail', () => {
    it('validates correct email addresses', () => {
      expect(isValidEmail('user@example.com')).toBe(true);
      expect(isValidEmail('ahmed.hassan+test@gigadrop.eg')).toBe(true);
    });

    it('rejects invalid or dangerous email inputs', () => {
      expect(isValidEmail('')).toBe(false);
      expect(isValidEmail('user@')).toBe(false);
      expect(isValidEmail('@example.com')).toBe(false);
      expect(isValidEmail('user<script>@evil.com')).toBe(false);
      expect(isValidEmail('not-an-email')).toBe(false);
    });
  });

  describe('isValidHttpUrl & isSafeMediaUrl', () => {
    it('allows valid http and https URLs', () => {
      expect(isValidHttpUrl('https://images.unsplash.com/photo')).toBe(true);
      expect(isValidHttpUrl('http://example.com/cover.png')).toBe(true);
      expect(isSafeMediaUrl('/uploads/chat/chat-123.jpg')).toBe(true);
    });

    it('rejects javascript:, data:, path traversal, and file: protocols', () => {
      expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
      expect(isValidHttpUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==')).toBe(false);
      expect(isValidHttpUrl('file:///etc/passwd')).toBe(false);
      expect(isValidHttpUrl('invalid-url')).toBe(false);
      expect(isSafeMediaUrl('/uploads/../secret.env')).toBe(false);
      expect(isSafeMediaUrl('javascript:alert(1)')).toBe(false);
    });
  });

  describe('sanitizePhone & verifyPhoneOwnership', () => {
    it('strips non-phone characters and limits length', () => {
      expect(sanitizePhone('+20 100 123 4567')).toBe('+20 100 123 4567');
      expect(sanitizePhone('0100<script>1234')).toBe('01001234');
    });

    it('prevents 1-digit or short phone suffix brute-forcing while allowing full phone matches', () => {
      expect(verifyPhoneOwnership('+20 101 234 5678', '01012345678')).toBe(true);
      expect(verifyPhoneOwnership('01012345678', '+201012345678')).toBe(true);
      expect(verifyPhoneOwnership('01012345678', '8')).toBe(false);
      expect(verifyPhoneOwnership('01012345678', '5678')).toBe(false);
      expect(verifyPhoneOwnership('01012345678', '01099999999')).toBe(false);
    });
  });

  describe('timingSafeCompare', () => {
    it('compares secrets accurately in constant time', () => {
      expect(timingSafeCompare('secret-123', 'secret-123')).toBe(true);
      expect(timingSafeCompare('secret-123', 'secret-124')).toBe(false);
      expect(timingSafeCompare('secret-123', null)).toBe(false);
      expect(timingSafeCompare('', '')).toBe(false);
    });
  });

  describe('verifyImageMagicBytes', () => {
    it('accepts valid JPEG and PNG binary signatures', () => {
      const jpegBuf = Buffer.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      ]);
      expect(verifyImageMagicBytes(jpegBuf).valid).toBe(true);

      const pngBuf = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);
      expect(verifyImageMagicBytes(pngBuf).valid).toBe(true);
    });

    it('rejects disguised HTML/script files and polyglot payloads', () => {
      const fakeHtml = Buffer.from('<html><script>alert(1)</script></html>');
      expect(verifyImageMagicBytes(fakeHtml).valid).toBe(false);

      const polyglotJpeg = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        Buffer.from('<script>alert(1)</script>'),
      ]);
      expect(verifyImageMagicBytes(polyglotJpeg).valid).toBe(false);
    });
  });

  describe('checkRateLimit', () => {
    it('enforces request thresholds within window', () => {
      const key = `test_limit_${Date.now()}`;
      const res1 = checkRateLimit(key, 2, 5000);
      expect(res1.allowed).toBe(true);
      expect(res1.remaining).toBe(1);

      const res2 = checkRateLimit(key, 2, 5000);
      expect(res2.allowed).toBe(true);
      expect(res2.remaining).toBe(0);

      const res3 = checkRateLimit(key, 2, 5000);
      expect(res3.allowed).toBe(false);
      expect(res3.remaining).toBe(0);
    });
  });
});
