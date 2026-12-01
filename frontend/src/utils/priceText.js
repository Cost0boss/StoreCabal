// ราคาตั้งตลาด — build the LINE-ready text and copy it to the clipboard.

export const BULLETS = [
  { value: '▸', label: '▸' },
  { value: '•', label: '•' },
  { value: '-', label: '-' },
  { value: '', label: 'ไม่ใส่' }
];

export const DEFAULT_OPTS = { comma: true, bullet: '▸', header: '', footer: '' };

let seq = 0;
export const newId = (p) => {
  try { if (globalThis.crypto?.randomUUID) return `${p}${globalThis.crypto.randomUUID().slice(0, 8)}`; } catch { /* fall through */ }
  seq += 1;
  return `${p}${Date.now().toString(36)}${seq.toString(36)}`;
};

/** 14000 -> "14,000" (or "14000" when comma is off). Empty / <= 0 -> "" */
export function fmtMoney(price, comma = true) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '';
  return comma ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(n);
}

/** One category block, or '' when it has no usable item (needs a name and a price). */
export function buildSectionText(section, opts = DEFAULT_OPTS) {
  const o = { ...DEFAULT_OPTS, ...(opts || {}) };
  const lines = (section.items || [])
    .map((it) => ({ name: String(it.name || '').trim(), price: fmtMoney(it.price, o.comma) }))
    .filter((it) => it.name && it.price)
    .map((it) => `${o.bullet ? `${o.bullet} ` : ''}${it.name} — ${it.price}`);
  if (!lines.length) return '';
  const title = String(section.title || '').trim();
  return [title ? `📌 ${title}` : '', ...lines].filter(Boolean).join('\n');
}

/** Whole message (header + categories separated by a blank line + footer). */
export function buildPriceText(sections, opts = DEFAULT_OPTS) {
  const o = { ...DEFAULT_OPTS, ...(opts || {}) };
  const blocks = (sections || []).map((s) => buildSectionText(s, o)).filter(Boolean);
  if (!blocks.length) return '';
  const header = String(o.header || '').trim();
  const footer = String(o.footer || '').trim();
  return [header, blocks.join('\n\n'), footer].filter(Boolean).join('\n\n');
}

/** Clipboard write with a legacy fallback (LINE in-app browser / non-https origins). Returns true on success. */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* try the fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;font-size:16px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Starter data so a new user can see how it works (all editable). */
export function sampleSections() {
  const mk = (title, rows) => ({ id: newId('s'), title, items: rows.map(([name, price]) => ({ id: newId('i'), name, price })) });
  return [
    mk('ราคาสกอ Medium', [['Res Cri Rate', 14000], ['Cri Rate', 17777], ['Cri Dmg', 20000], ['Max Cri', 33333]]),
    mk('ราคาสกอ High', [['Cri Dmg', 50000], ['Cri Rate', 50000], ['Max Cri Rate', 233333], ['Res Cri Rate', 28000]])
  ];
}
