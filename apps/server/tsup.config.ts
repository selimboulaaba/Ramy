import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  clean: true,
  splitting: false,
  // bundle the shared rules engine (TypeScript source) into the server build
  noExternal: ['@ramy/engine'],
  external: ['@electric-sql/pglite'],
});
