import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

// Pre-launch audit H-4: the link is shared on Facebook and LinkedIn, which build the preview from these tags.
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const meta = (attr, key) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]+)"`))?.[1];

test('html: share preview tags are present and the image is an absolute URL to a file we ship', () => {
  for (const k of ['og:title', 'og:description', 'og:url', 'og:image', 'og:type', 'og:image:width', 'og:image:height', 'og:image:alt']) assert.ok(meta('property', k), k);
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
  const img = meta('property', 'og:image');
  assert.match(img, /^https:\/\/myscnd\.app\//);
  assert.ok(existsSync(new URL('../public' + new URL(img).pathname, import.meta.url)), img);
  assert.match(html, /<link rel="canonical" href="https:\/\/myscnd\.app\/">/);
  assert.equal(meta('property', 'og:url'), 'https://myscnd.app/');
});

// Tip line and footer (2 Oct 2026): plain links only, hidden when their constant is empty, no third-party embed.
const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');

test('html: tip links are plain, hardened, and driven by constants (feedback is a mailto, see feedback.test.mjs)', () => {
  assert.match(app, /const KOFI_URL = 'https:\/\/ko-fi\.com\/alfredbalaga';/);
  assert.match(app, /const QR_PH_SRC = '\/assets\/qr-ph\.png';/);
  assert.match(app, /const PAYEE_NAME = '/);
  const anchors = [...html.matchAll(/<a [^>]*target="_blank"[^>]*>/g)].map((m) => m[0]);
  assert.ok(anchors.length >= 1, 'at least the tip-box Ko-fi link');
  for (const a of anchors) assert.match(a, /rel="noopener noreferrer"/);
  for (const a of anchors.filter((x) => /kofiHref|feedbackHref/.test(x))) assert.match(a, /x-show="(kofiHref|feedbackHref)( && [^"]+)?"/);
  assert.doesNotMatch(html, /ko-fi\.com\/widget|storage\.ko-fi|<iframe/i);
});

// Fred, 3 Dec 2026: ask for tips only after the owner has their result, never on the landing page or in the footer.
test('html: the only Ko-fi link is in the tip box after the findings sheet, none in the footer or before it', () => {
  const foot = html.slice(html.indexOf('<footer class="foot">'));
  assert.doesNotMatch(foot, /kofiHref|Ko-fi</);
  assert.equal([...html.matchAll(/:href="kofiHref"/g)].length, 1);
  assert.ok(html.indexOf(':href="kofiHref"') > html.indexOf('id="findings"'));
  assert.match(html, /class="card tipjar" x-show="showSheet && sheet"/);
});

test('html: the tip block sits after the findings sheet, so it never shows on landing or above the results', () => {
  assert.ok(html.indexOf('class="card tipjar"') > html.indexOf('id="findings"'));
  assert.match(html, /class="card tipjar" x-show="showSheet && sheet"/);
  assert.match(html, /<template x-if="qrOk">/);   // the QR button and image are not drawn until the probe finds the file
  assert.match(html, /<img :src="qrSrc"[^>]* alt="[^"]*QR[^"]*code/);
});

// Pre-launch audit M-6, M-7, M-11 (2 Oct 2026).
test('html: a failed script start leaves a visible message, and app.js removes it on a good start', () => {
  assert.match(html, /<p id="boot" class="boot boot-js" role="status">[^<]+<\/p>\s*<noscript>/);
  assert.ok(html.indexOf('id="boot"') < html.indexOf('<main x-data'), 'the message sits outside <main>, which x-cloak hides');
  assert.match(app, /document\.getElementById\('boot'\)\?\.remove\(\)/);
});

test('html: there is a 404 page with a way home, and wrangler serves it', () => {
  const page = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
  assert.match(page, /<a href="\/">/);
  assert.match(page, /noindex/);
  assert.match(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'), /"not_found_handling": "404-page"/);
});

test('html: the footer says who runs SCND and where a data question goes', () => {
  const foot = html.slice(html.indexOf('<footer class="foot">'));
  assert.match(foot, /Alfred Balaga, who runs SCND as a personal project/);
  assert.match(foot, /to have an email deleted/);
  assert.match(foot, /<p class="foot-note">Feedback opens an email to <a href="mailto:contact@alfredbalaga\.com">contact@alfredbalaga\.com<\/a>\. Please leave bill and account numbers out\.<\/p>/);
});

test('html: the footer links to the source code and names its licence (AGPL-3.0 section 13)', () => {
  const foot = html.slice(html.indexOf('<footer class="foot">'));
  assert.match(foot, /<a href="https:\/\/github\.com\/acbalaga\/scnd" target="_blank" rel="noopener noreferrer">Source code<\/a> \(AGPL-3\.0\)\./);
  assert.match(readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/);
});

// Guide pages (Reach batch, 31 Oct 2026): plain HTML for search and sharing. No script beyond the theme line, which
// must be byte-identical to index.html's so the CSP hash in public/_headers covers it.
import { readdirSync } from 'node:fs';
const guideDir = new URL('../public/guide/', import.meta.url);
const guides = readdirSync(guideDir).filter((f) => f.endsWith('.html'));
const themeLine = html.match(/<script>try\{var t=localStorage[^<]*<\/script>/)[0];

test('guides: each page has a title, description, matching canonical and only the shared theme script', () => {
  assert.ok(guides.length >= 4);
  for (const f of guides) {
    const g = readFileSync(new URL(f, guideDir), 'utf8'), slug = f.replace(/\.html$/, '');
    assert.match(g, /<title>[^<]+ \| SCND<\/title>/, f);
    assert.match(g, /<meta name="description" content="[^"]{60,}">/, f);
    assert.ok(g.includes(`<link rel="canonical" href="https://myscnd.app/guide/${slug}">`), f);
    // A JSON-LD block is data, not script (T4, task 24): the browser never runs it, so the CSP needs no hash for it.
    const scripts = (g.match(/<script[\s\S]*?<\/script>/g) ?? []).filter((x) => !x.startsWith('<script type="application/ld+json">'));
    assert.deepEqual(scripts, [themeLine], f);
    assert.ok(!g.includes('—'), `${f} has an em dash`);
    assert.equal((g.match(/<h1>/g) ?? []).length, 1, f);
  }
});
test('guides: sitemap and footer links point at files we ship', () => {
  const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  const locs = [...sitemap.matchAll(/<loc>https:\/\/myscnd\.app(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
  const linked = [...html.matchAll(/href="(\/guide\/[^"#]+)["#]/g)].map((m) => m[1]);
  for (const p of [...locs.filter((x) => x !== '/'), ...linked]) assert.ok(existsSync(new URL('../public' + p + '.html', import.meta.url)), p);
  assert.equal(locs.length, guides.length + 1);
});

// Ticket #46: Alpine's CSP build parses template expressions without eval and refuses x-html, arrow functions, `delete`,
// `if` statements, optional chaining, several statements in one handler, writes to DOM properties and globals such as
// Math. Put that logic in a component method instead. A test here is cheaper than finding it in the browser console.
test('templates use only expressions the Alpine CSP build can run', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /\sx-html=/, 'x-html: use paintSvg($el, markup) via x-effect');
  const exprs = [...html.matchAll(/\s((?:x-[\w:.-]+|@[\w.:-]+|:[\w.-]+))="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const quoted = /'(?:[^'\\]|\\.)*'/g;   // ignore what sits inside string literals
  for (const [name, expr] of exprs) {
    const code = expr.replace(quoted, "''");
    for (const [bad, why] of [[/=>/, 'arrow function'], [/\bdelete\b/, 'delete'], [/\bif\s*\(/, 'if statement'], [/\?\./, 'optional chaining'],
      [/;/, 'more than one statement'], [/\bMath\./, 'global Math'], [/\$el\.[\w]+\s*=(?!=)/, 'write to a DOM property'], [/`/, 'template literal']]) {
      assert.doesNotMatch(code, bad, `${name}="${expr.slice(0, 80)}": ${why}`);
    }
  }
});

// Ticket #55: the README said "94 tests" long after the count moved on. A count goes stale with every ticket, so it is not stated.
test('README does not state a test count', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.doesNotMatch(readme, /\b\d+ tests\b/);
});

// UI audit, 14 Nov 2026 (docs/ui-audit-2026-11-14.md): the order of the lower page is part of the design.
test('html: lower page runs bills, add a bill, weather, totals, next steps; footer keeps the feedback caveat under its link', () => {
  const at = (x) => { const i = html.indexOf(x); assert.ok(i > 0, x); return i; };
  const order = ['<article class="card"', 'id="bills-end"', 'Was it the weather?', 'class="group-h"', 'Payback so far', 'Year over year', 'class="card next"', 'id="findings"', '<footer class="foot">'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const foot = html.slice(at('<footer class="foot">'));
  assert.ok(foot.indexOf('class="foot-note"') < foot.indexOf('class="foot-guides"'), 'caveat sits before the guides');
  assert.match(foot, /class="foot-data">[^\n]*NASA POWER[^\n]*Weather data by Open-Meteo\.com[^\n]*CC BY 4\.0/, 'a short data credit stays in view');
});

// B2 (Fred, 3 Dec 2026): the verdict sits above the bill numbers on a phone. "From your bill" is a section of its own,
// shown only once PR shows, so the first screen asks for dates and solar kWh and nothing else.
test('html (B2): the bill numbers sit under the answer, inside the block that only renders once PR shows', () => {
  const dial = html.indexOf('class="dial" x-effect="paintSvg($el, dial(b))"'), nums = html.indexOf('<summary>Numbers from your bill</summary>'), weather = html.indexOf('<!-- Weather or system? (F4) -->');
  assert.ok(dial > 0 && dial < nums && nums < weather, 'dial, then bill numbers, then the weather section');
  assert.ok(html.lastIndexOf('<template x-if="result(b) && result(b).pr !== null">', nums) > html.lastIndexOf('<legend>Billing period</legend>', nums), 'rendered under the PR template');
  assert.equal((html.match(/<legend>From your bill<\/legend>/g) ?? []).length, 0);
});
test('html (B3): each soft entry line sits under its field and never blocks', () => {
  for (const g of ['solar', 'sent', 'rate', 'var']) assert.match(html, new RegExp(`class="warn wide" role="status" x-show="warnText\\(b, '${g}'\\)"`));
  assert.match(html, /@input="b\.chk = false" @change="b\.chk = true"/);   // shows on leaving a field, clears on the next edit
});

// C (Fred, 3 Dec 2026): the expectation card sits under the dial, above the bill numbers, and links the app-vs-bill guide.
test('html (C): the expectation card is under the dial and the app-vs-bill link is on the bill', () => {
  const dial = html.indexOf('class="dial" x-effect="paintSvg($el, dial(b))"'), card = html.indexOf('Why your bill is not what you were told</h4>'), nums = html.indexOf('<summary>Numbers from your bill</summary>');
  assert.ok(dial > 0 && dial < card && card < nums);
  assert.match(html, /x-show="appGap\(b\)"[^\n]*href="\/guide\/app-vs-bill"/);
  assert.doesNotMatch(html, /class="why" aria-label/);   // .why is the landing paragraph's class
});

// T4a (task 24, Fred, 3 Dec 2026): structured data for search. WebApplication on the home page, Article on each guide.
// Free, Philippines, English. No ratings or reviews (nothing here is measured, and a made-up rating would be false).
const ldBlocks = (page) => [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
test('json-ld: the home page has one WebApplication that is free, for the Philippines, in English, with no ratings', () => {
  const blocks = ldBlocks(html);
  assert.equal(blocks.length, 1);
  const ld = blocks[0];
  assert.equal(ld['@context'], 'https://schema.org');
  assert.equal(ld['@type'], 'WebApplication');
  assert.equal(ld.url, 'https://myscnd.app/');
  assert.ok(html.match(/<title>([^<]+)<\/title>/)[1].startsWith(ld.name), 'name is the start of the page title');
  assert.equal(ld.inLanguage, 'en');
  assert.equal(ld.isAccessibleForFree, true);
  assert.equal(ld.offers.price, '0');
  assert.equal(ld.areaServed.name, 'Philippines');
  assert.equal(ld.description, meta('name', 'description'));
  for (const k of ['aggregateRating', 'review', 'ratingValue']) assert.ok(!JSON.stringify(ld).includes(k), k);
});
test('json-ld: each guide has one Article whose headline is the page title and whose url is the canonical', () => {
  for (const f of guides) {
    const g = readFileSync(new URL(f, guideDir), 'utf8'), slug = f.replace(/\.html$/, '');
    const blocks = ldBlocks(g);
    assert.equal(blocks.length, 1, f);
    const ld = blocks[0];
    assert.equal(ld['@type'], 'Article', f);
    assert.equal(ld.headline, g.match(/<title>([^<]+) \| SCND<\/title>/)[1], f);
    assert.equal(ld.mainEntityOfPage, `https://myscnd.app/guide/${slug}`, f);
    assert.equal(ld.inLanguage, 'en', f);
    assert.match(ld.datePublished, /^\d{4}-\d{2}-\d{2}$/, f);
    assert.equal(ld.description, g.match(/<meta name="description" content="([^"]+)">/)[1], f);
    assert.ok(!JSON.stringify(ld).includes('—'), f);
  }
});

// T5 (task 24, Fred, 3 Dec 2026): a trust line on the landing and an About page.
test('landing: one plain trust line sits right after "You need"', () => {
  assert.match(html, /<p class="need"[^>]*><b>You need:<\/b>[^<]*<\/p>\s*(?:<!--[\s\S]*?-->\s*)?<p class="need trust"[^>]*>Free, with no sign-up, no sales calls and no ties to any installer\.<\/p>/);
});
test('about: the page exists in the guides set, is in every footer, the sitemap and the offline list, and names no employer or installer', () => {
  const about = readFileSync(new URL('about.html', guideDir), 'utf8');
  const footers = [html, ...guides.map((f) => readFileSync(new URL(f, guideDir), 'utf8'))];
  // The app page's guide links open in a new tab, so match the href and the text, not the whole tag.
  for (const [i, page] of footers.entries()) assert.match(page, /<a href="\/guide\/about"[^>]*>About SCND/, `footer link on page ${i}`);
  assert.ok(readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8').includes('<loc>https://myscnd.app/guide/about</loc>'));
  assert.ok(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8').includes('"/guide/about"'));
  const text = about.replace(/<[^>]+>/g, ' ');
  for (const word of ['employer', 'Meralco', 'Solar Philippines']) assert.ok(!text.includes(word), `about names ${word}`);
  // The four things the ticket asks the page to say.
  assert.match(about, /<h2>Who runs SCND<\/h2>/);
  assert.match(about, /<h2>Why it exists<\/h2>/);
  assert.match(about, /<h2>How it is paid for<\/h2>/);
  assert.match(about, /<h2>What SCND will never do<\/h2>/);
});

// T7a and T7c (task 24, UI audit 14 Nov 2026 and impeccable P2, 3 Dec 2026).
test('step rail: steps 1 and 2 are buttons that jump to their sections, step 3 is plain text', () => {
  const rail = html.match(/<ol class="steps"[\s\S]*?<\/ol>/)[0];
  assert.equal((rail.match(/<button type="button" class="step-go"/g) ?? []).length, 2);
  assert.match(rail, /@click="goStep\(1\)"/);
  assert.match(rail, /@click="goStep\(2\)"/);
  assert.doesNotMatch(rail, /goStep\(3\)/);
  assert.match(rail, /:aria-current="step === 1 \? 'step' : 'false'"/);
  assert.match(rail, /:aria-current="step === 2 \? 'step' : 'false'"/);
  assert.match(app, /\n    goStep\(n\) \{/);
});
test('soft entry warnings are polite live regions', () => {
  const warns = html.match(/<p class="warn wide"[^>]*>/g) ?? [];
  assert.ok(warns.length >= 4);
  for (const w of warns) assert.match(w, /role="status"/, w);
});

// T7b: Chivo Mono set the comma in a full cell ("₱10 , 800"). Stat figures take the comma and full stop from Chivo, which the
// page already loads; the face stays Chivo Mono for everything else, and no new file is added.
test('stat figures: comma and full stop come from Chivo, the rest from Chivo Mono, with no new font file', () => {
  const css = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
  const faces = css.match(/@font-face \{ font-family:"Chivo Mono Stat"[^}]*\}/g) ?? [];
  assert.equal(faces.length, 3);
  const comma = faces.find((f) => f.includes('chivo-latin-wght-normal.woff2'));
  assert.match(comma, /unicode-range:U\+002C, U\+002E;/);
  const mono = faces.find((f) => f.includes('chivo-mono-latin-wght-normal.woff2'));
  assert.doesNotMatch(mono, /U\+0000-00FF/, 'the mono face must not also cover the comma');
  assert.match(mono, /U\+0000-002B, U\+002D, U\+002F-00FF/);
  assert.match(css, /\.stat b \{ font:700 22px\/1\.25 "Chivo Mono Stat", var\(--num\);/);
  for (const f of faces) assert.ok(existsSync(new URL('../public' + f.match(/url\("([^"]+)"\)/)[1], import.meta.url)), f);
});

test('T7d: the expectation card shows on the latest answered bill only, the weather line sits in the answer, and the early tag is short', () => {
  assert.match(app, /if \(i !== last\) return null;/);
  assert.doesNotMatch(app, /i !== this\.firstAnswered && i !== last/);
  assert.match(html, /<p class="sub" x-show="weatherAnswer\(b\)" x-text="weatherAnswer\(b\)"><\/p>/);
  assert.match(app, /return 'Early estimate';/);
  assert.doesNotMatch(app, /Early: /);
  assert.match(html, /<p class="help" x-show="earlyTag" x-text="earlyWhy"><\/p>/);
  assert.match(html, /<p class="help" x-show="expectCard\(b, i\)\.early" x-text="expectCard\(b, i\)\.earlyWhy"><\/p>/);
});

// Feedback 4 Dec 2026: guide links from the app open in a new tab. A bill typed into the form lives in memory, so leaving the
// page for a guide would lose it unless "keep my data on this device" is ticked. A side panel does not fit a 390 px phone.
// The link says so for screen readers (WCAG technique G201) and carries a small icon for everyone else (app.css a[target="_blank"]).
test('app page: every guide link opens in a new tab, hardened, and says so', () => {
  const links = [...html.matchAll(/<a [^>]*href="\/guide\/[^"]*"[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
  assert.ok(links.length >= 18, `found ${links.length}`);
  for (const a of links) {
    assert.match(a, /target="_blank"/, a);
    assert.match(a, /rel="noopener noreferrer"/, a);
    assert.match(a, /<span class="sr-only"> \(opens in a new tab\)<\/span><\/a>$/, a);
  }
});
test('guide pages keep same-tab links to each other (reading flow)', () => {
  for (const f of guides) assert.doesNotMatch(readFileSync(new URL(f, guideDir), 'utf8'), /href="\/guide\/[^"]*"[^>]*target="_blank"/, f);
});

// Feedback 4 Dec 2026: the tip links become icons. Ko-fi: the Simple Icons glyph (CC0 file; "Ko-fi" is Ko-fi's trademark and Ko-fi
// lets creators use its logo to promote their own page), inline so nothing is requested. QR: a plain QR glyph drawn for SCND, with no
// scheme logo: BSP uses the InstaPay logo on person-to-person codes and the red-blue-yellow QR Ph logo for merchants (BSP 2024
// E-payments report), and this is a person's code. Both icons carry a visible word, and the QR one is a real toggle button.
test('tip icons: Ko-fi and QR are inline SVG icon buttons with visible labels, hardened, and no picture requested', () => {
  const tip = html.slice(html.indexOf('<aside class="card tipjar"'), html.indexOf('</aside>', html.indexOf('<aside class="card tipjar"')));
  const kofi = tip.match(/<a :href="kofiHref"[\s\S]*?<\/a>/)[0];
  assert.match(kofi, /class="tip-btn tip-kofi"/);
  assert.match(kofi, /target="_blank" rel="noopener noreferrer"/);
  assert.match(kofi, /<svg [^>]*aria-hidden="true"/);
  assert.match(kofi, /<span>Ko-fi<\/span>/);
  assert.match(kofi, /<span class="sr-only">Tip on Ko-fi \(opens in a new tab\)<\/span>/);
  const qrBtn = tip.match(/<button type="button" class="tip-btn tip-qr"[\s\S]*?<\/button>/)[0];
  assert.match(qrBtn, /@click="toggleQr\(\)"/);
  assert.match(qrBtn, /:aria-expanded="qrOpen \? 'true' : 'false'"/);
  assert.match(qrBtn, /aria-controls="tipQr"/);
  assert.match(qrBtn, /<svg [^>]*aria-hidden="true"/);
  assert.match(qrBtn, /<span>Scan to tip<\/span>/);
  assert.match(tip, /<div id="tipQr" class="tip-qr-panel" x-show="qrOpen">/);
  assert.doesNotMatch(tip, /<img [^>]*src="https?:/);
  assert.doesNotMatch(tip.replace(/<!--[\s\S]*?-->/g, ''), /QR Ph logo|qrph|red-blue-yellow/i, 'no scheme logo in the markup');
  assert.match(app, /\n    toggleQr\(\) \{/);
});
test('tip icons: the CSS gives each button a 44 px tap target and drops the new-tab arrow', () => {
  const css = readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.tip-btn \{[^}]*min-height:44px/);
  assert.match(css, /\.tipjar a\.tip-btn::after \{ display:none; \}/);   // no new-tab arrow on top of the Ko-fi icon
});

// Fred, 4 Dec 2026 (T4b): the home title carries the words people search for. og:title stays the question.
test('home title has the search words, og:title is unchanged', () => {
  assert.match(html, /<title>SCND: free rooftop solar check for the Philippines<\/title>/);
  assert.equal(meta('property', 'og:title'), 'SCND: is your rooftop solar doing its job?');
});
// Fred, 4 Dec 2026 (T4c): robots.txt ships from the repo with the sitemap. Cloudflare's managed robots.txt stays on and is
// prepended to this file (Cloudflare docs, managed robots.txt, changelog 2 Jul 2025, read 4 Dec 2026).
test('robots.txt allows crawling and names the sitemap', () => {
  const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Allow: \/$/m);
  assert.match(robots, /^Sitemap: https:\/\/myscnd\.app\/sitemap\.xml$/m);
  assert.doesNotMatch(robots, /^Disallow: \/\s*$/m);
});
// Fred, 4 Dec 2026 (T5): the About bio, version B. Rule 4: no employer, plant or job title.
test('about: bio says operational asset management of utility-scale plants, carried to home systems', () => {
  const about = readFileSync(new URL('about.html', guideDir), 'utf8');
  assert.match(about, /who works in operational asset management of utility-scale solar, battery and wind plants, and brings the same monthly performance checks to home rooftop systems\./);
  assert.doesNotMatch(about, /operations and maintenance \(O&amp;M\)/);
  assert.doesNotMatch(about, /DRAFT bio/);
});
