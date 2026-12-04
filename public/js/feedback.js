// Feedback by email (Fred, 4 Dec 2026; replaces the Google Form). Pure: no DOM, no fetch.
// "Give feedback" is a mailto: link the owner follows in their own mail app. It is not a request SCND makes, and nothing leaves
// the page until the owner presses send. The draft carries the page and the browser name (so a bug report says where it
// happened) and nothing the owner typed into SCND: no system size, no bill figures. The text tells them to delete any line.
export const CONTACT_EMAIL = 'contact@alfredbalaga.com';

// One line of plain text for the draft: no line breaks (a line break could pass for a new header-like line), cut to max.
const oneLine = (v, max) => {
  const t = String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  return t || 'unknown';
};

export function feedbackMailto({ page, agent } = {}) {
  const body = [
    'What were you trying to do, and what happened or could be better?',
    '', '', '',
    'Please leave bill numbers, account numbers and your address out. Delete anything below this line you do not want to send.',
    '---',
    'Sent from SCND (myscnd.app)',
    `Page: ${oneLine(page, 200)}`,
    `Browser: ${oneLine(agent, 200)}`,
  ].join('\r\n');
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('SCND feedback')}&body=${encodeURIComponent(body)}`;
}
