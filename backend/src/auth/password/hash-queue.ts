import { AppError, RequestCancelledError } from '../../common/errors/app-error';

export interface HashQueueOptions {
  maxConcurrency: number;
  maxQueue: number;
  queueTimeoutMs: number;
}

interface Waiter {
  deadline: number;
  start: () => void;
  fail: (error: Error) => void;
}

/**
 * 限制同時執行與等候的雜湊數量（CR-010）。
 *
 * - 等候已滿或等候逾時：SERVER_BUSY，工作不會開始。
 * - 等候期間取消：RequestCancelledError，立即離開佇列，工作不會開始。
 * - 已開始的工作無法中斷，取消時仍占用名額，直到實際結束（成功或失敗）才釋放。
 */
export class HashQueue {
  private active = 0;
  // Set 依加入順序排列，離開佇列時不需要搜尋
  private readonly waiting = new Set<Waiter>();

  constructor(private readonly options: HashQueueOptions) {}

  get activeCount(): number {
    return this.active;
  }

  get waitingCount(): number {
    return this.waiting.size;
  }

  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new RequestCancelledError());
    }
    if (this.active < this.options.maxConcurrency) {
      return this.execute(task);
    }
    if (this.waiting.size >= this.options.maxQueue) {
      return Promise.reject(new AppError('SERVER_BUSY'));
    }
    return this.enqueue(task, signal);
  }

  private enqueue<T>(
    task: () => Promise<T>,
    signal: AbortSignal | undefined,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const { queueTimeoutMs } = this.options;
      const leave = () => {
        this.waiting.delete(waiter);
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      const waiter: Waiter = {
        deadline: performance.now() + queueTimeoutMs,
        start: () => {
          leave();
          this.execute(task).then(resolve, reject);
        },
        fail: (error) => {
          leave();
          reject(error);
        },
      };
      const onAbort = () => waiter.fail(new RequestCancelledError());
      const timer = setTimeout(
        () => waiter.fail(new AppError('SERVER_BUSY')),
        queueTimeoutMs,
      );
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiting.add(waiter);
    });
  }

  private async execute<T>(task: () => Promise<T>): Promise<T> {
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.startNext();
    }
  }

  private startNext(): void {
    for (const waiter of this.waiting) {
      // Event Loop 忙碌時計時器可能延遲，因此開始前再確認一次期限
      if (performance.now() < waiter.deadline) {
        waiter.start();
        return;
      }
      waiter.fail(new AppError('SERVER_BUSY'));
    }
  }
}
