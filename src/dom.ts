import { VeractError } from './errors.js';
import {
  catchError,
  createRoot,
  effect,
  onCleanup,
  signal,
  untrack,
  type ReadonlySignal,
  type Signal
} from './reactivity.js';

/**
 * Zero-VDOM Direct-DOM Renderer for veract.
 *
 * Components execute ONCE to construct real DOM nodes and wire fine-grained signal
 * bindings directly to Text.nodeValue, attributes, classes, styles, and keyed lists.
 * No Virtual DOM tree, no Fiber reconciliation, no component re-renders.
 */

export type Child =
  | Node
  | string
  | number
  | boolean
  | null
  | undefined
  | (() => Child)
  | Child[];

export type Props = Record<string, unknown> & {
  children?: Child | Child[];
  ref?: (el: Element) => void;
};

export type Component<P extends Props = Props> = (props: P) => Child;

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
  'svg',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'g',
  'defs',
  'use',
  'text',
  'tspan',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask'
]);

const BOOLEAN_PROPS = new Set([
  'checked',
  'disabled',
  'selected',
  'readOnly',
  'readonly',
  'multiple',
  'hidden',
  'required',
  'open',
  'autofocus',
  'autoplay',
  'controls',
  'loop',
  'muted'
]);

const DIRECT_PROPS = new Set(['value', 'checked', 'selected', 'selectedIndex', 'innerHTML', 'textContent']);

function applyProp(el: Element, key: string, value: unknown): void {
  if (key === 'class' || key === 'className') {
    const str = value == null || value === false ? '' : String(value);
    if (el instanceof SVGElement) {
      el.setAttribute('class', str);
    } else {
      (el as HTMLElement).className = str;
    }
    return;
  }

  if (key === 'style') {
    const htmlEl = el as HTMLElement;
    if (typeof value === 'string') {
      htmlEl.style.cssText = value;
    } else if (value && typeof value === 'object') {
      const styles = value as Record<string, string | number | null | undefined>;
      for (const prop in styles) {
        const v = styles[prop];
        if (v == null) {
          htmlEl.style.removeProperty(prop);
        } else if (prop.startsWith('--')) {
          htmlEl.style.setProperty(prop, String(v));
        } else {
          (htmlEl.style as unknown as Record<string, string>)[prop] = String(v);
        }
      }
    } else {
      htmlEl.removeAttribute('style');
    }
    return;
  }

  if (DIRECT_PROPS.has(key)) {
    const target = el as unknown as Record<string, unknown>;
    const normalized = value == null ? '' : value;
    if (target[key] !== normalized) {
      target[key] = normalized;
    }
    return;
  }

  if (BOOLEAN_PROPS.has(key)) {
    const boolVal = Boolean(value);
    const attrName = key.toLowerCase();
    (el as unknown as Record<string, unknown>)[key] = boolVal;
    if (boolVal) {
      el.setAttribute(attrName, '');
    } else {
      el.removeAttribute(attrName);
    }
    return;
  }

  if (value == null || value === false) {
    el.removeAttribute(key);
  } else if (value === true) {
    el.setAttribute(key, '');
  } else {
    el.setAttribute(key, String(value));
  }
}

function bindProps(el: Element, props: Props | null | undefined): void {
  if (!props) return;
  for (const key in props) {
    if (key === 'children' || key === 'key') continue;
    const val = props[key];
    if (val === undefined) continue;

    if (key === 'ref') {
      if (typeof val === 'function') {
        (val as (e: Element) => void)(el);
      }
      continue;
    }

    // Event listener: onClick -> click, onInput -> input
    if (key.length > 2 && key.charCodeAt(0) === 111 && key.charCodeAt(1) === 110) {
      const third = key.charCodeAt(2);
      if (third >= 65 && third <= 90) {
        const eventName = key.slice(2).toLowerCase();
        if (typeof val === 'function') {
          const listener = val as EventListener;
          el.addEventListener(eventName, listener);
          onCleanup(() => el.removeEventListener(eventName, listener));
        }
        continue;
      }
    }

    // Reactive prop binding: signal or getter function
    if (typeof val === 'function') {
      const getter = val as () => unknown;
      effect(
        () => {
          applyProp(el, key, getter());
        },
        { name: `prop:${el.tagName.toLowerCase()}.${key}` }
      );
      continue;
    }

    applyProp(el, key, val);
  }
}

