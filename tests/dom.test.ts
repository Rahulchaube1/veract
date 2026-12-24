import { describe, expect, it } from 'vitest';
import {
  ErrorBoundary,
  For,
  Fragment,
  Match,
  Show,
  Switch,
  createResource,
  h,
  mount,
  signal,
  template
} from '../src/index.js';
import { renderToString, ssrFragment, ssrH } from '../src/ssr.js';

describe('Zero-VDOM Direct-DOM Renderer, LIS Keyed Lists, Async Resource & SSR', () => {
  it('mounts components once and updates Text.nodeValue in place without recreating DOM nodes', () => {
    const container = document.createElement('div');
    const count = signal(0);
    let componentExecutions = 0;

    const Counter = () => {
      componentExecutions++;
      return h(
        'div',
        { class: () => (count() > 0 ? 'active' : 'idle') },
        h('span', { id: 'val' }, () => count()),
        h('button', { onClick: () => count.update((n) => n + 1) }, 'Inc')
      );
    };

    const unmount = mount(() => h(Counter, null), container);

    expect(componentExecutions).toBe(1);
    const wrapper = container.firstElementChild as HTMLDivElement;
    const span = wrapper.querySelector('#val')!;
    const textNode = span.firstChild!;
    expect(wrapper.className).toBe('idle');
    expect(span.textContent).toBe('0');

    // Click button -> signal updates -> DOM patches surgically WITHOUT re-running Counter!
    wrapper.querySelector('button')!.click();
    expect(componentExecutions).toBe(1);
    expect(wrapper.className).toBe('active');
    expect(span.textContent).toBe('1');
    // Exact same Text node object in memory!
    expect(span.firstChild).toBe(textNode);

    unmount();
    expect(container.innerHTML).toBe('');
  });

  it('handles Show and Switch/Match with automatic reactive cleanup', () => {
    const container = document.createElement('div');
    const mode = signal<'a' | 'b' | 'c'>('a');
    const visible = signal(true);

    const unmount = mount(
      () =>
        h(
          'section',
          null,
          Show({
            when: () => visible(),
            fallback: () => h('p', null, 'Hidden'),
            children: () => h('p', null, 'Visible')
          }),
          Switch({
            fallback: h('span', null, 'Other'),
            children: [
              Match({ when: () => mode() === 'a', children: h('span', null, 'Branch A') }),
              Match({ when: () => mode() === 'b', children: h('span', null, 'Branch B') })
            ]
          })
        ),
      container
    );

    expect(container.textContent).toBe('VisibleBranch A');

    visible.set(false);
    expect(container.textContent).toBe('HiddenBranch A');

    mode.set('b');
    expect(container.textContent).toBe('HiddenBranch B');

    mode.set('c');
    expect(container.textContent).toBe('HiddenOther');

    unmount();
  });

  it('reconciles keyed For lists with LIS minimal DOM moves and preserves node identity', () => {
    const container = document.createElement('div');
    const rows = signal([
      { id: 1, label: 'One' },
      { id: 2, label: 'Two' },
      { id: 3, label: 'Three' },
      { id: 4, label: 'Four' }
    ]);

    const unmount = mount(
      () =>
        h(
          'ul',
          null,
          For({
            each: () => rows(),
            key: (item) => item.id,
            fallback: h('li', null, 'Empty'),
            children: (item, idx) =>
              h('li', { 'data-id': () => item().id }, () => `${idx()}:${item().label}`)
          })
        ),
      container
    );

    const ul = container.querySelector('ul')!;
    const initialLis = Array.from(ul.querySelectorAll('li'));
    expect(initialLis.map((el) => el.textContent)).toEqual([
      '0:One',
      '1:Two',
      '2:Three',
      '3:Four'
    ]);

    // Swap first and last item, update label of item 2
    rows.set([
      { id: 4, label: 'Four' },
      { id: 2, label: 'Two!' },
      { id: 3, label: 'Three' },
      { id: 1, label: 'One' }
    ]);

    const afterSwap = Array.from(ul.querySelectorAll('li'));
    expect(afterSwap.map((el) => el.textContent)).toEqual([
      '0:Four',
      '1:Two!',
      '2:Three',
      '3:One'
    ]);
    // All 4 DOM <li> nodes were reused (never recreated)!
    expect(afterSwap[0]).toBe(initialLis[3]);
    expect(afterSwap[1]).toBe(initialLis[1]);
    expect(afterSwap[2]).toBe(initialLis[2]);
    expect(afterSwap[3]).toBe(initialLis[0]);

    // Clear list -> fallback appears
    rows.set([]);
    expect(ul.textContent).toBe('Empty');

    unmount();
  });

  it('catches subtree errors cleanly in ErrorBoundary with reset()', () => {
    const container = document.createElement('div');
    const shouldFail = signal(false);

    const unmount = mount(
      () =>
        ErrorBoundary({
          fallback: (err, reset) =>
            h(
              'div',
              { class: 'err' },
              `Caught: ${(err as Error).message}`,
              h(
                'button',
                {
                  onClick: () => {
                    shouldFail.set(false);
                    reset();
                  }
                },
                'Retry'
              )
            ),
          children: () =>
            h('p', null, () => {
              if (shouldFail()) throw new Error('Boom!');
              return 'Healthy';
            })
        }),
      container
    );

    expect(container.textContent).toBe('Healthy');

    shouldFail.set(true);
    expect(container.textContent).toContain('Caught: Boom!');

    container.querySelector('button')!.click();
    expect(container.textContent).toBe('Healthy');

    unmount();
  });

  it('prevents async race conditions in createResource via AbortController & monotonic IDs', async () => {
    const query = signal('first');
    const resolvers = new Map<string, { resolve: (v: string) => void; signal: AbortSignal }>();

    const res = createResource(
      () => query(),
      (q, { signal: abortSignal }) =>
        new Promise<string>((resolve) => {
          resolvers.set(q, { resolve, signal: abortSignal });
        })
    );

    // Wait microtask for first fetch to start
    await Promise.resolve();
    expect(res.status()).toBe('loading');
    expect(resolvers.has('first')).toBe(true);

    // User types quickly -> second request starts BEFORE first resolves
    query.set('second');
    await Promise.resolve();
    expect(resolvers.get('first')!.signal.aborted).toBe(true);
    expect(resolvers.get('second')!.signal.aborted).toBe(false);

    // Second request resolves fast
    resolvers.get('second')!.resolve('Result for second');
    await new Promise((r) => setTimeout(r, 10));
    expect(res.status()).toBe('ready');
    expect(res.data()).toBe('Result for second');

    // First stale request resolves LATE -> must be completely ignored!
    resolvers.get('first')!.resolve('STALE result for first');
    await new Promise((r) => setTimeout(r, 10));
    expect(res.data()).toBe('Result for second');

    res.dispose();
  });

  it('supports template cloning and zero-DOM SSR with XSS escaping', () => {
    const makeRow = template('<tr class="row"><td class="id"></td><td class="lbl"></td></tr>');
    const tr = makeRow();
    expect(tr.tagName).toBe('TR');
    expect(tr.querySelector('.lbl')).not.toBeNull();

    const userInput = signal('<script>alert("xss")</script>');
    const html = renderToString(
      ssrH(
        'div',
        { className: 'card', style: { backgroundColor: '#111', fontSize: '14px' } },
        ssrH(ssrFragment, null, ssrH('p', null, () => userInput()), ssrH('br', null))
      )
    );

    expect(html).toBe(
      '<div class="card" style="background-color:#111;font-size:14px;"><p>&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;</p><br></div>'
    );
  });

  it('supports Fragment wrapper cleanly', () => {
    const container = document.createElement('div');
    const unmount = mount(
      () => Fragment({ children: [h('b', null, 'A'), h('i', null, 'B')] }),
      container
    );
    expect(container.innerHTML).toBe('<b>A</b><i>B</i>');
    unmount();
  });
});
