// Lets a tool load render modules that import JSON the Vite way (`import master from '…/master.json'`, no import
// attribute): Node needs `with { type: 'json' }`, so this resolve hook adds it to every `.json` specifier. Register it
// before the first dynamic import of such a module (static imports are resolved before any code runs).
import { registerHooks } from 'node:module';

export function allowJsonImports(): void {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (!specifier.endsWith('.json')) return nextResolve(specifier, context);
      const importAttributes = { ...context.importAttributes, type: 'json' };
      return { ...nextResolve(specifier, { ...context, importAttributes }), importAttributes };
    },
  });
}
