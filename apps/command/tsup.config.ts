import { defineConfig } from 'tsup';

// Production server bundle. Workspace packages (@coalguard/*) ship as TypeScript source, so they are
// bundled in; real npm dependencies stay external and come from node_modules.
export default defineConfig({
  entry: ['server/prod.ts'],
  format: ['esm'],
  outDir: 'dist-server',
  platform: 'node',
  target: 'node20',
  splitting: false,
  clean: true,
  noExternal: [/^@coalguard\//],
});
