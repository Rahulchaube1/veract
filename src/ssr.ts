import { untrack } from './reactivity.js';

/**
 * Ultra-fast, zero-DOM Server-Side Rendering (SSR) engine for veract.
 * Uses V8 ConsString concatenation and zero-allocation fast-path HTML escaping.
 */

export type SSRChild =
  | SSRNode
  | string
  | number
  | boolean
  | null
  | undefined
  | (() => SSRChild)
  | SSRChild[];

export interface SSRNode {
  readonly __veractSSR: true;
  readonly tag: string | null;
  readonly props: Record<string, unknown> | null;
  readonly children: SSRChild[];
}

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
]);

/**
 * Zero-allocation fast-path HTML escaper: scans charCodes and returns the original
 * string untouched if no HTML-sensitive characters are present.
 */
export function escapeHtml(str: string): string {
  const len = str.length;
  let last = 0;
  let out = '';

  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    let esc: string;
    if (code === 38) esc = '&amp;'; // &
    else if (code === 60) esc = '&lt;'; // <
    else if (code === 62) esc = '&gt;'; // >
    else if (code === 34) esc = '&quot;'; // "
    else if (code === 39) esc = '&#39;'; // '
    else continue;

    if (last !== i) out += str.slice(last, i);
    out += esc;
    last = i + 1;
  }

  if (last === 0) return str;
  return last < len ? out + str.slice(last) : out;
}

function camelToKebab(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      out += '-' + String.fromCharCode(code + 32);
    } else {
      out += str[i];
    }
  }
  return out;
}

function serializeStyle(style: unknown): string {
  if (typeof style === 'string') return style;
  if (!style || typeof style !== 'object') return '';
  let out = '';
  const obj = style as Record<string, unknown>;
  for (const k in obj) {
    const v = obj[k];
    if (v == null) continue;
    const prop = k.charCodeAt(0) === 45 ? k : camelToKebab(k);
    out += prop + ':' + String(v) + ';';
  }
  return out;
}

export function ssrH(
  type: string | ((props: Record<string, unknown>) => SSRChild),
  props?: Record<string, unknown> | null,
  ...children: SSRChild[]
): SSRChild {
  if (typeof type === 'function') {
    const merged = props ? { ...props } : {};
    if (children.length === 1) merged.children = children[0];
    else if (children.length > 1) merged.children = children;
    return type(merged);
  }

  const finalChildren =
    children.length > 0
      ? children
      : props && props.children !== undefined
        ? Array.isArray(props.children)
          ? (props.children as SSRChild[])
          : [props.children as SSRChild]
        : [];

  return {
    __veractSSR: true,
    tag: type,
    props: props ?? null,
    children: finalChildren
  };
}

export function ssrFragment(props: { children?: SSRChild | SSRChild[] }): SSRNode {
  const ch =
    props.children === undefined
      ? []
      : Array.isArray(props.children)
        ? props.children
        : [props.children];
  return { __veractSSR: true, tag: null, props: null, children: ch };
}

function renderChild(child: SSRChild): string {
  if (child == null || typeof child === 'boolean') return '';

  const t = typeof child;
  if (t === 'string') return escapeHtml(child as string);
  if (t === 'number') return String(child);
  if (t === 'function') return renderChild((child as () => SSRChild)());

  if (Array.isArray(child)) {
    let out = '';
    for (let i = 0; i < child.length; i++) {
      out += renderChild(child[i]);
    }
    return out;
  }

  const node = child as SSRNode;
  if (node.__veractSSR !== true) return '';

  const children = node.children;
  if (node.tag === null) {
    let out = '';
    for (let i = 0; i < children.length; i++) {
      out += renderChild(children[i]);
    }
    return out;
  }

  let out = '<' + node.tag;
  const props = node.props;
  if (props !== null) {
    for (const key in props) {
      if (key === 'children' || key === 'key' || key === 'ref') continue;
      if (
        key.length > 2 &&
        key.charCodeAt(0) === 111 &&
        key.charCodeAt(1) === 110 &&
        key.charCodeAt(2) >= 65 &&
        key.charCodeAt(2) <= 90
      ) {
        continue;
      }
      let val = props[key];
      if (typeof val === 'function') {
        val = (val as () => unknown)();
      }
      if (val == null || val === false) continue;

      const attrName = key === 'className' ? 'class' : key;
      if (attrName === 'style') {
        const css = serializeStyle(val);
        if (css) out += ' style="' + escapeHtml(css) + '"';
      } else if (val === true) {
        out += ' ' + attrName;
      } else {
        out += ' ' + attrName + '="' + escapeHtml(String(val)) + '"';
      }
    }
  }

  out += '>';
  if (VOID_ELEMENTS.has(node.tag)) return out;

  for (let i = 0; i < children.length; i++) {
    out += renderChild(children[i]);
  }

  return out + '</' + node.tag + '>';
}

/**
 * Render a veract SSR tree (or function returning one) into an HTML string.
 */
export function renderToString(root: SSRChild): string {
  return untrack(() => renderChild(root));
}
