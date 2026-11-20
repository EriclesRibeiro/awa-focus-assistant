import { isAbsolute, join } from 'node:path';
import type { Clock } from '@shared/contracts/time';
import { FileLogSink } from '../logging/file-log-sink';
import { NodeLogFileSystem } from '../logging/log-file-system';
import { createLogPaths } from '../logging/log-paths';
import { AwaLogger } from '../logging/logger';
import { Redactor } from '../logging/redactor';
import { readInt, readLogLevel } from './env';

export interface CreateLoggerOptions {
  userDataDir: string;
  appVersion: string;
  env: NodeJS.ProcessEnv;
  clock: Clock;
  pid: number;
}

export function createAppLogger(options: CreateLoggerOptions): AwaLogger {
  const { env } = options;
  const configuredDir = env['AWA_LOG_DIR']?.trim();
  const dir = configuredDir
    ? isAbsolute(configuredDir)
      ? configuredDir
      : join(options.userDataDir, configuredDir)
    : join(options.userDataDir, 'logs');

  const maxBytes = readInt(env, 'AWA_LOG_MAX_BYTES', 5 * 1024 * 1024, 1024);
  const maxFiles = readInt(env, 'AWA_LOG_MAX_FILES', 3, 2);
  const retentionDays = readInt(env, 'AWA_LOG_RETENTION_DAYS', 7, 1);
  const queueMax = readInt(env, 'AWA_LOG_QUEUE_MAX', 10_000, 100);
  const batchBytes = readInt(env, 'AWA_LOG_BATCH_BYTES', 65_536, 1024);
  const batchIntervalMs = readInt(env, 'AWA_LOG_BATCH_INTERVAL_MS', 100, 1);
  const flushTimeoutMs = readInt(env, 'AWA_LOG_FLUSH_TIMEOUT_MS', 1000, 100);
  const maxFieldChars = readInt(env, 'AWA_LOG_MAX_FIELD_CHARS', 2048, 64);
  const maxLineBytes = readInt(env, 'AWA_LOG_MAX_LINE_BYTES', 8192, 512);
  const level = readLogLevel(env, 'AWA_LOG_LEVEL', 'info');

  const sink = new FileLogSink({
    paths: createLogPaths(dir, maxFiles),
    fs: new NodeLogFileSystem(),
    clock: options.clock,
    appVersion: options.appVersion,
    pid: options.pid,
    maxBytes,
    retentionDays,
    queueMax,
    batchBytes,
    batchIntervalMs,
    flushTimeoutMs,
  });

  const logger = AwaLogger.create({
    level,
    sink,
    redactor: new Redactor(maxFieldChars),
    clock: options.clock,
    appVersion: options.appVersion,
    pid: options.pid,
    maxLineBytes,
  });

  logger.info('log.started', {
    level,
    file: 'awa.log',
    maxBytes,
    maxFiles,
  });

  return logger;
}
