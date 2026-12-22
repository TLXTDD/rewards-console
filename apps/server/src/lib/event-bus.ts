type Listener = () => void

/**
 * 以运行 id 为键的轻量进程内发布/订阅。
 * 运行详情每次收到通知都会重新读取数据库，所以事件不携带可能过期的快照；
 * 重连的 SSE 客户端拿到的始终是已持久化的事实。
 */
export class RunEventBus {
  private readonly listeners = new Map<string, Set<Listener>>()

  subscribe(runId: string, listener: Listener): () => void {
    let set = this.listeners.get(runId)
    if (!set) {
      set = new Set()
      this.listeners.set(runId, set)
    }
    set.add(listener)
    return () => {
      const current = this.listeners.get(runId)
      if (!current) return
      current.delete(listener)
      if (current.size === 0) this.listeners.delete(runId)
    }
  }

  emit(runId: string): void {
    const set = this.listeners.get(runId)
    if (!set) return
    for (const listener of [...set]) {
      try {
        listener()
      } catch {
    // 单个订阅者出错绝不能影响运行本身。
      }
    }
  }

  listenerCount(runId: string): number {
    return this.listeners.get(runId)?.size ?? 0
  }

  clear(): void {
    this.listeners.clear()
  }
}
