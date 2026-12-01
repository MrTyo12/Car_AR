import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Vehicle } from '@/types';

interface GarageContextValue {
  vehicles: Vehicle[];
  selectedId: string | null;
  selected: Vehicle | null;
  defaultVehicle: Vehicle | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  select: (id: string | null) => void;
}

const GarageContext = createContext<GarageContextValue | null>(null);

const STORAGE_KEY = 'garage:selected-vehicle';

export function GarageProvider({ children }: { children: React.ReactNode }) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('vehicles')
      .select('*')
      .order('created_at', { ascending: true });
    if (err) {
      setError('Could not load your garage. Please try again.');
      setLoading(false);
      return;
    }
    const list = (data ?? []) as Vehicle[];
    setVehicles(list);
    setError(null);
    setLoading(false);
    setSelectedId((current) => {
      if (current && list.some((v) => v.id === current)) return current;
      return list.find((v) => v.is_default)?.id ?? list[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    try {
      if (id) localStorage.setItem(STORAGE_KEY, id);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // storage unavailable; in-memory selection still works
    }
  }, []);

  const value = useMemo<GarageContextValue>(() => {
    const selected = vehicles.find((v) => v.id === selectedId) ?? null;
    return {
      vehicles,
      selectedId: selected?.id ?? null,
      selected,
      defaultVehicle: vehicles.find((v) => v.is_default) ?? vehicles[0] ?? null,
      loading,
      error,
      refresh,
      select,
    };
  }, [vehicles, selectedId, loading, error, refresh, select]);

  return <GarageContext.Provider value={value}>{children}</GarageContext.Provider>;
}

export function useGarage(): GarageContextValue {
  const ctx = useContext(GarageContext);
  if (!ctx) throw new Error('useGarage must be used within GarageProvider');
  return ctx;
}
