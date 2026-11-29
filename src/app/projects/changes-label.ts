/** «1 зміна», «2 зміни», «5 змін», «21 зміна», «12 змін» — українська множина. */
export function changesLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} змін`;
  if (last === 1) return `${count} зміна`;
  if (last >= 2 && last <= 4) return `${count} зміни`;
  return `${count} змін`;
}
