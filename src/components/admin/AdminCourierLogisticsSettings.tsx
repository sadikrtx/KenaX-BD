import React, { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Truck,
  Plus,
  Trash2,
  Save,
  AlertTriangle,
  CheckCircle2,
  Scale,
  ArrowUpRight,
  X,
  Edit3,
} from 'lucide-react';
import type { CustomCourierConfig, DeliveryZoneItem, Order, SiteSettings } from '../../types/index.ts';
import {
  DEFAULT_SUB_DHAKA_AREAS,
  SINGLE_COURIER_REGISTRY,
  createDefaultCourierProfile,
  deduplicateSubDhakaAreas,
  getAllRegisteredCouriers,
  getConfiguredDeliveryZones,
  getCourierKhataStoredData,
  getZoneShortBanglaLabel,
  isCourierConnectedInHub,
  isCourierRateLossForZone,
  makeCustomCourierId,
  type CourierMetaProfile,
} from '../../utils/deliveryZoneHelper.ts';
import { getCourierBrandTheme } from '../../utils/courierKhataCardHelper.ts';
import { useCourierIntegrationStatus } from '../../hooks/useCourierIntegrationStatus.ts';

interface AdminCourierLogisticsSettingsProps {
  settings?: SiteSettings | null;
  onUpdateSettings?: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  canManageSettings?: boolean;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateToIntegration?: () => void;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: Record<string, any>
  ) => void;
  orders?: Order[];
  onDirtyStateChange?: (dirty: boolean) => void;
}

interface WeightTierRule {
  id: string;
  label: string;
  minKg: number;
  maxKg: number | null;
  extraFee: number;
}

export const DEFAULT_WEIGHT_TIERS: WeightTierRule[] = [
  { id: 'wt_0_1', label: '০–১ কেজি', minKg: 0, maxKg: 1, extraFee: 0 },
  { id: 'wt_1_2', label: '১–২ কেজি', minKg: 1, maxKg: 2, extraFee: 20 },
  { id: 'wt_2_3', label: '২–৩ কেজি', minKg: 2, maxKg: 3, extraFee: 30 },
  { id: 'wt_3_plus', label: '৩+ কেজি', minKg: 3, maxKg: null, extraFee: 40 },
];

export function normalizeWeightTiers(saved?: WeightTierRule[] | null): WeightTierRule[] {
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_WEIGHT_TIERS.map((t) => ({ ...t }));
  }
  const list = saved.map((t) => ({ ...t }));
  const has2to3 = list.some(
    (t) =>
      t.id === 'wt_2_3' ||
      (Number(t.minKg) === 2 && Number(t.maxKg) === 3) ||
      String(t.label || '').includes('২–৩') ||
      String(t.label || '').includes('2-3')
  );
  if (!has2to3) {
    list.push({ id: 'wt_2_3', label: '২–৩ কেজি', minKg: 2, maxKg: 3, extraFee: 30 });
  }
  return list.sort((a, b) => Number(a.minKg || 0) - Number(b.minKg || 0));
}

