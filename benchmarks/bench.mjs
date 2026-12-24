import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import React from 'react';
import { createRoot as createReactRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  renderToString as reactRenderToString,
  renderToStaticMarkup as reactRenderToStaticMarkup
} from 'react-dom/server';

import {
  For,
  batch,
  bindText,
  computed,
  configureVerification,
  createStore,
  effect,
  h,
  mount,
  signal,
  template,
  verifyStore
} from '../dist/index.js';
import { renderToString as veractRenderToString, ssrH } from '../dist/ssr.js';

// Set up global DOM for both React 19 and veract
const win = new Window({ url: 'http://localhost/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Node = win.Node;
globalThis.Element = win.Element;
globalThis.HTMLElement = win.HTMLElement;
globalThis.SVGElement = win.SVGElement;
globalThis.DocumentFragment = win.DocumentFragment;
globalThis.Text = win.Text;
globalThis.Comment = win.Comment;

function measure(name, warmup, runs, fn) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  return { name, median, avg, min: times[0], max: times[times.length - 1] };
}

async function bundleSize(label, stdinContents, resolveDir) {
  const res = await build({
    stdin: { contents: stdinContents, resolveDir, loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false
  });
  const buf = Buffer.from(res.outputFiles[0].contents);
  const gz = gzipSync(buf, { level: 9 });
  return {
    label,
    minKB: +(buf.length / 1024).toFixed(2),
    gzipKB: +(gz.length / 1024).toFixed(2)
  };
}

function makeRows(count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = { id: i + 1, label: `Item #${i + 1}` };
  }
  return out;
}

function makeReactiveRows(count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = { id: i + 1, label: signal(`Item #${i + 1}`) };
  }
  return out;
}

console.log('\n====================================================================');
console.log('  VERACT vs REACT 19 — REAL HEAD-TO-HEAD BENCHMARK SUITE');
console.log(`  Node ${process.version} | React ${React.version} | happy-dom`);
console.log('====================================================================\n');

// ---------------------------------------------------------------------------
// 1. BUNDLE SIZE COMPARISON
// ---------------------------------------------------------------------------
const cwd = process.cwd();
const sizes = await Promise.all([
  bundleSize('veract (reactivity + dom)', `export { signal, computed, effect, batch, h, mount, For, Show } from './dist/index.js';`, cwd),
  bundleSize('veract (full + contracts + verify)', `export * from './dist/index.js';`, cwd),
  bundleSize('veract/ssr', `export * from './dist/ssr.js';`, cwd),
  bundleSize('React 19 (react + react-dom/client)', `export * as React from 'react'; export { createRoot } from 'react-dom/client';`, cwd),
  bundleSize('React 19 SSR (react-dom/server)', `export * as React from 'react'; export { renderToString } from 'react-dom/server';`, cwd)
]);

console.log('1. BUNDLE SIZE (esbuild minified + gzip level 9, NODE_ENV=production)');
console.table(sizes);

const reactGzip = sizes[3].gzipKB;
const veractCoreGzip = sizes[0].gzipKB;
console.log(
  `   -> veract core is ${(reactGzip / veractCoreGzip).toFixed(1)}x smaller gzipped than React 19 (${veractCoreGzip} KB vs ${reactGzip} KB)\n`
);

// ---------------------------------------------------------------------------
// 2. CREATE 1,000 ROWS IN DOM
// ---------------------------------------------------------------------------
const ROW_COUNT = 1000;
const rowTemplate = template('<tr><td class="id"></td><td class="lbl"><a href="#"></a></td></tr>');

const createReactRes = measure('React 19: Create 1,000 rows', 3, 15, () => {
  const host = document.createElement('div');
  const root = createReactRoot(host);
  const rows = makeRows(ROW_COUNT);
  flushSync(() => {
    root.render(
      React.createElement(
        'table',
        null,
        React.createElement(
          'tbody',
          null,
          rows.map((r) =>
            React.createElement(
              'tr',
              { key: r.id },
              React.createElement('td', { className: 'id' }, r.id),
              React.createElement('td', { className: 'lbl' }, React.createElement('a', { href: '#' }, r.label))
            )
          )
        )
      )
    );
  });
  if (host.querySelectorAll('tr').length !== ROW_COUNT) throw new Error('React row count mismatch');
  flushSync(() => root.unmount());
});