function removeNodes(nodes: Node[]): void {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.parentNode) {
      n.parentNode.removeChild(n);
    }
  }
}

function normalizeToNodes(child: Child, out: Node[]): void {
  if (child == null || typeof child === 'boolean') return;

  if (typeof child === 'string' || typeof child === 'number') {
    out.push(document.createTextNode(String(child)));
    return;
  }

  if (Array.isArray(child)) {
    for (let i = 0; i < child.length; i++) {
      normalizeToNodes(child[i], out);
    }
    return;
  }

  if (typeof child === 'function') {
    // Use a temporary DocumentFragment so mountDynamic's initial effect has a real parentNode
    const tempFrag = document.createDocumentFragment();
    const anchor = document.createComment('');
    tempFrag.appendChild(anchor);
    mountDynamic(anchor, child);
    let curr = tempFrag.firstChild;
    while (curr) {
      const next = curr.nextSibling;
      out.push(curr);
      curr = next;
    }
    return;
  }

  if (child instanceof DocumentFragment) {
    let curr = child.firstChild;
    while (curr) {
      const next = curr.nextSibling;
      out.push(curr);
      curr = next;
    }
    return;
  }

  if (child instanceof Node) {
    out.push(child);
  }
}

function mountDynamic(anchor: Comment, getter: () => Child): void {
  let currentNodes: Node[] = [];
  let textNode: Text | null = null;
  let innerDispose: (() => void) | null = null;

  const cleanupInner = () => {
    if (innerDispose) {
      innerDispose();
      innerDispose = null;
    }
  };

  onCleanup(() => {
    cleanupInner();
    if (textNode && textNode.parentNode) {
      textNode.parentNode.removeChild(textNode);
    }
    removeNodes(currentNodes);
    currentNodes = [];
    textNode = null;
  });

  effect(
    () => {
      const val = getter();
      const parent = anchor.parentNode;

      // Ultra-fast O(1) text update path: mutates Text.nodeValue in place with zero DOM moves
      if (typeof val === 'string' || typeof val === 'number') {
        const str = String(val);
        if (textNode !== null) {
          if (textNode.nodeValue !== str) {
            textNode.nodeValue = str;
          }
          return;
        }
        cleanupInner();
        if (currentNodes.length > 0) {
          removeNodes(currentNodes);
          currentNodes = [];
        }
        textNode = document.createTextNode(str);
        if (parent) {
          parent.insertBefore(textNode, anchor);
        }
        return;
      }

      // Null / boolean: clear rendered output
      if (val == null || typeof val === 'boolean') {
        cleanupInner();
        if (textNode !== null) {
          if (textNode.parentNode) textNode.parentNode.removeChild(textNode);
          textNode = null;
        }
        if (currentNodes.length > 0) {
          removeNodes(currentNodes);
          currentNodes = [];
        }
        return;
      }

      // General Node / array / nested dynamic child
      cleanupInner();
      if (textNode !== null) {
        if (textNode.parentNode) textNode.parentNode.removeChild(textNode);
        textNode = null;
      }
      if (currentNodes.length > 0) {
        removeNodes(currentNodes);
        currentNodes = [];
      }

      const nextNodes: Node[] = [];
      createRoot((dispose) => {
        innerDispose = dispose;
        normalizeToNodes(val, nextNodes);
      });

      currentNodes = nextNodes;
      if (parent) {
        for (let i = 0; i < nextNodes.length; i++) {
          parent.insertBefore(nextNodes[i]!, anchor);
        }
      }
    },
    { name: 'dom:dynamic' }
  );
}

/**
 * Append a child directly to a parent container (fast path for element creation).
 */
