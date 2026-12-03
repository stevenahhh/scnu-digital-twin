/* @vitest-environment happy-dom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ fetchEnvironment: vi.fn() }));
vi.mock("../hooks/weatherFeedCore.mjs", () => core);

import { useWeatherFeed } from "../hooks/useWeatherFeed";
import { useSceneWeather } from "./useSceneWeather.mjs";

const MINUTE_MS = 60_000;

// 초단기예보가 정한 지금 시각의 하늘(운량 1 = 흐림)과 강수형태(PTY 1 비, 3 눈, 0 없음).
const nowcastFeed = (pty) => ({
  state: "live",
  data: { base_weather: { cloud_cover: 0.2, precipitation_type: 0, sky_cloud_cover: 1, sky_source: "kma_nowcast", nowcast_precipitation_type: pty } },
  freshness: null,
  message: null,
});

const openMeteo = (weatherCode, precipitation) => ({
  ok: true,
  json: async () => ({ current: { cloud_cover: 100, precipitation, weather_code: weatherCode, visibility: 20000, is_day: 1 } }),
});

const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  core.fetchEnvironment.mockReset();
});

describe("live scene weather", () => {
  it("refetches the project feed every 60 s and the scene follows rain, snow and overcast", async () => {
    core.fetchEnvironment
      .mockResolvedValueOnce(nowcastFeed(1))
      .mockResolvedValueOnce(nowcastFeed(3))
      .mockResolvedValue(nowcastFeed(0));
    const { result } = renderHook(() => {
      const feed = useWeatherFeed("http://weather.test");
      return useSceneWeather({ weatherData: feed.data, weatherState: feed.state });
    });

    await advance(0);
    expect(core.fetchEnvironment).toHaveBeenCalledTimes(1);
    expect(result.current.scene.precipitationKind).toBe("rain");
    expect(result.current.label.sky).toBe("비");

    await advance(MINUTE_MS - 1);
    expect(core.fetchEnvironment).toHaveBeenCalledTimes(1);
    expect(result.current.scene.precipitationKind).toBe("rain");

    await advance(1);
    expect(core.fetchEnvironment).toHaveBeenCalledTimes(2);
    expect(result.current.scene.precipitationKind).toBe("snow");
    expect(result.current.label.sky).toBe("눈");

    await advance(MINUTE_MS);
    expect(core.fetchEnvironment).toHaveBeenCalledTimes(3);
    expect(result.current.scene.precipitationKind).toBeNull();
    expect(result.current.scene.precipitationIntensity).toBe(0);
    expect(result.current.scene.overcast).toBe(1);
    expect(result.current.label.sky).toBe("흐림");
  });

  it("refetches the Open-Meteo fallback every 60 s when the project feed has no sky", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(openMeteo(63, 1.2))
      .mockResolvedValue(openMeteo(73, 0.8));
    const { result } = renderHook(() => useSceneWeather({ weatherData: null, weatherState: "error", fetchImpl }));

    await advance(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.current.scene.precipitationKind).toBe("rain");

    await advance(MINUTE_MS - 1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.current.scene.precipitationKind).toBe("snow");
  });
});
