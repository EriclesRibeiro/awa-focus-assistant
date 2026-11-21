import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const exePath = resolve(process.env.AWA_SMOKE_EXE ?? 'release/win-unpacked/AWA.exe');
const port = Number(process.env.AWA_SMOKE_PORT ?? '9333');
const base = `http://127.0.0.1:${port}`;
const logPath = join(process.env.APPDATA ?? '', 'awa-focus-assistant', 'logs', 'awa.log');

if (!existsSync(exePath)) {
  console.error(`smoke:app FAIL — executável não encontrado: ${exePath}`);
  process.exit(1);
}

const initialLogLines = countLines(logPath);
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
  const bar = await waitForTarget('/bar.html');
  await waitForSelector(bar, '[aria-label="Abrir configurações"]');
  await waitForSelector(bar, '[aria-label="Expandir painel"]');
  await waitForLog('window.tray.created');
  const barText = await evaluate(bar, 'document.body?.innerText ?? ""');
  if (!barText.includes('0:00') && !barText.includes(':')) {
    throw new Error('A barra não exibiu o timer.');
  }

  if (process.env.AWA_SMOKE_SHORTCUT !== '0') {
    await assertShortcutToggle(bar);
  }

  await evaluate(bar, 'document.querySelector(\'[aria-label="Expandir painel"]\')?.click()');
  await waitForSelector(bar, '#awa-expanded-panel');
  const tabs = await evaluate(bar, 'document.querySelectorAll(\'[role="tab"]\').length');
  if (tabs !== 2) {
    throw new Error(`Esperava 2 abas no painel, encontrei ${tabs}.`);
  }

  await evaluate(bar, 'document.querySelector(\'[aria-label="Abrir configurações"]\')?.click()');
  const settings = await waitForTarget('/settings.html');
  await waitForSelector(settings, 'h1');
  const settingsTitle = await evaluate(settings, 'document.querySelector("h1")?.textContent ?? ""');
  if (settingsTitle.trim() !== 'Configurações') {
    throw new Error(`Título de Settings inesperado: ${settingsTitle}`);
  }
  await evaluate(settings, 'document.querySelector(\'[role="tab"]:nth-child(2)\')?.click()');
  await waitForSelector(settings, '[aria-label="Atalho global"]');
  await evaluate(
    settings,
    'document.querySelector(\'[aria-label="Fechar configurações"]\')?.click()',
  );
  await waitForTargetGone('/settings.html');

  const second = spawn(exePath, [], {
    stdio: 'ignore',
    windowsHide: true,
  });
  const secondExit = await waitForExit(second, 10_000);
  if (!secondExit) {
    killTree(second.pid);
    throw new Error('A segunda instância não encerrou.');
  }
  await sleep(500);
  const bars = (await getTargets()).filter((target) => target.url.includes('/bar.html'));
  if (bars.length !== 1) {
    throw new Error(`Esperava uma barra após a segunda instância, vi ${bars.length}.`);
  }
  const secondInstanceLog = await waitForLog('window.second_instance');
  if (!secondInstanceLog) {
    throw new Error('A primeira instância não registrou window.second_instance.');
  }

  await sendBrowserClose();
  const exited = await waitForExit(app, 10_000);
  if (!exited) {
    throw new Error('O app não encerrou após Browser.close.');
  }
  exiting = true;
  const shutdownLog = await waitForLog('window.shutdown.completed');
  if (!shutdownLog) {
    throw new Error('O shutdown coordenado não registrou window.shutdown.completed.');
  }

  console.log(
    'smoke:app OK — barra, bandeja, atalho, painel, Settings, instância única e shutdown',
  );
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`smoke:app FAIL — ${message}`);
  if (stderr.length > 0) {
    console.error(stderr.join('').trim());
  }
  process.exitCode = 1;
} finally {
  if (app && !exiting && app.exitCode === null) {
    killTree(app.pid);
  }
}

async function getTargets() {
  const response = await fetch(`${base}/json/list`);
  if (!response.ok) {
    throw new Error(`CDP list falhou: ${response.status}`);
  }
  return response.json();
}

async function waitForCdp(timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (app?.exitCode !== null) {
      throw new Error('O app encerrou antes de expor o CDP.');
    }
    try {
      const response = await fetch(`${base}/json/version`);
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

async function waitForTarget(fragment, timeoutMs = 10_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const target = (await getTargets()).find((item) => item.url.includes(fragment));
    if (target) {
      return target;
    }
    await sleep(200);
  }
  throw new Error(`Janela não encontrada: ${fragment}`);
}

async function waitForTargetGone(fragment, timeoutMs = 5_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const target = (await getTargets()).find((item) => item.url.includes(fragment));
    if (!target) {
      return;
    }
    await sleep(200);
  }
  throw new Error(`Janela não fechou: ${fragment}`);
}

async function waitForSelector(target, selector, timeoutMs = 10_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = await evaluate(
      target,
      `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
    );
    if (found) {
      return;
    }
    await sleep(200);
  }
  throw new Error(`Seletor não encontrado: ${selector}`);
}

async function waitForVisibility(target, expected, timeoutMs = 5_000) {
  const started = Date.now();
  let visibility = '';
  while (Date.now() - started < timeoutMs) {
    visibility = await evaluate(target, 'document.visibilityState');
    if (visibility === expected) {
      return;
    }
    await sleep(200);
  }
  throw new Error(`Visibilidade esperada ${expected}, obtida ${visibility || 'desconhecida'}.`);
}

async function assertShortcutToggle(bar) {
  if (process.platform !== 'win32') {
    return;
  }
  sendShortcut();
  await waitForVisibility(bar, 'hidden');
  sendShortcut();
  await waitForVisibility(bar, 'visible');
}

function sendShortcut() {
  const command =
    "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^%a')";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', command], {
    stdio: 'ignore',
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error('Não foi possível enviar o atalho global via SendKeys.');
  }
}

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolvePromise, reject) => {
    socket.onopen = resolvePromise;
    socket.onerror = () => reject(new Error('WebSocket do CDP falhou.'));
  });

  try {
    const message = await new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout ao avaliar no CDP.')), 5_000);
      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.id === 1) {
          clearTimeout(timer);
          resolvePromise(data);
        }
      };
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            expression,
            returnByValue: true,
            awaitPromise: true,
          },
        }),
      );
    });

    if (message.error) {
      throw new Error(JSON.stringify(message.error));
    }
    if (message.result?.exceptionDetails) {
      throw new Error(JSON.stringify(message.result.exceptionDetails));
    }
    return message.result?.result?.value;
  } finally {
    socket.close();
  }
}

async function sendBrowserClose() {
  const version = await (await fetch(`${base}/json/version`)).json();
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

function countLines(path) {
  if (!existsSync(path)) {
    return 0;
  }
  return readFileSync(path, 'utf8').split(/\r?\n/).length;
}

function readNewLogLines(fromLine) {
  if (!existsSync(logPath)) {
    return [];
  }
  return readFileSync(logPath, 'utf8')
    .split(/\r?\n/)
    .slice(Math.max(0, fromLine - 1));
}

async function waitForLog(text, timeoutMs = 5_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (readNewLogLines(initialLogLines).some((line) => line.includes(text))) {
      return true;
    }
    await sleep(200);
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}
