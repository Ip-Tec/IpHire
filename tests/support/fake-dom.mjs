// A very small stand-in for the browser page, just enough to run extension/content.js.
// Setting innerHTML turns markup into elements, as a browser does; textContent does not.
const VOID = new Set(['BR', 'IMG', 'INPUT', 'HR']);
const ENTITIES = { lt: '<', gt: '>', quot: '"', '#39': "'", times: '×', amp: '&' };
const decode = (text) => text.replace(/&(lt|gt|quot|#39|times|amp);/g, (_, name) => ENTITIES[name]);

export class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.childNodes = []; // strings (text) and FakeElements
    this.style = {};
    this.id = '';
    this.className = '';
    this.listeners = {};
  }

  append(...nodes) {
    this.childNodes.push(...nodes.map((n) => (n instanceof FakeElement ? n : String(n))));
  }
  appendChild(node) {
    this.append(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.childNodes = [];
    this.append(...nodes);
  }

  get textContent() {
    return this.childNodes.map((n) => (typeof n === 'string' ? n : n.textContent)).join('');
  }
  set textContent(value) {
    this.childNodes = value === '' ? [] : [String(value)];
  }
  get innerText() {
    return this.textContent;
  }
  set innerText(value) {
    this.textContent = value;
  }

  set innerHTML(html) {
    this.childNodes = [];
    const open = [this];
    for (const [, close, tag, attrs, text] of String(html).matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>|([^<]+|<)/gi)) {
      const parent = open[open.length - 1];
      if (text !== undefined) parent.append(decode(text));
      else if (close) {
        if (open.length > 1 && parent.tagName === tag.toUpperCase()) open.pop();
      } else {
        const el = parent.appendChild(new FakeElement(tag));
        el.id = /\bid="([^"]*)"/.exec(attrs)?.[1] ?? '';
        el.className = /\bclass="([^"]*)"/.exec(attrs)?.[1] ?? '';
        if (!VOID.has(el.tagName)) open.push(el);
      }
    }
  }

  descendants() {
    return this.childNodes.flatMap((n) => (typeof n === 'string' ? [] : [n, ...n.descendants()]));
  }
  // Supports only "#id" and ".class", which is all the panel uses.
  querySelector(selector) {
    const name = selector.slice(1);
    return (
      this.descendants().find((el) =>
        selector[0] === '#' ? el.id === name : el.className.split(' ').includes(name),
      ) ?? null
    );
  }

  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  // A click by the user is trusted; one made by a page's script is not.
  click({ isTrusted = true } = {}) {
    for (const listener of this.listeners.click ?? []) listener({ type: 'click', isTrusted });
  }

  // As in a browser, a page cannot reach a closed shadow root through shadowRoot.
  // `insideShadow` is for tests only.
  attachShadow({ mode }) {
    this.insideShadow = new FakeElement('shadow-root');
    this.shadowRoot = mode === 'open' ? this.insideShadow : null;
    return this.insideShadow;
  }
}

export function createFakeDocument() {
  const body = new FakeElement('body');
  const formFields = ['input', 'input', 'textarea'].map((tag) => new FakeElement(tag));
  return {
    readyState: 'complete',
    body,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelectorAll: () => formFields, // enough fields for the page to look like a job form
  };
}