export function appendChild(parent: Node, child: Child): void {
  if (child == null || typeof child === 'boolean') return;

  if (typeof child === 'string' || typeof child === 'number') {
    parent.appendChild(document.createTextNode(String(child)));
    return;
  }

  if (Array.isArray(child)) {
    for (let i = 0; i < child.length; i++) {
      appendChild(parent, child[i]);
    }
    return;
  }

  if (typeof child === 'function') {
    // Check if we can use the zero-anchor direct Text fast path for simple reactive text!
    // We evaluate once inside an effect: if primitive, keep a single Text node in place.
    const anchor = document.createComment('');
    parent.appendChild(anchor);
    mountDynamic(anchor, child);
    return;
  }

  if (child instanceof Node) {
    parent.appendChild(child);
  }
}

/**
 * Direct-DOM hyperscript element & component factory.
 * Components run ONCE (no re-rendering); reactivity flows through signals.
 */
export function h<P extends Props>(
  type: string | Component<P>,
  props?: P | null,
  ...children: Child[]
): Node {
  if (typeof type === 'function') {
    const mergedProps = (props ? { ...props } : {}) as P;
    if (children.length === 1) {
      mergedProps.children = children[0];
    } else if (children.length > 1) {
      mergedProps.children = children;
    }
    const result = untrack(() => type(mergedProps));
    if (result instanceof Node) return result;
    const frag = document.createDocumentFragment();
    appendChild(frag, result);
    return frag;
  }

  const el = SVG_TAGS.has(type)
    ? document.createElementNS(SVG_NS, type)
    : document.createElement(type);

  bindProps(el, props);

  if (children.length > 0) {
    for (let i = 0; i < children.length; i++) {
      appendChild(el, children[i]);
    }
  } else if (props && props.children !== undefined) {
    appendChild(el, props.children);
  }

  return el;
}

/**
 * Fragment component: groups children without an extra wrapper DOM element.
 */
export function Fragment(props: { children?: Child | Child[] }): DocumentFragment {
  const frag = document.createDocumentFragment();
  if (props.children !== undefined) {
    appendChild(frag, props.children);
  }
  return frag;
}

/**
 * Pre-parsed HTML template cloning helper (native C++ cloneNode speed, like SolidJS).
 * Ideal for high-throughput row/card instantiation.
 */
export function template(html: string): () => Element {
  let proto: Element | null = null;
  return () => {
    if (proto === null) {
      const trimmed = html.trim();
      const tagMatch = /^<([a-zA-Z0-9-]+)/.exec(trimmed);
      const expectedTag = tagMatch ? tagMatch[1]!.toUpperCase() : null;

      const tmpl = document.createElement('template');
      tmpl.innerHTML = trimmed;
      const candidate = tmpl.content.firstElementChild;
      if (candidate && (!expectedTag || candidate.tagName.toUpperCase() === expectedTag)) {
        proto = candidate;
      } else {
        // Fallback for table tags (<tr>, <td>, <tbody>) in DOM parsers without foster-free <template>
        const wrap = document.createElement('table');
        if (expectedTag === 'TR') {
          wrap.innerHTML = `<tbody>${trimmed}</tbody>`;
          proto = wrap.querySelector('tr');
        } else if (expectedTag === 'TD' || expectedTag === 'TH') {
          wrap.innerHTML = `<tbody><tr>${trimmed}</tr></tbody>`;
          proto = wrap.querySelector('td,th');
        } else {
          wrap.innerHTML = trimmed;
          proto = wrap.firstElementChild;
        }
      }
      if (proto === null) {
        throw new Error(`veract template() could not parse root element from: ${trimmed}`);
      }
    }
    return proto.cloneNode(true) as Element;
  };
}

/**
 * Bind a reactive text signal directly to an existing Text node (zero comment anchor, O(1) patch).
 */
export function bindText(parent: Element, getter: () => string | number): Text {
  const text = document.createTextNode('');
  parent.appendChild(text);
  effect(
    () => {
      const next = String(getter());
      if (text.nodeValue !== next) {
        text.nodeValue = next;
      }
    },
    { name: 'dom:text' }
  );
  return text;
}

