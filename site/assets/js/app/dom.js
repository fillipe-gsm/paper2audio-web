/** Small DOM helpers. No HTML strings, so API text can never become markup. */

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  applyAttributes(node, attrs);
  append(node, children);
  return node;
}

/**
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...any} children
 * @returns {SVGElement}
 */
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(
      child instanceof Node ? child : document.createTextNode(String(child)),
    );
  }
  return node;
}

/**
 * @param {Element} node
 * @param {Record<string, any>} attrs
 */
function applyAttributes(node, attrs) {
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value == null) continue;

    if (key === "class") {
      node.setAttribute("class", String(value));
      continue;
    }
    if (key === "dataset") {
      Object.assign(/** @type {HTMLElement} */ (node).dataset, value);
      continue;
    }
    if (key === "html") {
      throw new Error("Use textContent or el(), not raw HTML.");
    }
    if (key === "style") {
      throw new Error("Avoid inline styles; use classes so the CSP can stay strict.");
    }
    if (key === "for") {
      /** @type {HTMLLabelElement} */ (node).htmlFor = String(value);
      continue;
    }
    if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
      continue;
    }
    if (key in node) {
      // Properties such as value, checked, disabled, href, and textContent.
      /** @type {any} */ (node)[key] = value;
      continue;
    }
    node.setAttribute(key, String(value));
  }
}

/**
 * @param {Element | DocumentFragment} parent
 * @param {...any} children
 */
export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    parent.append(
      child instanceof Node ? child : document.createTextNode(String(child)),
    );
  }
}

/**
 * @param {Element | DocumentFragment} node
 * @param {...any} children
 * @returns {Element | DocumentFragment}
 */
export function setChildren(node, ...children) {
  node.replaceChildren();
  append(node, children);
  return node;
}

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement | null}
 */
export function qs(selector, root = document) {
  return /** @type {HTMLElement | null} */ (root.querySelector(selector));
}

/**
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export function qsa(selector, root = document) {
  return /** @type {HTMLElement[]} */ ([...root.querySelectorAll(selector)]);
}

/**
 * @param {HTMLElement | null} node
 */
export function focusSoon(node) {
  if (!node) return;
  requestAnimationFrame(() => node.focus());
}
