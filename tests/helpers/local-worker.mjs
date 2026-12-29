/**
 * What the tests that sign in for real take from outside: the address of a local Worker, and the sign-in
 * emails `wrangler dev` writes to disk and names in its log. Each is checked before it is opened or read.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';

/** The origin of a Worker on this machine. Anything else throws: these tests write, and send sign-in links. */
export function localOrigin(address) {
  const url = new URL(address);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.username || url.password) {
    throw new Error(`local Worker only, not ${url.host}`);
  }
  return url.origin;
}

/** The first email logged after `from` characters of the log, or null when there is none yet. */
export function readMail(log, from = 0) {
  const path = readFileSync(log, 'utf8').slice(from).match(/Text: (\S+\.txt)/)?.[1];
  if (!path) return null;
  const inTmp = path.startsWith(tmpdir()) ? path.slice(tmpdir().length) : '';
  if (!/^\/miniflare-[0-9a-f]+\/email\/email-text\/[0-9a-f-]+\.txt$/.test(inTmp) || realpathSync(path) !== realpathSync(tmpdir()) + inTmp) {
    throw new Error(`not an email from wrangler dev: ${path}`);
  }
  return readFileSync(path, 'utf8');
}

/** The sign-in link in an email; it must lead back to the Worker under test. */
export function signInLink(mail, origin) {
  const link = mail.match(/https?:\/\/\S+\/auth\/verify\?\S+/)?.[0];
  if (!link || new URL(link).origin !== origin) throw new Error(`the email has no sign-in link to ${origin}`);
  return link;
}