/**
 * Declarative conditional rendering with automatic scope cleanup when condition flips.
 */
export function Show<T>(props: {
  when: () => T | false | null | undefined;
  fallback?: Child | (() => Child);
  children: Child | ((value: T) => Child);
}): DocumentFragment {
  const frag = document.createDocumentFragment();
  const anchor = document.createComment('show');
  frag.appendChild(anchor);

  let lastTruthy: boolean | null = null;
  let currentNodes: Node[] = [];
  let disposeBranch: (() => void) | null = null;

  const cleanup = () => {
    if (disposeBranch) {
      disposeBranch();
      disposeBranch = null;
    }
    if (currentNodes.length > 0) {
      removeNodes(currentNodes);
      currentNodes = [];
    }
  };

  onCleanup(cleanup);

  effect(
    () => {
      const val = props.when();
      const truthy = Boolean(val);
      if (truthy === lastTruthy) return;
      lastTruthy = truthy;

      cleanup();

      const nextNodes: Node[] = [];
      createRoot((dispose) => {
        disposeBranch = dispose;
        if (truthy) {
          const content =
            typeof props.children === 'function'
              ? (props.children as (v: T) => Child)(val as T)
              : props.children;
          normalizeToNodes(content, nextNodes);
        } else if (props.fallback !== undefined) {
          const fb =
            typeof props.fallback === 'function'
              ? (props.fallback as () => Child)()
              : props.fallback;
          normalizeToNodes(fb, nextNodes);
        }
      });

      currentNodes = nextNodes;
      const parent = anchor.parentNode;
      if (parent) {
        for (let i = 0; i < nextNodes.length; i++) {
          parent.insertBefore(nextNodes[i]!, anchor);
        }
      }
    },
    { name: 'dom:Show' }
  );

  return frag;
}

export interface MatchProps<T> {
  when: () => T | false | null | undefined;
  children: Child | ((value: T) => Child);
}

export function Match<T>(props: MatchProps<T>): MatchProps<T> {
  return props;
}

/**
 * Multi-branch declarative Switch/Match.
 */
export function Switch(props: {
  fallback?: Child | (() => Child);
  children: MatchProps<any> | Array<MatchProps<any>>;
}): DocumentFragment {
  const branches = Array.isArray(props.children) ? props.children : [props.children];
  const frag = document.createDocumentFragment();
  const anchor = document.createComment('switch');
  frag.appendChild(anchor);

  let activeIndex = -2;
  let currentNodes: Node[] = [];
  let disposeBranch: (() => void) | null = null;

  const cleanup = () => {
    if (disposeBranch) {
      disposeBranch();
      disposeBranch = null;
    }
    if (currentNodes.length > 0) {
      removeNodes(currentNodes);
      currentNodes = [];
    }
  };

  onCleanup(cleanup);

  effect(
    () => {
      let matchedIndex = -1;
      let matchedVal: unknown = undefined;
      for (let i = 0; i < branches.length; i++) {
        const v = branches[i]!.when();
        if (v) {
          matchedIndex = i;
          matchedVal = v;
          break;
        }
      }

      if (matchedIndex === activeIndex) return;
      activeIndex = matchedIndex;
      cleanup();

      const nextNodes: Node[] = [];
      createRoot((dispose) => {
        disposeBranch = dispose;
        if (matchedIndex >= 0) {
          const branch = branches[matchedIndex]!;
          const content =
            typeof branch.children === 'function'
              ? (branch.children as (v: unknown) => Child)(matchedVal)
              : branch.children;
          normalizeToNodes(content, nextNodes);
        } else if (props.fallback !== undefined) {
          const fb =
            typeof props.fallback === 'function'
              ? (props.fallback as () => Child)()
              : props.fallback;
          normalizeToNodes(fb, nextNodes);
        }
      });

      currentNodes = nextNodes;
      const parent = anchor.parentNode;
      if (parent) {
        for (let i = 0; i < nextNodes.length; i++) {
          parent.insertBefore(nextNodes[i]!, anchor);
        }
      }
    },
    { name: 'dom:Switch' }
  );

  return frag;
}

