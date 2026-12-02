import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  ExternalLink,
  Layers,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { ActivityLog, ActivityLogEntityType, Order, StaffUser, UserRole } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { resolveOrderByAnyId } from '../../utils/orderIntegrityAudit';
import { ActivityLogCharts } from './activity-logs/ActivityLogCharts';
import { ActivityLogRetentionCard } from './activity-logs/ActivityLogRetentionCard';
import {
  buildActivityLogsCsv,
  classifyActionType,
  computeEntryDateBounds,
  computeWeeklySummary,
  detectSuspiciousLogs,
  extractBeforeAfterDiff,
  formatCount,
  formatDhakaAbsolute,
  formatRelativeTime,
  getActorIdentity,
  getDhakaDateKey,
  getModuleLabel,
  groupConsecutiveBursts,
  isSensitiveActivity,
  normalizeModuleKey,
  printDayActivityLogs,
  resolveEntityJumpTarget,
  triggerCsvDownload,
  WIRED_COVERAGE_POINTS_BN,
  WIRED_COVERAGE_POINTS_EN,
  type BurstLogRow,
} from './activity-logs/activityLogUtils';
import {
  formatActivityLogAction,
  formatActivityLogDetails,
  humanizeFieldKey,
} from '../../utils/activityLogFormatter';

export interface ActivityLogJumpPayload {
  entityType: ActivityLogEntityType;
  entityId: string;
}

interface AdminActivityLogsProps {
  logs: ActivityLog[];
  orders?: Order[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  cacheScope?: string;
  onNavigateToEntity?: (payload: ActivityLogJumpPayload) => void;
  onLogsDeleted?: (deletedIds: string[], tombstone: ActivityLog) => void;
}

type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

export const AdminActivityLogs: React.FC<AdminActivityLogsProps> = ({
  logs,
  orders = [],
  currentRole,
  currentStaff,
  onNavigateToEntity,
  onLogsDeleted,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');
  const [actionTypeFilter, setActionTypeFilter] = useState('all');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [onlySuspicious, setOnlySuspicious] = useState(false);

  // Pagination (preserved: 25 / 50 / 100 + Prev / Next)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Row & burst expansion state + mobile bottom-sheet filters + responsive detail modal
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(() => new Set());
  const [expandedBurstIds, setExpandedBurstIds] = useState<Set<string>>(() => new Set());
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selectedDetailLog, setSelectedDetailLog] = useState<ActivityLog | null>(null);

  // Print-a-day picker state
  const [printPickerOpen, setPrintPickerOpen] = useState(false);
  const latestLogDhakaDate = useMemo(() => {
    for (const l of logs) {
      const k = getDhakaDateKey(l.timestamp);
      if (k) return k;
    }
    return getDhakaDateKey(new Date().toISOString());
  }, [logs]);
  const [printDateYmd, setPrintDateYmd] = useState<string>(latestLogDhakaDate);

  useEffect(() => {
    if (!printDateYmd && latestLogDhakaDate) {
      setPrintDateYmd(latestLogDhakaDate);
    }
  }, [latestLogDhakaDate, printDateYmd]);

  // Live arrival tracking: entries arriving AFTER initial load show a subtle "নতুন" hint
  const seenInitialIdsRef = useRef<Set<string> | null>(null);
  const [liveNewIds, setLiveNewIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (seenInitialIdsRef.current === null) {
      if (logs.length > 0) {
        seenInitialIdsRef.current = new Set(logs.map((l) => l.id));
      }
      return;
    }
    const newlyArrived: string[] = [];
    for (const l of logs) {
      if (l?.id && !seenInitialIdsRef.current.has(l.id)) {
        seenInitialIdsRef.current.add(l.id);
        newlyArrived.push(l.id);
      }
    }
    if (newlyArrived.length > 0) {
      setLiveNewIds((prev) => {
        const next = new Set(prev);
        newlyArrived.forEach((id) => next.add(id));
        return next;
      });
    }
  }, [logs]);

