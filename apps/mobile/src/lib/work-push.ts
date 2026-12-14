export function registerWorkPush(_userId: string, _openActions: () => void): () => void {
  return () => {};
}

export async function unregisterWorkPush(_userId: string): Promise<void> {}