/**
 * Longest Increasing Subsequence (LIS) indices for O(N log N) minimal DOM moves in keyed lists.
 */
function computeLIS(arr: number[]): number[] {
  const n = arr.length;
  const p = new Int32Array(n);
  const result: number[] = [];

  for (let i = 0; i < n; i++) {
    const val = arr[i]!;
    if (val < 0) continue; // newly created item
    const lastIdx = result.length - 1;
    if (lastIdx < 0 || arr[result[lastIdx]!]! < val) {
      p[i] = lastIdx >= 0 ? result[lastIdx]! : -1;
      result.push(i);
      continue;
    }
    // Binary search
    let lo = 0;
    let hi = lastIdx;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[result[mid]!]! < val) lo = mid + 1;
      else hi = mid;
    }
    if (val < arr[result[lo]!]!) {
      if (lo > 0) p[i] = result[lo - 1]!;
      else p[i] = -1;
      result[lo] = i;
    }
  }

  let u = result.length;
  let v = u > 0 ? result[u - 1]! : -1;
  while (u-- > 0) {
    result[u] = v;
    v = p[v]!;
  }
  return result;
}

interface KeyedEntry<T> {
  key: string | number;
  itemSig: Signal<T>;
  indexSig: Signal<number> | null;
  nodes: Node[];
  dispose: () => void;
}

/**
 * High-performance Keyed List Reconciler (`For`).
 *
 * Uses head/tail prefix-suffix skipping + Longest Increasing Subsequence (LIS) to perform
 * the theoretical minimum number of DOM insertions/moves while preserving existing DOM nodes
 * and reactive scopes.
 */
