/* @vitest-environment jsdom */
import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTrafficFeed } from "./useTrafficFeed.js";

describe("useTrafficFeed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends one request at mount even when StrictMode mounts the effect twice", async () => {
    renderHook(() => useTrafficFeed(), { wrapper: StrictMode });
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the gap between request starts from shrinking after a timer wakes up late while the feed is down", async () => {
    const starts = [];
    fetch.mockImplementation(() => {
      starts.push(Date.now());
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    renderHook(() => useTrafficFeed());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // The 5 s retry timer wakes up 8 s late (a busy main thread): the clock moves on, the timer does not fire.
    vi.setSystemTime(Date.now() + 8000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    // Backoff is now 10 s, but the actual previous gap was 13 s: the next start must not come sooner.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12999);
    });
    expect(starts).toHaveLength(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(starts.slice(1).map((at, i) => at - starts[i])).toEqual([13000, 13000]);
  });
});
