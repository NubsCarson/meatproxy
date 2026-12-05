import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'node_modules', 'vibestack', 'dist');

function patchFile(fileName, target, replacement) {
  const filePath = path.join(distDir, fileName);
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  if (content.includes(replacement)) return;
  if (!content.includes(target)) return;
  fs.writeFileSync(filePath, content.replace(target, replacement), 'utf8');
}

// Work around upstream vibestack v0.3.5 Windows bug: persistent simulator & lsc
// workers chdir into temporary dirs and never chdir back before replying, causing
// Windows fs.rmSync(where) to fail with EPERM.
patchFile(
  'simulator.js',
  `    process.on("message", async ({ cwd, args }) => {
        let status;
        try {
            process.chdir(cwd);
            status = await answer(args);
        }
        catch (error) {
            console.error(error instanceof Error ? error.stack : String(error));
            status = 1;
        }
        say({ status });
    });`,
  `    const workerHome = process.cwd();
    process.on("message", async ({ cwd, args }) => {
        let status;
        try {
            process.chdir(cwd);
            status = await answer(args);
        }
        catch (error) {
            console.error(error instanceof Error ? error.stack : String(error));
            status = 1;
        }
        finally {
            try { process.chdir(workerHome); } catch {}
        }
        say({ status });
    });`
);

patchFile(
  'lsc-worker.js',
  `    process.on("message", async ({ cwd, args }) => {
        try {
            process.chdir(cwd);
            send({ status: await answer(args) });
        }
        catch (error) {
            console.error(\`ERROR: \${error instanceof Error ? error.message : String(error)}\`);
            sharedProjects.clear();
            genCache.clear();
            genCacheBytes = 0;
            send({ status: 1, retire: true });
        }
    });`,
  `    const workerHome = process.cwd();
    process.on("message", async ({ cwd, args }) => {
        try {
            process.chdir(cwd);
            const status = await answer(args);
            try { process.chdir(workerHome); } catch {}
            send({ status });
        }
        catch (error) {
            try { process.chdir(workerHome); } catch {}
            console.error(\`ERROR: \${error instanceof Error ? error.message : String(error)}\`);
            sharedProjects.clear();
            genCache.clear();
            genCacheBytes = 0;
            send({ status: 1, retire: true });
        }
    });`
);
