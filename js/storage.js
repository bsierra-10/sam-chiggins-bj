/* Browser persistence for rules, toggles, and the stack. The saved shape is unchanged. */
const STORE = 'samChigginsBj.v1';

export function loadStore() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; }
  catch (e) { return {}; }
}

export function saveStored(data) {
  try { localStorage.setItem(STORE, JSON.stringify(data)); }
  catch (e) { /* private mode */ }
}
