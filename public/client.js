export async function api(path, options) {
  const response = await fetch('/api' + path, options);
  if (response.ok) return response.status === 204 ? null : response.json();
  const body = await response.json().catch(() => ({}));
  throw new Error(body.error || 'The request failed. Try again.');
}

export function postJson(value) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  };
}

export function showError(node, error) {
  node.textContent = error.message;
  node.hidden = false;
}

export function el(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

export const displayDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
export const displayTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export function seconds(milliseconds) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(milliseconds / 1000) + ' s';
}
