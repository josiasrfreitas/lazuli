/** What a field for a count keeps: "1,2" stays as written to be refused, and is never read as 12. */
export const countText = (text: string): string => text.replaceAll(/[^\d.,-]/gu, "");
export const isWhole = (text: string): boolean => /^\d+$/u.test(text);
