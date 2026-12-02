export function createLedger(record: (amount: number) => Promise<void>) {
  let balance = 0;
  return {
    balance: () => balance,
    /** Every successfully recorded credit increases the balance by its amount. */
    async credit(amount: number) {
      await record(amount);
      balance += amount;
    },
  };
}
