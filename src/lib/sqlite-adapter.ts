/**
 * Prisma's better-sqlite3 adapter has one connection, and only `startTransaction` waits its
 * turn for it. A plain query made while a transaction is open runs inside that transaction,
 * and is silently undone if it rolls back. This makes plain queries wait too.
 *
 * Only development and tests use SQLite; Postgres gives each transaction its own connection.
 */
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

type Adapter = Awaited<ReturnType<PrismaBetterSqlite3["connect"]>>;

/** First come, first served. Resolves to the function that lets the next one in. */
export function createLock(): () => Promise<() => void> {
  let tail = Promise.resolve();
  return async () => {
    let release!: () => void;
    const ahead = tail;
    tail = new Promise<void>((resolve) => (release = resolve));
    await ahead;
    return release;
  };
}

/**
 * Queries inside a transaction go through the transaction object, not the adapter, so they
 * never wait on their own lock. Code inside `$transaction` must use `tx`: the outer client
 * would wait for the transaction to end, and the transaction would time out.
 */
function isolate(adapter: Adapter): Adapter {
  const lock = createLock();
  const inTurn =
    <Args extends unknown[], Result>(run: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      const release = await lock();
      try {
        return await run.apply(adapter, args);
      } finally {
        release();
      }
    };

  const startTransaction = adapter.startTransaction.bind(adapter);
  adapter.queryRaw = inTurn(adapter.queryRaw);
  adapter.executeRaw = inTurn(adapter.executeRaw);
  adapter.executeScript = inTurn(adapter.executeScript);
  adapter.startTransaction = async (...args) => {
    const release = await lock();
    try {
      const transaction = await startTransaction(...args);
      const commit = transaction.commit.bind(transaction);
      const rollback = transaction.rollback.bind(transaction);
      transaction.commit = () => commit().finally(release);
      transaction.rollback = () => rollback().finally(release);
      return transaction;
    } catch (error) {
      release();
      throw error;
    }
  };
  return adapter;
}

export class IsolatedBetterSqlite3 extends PrismaBetterSqlite3 {
  override async connect(): Promise<Adapter> {
    return isolate(await super.connect());
  }
}
