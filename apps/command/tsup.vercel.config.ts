import { defineConfig } from 'tsup';

// Self-contained Vercel function: every dependency is inlined so the function needs no node_modules
// and no TypeScript compilation on Vercel. Regenerate with `npm run build:vercel-api` after API changes.
export default defineConfig({
  entry: { index: 'server/vercel.ts' },
  format: ['esm'],
  outDir: 'api',
  outExtension: () => ({ js: '.mjs' }),
  platform: 'node',
  target: 'node20',
  splitting: false,
  clean: true,
  noExternal: [/.*/],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
