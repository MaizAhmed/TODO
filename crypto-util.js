window.FH = (() => {
  'use strict';
  const enc = new TextEncoder();
  const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

  function randomSalt() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return toHex(a);
  }

  async function hashPassword(password, salt) {
    if (window.crypto && crypto.subtle) {
      const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: enc.encode(salt), iterations: 120000, hash: 'SHA-256' },
        key, 256
      );
      return toHex(bits);
    }
    // Fallback for very old browsers / insecure contexts
    let h = 5381;
    const s = salt + password;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return 'x' + h;
  }

  // Recovery code like ABCD-EF23-GH45-JK67 (no look-alike characters)
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function newRecoveryCode() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const chars = [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
    return chars.match(/.{4}/g).join('-');
  }
  const normalizeCode = c => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');

  return { randomSalt, hashPassword, newRecoveryCode, normalizeCode };
})();