  // Always sort newest-first safely without mutating prop array
  const sortedLogs = useMemo(() => {
    return [...logs].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [logs]);

  // Top summary & coverage metadata
  const weeklySummary = useMemo(
    () => computeWeeklySummary(sortedLogs, currentStaff, Date.now(), isBn),
    [sortedLogs, currentStaff, isBn]
  );

  const dateBounds = useMemo(() => computeEntryDateBounds(sortedLogs, isBn), [sortedLogs, isBn]);

  // Computed suspicious flags ("নজর দিন") across real entries
  const suspiciousMap = useMemo(() => detectSuspiciousLogs(sortedLogs), [sortedLogs]);

  // Dropdown options with exact real counts (never hardcoded or duplicated)
  const moduleOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of sortedLogs) {
      const k = normalizeModuleKey(l.module);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({
        key,
        label: getModuleLabel(key, isBn),
        count,
      }));
  }, [sortedLogs, isBn]);

  const actorOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; isMuse: boolean; count: number }>();
    for (const l of sortedLogs) {
      const id = getActorIdentity(l, isBn);
      const prev = map.get(id.key);
      if (prev) {
        prev.count += 1;
      } else {
        map.set(id.key, { key: id.key, label: id.label, isMuse: id.isMuse, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.isMuse && !b.isMuse) return -1;
      if (!a.isMuse && b.isMuse) return 1;
      return b.count - a.count;
    });
  }, [sortedLogs, isBn]);

  const actionTypeOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const l of sortedLogs) {
      const info = classifyActionType(l, isBn);
      const prev = map.get(info.key);
      if (prev) prev.count += 1;
      else map.set(info.key, { key: info.key, label: info.label, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [sortedLogs, isBn]);

  // Active filter detection
  const activeFilterCount =
    (moduleFilter !== 'all' ? 1 : 0) +
    (actorFilter !== 'all' ? 1 : 0) +
    (actionTypeFilter !== 'all' ? 1 : 0) +
    (datePreset !== 'all' ? 1 : 0) +
    (onlySuspicious ? 1 : 0);

  const hasActiveFilters = searchQuery.trim().length > 0 || activeFilterCount > 0;

  const clearAllFilters = () => {
    setSearchQuery('');
    setModuleFilter('all');
    setActorFilter('all');
    setActionTypeFilter('all');
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setOnlySuspicious(false);
    setCurrentPage(1);
  };

  // Apply all filters cleanly
  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayDhaka = getDhakaDateKey(new Date().toISOString());
    const nowMs = Date.now();

    return sortedLogs.filter((log) => {
      if (onlySuspicious && !suspiciousMap.has(log.id)) {
        return false;
      }

      if (moduleFilter !== 'all' && normalizeModuleKey(log.module) !== moduleFilter) {
        return false;
      }

      if (actorFilter !== 'all') {
        const actor = getActorIdentity(log, isBn);
        if (actor.key !== actorFilter) return false;
      }

      if (actionTypeFilter !== 'all') {
        if (classifyActionType(log, isBn).key !== actionTypeFilter) return false;
      }

      if (datePreset !== 'all') {
        const entryDay = getDhakaDateKey(log.timestamp);
        const entryMs = Date.parse(log.timestamp);
        if (datePreset === 'today') {
          if (entryDay !== todayDhaka) return false;
        } else if (datePreset === '7d') {
          if (Number.isNaN(entryMs) || nowMs - entryMs > 7 * 24 * 60 * 60 * 1000) return false;
        } else if (datePreset === '30d') {
          if (Number.isNaN(entryMs) || nowMs - entryMs > 30 * 24 * 60 * 60 * 1000) return false;
        } else if (datePreset === 'custom') {
          if (customStartDate && entryDay && entryDay < customStartDate) return false;
          if (customEndDate && entryDay && entryDay > customEndDate) return false;
        }
      }

      if (q) {
        const haystack = [
          log.id,
          log.staffName,
          log.staffEmail,
          log.staffRole,
          log.module,
          getModuleLabel(log.module, isBn),
          log.action,
          formatActivityLogAction(log.action, isBn),
          log.details,
          formatActivityLogDetails(log, isBn),
          log.targetId,
          log.orderId,
          log.productId,
          log.ipAddress,
          log.device,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    sortedLogs,
    searchQuery,
    moduleFilter,
    actorFilter,
    actionTypeFilter,
    datePreset,
    customStartDate,
    customEndDate,
    onlySuspicious,
    suspiciousMap,
  ]);

  // Reset to page 1 when filters or page size change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    moduleFilter,
    actorFilter,
    actionTypeFilter,
    datePreset,
    customStartDate,
    customEndDate,
    onlySuspicious,
    pageSize,
  ]);

  // Collapse consecutive identical actor+action bursts into expandable group rows
  const groupedRows = useMemo(() => groupConsecutiveBursts(filteredLogs), [filteredLogs]);

  const totalPages = Math.max(1, Math.ceil(groupedRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return groupedRows.slice(start, start + pageSize);
  }, [groupedRows, safePage, pageSize]);

  const visibleEntryCount = useMemo(() => {
    return paginatedRows.reduce(
      (sum, row) => sum + (row.type === 'burst' ? row.count : 1),
      0
    );
  }, [paginatedRows]);

  const toggleRowExpand = (id: string) => {
    setExpandedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleBurstExpand = (burstId: string) => {
    setExpandedBurstIds((prev) => {
      const next = new Set(prev);
      if (next.has(burstId)) next.delete(burstId);
      else next.add(burstId);
      return next;
    });
  };

  const handleExportFilteredCsv = () => {
    if (filteredLogs.length === 0) return;
    const csv = buildActivityLogsCsv(filteredLogs, isBn);
    const suffix = hasActiveFilters ? 'filtered' : 'all';
    triggerCsvDownload(csv, `kenax-activity-logs-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const handlePrintDay = () => {
    if (!printDateYmd) return;
    printDayActivityLogs(sortedLogs, printDateYmd, isBn);
    setPrintPickerOpen(false);
  };

  const handleJump = (log: ActivityLog) => {
    const target = resolveEntityJumpTarget(log, isBn);
    if (target && onNavigateToEntity) {
      onNavigateToEntity({ entityType: target.entityType, entityId: target.entityId });
    }
  };

  const handleActorClick = (log: ActivityLog) => {
    const actor = getActorIdentity(log, isBn);
    setActorFilter((prev) => (prev === actor.key ? 'all' : actor.key));
  };

  const renderModuleTag = (rawModule: string) => {
    const key = normalizeModuleKey(rawModule);
    const label = getModuleLabel(key, isBn);
    let cls = 'bg-slate-100 text-slate-700 border-slate-200';
    if (key === 'orders' || key === 'permissions' || key === 'roles') {
      cls = 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25';
    } else if (key === 'accounting' || key === 'costs' || key === 'payments') {
      cls = 'bg-[#FFF9EC] text-amber-900 border-[#F2A007]/45';
    } else if (key === 'auth' || key === 'maintenance') {
      cls = 'bg-rose-50 text-rose-800 border-rose-200';
    } else if (key === 'products' || key === 'inventory') {
      cls = 'bg-teal-50 text-teal-900 border-teal-200';
    }
    return (
      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${cls}`}>
        {label}
      </span>
    );
  };

  const renderExpandedDetails = (log: ActivityLog) => {
    const diffs = extractBeforeAfterDiff(log, isBn);
    const jumpTarget = resolveEntityJumpTarget(log, isBn);
    const suspiciousReasons = suspiciousMap.get(log.id) || [];

    return (
      <div className="p-3.5 sm:p-4 rounded-xl bg-[#FFF9EC]/75 border border-[#F2A007]/30 space-y-3 text-xs">
        {/* Human-readable full detail text */}
        <div className="space-y-1">
          <div className="text-[11px] font-bold text-slate-500">{t('পূর্ণ বিবরণ', 'Full Details')}</div>
          <p className="text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
            {formatActivityLogDetails(log, isBn) || '—'}
          </p>
        </div>

        {/* Before -> After diff table */}
        {diffs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500">{t('আগে → পরে', 'Before → After')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {diffs.map((item, idx) => (
                <div
                  key={`${log.id}-diff-${idx}`}
                  className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-col gap-1"
                >
                  <span className="text-[10px] font-bold text-slate-500 tracking-wide">
                    {humanizeFieldKey(item.field, isBn)}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap text-xs">
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 line-through break-all">
                      {item.before}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span className="px-1.5 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] font-bold break-all">
                      {item.after}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Suspicious reasons */}
        {suspiciousReasons.length > 0 && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{t('নজর দিন', 'Attention')}</span>
            </div>
            <ul className="list-disc pl-4 space-y-0.5">
              {suspiciousReasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Meta strip + Working Jump Link */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F2A007]/25">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 font-mono">
            <span>ID: {log.id}</span>
            {log.targetId && <span>{t('রেফারেন্স:', 'Ref:')} {log.targetId}</span>}
            {(log.ipAddress || log.ip) && <span>IP: {log.ipAddress || log.ip}</span>}
            {log.device && <span className="font-sans">{t('ডিভাইস:', 'Device:')} {log.device}</span>}
          </div>

          {jumpTarget && (() => {
            const isMissingOrder =
              jumpTarget.entityType === 'order' &&
              orders.length > 0 &&
              !resolveOrderByAnyId(orders, jumpTarget.entityId);

            if (isMissingOrder) {
              return (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="font-mono">#{jumpTarget.entityId}</span>
                  <span>{t('অর্ডারটি পাওয়া যাচ্ছে না', 'Order not found')}</span>
                </span>
              );
            }

            if (!onNavigateToEntity) return null;
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleJump(log);
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <span>{jumpTarget.label}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            );
          })()}
        </div>
      </div>
    );
  };

  const renderDesktopSingleRow = (log: ActivityLog, isNestedInBurst = false) => {
    const isExpanded = expandedRowIds.has(log.id);
    const actor = getActorIdentity(log, isBn);
    const sensitive = isSensitiveActivity(log, isBn);
    const suspiciousReasons = suspiciousMap.get(log.id);
    const isNewLive = liveNewIds.has(log.id);
    const ipVal = log.ipAddress || log.ip || '';

    return (
      <React.Fragment key={log.id}>
        <tr
          onClick={() => toggleRowExpand(log.id)}
          className={`cursor-pointer transition-colors ${
            log.isTombstone
              ? 'bg-[#FFF9EC]/90 hover:bg-[#FFF9EC]'
              : isNestedInBurst
              ? 'bg-slate-50/70 hover:bg-slate-100/70'
              : 'hover:bg-[#FFF9EC]/40'
          }`}
        >
          {/* 1. Timestamp (Asia/Dhaka + relative + entry ID) */}
          <td className="py-3 px-4 align-top whitespace-nowrap">
            <div className="flex items-center gap-1.5">
              <ChevronRight
                className={`w-3.5 h-3.5 text-slate-400 transition-transform shrink-0 ${
                  isExpanded ? 'rotate-90 text-[#0F766E]' : ''
                }`}
              />
              <span className="text-xs font-semibold text-slate-900 tabular-nums">
                {formatRelativeTime(log.timestamp, isBn)}
              </span>
              {isNewLive && (
                <span className="px-1.5 py-0.5 rounded bg-[#F2A007]/20 text-amber-900 text-[10px] font-bold">
                  {t('নতুন', 'New')}
                </span>
              )}
            </div>
            <div className="pl-5 text-[11px] text-slate-500 tabular-nums mt-0.5">
              {formatDhakaAbsolute(log.timestamp, isBn)}
            </div>
            <div className="pl-5 text-[10px] font-mono text-slate-400 mt-0.5 select-all">
              {log.id}
            </div>
          </td>

          {/* 2. Staff User (clickable to filter) */}
          <td className="py-3 px-4 align-top">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleActorClick(log);
              }}
              className="text-left group cursor-pointer"
              title={t('এই সদস্যের কাজ ফিল্টার করুন', 'Filter by this member')}
            >
              <span className="font-bold text-xs text-slate-900 group-hover:text-[#0F766E] group-hover:underline flex items-center gap-1.5 flex-wrap">
                <span>{actor.label}</span>
                {actor.isMuse && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#FFF9EC] text-amber-900 border border-[#F2A007]/50">
                    Muse AI
                  </span>
                )}
              </span>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {actor.roleLabel}
                {log.staffEmail ? ` · ${log.staffEmail.trim().toLowerCase()}` : ''}
              </span>
            </button>
          </td>

          {/* 3. Module */}
          <td className="py-3 px-4 align-top whitespace-nowrap">
            {renderModuleTag(log.module)}
          </td>

          {/* 4. Action Taken + sensitive / suspicious marks */}
          <td className="py-3 px-4 align-top">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs text-slate-900">
                {formatActivityLogAction(log.action, isBn)}
              </span>
              {sensitive.sensitive && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                    log.isTombstone
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  {sensitive.tag}
                </span>
              )}
              {suspiciousReasons && suspiciousReasons.length > 0 && (
                <span
                  title={suspiciousReasons.join(' · ')}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300"
                >
                  <AlertTriangle className="w-3 h-3" />
                  <span>{t('নজর দিন', 'Attention')}</span>
                </span>
              )}
            </div>
            {log.fromStatus && log.toStatus && (
              <div className="mt-1 text-[11px] font-semibold text-[#0F766E]">
                {log.fromStatus} → {log.toStatus}
              </div>
            )}
          </td>

          {/* 5. Audit Details (human-readable sentence) */}
          <td className="py-3 px-4 align-top max-w-sm">
            <p className="text-xs text-slate-700 line-clamp-2 leading-relaxed break-words">
              {formatActivityLogDetails(log, isBn)}
            </p>
            {log.targetId && (
              <span className="inline-block mt-0.5 text-[10px] font-mono text-slate-400">
                {t('রেফারেন্স:', 'Ref:')} {log.targetId}
              </span>
            )}
          </td>

          {/* 6. IP & Session (device/browser only when captured — never backfilled) */}
          <td className="py-3 px-4 align-top whitespace-nowrap">
            <div className="text-[11px] font-mono text-slate-600 tabular-nums">
              {ipVal || '—'}
            </div>
            {log.device ? (
              <div className="text-[11px] text-slate-500 mt-0.5">{log.device}</div>
            ) : null}
          </td>
        </tr>

        {isExpanded && (
          <tr className="bg-white">
            <td colSpan={6} className="px-4 pb-4 pt-1">
              {renderExpandedDetails(log)}
            </td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  const renderDesktopBurstRow = (burst: BurstLogRow) => {
    const isBurstOpen = expandedBurstIds.has(burst.id);
    const lead = burst.leadLog;
    const actor = getActorIdentity(lead, isBn);
    const anySuspicious = burst.items.some((item) => suspiciousMap.has(item.id));
    const anyNewLive = burst.items.some((item) => liveNewIds.has(item.id));
    const sensitive = isSensitiveActivity(lead, isBn);
    const ipVal = lead.ipAddress || lead.ip || '';

    return (
      <React.Fragment key={burst.id}>
        <tr
          onClick={() => toggleBurstExpand(burst.id)}
          className="cursor-pointer bg-[#FFF9EC]/45 hover:bg-[#FFF9EC]/85 transition-colors"
        >
          <td className="py-3 px-4 align-top whitespace-nowrap">
            <div className="flex items-center gap-1.5">
              <ChevronRight
                className={`w-3.5 h-3.5 text-[#0F766E] transition-transform shrink-0 ${
                  isBurstOpen ? 'rotate-90' : ''
                }`}
              />
              <span className="text-xs font-bold text-slate-900 tabular-nums">
                {formatRelativeTime(burst.newestTimestamp, isBn)}
              </span>
              {anyNewLive && (
                <span className="px-1.5 py-0.5 rounded bg-[#F2A007]/20 text-amber-900 text-[10px] font-bold">
                  {t('নতুন', 'New')}
                </span>
              )}
            </div>
            <div className="pl-5 text-[11px] text-slate-500 tabular-nums mt-0.5">
              {formatDhakaAbsolute(burst.newestTimestamp, isBn)}
            </div>
            <div className="pl-5 text-[10px] font-mono text-slate-400 mt-0.5">
              {lead.id} (+{formatCount(burst.count - 1, isBn)})
            </div>
          </td>

          <td className="py-3 px-4 align-top">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleActorClick(lead);
              }}
              className="text-left group cursor-pointer"
            >
              <span className="font-bold text-xs text-slate-900 group-hover:text-[#0F766E] group-hover:underline">
                {actor.label}
              </span>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {actor.roleLabel}
              </span>
            </button>
          </td>

          <td className="py-3 px-4 align-top whitespace-nowrap">
            {renderModuleTag(lead.module)}
          </td>

          <td className="py-3 px-4 align-top">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs text-slate-900">
                {formatActivityLogAction(lead.action, isBn)}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#0F766E] text-white tabular-nums">
                <Layers className="w-3 h-3" />
                <span>
                  {isBn
                    ? `${formatCount(burst.count, true)} টি ধারাবাহিক কাজ`
                    : `${burst.count} consecutive`}
                </span>
              </span>
              {sensitive.sensitive && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300">
                  {sensitive.tag}
                </span>
              )}
              {anySuspicious && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                  <AlertTriangle className="w-3 h-3" />
                  <span>{t('নজর দিন', 'Attention')}</span>
                </span>
              )}
            </div>
          </td>

          <td className="py-3 px-4 align-top max-w-sm">
            <p className="text-xs text-slate-700 line-clamp-2 leading-relaxed">
              {formatActivityLogDetails(lead, isBn)}
            </p>
            <span className="text-[11px] font-semibold text-[#0F766E] mt-0.5 inline-block">
              {isBurstOpen
                ? t('সবগুলো লুকাতে ক্লিক করুন', 'Click to collapse')
                : isBn
                ? `সব ${formatCount(burst.count, true)} টি দেখতে ক্লিক করুন`
                : `Click to view all ${burst.count}`}
            </span>
          </td>

          <td className="py-3 px-4 align-top whitespace-nowrap">
            <div className="text-[11px] font-mono text-slate-600 tabular-nums">
              {ipVal || '—'}
            </div>
            {lead.device ? (
              <div className="text-[11px] text-slate-500 mt-0.5">{lead.device}</div>
            ) : null}
          </td>
        </tr>

        {isBurstOpen && burst.items.map((item) => renderDesktopSingleRow(item, true))}
      </React.Fragment>
    );
  };

  const renderMobileSingleCard = (log: ActivityLog, isNested = false) => {
    const actor = getActorIdentity(log, isBn);
    const sensitive = isSensitiveActivity(log, isBn);
    const suspiciousReasons = suspiciousMap.get(log.id);
    const isNewLive = liveNewIds.has(log.id);
    const ipVal = log.ipAddress || log.ip || '';

    return (
      <div
        key={log.id}
        className={`rounded-xl border p-3.5 space-y-2.5 ${
          log.isTombstone
            ? 'bg-[#FFF9EC] border-[#F2A007]/50'
            : isNested
            ? 'bg-slate-50 border-slate-200'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {renderModuleTag(log.module)}
              {sensitive.sensitive && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300">
                  {sensitive.tag}
                </span>
              )}
              {suspiciousReasons && suspiciousReasons.length > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                  <AlertTriangle className="w-3 h-3" />
                  <span>{t('নজর দিন', 'Attention')}</span>
                </span>
              )}
              {isNewLive && (
                <span className="px-1.5 py-0.5 rounded bg-[#F2A007]/20 text-amber-900 text-[10px] font-bold">
                  {t('নতুন', 'New')}
                </span>
              )}
            </div>
            <div className="font-bold text-sm text-slate-900 mt-1.5 break-words">
              {formatActivityLogAction(log.action, isBn)}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSelectedDetailLog(log)}
            aria-label={t('বিস্তারিত দেখুন', 'View details')}
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-[#FFF9EC] flex items-center justify-center text-[#0F766E] text-xs font-bold shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-700 leading-relaxed break-words line-clamp-2">
          {formatActivityLogDetails(log, isBn)}
        </p>

        <div className="grid grid-cols-1 gap-1 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleActorClick(log)}
              className="min-h-[32px] font-bold text-[#0F766E] hover:underline truncate text-left cursor-pointer"
            >
              {actor.label} ({actor.roleLabel})
            </button>
            <span className="tabular-nums font-medium text-slate-700 shrink-0">
              {formatRelativeTime(log.timestamp, isBn)}
            </span>
          </div>
          <div className="text-slate-500 tabular-nums">{formatDhakaAbsolute(log.timestamp, isBn)}</div>
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
            <span className="break-all">ID: {log.id}</span>
            <span>
              {ipVal || '—'}
              {log.device ? ` · ${log.device}` : ''}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 max-w-full overflow-x-hidden">
      {/* Header + Weekly Summary + Coverage Line (Zero subtitles) */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              {t('অ্যাক্টিভিটি লগ', 'Activity Logs')}
            </h1>
            <span
              data-testid="activity-logs-header-count"
              className="px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 border border-[#0F766E]/20 text-[#0F766E] text-xs font-extrabold tabular-nums"
            >
              {hasActiveFilters
                ? `${formatCount(filteredLogs.length, isBn)} / ${formatCount(sortedLogs.length, isBn)}`
                : isBn
                ? `${formatCount(filteredLogs.length, true)} টি`
                : `${filteredLogs.length}`}
            </span>
            {suspiciousMap.size > 0 && (
              <button
                type="button"
                onClick={() => setOnlySuspicious((v) => !v)}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  onlySuspicious
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>
                  {t('নজর দিন', 'Attention')} ({formatCount(suspiciousMap.size, isBn)})
                </span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Print-a-day control */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setPrintPickerOpen((v) => !v)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-[#FFF9EC] text-slate-800 text-xs font-bold transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t('দিন প্রিন্ট', 'Print Day')}</span>
              </button>
              {printPickerOpen && (
                <div className="absolute right-0 mt-2 z-30 w-64 p-3.5 rounded-2xl bg-white border border-slate-200 shadow-lg space-y-2.5">
                  <label htmlFor="print-day-input" className="block text-xs font-bold text-slate-800">
                    {t('তারিখ বেছে নিন (ঢাকা সময়)', 'Select date (Asia/Dhaka)')}
                  </label>
                  <input
                    id="print-day-input"
                    type="date"
                    value={printDateYmd}
                    onChange={(e) => setPrintDateYmd(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPrintPickerOpen(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintDay}
                      className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer"
                    >
                      {t('প্রিন্ট করুন', 'Print')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Filtered CSV Export */}
            <button
              type="button"
              onClick={handleExportFilteredCsv}
              disabled={filteredLogs.length === 0}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] disabled:opacity-40 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('CSV ডাউনলোড', 'Export CSV')}</span>
            </button>
          </div>
        </div>

        {/* Weekly Summary Line (real counts) */}
        <div className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/35 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-900 font-semibold tabular-nums">
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F2A007] shrink-0" />
            <span>{weeklySummary.text}</span>
          </span>
          {liveNewIds.size > 0 && (
            <span className="text-[11px] font-bold text-[#0F766E]">
              {isBn
                ? `লাইভ নতুন এন্ট্রি: ${formatCount(liveNewIds.size, true)} টি`
                : `Live new entries: ${liveNewIds.size}`}
            </span>
          )}
        </div>

        {/* Coverage Line (§3): wired action points + first/last entry dates */}
        <div className="text-[11px] text-slate-600 leading-relaxed flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-bold text-slate-800">{t('কভারেজ:', 'Coverage:')}</span>
          <span>{(isBn ? WIRED_COVERAGE_POINTS_BN : WIRED_COVERAGE_POINTS_EN).join(' · ')}</span>
          {dateBounds.firstDate && dateBounds.lastDate && (
            <span className="text-slate-500 tabular-nums">
              | {t('প্রথম এন্ট্রি:', 'First:')}{' '}
              <strong className="text-slate-700">{dateBounds.firstDate}</strong> ·{' '}
              {t('সর্বশেষ:', 'Latest:')}{' '}
              <strong className="text-slate-700">{dateBounds.lastDate}</strong>
            </span>
          )}
        </div>
      </div>

      {/* Charts — ALL computed strictly from filteredLogs */}
      <ActivityLogCharts
        filteredLogs={filteredLogs}
        activeModule={moduleFilter}
        activeActionType={actionTypeFilter}
        activeActor={actorFilter}
        onSelectModule={(modKey) => setModuleFilter(modKey)}
        onSelectActionType={(actKey) => setActionTypeFilter(actKey)}
        onSelectActor={(actKey) => setActorFilter(actKey)}
      />

      {/* Super Admin ONLY: Retention & Delete Controls (§5) */}
      {currentRole === 'super_admin' && (
        <ActivityLogRetentionCard
          logs={sortedLogs}
          currentRole={currentRole}
          currentStaff={currentStaff}
          onLogsDeleted={(deletedIds, tombstone) => {
            if (onLogsDeleted) onLogsDeleted(deletedIds, tombstone);
          }}
        />
      )}

      {/* Mobile Compact Search + Filter Trigger Bar (< md) */}
      <div className="md:hidden rounded-2xl bg-white border border-slate-200 p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('স্টাফ, কাজ বা আইডি খুঁজুন...', 'Search staff, action or ID...')}
              aria-label={t('লগ খুঁজুন', 'Search logs')}
              className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-[#0F766E]"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
              activeFilterCount > 0
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>{t('ফিল্টার', 'Filters')}</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-white/20 text-[10px] tabular-nums">
                {formatCount(activeFilterCount, isBn)}
              </span>
            )}
          </button>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-100">
            <span className="font-semibold text-[#0F766E] tabular-nums">
              {isBn
                ? `মিলেছে: ${formatCount(filteredLogs.length, true)} টি এন্ট্রি`
                : `Matched: ${filteredLogs.length} entries`}
            </span>
            <button
              type="button"
              onClick={clearAllFilters}
              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t('মুছুন', 'Clear')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Desktop Inline Filters Bar (md+) */}
      <div className="hidden md:block rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          {/* Search box (text + entry ID) */}
          <div className="relative sm:col-span-2 lg:col-span-4">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('স্টাফ, কাজ, বিবরণ বা এন্ট্রি আইডি খুঁজুন...', 'Search staff, action, details or ID...')}
              aria-label={t('লগ খুঁজুন', 'Search logs')}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
            />
          </div>

          {/* Module Dropdown (Fixed total + real per-module counts) */}
          <div className="lg:col-span-2">
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label={t('মডিউল ফিল্টার', 'Module filter')}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer focus:outline-hidden focus:border-[#0F766E]"
            >
              <option value="all">
                {t('সব মডিউল', 'All Modules')} ({formatCount(sortedLogs.length, isBn)})
              </option>
              {moduleOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({formatCount(opt.count, isBn)})
                </option>
              ))}
            </select>
          </div>

          {/* Actor Filter (সবাই / Muse AI / staff) */}
          <div className="lg:col-span-2">
            <select
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              aria-label={t('সদস্য ফিল্টার', 'Member filter')}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer focus:outline-hidden focus:border-[#0F766E]"
            >
              <option value="all">{t('সবাই', 'Everyone')}</option>
              {actorOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({formatCount(opt.count, isBn)})
                </option>
              ))}
            </select>
          </div>

          {/* Action-type Filter */}
          <div className="lg:col-span-2">
            <select
              value={actionTypeFilter}
              onChange={(e) => setActionTypeFilter(e.target.value)}
              aria-label={t('কাজের ধরন ফিল্টার', 'Action type filter')}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer focus:outline-hidden focus:border-[#0F766E]"
            >
              <option value="all">{t('সব ধরনের কাজ', 'All Actions')}</option>
              {actionTypeOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({formatCount(opt.count, isBn)})
                </option>
              ))}
            </select>
          </div>

          {/* Date-range Filter */}
          <div className="lg:col-span-2">
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as DateRangePreset)}
              aria-label={t('তারিখ পরিসর', 'Date range')}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer focus:outline-hidden focus:border-[#0F766E]"
            >
              <option value="all">{t('সব সময়', 'All time')}</option>
              <option value="today">{t('আজ', 'Today')}</option>
              <option value="7d">{t('গত ৭ দিন', 'Last 7 days')}</option>
              <option value="30d">{t('গত ৩০ দিন', 'Last 30 days')}</option>
              <option value="custom">{t('নিজের তারিখ', 'Custom range')}</option>
            </select>
          </div>
        </div>

        {/* Custom Date Range + Clear Filters Row */}
        {(datePreset === 'custom' || hasActiveFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              {datePreset === 'custom' && (
                <>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <Calendar className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{t('শুরু:', 'From:')}</span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <span>{t('শেষ:', 'To:')}</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800"
                    />
                  </label>
                </>
              )}
              {hasActiveFilters && (
                <span className="text-xs font-semibold text-[#0F766E] tabular-nums">
                  {isBn
                    ? `ফিল্টারে মিলেছে: ${formatCount(filteredLogs.length, true)} টি এন্ট্রি`
                    : `Filtered: ${filteredLogs.length} entries`}
                </span>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('ফিল্টার মুছুন', 'Clear Filters')}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Audit Logs Container: Desktop 6-Column Table + Mobile 360px Stacked Cards */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {/* Desktop Table (md and up) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#FFF9EC]/80 border-b border-slate-200 text-slate-700 text-[11px] font-bold">
                <th className="py-3 px-4">{t('সময়', 'Time')}</th>
                <th className="py-3 px-4">{t('স্টাফ সদস্য', 'Staff User')}</th>
                <th className="py-3 px-4">{t('মডিউল', 'Module')}</th>
                <th className="py-3 px-4">{t('কাজ', 'Action Taken')}</th>
                <th className="py-3 px-4">{t('বিস্তারিত বিবরণ', 'Audit Details')}</th>
                <th className="py-3 px-4">{t('আইপি ও সেশন', 'IP & Session')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 px-4 text-center">
                    <ClipboardList className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-bold text-slate-700">
                      {t('এই ফিল্টারে কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি', 'No activity logs found for these filters')}
                    </p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="mt-3 min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t('সব ফিল্টার মুছুন', 'Clear All Filters')}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row) =>
                  row.type === 'burst'
                    ? renderDesktopBurstRow(row)
                    : renderDesktopSingleRow(row.log, false)
                )
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Cards (under md — clean at 360px with zero horizontal scroll) */}
        <div className="md:hidden p-3 space-y-2.5 bg-slate-50/50">
          {paginatedRows.length === 0 ? (
            <div className="py-10 px-4 text-center bg-white rounded-xl border border-slate-200">
              <ClipboardList className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">
                {t('কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি', 'No activity logs found')}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-3 min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('সব ফিল্টার মুছুন', 'Clear All Filters')}</span>
                </button>
              )}
            </div>
          ) : (
            paginatedRows.map((row) => {
              if (row.type === 'single') {
                return renderMobileSingleCard(row.log, false);
              }
              const isBurstOpen = expandedBurstIds.has(row.id);
              const lead = row.leadLog;
              const actor = getActorIdentity(lead, isBn);
              return (
                <div
                  key={row.id}
                  className="rounded-xl border border-[#F2A007]/45 bg-[#FFF9EC]/75 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderModuleTag(lead.module)}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#0F766E] text-white tabular-nums">
                          <Layers className="w-3 h-3" />
                          <span>
                            {isBn
                              ? `${formatCount(row.count, true)} টি ধারাবাহিক কাজ`
                              : `${row.count} consecutive`}
                          </span>
                        </span>
                      </div>
                      <div className="font-bold text-sm text-slate-900 break-words">
                        {formatActivityLogAction(lead.action, isBn)}
                      </div>
                      <div className="text-xs text-slate-600">
                        {actor.label} · {formatRelativeTime(row.newestTimestamp, isBn)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleBurstExpand(row.id)}
                      aria-label={isBurstOpen ? t('গ্রুপ লুকান', 'Collapse group') : t('গ্রুপ খুলুন', 'Expand group')}
                      className="min-w-[44px] min-h-[44px] rounded-xl border border-[#F2A007]/40 bg-white flex items-center justify-center text-[#0F766E] shrink-0 cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${isBurstOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>

                  {isBurstOpen && (
                    <div className="space-y-2 pt-2 border-t border-[#F2A007]/30">
                      {row.items.map((item) => renderMobileSingleCard(item, true))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Preserved Pagination Footer: 25/50/100 selector + Prev/Next */}
        <div className="px-4 py-3 bg-[#FFF9EC]/60 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="tabular-nums font-medium">
              {isBn ? (
                <>
                  দেখানো হচ্ছে{' '}
                  <strong className="font-bold text-slate-900">{formatCount(visibleEntryCount, true)}</strong> টি এন্ট্রি
                  {paginatedRows.length !== visibleEntryCount && (
                    <span className="text-slate-500"> ({formatCount(paginatedRows.length, true)} সারি)</span>
                  )}{' '}
                  · মোট <strong className="font-bold text-slate-900">{formatCount(filteredLogs.length, true)}</strong> টি এন্ট্রি
                </>
              ) : (
                <>
                  Showing <strong className="font-bold text-slate-900">{visibleEntryCount}</strong> entries
                  {paginatedRows.length !== visibleEntryCount && (
                    <span className="text-slate-500"> ({paginatedRows.length} rows)</span>
                  )}{' '}
                  · Total <strong className="font-bold text-slate-900">{filteredLogs.length}</strong> entries
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5 sm:pl-3 sm:border-l border-slate-200">
              <label htmlFor="activity-page-size" className="text-slate-600 font-medium">
                {t('প্রতি পেজে:', 'Per page:')}
              </label>
              <select
                id="activity-page-size"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value) || 25)}
                className="min-h-[44px] md:min-h-[36px] h-11 md:h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 cursor-pointer"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto justify-between sm:justify-end">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="min-h-[44px] md:min-h-[38px] px-3.5 py-2 md:py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{t('আগে', 'Prev')}</span>
            </button>
            <span className="px-2.5 py-2 md:py-1.5 font-bold text-slate-800 bg-white rounded-lg border border-slate-200 tabular-nums">
              {t('পেজ', 'Page')} {formatCount(safePage, isBn)} / {formatCount(totalPages, isBn)}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[44px] md:min-h-[38px] px-3.5 py-2 md:py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{t('পরে', 'Next')}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Filter Bottom Sheet (< md) */}
      {mobileFiltersOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setMobileFiltersOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl border-t border-slate-200 p-4 pb-6 space-y-3.5 max-h-[85vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h3 className="text-sm font-extrabold text-slate-900">{t('লগ ফিল্টার', 'Filter Logs')}</h3>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('মডিউল', 'Module')}</label>
                <select
                  value={moduleFilter}
                  onChange={(e) => setModuleFilter(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="all">
                    {t('সব মডিউল', 'All Modules')} ({formatCount(sortedLogs.length, isBn)})
                  </option>
                  {moduleOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({formatCount(opt.count, isBn)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('সদস্য', 'Member')}</label>
                <select
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="all">{t('সবাই', 'Everyone')}</option>
                  {actorOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({formatCount(opt.count, isBn)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('কাজের ধরন', 'Action Type')}</label>
                <select
                  value={actionTypeFilter}
                  onChange={(e) => setActionTypeFilter(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="all">{t('সব ধরনের কাজ', 'All Actions')}</option>
                  {actionTypeOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({formatCount(opt.count, isBn)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('সময়সীমা', 'Date Range')}</label>
                <select
                  value={datePreset}
                  onChange={(e) => setDatePreset(e.target.value as DateRangePreset)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="all">{t('সব সময়', 'All time')}</option>
                  <option value="today">{t('আজ', 'Today')}</option>
                  <option value="7d">{t('গত ৭ দিন', 'Last 7 days')}</option>
                  <option value="30d">{t('গত ৩০ দিন', 'Last 30 days')}</option>
                  <option value="custom">{t('নিজের তারিখ', 'Custom range')}</option>
                </select>
              </div>

              {datePreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">{t('শুরু', 'From')}</label>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="w-full h-11 px-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">{t('শেষ', 'To')}</label>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="w-full h-11 px-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    clearAllFilters();
                    setMobileFiltersOpen(false);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {t('সব মুছুন', 'Clear All')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="flex-1 min-h-[44px] rounded-xl bg-[#0F766E] text-white text-xs font-extrabold cursor-pointer"
              >
                {t('প্রয়োগ করুন', 'Apply')} ({formatCount(filteredLogs.length, isBn)})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Responsive Activity Detail Modal / Sheet */}
      {selectedDetailLog && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/55 backdrop-blur-xs md:p-4"
          onClick={() => setSelectedDetailLog(null)}
        >
          <div
            className="w-full md:max-w-xl bg-white rounded-t-2xl md:rounded-2xl border border-slate-200 shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {renderModuleTag(selectedDetailLog.module)}
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {formatActivityLogAction(selectedDetailLog.action, isBn)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {formatDhakaAbsolute(selectedDetailLog.timestamp, isBn)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetailLog(null)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3">
              {renderExpandedDetails(selectedDetailLog)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
