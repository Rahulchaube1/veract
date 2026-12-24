import * as vscode from 'vscode';

/**
 * Official Veract VS Code & Open VSX Extension.
 *
 * Provides:
 * 1. Real-time AI-safety diagnostics for veract TypeScript/JavaScript files:
 *    - Detects accidental React hooks (useState/useEffect/useMemo/useCallback) mixed into veract files.
 *    - Detects obvious self-mutating infinite effect loops statically before runtime.
 *    - Highlights createStore actions missing `requires` or `ensures` Rattle contracts.
 * 2. Quick-insert commands, terminal verifier/benchmark runners, and live playground launcher.
 */

const DIAGNOSTIC_SOURCE = 'veract';

function isVeractDocument(doc: vscode.TextDocument): boolean {
  const lang = doc.languageId;
  if (
    lang !== 'typescript' &&
    lang !== 'typescriptreact' &&
    lang !== 'javascript' &&
    lang !== 'javascriptreact'
  ) {
    return false;
  }
  const text = doc.getText();
  return /from\s+['"](?:veractjs|veract|@rahulchaube1\/veract|https:\/\/cdn\.jsdelivr\.net\/gh\/Rahulchaube1\/veract)/.test(
    text
  );
}

function analyzeDocument(doc: vscode.TextDocument, collection: vscode.DiagnosticCollection): void {
  const enabled = vscode.workspace
    .getConfiguration('veract')
    .get<boolean>('diagnostics.enabled', true);

  if (!enabled || !isVeractDocument(doc)) {
    collection.delete(doc.uri);
    return;
  }

  const text = doc.getText();
  const diagnostics: vscode.Diagnostic[] = [];

  // 1. Flag accidental React hook calls inside a veract file
  const reactHookRe = /\b(useState|useEffect|useMemo|useCallback|useRef)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = reactHookRe.exec(text)) !== null) {
    const start = doc.positionAt(match.index);
    const end = doc.positionAt(match.index + match[1].length);
    const suggestionMap: Record<string, string> = {
      useState: 'signal()',
      useEffect: 'effect() or createResource()',
      useMemo: 'computed()',
      useCallback: 'a plain function (veract components never re-render!)',
      useRef: 'a plain variable or ref callback'
    };
    const diag = new vscode.Diagnostic(
      new vscode.Range(start, end),
      `React hook "${match[1]}" detected in a veract file. Use ${suggestionMap[match[1]]} instead — zero Rules of Hooks and zero stale closures.`,
      vscode.DiagnosticSeverity.Warning
    );
    diag.source = DIAGNOSTIC_SOURCE;
    diag.code = 'VERACT_NO_REACT_HOOKS';
    diagnostics.push(diag);
  }

  // 2. Flag obvious unconditional self-mutating effect loops: effect(() => { ... x() ... x.set(...) })
  const effectLoopRe = /effect\s*\(\s*\(\)\s*=>\s*\{?([^}]{0,260})\}?\s*\)/g;
  while ((match = effectLoopRe.exec(text)) !== null) {
    const body = match[1] ?? '';
    const writeMatch = /\b([a-zA-Z_$][\w$]*)\.(?:set|update)\s*\(/.exec(body);
    if (writeMatch) {
      const sigName = writeMatch[1]!;
      const readsSame = new RegExp(`\\b${sigName}\\s*\\(`).test(body);
      const usesUntrack = /\buntrack\s*\(/.test(body);
      const hasGuard = /\bif\s*\(/.test(body);
      if (readsSame && !usesUntrack && !hasGuard) {
        const start = doc.positionAt(match.index);
        const end = doc.positionAt(match.index + match[0].length);
        const diag = new vscode.Diagnostic(
          new vscode.Range(start, end),
          `Potential infinite reactive loop: effect reads "${sigName}()" and unconditionally mutates "${sigName}". veract will throw InfiniteLoopError at runtime — wrap non-tracked reads in untrack() or guard the write.`,
          vscode.DiagnosticSeverity.Error
        );
        diag.source = DIAGNOSTIC_SOURCE;
        diag.code = 'VERACT_INFINITE_LOOP_RISK';
        diagnostics.push(diag);
      }
    }
  }

  // 3. Encourage Rattle-style requires/ensures contracts inside createStore actions
  const actionBlockRe = /(\b[a-zA-Z_$][\w$]*)\s*:\s*\{\s*run\s*:/g;
  while ((match = actionBlockRe.exec(text)) !== null) {
    const start = doc.positionAt(match.index);
    const end = doc.positionAt(match.index + match[1]!.length);
    const diag = new vscode.Diagnostic(
      new vscode.Range(start, end),
      `Action "${match[1]}" has no Rattle precondition (requires) or postcondition (ensures). Adding contracts enables atomic rollback & verifyStore() model checking.`,
      vscode.DiagnosticSeverity.Information
    );
    diag.source = DIAGNOSTIC_SOURCE;
    diag.code = 'VERACT_MISSING_CONTRACT';
    diagnostics.push(diag);
  }

  collection.set(doc.uri, diagnostics);
}

export function activate(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);
  context.subscriptions.push(collection);

  if (vscode.window.activeTextEditor) {
    analyzeDocument(vscode.window.activeTextEditor.document, collection);
  }

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) analyzeDocument(editor.document, collection);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      analyzeDocument(e.document, collection);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      collection.delete(doc.uri);
    })
  );

  // Command 1: Insert Verified Store template
  context.subscriptions.push(
    vscode.commands.registerCommand('veract.insertVerifiedStore', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('Open a TypeScript or JavaScript file first.');
        return;
      }
      const snippet = new vscode.SnippetString(
        `import { createStore, verifyStore } from 'veractjs';\n\n` +
          `export const create\${1:Domain}Store = () =>\n` +
          `  createStore({\n` +
          `    name: '\${1:Domain}',\n` +
          `    state: {\n` +
          `      \${2:count}: { initial: \${3:0}, invariant: (v: number) => v >= 0 }\n` +
          `    },\n` +
          `    actions: {\n` +
          `      \${4:increment}: {\n` +
          `        requires: (s, by: number) => by > 0,\n` +
          `        ensures: ({ before, after, input }) => after.\${2:count} === before.\${2:count} + input,\n` +
          `        run: (s, by: number) => s.\${2:count}.update((v) => v + by)\n` +
          `      }\n` +
          `    }\n` +
          `  });\n`
      );
      await editor.insertSnippet(snippet);
    })
  );

  // Command 2: Run Contract Verifier & Tests
  context.subscriptions.push(
    vscode.commands.registerCommand('veract.runVerifier', () => {
      const term = vscode.window.createTerminal('Veract Verifier');
      term.show();
      term.sendText('npm test');
    })
  );

  // Command 3: Run React 19 Head-to-Head Benchmarks
  context.subscriptions.push(
    vscode.commands.registerCommand('veract.runBenchmarks', () => {
      const term = vscode.window.createTerminal('Veract Benchmarks');
      term.show();
      term.sendText('npm run bench');
    })
  );

  // Command 4: Open Live Playground
  context.subscriptions.push(
    vscode.commands.registerCommand('veract.openPlayground', () => {
      vscode.env.openExternal(vscode.Uri.parse('https://veract-xi.vercel.app'));
    })
  );
}

export function deactivate(): void {}