const createVeractHRes = measure('veract (h + For): Create 1,000 rows', 3, 15, () => {
  const host = document.createElement('div');
  const rows = signal(makeReactiveRows(ROW_COUNT));
  const unmount = mount(
    () =>
      h(
        'table',
        null,
        h(
          'tbody',
          null,
          For({
            each: () => rows(),
            key: (r) => r.id,
            children: (r) => {
              const row = r.peek();
              return h(
                'tr',
                null,
                h('td', { class: 'id' }, row.id),
                h('td', { class: 'lbl' }, h('a', { href: '#' }, () => row.label()))
              );
            }
          })
        )
      ),
    host
  );
  if (host.querySelectorAll('tr').length !== ROW_COUNT) throw new Error('veract h row count mismatch');
  unmount();
});

const createVeractTmplRes = measure('veract (template + bindText): Create 1,000 rows', 3, 15, () => {
  const host = document.createElement('div');
  const rows = signal(makeReactiveRows(ROW_COUNT));
  const unmount = mount(
    () =>
      h(
        'table',
        null,
        h(
          'tbody',
          null,
          For({
            each: () => rows(),
            key: (r) => r.id,
            children: (r) => {
              const row = r.peek();
              const tr = rowTemplate();
              tr.firstChild.textContent = String(row.id);
              bindText(tr.lastChild.firstChild, row.label);
              return tr;
            }
          })
        )
      ),
    host
  );
  if (host.querySelectorAll('tr').length !== ROW_COUNT) throw new Error('veract tmpl row count mismatch');
  unmount();
});

// ---------------------------------------------------------------------------
// 3. SINGLE CELL UPDATE INSIDE 1,000-ROW TABLE (100 updates)
// ---------------------------------------------------------------------------
let setReactRowsSingle;
const MemoRow = React.memo(function MemoRow({ id, label }) {
  return React.createElement(
    'tr',
    null,
    React.createElement('td', { className: 'id' }, id),
    React.createElement('td', { className: 'lbl' }, React.createElement('a', { href: '#' }, label))
  );
});

function ReactTable({ memoized }) {
  const [rows, setRows] = React.useState(() => makeRows(ROW_COUNT));
  setReactRowsSingle = setRows;
  return React.createElement(
    'table',
    null,
    React.createElement(
      'tbody',
      null,
      rows.map((r) =>
        memoized
          ? React.createElement(MemoRow, { key: r.id, id: r.id, label: r.label })
          : React.createElement(
              'tr',
              { key: r.id },
              React.createElement('td', { className: 'id' }, r.id),
              React.createElement('td', { className: 'lbl' }, React.createElement('a', { href: '#' }, r.label))
            )
      )
    )
  );
}

// 3a. React unmemoized
const hostReactUnmemo = document.createElement('div');
const rootReactUnmemo = createReactRoot(hostReactUnmemo);
flushSync(() => rootReactUnmemo.render(React.createElement(ReactTable, { memoized: false })));
let tick = 0;
const SINGLE_UPDATES = 25;
const singleReactUnmemoRes = measure('React 19 (standard): 25 single-row updates in 1k table', 1, 5, () => {
  for (let i = 0; i < SINGLE_UPDATES; i++) {
    tick++;
    flushSync(() => {
      setReactRowsSingle((prev) => {
        const next = prev.slice();
        next[500] = { id: next[500].id, label: `Updated ${tick}` };
        return next;
      });
    });
  }
});
flushSync(() => rootReactUnmemo.unmount());

// 3b. React with React.memo
const hostReactMemo = document.createElement('div');
const rootReactMemo = createReactRoot(hostReactMemo);
flushSync(() => rootReactMemo.render(React.createElement(ReactTable, { memoized: true })));
const singleReactMemoRes = measure('React 19 (React.memo): 25 single-row updates in 1k table', 1, 5, () => {
  for (let i = 0; i < SINGLE_UPDATES; i++) {
    tick++;
    flushSync(() => {
      setReactRowsSingle((prev) => {
        const next = prev.slice();
        next[500] = { id: next[500].id, label: `Updated ${tick}` };
        return next;
      });
    });
  }
});
flushSync(() => rootReactMemo.unmount());

