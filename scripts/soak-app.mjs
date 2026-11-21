import { existsSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const exePath = resolve(process.env.AWA_SOAK_EXE ?? 'release/win-unpacked/AWA.exe');
const minutes = readNumber('AWA_SOAK_MINUTES', 24 * 60, 0.01);
const intervalMs = readNumber('AWA_SOAK_INTERVAL_MS', 60_000, 1_000);
const warmupMs = readNumber('AWA_SOAK_WARMUP_MS', 60_000, 0);
const maxMemoryMb = readNumber('AWA_SOAK_MAX_MEMORY_MB', 250, 1);
const maxCpuPercent = readNumber('AWA_SOAK_MAX_CPU_PERCENT', 1, 0);
const port = readNumber('AWA_SOAK_PORT', 9444, 1);
const reportPath = process.env.AWA_SOAK_REPORT?.trim() || null;
const cores = Math.max(1, cpus().length);

if (!existsSync(exePath)) {
  fail(`executável não encontrado: ${exePath}`);
}
if (process.platform === 'win32' && isAwaRunning()) {
  fail('feche o AWA antes do soak para evitar a instância única.');
}

const durationMs = minutes * 60_000;
const startedAt = Date.now();
const deadline = startedAt + durationMs;
const stderr = [];
let app = null;
let exiting = false;

try {
  app = spawn(exePath, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'], {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  app.stderr?.on('data', (chunk) => {
    stderr.push(String(chunk));
  });

  await waitForCdp(15_000);
  const warmupEnd = Math.min(Date.now() + warmupMs, deadline);
  await sleep(Math.max(0, warmupEnd - Date.now()));

  const baselineAt = Date.now();
  const baseline = sampleProcesses();
  const samples = [baseline];
  while (Date.now() < deadline) {
    await sleep(Math.min(intervalMs, Math.max(1, deadline - Date.now())));
    samples.push(sampleProcesses());
  }

  const last = samples[samples.length - 1] ?? baseline;
  const elapsedSeconds = Math.max(1, (Date.now() - baselineAt) / 1000);
  const maxPrivateMemoryBytes = Math.max(...samples.map((sample) => sample.privateMemory));
  const maxWorkingSetBytes = Math.max(...samples.map((sample) => sample.workingSet));
  const p95PrivateMemoryBytes = percentile95(samples.map((sample) => sample.privateMemory));
  const p95WorkingSetBytes = percentile95(samples.map((sample) => sample.workingSet));
  const cpuSeconds = Math.max(0, last.cpu - baseline.cpu);
  const avgCpuPercent = (cpuSeconds / elapsedSeconds / cores) * 100;
  const maxPrivateMemoryMb = maxPrivateMemoryBytes / (1024 * 1024);
  const maxWorkingSetMb = maxWorkingSetBytes / (1024 * 1024);
  const p95PrivateMemoryMb = p95PrivateMemoryBytes / (1024 * 1024);
  const p95WorkingSetMb = p95WorkingSetBytes / (1024 * 1024);

  const result = {
    ok: p95PrivateMemoryMb <= maxMemoryMb && avgCpuPercent <= maxCpuPercent,
    durationMinutes: round(minutes),
    intervalMs,
    warmupMs,
    cores,
    samples: samples.length,
    processes: last.count,
    maxProcesses: Math.max(...samples.map((sample) => sample.count)),
    p95PrivateMemoryMb: round(p95PrivateMemoryMb),
    maxPrivateMemoryMb: round(maxPrivateMemoryMb),
    p95WorkingSetMb: round(p95WorkingSetMb),
    maxWorkingSetMb: round(maxWorkingSetMb),
    avgCpuPercent: round(avgCpuPercent),
    budgets: {
      p95PrivateMemoryMb: maxMemoryMb,
      maxCpuPercent,
    },
  };

  console.log(JSON.stringify(result, null, 2));
  if (reportPath) {
    writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
  }

  await sendBrowserClose();
  const exited = await waitForExit(app, 10_000);
  exiting = true;
  if (!exited) {
    throw new Error('O app não encerrou após Browser.close.');
  }
  if (!result.ok) {
    process.exitCode = 1;
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`soak:app FAIL - ${message}`);
  if (stderr.length > 0) {
    console.error(stderr.join('').trim());
  }
  process.exitCode = 1;
} finally {
  if (app && !exiting && app.exitCode === null) {
    killTree(app.pid);
  }
}

function sampleProcesses() {
  const script = [
    '$p = Get-Process -Name AWA -ErrorAction SilentlyContinue',
    'if (-not $p) { Write-Output \'{"count":0,"privateMemory":0,"workingSet":0,"cpu":0}\'; exit 0 }',
    '$privateMemory = ($p | Measure-Object PrivateMemorySize64 -Sum).Sum',
    '$workingSet = ($p | Measure-Object WorkingSet64 -Sum).Sum',
    '$cpu = ($p | Measure-Object CPU -Sum).Sum',
    '[pscustomobject]@{count=$p.Count;privateMemory=$privateMemory;workingSet=$workingSet;cpu=$cpu} | ConvertTo-Json -Compress',
  ].join('; ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error('Falha ao amostrar os processos do AWA.');
  }
  const parsed = JSON.parse(result.stdout.trim() || '{}');
  if (parsed.count === 0) {
    throw new Error('O processo do AWA encerrou durante o soak.');
  }
  return {
    count: Number(parsed.count ?? 0),
    privateMemory: Number(parsed.privateMemory ?? 0),
    workingSet: Number(parsed.workingSet ?? 0),
    cpu: Number(parsed.cpu ?? 0),
  };
}

function isAwaRunning() {
  const result = spawnSync('tasklist', ['/FI', 'IMAGENAME eq AWA.exe', '/NH'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return /AWA\.exe/i.test(result.stdout ?? '');
}

async function waitForCdp(timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (app?.exitCode !== null) {
      throw new Error('O app encerrou antes de expor o CDP.');
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) {
        return;
      }
    } catch {
      // Ainda subindo.
    }
    await sleep(200);
  }
  throw new Error('CDP não ficou disponível.');
}

async function sendBrowserClose() {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolvePromise, reject) => {
    socket.onopen = resolvePromise;
    socket.onerror = () => reject(new Error('WebSocket do browser falhou.'));
  });
  socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  await sleep(500);
  socket.close();
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolvePromise) => {
    let settled = false;
    const done = (value) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolvePromise(value);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    child.once('exit', () => done(true));
    if (child.exitCode !== null) {
      done(true);
    }
  });
}

function killTree(pid) {
  if (!pid) {
    return;
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Processo já encerrado.
  }
}

function readNumber(key, fallback, min) {
  const raw = process.env[key]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function round(value) {
  return Math.round(value * 10) / 10;
}

function percentile95(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function fail(message) {
  console.error(`soak:app FAIL - ${message}`);
  process.exit(1);
}
