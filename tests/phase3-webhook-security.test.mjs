// Zero-dependency tests for Phase 3 shared webhook security, phone identity and
// PRIV-01 transcript masking modules.
// Run with: node --test tests/phase3-webhook-security.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SIGNATURE_TOLERANCE_SEC,
  computeSarvamSignature,
  verifySarvamSignature,
} from '../supabase/functions/_shared/webhook-signature.ts';
import {
  callerIdentity,
  isWithheldNumber,
  normalisePhoneE164,
} from '../supabase/functions/_shared/phone.ts';
import {
  maskCardLikeDigits,
  maskOtpLikeNumbers,
  maskTranscript,
  maskTranscriptText,
} from '../supabase/functions/_shared/privacy.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const SECRET = 'synthetic_test_secret_value';
const BODY = '{"app_id":"synthetic_app","interaction_id":"20261219/synthetic-1","duration":42}';

const signHex = (body, ts, secret) =>
  createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');

test('1. signature: valid delivery verified over raw body, cross-checked with node HMAC', async () => {
  const ts = 1766100000;
  const expected = signHex(BODY, ts, SECRET);
  const computed = await computeSarvamSignature(BODY, String(ts), SECRET);
  assert.equal(computed, expected);
  assert.equal(computed.length, 64);
  assert.equal(SIGNATURE_TOLERANCE_SEC, 300);

  const result = await verifySarvamSignature({
    rawBody: BODY,
    signature: `sha256=${expected}`,
    timestamp: String(ts),
    secret: SECRET,
    nowSec: ts + 10,
  });
  assert.deepEqual(result, { ok: true, reason: 'ok' });
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'reason']);
  assert.ok(!JSON.stringify(result).includes(SECRET));

  // Uppercase hex in the header is accepted and compared lowercase.
  const upper = await verifySarvamSignature({
    rawBody: BODY,
    signature: `sha256=${expected.toUpperCase()}`,
    timestamp: String(ts),
    secret: SECRET,
    nowSec: ts,
  });
  assert.deepEqual(upper, { ok: true, reason: 'ok' });

  // Numeric timestamp and numeric compute input agree with string form.
  const computedNum = await computeSarvamSignature(BODY, ts, SECRET);
  assert.equal(computedNum, expected);
  const numericTs = await verifySarvamSignature({
    rawBody: BODY,
    signature: `sha256=${expected}`,
    timestamp: ts,
    secret: SECRET,
    nowSec: ts,
  });
  assert.deepEqual(numericTs, { ok: true, reason: 'ok' });
});

test('2. signature: tampered raw body byte fails with bad_signature', async () => {
  const ts = 1766100000;
  const sig = signHex(BODY, ts, SECRET);
  const tampered = BODY.replace('42', '43');
  const result = await verifySarvamSignature({
    rawBody: tampered,
    signature: `sha256=${sig}`,
    timestamp: String(ts),
    secret: SECRET,
    nowSec: ts,
  });
  assert.deepEqual(result, { ok: false, reason: 'bad_signature' });

  // Re-serialised body with different whitespace is also a different byte string.
  const reserialised = JSON.stringify(JSON.parse(BODY), null, 2);
  const result2 = await verifySarvamSignature({
    rawBody: reserialised,
    signature: `sha256=${sig}`,
    timestamp: String(ts),
    secret: SECRET,
    nowSec: ts,
  });
  assert.deepEqual(result2, { ok: false, reason: 'bad_signature' });
});

test('3. signature: missing, malformed, missing secret and length-safe inputs', async () => {
  const ts = 1766100000;
  const sig = signHex(BODY, ts, SECRET);

  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: undefined,
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts,
    }),
    { ok: false, reason: 'missing_signature' },
  );
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: '',
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts,
    }),
    { ok: false, reason: 'missing_signature' },
  );
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: '   ',
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts,
    }),
    { ok: false, reason: 'missing_signature' },
  );

  for (const badSig of [
    sig,
    `sha256=${sig.slice(0, 63)}`,
    `sha256=${sig}00`,
    `md5=${sig}`,
    `sha256=zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz`,
    `sha256=`,
    'sha256=odd',
  ]) {
    const result = await verifySarvamSignature({
      rawBody: BODY,
      signature: badSig,
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts,
    });
    assert.deepEqual(result, { ok: false, reason: 'bad_signature' }, `signature=${badSig}`);
    assert.ok(!JSON.stringify(result).includes(SECRET));
  }

  // Non-string signature is malformed, empty input does not throw.
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: '',
      signature: 12345,
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts,
    }),
    { ok: false, reason: 'bad_signature' },
  );
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: '',
      signature: 'sha256=',
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts,
    }),
    { ok: false, reason: 'bad_signature' },
  );

  for (const secret of ['', '   ', null, undefined]) {
    const result = await verifySarvamSignature({
      rawBody: BODY,
      signature: `sha256=${sig}`,
      timestamp: String(ts),
      secret,
      nowSec: ts,
    });
    assert.deepEqual(result, { ok: false, reason: 'missing_secret' });
  }
});

