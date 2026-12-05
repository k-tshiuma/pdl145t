import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api';
import type { Area, Paged, Province } from '../types';

/** Loads a paginated list and reloads whenever `params` change. */
export function usePaged<T>(path: string, params: Record<string, string | number | undefined>) {
  const [result, setResult] = useState<Paged<T> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(params);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''));
      const { data } = await api.get(path, { params: clean });
      setResult(data.data);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key]);

  useEffect(() => { reload(); }, [reload]);
  return { result, error, loading, reload };
}

let provinceCache: Province[] | null = null;
let areaCache: Area[] | null = null;

/** Provinces and their territories/cities, loaded once per session. */
export function useGeo() {
  const [provinces, setProvinces] = useState<Province[]>(provinceCache ?? []);
  const [areas, setAreas] = useState<Area[]>(areaCache ?? []);

  useEffect(() => {
    if (provinceCache && areaCache) return;
    Promise.all([api.get('/admin/geo/provinces'), api.get('/admin/geo/areas')]).then(([p, a]) => {
      provinceCache = p.data.data;
      areaCache = a.data.data;
      setProvinces(provinceCache!);
      setAreas(areaCache!);
    });
  }, []);

  return { provinces, areas };
}

export function areaLabel(area: Area) {
  return area.kind === 'CITY' ? `${area.name} (ville)` : area.name;
}
