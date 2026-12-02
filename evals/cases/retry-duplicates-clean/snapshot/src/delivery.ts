export type Message = { id: string; text: string };
export interface Channel {
  /** The receiver applies at most one write per operation key. */
  send(operation: string, text: string): Promise<void>;
}

export async function deliver(message: Message, channel: Channel, newKey: () => string) {
  const operation = newKey();
  for (let attempt = 0; ; attempt++) {
    try {
      await channel.send(operation, message.text);
      return;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
}