// 3c. veract fine-grained signal update
const hostVeractSingle = document.createElement('div');
const vRowsSingle = makeReactiveRows(ROW_COUNT);
const vRowsSignal = signal(vRowsSingle);
const unmountVeractSingle = mount(
  () =>
    h(
      'table',
      null,
      h(
        'tbody',
        null,
        For({
          each: () => vRowsSignal(),
          key: (r) => r.id,
          children: (r) => {
            const row = r.peek();
            const tr = rowTemplate();
            tr.firstChild.textContent = String(row.id);
            bindText(tr.lastChild.firstChild, row.label);
            return tr;
          }
        })
      )
    ),
  hostVeractSingle
);

const singleVeractRes = measure('veract (signal): 25 single-row updates in 1k table', 1, 5, () => {
  for (let i = 0; i < SINGLE_UPDATES; i++) {
    tick++;
    vRowsSingle[500].label.set(`Updated ${tick}`);
  }
});
if (hostVeractSingle.querySelectorAll('tr')[500].querySelector('a').textContent !== `Updated ${tick}`) {
  throw new Error('veract single update verification failed');
}
unmountVeractSingle();

// ---------------------------------------------------------------------------
// 4. PARTIAL UPDATE (every 10th row in 1,000 rows -> 100 rows updated)
// ---------------------------------------------------------------------------
const hostReactPart = document.createElement('div');
const rootReactPart = createReactRoot(hostReactPart);
flushSync(() => rootReactPart.render(React.createElement(ReactTable, { memoized: true })));
const partialReactRes = measure('React 19 (React.memo): Update every 10th row (100 rows)', 3, 20, () => {
  tick++;
  flushSync(() => {
    setReactRowsSingle((prev) => {
      const next = prev.slice();
      for (let i = 0; i < next.length; i += 10) {
        next[i] = { id: next[i].id, label: `Item #${next[i].id} !${tick}` };
      }
      return next;
    });
  });
});
flushSync(() => rootReactPart.unmount());

const hostVeractPart = document.createElement('div');
const vRowsPart = makeReactiveRows(ROW_COUNT);
const vRowsPartSig = signal(vRowsPart);
const unmountVeractPart = mount(
  () =>
    h(
      'table',
      null,
      h(
        'tbody',
        null,
        For({
          each: () => vRowsPartSig(),
          key: (r) => r.id,
          children: (r) => {
            const row = r.peek();
            const tr = rowTemplate();
            tr.firstChild.textContent = String(row.id);
            bindText(tr.lastChild.firstChild, row.label);
            return tr;
          }
        })
      )
    ),
  hostVeractPart
);
const partialVeractRes = measure('veract (batch signals): Update every 10th row (100 rows)', 3, 20, () => {
  tick++;
  batch(() => {
    for (let i = 0; i < vRowsPart.length; i += 10) {
      vRowsPart[i].label.set(`Item #${vRowsPart[i].id} !${tick}`);
    }
  });
});
unmountVeractPart();

// ---------------------------------------------------------------------------
// 5. SWAP 2 ROWS IN 1,000-ROW TABLE (row 1 <-> row 998)
// ---------------------------------------------------------------------------
const hostReactSwap = document.createElement('div');
const rootReactSwap = createReactRoot(hostReactSwap);
flushSync(() => rootReactSwap.render(React.createElement(ReactTable, { memoized: true })));
const swapReactRes = measure('React 19 (React.memo): Swap 2 rows in 1k table', 3, 20, () => {
  flushSync(() => {
    setReactRowsSingle((prev) => {
      const next = prev.slice();
      const tmp = next[1];
      next[1] = next[998];
      next[998] = tmp;
      return next;
    });
  });
});
flushSync(() => rootReactSwap.unmount());

