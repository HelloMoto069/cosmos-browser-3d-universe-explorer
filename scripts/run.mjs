// Runs a script that imports engine code, using Vite to resolve the TypeScript modules.
import { runnerImport } from 'vite';
await runnerImport(process.argv[2]);
