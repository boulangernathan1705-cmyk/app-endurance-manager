const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/** Escape untrusted text before inserting it into HTML markup. */
export const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, char => HTML_ESCAPES[char] || char);
