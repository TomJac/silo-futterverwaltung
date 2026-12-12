// Baut den Server in eine einzelne Datei (dist/server.mjs). Nutzt esbuild aus web/node_modules.
import { build } from '../web/node_modules/esbuild/lib/main.js'
await build({ entryPoints: ['index.ts'], bundle: true, platform: 'node', target: 'node20', format: 'esm', outfile: 'dist/server.mjs', logLevel: 'info' })
