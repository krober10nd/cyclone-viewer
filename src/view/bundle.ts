/**
 * Puts modules of this project into one script that any browser can run, without a package to do it.
 *
 * It knows the forms of import and export that this project uses, each at the start of a line, and stops
 * at any other.
 */
import { stripTypeScriptTypes } from 'node:module';
import { posix } from 'node:path';

/** A script that defines $module(path). Nothing runs until that is called. */
export function bundle(entries: readonly string[], read: (path: string) => string): string {
  const done = new Map<string, string>();
  const visit = (path: string): void => {
    if (done.has(path)) return;
    done.set(path, '');
    const names: string[] = [];
    const at = (from: string): string => {
      const target = posix.join(posix.dirname(path), from);
      visit(target);
      return `$module(${JSON.stringify(target)})`;
    };
    const list = (text: string): { from: string; to: string }[] =>
      text.split(',').map((t) => t.trim()).filter(Boolean).map((t) => {
        const [from, to] = t.split(/\s+as\s+/);
        return { from: from!, to: to ?? from! };
      });
    const code = quietly(() => stripTypeScriptTypes(read(path)))
      .replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?/gm, (_, what: string, from: string) =>
        list(what).length === 0 ? '' : `const { ${list(what).map((n) => (n.from === n.to ? n.from : `${n.from}: ${n.to}`)).join(', ')} } = ${at(from)};`)
      .replace(/^export\s*\*\s*from\s*'([^']+)';?/gm, (_, from: string) => `Object.assign($out, ${at(from)});`)
      .replace(/^export\s*\{([^}]*)\}\s*from\s*'([^']+)';?/gm, (_, what: string, from: string) =>
        list(what).map((n) => `$out.${n.to} = ${at(from)}.${n.from};`).join(' '))
      .replace(/^export\s+((?:async\s+)?function\*?|const|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kind: string, name: string) => {
        names.push(name);
        return `${kind} ${name}`;
      });
    const left = /^(?:import|export)\b.*$/m.exec(code);
    if (left) throw new SyntaxError(`${path}: cannot put this into one script: ${left[0]}`);
    done.set(path, `$code[${JSON.stringify(path)}] = ($out) => {\n${code}\n${names.map((n) => `$out.${n} = ${n};`).join(' ')}\n};`);
  };
  entries.forEach(visit);
  return [
    "'use strict';",
    'const $code = {}, $made = {};',
    'function $module(path) { if (!$made[path]) $code[path]($made[path] = {}); return $made[path]; }',
    ...done.values(),
  ].join('\n');
}

/** Node prints a warning that this function of its own is new. */
function quietly<T>(work: () => T): T {
  const { emitWarning } = process;
  process.emitWarning = () => undefined;
  try {
    return work();
  } finally {
    process.emitWarning = emitWarning;
  }
}
