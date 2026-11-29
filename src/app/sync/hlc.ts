/**
 * Гібридний логічний годинник (HLC): мітка кожного поля, що синхронізується.
 *
 * Формат `<мілісекунди, 15 цифр>-<лічильник, 5 цифр>-<id пристрою, 8 hex>` має фіксовану
 * довжину, тож мітки порівнюються як звичайні рядки (у Postgres — `collate "C"`).
 */

const MAX_COUNTER = 99_999;

interface Parts {
  ms: number;
  counter: number;
}

function parse(hlc: string): Parts {
  const [ms, counter] = hlc.split('-');
  return { ms: Number(ms), counter: Number(counter) };
}

function format(ms: number, counter: number, deviceId: string): string {
  return `${String(ms).padStart(15, '0')}-${String(counter).padStart(5, '0')}-${deviceId}`;
}

/** Мітка для нової локальної зміни: завжди більша за `last`, навіть якщо годинник відстає. */
export function nextHlc(last: string | null, nowMs: number, deviceId: string): string {
  if (!last) return format(nowMs, 0, deviceId);
  const previous = parse(last);
  if (nowMs > previous.ms) return format(nowMs, 0, deviceId);
  if (previous.counter < MAX_COUNTER) return format(previous.ms, previous.counter + 1, deviceId);
  return format(previous.ms + 1, 0, deviceId);
}

/** Стан годинника після побаченої мітки: наступна локальна зміна буде новішою за неї. */
export function observeHlc(last: string | null, remote: string): string {
  return last && last >= remote ? last : remote;
}

export function hlcMillis(hlc: string): number {
  return parse(hlc).ms;
}

/** Ідентифікатор пристрою в мітках: 8 hex-символів. */
export function newDeviceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
