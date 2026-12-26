import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { parseRuntimeConfig, type RuntimeConfig } from './lib/configSchema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootPath = path.resolve(__dirname, '../');
const envPath = path.join(rootPath, '.env');

if (fs.existsSync(envPath)) {
    const result = dotenv.config({ path: envPath });
    if (result.error) {
        console.error('[CONFIG] Failed to load .env file:', result.error.message);
    }
}

// Fail fast on invalid or insecure configuration — never silently fall back.
export const config: RuntimeConfig = parseRuntimeConfig(process.env);
