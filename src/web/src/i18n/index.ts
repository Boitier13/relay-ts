import { translateString } from './translate';

/**
 * Lightweight runtime localization for the legacy dashboard.
 *
 * Most views predate an i18n layer and contain their labels inline.  Rather
 * than leaving a French user with a half-translated UI, this module translates
 * text nodes and accessibility attributes as Vue renders them.  It is
 * deliberately conservative: unknown strings are left untouched and user
 * content can opt out with `data-no-i18n`.
 */

const TRANSLATABLE_ATTRIBUTES = [
  'placeholder',
  'title',
  'aria-label',
  'aria-description',
  'alt',
] as const;

let observer: MutationObserver | null = null;
let scheduled = false;
const pending = new Set<Node>();


function shouldSkip(element: Element | null): boolean {
  if (!element) return false;
  return element.closest('script, style, noscript, textarea, code, pre, [data-no-i18n]') !== null;
}

function translateAttribute(element: Element, attribute: string): void {
  if (shouldSkip(element)) return;
  if (!TRANSLATABLE_ATTRIBUTES.includes(attribute as (typeof TRANSLATABLE_ATTRIBUTES)[number])) {
    return;
  }
  const current = element.getAttribute(attribute);
  if (current === null) return;
  const translated = translateString(current);
  if (translated !== current) element.setAttribute(attribute, translated);
}

function translateTextNode(node: Text): void {
  const parent = node.parentElement;
  if (shouldSkip(parent)) return;
  const current = node.nodeValue ?? '';
  const translated = translateString(current);
  if (translated !== current) node.nodeValue = translated;
}

function translateSubtree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;

  const element = root as Element;
  if (element.nodeType === Node.ELEMENT_NODE) {
    if (shouldSkip(element)) return;
    for (const attribute of TRANSLATABLE_ATTRIBUTES) translateAttribute(element, attribute);
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    translateTextNode(current as Text);
    current = walker.nextNode();
  }

  if (element.nodeType === Node.ELEMENT_NODE || element.nodeType === Node.DOCUMENT_NODE) {
    const descendants = (root as ParentNode).querySelectorAll?.('*') ?? [];
    for (const child of descendants) {
      if (shouldSkip(child)) continue;
      for (const attribute of TRANSLATABLE_ATTRIBUTES) translateAttribute(child, attribute);
    }
  }
}

function flush(): void {
  scheduled = false;
  const nodes = [...pending];
  pending.clear();
  for (const node of nodes) {
    if (!node.isConnected) continue;
    translateSubtree(node);
  }
}

function schedule(node: Node): void {
  pending.add(node);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(flush);
}

/** Start French localization and keep translating Vue's dynamic updates. */
export function startFrenchLocalization(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = 'fr';

  if (document.body) translateSubtree(document.body);

  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        schedule(mutation.target);
      } else if (mutation.type === 'attributes') {
        const target = mutation.target;
        if (target instanceof Element && mutation.attributeName) {
          translateAttribute(target, mutation.attributeName);
        }
      } else {
        mutation.addedNodes.forEach(schedule);
      }
    }
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...TRANSLATABLE_ATTRIBUTES],
  });
}

/** Test helper: stop observing DOM changes. */
export function stopFrenchLocalization(): void {
  observer?.disconnect();
  observer = null;
  pending.clear();
  scheduled = false;
}