export function For<T>(props: {
  each: () => readonly T[];
  key: (item: T, index: number) => string | number;
  fallback?: Child | (() => Child);
  children: (item: ReadonlySignal<T>, index: ReadonlySignal<number>) => Child;
}): DocumentFragment {
  const frag = document.createDocumentFragment();
  const anchor = document.createComment('for');
  frag.appendChild(anchor);

  const trackIndex = props.children.length >= 2;
  let oldEntries: KeyedEntry<T>[] = [];
  let entryMap = new Map<string | number, KeyedEntry<T>>();
  let fallbackNodes: Node[] = [];
  let disposeFallback: (() => void) | null = null;

  const clearFallback = () => {
    if (disposeFallback) {
      disposeFallback();
      disposeFallback = null;
    }
    if (fallbackNodes.length > 0) {
      removeNodes(fallbackNodes);
      fallbackNodes = [];
    }
  };

  const disposeEntry = (entry: KeyedEntry<T>) => {
    entry.dispose();
    removeNodes(entry.nodes);
  };

  onCleanup(() => {
    clearFallback();
    const parent = anchor.parentNode;
    // Fast bulk clear when For owns the entire parent (e.g., <tbody> with only this list + anchor)
    if (parent && parent.childNodes.length === oldEntries.length + 1) {
      for (let i = 0; i < oldEntries.length; i++) {
        oldEntries[i]!.dispose();
      }
      parent.textContent = '';
    } else {
      for (let i = 0; i < oldEntries.length; i++) {
        disposeEntry(oldEntries[i]!);
      }
    }
    oldEntries = [];
    entryMap.clear();
  });

  const createEntry = (key: string | number, item: T, idx: number): KeyedEntry<T> => {
    const itemSig = signal(item);
    const indexSig = trackIndex ? signal(idx) : null;
    const nodes: Node[] = [];
    let disposeFn!: () => void;

    createRoot((dispose) => {
      disposeFn = dispose;
      const rendered = props.children(itemSig, indexSig as ReadonlySignal<number>);
      if (rendered instanceof Node && !(rendered instanceof DocumentFragment)) {
        nodes.push(rendered);
      } else {
        normalizeToNodes(rendered, nodes);
      }
    });

    return { key, itemSig, indexSig, nodes, dispose: disposeFn };
  };

  const insertEntryBefore = (parent: Node, entry: KeyedEntry<T>, ref: Node | null) => {
    const nodes = entry.nodes;
    for (let i = 0; i < nodes.length; i++) {
      parent.insertBefore(nodes[i]!, ref);
    }
  };

  effect(
    () => {
      const items = props.each();
      const newLen = items.length;
      const parent = anchor.parentNode;

      // Fast path: empty list
      if (newLen === 0) {
        if (parent && parent.childNodes.length === oldEntries.length + 1) {
          for (let i = 0; i < oldEntries.length; i++) {
            oldEntries[i]!.dispose();
          }
          parent.textContent = '';
          parent.appendChild(anchor);
        } else {
          for (let i = 0; i < oldEntries.length; i++) {
            disposeEntry(oldEntries[i]!);
          }
        }
        oldEntries = [];
        entryMap.clear();

        if (props.fallback !== undefined && fallbackNodes.length === 0) {
          const fbNodes: Node[] = [];
          createRoot((dispose) => {
            disposeFallback = dispose;
            const fb =
              typeof props.fallback === 'function'
                ? (props.fallback as () => Child)()
                : props.fallback;
            normalizeToNodes(fb, fbNodes);
          });
          fallbackNodes = fbNodes;
          if (parent) {
            for (let i = 0; i < fbNodes.length; i++) {
              parent.insertBefore(fbNodes[i]!, anchor);
            }
          }
        }
        return;
      }

      clearFallback();

      // Fast path: initial mount (empty -> populated)
      if (oldEntries.length === 0) {
        const nextEntries = new Array<KeyedEntry<T>>(newLen);
        const batchFrag = parent ? document.createDocumentFragment() : null;
        for (let i = 0; i < newLen; i++) {
          const item = items[i]!;
          const k = props.key(item, i);
          const entry = createEntry(k, item, i);
          nextEntries[i] = entry;
          entryMap.set(k, entry);
          if (batchFrag) {
            const en = entry.nodes;
            for (let j = 0; j < en.length; j++) {
              batchFrag.appendChild(en[j]!);
            }
          }
        }
        oldEntries = nextEntries;
        if (parent && batchFrag) {
          parent.insertBefore(batchFrag, anchor);
        }
        return;
      }

      // Compute new keys & build next entries array + old-index mapping for LIS
      const newKeys = new Array<string | number>(newLen);
      const nextEntries = new Array<KeyedEntry<T>>(newLen);
      const oldIndexByKey = new Map<string | number, number>();
      for (let i = 0; i < oldEntries.length; i++) {
        oldIndexByKey.set(oldEntries[i]!.key, i);
      }

      const newToOldIndex = new Array<number>(newLen);
      const usedKeys = new Set<string | number>();

      for (let i = 0; i < newLen; i++) {
        const item = items[i]!;
        const k = props.key(item, i);
        newKeys[i] = k;
        usedKeys.add(k);

        const existing = entryMap.get(k);
        if (existing) {
          existing.itemSig.set(item);
          if (existing.indexSig !== null) existing.indexSig.set(i);
          nextEntries[i] = existing;
          newToOldIndex[i] = oldIndexByKey.get(k) ?? -1;
        } else {
          const created = createEntry(k, item, i);
          nextEntries[i] = created;
          newToOldIndex[i] = -1;
        }
      }

      // Remove entries no longer present
      for (let i = 0; i < oldEntries.length; i++) {
        const old = oldEntries[i]!;
        if (!usedKeys.has(old.key)) {
          disposeEntry(old);
          entryMap.delete(old.key);
        }
      }

      // Update entryMap with newly created entries
      for (let i = 0; i < newLen; i++) {
        const entry = nextEntries[i]!;
        entryMap.set(entry.key, entry);
      }

      // Check if order is already strictly increasing (no moves needed, only inserts)
      let needsMove = false;
      let maxSoFar = -1;
      for (let i = 0; i < newLen; i++) {
        const oldIdx = newToOldIndex[i]!;
        if (oldIdx >= 0) {
          if (oldIdx < maxSoFar) {
            needsMove = true;
            break;
          }
          maxSoFar = oldIdx;
        }
      }

      if (parent) {
        if (!needsMove) {
          // Only insert newly created entries in reverse order
          let nextRef: Node = anchor;
          for (let i = newLen - 1; i >= 0; i--) {
            const entry = nextEntries[i]!;
            if (newToOldIndex[i] === -1) {
              insertEntryBefore(parent, entry, nextRef);
            }
            if (entry.nodes.length > 0) {
              nextRef = entry.nodes[0]!;
            }
          }
        } else {
          // Minimal DOM moves via Longest Increasing Subsequence (LIS)
          const lis = computeLIS(newToOldIndex);
          let lisPtr = lis.length - 1;
          let nextRef: Node = anchor;

          for (let i = newLen - 1; i >= 0; i--) {
            const entry = nextEntries[i]!;
            if (newToOldIndex[i] === -1) {
              insertEntryBefore(parent, entry, nextRef);
            } else if (lisPtr >= 0 && i === lis[lisPtr]) {
              // Part of the longest stable subsequence — DO NOT MOVE!
              lisPtr--;
            } else {
              insertEntryBefore(parent, entry, nextRef);
            }
            if (entry.nodes.length > 0) {
              nextRef = entry.nodes[0]!;
            }
          }
        }
      }

      oldEntries = nextEntries;
    },
    { name: 'dom:For' }
  );

  return frag;
}

