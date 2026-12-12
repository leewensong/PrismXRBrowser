import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCoord,
  isPrivateOrReservedIp,
  sanitizeTabId,
  validatePublicUrl,
} from './urlSecurity.ts';

test('urlSecurity accepts public http/https URLs and blocks unsafe schemes', () => {
  const google = validatePublicUrl('https://www.google.com/search?q=webxr');
  assert.equal(google.ok, true);

  const yt = validatePublicUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(yt.ok, true);

  assert.equal(validatePublicUrl('file:///etc/passwd').ok, false);
  assert.equal(validatePublicUrl('javascript:alert(1)').ok, false);
  assert.equal(validatePublicUrl('data:text/html,hi').ok, false);
  assert.equal(validatePublicUrl('chrome://settings').ok, false);
  assert.equal(validatePublicUrl('https://user:pass@example.com').ok, false);
});

test('urlSecurity blocks loopback, private RFC1918, link-local metadata, and IPv6 internal addresses', () => {
  const blockedUrls = [
    'http://localhost:3000',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://10.0.0.1',
    'http://172.16.4.12',
    'http://192.168.1.1',
    'http://[::1]:8080',
    'http://foo.local/',
    'http://service.internal/',
  ];
  for (const url of blockedUrls) {
    assert.equal(validatePublicUrl(url).ok, false, `Expected blocked: ${url}`);
  }

  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1234'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
});

test('urlSecurity clamps coordinates and sanitizes tab identifiers', () => {
  assert.equal(clampCoord(1500, 1280), 1280);
  assert.equal(clampCoord(-25, 720), 0);
  assert.equal(clampCoord(Number.NaN, 720), 0);
  assert.equal(sanitizeTabId('tab-12_abc;rm -rf /'), 'tab-12_abcrm-rf');
  assert.equal(sanitizeTabId(''), 'tab-default');
});
