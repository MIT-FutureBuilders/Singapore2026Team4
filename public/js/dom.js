// Tiny element builder. Text is always added as text nodes, never as HTML,
// so user-typed names and item lists can't inject markup.
const PROPS = new Set(['value', 'checked', 'hidden', 'disabled']);

function appendKids(node, kids) {
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

export function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') node.className = v;
    else if (PROPS.has(k)) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  appendKids(node, kids);
  return node;
}

export function newId() {
  // crypto.randomUUID needs HTTPS, so don't rely on it when testing on a phone over http.
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
