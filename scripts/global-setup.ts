import { rm } from 'node:fs/promises';
import { backendLogDirectory } from './carta-backend';

// Start each run with empty per-worker backend logs.
export default async function globalSetup() {
    await rm(backendLogDirectory, { recursive: true, force: true });
}
