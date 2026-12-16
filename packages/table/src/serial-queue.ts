/**
 * Runs one task at a time, in order, so an `await` inside one input never lets another in.
 */
export class SerialQueue {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(task);
    // The caller gets the failure through `result`; the queue only waits for the task to be over.
    this.#tail = result.catch(() => {});
    return result;
  }
}
