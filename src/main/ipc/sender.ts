import type { WindowRole } from '@shared/contracts/ipc';
import type { SecurityPolicy } from './security-policy';
import type { IpcInvokeEvent } from './transport';
import type { WindowEntry, WindowRegistry } from './window-registry';

export type SenderValidation = { ok: true; entry: WindowEntry } | { ok: false; reason: string };

export class SenderValidator {
  constructor(
    private readonly registry: WindowRegistry,
    private readonly policy: SecurityPolicy,
  ) {}

  validate(event: IpcInvokeEvent, roles: readonly WindowRole[]): SenderValidation {
    const entry = this.registry.entryOf(event.sender.id);
    if (!entry || !entry.alive) {
      return { ok: false, reason: 'unregistered' };
    }
    if (!roles.includes(entry.role)) {
      return { ok: false, reason: 'role' };
    }
    if (event.sender.isDestroyed()) {
      return { ok: false, reason: 'destroyed' };
    }

    const frame = event.senderFrame;
    const main = event.sender.mainFrame;
    if (!frame || !main) {
      return { ok: false, reason: 'frame' };
    }

    const sameFrame =
      frame === main || (frame.routingId !== undefined && frame.routingId === main.routingId);
    if (!sameFrame) {
      return { ok: false, reason: 'iframe' };
    }

    if (!this.policy.isTrustedFrame(frame.url, entry.role)) {
      return { ok: false, reason: 'url' };
    }

    return { ok: true, entry };
  }
}