const hostVeractSwap = document.createElement('div');
const vRowsSwapSig = signal(makeReactiveRows(ROW_COUNT));
const unmountVeractSwap = mount(
  () =>
    h(
      'table',
      null,
      h(
        'tbody',
        null,
        For({
          each: () => vRowsSwapSig(),
          key: (r) => r.id,
          children: (r) => {
            const row = r.peek();
            const tr = rowTemplate();
            tr.firstChild.textContent = String(row.id);
            bindText(tr.lastChild.firstChild, row.label);
            return tr;
          }
        })
      )
    ),
  hostVeractSwap
);
const swapVeractRes = measure('veract (For LIS): Swap 2 rows in 1k table', 3, 20, () => {
  vRowsSwapSig.update((prev) => {
    const next = prev.slice();
    const tmp = next[1];
    next[1] = next[998];
    next[998] = tmp;
    return next;
  });
});
unmountVeractSwap();

// ---------------------------------------------------------------------------
// 6. SSR renderToString OF 1,000-ROW TABLE
// ---------------------------------------------------------------------------
const ssrRows = makeRows(ROW_COUNT);

const ssrReactRes = measure('React 19: renderToString (1,000 rows)', 3, 20, () => {
  const html = reactRenderToString(
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        ssrRows.map((r) =>
          React.createElement(
            'tr',
            { key: r.id },
            React.createElement('td', { className: 'id' }, r.id),
            React.createElement('td', { className: 'lbl' }, React.createElement('a', { href: '#' }, r.label))
          )
        )
      )
    )
  );
  if (html.length < 10000) throw new Error('React SSR output too short');
});

const ssrReactStaticRes = measure('React 19: renderToStaticMarkup (1,000 rows)', 3, 20, () => {
  const html = reactRenderToStaticMarkup(
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        ssrRows.map((r) =>
          React.createElement(
            'tr',
            { key: r.id },
            React.createElement('td', { className: 'id' }, r.id),
            React.createElement('td', { className: 'lbl' }, React.createElement('a', { href: '#' }, r.label))
          )
        )
      )
    )
  );
  if (html.length < 10000) throw new Error('React static SSR output too short');
});

const ssrVeractRes = measure('veract/ssr: renderToString (1,000 rows)', 3, 20, () => {
  const html = veractRenderToString(
    ssrH(
      'table',
      null,
      ssrH(
        'tbody',
        null,
        ssrRows.map((r) =>
          ssrH(
            'tr',
            null,
            ssrH('td', { class: 'id' }, r.id),
            ssrH('td', { class: 'lbl' }, ssrH('a', { href: '#' }, r.label))
          )
        )
      )
    )
  );
  if (html.length < 10000) throw new Error('veract SSR output too short');
});

// ---------------------------------------------------------------------------
// 7. REACTIVE DIAMOND THROUGHPUT & CONTRACT VERIFICATION SPEED
// ---------------------------------------------------------------------------
const a = signal(0);
const b = computed(() => a() * 2);
const c = computed(() => a() * 3);
const d = computed(() => b() + c());
let sink = 0;
const stopDiamond = effect(() => {
  sink = d();
});

const diamondT0 = performance.now();
for (let i = 1; i <= 100_000; i++) {
  a.set(i);
}
const diamondMs = performance.now() - diamondT0;
if (sink !== 500_000) throw new Error('Diamond invariant failed');
stopDiamond();

configureVerification({ mode: 'strict' });
const verifyReport = verifyStore({
  create: () =>
    createStore({
      name: 'Ledger',
      state: {
        balance: { initial: 1000, invariant: (v) => v >= 0 },
        reserved: { initial: 0, invariant: (v) => v >= 0 }
      },
      invariants: [
        { name: 'total-conserved', check: (s) => s.balance + s.reserved === 1000 }
      ],
      actions: {
        reserve: {
          requires: (s, amt) => amt > 0 && s.balance >= amt,
          ensures: ({ before, after, input }) =>
            after.balance === before.balance - input && after.reserved === before.reserved + input,
          run: (s, amt) => {
            s.balance.update((v) => v - amt);
            s.reserved.update((v) => v + amt);
          }
        },
        release: {
          requires: (s, amt) => amt > 0 && s.reserved >= amt,
          ensures: ({ before, after, input }) =>
            after.balance === before.balance + input && after.reserved === before.reserved - input,
          run: (s, amt) => {
            s.reserved.update((v) => v - amt);
            s.balance.update((v) => v + amt);
          }
        }
      }
    }),
  trials: 40,
  stepsPerTrial: 50,
  seed: 2026,
  generators: {
    reserve: (rng) => rng.int(1, 300),
    release: (rng) => rng.int(1, 300)
  }
});

