export function applyState<T extends { revision: number }>(current: T | null, next: T): T {
  return current === null || next.revision > current.revision ? next : current;
}
