// Small DOM helpers shared by every module.

export const $ = s => document.querySelector(s);
export const el = (tag, cls, value) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (value != null) e.textContent = value;
  return e;
};
export const button = (label, cb, cls) => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = cb;
  return b;
};
export function iconButton(src, label, cb) {
  const b = button('', cb, 'mini-nav');
  b.setAttribute('aria-label', label);
  const i = el('img', 'control-icon');
  i.src = src;
  i.alt = '';
  b.append(i);
  return b;
}
export const err = (form, msg) => {
  form.querySelector('[data-error]').textContent = msg;
};
export function flash(message) {
  const s = $('#savedStatus');
  s.textContent = message;
  setTimeout(() => {
    if (s.textContent === message) s.textContent = '';
  }, 9000);
}
