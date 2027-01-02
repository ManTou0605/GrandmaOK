import { AppError, RequestCancelledError } from '../../common/errors/app-error';
import { HashQueue } from './hash-queue';

const TIMEOUT = 1000;

/** 可由測試決定何時結束的工作。 */
function createTask() {
  let resolve!: (value: string) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<string>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { run: jest.fn(() => promise), resolve, reject };
}

/** 讓已完成的 Promise 執行後續處理。 */
const settle = () => jest.advanceTimersByTimeAsync(0);

describe('HashQueue', () => {
  let queue: HashQueue;

  beforeEach(() => {
    jest.useFakeTimers();
    queue = new HashQueue({
      maxConcurrency: 2,
      maxQueue: 2,
      queueTimeoutMs: TIMEOUT,
    });
  });

  afterEach(() => {
    // 每個測試結束時，都不得殘留名額、等候項目或計時器
    expect([queue.activeCount, queue.waitingCount]).toEqual([0, 0]);
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
  });

  function startTasks(count: number) {
    return Array.from({ length: count }, () => {
      const task = createTask();
      const result = queue.run(task.run);
      // 避免測試尚未檢查結果時出現未處理的 rejection
      result.catch(() => undefined);
      return { ...task, result };
    });
  }

  it('U16 should never exceed the concurrency limit and keep the order', async () => {
    const tasks = startTasks(4);
    expect(tasks.map((task) => task.run.mock.calls.length)).toEqual([
      1, 1, 0, 0,
    ]);

    tasks[1].resolve('1');
    await settle();
    expect(tasks.map((task) => task.run.mock.calls.length)).toEqual([
      1, 1, 1, 0,
    ]);
    expect([queue.activeCount, queue.waitingCount]).toEqual([2, 1]);

    [0, 2, 3].forEach((i) => tasks[i].resolve(String(i)));
    await expect(
      Promise.all(tasks.map((task) => task.result)),
    ).resolves.toEqual(['0', '1', '2', '3']);
  });

  it('U16 should reject with SERVER_BUSY when the queue is full', async () => {
    const tasks = startTasks(5);

    await expect(tasks[4].result).rejects.toEqual(new AppError('SERVER_BUSY'));
    expect(tasks[4].run).not.toHaveBeenCalled();

    tasks.forEach((task) => task.resolve(''));
    await settle();
  });

  it('U16 should release the slot when a task fails', async () => {
    const tasks = startTasks(3);
    tasks[0].reject(new Error('boom'));

    await expect(tasks[0].result).rejects.toThrow('boom');
    expect(tasks[2].run).toHaveBeenCalledTimes(1);

    tasks.forEach((task) => task.resolve(''));
    await settle();
  });

  it('should release the slot when a task throws synchronously', async () => {
    await expect(
      queue.run(() => {
        throw new Error('sync');
      }),
    ).rejects.toThrow('sync');
  });

  it('CR-010 should time out a waiting task and never start it', async () => {
    const tasks = startTasks(3);

    await jest.advanceTimersByTimeAsync(TIMEOUT - 1);
    expect(queue.waitingCount).toBe(1);
    await jest.advanceTimersByTimeAsync(1);

    await expect(tasks[2].result).rejects.toEqual(new AppError('SERVER_BUSY'));
    expect([queue.activeCount, queue.waitingCount]).toEqual([2, 0]);

    tasks.forEach((task) => task.resolve(''));
    await settle();
    expect(tasks[2].run).not.toHaveBeenCalled();
  });

  it('CR-010 should not start an expired task when its timer is late', async () => {
    const tasks = startTasks(3);
    // 只讓時鐘前進而不執行計時器，模擬 Event Loop 忙碌
    const now = performance.now();
    jest.spyOn(performance, 'now').mockReturnValue(now + TIMEOUT);
    tasks[0].resolve('');

    await expect(tasks[2].result).rejects.toEqual(new AppError('SERVER_BUSY'));
    expect(tasks[2].run).not.toHaveBeenCalled();

    jest.restoreAllMocks();
    tasks[1].resolve('');
    await settle();
  });

  it('CR-010 should not limit the time of a running task', async () => {
    const [task] = startTasks(1);
    await jest.advanceTimersByTimeAsync(TIMEOUT * 10);
    expect(queue.activeCount).toBe(1);

    task.resolve('done');
    await expect(task.result).resolves.toBe('done');
  });

  it('CR-010 should remove a cancelled waiting task and free its place', async () => {
    const tasks = startTasks(2);
    const controller = new AbortController();
    const removeListener = jest.spyOn(controller.signal, 'removeEventListener');
    const cancelled = createTask();
    const result = queue.run(cancelled.run, controller.signal);
    expect(queue.waitingCount).toBe(1);

    controller.abort();
    await expect(result).rejects.toBeInstanceOf(RequestCancelledError);
    expect(queue.waitingCount).toBe(0);
    expect(removeListener).toHaveBeenCalledTimes(1);

    tasks.forEach((task) => task.resolve(''));
    await settle();
    expect(cancelled.run).not.toHaveBeenCalled();
  });

  it('CR-010 should keep the slot of a cancelled running task until it ends', async () => {
    const controller = new AbortController();
    const running = createTask();
    const result = queue.run(running.run, controller.signal);
    const [other, waiting] = startTasks(2);

    controller.abort();
    await settle();
    expect([queue.activeCount, queue.waitingCount]).toEqual([2, 1]);
    expect(waiting.run).not.toHaveBeenCalled();

    running.resolve('finished');
    await expect(result).resolves.toBe('finished');
    expect(waiting.run).toHaveBeenCalledTimes(1);

    [other, waiting].forEach((task) => task.resolve(''));
    await settle();
  });

  it('CR-010 should reject an already cancelled request', async () => {
    const task = createTask();

    await expect(
      queue.run(task.run, AbortSignal.abort()),
    ).rejects.toBeInstanceOf(RequestCancelledError);
    expect(task.run).not.toHaveBeenCalled();
  });

  it('CR-010 should not release twice when cancelled after the end', async () => {
    const controller = new AbortController();
    const tasks = startTasks(2);
    const waiting = createTask();
    const result = queue.run(waiting.run, controller.signal);
    tasks[0].resolve('');
    await settle();
    waiting.resolve('ok');
    await expect(result).resolves.toBe('ok');

    controller.abort();
    await jest.advanceTimersByTimeAsync(TIMEOUT);
    expect([queue.activeCount, queue.waitingCount]).toEqual([1, 0]);

    tasks[1].resolve('');
    await settle();
  });

  it('CR-010 should stay consistent under a mixed load', async () => {
    const large = new HashQueue({
      maxConcurrency: 4,
      maxQueue: 50,
      queueTimeoutMs: 200,
    });
    let running = 0;
    let peak = 0;
    const results = Array.from({ length: 1000 }, (_, i) => {
      const controller = new AbortController();
      if (i % 3 === 0) {
        setTimeout(() => controller.abort(), i % 50);
      }
      return new Promise((resolve) => setTimeout(resolve, i)).then(() =>
        large.run(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((resolve) => setTimeout(resolve, 7 + (i % 40)));
          running -= 1;
          if (i % 5 === 0) {
            throw new Error('boom');
          }
        }, controller.signal),
      );
    });
    const settled = Promise.allSettled(results);
    await jest.advanceTimersByTimeAsync(10_000);

    const outcomes = (await settled).map((result) =>
      result.status === 'fulfilled' ? 'done' : (result.reason as Error).message,
    );
    // 每一種結果都確實發生過，且沒有任何 Promise 永久等待
    expect(new Set(outcomes)).toEqual(
      new Set(['done', 'boom', 'SERVER_BUSY', 'REQUEST_CANCELLED']),
    );
    expect(peak).toBe(4);
    expect([large.activeCount, large.waitingCount, running]).toEqual([0, 0, 0]);
  });
});