test('4. signature: timestamp validation and 300-second window boundaries', async () => {
  const ts = 1766100000;
  const sig = signHex(BODY, ts, SECRET);
  const check = (timestamp, nowSec) =>
    verifySarvamSignature({
      rawBody: BODY,
      signature: `sha256=${sig}`,
      timestamp,
      secret: SECRET,
      nowSec,
    });

  for (const missing of [undefined, null, '', '   ']) {
    assert.deepEqual(await check(missing, ts), { ok: false, reason: 'missing_timestamp' });
  }
  for (const invalid of ['abc', '12.5', '-100', '12 3', '1e5', '0x10']) {
    assert.deepEqual(await check(invalid, ts), { ok: false, reason: 'invalid_timestamp' }, String(invalid));
  }

  assert.deepEqual(await check(String(ts), ts + 300), { ok: true, reason: 'ok' });
  assert.deepEqual(await check(String(ts), ts - 300), { ok: true, reason: 'ok' });
  assert.deepEqual(await check(String(ts), ts + 301), { ok: false, reason: 'expired' });
  assert.deepEqual(await check(String(ts), ts - 301), { ok: false, reason: 'expired' });
  // Custom tolerance is injectable.
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: `sha256=${sig}`,
      timestamp: String(ts),
      secret: SECRET,
      nowSec: ts + 30,
      toleranceSec: 10,
    }),
    { ok: false, reason: 'expired' },
  );
});

test('5. signature: prefixed secret must match verbatim and result never leaks inputs', async () => {
  const ts = 1766100000;
  const prefixedSecret = 'whsec_synthetic_prefix_secret';
  const prefixedSig = signHex(BODY, ts, prefixedSecret);

  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: `sha256=${prefixedSig}`,
      timestamp: String(ts),
      secret: prefixedSecret,
      nowSec: ts,
    }),
    { ok: true, reason: 'ok' },
  );
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: `sha256=${prefixedSig}`,
      timestamp: String(ts),
      secret: 'synthetic_prefix_secret',
      nowSec: ts,
    }),
    { ok: false, reason: 'bad_signature' },
  );
  assert.deepEqual(
    await verifySarvamSignature({
      rawBody: BODY,
      signature: `sha256=${prefixedSig}`,
      timestamp: String(ts),
      secret: 'whsec_wrong_prefix_secret',
      nowSec: ts,
    }),
    { ok: false, reason: 'bad_signature' },
  );

  const failure = await verifySarvamSignature({
    rawBody: BODY,
    signature: `sha256=${prefixedSig}`,
    timestamp: String(ts),
    secret: 'whsec_wrong_prefix_secret',
    nowSec: ts,
  });
  const serialised = JSON.stringify(failure);
  assert.deepEqual(Object.keys(failure).sort(), ['ok', 'reason']);
  assert.ok(!serialised.includes('whsec_'));
  assert.ok(!serialised.includes(prefixedSig));
  assert.ok(!serialised.includes(BODY));
});

test('6. phone: Indian E.164 forms normalise identically, generic E.164 kept, junk rejected', () => {
  const indian = [
    '+919876543210',
    '919876543210',
    '09876543210',
    '9876543210',
    '98765 43210',
    '98765-43210',
    '98765.43210',
    '(98765) 43210',
    '+91 98765-43210',
    '  9876543210  ',
  ];
  for (const input of indian) {
    assert.equal(normalisePhoneE164(input), '+919876543210', input);
  }
  assert.equal(normalisePhoneE164('+14155552671'), '+14155552671');
  assert.equal(normalisePhoneE164('+44 20 7946 0958'), '+442079460958');
  assert.equal(normalisePhoneE164('+1415555267199'), '+1415555267199');

  for (const bad of [
    '12345',
    'abc',
    '+91 1234',
    '5551234567',
    '+91 5551234567',
    '12345678901',
    '+123456789',
    '+12345678901234567',
    '98765432100',
    '',
    '   ',
    null,
    undefined,
    9876543210,
    {},
  ]) {
    assert.equal(normalisePhoneE164(bad), null, String(bad));
  }
});

