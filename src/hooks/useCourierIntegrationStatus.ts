import { useCallback, useEffect, useState } from 'react';
import {
  fetchIntegrationsSummary,
  INTEGRATIONS_UPDATED_EVENT,
} from '../lib/integrationsApiClient.ts';
import type {
  CustomCourierEntry,
  ManualCourierEntry,
} from '../lib/integrationCatalogue.ts';
import type { CourierHubStatusMap } from '../utils/deliveryZoneHelper.ts';

export interface CourierIntegrationSnapshot {
  hubStatusMap: CourierHubStatusMap;
  hubCustomCouriers: CustomCourierEntry[];
  manualCouriers: ManualCourierEntry[];
  loading: boolean;
  refresh: () => Promise<void>;
}

let cachedSnapshot: {
  hubStatusMap: CourierHubStatusMap;
  hubCustomCouriers: CustomCourierEntry[];
  manualCouriers: ManualCourierEntry[];
  fetchedAt: number;
} | null = null;

const CACHE_TTL_MS = 10_000;

export function useCourierIntegrationStatus(): CourierIntegrationSnapshot {
  const [hubStatusMap, setHubStatusMap] = useState<CourierHubStatusMap>(
    () => cachedSnapshot?.hubStatusMap || {}
  );
  const [hubCustomCouriers, setHubCustomCouriers] = useState<CustomCourierEntry[]>(
    () => cachedSnapshot?.hubCustomCouriers || []
  );
  const [manualCouriers, setManualCouriers] = useState<ManualCourierEntry[]>(
    () => cachedSnapshot?.manualCouriers || []
  );
  const [loading, setLoading] = useState<boolean>(!cachedSnapshot);

  const load = useCallback(async (force = false) => {
    if (!force && cachedSnapshot && Date.now() - cachedSnapshot.fetchedAt < CACHE_TTL_MS) {
      setHubStatusMap(cachedSnapshot.hubStatusMap);
      setHubCustomCouriers(cachedSnapshot.hubCustomCouriers);
      setManualCouriers(cachedSnapshot.manualCouriers);
      setLoading(false);
      return;
    }

    try {
      const res = await fetchIntegrationsSummary();
      if (!res?.ok) return;

      const nextMap: CourierHubStatusMap = {};
      for (const item of res.integrations || []) {
        if (item.kind === 'courier') {
          nextMap[item.id] = {
            status: item.status,
            disconnected: Boolean(item.disconnected),
          };
        }
      }
      const nextCustom = Array.isArray(res.customCouriers) ? res.customCouriers : [];
      for (const cc of nextCustom) {
        nextMap[cc.id] = {
          status: cc.status,
          disconnected: Boolean(cc.disconnected),
          lastTestedAt: cc.lastTestedAt,
          lastTestMessageBn: cc.lastTestMessageBn,
        };
      }
      const nextManual = Array.isArray(res.manualCouriers) ? res.manualCouriers : [];

      cachedSnapshot = {
        hubStatusMap: nextMap,
        hubCustomCouriers: nextCustom,
        manualCouriers: nextManual,
        fetchedAt: Date.now(),
      };

      setHubStatusMap(nextMap);
      setHubCustomCouriers(nextCustom);
      setManualCouriers(nextManual);
    } catch {
      // Keep last known snapshot silently if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const onUpdated = () => {
      cachedSnapshot = null;
      load(true);
    };
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onUpdated);
  }, [load]);

  const refresh = useCallback(async () => {
    cachedSnapshot = null;
    await load(true);
  }, [load]);

  return {
    hubStatusMap,
    hubCustomCouriers,
    manualCouriers,
    loading,
    refresh,
  };
}
