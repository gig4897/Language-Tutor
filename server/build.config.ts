/**
 * Bundles the self-hosting server (server/selfhost.ts and everything it imports) into one
 * JavaScript file, so the container image needs Node and nothing else — no node_modules.
 *
 *   pnpm exec vite build --config server/build.config.ts
 *
 * Used by the Dockerfile. The bundle expects `migrations/` beside it and the built app in
 * `../dist`, exactly like the source file it replaces.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  publicDir: false,
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'server/selfhost.ts',
    outDir: 'build/server',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: { format: 'esm', entryFileNames: 'selfhost.mjs', codeSplitting: false },
    },
  },
});
