import type { Logger } from '@shared/contracts/logging';

export interface ShutdownStep {
  name: string;
  run(): void | Promise<void>;
}

export interface ShutdownCoordinatorOptions {
  steps: readonly ShutdownStep[];
  timeoutMs: number;
  logger: Logger;
  clock: { nowMonoMs(): number };
}

export interface ShutdownResult {
  durationMs: number;
  timedOut: boolean;
  failures: string[];
}

export class ShutdownCoordinator {
  private promise: Promise<ShutdownResult> | null = null;

  constructor(private readonly options: ShutdownCoordinatorOptions) {}

  run(): Promise<ShutdownResult> {
    this.promise ??= this.execute();
    return this.promise;
  }

  private async execute(): Promise<ShutdownResult> {
    const startedAt = this.options.clock.nowMonoMs();
    const failures: string[] = [];
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve('timeout');
      }, this.options.timeoutMs);
      timer.unref?.();
    });

    const sequence = (async (): Promise<'completed'> => {
      for (const step of this.options.steps) {
        try {
          await step.run();
        } catch (error) {
          failures.push(step.name);
          this.options.logger.error('window.shutdown.step.failed', {
            step: step.name,
            errorName: error instanceof Error ? error.name : 'Unknown',
          });
        }
      }
      return 'completed';
    })();

    const winner = await Promise.race([sequence, timeout]);
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (winner === 'timeout') {
      timedOut = true;
    }

    const result: ShutdownResult = {
      durationMs: this.options.clock.nowMonoMs() - startedAt,
      timedOut,
      failures,
    };
    return result;
  }
}
