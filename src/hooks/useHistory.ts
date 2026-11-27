import { useCallback, useState } from 'react';

export function useHistory<T>(initialState: T | (() => T), maxEntries = 50) {
  const [past, setPast] = useState<T[]>([]);
  const [present, setPresent] = useState<T>(initialState);
  const [future, setFuture] = useState<T[]>([]);

  const set = useCallback(
    (updater: T | ((prev: T) => T), recordHistory = true) => {
      setPresent((curr) => {
        const next = typeof updater === 'function' ? (updater as (p: T) => T)(curr) : updater;
        if (next === curr) return curr;
        if (recordHistory) {
          setPast((p) => [...p.slice(-(maxEntries - 1)), curr]);
          setFuture([]);
        }
        return next;
      });
    },
    [maxEntries]
  );

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setPresent((curr) => {
        setFuture((f) => [curr, ...f]);
        return previous;
      });
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPresent((curr) => {
        setPast((p) => [...p, curr]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  const reset = useCallback((nextPresent: T) => {
    setPast([]);
    setPresent(nextPresent);
    setFuture([]);
  }, []);

  return {
    state: present,
    set,
    undo,
    redo,
    reset,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  };
}
