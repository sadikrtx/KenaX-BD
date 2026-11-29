import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  LayoutGrid,
  Package,
  Palette,
  Pencil,
  Plus,
  Scale,
  Search,
  Table2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Product,
  UserRole,
  VariantLibraryType,
  VariantLibraryValue,
  VariantTypeKind,
} from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { hasPermission } from '../../lib/permissions';
import {
  COLOR_PALETTE_PRESETS,
  MEASUREMENT_UNITS,
  countProductsUsingVariantValue,
  formatVariantValueDisplay,
  getProductsUsingVariantType,
  getProductsUsingVariantValue,
  mergeVariantLibraryWithProducts,
  normalizeTypeAliasKey,
  removeVariantValueFromProduct,
  resolveVariantColorHex,
  sortMeasurementValuesNaturally,
  splitMeasurementValueAndUnit,
} from '../../utils/variantSystem';
import { useHistoryModal } from '../../utils/navigationHistory';
import {
  AdminListViewMode,
  loadUserViewMode,
  saveUserViewMode,
} from '../../utils/viewModePreference';

export type VariantUsageFilter = 'all' | 'used' | 'unused';

export interface VariantTypeProductFilterTarget {
  typeId: string;
  typeName: string;
  productIds: string[];
}

interface AdminVariantsProps {
  variantTypes: VariantLibraryType[];
  products: Product[];
  onSaveVariantType: (variantType: VariantLibraryType) => Promise<void> | void;
  onDeleteVariantType: (typeId: string) => Promise<void> | void;
  onUpdateProduct?: (product: Product) => void;
  onOpenProductsForVariantType?: (target: VariantTypeProductFilterTarget) => void;
  currentRole: UserRole;
  staffPermissions?: string[];
  userScope?: string;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string
  ) => void;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBn(v: number | string): string {
  return String(v).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function fmtCount(n: number, isBn: boolean): string {
  return isBn ? toBn(n) : String(n);
}

export const AdminVariants: React.FC<AdminVariantsProps> = ({
  variantTypes,
  products,
  onSaveVariantType,
  onDeleteVariantType,
  onUpdateProduct,
  onOpenProductsForVariantType,
  currentRole,
  staffPermissions = [],
  userScope,
  onRecordAuditLog,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const effectiveUserScope = userScope || currentRole;

  const canEdit =
    currentRole === 'super_admin' ||
    hasPermission(currentRole, staffPermissions, 'products.edit');

  const sortedTypes = useMemo(
    () => mergeVariantLibraryWithProducts(variantTypes, products),
    [variantTypes, products]
  );

  // Persisted view mode (per user; defaults to Card on first visit)
  const [viewMode, setViewMode] = useState<AdminListViewMode>(() =>
    loadUserViewMode('variants', effectiveUserScope)
  );

  useEffect(() => {
    setViewMode(loadUserViewMode('variants', effectiveUserScope));
  }, [effectiveUserScope]);

  const handleChangeViewMode = (mode: AdminListViewMode) => {
    setViewMode(mode);
    saveUserViewMode('variants', mode, effectiveUserScope);
  };

  // Search & Usage Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [usageFilter, setUsageFilter] = useState<VariantUsageFilter>('all');

  // Expanded table rows (keyed by variant type id)
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  // Quick-add input state per card / expanded row
  const [quickInputByType, setQuickInputByType] = useState<Record<string, string>>({});
  const [quickUnitByType, setQuickUnitByType] = useState<Record<string, string>>({});
  const [quickColorByType, setQuickColorByType] = useState<Record<string, string>>({});
  const [quickErrorByType, setQuickErrorByType] = useState<Record<string, string>>({});

  // Rename state per card / table row
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [editingTypeName, setEditingTypeName] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  // Drag reorder chips state
  const [dragChip, setDragChip] = useState<{ typeId: string; index: number } | null>(null);

  // Add New Type modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeKind, setNewTypeKind] = useState<VariantTypeKind>('text');
  const [newTypeUnit, setNewTypeUnit] = useState<string>('গ্রাম');
  const [newTypeInitialValues, setNewTypeInitialValues] = useState('');
  const [newTypeError, setNewTypeError] = useState<string | null>(null);

  // Delete Type confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<{
    vt: VariantLibraryType;
    usedCount: number;
  } | null>(null);

  // Delete Value confirmation modal state
  const [valueDeleteTarget, setValueDeleteTarget] = useState<{
    vt: VariantLibraryType;
    val: VariantLibraryValue;
    displayLabel: string;
    usedCount: number;
  } | null>(null);

  useHistoryModal(isAddModalOpen, () => setIsAddModalOpen(false), 'variants-add-modal');
  useHistoryModal(Boolean(deleteTarget), () => setDeleteTarget(null), 'variants-delete-modal');
  useHistoryModal(
    Boolean(valueDeleteTarget),
    () => setValueDeleteTarget(null),
    'variants-value-delete-modal'
  );

  // Live product usage metrics for every variant type & every individual value
  const usageByTypeId = useMemo(() => {
    const map: Record<
      string,
      {
        usedProducts: Product[];
        usedCount: number;
        valueCounts: Record<string, number>;
      }
    > = {};

    for (const vt of sortedTypes) {
      const usedProducts = getProductsUsingVariantType(vt, products, sortedTypes);
      const valueCounts: Record<string, number> = {};
      for (const val of vt.values) {
        valueCounts[val.id] = countProductsUsingVariantValue(vt, val, usedProducts, sortedTypes);
      }
      map[vt.id] = {
        usedProducts,
        usedCount: usedProducts.length,
        valueCounts,
      };
    }

    return map;
  }, [sortedTypes, products]);

  const filterCounts = useMemo(() => {
    let used = 0;
    let unused = 0;
    for (const vt of sortedTypes) {
      if ((usageByTypeId[vt.id]?.usedCount || 0) > 0) used += 1;
      else unused += 1;
    }
    return { all: sortedTypes.length, used, unused };
  }, [sortedTypes, usageByTypeId]);

  const filteredTypes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedTypes.filter((vt) => {
      const usedCount = usageByTypeId[vt.id]?.usedCount || 0;
      if (usageFilter === 'used' && usedCount === 0) return false;
      if (usageFilter === 'unused' && usedCount > 0) return false;

      if (!q) return true;
      if (vt.name.toLowerCase().includes(q)) return true;
      if (vt.unit && vt.unit.toLowerCase().includes(q)) return true;
      return vt.values.some((val) => {
        const display = formatVariantValueDisplay(val, vt.unit, vt.kind).toLowerCase();
        return display.includes(q) || val.label.toLowerCase().includes(q);
      });
    });
  }, [sortedTypes, usageByTypeId, usageFilter, searchQuery]);

  const toggleRowExpand = (typeId: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [typeId]: !prev[typeId] }));
  };

  const persistUpdate = async (
    updated: VariantLibraryType,
    auditAction?: string,
    auditDetails?: string
  ) => {
    await onSaveVariantType({
      ...updated,
      updatedAt: new Date().toISOString(),
    });
    if (onRecordAuditLog && auditAction && auditDetails) {
      onRecordAuditLog(auditAction, 'variants', updated.id, auditDetails);
    }
  };

  const handleToggleActive = async (vt: VariantLibraryType) => {
    if (!canEdit) return;
    const nextActive = !vt.isActive;
    await persistUpdate(
      { ...vt, isActive: nextActive },
      'Variant Type Toggled',
      `${vt.name} → ${nextActive ? 'ON' : 'OFF'}`
    );
  };

  const handleStartRename = (vt: VariantLibraryType) => {
    if (!canEdit) return;
    setEditingTypeId(vt.id);
    setEditingTypeName(vt.name);
    setRenameError(null);
  };

  const handleConfirmRename = async (vt: VariantLibraryType) => {
    const trimmed = editingTypeName.trim();
    if (!trimmed) {
      setRenameError(isBn ? 'নাম খালি রাখা যাবে না' : 'Name cannot be empty');
      return;
    }
    const targetAlias = normalizeTypeAliasKey(trimmed);
    const duplicate = sortedTypes.find(
      (other) =>
        other.id !== vt.id &&
        (other.name.trim().toLowerCase() === trimmed.toLowerCase() ||
          normalizeTypeAliasKey(other.name) === targetAlias)
    );
    if (duplicate) {
      setRenameError(isBn ? 'আগেই আছে' : 'Already exists');
      return;
    }
    setEditingTypeId(null);
    setRenameError(null);
    if (trimmed !== vt.name) {
      await persistUpdate(
        { ...vt, name: trimmed },
        'Variant Type Renamed',
        `${vt.name} → ${trimmed}`
      );
    }
  };

  const handleQuickAddValue = async (vt: VariantLibraryType) => {
    if (!canEdit) return;
    const raw = (quickInputByType[vt.id] || '').trim();
    if (!raw) {
      setQuickErrorByType((prev) => ({
        ...prev,
        [vt.id]: isBn ? 'মান লিখুন' : 'Enter a value',
      }));
      return;
    }

    let label = raw;
    let unit: string | undefined;
    let colorHex: string | undefined;

    if (vt.kind === 'measurement') {
      const selectedUnit = quickUnitByType[vt.id] || vt.unit || 'গ্রাম';
      const parsed = splitMeasurementValueAndUnit(raw, selectedUnit);
      label = parsed.label;
      unit = parsed.unit || selectedUnit;
    } else if (vt.kind === 'color') {
      colorHex = quickColorByType[vt.id] || resolveVariantColorHex(raw);
    }

    const candidateDisplay = formatVariantValueDisplay(
      { label, unit },
      vt.unit,
      vt.kind
    ).toLowerCase();

    const exists = vt.values.some(
      (v) =>
        formatVariantValueDisplay(v, vt.unit, vt.kind).toLowerCase() === candidateDisplay ||
        (v.label.trim().toLowerCase() === label.toLowerCase() && (v.unit || '') === (unit || ''))
    );

    if (exists) {
      setQuickErrorByType((prev) => ({
        ...prev,
        [vt.id]: isBn ? 'আগেই আছে' : 'Already exists',
      }));
      return;
    }

    const newValue: VariantLibraryValue = {
      id: `vtv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      ...(unit ? { unit } : {}),
      ...(colorHex ? { colorHex } : {}),
      order: vt.values.length + 1,
    };

    const nextValuesRaw = [...vt.values, newValue];
    const nextValues =
      vt.kind === 'measurement'
        ? sortMeasurementValuesNaturally(nextValuesRaw, vt.unit)
        : nextValuesRaw.map((v, i) => ({ ...v, order: i + 1 }));

    setQuickInputByType((prev) => ({ ...prev, [vt.id]: '' }));
    setQuickErrorByType((prev) => {
      const copy = { ...prev };
      delete copy[vt.id];
      return copy;
    });

    await persistUpdate(
      { ...vt, values: nextValues },
      'Variant Value Added',
      `${vt.name}: +${formatVariantValueDisplay(newValue, vt.unit, vt.kind)}`
    );
  };

  const requestRemoveValue = (vt: VariantLibraryType, val: VariantLibraryValue) => {
    if (!canEdit) return;
    const displayLabel = formatVariantValueDisplay(val, vt.unit, vt.kind);
    const usedCount =
      usageByTypeId[vt.id]?.valueCounts[val.id] ??
      countProductsUsingVariantValue(vt, val, products, sortedTypes);
    setValueDeleteTarget({ vt, val, displayLabel, usedCount });
  };

  const handleConfirmRemoveValue = async () => {
    if (!valueDeleteTarget || !canEdit) return;
    const { vt, val, displayLabel } = valueDeleteTarget;
    setValueDeleteTarget(null);

    // Strip the value from any products currently referencing it
    if (onUpdateProduct) {
      const affectedProducts = getProductsUsingVariantValue(vt, val, products, sortedTypes);
      for (const prod of affectedProducts) {
        const cleaned = removeVariantValueFromProduct(prod, vt, val, sortedTypes);
        if (cleaned) {
          onUpdateProduct(cleaned);
        }
      }
    }

    const nextValues = vt.values
      .filter((v) => v.id !== val.id)
      .map((v, idx) => ({ ...v, order: idx + 1 }));

    await persistUpdate(
      { ...vt, values: nextValues },
      'Variant Value Removed',
      `${vt.name}: removed value ${displayLabel}`
    );
  };

  const handleMoveValue = async (
    vt: VariantLibraryType,
    fromIndex: number,
    toIndex: number
  ) => {
    if (!canEdit) return;
    if (toIndex < 0 || toIndex >= vt.values.length || fromIndex === toIndex) return;
    const copy = [...vt.values];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);
    const reordered = copy.map((v, idx) => ({ ...v, order: idx + 1 }));
    await persistUpdate({ ...vt, values: reordered });
  };

  const handleSortMeasurement = async (vt: VariantLibraryType) => {
    if (!canEdit) return;
    const sorted = sortMeasurementValuesNaturally(vt.values, vt.unit);
    await persistUpdate({ ...vt, values: sorted });
  };

  const handleOpenUsedProducts = (vt: VariantLibraryType) => {
    if (!onOpenProductsForVariantType) return;
    const usedProducts = usageByTypeId[vt.id]?.usedProducts || [];
    if (usedProducts.length === 0) return;
    onOpenProductsForVariantType({
      typeId: vt.id,
      typeName: vt.name,
      productIds: usedProducts.map((p) => p.id),
    });
  };

  const handleCreateNewType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const cleanName = newTypeName.trim();
    if (!cleanName) {
      setNewTypeError(isBn ? 'টাইপের নাম লিখুন' : 'Enter a type name');
      return;
    }

    const alias = normalizeTypeAliasKey(cleanName);
    const duplicate = sortedTypes.find(
      (t) =>
        t.name.trim().toLowerCase() === cleanName.toLowerCase() ||
        normalizeTypeAliasKey(t.name) === alias
    );
    if (duplicate) {
      setNewTypeError(isBn ? 'আগেই আছে' : 'Already exists');
      return;
    }

    const seenVals = new Set<string>();
    const rawTokens = newTypeInitialValues
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedValues: VariantLibraryValue[] = [];
    rawTokens.forEach((token) => {
      let label = token;
      let unit: string | undefined;
      let colorHex: string | undefined;
      if (newTypeKind === 'measurement') {
        const split = splitMeasurementValueAndUnit(token, newTypeUnit);
        label = split.label;
        unit = split.unit || newTypeUnit;
      } else if (newTypeKind === 'color') {
        colorHex = resolveVariantColorHex(token);
      }
      const key = formatVariantValueDisplay({ label, unit }, newTypeUnit, newTypeKind).toLowerCase();
      if (!key || seenVals.has(key)) return;
      seenVals.add(key);
      parsedValues.push({
        id: `vtv-${Date.now()}-${parsedValues.length + 1}`,
        label,
        ...(unit ? { unit } : {}),
        ...(colorHex ? { colorHex } : {}),
        order: parsedValues.length + 1,
      });
    });

    const finalValues =
      newTypeKind === 'measurement'
        ? sortMeasurementValuesNaturally(parsedValues, newTypeUnit)
        : parsedValues;

    const maxOrder = sortedTypes.reduce((m, t) => Math.max(m, t.order || 0), 0);
    const created: VariantLibraryType = {
      id: `vt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      kind: newTypeKind,
      ...(newTypeKind === 'measurement' ? { unit: newTypeUnit } : {}),
      isActive: true,
      isDefaultStarter: false,
      order: maxOrder + 1,
      values: finalValues,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setIsAddModalOpen(false);
    setNewTypeName('');
    setNewTypeKind('text');
    setNewTypeUnit('গ্রাম');
    setNewTypeInitialValues('');
    setNewTypeError(null);

    await onSaveVariantType(created);
    if (onRecordAuditLog) {
      onRecordAuditLog(
        'Variant Type Created',
        'variants',
        created.id,
        `Created variant type: ${created.name}`
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteTarget.usedCount > 0 || !canEdit) return;
    const { vt } = deleteTarget;
    setDeleteTarget(null);
    await onDeleteVariantType(vt.id);
    if (onRecordAuditLog) {
      onRecordAuditLog(
        'Variant Type Deleted',
        'variants',
        vt.id,
        `Deleted variant type: ${vt.name}`
      );
    }
  };

  const getKindIcon = (kind: VariantTypeKind, sizeClass = 'w-4 h-4') => {
    if (kind === 'color') return <Palette className={`${sizeClass} text-[#0F766E]`} />;
    if (kind === 'measurement') return <Scale className={`${sizeClass} text-[#0F766E]`} />;
    return <Tag className={`${sizeClass} text-[#0F766E]`} />;
  };

  const getKindLabel = (kind: VariantTypeKind) => {
    if (kind === 'color') return isBn ? 'রং' : 'Colour';
    if (kind === 'measurement') return isBn ? 'পরিমাপ' : 'Measurement';
    return isBn ? 'টেক্সট' : 'Text';
  };

  const renderQuickAddForm = (vt: VariantLibraryType, compact = false) => {
    if (!canEdit) return null;
    const activeColorHex = quickColorByType[vt.id] || '#0F766E';
    const activeUnit = quickUnitByType[vt.id] || vt.unit || 'গ্রাম';
    const quickErr = quickErrorByType[vt.id];

    return (
      <div className={compact ? 'space-y-1.5' : 'pt-2 border-t border-slate-100 space-y-1.5'}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleQuickAddValue(vt);
          }}
          className="flex flex-wrap sm:flex-nowrap items-center gap-2"
        >
          {vt.kind === 'color' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <input
                type="color"
                value={activeColorHex}
                onChange={(e) =>
                  setQuickColorByType((prev) => ({
                    ...prev,
                    [vt.id]: e.target.value,
                  }))
                }
                aria-label={isBn ? 'রং বেছে নিন' : 'Pick color'}
                className="w-8 h-8 p-0.5 rounded-lg border border-slate-200 bg-white cursor-pointer shrink-0"
              />
              {!compact && (
                <div className="hidden sm:flex items-center gap-1">
                  {COLOR_PALETTE_PRESETS.slice(0, 5).map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setQuickInputByType((prev) => ({
                          ...prev,
                          [vt.id]: preset.name,
                        }));
                        setQuickColorByType((prev) => ({
                          ...prev,
                          [vt.id]: preset.hex,
                        }));
                      }}
                      title={preset.name}
                      className="w-5 h-5 rounded-full border border-slate-300 cursor-pointer shrink-0"
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          <input
            type="text"
            value={quickInputByType[vt.id] || ''}
            onChange={(e) => {
              const val = e.target.value;
              setQuickInputByType((prev) => ({ ...prev, [vt.id]: val }));
              if (vt.kind === 'color') {
                const inferred = resolveVariantColorHex(val);
                if (inferred !== '#64748B') {
                  setQuickColorByType((prev) => ({ ...prev, [vt.id]: inferred }));
                }
              }
              if (quickErrorByType[vt.id]) {
                setQuickErrorByType((prev) => {
                  const copy = { ...prev };
                  delete copy[vt.id];
                  return copy;
                });
              }
            }}
            placeholder={
              vt.kind === 'color'
                ? isBn
                  ? 'নতুন রং লিখুন (যেমন: মেরুন)'
                  : 'Color name (e.g. Maroon)'
                : vt.kind === 'measurement'
                ? isBn
                  ? 'পরিমাণ লিখুন (যেমন: ৭৫০)'
                  : 'Amount (e.g. 750)'
                : isBn
                ? 'নতুন মান লিখুন'
                : 'Add new value'
            }
            className={`flex-1 min-w-0 ${
              compact ? 'h-8 text-xs' : 'h-9 text-xs sm:text-sm'
            } px-3 rounded-xl border border-slate-200 bg-[#FAF8F2] focus:bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]`}
          />

          {vt.kind === 'measurement' && (
            <select
              value={activeUnit}
              onChange={(e) =>
                setQuickUnitByType((prev) => ({
                  ...prev,
                  [vt.id]: e.target.value,
                }))
              }
              aria-label={isBn ? 'একক নির্বাচন' : 'Select unit'}
              className={`${
                compact ? 'h-8' : 'h-9'
              } px-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#0F766E] cursor-pointer shrink-0`}
            >
              {MEASUREMENT_UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {isBn ? u.labelBn : u.labelEn}
                </option>
              ))}
            </select>
          )}

          <button
            type="submit"
            className={`${
              compact ? 'h-8 px-2.5' : 'h-9 px-3'
            } rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isBn ? 'যোগ' : 'Add'}</span>
          </button>

          {vt.kind === 'measurement' && vt.values.length > 1 && (
            <button
              type="button"
              onClick={() => handleSortMeasurement(vt)}
              title={isBn ? 'ছোট থেকে বড় সাজান' : 'Sort naturally'}
              aria-label={isBn ? 'ছোট থেকে বড় সাজান' : 'Sort naturally'}
              className={`${
                compact ? 'h-8 px-2' : 'h-9 px-2.5'
              } rounded-xl bg-[#FFF9EC] hover:bg-amber-50 text-slate-700 border border-[#EAE0C8] text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer`}
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-[#0F766E]" />
            </button>
          )}
        </form>

        {quickErr && <p className="text-[11px] font-semibold text-red-600">{quickErr}</p>}
      </div>
    );
  };

  return (
    <div className="bg-[#FFF9EC] rounded-2xl p-3 sm:p-5 space-y-4 max-w-full overflow-x-clip">
      {/* Header: Title + View Toggle + New Type */}
      <div className="bg-white rounded-2xl border border-[#EAE0C8] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200/70 flex items-center justify-center shrink-0">
            <Layers className="w-4.5 h-4.5 text-[#0F766E]" />
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
            {isBn ? 'ভ্যারিয়েন্ট' : 'Variants'}
          </h2>
          <span className="px-2 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#EAE0C8] text-xs font-bold text-slate-700 tabular-nums shrink-0">
            {fmtCount(sortedTypes.length, isBn)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View Toggle: Card | Table */}
          <div
            role="group"
            aria-label={isBn ? 'ভিউ নির্বাচন' : 'Select view'}
            className="inline-flex items-center rounded-xl border border-[#EAE0C8] bg-[#FAF8F2] p-0.5"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('card')}
              aria-pressed={viewMode === 'card'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'card'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{isBn ? 'কার্ড' : 'Card'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'টেবিল' : 'Table'}</span>
            </button>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setNewTypeError(null);
                setIsAddModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{isBn ? 'নতুন টাইপ' : 'New Type'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Search + Usage Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#EAE0C8] px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isBn ? 'টাইপ বা মান খুঁজুন…' : 'Search type or value…'}
            aria-label={isBn ? 'টাইপ বা মান খুঁজুন' : 'Search type or value'}
            className="w-full h-9 rounded-xl border border-slate-200 bg-[#FAF8F2] pl-9 pr-8 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label={isBn ? 'ব্যবহার ফিল্টার' : 'Usage filter'}
          className="inline-flex items-center rounded-xl border border-slate-200 bg-[#FAF8F2] p-0.5 shrink-0"
        >
          {(
            [
              { id: 'all', label: isBn ? 'সব' : 'All', count: filterCounts.all },
              { id: 'used', label: isBn ? 'ব্যবহৃত' : 'In Use', count: filterCounts.used },
              { id: 'unused', label: isBn ? 'অব্যবহৃত' : 'Unused', count: filterCounts.unused },
            ] as const
          ).map((opt) => {
            const active = usageFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setUsageFilter(opt.id)}
                aria-pressed={active}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  active
                    ? 'bg-white text-[#0F766E] shadow-xs border border-[#EAE0C8]'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                {opt.label} ({fmtCount(opt.count, isBn)})
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty Search/Filter Result */}
      {filteredTypes.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-[#EAE0C8] px-5 py-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-600">
            {isBn ? 'কোনো ভ্যারিয়েন্ট টাইপ পাওয়া যায়নি।' : 'No matching variant types found.'}
          </p>
        </div>
      ) : viewMode === 'table' ? (
        /* Compact Table View with Expandable Per-Value Sub-Rows */
        <div className="bg-white rounded-2xl border border-[#EAE0C8] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#EAE0C8] bg-[#FAF8F2] text-xs font-bold text-slate-600">
                  <th className="py-2.5 pl-4 pr-3 whitespace-nowrap">
                    {isBn ? 'টাইপের নাম' : 'Type Name'}
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">{isBn ? 'ধরন' : 'Kind'}</th>
                  <th className="py-2.5 px-3">{isBn ? 'মানসমূহ' : 'Values'}</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">
                    {isBn ? 'ব্যবহৃত পণ্য' : 'Products Used'}
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-center">
                    {isBn ? 'অবস্থা' : 'Status'}
                  </th>
                  <th className="py-2.5 pl-3 pr-4 whitespace-nowrap text-right">
                    {isBn ? 'অ্যাকশন' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTypes.map((vt) => {
                  const usage = usageByTypeId[vt.id] || {
                    usedProducts: [],
                    usedCount: 0,
                    valueCounts: {},
                  };
                  const usedCount = usage.usedCount;
                  const isUnused = usedCount === 0;
                  const isExpanded = Boolean(expandedRowIds[vt.id]);
                  const isRenaming = editingTypeId === vt.id;
                  const visibleValues = vt.values.slice(0, 6);
                  const remainingCount = Math.max(0, vt.values.length - visibleValues.length);

                  return (
                    <React.Fragment key={vt.id}>
                      <tr
                        className={`transition-colors hover:bg-[#FFF9EC]/60 ${
                          vt.isActive ? 'bg-white' : 'bg-slate-50/70 opacity-80'
                        }`}
                      >
                        {/* Type Name + Expand Toggle */}
                        <td className="py-2.5 pl-4 pr-3 align-middle">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleRowExpand(vt.id)}
                              aria-expanded={isExpanded}
                              aria-label={
                                isExpanded
                                  ? isBn
                                    ? 'মান তালিকা বন্ধ করুন'
                                    : 'Collapse values'
                                  : isBn
                                    ? 'প্রতিটি মানের ব্যবহার দেখুন'
                                    : 'Expand value usage'
                              }
                              title={
                                isExpanded
                                  ? isBn
                                    ? 'সঙ্কুচিত করুন'
                                    : 'Collapse'
                                  : isBn
                                    ? 'প্রতিটি মানের ব্যবহার দেখুন'
                                    : 'Expand per-value usage'
                              }
                              className="w-6 h-6 rounded-md text-slate-400 hover:text-[#0F766E] hover:bg-teal-50 inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-[#0F766E]" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>

                            <div className="w-7 h-7 rounded-lg bg-[#FFF9EC] border border-[#EAE0C8] flex items-center justify-center shrink-0">
                              {getKindIcon(vt.kind, 'w-3.5 h-3.5')}
                            </div>

                            {isRenaming ? (
                              <div className="flex flex-col gap-1 min-w-[160px]">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={editingTypeName}
                                    onChange={(e) => {
                                      setEditingTypeName(e.target.value);
                                      setRenameError(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleConfirmRename(vt);
                                      } else if (e.key === 'Escape') {
                                        setEditingTypeId(null);
                                        setRenameError(null);
                                      }
                                    }}
                                    autoFocus
                                    className="h-7 px-2 text-xs font-bold rounded-md border border-[#0F766E] bg-white text-slate-900 min-w-0 flex-1 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmRename(vt)}
                                    aria-label={isBn ? 'নাম সেভ করুন' : 'Save name'}
                                    className="h-7 w-7 rounded-md bg-[#0F766E] text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTypeId(null);
                                      setRenameError(null);
                                    }}
                                    aria-label={isBn ? 'বাতিল করুন' : 'Cancel rename'}
                                    className="h-7 w-7 rounded-md bg-slate-100 text-slate-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                {renameError && (
                                  <span className="text-[11px] font-semibold text-red-600">
                                    {renameError}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => toggleRowExpand(vt.id)}
                                className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer group"
                              >
                                <span className="font-bold text-slate-900 group-hover:text-[#0F766E] transition-colors truncate">
                                  {vt.name}
                                </span>
                                {isUnused && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold shrink-0">
                                    {isBn ? 'অব্যবহৃত' : 'Unused'}
                                  </span>
                                )}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Kind (+ Unit for Measurement) */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap text-slate-700 font-medium">
                          <span>{getKindLabel(vt.kind)}</span>
                          {vt.kind === 'measurement' && vt.unit && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] font-semibold text-slate-700">
                              {vt.unit}
                            </span>
                          )}
                        </td>

                        {/* Values as Compact Chips */}
                        <td className="py-2.5 px-3 align-middle">
                          <div className="flex flex-wrap items-center gap-1 max-w-[340px]">
                            {vt.values.length === 0 ? (
                              <span className="text-xs text-slate-400">
                                {isBn ? 'কোনো মান নেই' : 'No values'}
                              </span>
                            ) : (
                              <>
                                {visibleValues.map((val) => {
                                  const displayLabel = formatVariantValueDisplay(
                                    val,
                                    vt.unit,
                                    vt.kind
                                  );
                                  const swatchHex =
                                    vt.kind === 'color'
                                      ? resolveVariantColorHex(val.label, val.colorHex)
                                      : undefined;
                                  return (
                                    <span
                                      key={val.id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-[#FFFDF8] text-[11px] font-semibold text-slate-700"
                                    >
                                      {swatchHex && (
                                        <span
                                          className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                          style={{ backgroundColor: swatchHex }}
                                        />
                                      )}
                                      <span>{displayLabel}</span>
                                    </span>
                                  );
                                })}
                                {remainingCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleRowExpand(vt.id)}
                                    className="px-1.5 py-0.5 rounded-md bg-teal-50 text-[#0F766E] text-[11px] font-bold hover:bg-teal-100 cursor-pointer tabular-nums"
                                  >
                                    +{fmtCount(remainingCount, isBn)}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>

                        {/* Products Used (Clickable link when > 0) */}
                        <td className="py-2.5 px-3 align-middle text-right whitespace-nowrap tabular-nums">
                          {usedCount > 0 && onOpenProductsForVariantType ? (
                            <button
                              type="button"
                              onClick={() => handleOpenUsedProducts(vt)}
                              title={
                                isBn
                                  ? `"${vt.name}" ব্যবহৃত পণ্যগুলো দেখুন`
                                  : `View products using "${vt.name}"`
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0F766E] border border-teal-200/80 text-xs font-bold transition-colors cursor-pointer"
                            >
                              <span>
                                {isBn ? `${toBn(usedCount)}টি পণ্য` : `${usedCount} products`}
                              </span>
                              <ArrowUpRight className="w-3 h-3 shrink-0" />
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
                              {isBn ? `${toBn(usedCount)}টি` : usedCount}
                            </span>
                          )}
                        </td>

                        {/* Status Switch */}
                        <td className="py-2.5 px-3 align-middle text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={vt.isActive}
                              disabled={!canEdit}
                              onClick={() => handleToggleActive(vt)}
                              title={
                                vt.isActive
                                  ? isBn
                                    ? 'চালু'
                                    : 'Active'
                                  : isBn
                                    ? 'বন্ধ'
                                    : 'Inactive'
                              }
                              aria-label={`${vt.name} ${isBn ? 'চালু বা বন্ধ' : 'toggle status'}`}
                              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                                vt.isActive ? 'bg-[#0F766E]' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                  vt.isActive ? 'translate-x-[18px]' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            <span className="text-[11px] font-semibold text-slate-600 min-w-[26px] text-left">
                              {vt.isActive ? (isBn ? 'চালু' : 'On') : isBn ? 'বন্ধ' : 'Off'}
                            </span>
                          </div>
                        </td>

                        {/* Actions: Rename + Delete */}
                        <td className="py-2.5 pl-3 pr-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleStartRename(vt)}
                                title={isBn ? 'নাম পরিবর্তন' : 'Rename'}
                                aria-label={isBn ? 'নাম পরিবর্তন' : 'Rename'}
                                className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[#0F766E] hover:border-teal-200 hover:bg-teal-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ vt, usedCount })}
                                title={isBn ? 'ডিলিট' : 'Delete'}
                                aria-label={isBn ? 'ডিলিট' : 'Delete'}
                                className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Sub-Row: Every Value with its Own Product Count + Quick Add */}
                      {isExpanded && (
                        <tr className="bg-[#FAF8F2]/80">
                          <td colSpan={6} className="px-4 sm:px-6 py-3 border-t border-slate-100">
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-700">
                                  {isBn
                                    ? `"${vt.name}" এর মানসমূহ ও পণ্যে ব্যবহার (${toBn(vt.values.length)})`
                                    : `Values in "${vt.name}" & product usage (${vt.values.length})`}
                                </span>
                                {usedCount > 0 && onOpenProductsForVariantType && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenUsedProducts(vt)}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
                                  >
                                    <span>
                                      {isBn
                                        ? `সব ${toBn(usedCount)}টি পণ্য দেখুন`
                                        : `View all ${usedCount} products`}
                                    </span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              {vt.values.length === 0 ? (
                                <p className="text-xs text-slate-500">
                                  {isBn ? 'এখনো কোনো মান যোগ করা হয়নি।' : 'No values added yet.'}
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                  {vt.values.map((val, idx) => {
                                    const displayLabel = formatVariantValueDisplay(
                                      val,
                                      vt.unit,
                                      vt.kind
                                    );
                                    const swatchHex =
                                      vt.kind === 'color'
                                        ? resolveVariantColorHex(val.label, val.colorHex)
                                        : undefined;
                                    const valCount = usage.valueCounts[val.id] || 0;

                                    return (
                                      <div
                                        key={val.id}
                                        className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE0C8] bg-white px-3 py-2"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          {swatchHex && (
                                            <span
                                              className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                                              style={{ backgroundColor: swatchHex }}
                                            />
                                          )}
                                          <span className="font-semibold text-slate-800 truncate">
                                            {displayLabel}
                                          </span>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <span
                                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                                              valCount > 0
                                                ? 'bg-teal-50 text-[#0F766E]'
                                                : 'bg-slate-100 text-slate-500'
                                            }`}
                                          >
                                            {isBn
                                              ? `${toBn(valCount)}টি পণ্য`
                                              : `${valCount} ${valCount === 1 ? 'product' : 'products'}`}
                                          </span>

                                          {canEdit && (
                                            <div className="inline-flex items-center gap-0.5 pl-1 border-l border-slate-200">
                                              {idx > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleMoveValue(vt, idx, idx - 1)}
                                                  title={isBn ? 'আগে সরান' : 'Move left'}
                                                  aria-label={isBn ? 'আগে সরান' : 'Move left'}
                                                  className="w-5 h-5 rounded text-slate-400 hover:text-[#0F766E] inline-flex items-center justify-center cursor-pointer"
                                                >
                                                  <ChevronLeft className="w-3 h-3" />
                                                </button>
                                              )}
                                              {idx < vt.values.length - 1 && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleMoveValue(vt, idx, idx + 1)}
                                                  title={isBn ? 'পরে সরান' : 'Move right'}
                                                  aria-label={isBn ? 'পরে সরান' : 'Move right'}
                                                  className="w-5 h-5 rounded text-slate-400 hover:text-[#0F766E] inline-flex items-center justify-center cursor-pointer"
                                                >
                                                  <ChevronRight className="w-3 h-3" />
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                onClick={() => requestRemoveValue(vt, val)}
                                                title={isBn ? `${displayLabel} মুছুন` : `Remove ${displayLabel}`}
                                                aria-label={isBn ? `${displayLabel} মুছুন` : `Remove ${displayLabel}`}
                                                className="w-5 h-5 rounded text-slate-400 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                                              >
                                                <X className="w-3 h-3" />
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {renderQuickAddForm(vt, true)}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Preserved Card View with Per-Value Counts, Unused Marker, Clickable Link & Safer Delete */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredTypes.map((vt) => {
            const usage = usageByTypeId[vt.id] || {
              usedProducts: [],
              usedCount: 0,
              valueCounts: {},
            };
            const usedCount = usage.usedCount;
            const isUnused = usedCount === 0;
            const isRenaming = editingTypeId === vt.id;

            return (
              <section
                key={vt.id}
                className={`bg-white rounded-2xl border transition-all p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  vt.isActive
                    ? 'border-[#EAE0C8] shadow-xs'
                    : 'border-slate-200 bg-slate-50/70 opacity-80'
                }`}
              >
                {/* Card Top Row */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] flex items-center justify-center shrink-0">
                        {getKindIcon(vt.kind)}
                      </div>

                      {isRenaming ? (
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingTypeName}
                              onChange={(e) => {
                                setEditingTypeName(e.target.value);
                                setRenameError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleConfirmRename(vt);
                                } else if (e.key === 'Escape') {
                                  setEditingTypeId(null);
                                  setRenameError(null);
                                }
                              }}
                              autoFocus
                              className="h-8 px-2.5 text-sm font-bold rounded-lg border border-[#0F766E] bg-white text-slate-900 min-w-0 flex-1 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleConfirmRename(vt)}
                              aria-label={isBn ? 'নাম সেভ করুন' : 'Save name'}
                              className="h-8 w-8 rounded-lg bg-[#0F766E] text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTypeId(null);
                                setRenameError(null);
                              }}
                              aria-label={isBn ? 'বাতিল করুন' : 'Cancel rename'}
                              className="h-8 w-8 rounded-lg bg-slate-100 text-slate-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {renameError && (
                            <p className="text-[11px] font-semibold text-red-600">{renameError}</p>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <h3 className="text-base font-extrabold text-slate-900 truncate">
                            {vt.name}
                          </h3>
                          {vt.kind === 'measurement' && vt.unit && (
                            <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] font-bold text-slate-700">
                              {vt.unit}
                            </span>
                          )}
                          {isUnused && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-500">
                              {isBn ? 'অব্যবহৃত' : 'Unused'}
                            </span>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleStartRename(vt)}
                              title={isBn ? 'নাম পরিবর্তন' : 'Rename'}
                              aria-label={isBn ? 'নাম পরিবর্তন' : 'Rename'}
                              className="w-7 h-7 rounded-lg text-slate-400 hover:text-[#0F766E] hover:bg-teal-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Card Actions: Clickable Usage Link + Switch + Delete */}
                    <div className="flex items-center gap-2 shrink-0">
                      {usedCount > 0 && onOpenProductsForVariantType ? (
                        <button
                          type="button"
                          onClick={() => handleOpenUsedProducts(vt)}
                          title={
                            isBn
                              ? `"${vt.name}" ব্যবহৃত পণ্যগুলো দেখুন`
                              : `View products using "${vt.name}"`
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums border bg-teal-50 hover:bg-teal-100 text-[#0F766E] border-teal-200 transition-colors cursor-pointer"
                        >
                          <Package className="w-3 h-3 shrink-0" />
                          <span>
                            {isBn
                              ? `${toBn(usedCount)}টি পণ্যে ব্যবহৃত`
                              : `${usedCount} products`}
                          </span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums border bg-slate-50 text-slate-500 border-slate-200">
                          <Package className="w-3 h-3 shrink-0" />
                          <span>
                            {isBn
                              ? `${toBn(usedCount)}টি পণ্যে ব্যবহৃত`
                              : `${usedCount} products`}
                          </span>
                        </span>
                      )}

                      <button
                        type="button"
                        role="switch"
                        aria-checked={vt.isActive}
                        disabled={!canEdit}
                        onClick={() => handleToggleActive(vt)}
                        title={
                          vt.isActive
                            ? isBn
                              ? 'চালু'
                              : 'Active'
                            : isBn
                              ? 'বন্ধ'
                              : 'Inactive'
                        }
                        aria-label={`${vt.name} ${isBn ? 'চালু বা বন্ধ' : 'toggle status'}`}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                          vt.isActive ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            vt.isActive ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>

                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ vt, usedCount })}
                          title={isBn ? 'ডিলিট' : 'Delete'}
                          aria-label={isBn ? 'ডিলিট' : 'Delete'}
                          className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Value Chips (Per-Value Count + Reorder + Confirmed Remove) */}
                  <div className="flex flex-wrap items-center gap-2 min-h-[38px]">
                    {vt.values.length === 0 ? (
                      <span className="text-xs font-medium text-slate-400">
                        {isBn ? 'কোনো মান নেই' : 'No values yet'}
                      </span>
                    ) : (
                      vt.values.map((val, idx) => {
                        const displayLabel = formatVariantValueDisplay(
                          val,
                          vt.unit,
                          vt.kind
                        );
                        const swatchHex =
                          vt.kind === 'color'
                            ? resolveVariantColorHex(val.label, val.colorHex)
                            : undefined;
                        const valCount = usage.valueCounts[val.id] || 0;

                        return (
                          <div
                            key={val.id}
                            draggable={canEdit}
                            onDragStart={() => setDragChip({ typeId: vt.id, index: idx })}
                            onDragOver={(e) => {
                              if (dragChip && dragChip.typeId === vt.id) {
                                e.preventDefault();
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (dragChip && dragChip.typeId === vt.id) {
                                handleMoveValue(vt, dragChip.index, idx);
                                setDragChip(null);
                              }
                            }}
                            onDragEnd={() => setDragChip(null)}
                            className={`group inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                              vt.isActive
                                ? 'bg-[#FFFDF8] border-slate-200 text-slate-800 hover:border-[#0F766E]/60'
                                : 'bg-white border-slate-200 text-slate-500'
                            }`}
                          >
                            {swatchHex && (
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: swatchHex }}
                              />
                            )}
                            <span>{displayLabel}</span>

                            <span
                              title={
                                isBn
                                  ? `${toBn(valCount)}টি পণ্যে ব্যবহৃত`
                                  : `Used in ${valCount} ${valCount === 1 ? 'product' : 'products'}`
                              }
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums leading-none ${
                                valCount > 0
                                  ? 'bg-teal-50 text-[#0F766E]'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              {fmtCount(valCount, isBn)}
                            </span>

                            {canEdit && (
                              <div className="inline-flex items-center gap-0.5 pl-1 border-l border-slate-200/80 ml-0.5">
                                {idx > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleMoveValue(vt, idx, idx - 1)}
                                    title={isBn ? 'আগে সরান' : 'Move left'}
                                    aria-label={isBn ? 'আগে সরান' : 'Move left'}
                                    className="w-5 h-5 rounded text-slate-400 hover:text-[#0F766E] inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <ChevronLeft className="w-3 h-3" />
                                  </button>
                                )}
                                {idx < vt.values.length - 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleMoveValue(vt, idx, idx + 1)}
                                    title={isBn ? 'পরে সরান' : 'Move right'}
                                    aria-label={isBn ? 'পরে সরান' : 'Move right'}
                                    className="w-5 h-5 rounded text-slate-400 hover:text-[#0F766E] inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <ChevronRight className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => requestRemoveValue(vt, val)}
                                  title={isBn ? `${displayLabel} মুছুন` : `Remove ${displayLabel}`}
                                  aria-label={isBn ? `${displayLabel} মুছুন` : `Remove ${displayLabel}`}
                                  className="w-5 h-5 rounded text-slate-400 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Quick-Add Value Input */}
                {renderQuickAddForm(vt, false)}
              </section>
            );
          })}
        </div>
      )}

      {/* Add New Type Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-[#EAE0C8] shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4.5 h-4.5 text-[#0F766E]" />
                <h3 className="text-base font-extrabold text-slate-900">
                  {isBn ? 'নতুন ভ্যারিয়েন্ট টাইপ' : 'New Variant Type'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateNewType} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'টাইপের নাম *' : 'Type Name *'}
                </label>
                <input
                  type="text"
                  value={newTypeName}
                  onChange={(e) => {
                    setNewTypeName(e.target.value);
                    setNewTypeError(null);
                  }}
                  placeholder={isBn ? 'যেমন: ফ্লেভার / ওজন / সাইজ' : 'e.g. Flavour / Weight / Size'}
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'ধরন' : 'Kind'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'text' as const, label: isBn ? 'টেক্সট' : 'Text', icon: Tag },
                    { id: 'color' as const, label: isBn ? 'রং' : 'Colour', icon: Palette },
                    { id: 'measurement' as const, label: isBn ? 'পরিমাপ' : 'Measurement', icon: Scale },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = newTypeKind === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewTypeKind(opt.id)}
                        className={`py-2.5 px-2 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                          active
                            ? 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-[#FFF9EC]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {newTypeKind === 'measurement' && (
                <div className="space-y-1.5">
                  <label htmlFor="new-variant-unit-select" className="block text-xs font-bold text-slate-700">
                    {isBn ? 'পরিমাপের একক' : 'Measurement Unit'}
                  </label>
                  <select
                    id="new-variant-unit-select"
                    value={newTypeUnit}
                    onChange={(e) => setNewTypeUnit(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-semibold rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    {MEASUREMENT_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {isBn ? u.labelBn : u.labelEn}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'প্রাথমিক মান (কমা দিয়ে আলাদা)' : 'Initial Values (comma separated)'}
                </label>
                <input
                  type="text"
                  value={newTypeInitialValues}
                  onChange={(e) => setNewTypeInitialValues(e.target.value)}
                  placeholder={
                    newTypeKind === 'measurement'
                      ? isBn
                        ? `যেমন: ২৫০, ৫০০, ১ ${newTypeUnit}`
                        : 'e.g. 250, 500, 1000'
                      : newTypeKind === 'color'
                      ? isBn
                        ? 'যেমন: কালো, লাল, নীল'
                        : 'e.g. Black, Red, Blue'
                      : isBn
                      ? 'যেমন: ছোট, মাঝারি, বড়'
                      : 'e.g. S, M, L, XL'
                  }
                  className="w-full h-10 px-3 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {newTypeError && (
                <p className="text-xs font-semibold text-red-600">{newTypeError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="h-10 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'তৈরি করুন' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Type Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-[#EAE0C8] shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  deleteTarget.usedCount > 0
                    ? 'bg-amber-50 text-[#F2A007]'
                    : 'bg-red-50 text-red-600'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-extrabold text-slate-900">
                  {deleteTarget.usedCount > 0
                    ? isBn
                      ? 'ডিলিট করা যাবে না'
                      : 'Cannot Delete Type'
                    : isBn
                    ? `"${deleteTarget.vt.name}" ডিলিট করবেন?`
                    : `Delete "${deleteTarget.vt.name}"?`}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {deleteTarget.usedCount > 0
                    ? isBn
                      ? `এই টাইপটি ${toBn(deleteTarget.usedCount)}টি পণ্যে ব্যবহৃত হচ্ছে — তাই ডিলিট করা যাবে না। চাইলে সুইচটি বন্ধ করে রাখুন।`
                      : `This type is currently used by ${deleteTarget.usedCount} products. Switch it off instead.`
                    : isBn
                    ? 'এটি কোনো পণ্যে ব্যবহৃত হয়নি। ডিলিট করলে ভ্যারিয়েন্ট লাইব্রেরি থেকে স্থায়ীভাবে মুছে যাবে।'
                    : 'No products use this type. Deleting removes it from the library.'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {deleteTarget.usedCount > 0
                  ? isBn
                    ? 'বুঝেছি'
                    : 'Close'
                  : isBn
                  ? 'বাতিল'
                  : 'Cancel'}
              </button>

              {deleteTarget.usedCount > 0 && deleteTarget.vt.isActive && (
                <button
                  type="button"
                  onClick={() => {
                    const target = deleteTarget.vt;
                    setDeleteTarget(null);
                    handleToggleActive(target);
                  }}
                  className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'বন্ধ করুন' : 'Turn Off'}
                </button>
              )}

              {deleteTarget.usedCount === 0 && (
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'হ্যাঁ, ডিলিট করুন' : 'Delete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Safer Value Removal Confirmation Modal */}
      {valueDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-[#EAE0C8] shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  valueDeleteTarget.usedCount > 0
                    ? 'bg-amber-50 text-amber-600'
                    : 'bg-red-50 text-red-600'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <h3 className="text-base font-extrabold text-slate-900">
                  {isBn
                    ? `"${valueDeleteTarget.displayLabel}" মানটি সরিয়ে ফেলবেন?`
                    : `Remove value "${valueDeleteTarget.displayLabel}"?`}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {valueDeleteTarget.usedCount > 0
                    ? isBn
                      ? `এই মানটি বর্তমানে ${toBn(valueDeleteTarget.usedCount)}টি পণ্যে ব্যবহৃত হচ্ছে। নিশ্চিত করলে "${valueDeleteTarget.vt.name}" থেকে এবং সেই ${toBn(valueDeleteTarget.usedCount)}টি পণ্য থেকেও "${valueDeleteTarget.displayLabel}" মানটি সরিয়ে ফেলা হবে।`
                      : `This value is currently used in ${valueDeleteTarget.usedCount} ${
                          valueDeleteTarget.usedCount === 1 ? 'product' : 'products'
                        }. Confirming will remove "${valueDeleteTarget.displayLabel}" from "${
                          valueDeleteTarget.vt.name
                        }" and from those ${valueDeleteTarget.usedCount} ${
                          valueDeleteTarget.usedCount === 1 ? 'product' : 'products'
                        }.`
                    : isBn
                    ? `"${valueDeleteTarget.displayLabel}" কোনো পণ্যে ব্যবহৃত হয়নি। এটি "${valueDeleteTarget.vt.name}" থেকে সরিয়ে ফেলা হবে।`
                    : `"${valueDeleteTarget.displayLabel}" is not used in any product and will be removed from "${valueDeleteTarget.vt.name}".`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setValueDeleteTarget(null)}
                className="h-9 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoveValue}
                className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                {valueDeleteTarget.usedCount > 0
                  ? isBn
                    ? 'হ্যাঁ, পণ্যসহ সরান'
                    : 'Yes, Remove Everywhere'
                  : isBn
                  ? 'হ্যাঁ, সরান'
                  : 'Yes, Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminVariants;
