import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Node --test ESM loader hook so TypeScript files using nodenext ".js" or
 * extensionless relative specifiers can execute directly under Node 24 type stripping.
 */
export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
        if (specifier.endsWith('.js')) {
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
        if (!/\.[cm]?[jt]s$|\.json$/i.test(specifier)) {
            const candidateUrl = new URL(`${specifier}.ts`, context.parentURL);
            if (existsSync(fileURLToPath(candidateUrl))) {
                return nextResolve(pathToFileURL(fileURLToPath(candidateUrl)).href, context);
            }
        }
    }
    return nextResolve(specifier, context);
}
