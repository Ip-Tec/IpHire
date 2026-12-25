// Lets Node's built-in test runner load the app's TypeScript route files directly.
// The database and the signed-in session are replaced with in-memory stand-ins,
// so tests never open a network or database connection.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const here = (file) => pathToFileURL(path.join(root, 'tests/support', file)).href;
const databaseModule = path.join(root, 'src/lib/tidb');

function sourceFile(base) {
  return [base, `${base}.ts`, `${base}.tsx`].find((f) => /\.tsx?$/.test(f) && existsSync(f));
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next-auth') return { url: here('fake-session.mjs'), shortCircuit: true };
    if (specifier === 'next-auth/providers/credentials' && !context.parentURL?.endsWith('credentials-provider.mjs')) return { url: here('credentials-provider.mjs'), shortCircuit: true };
    if (specifier === 'next/server') return nextResolve('next/server.js', context);

    let base;
    if (specifier.startsWith('@/')) {
      base = path.join(root, 'src', specifier.slice(2));
    } else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base === databaseModule) return { url: here('fake-db.mjs'), shortCircuit: true };

    const file = base && sourceFile(base);
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('file:') || !/\.tsx?$/.test(url)) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
