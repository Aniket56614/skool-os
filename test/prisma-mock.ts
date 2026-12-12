import { vi, type Mock } from "vitest";

type ModelMock = Record<string, Mock>;

/**
 * An in-memory stand-in for the Prisma client. Every `prisma.<model>.<method>`
 * is a lazily-created `vi.fn()` that resolves to undefined (`[]` for findMany)
 * unless a test sets a return value. `$transaction` runs callbacks against the same mock (so
 * `tx.x` and `prisma.x` are the same spies) and awaits arrays of operations.
 */
export function createPrismaMock() {
  const models = new Map<string, ModelMock>();

  const model = (name: string): ModelMock => {
    let m = models.get(name);
    if (!m) {
      const fns: ModelMock = {};
      m = new Proxy(fns, {
        get(target, method: string) {
          // findMany never resolves to undefined in Prisma, so default it to no rows.
          target[method] ??= vi.fn().mockResolvedValue(method === "findMany" ? [] : undefined);
          return target[method];
        },
      });
      models.set(name, m);
    }
    return m;
  };

  const $transaction = vi.fn(async (arg: unknown) => {
    if (typeof arg === "function") return arg(client);
    return Promise.all(arg as Promise<unknown>[]);
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "$transaction") return $transaction;
        if (typeof prop !== "string" || prop === "then") return undefined;
        return model(prop);
      },
    }
  );

  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    prisma: client as any,
    /** Forgets every configured return value and recorded call. */
    reset() {
      models.clear();
      $transaction.mockClear();
    },
  };
}
