import { Fragment, h, type Child, type Component, type Props } from './dom.js';

export { Fragment };

export function jsx(type: string | Component<any>, props: Props | null, key?: string | number): Node {
  const finalProps = props ? (key !== undefined ? { ...props, key } : props) : null;
  return h(type, finalProps);
}

export const jsxs = jsx;
export const jsxDEV = jsx;

export namespace JSX {
  export type Element = Node;
  export interface ElementChildrenAttribute {
    children: {};
  }
  export interface IntrinsicElements {
    [elemName: string]: Record<string, unknown> & { children?: Child | Child[] };
  }
}
