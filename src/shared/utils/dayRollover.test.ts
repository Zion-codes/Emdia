import {
  createDayRolloverWatcher,
  msUntilNextLocalMidnight,
} from "./dayRollover";

const HOUR = 60 * 60 * 1000;

describe("msUntilNextLocalMidnight", () => {
  it("returns the time left until the next local midnight", () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 15, 12, 0, 0))).toBe(
      12 * HOUR
    );
    expect(
      msUntilNextLocalMidnight(new Date(2026, 10, 15, 23, 59, 59, 500))
    ).toBe(500);
  });

  it("is a full day right after midnight", () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 15, 0, 0, 0, 0))).toBe(
      24 * HOUR
    );
  });

  it("rolls over month and year boundaries", () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 10, 30, 18, 0, 0))).toBe(
      6 * HOUR
    );
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 22, 0, 0))).toBe(
      2 * HOUR
    );
    expect(msUntilNextLocalMidnight(new Date(2028, 1, 28, 23, 0, 0))).toBe(
      HOUR
    );
  });

  it("uses the current time by default", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 21, 0, 0));
    expect(msUntilNextLocalMidnight()).toBe(3 * HOUR);
  });
});

describe("createDayRolloverWatcher", () => {
  it("fires once at local midnight and schedules the next day", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 22, 0, 0));
    const onRollover = jest.fn();
    const watcher = createDayRolloverWatcher(onRollover);

    jest.advanceTimersByTime(2 * HOUR - 1);
    expect(onRollover).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(onRollover).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(24 * HOUR);
    expect(onRollover).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(24 * HOUR);
    expect(onRollover).toHaveBeenCalledTimes(3);
    watcher.stop();
  });

  it("keeps a single pending timer", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 22, 0, 0));
    const watcher = createDayRolloverWatcher(jest.fn());
    expect(jest.getTimerCount()).toBe(1);
    watcher.check();
    expect(jest.getTimerCount()).toBe(1);
    watcher.stop();
  });

  it("crosses a month boundary", () => {
    jest.setSystemTime(new Date(2026, 10, 30, 23, 0, 0));
    const onRollover = jest.fn();
    const watcher = createDayRolloverWatcher(onRollover);

    jest.advanceTimersByTime(HOUR);
    expect(onRollover).toHaveBeenCalledTimes(1);
    expect(new Date().getMonth()).toBe(11);
    watcher.stop();
  });

  it("recalculates the delay on every fire instead of adding 24h", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 23, 0, 0));
    const onRollover = jest.fn();
    const watcher = createDayRolloverWatcher(onRollover);

    // Simulates a 23h day: the clock jumps an hour forward overnight, so the
    // next midnight is 23h away instead of 24h.
    jest.advanceTimersByTime(HOUR);
    expect(onRollover).toHaveBeenCalledTimes(1);

    const midnight = new Date(2026, 10, 16, 0, 0, 0, 0);
    jest.setSystemTime(new Date(midnight.getTime() + HOUR));
    watcher.check();
    jest.advanceTimersByTime(23 * HOUR - 1);
    expect(onRollover).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(onRollover).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it("reschedules without notifying when it fires before the day changes", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 23, 59, 59, 999));
    const onRollover = jest.fn();
    const watcher = createDayRolloverWatcher(onRollover);

    // Early fire: the clock is still on the old day when the timer runs.
    jest.setSystemTime(new Date(2026, 10, 15, 23, 59, 59, 998));
    jest.advanceTimersByTime(0);
    expect(onRollover).not.toHaveBeenCalled();

    jest.advanceTimersByTime(5);
    expect(onRollover).toHaveBeenCalledTimes(1);
    watcher.stop();
  });

  it("detects a day change when resuming from a suspended timer", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 20, 0, 0));
    const onRollover = jest.fn();
    const watcher = createDayRolloverWatcher(onRollover);

    expect(watcher.check()).toBe(false);
    expect(onRollover).not.toHaveBeenCalled();

    // Timer never fired (app suspended); the clock moved to the next day.
    jest.setSystemTime(new Date(2026, 10, 16, 7, 30, 0));
    expect(watcher.check()).toBe(true);
    expect(onRollover).toHaveBeenCalledTimes(1);
    expect(watcher.check()).toBe(false);
    expect(onRollover).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(1);
    watcher.stop();
  });

  it("clears the timer on stop and ignores later checks", () => {
    jest.setSystemTime(new Date(2026, 10, 15, 20, 0, 0));
    const onRollover = jest.fn();
    const watcher = createDayRolloverWatcher(onRollover);

    watcher.stop();
    expect(jest.getTimerCount()).toBe(0);

    jest.setSystemTime(new Date(2026, 10, 16, 7, 30, 0));
    expect(watcher.check()).toBe(false);
    jest.advanceTimersByTime(48 * HOUR);
    expect(onRollover).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
