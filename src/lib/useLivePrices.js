import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLivePrice } from "./blPrice.js";
import { priceKey } from "./looseParts.js";

const CONCURRENCY = 4; // a very short set can need hundreds of lookups: a few at a time keeps the phone responsive

/** Live BrickLink prices for a list of { type, item_no, color_id, condition } → { prices, failed, retry } keyed by priceKey(). */
export function useLivePrices(items) {
  const [state, setState] = useState({ prices: {}, failed: {} });
  const [tick, setTick] = useState(0);
  const seen = useRef(new Set());
  const queue = useRef([]);
  const active = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const pump = useCallback(() => {
    while (alive.current && active.current < CONCURRENCY && queue.current.length) {
      const item = queue.current.shift();
      const key = priceKey(item);
      active.current++;
      fetchLivePrice(item)
        .then((entry) => alive.current && setState((s) => ({ ...s, prices: { ...s.prices, [key]: entry } })))
        .catch(() => alive.current && setState((s) => ({ ...s, failed: { ...s.failed, [key]: true } })))
        .finally(() => {
          active.current--;
          pump();
        });
    }
  }, []);

  const wanted = [...new Set(items.map(priceKey))].join(",");
  useEffect(() => {
    for (const item of items) {
      const key = priceKey(item);
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      queue.current.push(item);
    }
    pump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, tick, pump]);

  const retry = useCallback(() => {
    setState((s) => {
      for (const key of Object.keys(s.failed)) seen.current.delete(key);
      return { ...s, failed: {} };
    });
    setTick((t) => t + 1);
  }, []);

  return { ...state, retry };
}
