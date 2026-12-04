// The README's screenshots (readme.spec.ts): the browser tests' server and phone, aimed at this folder.
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import base from '../../playwright.config';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  ...base,
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  ...(base.webServer && !Array.isArray(base.webServer) ? { webServer: { ...base.webServer, cwd: root } } : {}),
});
