import { useCallback, useEffect, useRef, useState } from "react";
import { WEATHER_API_URL } from "../simulation/utils/apiConfig";
import { fetchEnvironment } from "./weatherFeedCore.mjs";

// 하늘·비·눈 연출이 바로 따라가도록 1분마다 다시 받는다. 서버도 기상청 실황·초단기예보를 1분 캐시하므로
// 화면이 여러 개여도 기상청 호출은 1분에 한 번이다.
const REFRESH_INTERVAL_MS = 60000;

export function useWeatherFeed(baseUrl = WEATHER_API_URL) {
  const [feed, setFeed] = useState({
    state: "loading",
    data: null,
    freshness: null,
    message: "기상 데이터 갱신 중",
    lastUpdatedAt: null,
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const latestRequestRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = latestRequestRef.current + 1;
    latestRequestRef.current = requestId;
    setIsRefreshing(true);
    try {
      const result = await fetchEnvironment(fetch, baseUrl);
      // 나중에 시작한 갱신이 있으면 늦게 도착한 이전 응답은 화면에 반영하지 않는다.
      if (requestId !== latestRequestRef.current) return;
      setFeed((previous) => {
        const successful = result.state === "live" || result.state === "stale";
        return {
          state: result.state,
          data: successful ? result.data : previous.data,
          freshness: result.freshness,
          message: result.message,
          lastUpdatedAt: successful ? new Date() : previous.lastUpdatedAt,
        };
      });
    } finally {
      if (requestId === latestRequestRef.current) setIsRefreshing(false);
    }
  }, [baseUrl]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    // 숨겨졌던 탭이 다시 보이면 다음 주기를 기다리지 않고 바로 받는다.
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  return { ...feed, isRefreshing, refresh };
}
