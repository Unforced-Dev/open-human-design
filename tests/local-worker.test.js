/** The sign-in tests must never be pointed at another host, another file or another site's link. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localOrigin, readMail, signInLink } from './helpers/local-worker.mjs';

test('only a Worker on this machine is accepted, as its bare origin', () => {
  assert.equal(localOrigin('http://127.0.0.1:8791/'), 'http://127.0.0.1:8791');
  assert.equal(localOrigin('http://localhost:8787'), 'http://localhost:8787');
  for (const bad of ['http://127.0.0.1:x@evil.test', 'http://localhost:80@evil.test/', 'http://user@127.0.0.1:8791',
    'http://127.0.0.1.evil.test', 'https://openhumandesign.com', 'file:///etc/passwd', '', undefined]) {
    assert.throws(() => localOrigin(bad), undefined, String(bad));
  }
});

test('only an email wrangler dev wrote is read, never another path or through a symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mail-test-'));
  const box = join(tmpdir(), `miniflare-${randomUUID().replaceAll('-', '')}`);
  const mails = join(box, 'email', 'email-text');
  mkdirSync(mails, { recursive: true });
  try {
    const log = join(dir, 'wr.log');
    const secret = join(dir, 'secret.txt');
    writeFileSync(secret, 'private');
    const mail = join(mails, `${randomUUID()}.txt`);
    const link = join(mails, `${randomUUID()}.txt`);
    writeFileSync(mail, 'hello');
    symlinkSync(secret, link);

    writeFileSync(log, 'starting\n');
    assert.equal(readMail(log), null);
    writeFileSync(log, `starting\nText: ${mail}\n`);
    assert.equal(readMail(log, 9), 'hello');
    for (const bad of [secret, link, join(mails, '..', '..', '..', dir.slice(tmpdir().length), 'secret.txt'), `${mails}/../../../${dir.slice(tmpdir().length + 1)}/secret.txt`]) {
      writeFileSync(log, `Text: ${bad}\n`);
      assert.throws(() => readMail(log), /not an email/, bad);
    }
  } finally {
    rmSync(dir, { recursive: true });
    rmSync(box, { recursive: true });
  }
});

test('a sign-in link must lead back to the Worker under test', () => {
  const here = 'http://127.0.0.1:8791';
  assert.equal(signInLink(`Sign in: ${here}/auth/verify?token=a`, here), `${here}/auth/verify?token=a`);
  for (const bad of ['https://evil.test/auth/verify?token=a', `${here}@evil.test/auth/verify?token=a`, 'http://127.0.0.1:9999/auth/verify?token=a', 'nothing']) {
    assert.throws(() => signInLink(bad, here), /no sign-in link/, bad);
  }
});
