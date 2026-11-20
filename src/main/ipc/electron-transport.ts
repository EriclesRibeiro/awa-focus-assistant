import type { IpcMain } from 'electron';
import type { IpcInvokeEvent, IpcInvokeHandler, IpcTransport, WebContentsPort } from './transport';

type IpcMainLike = Pick<IpcMain, 'handle'>;

export class ElectronIpcTransport implements IpcTransport {
  constructor(private readonly ipcMain: IpcMainLike) {}

  register(channel: string, handler: IpcInvokeHandler): void {
    this.ipcMain.handle(channel, (event, payload: unknown) => {
      const sender = event.sender;
      const senderPort: WebContentsPort = {
        id: sender.id,
        mainFrame: {
          url: sender.mainFrame.url,
          routingId: sender.mainFrame.routingId,
        },
        isDestroyed: () => sender.isDestroyed(),
        send: (name, value) => {
          if (!sender.isDestroyed()) {
            sender.send(name, value);
          }
        },
      };
      const senderFrame = event.senderFrame
        ? {
            url: event.senderFrame.url,
            routingId: event.senderFrame.routingId,
          }
        : null;
      const invokeEvent: IpcInvokeEvent = {
        sender: senderPort,
        senderFrame,
      };
      return handler(invokeEvent, payload);
    });
  }
}