test('7. phone: withheld markers, blanks and unparseable values become withheld identity', () => {
  for (const marker of [
    'withheld',
    'PRIVATE',
    'Anonymous',
    'unknown',
    'restricted',
    'blocked',
    'unavailable',
    'invalid',
    'hidden',
    'NULL',
    'none',
  ]) {
    assert.equal(isWithheldNumber(marker), true, marker);
    assert.deepEqual(callerIdentity(marker), { phone_e164: null, withheld: true }, marker);
  }
  for (const blank of [null, undefined, '', '   ', 12345, {}, []]) {
    assert.equal(isWithheldNumber(blank), true, String(blank));
    assert.deepEqual(callerIdentity(blank), { phone_e164: null, withheld: true });
  }
  for (const unparseable of ['abc', '+91 1234', '5551234567']) {
    assert.equal(isWithheldNumber(unparseable), false, unparseable);
    assert.deepEqual(callerIdentity(unparseable), { phone_e164: null, withheld: true });
  }
  assert.equal(isWithheldNumber('9876543210'), false);
  assert.deepEqual(callerIdentity('98765 43210'), {
    phone_e164: '+919876543210',
    withheld: false,
  });
});

test('8. privacy: card-like digit runs of 13-19 digits masked, separators preserved', () => {
  assert.equal(maskCardLikeDigits('4111 1111 1111 1111'), '**** **** **** ****');
  assert.equal(maskCardLikeDigits('4111-1111-1111-1111'), '****-****-****-****');
  assert.equal(maskCardLikeDigits('4111.1111.1111.1111'), '****.****.****.****');
  assert.equal(maskCardLikeDigits('4111 - 1111 - 1111 - 1111'), '**** - **** - **** - ****');
  assert.equal(maskCardLikeDigits('4111  1111  1111  1111'), '****  ****  ****  ****');
  assert.equal(maskCardLikeDigits('4111.1111.1111.111'), '****.****.****.***'); // 15 digits, last group 3
  assert.equal(maskCardLikeDigits('4111111111111111'), '****************');
  assert.equal(maskCardLikeDigits('4111111111111'), '*************'); // 13 digits
  assert.equal(maskCardLikeDigits('4111111111111111111'), '*'.repeat(19)); // 19 digits
  assert.equal(maskCardLikeDigits('411111111111'), '411111111111'); // 12 digits untouched
  assert.equal(maskCardLikeDigits('41111111111111111111'), '41111111111111111111'); // 20 untouched
  assert.equal(maskCardLikeDigits('Card: 4111 1111 1111 1111, thanks'), 'Card: **** **** **** ****, thanks');
  assert.equal(maskCardLikeDigits('call 98765 43210 now'), 'call 98765 43210 now');
  assert.equal(maskCardLikeDigits('no digits here'), 'no digits here');
});

