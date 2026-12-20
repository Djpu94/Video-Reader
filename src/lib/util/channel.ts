/** Cola asíncrona: lo que se `push`ea desde callbacks se consume con `for await`. */
export function channel<T>() {
  const items: T[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  let failure: unknown;
  const notify = () => {
    wake?.();
    wake = undefined;
  };
  return {
    push(item: T) {
      if (closed) return;
      items.push(item);
      notify();
    },
    close(error?: unknown) {
      closed = true;
      failure = error;
      notify();
    },
    async *[Symbol.asyncIterator](): AsyncGenerator<T> {
      for (;;) {
        while (items.length) yield items.shift() as T;
        if (closed) {
          if (failure !== undefined) throw failure;
          return;
        }
        await new Promise<void>((r) => {
          wake = r;
        });
      }
    },
  };
}
