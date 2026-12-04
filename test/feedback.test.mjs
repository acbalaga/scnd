// Feedback by email (Fred, 4 Dec 2026): "Give feedback" opens a draft to contact@alfredbalaga.com with the subject and body
// filled in. The draft holds the page and the browser name and nothing the owner typed. A mailto: is a link the owner
// follows in their own mail app, not a request SCND makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTACT_EMAIL, feedbackMailto } from '../public/js/feedback.js';

const parts = (href) => {
  assert.ok(href.startsWith(`mailto:${CONTACT_EMAIL}?`), href);
  const q = new URLSearchParams(href.slice(href.indexOf('?') + 1));
  return { subject: q.get('subject'), body: q.get('body') };
};

test('feedback: the address is contact@alfredbalaga.com', () => {
  assert.equal(CONTACT_EMAIL, 'contact@alfredbalaga.com');
});
test('feedback: subject is fixed, body asks the question and carries the page and browser', () => {
  const { subject, body } = parts(feedbackMailto({ page: '/guide/method', agent: 'TestBrowser/1.0' }));
  assert.equal(subject, 'SCND feedback');
  assert.match(body, /^What were you trying to do, and what happened or could be better\?/);
  assert.match(body, /Page: \/guide\/method/);
  assert.match(body, /Browser: TestBrowser\/1\.0/);
  assert.match(body, /Please leave bill numbers, account numbers and your address out\./);
  assert.match(body, /Delete anything below this line you do not want to send\./);
  assert.ok(body.includes('\r\n'), 'line breaks are CRLF so every mail app keeps them');
});
test('feedback: nothing the owner typed can reach the draft, only the two values passed in', () => {
  const { body } = parts(feedbackMailto({ page: '/', agent: 'A' }));
  assert.equal(body.split('\r\n').filter((l) => /^(Page|Browser): /.test(l)).length, 2);
  assert.doesNotMatch(body, /\bkWp\b|₱/);   // no system size, no peso figure
});
test('feedback: odd input is encoded, trimmed and cannot break out of the link', () => {
  const href = feedbackMailto({ page: '/a b?x=1&y=2', agent: 'X'.repeat(500) + '\r\nBcc: someone@example.com' });
  assert.equal(href.includes(' '), false);
  assert.equal(href.includes('\n'), false);
  const { body } = parts(href);
  assert.ok(body.includes('Page: /a b?x=1&y=2'));
  const browser = body.split('\r\n').find((l) => l.startsWith('Browser: '));
  assert.ok(browser.length <= 'Browser: '.length + 200, 'browser name is cut to 200 characters');
  assert.doesNotMatch(body, /\r\nBcc:/, 'a line break in the browser name does not start a new header-like line');
  assert.ok(href.length < 2000, 'under the length limits of mail apps');
});
test('feedback: missing values still give a usable draft', () => {
  const { subject, body } = parts(feedbackMailto({}));
  assert.equal(subject, 'SCND feedback');
  assert.match(body, /Page: unknown/);
  assert.match(body, /Browser: unknown/);
});

// The footer and the privacy text follow the change.
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
test('feedback: footer link is driven by feedbackHref, opens in the mail app, and names the address', () => {
  const foot = html.slice(html.indexOf('<footer class="foot">'));
  assert.match(foot, /<a :href="feedbackHref">Give feedback<\/a>/);
  assert.doesNotMatch(foot, /forms\.gle|docs\.google\.com\/forms|Google Form/);
  assert.match(foot, /class="foot-note">[^<]*<a href="mailto:contact@alfredbalaga\.com">contact@alfredbalaga\.com<\/a>[\s\S]*?Please leave bill and account numbers out/);
  assert.match(app, /import \{ feedbackMailto \} from '\.\/feedback\.js';/);
  assert.match(app, /get feedbackHref\(\) \{ return feedbackMailto\(/);
  assert.doesNotMatch(app, /FEEDBACK_URL|forms\.gle/);
});
test('feedback: privacy text says feedback is email, read only by Alfred Balaga, with a deletion route', () => {
  const foot = html.slice(html.indexOf('<footer class="foot">'));
  assert.match(foot, /Feedback is an email to <a href="mailto:contact@alfredbalaga\.com">contact@alfredbalaga\.com<\/a>, read only by Alfred Balaga, who runs SCND as a personal project/);
  assert.match(foot, /to have an email deleted/);
  assert.match(foot, /nothing is sent until you send it/i);
});