test('9. privacy: OTP/PIN/password numbers masked, ordinary text and phone numbers preserved', () => {
  assert.equal(maskOtpLikeNumbers('OTP is 482913'), 'OTP is ******');
  assert.equal(maskOtpLikeNumbers('my otp: 1234'), 'my otp: ****');
  assert.equal(maskOtpLikeNumbers('PIN 4321'), 'PIN ****');
  assert.equal(maskOtpLikeNumbers('password 87654321'), 'password ********');
  assert.equal(maskOtpLikeNumbers('passcode: 9876'), 'passcode: ****');
  assert.equal(maskOtpLikeNumbers('CVV 1234'), 'CVV ****');
  assert.equal(maskOtpLikeNumbers('cvc=4321'), 'cvc=****');
  assert.equal(maskOtpLikeNumbers('UPI PIN 4321'), 'UPI PIN ****');
  assert.equal(maskOtpLikeNumbers('o t p 1234'), 'o t p ****');
  assert.equal(maskOtpLikeNumbers('OTP number 482913'), 'OTP number ******');
  assert.equal(maskOtpLikeNumbers('OTP is: 482913'), 'OTP is: ******');
  // Long 20+ digit OTP-like runs must be fully masked (no 19-digit ceiling).
  assert.equal(
    maskOtpLikeNumbers('OTP is 12345678901234567890'),
    `OTP is ${'*'.repeat(20)}`,
  );
  assert.equal(
    maskOtpLikeNumbers('OTP is 1234567890123456789012345'),
    `OTP is ${'*'.repeat(25)}`,
  );
  assert.equal(
    maskOtpLikeNumbers('OTP is 1234 5678 9012 3456 7890'),
    'OTP is **** **** **** **** ****',
  );

  // Below the 4-digit minimum and words without digits stay unchanged.
  assert.equal(maskOtpLikeNumbers('CVV 123'), 'CVV 123');
  assert.equal(maskOtpLikeNumbers('OTP is'), 'OTP is');
  assert.equal(maskOtpLikeNumbers('PIN please'), 'PIN please');
  assert.equal(maskOtpLikeNumbers('please call 9876543210 after 6'), 'please call 9876543210 after 6');
  assert.equal(maskOtpLikeNumbers('call 98765 43210 now'), 'call 98765 43210 now');
  assert.equal(maskOtpLikeNumbers('spinning 1234'), 'spinning 1234');

  assert.equal(
    maskTranscriptText('Card 4111 1111 1111 1111 and OTP is 482913'),
    'Card **** **** **** **** and OTP is ******',
  );
  assert.equal(maskTranscriptText('Normal text, price ₹23, 90 metres'), 'Normal text, price ₹23, 90 metres');
});

test('10. privacy: transcript masking walks nested JSON only when enabled', () => {
  const transcript = [
    {
      role: 'user',
      en_text: 'My card is 4111 1111 1111 1111 and OTP is 482913',
      indic_text: 'PIN 4321',
      text: 'phone 9876543210',
    },
    {
      role: 'agent',
      en_text: 'Thank you, price ₹23 per module',
      meta: { note: 'CVV 1234', count: 2, flag: true, nada: null },
    },
    42,
    null,
  ];
  const masked = maskTranscript(transcript, true);
  assert.deepEqual(masked, [
    {
      role: 'user',
      en_text: 'My card is **** **** **** **** and OTP is ******',
      indic_text: 'PIN ****',
      text: 'phone 9876543210',
    },
    {
      role: 'agent',
      en_text: 'Thank you, price ₹23 per module',
      meta: { note: 'CVV ****', count: 2, flag: true, nada: null },
    },
    42,
    null,
  ]);

  const originalCopy = JSON.parse(JSON.stringify(transcript));
  const passthrough = maskTranscript(transcript, false);
  assert.deepEqual(passthrough, transcript);
  assert.deepEqual(transcript, originalCopy);
  assert.equal(maskTranscript(null, true), null);
  assert.equal(maskTranscript('plain text', true), 'plain text');
  assert.equal(maskTranscript(123, true), 123);
});

test('11. static: pure erasable TypeScript modules without Node, env, I/O or leaks', () => {
  const webhook = read('supabase/functions/_shared/webhook-signature.ts');
  const phone = read('supabase/functions/_shared/phone.ts');
  const privacy = read('supabase/functions/_shared/privacy.ts');
  for (const [name, src] of [
    ['webhook-signature.ts', webhook],
    ['phone.ts', phone],
    ['privacy.ts', privacy],
  ]) {
    assert.ok(!src.includes('process.env'), `${name}: process.env`);
    assert.ok(!src.includes('Deno.env'), `${name}: Deno.env`);
    assert.ok(!src.includes('node:'), `${name}: node: import`);
    assert.ok(!src.includes('fetch('), `${name}: fetch`);
    assert.ok(!src.includes('enum '), `${name}: enum`);
    assert.ok(!src.includes('namespace '), `${name}: namespace`);
  }
  assert.ok(!webhook.includes('console.log'));
  assert.ok(!webhook.includes('whsec_'));
  assert.ok(!webhook.includes('console.'));
  assert.ok(webhook.includes('crypto.subtle'));
  assert.ok(webhook.includes('SIGNATURE_TOLERANCE_SEC = 300'));
});
