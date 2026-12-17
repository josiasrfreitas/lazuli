import { AssistantError } from "./failure.js";

export const maxBytes = 8_388_608,
  lifetime = 7_200_000;
// At most 16 private working copies (128 MiB of serialized state). A replica
// refuses a new request at capacity instead of evicting an in-flight turn.
const capacity = 16;
type Entry<Value> = { value: Value; expires: number };
export class WorkingCopies<Value> {
  private readonly entries = new Map<string, Entry<Value>>();
  get(id: string): Value | undefined {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.expires > Date.now()) return entry.value;
    this.entries.delete(id);
  }
  set(id: string, value: Value): void {
    for (const key of this.entries.keys()) this.get(key);
    if (this.entries.size >= capacity) throw new AssistantError("busy");
    this.entries.set(id, { value, expires: Date.now() + lifetime });
  }
  renew(id: string): void {
    const entry = this.entries.get(id);
    if (entry) entry.expires = Date.now() + lifetime;
  }
  delete(id: string): void {
    this.entries.delete(id);
  }
}
export function checkSize(value: object): void {
  const serialized = JSON.stringify(value, (_key, entry: object) =>
    entry instanceof Map || entry instanceof Set ? [...entry] : entry,
  );
  if (Buffer.byteLength(serialized) > maxBytes) throw new AssistantError("size");
}
