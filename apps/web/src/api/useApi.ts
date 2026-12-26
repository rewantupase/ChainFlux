import { useCallback, useEffect, useState } from "react";

import { get } from "./client";

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  /** True while a newer path is loading and `data` still shows the previous one. */
  stale: boolean;
  retry: () => void;
}

export function useApi<T>(path: string | null): ApiState<T> {
  const [state, setState] = useState<{ path: string; data: T | null; error: string | null }>({
    path: "",
    data: null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) {
      return;
    }
    let live = true;
    get<T>(path)
      .then((data) => live && setState({ path, data, error: null }))
      .catch(
        (error: unknown) =>
          live &&
          setState({
            path,
            data: null,
            error: error instanceof Error ? error.message : "Something went wrong.",
          }),
      );
    return () => {
      live = false;
    };
  }, [path, attempt]);

  const retry = useCallback(() => {
    setState((current) => ({ ...current, error: null }));
    setAttempt((value) => value + 1);
  }, []);

  return {
    data: state.data,
    error: state.path === path ? state.error : null,
    stale: state.data !== null && state.path !== path,
    retry,
  };
}