export const AdminCourierLogisticsSettings: React.FC<AdminCourierLogisticsSettingsProps> = ({
  settings,
  onUpdateSettings,
  canManageSettings = true,
  showToast: externalShowToast,
  onNavigateToIntegration,
  onRecordAuditLog,
  orders,
  onDirtyStateChange,
}) => {
  const [localToast, setLocalToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (externalShowToast) {
      externalShowToast(msg, type);
    } else {
      setLocalToast({ msg, type });
      setTimeout(() => setLocalToast(null), 2600);
    }
  };

  // 1. Zones (customer-facing charges) — single source `settings.deliveryZones`
  const [zones, setZones] = useState<DeliveryZoneItem[]>(() =>
    getConfiguredDeliveryZones(settings)
  );
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState<number>(
    Number(settings?.freeDeliveryThreshold ?? (settings as any)?.freeShippingMinimum ?? 0)
  );
  const [isEditingZones, setIsEditingZones] = useState(false);
  const [isAddZoneOpen, setIsAddZoneOpen] = useState(false);
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneCharge, setNewZoneCharge] = useState('130');
  const [newZoneTime, setNewZoneTime] = useState('2-3 Days');

  // 2. Couriers registry & per-courier rates (locked per-courier by default)
  const [newCourierNameInput, setNewCourierNameInput] = useState('');
  const [profilesMap, setProfilesMap] = useState<Record<string, CourierMetaProfile>>(() =>
    getCourierKhataStoredData(settings).profiles
  );
  const [editingRateCourierIds, setEditingRateCourierIds] = useState<string[]>([]);

  // 3. Zone default courier suggestion & Sub-Dhaka area chips
  const [zoneDefaultCouriers, setZoneDefaultCouriers] = useState<Record<string, string>>(() => ({
    ...((settings as any)?.courierCredentials?.zoneDefaultCouriers || {}),
  }));
  const [subDhakaAreas, setSubDhakaAreas] = useState<string[]>(() =>
    deduplicateSubDhakaAreas((settings as any)?.courierCredentials?.subDhakaAreas)
  );
  const [newSubAreaInput, setNewSubAreaInput] = useState('');

  // 4. Compact Weight-tier schema (locked by default)
  const [weightTierEnabled, setWeightTierEnabled] = useState<boolean>(
    Boolean((settings as any)?.courierCredentials?.weightTierEnabled)
  );
  const [weightTiers, setWeightTiers] = useState<WeightTierRule[]>(() =>
    normalizeWeightTiers((settings as any)?.courierCredentials?.weightTiers)
  );
  const [isEditingWeights, setIsEditingWeights] = useState(false);

  const [isSaving, setIsSaving] = useState(false);

  const isDirty =
    isEditingZones || editingRateCourierIds.length > 0 || isEditingWeights;

  useEffect(() => {
    onDirtyStateChange?.(isDirty);
  }, [isDirty, onDirtyStateChange]);

  useEffect(() => {
    return () => {
      onDirtyStateChange?.(false);
    };
  }, [onDirtyStateChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Sync external settings safely without clobbering active edits
  useEffect(() => {
    if (!isEditingZones) {
      setZones(getConfiguredDeliveryZones(settings));
      setFreeDeliveryThreshold(
        Number(settings?.freeDeliveryThreshold ?? (settings as any)?.freeShippingMinimum ?? 0)
      );
    }
    const storedProfiles = getCourierKhataStoredData(settings).profiles;
    setProfilesMap((prev) => {
      if (editingRateCourierIds.length === 0) return storedProfiles;
      const merged = { ...storedProfiles };
      for (const cid of editingRateCourierIds) {
        if (prev[cid]) merged[cid] = prev[cid];
      }
      return merged;
    });
    const creds = (settings as any)?.courierCredentials || {};
    setZoneDefaultCouriers({ ...(creds.zoneDefaultCouriers || {}) });
    if (Array.isArray(creds.subDhakaAreas) && creds.subDhakaAreas.length > 0) {
      setSubDhakaAreas(deduplicateSubDhakaAreas(creds.subDhakaAreas));
    }
    if (!isEditingWeights) {
      setWeightTierEnabled(Boolean(creds.weightTierEnabled));
      setWeightTiers(normalizeWeightTiers(creds.weightTiers));
    }
  }, [settings, isEditingZones, isEditingWeights, editingRateCourierIds]);

  const { hubStatusMap, hubCustomCouriers } = useCourierIntegrationStatus();

  const registeredCouriers = useMemo(() => {
    const base = [...getAllRegisteredCouriers(settings)];
    const seen = new Set(base.map((c) => c.id.toLowerCase()));
    for (const hc of hubCustomCouriers) {
      if (!seen.has(hc.id.toLowerCase())) {
        seen.add(hc.id.toLowerCase());
        base.push({
          id: hc.id,
          name: hc.name,
          nameBn: hc.name,
          matchKeys: [hc.name.toLowerCase(), hc.id.toLowerCase()],
          trackingUrlPattern: '',
          portalUrl: '',
          defaultApiBaseUrl: '',
          isCustom: true,
        });
      }
    }
    return base;
  }, [settings, hubCustomCouriers]);

  const { connectedCouriers, unconnectedCouriers, connectedCourierIdSet } = useMemo(() => {
    const connected: typeof registeredCouriers = [];
    const unconnected: typeof registeredCouriers = [];
    const connectedIds = new Set<string>();
    for (const courier of registeredCouriers) {
      if (isCourierConnectedInHub(courier.id, settings, hubStatusMap, orders)) {
        connected.push(courier);
        connectedIds.add(courier.id);
      } else {
        unconnected.push(courier);
      }
    }
    return {
      connectedCouriers: connected,
      unconnectedCouriers: unconnected,
      connectedCourierIdSet: connectedIds,
    };
  }, [registeredCouriers, settings, hubStatusMap, orders]);

  // Immediately close inline rate editing if a courier becomes disconnected
  useEffect(() => {
    setEditingRateCourierIds((prev) => {
      const next = prev.filter((id) => connectedCourierIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [connectedCourierIdSet]);

  const getProfileForCourier = (courierId: string): CourierMetaProfile => {
    return profilesMap[courierId] || createDefaultCourierProfile(courierId);
  };

  const getEditableRateForZone = (courierId: string, zoneId: string): number => {
    const profile = getProfileForCourier(courierId);
    if (profile.zoneRates && typeof profile.zoneRates[zoneId] === 'number') {
      return profile.zoneRates[zoneId];
    }
    const zLower = zoneId.toLowerCase();
    if (zLower === 'inside_dhaka') return Number(profile.defaultCourierFeeInside ?? 60);
    if (zLower === 'sub_dhaka') return Number(profile.defaultCourierFeeSub ?? 100);
    return Number(profile.defaultCourierFeeOutside ?? 120);
  };

  const handleCourierRateChange = (courierId: string, zoneId: string, rawVal: string) => {
    const num = Math.max(0, Number(rawVal) || 0);
    setProfilesMap((prev) => {
      const current = prev[courierId] || createDefaultCourierProfile(courierId);
      const nextZoneRates = { ...(current.zoneRates || {}), [zoneId]: num };
      const zLower = zoneId.toLowerCase();
      return {
        ...prev,
        [courierId]: {
          ...current,
          zoneRates: nextZoneRates,
          ...(zLower === 'inside_dhaka' ? { defaultCourierFeeInside: num } : {}),
          ...(zLower === 'sub_dhaka' ? { defaultCourierFeeSub: num } : {}),
          ...(zLower === 'outside_dhaka' ? { defaultCourierFeeOutside: num } : {}),
        },
      };
    });
  };

  const persistSetup = async (
    nextZones: DeliveryZoneItem[],
    nextProfiles: Record<string, CourierMetaProfile>,
    extraCredsPatch: Record<string, any> = {},
    auditDetails = 'Delivery setup updated',
    overrides?: {
      threshold?: number;
      zoneDefaultCouriers?: Record<string, string>;
      subDhakaAreas?: string[];
      weightTierEnabled?: boolean;
      weightTiers?: WeightTierRule[];
    }
  ): Promise<boolean> => {
    if (!onUpdateSettings) return false;
    setIsSaving(true);
    try {
      const insideZone = nextZones.find((z) => z.id === 'inside_dhaka') || nextZones[0];
      const outsideZone =
        nextZones.find((z) => z.id === 'outside_dhaka') || nextZones[nextZones.length - 1];

      const existingCreds = (settings as any)?.courierCredentials || {};
      const existingKhata = getCourierKhataStoredData(settings);
      const nextKhata = {
        ...existingKhata,
        profiles: nextProfiles,
      };

      const nextCreds = {
        ...existingCreds,
        zoneDefaultCouriers: overrides?.zoneDefaultCouriers ?? zoneDefaultCouriers,
        subDhakaAreas: overrides?.subDhakaAreas ?? subDhakaAreas,
        weightTierEnabled: overrides?.weightTierEnabled ?? weightTierEnabled,
        weightTiers: overrides?.weightTiers ?? weightTiers,
        khataData: nextKhata,
        ...extraCredsPatch,
      };

      const resolvedThreshold = overrides?.threshold ?? freeDeliveryThreshold;

      await onUpdateSettings({
        deliveryZones: nextZones,
        deliveryInsideDhaka: Number(insideZone?.charge ?? 60),
        deliveryOutsideDhaka: Number(outsideZone?.charge ?? 120),
        insideDhakaDeliveryFee: Number(insideZone?.charge ?? 60),
        outsideDhakaDeliveryFee: Number(outsideZone?.charge ?? 120),
        freeDeliveryThreshold: Math.max(0, Number(resolvedThreshold) || 0),
        courierKhataData: nextKhata,
        courierCredentials: nextCreds,
      } as any);

      if (onRecordAuditLog) {
        onRecordAuditLog('Delivery Setup Saved', 'delivery', 'setup', auditDetails);
      }
      showToast('সেটআপ সংরক্ষিত হয়েছে', 'success');
      return true;
    } catch {
      showToast('সেটআপ সংরক্ষণ ব্যর্থ হয়েছে', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveZonesSection = async () => {
    const ok = await persistSetup(zones, profilesMap, {}, 'Zones & threshold saved');
    if (ok) {
      setIsEditingZones(false);
    }
  };

  const handleCancelZonesSection = () => {
    setZones(getConfiguredDeliveryZones(settings));
    setFreeDeliveryThreshold(
      Number(settings?.freeDeliveryThreshold ?? (settings as any)?.freeShippingMinimum ?? 0)
    );
    setIsEditingZones(false);
  };

  const handleStartEditCourierRates = (courierId: string) => {
    setEditingRateCourierIds((prev) => (prev.includes(courierId) ? prev : [...prev, courierId]));
  };

  const handleCancelCourierRates = (courierId: string) => {
    const storedProfiles = getCourierKhataStoredData(settings).profiles;
    setProfilesMap((prev) => ({
      ...prev,
      [courierId]: storedProfiles[courierId] || createDefaultCourierProfile(courierId),
    }));
    setEditingRateCourierIds((prev) => prev.filter((id) => id !== courierId));
  };

  const handleSaveCourierRates = async (courierId: string, courierName: string) => {
    const ok = await persistSetup(
      zones,
      profilesMap,
      {},
      `${courierName} zone rates saved`
    );
    if (ok) {
      setEditingRateCourierIds((prev) => prev.filter((id) => id !== courierId));
    }
  };

  const handleSaveWeightsSection = async () => {
    const ok = await persistSetup(zones, profilesMap, {}, 'Weight tiers saved');
    if (ok) {
      setIsEditingWeights(false);
    }
  };

  const handleCancelWeightsSection = () => {
    const creds = (settings as any)?.courierCredentials || {};
    setWeightTierEnabled(Boolean(creds.weightTierEnabled));
    setWeightTiers(normalizeWeightTiers(creds.weightTiers));
    setIsEditingWeights(false);
  };

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newZoneName.trim();
    if (!cleanName) return;
    const newZone: DeliveryZoneItem = {
      id: `zone_${Date.now()}`,
      name: cleanName,
      charge: Math.max(0, Number(newZoneCharge) || 0),
      deliveryTime: newZoneTime.trim() || '2-3 Days',
      isDefault: false,
    };
    const nextZones = [...zones, newZone];
    setZones(nextZones);
    setNewZoneName('');
    setNewZoneCharge('130');
    setNewZoneTime('2-3 Days');
    setIsAddZoneOpen(false);
    await persistSetup(nextZones, profilesMap, {}, `Zone added: ${cleanName}`);
  };

  const handleDeleteZone = async (zoneId: string) => {
    const nextZones = zones.filter((z) => z.id !== zoneId);
    setZones(nextZones);
    await persistSetup(nextZones, profilesMap, {}, `Zone deleted: ${zoneId}`);
  };

  const handleAddCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCourierNameInput.trim();
    if (!cleanName) return;

    const already = registeredCouriers.some(
      (c) => c.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (already) {
      showToast('এই কুরিয়ারটি ইতিমধ্যে যুক্ত আছে', 'info');
      return;
    }

    const id = makeCustomCourierId(cleanName);
    const existingCreds = (settings as any)?.courierCredentials || {};
    const existingCustom: CustomCourierConfig[] = Array.isArray(existingCreds.customCouriers)
      ? existingCreds.customCouriers
      : [];
    const existingNames: string[] = Array.isArray(existingCreds.customCourierNames)
      ? existingCreds.customCourierNames
      : [];

    const nextCustom: CustomCourierConfig[] = [
      ...existingCustom,
      { id, name: cleanName, enabled: true },
    ];
    const nextNames = [...existingNames, cleanName];
    const nextProfiles = {
      ...profilesMap,
      [id]: createDefaultCourierProfile(id),
    };
    setProfilesMap(nextProfiles);
    setNewCourierNameInput('');

    await persistSetup(
      zones,
      nextProfiles,
      { customCouriers: nextCustom, customCourierNames: nextNames },
      `Courier added: ${cleanName}`
    );
  };

  const handleDeleteCustomCourier = async (courierId: string, name: string) => {
    const existingCreds = (settings as any)?.courierCredentials || {};
    const existingCustom: CustomCourierConfig[] = Array.isArray(existingCreds.customCouriers)
      ? existingCreds.customCouriers
      : [];
    const existingNames: string[] = Array.isArray(existingCreds.customCourierNames)
      ? existingCreds.customCourierNames
      : [];

    const nextCustom = existingCustom.filter(
      (c) => c.id !== courierId && c.name.toLowerCase() !== name.toLowerCase()
    );
    const nextNames = existingNames.filter((n) => n.toLowerCase() !== name.toLowerCase());
    setEditingRateCourierIds((prev) => prev.filter((id) => id !== courierId));
    await persistSetup(
      zones,
      profilesMap,
      { customCouriers: nextCustom, customCourierNames: nextNames },
      `Courier removed: ${name}`
    );
  };

  const handleAddSubArea = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSubAreaInput.trim();
    if (!clean) return;
    const nextAreas = deduplicateSubDhakaAreas([...subDhakaAreas, clean]);
    if (nextAreas.length > subDhakaAreas.length) {
      setSubDhakaAreas(nextAreas);
      setNewSubAreaInput('');
      await persistSetup(
        zones,
        profilesMap,
        {},
        `Sub-Dhaka area added: ${clean}`,
        { subDhakaAreas: nextAreas }
      );
      return;
    }
    setNewSubAreaInput('');
  };

  const handleRemoveSubArea = async (area: string) => {
    const nextAreas = subDhakaAreas.filter((item) => item !== area);
    setSubDhakaAreas(nextAreas);
    await persistSetup(
      zones,
      profilesMap,
      {},
      `Sub-Dhaka area removed: ${area}`,
      { subDhakaAreas: nextAreas }
    );
  };

  const handleZoneDefaultCourierChange = async (zoneId: string, courierId: string) => {
    const nextMap = { ...zoneDefaultCouriers, [zoneId]: courierId };
    setZoneDefaultCouriers(nextMap);
    await persistSetup(
      zones,
      profilesMap,
      {},
      `Zone default courier updated: ${zoneId}`,
      { zoneDefaultCouriers: nextMap }
    );
  };

  return (
    <div className="space-y-5 overflow-x-hidden">
      {localToast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold text-white ${
            localToast.type === 'error' ? 'bg-red-600' : 'bg-[#0F766E]'
          }`}
        >
          {localToast.msg}
        </div>
      )}

      {/* Card 1: Zones (Customer-facing charges — Locked by default) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
              ডেলিভারি জোন ও গ্রাহক চার্জ
            </h2>
          </div>

          {canManageSettings && (
            <div className="flex flex-wrap items-center gap-2">
              {!isEditingZones ? (
                <button
                  type="button"
                  data-testid="zones-edit-btn"
                  onClick={() => setIsEditingZones(true)}
                  className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl border border-[#0F766E]/35 bg-teal-50/70 hover:bg-teal-100 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>এডিট</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setIsAddZoneOpen(true)}
                    className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-[#0F766E]/30 bg-teal-50 hover:bg-teal-100 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>নতুন জোন</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelZonesSection}
                    disabled={isSaving}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    বাতিল
                  </button>
                  <button
                    type="button"
                    data-testid="zones-save-btn"
                    disabled={isSaving}
                    onClick={handleSaveZonesSection}
                    className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ'}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {zones.map((z, idx) => (
            <div
              key={z.id}
              className="p-3.5 rounded-xl bg-[#FFF9EC]/60 border border-[#EAE0C8] space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                {isEditingZones && !z.isDefault ? (
                  <input
                    type="text"
                    value={z.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setZones((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                      );
                    }}
                    className="font-bold text-sm text-slate-900 bg-white px-2 py-1 rounded-lg border border-slate-200 focus:border-[#0F766E] focus:outline-none min-w-0 flex-1"
                  />
                ) : (
                  <div className="font-bold text-sm text-slate-900 truncate min-w-0 flex-1">
                    {z.name}
                  </div>
                )}

                {isEditingZones && !z.isDefault && canManageSettings && (
                  <button
                    type="button"
                    onClick={() => handleDeleteZone(z.id)}
                    aria-label="জোন মুছুন"
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="text-[11px] font-semibold text-slate-600">
                {getZoneShortBanglaLabel(z)}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[11px] font-bold text-slate-600 mb-1">
                    গ্রাহক চার্জ
                  </span>
                  {isEditingZones ? (
                    <input
                      type="number"
                      min={0}
                      value={z.charge}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setZones((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, charge: val } : item))
                        );
                      }}
                      aria-label={`${getZoneShortBanglaLabel(z)} গ্রাহক চার্জ`}
                      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    />
                  ) : (
                    <div
                      data-testid={`zone-charge-readonly-${z.id}`}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/80 border border-[#EAE0C8] text-sm font-extrabold text-slate-900 flex items-center select-none"
                    >
                      ৳{Number(z.charge || 0).toLocaleString('en-BD')}
                    </div>
                  )}
                </div>
                <div>
                  <span className="block text-[11px] font-bold text-slate-600 mb-1">সময়</span>
                  {isEditingZones ? (
                    <input
                      type="text"
                      value={z.deliveryTime}
                      onChange={(e) => {
                        const val = e.target.value;
                        setZones((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, deliveryTime: val } : item
                          )
                        );
                      }}
                      aria-label={`${getZoneShortBanglaLabel(z)} সময়`}
                      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E]"
                    />
                  ) : (
                    <div className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/80 border border-[#EAE0C8] text-xs font-semibold text-slate-700 flex items-center select-none truncate">
                      {z.deliveryTime}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Free Delivery Threshold */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold text-slate-700">ফ্রি ডেলিভারি সীমা:</span>
          {isEditingZones ? (
            <>
              <input
                type="number"
                min={0}
                data-testid="delivery-setup-free-delivery-threshold"
                value={freeDeliveryThreshold}
                onChange={(e) =>
                  setFreeDeliveryThreshold(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-32 min-h-[38px] px-3 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
              <span className="text-[11px] text-slate-500">০ = বন্ধ</span>
            </>
          ) : (
            <span
              data-testid="delivery-setup-free-delivery-threshold"
              className="inline-flex items-center px-3 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 select-none"
            >
              {freeDeliveryThreshold > 0
                ? `৳${freeDeliveryThreshold.toLocaleString('en-BD')}`
                : 'বন্ধ (৳০)'}
            </span>
          )}
        </div>
      </div>

      {/* Card 2: Couriers Registry + Per-Courier Rates per Zone (Locked by default, responsive) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              কুরিয়ার ও জোনভিত্তিক রেট
            </h2>
          </div>

          {canManageSettings && (
            <form onSubmit={handleAddCourier} className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={newCourierNameInput}
                onChange={(e) => setNewCourierNameInput(e.target.value)}
                placeholder="নতুন কুরিয়ারের নাম"
                className="flex-1 sm:w-48 min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
              <button
                type="submit"
                className="min-h-[42px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>যোগ করুন</span>
              </button>
            </form>
          )}
        </div>

        {connectedCouriers.length > 0 && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {connectedCouriers.map((courier) => {
              const isBuiltIn = SINGLE_COURIER_REGISTRY.some((b) => b.id === courier.id);
              const isEditingCard = editingRateCourierIds.includes(courier.id);
              const lossZones = zones.filter((z) =>
                isCourierRateLossForZone(getEditableRateForZone(courier.id, z.id), z.charge)
              );
              const hasLoss = lossZones.length > 0;

              return (
                <div
                  key={courier.id}
                  data-testid={`connected-courier-card-${courier.id}`}
                  className={`p-3.5 sm:p-4 rounded-2xl border space-y-3 min-w-0 ${
                    hasLoss
                      ? 'bg-amber-50/40 border-amber-300'
                      : 'bg-slate-50/70 border-slate-200/90'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                      <span className="text-sm font-extrabold text-slate-900 truncate">
                        {courier.name}
                      </span>

                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border shrink-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>সংযুক্ত</span>
                      </span>

                      {hasLoss && (
                        <span
                          data-testid={`loss-chip-${courier.id}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[11px] font-extrabold shrink-0"
                        >
                          <AlertTriangle className="w-3 h-3 text-rose-600" />
                          <span>এই জোনে লোকসান</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onNavigateToIntegration && (
                        <button
                          type="button"
                          onClick={onNavigateToIntegration}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#0F766E] text-[#0F766E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Integration-এ যান</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}

                      {canManageSettings && !isEditingCard && (
                        <button
                          type="button"
                          data-testid={`courier-rate-edit-${courier.id}`}
                          onClick={() => handleStartEditCourierRates(courier.id)}
                          className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border border-[#0F766E]/35 bg-white hover:bg-teal-50 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>এডিট</span>
                        </button>
                      )}

                      {!isBuiltIn && canManageSettings && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomCourier(courier.id, courier.name)}
                          aria-label={`${courier.name} মুছুন`}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Per-zone owner courier rates: clean 1-line rows on 360px mobile, balanced 3-col on sm+ */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
                    {zones.map((z) => {
                      const rate = getEditableRateForZone(courier.id, z.id);
                      const zoneLoss = isCourierRateLossForZone(rate, z.charge);
                      return (
                        <div
                          key={z.id}
                          className="flex items-center justify-between gap-2 sm:block sm:space-y-1 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <span className="text-xs sm:text-[11px] font-bold text-slate-700 truncate">
                              {getZoneShortBanglaLabel(z)}
                            </span>
                            <span className="text-[11px] sm:text-[10px] font-semibold text-slate-500 shrink-0">
                              (৳{z.charge})
                            </span>
                          </div>

                          {isEditingCard ? (
                            <input
                              type="number"
                              min={0}
                              value={rate}
                              onChange={(e) =>
                                handleCourierRateChange(courier.id, z.id, e.target.value)
                              }
                              aria-label={`${courier.name} ${getZoneShortBanglaLabel(z)} রেট`}
                              className={`w-24 sm:w-full min-h-[40px] sm:min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-bold focus:outline-none shrink-0 ${
                                zoneLoss
                                  ? 'border-rose-400 bg-rose-50 text-rose-900 focus:border-rose-600'
                                  : 'border-slate-200 bg-white text-slate-900 focus:border-[#0F766E]'
                              }`}
                            />
                          ) : (
                            <div
                              data-testid={`courier-rate-readonly-${courier.id}-${z.id}`}
                              className={`min-w-[68px] sm:w-full min-h-[34px] sm:min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center justify-center sm:justify-start select-none shrink-0 ${
                                zoneLoss
                                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                                  : 'border-slate-200 bg-white text-slate-900'
                              }`}
                            >
                              ৳{Number(rate || 0).toLocaleString('en-BD')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {canManageSettings && isEditingCard && (
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleCancelCourierRates(courier.id)}
                        className="min-h-[44px] sm:min-h-[36px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        বাতিল
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveCourierRates(courier.id, courier.name)}
                        className="min-h-[44px] sm:min-h-[36px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {unconnectedCouriers.length > 0 && (
          <div className="space-y-2">
            {unconnectedCouriers.map((courier) => {
              const brand = getCourierBrandTheme(courier.id, courier.name);
              return (
                <div
                  key={courier.id}
                  data-testid={`unconnected-courier-row-${courier.id}`}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200/90 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2.5 min-w-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-lg text-[11px] font-extrabold inline-flex items-center justify-center shrink-0 border"
                      style={{
                        backgroundColor: brand.softBg,
                        color: brand.brandColor,
                        borderColor: brand.softBorder,
                      }}
                    >
                      {brand.monogram}
                    </span>
                    <span className="text-sm font-bold text-slate-800 truncate">
                      {courier.name}
                    </span>
                    <span className="text-xs font-semibold text-slate-500 shrink-0">
                      সংযোগ বাকি
                    </span>
                  </div>

                  {onNavigateToIntegration && (
                    <button
                      type="button"
                      data-testid={`unconnected-courier-connect-${courier.id}`}
                      onClick={onNavigateToIntegration}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-white border border-[#0F766E]/35 hover:bg-teal-50 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <span>সংযুক্ত করুন</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Card 3: Zone Default Courier Suggestion & Sub-Dhaka Areas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">জোন ডিফল্ট কুরিয়ার সাজেশন</h3>
          <div className="space-y-2.5">
            {zones.map((z) => {
              const savedDefaultId = zoneDefaultCouriers[z.id] || '';
              const activeValue = connectedCourierIdSet.has(savedDefaultId) ? savedDefaultId : '';
              return (
                <div
                  key={z.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70"
                >
                  <span className="text-xs font-bold text-slate-800 truncate">
                    {getZoneShortBanglaLabel(z)}
                  </span>
                  <select
                    disabled={!canManageSettings || isSaving}
                    value={activeValue}
                    onChange={(e) => handleZoneDefaultCourierChange(z.id, e.target.value)}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="">স্বয়ংক্রিয়</option>
                    {connectedCouriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">সাব-ঢাকা এলাকা</h3>
            {canManageSettings && (
              <form onSubmit={handleAddSubArea} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newSubAreaInput}
                  onChange={(e) => setNewSubAreaInput(e.target.value)}
                  placeholder="এলাকা"
                  className="w-28 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                />
                <button
                  type="submit"
                  className="min-h-[36px] px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                >
                  যোগ
                </button>
              </form>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
            {subDhakaAreas.map((area) => (
              <span
                key={area}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold"
              >
                <span>{area}</span>
                {canManageSettings && (
                  <button
                    type="button"
                    onClick={() => handleRemoveSubArea(area)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`${area} সরান`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Card 4: Compact Weight Tiers (Locked by default) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#0F766E]" />
            <h3 className="text-sm font-extrabold text-slate-900">ওজন ভিত্তিক স্ল্যাব</h3>
          </div>

          <div className="flex items-center gap-2">
            {isEditingWeights ? (
              <>
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer mr-1">
                  <input
                    type="checkbox"
                    checked={weightTierEnabled}
                    onChange={(e) => setWeightTierEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#0F766E]"
                  />
                  <span>সক্রিয়</span>
                </label>
                <button
                  type="button"
                  onClick={handleCancelWeightsSection}
                  disabled={isSaving}
                  className="min-h-[40px] sm:min-h-[34px] px-3 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleSaveWeightsSection}
                  disabled={isSaving}
                  className="min-h-[40px] sm:min-h-[34px] px-3.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>সেভ</span>
                </button>
              </>
            ) : (
              <>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                  {weightTierEnabled ? 'সক্রিয়' : 'বন্ধ'}
                </span>
                {canManageSettings && (
                  <button
                    type="button"
                    onClick={() => setIsEditingWeights(true)}
                    className="min-h-[40px] sm:min-h-[34px] px-3 rounded-lg border border-[#0F766E]/35 bg-teal-50/70 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>এডিট</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {weightTiers.map((tier, idx) => (
            <div
              key={tier.id}
              className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2"
            >
              <span className="text-xs font-bold text-slate-800">{tier.label}</span>
              {isEditingWeights ? (
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500">+৳</span>
                  <input
                    type="number"
                    min={0}
                    disabled={!weightTierEnabled}
                    value={tier.extraFee}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setWeightTiers((prev) =>
                        prev.map((t, i) => (i === idx ? { ...t, extraFee: val } : t))
                      );
                    }}
                    className="w-16 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900"
                  />
                </div>
              ) : (
                <span className="text-xs font-extrabold text-slate-900 select-none">
                  +৳{Number(tier.extraFee || 0).toLocaleString('en-BD')}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Add Zone Modal */}
      {isAddZoneOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setIsAddZoneOpen(false)}
        >
          <form
            onSubmit={handleAddZone}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-extrabold text-slate-900">নতুন ডেলিভারি জোন</h4>
              <button
                type="button"
                onClick={() => setIsAddZoneOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">জোনের নাম *</label>
                <input
                  type="text"
                  required
                  value={newZoneName}
                  onChange={(e) => setNewZoneName(e.target.value)}
                  placeholder="যেমন: Chattogram Metro"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">চার্জ (৳)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={newZoneCharge}
                    onChange={(e) => setNewZoneCharge(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">সময়</label>
                  <input
                    type="text"
                    value={newZoneTime}
                    onChange={(e) => setNewZoneTime(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsAddZoneOpen(false)}
                className="min-h-[36px] px-3.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                যোগ করুন
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