// Print comparison table
const comparisons = [
  {
    Benchmark: 'Create 1,000 rows (h + For)',
    'React 19 (ms)': +createReactRes.median.toFixed(2),
    'veract (ms)': +createVeractHRes.median.toFixed(2),
    Speedup: `${(createReactRes.median / createVeractHRes.median).toFixed(2)}x`
  },
  {
    Benchmark: 'Create 1,000 rows (template + bindText)',
    'React 19 (ms)': +createReactRes.median.toFixed(2),
    'veract (ms)': +createVeractTmplRes.median.toFixed(2),
    Speedup: `${(createReactRes.median / createVeractTmplRes.median).toFixed(2)}x`
  },
  {
    Benchmark: '25 single-row updates vs React standard',
    'React 19 (ms)': +singleReactUnmemoRes.median.toFixed(2),
    'veract (ms)': +singleVeractRes.median.toFixed(3),
    Speedup: `${(singleReactUnmemoRes.median / singleVeractRes.median).toFixed(1)}x`
  },
  {
    Benchmark: '25 single-row updates vs React.memo',
    'React 19 (ms)': +singleReactMemoRes.median.toFixed(2),
    'veract (ms)': +singleVeractRes.median.toFixed(3),
    Speedup: `${(singleReactMemoRes.median / singleVeractRes.median).toFixed(1)}x`
  },
  {
    Benchmark: 'Partial update (every 10th row / 1k)',
    'React 19 (ms)': +partialReactRes.median.toFixed(2),
    'veract (ms)': +partialVeractRes.median.toFixed(2),
    Speedup: `${(partialReactRes.median / partialVeractRes.median).toFixed(2)}x`
  },
  {
    Benchmark: 'Swap 2 rows in 1,000-row table',
    'React 19 (ms)': +swapReactRes.median.toFixed(2),
    'veract (ms)': +swapVeractRes.median.toFixed(2),
    Speedup: `${(swapReactRes.median / swapVeractRes.median).toFixed(2)}x`
  },
  {
    Benchmark: 'SSR renderToString (1,000 rows)',
    'React 19 (ms)': +ssrReactRes.median.toFixed(2),
    'veract (ms)': +ssrVeractRes.median.toFixed(2),
    Speedup: `${(ssrReactRes.median / ssrVeractRes.median).toFixed(2)}x`
  },
  {
    Benchmark: 'SSR vs React renderToStaticMarkup (1k)',
    'React 19 (ms)': +ssrReactStaticRes.median.toFixed(2),
    'veract (ms)': +ssrVeractRes.median.toFixed(2),
    Speedup: `${(ssrReactStaticRes.median / ssrVeractRes.median).toFixed(2)}x`
  }
];

console.log('2. RUNTIME & SSR PERFORMANCE (median ms — lower is faster)');
console.table(comparisons);

console.log('3. REACTIVE GRAPH & CONTRACT VERIFIER THROUGHPUT');
console.log(
  `   • 100,000 glitch-free 4-node diamond updates: ${diamondMs.toFixed(2)} ms (${Math.round(
    100_000 / (diamondMs / 1000)
  ).toLocaleString()} updates/sec)`
);
console.log(
  `   • verifyStore (40 trials × 50 steps = 2,000 steps, ${verifyReport.actionsExecuted} executed, ${verifyReport.preconditionsGuarded} guarded): ${verifyReport.durationMs.toFixed(2)} ms | passed=${verifyReport.passed}\n`
);
