import { toLocalDateKey } from "../../database/dates";

/**
 * Milissegundos até a próxima meia-noite local. Usa o construtor local de
 * `Date`, então acompanha mudanças de horário de verão (o dia pode ter 23h
 * ou 25h) e a virada de mês/ano sem somar 24h.
 */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(nextMidnight.getTime() - now.getTime(), 0);
}

export interface DayRolloverWatcher {
  /**
   * Compara o dia local atual com o último observado e reagenda o timer.
   * Retorna `true` (e dispara `onRollover`) quando o dia mudou.
   */
  check: () => boolean;
  /** Cancela o timer pendente; o watcher não dispara mais depois disso. */
  stop: () => void;
}

/**
 * Agenda um único `setTimeout` até a próxima meia-noite local e o recalcula a
 * cada disparo. Em segundo plano o timer pode ser suspenso pelo sistema; por
 * isso `check()` também compara a data local guardada com a atual.
 */
export function createDayRolloverWatcher(
  onRollover: () => void
): DayRolloverWatcher {
  let lastDayKey = toLocalDateKey();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (): void => {
    clearTimer();
    timer = setTimeout(check, msUntilNextLocalMidnight());
  };

  function check(): boolean {
    if (stopped) {
      return false;
    }

    const today = toLocalDateKey();
    const changed = today !== lastDayKey;
    lastDayKey = today;
    schedule();
    if (changed) {
      onRollover();
    }
    return changed;
  }

  schedule();

  return {
    check,
    stop: () => {
      stopped = true;
      clearTimer();
    },
  };
}
