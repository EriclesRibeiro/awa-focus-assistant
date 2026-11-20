import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileLogSink } from '@main/logging/file-log-sink';
import { NodeLogFileSystem } from '@main/logging/log-file-system';
import { createLogPaths } from '@main/logging/log-paths';
import { AwaLogger } from '@main/logging/logger';
import { Redactor } from '@main/logging/redactor';
import { FakeClock } from '../focus/helpers/fake-clock';

const PAT = 'awa-test-pat-abcdef0123456789';
const dirs: string[] = [];

async function setup(): Promise<{ dir: string; logger: AwaLogger }> {
  const dir = await mkdtemp(join(tmpdir(), 'awa-log-privacy-'));
  dirs.push(dir);
  const clock = new FakeClock();
  const sink = new FileLogSink({
    paths: createLogPaths(dir),
    fs: new NodeLogFileSystem(),
    clock,
    appVersion: '0.1.0',
    pid: 7,
  });
  const logger = AwaLogger.create({
    level: 'debug',
    sink,
    redactor: new Redactor(),
    clock,
    appVersion: '0.1.0',
    pid: 7,
  });
  return { dir, logger };
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('log privacy', () => {
  it('never writes the PAT, work item content, headers or stack traces', async () => {
    const { dir, logger } = await setup();
    logger.registerSecret(PAT);

    logger.info('ado.request', {
      pat: PAT,
      authorization: 'Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==',
      note: `using ${PAT}`,
    });
    logger.info('ado.workitem', {
      title: 'CONFIDENCIAL',
      description: '<b>secret</b>',
      acceptance_criteria: 'secret',
      body: 'secret',
      responseBody: 'secret',
      workItemId: 123,
      state: 'Active',
    });
    logger.error('ado.failure', {
      errorName: 'Error',
      errorMessage: `failed with ${PAT}`,
      stack: 'Error: failed',
      errorCode: 'ADO_TIMEOUT',
    });

    await logger.close();

    const content = await readFile(join(dir, 'awa.log'), 'utf8');
    for (const forbidden of [
      PAT,
      'CONFIDENCIAL',
      '<b>',
      'acceptance',
      'description',
      'responseBody',
      'Basic QWxh',
      'Error: failed',
    ]) {
      expect(content.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }

    const records = content
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as { event: string; fields: Record<string, unknown> });

    expect(records.map((record) => record.event)).toEqual(
      expect.arrayContaining(['ado.request', 'ado.workitem', 'ado.failure']),
    );
    expect(records.find((record) => record.event === 'ado.workitem')?.fields).toMatchObject({
      workItemId: 123,
      state: 'Active',
    });
  });
});
