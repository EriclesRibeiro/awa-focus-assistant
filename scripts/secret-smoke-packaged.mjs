import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const exe = join(process.cwd(), 'release', 'win-unpacked', 'AWA.exe');
const tempDir = mkdtempSync(join(tmpdir(), 'awa-secret-smoke-'));
const resultPath = join(tempDir, 'result.json');

try {
  if (!existsSync(exe)) {
    throw new Error(`executável não encontrado: ${exe}`);
  }

  const run = spawnSync(exe, [`--secret-smoke=${resultPath}`], {
    timeout: 30_000,
    windowsHide: true,
    stdio: 'ignore',
  });

  if (run.error) throw run.error;
  if (!existsSync(resultPath)) {
    throw new Error(`o app não gerou o resultado (exit=${String(run.status)})`);
  }

  const result = JSON.parse(readFileSync(resultPath, 'utf8'));
  if (!result.ok) {
    throw new Error(result.error ?? 'resultado do smoke não é ok');
  }
  if (run.status !== 0) {
    throw new Error(`exit code inesperado: ${String(run.status)}`);
  }

  console.log(`secret:smoke:packaged OK — ${result.service}/${result.account}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`secret:smoke:packaged FAILED — ${message}`);
  process.exitCode = 1;
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
