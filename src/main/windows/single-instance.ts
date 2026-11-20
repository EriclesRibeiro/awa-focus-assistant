export interface SingleInstanceApp {
  requestSingleInstanceLock(): boolean;
  quit(): void;
}

export function acquireSingleInstance(app: SingleInstanceApp): boolean {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return false;
  }
  return true;
}
