import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const distServerPath = path.resolve(process.cwd(), 'dist-server', 'server.mjs');

if (fs.existsSync(distServerPath)) {
  await import(pathToFileURL(distServerPath).href);
} else {
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const cmd = fs.existsSync(tsxBin) ? tsxBin : 'npx';
  const args = fs.existsSync(tsxBin) ? ['server.ts'] : ['tsx', 'server.ts'];
  const child = spawn(cmd, args, {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'production' },
  });
  const forwardSignal = (sig) => {
    try {
      child.kill(sig);
    } catch {
      // ignore
    }
  };
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}
