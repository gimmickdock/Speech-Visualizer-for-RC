export function createMiroOperationQueue() {
  const posts: (() => Promise<void>)[] = [];
  const edits: (() => Promise<void>)[] = [];
  let running = false;

  async function drain() {
    if (running) return;
    running = true;
    try {
      let operation = posts.shift() ?? edits.shift();
      while (operation) {
        await operation();
        operation = posts.shift() ?? edits.shift();
      }
    } finally {
      running = false;
    }
  }

  return function enqueue<T>(operation: () => Promise<T>, priority = true): Promise<T> {
    return new Promise((resolve, reject) => {
      (priority ? posts : edits).push(async () => {
        try { resolve(await operation()); }
        catch (error) { reject(error); }
      });
      void drain();
    });
  };
}

// Keep each frame's tracking state ordered without blocking other speeches.
export function createPanelQueues() {
  const queues = new Map<string, ReturnType<typeof createMiroOperationQueue>>();
  return (key: string) => {
    let queue = queues.get(key);
    if (!queue) {
      queue = createMiroOperationQueue();
      queues.set(key, queue);
    }
    return queue;
  };
}
