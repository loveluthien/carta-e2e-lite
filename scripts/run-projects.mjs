import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultWorkers } from './test-projects.mjs';

// Runs every test group in one Playwright run. Each worker has its own
// backend (fixtures.ts), so the groups no longer need to run one after another.
const require = createRequire(import.meta.url);
const projectRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
);
const args = process.argv.slice(2);
const hasWorkers = args.some(
    (a) =>
        a === '--workers' ||
        a.startsWith('--workers=') ||
        a === '-j' ||
        a.startsWith('-j'),
);
const child = spawn(
    process.execPath,
    [
        require.resolve('@playwright/test/cli'),
        'test',
        ...(hasWorkers ? [] : ['--workers', String(defaultWorkers)]),
        ...args,
    ],
    {
        cwd: projectRoot,
        env: { PLAYWRIGHT_HTML_OPEN: 'never', ...process.env },
        stdio: 'inherit',
    },
);
for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => child.kill(signal));
child.on('close', (code, signal) => {
    process.exitCode = signal ? (signal === 'SIGINT' ? 130 : 143) : (code ?? 1);
});
