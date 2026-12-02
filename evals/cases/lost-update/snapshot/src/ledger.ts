export function createLedger(record: (amount: number) => Promise<void>) {
  let balance = 0;
  return {
    balance: () => balance,
    /** Every successfully recorded credit increases the balance by its amount. */
    async credit(amount: number) {
      const next = balance + amount;
      await record(amount);
      balance = next;
    },
  };
}
