const DAY_MS = 86_400_000;

function daysBetween(from: string, through: string): number {
  return Math.round((Date.parse(through) - Date.parse(from)) / DAY_MS);
}

export function departureDayLabel(today: string, departure: string): string {
  const days = daysBetween(today, departure);
  if (days === 0) return "Hoje";
  if (days === 1) return "Daqui a 1 dia";
  if (days > 1) return `Daqui a ${days} dias`;
  return `Há ${-days} ${days === -1 ? "dia" : "dias"}`;
}
