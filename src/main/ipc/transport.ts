export interface FramePort {
  url: string;
  routingId?: number;
}

export interface WebContentsPort {
  id: number;
  mainFrame: FramePort | null;
  isDestroyed(): boolean;
  send(channel: string, payload: unknown): void;
}

export interface IpcInvokeEvent {
  sender: WebContentsPort;
  senderFrame: FramePort | null;
}

export type IpcInvokeHandler = (event: IpcInvokeEvent, payload: unknown) => Promise<unknown>;

export interface IpcTransport {
  register(channel: string, handler: IpcInvokeHandler): void;
}