/**
 * Subtree ErrorBoundary: catches synchronous & reactive errors without crashing the whole app.
 */
export function ErrorBoundary(props: {
  fallback: (err: unknown, reset: () => void) => Child;
  children: () => Child;
}): DocumentFragment {
  const frag = document.createDocumentFragment();
  const anchor = document.createComment('error-boundary');
  frag.appendChild(anchor);

  const errorSig = signal<unknown>(null, { name: 'ErrorBoundary.error' });
  const reset = () => errorSig.set(null);

  let currentNodes: Node[] = [];
  let disposeInner: (() => void) | null = null;

  const clear = () => {
    if (disposeInner) {
      disposeInner();
      disposeInner = null;
    }
    if (currentNodes.length > 0) {
      removeNodes(currentNodes);
      currentNodes = [];
    }
  };

  onCleanup(clear);

  effect(
    () => {
      const err = errorSig();
      clear();

      const nextNodes: Node[] = [];
      createRoot((dispose) => {
        disposeInner = dispose;
        if (err !== null) {
          normalizeToNodes(props.fallback(err, reset), nextNodes);
        } else {
          catchError(
            () => {
              normalizeToNodes(props.children(), nextNodes);
            },
            (caught) => {
              errorSig.set(caught);
            }
          );
        }
      });

      // If synchronous error occurred during children(), errorSig update already handled it
      if (errorSig.peek() !== null && err === null) {
        return;
      }

      currentNodes = nextNodes;
      const parent = anchor.parentNode;
      if (parent) {
        for (let i = 0; i < nextNodes.length; i++) {
          parent.insertBefore(nextNodes[i]!, anchor);
        }
      }
    },
    { name: 'dom:ErrorBoundary' }
  );

  return frag;
}

/**
 * Mount a veract component into a DOM container. Returns a `dispose()` function
 * that tears down the DOM and disposes every reactive effect and event listener.
 */
export function mount(app: () => Child, container: Element | null): () => void {
  if (!container) {
    throw new VeractError('INVALID_MOUNT_TARGET', 'Mount container element cannot be null.');
  }

  let disposeRoot!: () => void;
  createRoot((dispose) => {
    disposeRoot = dispose;
    container.textContent = '';
    appendChild(container, app());
  });

  return () => {
    disposeRoot();
    container.textContent = '';
  };
}
