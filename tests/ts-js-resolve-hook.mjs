import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Node --test ESM loader hook so TypeScript files using nodenext ".js" relative
 * specifiers (required by tsc) can execute directly under Node 24 type stripping.
 */
export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.startsWith('file:')) {
        try {
            return await nextResolve(specifier, context);
        } catch (err) {
            const candidateUrl = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL);
            if (existsSync(fileURLToPath(candidateUrl))) {
                return nextResolve(pathToFileURL(fileURLToPath(candidateUrl)).href, context);
            }
            throw err;
        }
    }
    return nextResolve(specifier, context);
}
