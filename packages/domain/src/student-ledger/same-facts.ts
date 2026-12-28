type Fact = object | string | number | boolean | null | undefined;

/** Equal in content; the order of the keys and an absent value never make a difference. */
export function sameFacts(one: Fact, other: Fact): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null)
    return false;
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  const left = new Map<string, Fact>(Object.entries(one));
  const right = new Map<string, Fact>(Object.entries(other));
  return [...new Set([...left.keys(), ...right.keys()])].every((key) =>
    sameFacts(left.get(key), right.get(key)),
  );
}
