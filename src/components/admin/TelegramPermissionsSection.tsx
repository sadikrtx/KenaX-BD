import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { TelegramPermissionKey, TelegramPermissionsConfig } from '../../types/index.ts';
import type {
  CustomPermissionFolderDef,
  CustomPermissionItemDef,
} from '../../lib/integrationCatalogue.ts';
import {
  DEFAULT_TELEGRAM_PERMISSIONS,
  TELEGRAM_PERMISSION_GROUPS,
} from '../../lib/telegramAutomationHelpers.ts';
import {
  createCustomPermissionFolder,
  createCustomPermissionItem,
  deleteCustomPermissionFolder,
  deleteCustomPermissionItem,
  fetchIntegrationPermissions,
  INTEGRATIONS_UPDATED_EVENT,
  isJsonApiResponse,
  PERMISSIONS_UPDATED_EVENT,
  updateIntegrationPermissions,
} from '../../lib/integrationsApiClient.ts';
import {
  getTelegramSettingsFromDB,
  saveTelegramSettingsToDB,
} from '../../lib/telegramBotService.ts';
import {
  getChannelStatusLabelBn,
  getChannelStatusTone,
  resolveCanonicalAlertChannels,
} from '../../lib/notificationChannelsResolver.ts';
import {
  FolderPermissionSection,
  type UnifiedPermissionFolder,
  type UnifiedPermissionRowItem,
} from './permissions/FolderPermissionSection.tsx';
import {
  NewFolderModal,
  NewPermissionModal,
} from './permissions/PermissionCreationModals.tsx';

interface TelegramPermissionsSectionProps {
  actorLabel?: string;
  searchQuery?: string;
  isFocused?: boolean;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: { fromStatus?: string; toStatus?: string; staffEmail?: string }
  ) => void;
}

export const TelegramPermissionsSection: React.FC<TelegramPermissionsSectionProps> = ({
  actorLabel,
  searchQuery = '',
  isFocused = false,
  onRecordAuditLog,
}) => {
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [permissions, setPermissions] = useState<TelegramPermissionsConfig>(
    DEFAULT_TELEGRAM_PERMISSIONS
  );
  const [extraPerms, setExtraPerms] = useState<Record<string, boolean>>({});
  const [customFolders, setCustomFolders] = useState<CustomPermissionFolderDef[]>([]);
  const [customItems, setCustomItems] = useState<CustomPermissionItemDef[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNewPermModal, setShowNewPermModal] = useState<{ defaultFolderId?: string } | null>(
    null
  );
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);

  const [statusLabel, setStatusLabel] = useState<string>('সংযুক্ত');
  const [statusTone, setStatusTone] = useState<'connected' | 'warning' | 'error' | 'disconnected'>('connected');

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/telegram/permissions', { credentials: 'include' });
      const data = isJsonApiResponse(resp) ? await resp.json().catch(() => ({})) : null;
      if (resp.ok && data?.success) {
        const isConn = Boolean(data.connected);
        setConnected(isConn);
        setStatusLabel(isConn ? 'সংযুক্ত' : 'সংযুক্ত নয়');
        setStatusTone(isConn ? 'connected' : 'disconnected');
        if (data.permissions) {
          setPermissions({ ...DEFAULT_TELEGRAM_PERMISSIONS, ...data.permissions });
        }
        if (isConn) {
          const extraRes = await fetchIntegrationPermissions('telegram').catch(() => null);
          if (extraRes) {
            setExtraPerms(extraRes.permissions || {});
            setCustomFolders(Array.isArray(extraRes.customFolders) ? extraRes.customFolders : []);
            setCustomItems(Array.isArray(extraRes.customItems) ? extraRes.customItems : []);
          }
        }
        setErrorMsg(null);
      } else {
        // Static Hosting fallback: use canonical channel state + Firestore Telegram settings
        const [channelsRes, tgDb] = await Promise.all([
          resolveCanonicalAlertChannels().catch(() => null),
          getTelegramSettingsFromDB().catch(() => null),
        ]);
        const tgCh = channelsRes?.channels?.find((c) => c.channel === 'Telegram');
        const isVis = Boolean(tgCh && (tgCh.connected || tgCh.status === 'partial' || tgCh.status === 'unverified'));
        setConnected(isVis);
        if (tgCh) {
          setStatusLabel(getChannelStatusLabelBn(tgCh.status));
          setStatusTone(getChannelStatusTone(tgCh.status));
        }
        if (tgDb?.permissions) {
          setPermissions({ ...DEFAULT_TELEGRAM_PERMISSIONS, ...tgDb.permissions });
        }
        setErrorMsg(null);
      }
    } catch {
      setConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
    const onSync = () => loadState();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onSync);
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, onSync);
    return () => {
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onSync);
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, onSync);
    };
  }, [loadState]);

  const unifiedFolders: UnifiedPermissionFolder[] = useMemo(() => {
    const customByFolder = new Map<string, CustomPermissionItemDef[]>();
    const knownFolderIds = new Set<string>([
      ...TELEGRAM_PERMISSION_GROUPS.map((g) => g.id),
      ...customFolders.map((f) => f.id),
    ]);
    const orphanedCustomItems: CustomPermissionItemDef[] = [];

    for (const ci of customItems) {
      if (knownFolderIds.has(ci.folderId)) {
        const list = customByFolder.get(ci.folderId) || [];
        list.push(ci);
        customByFolder.set(ci.folderId, list);
      } else {
        orphanedCustomItems.push(ci);
      }
    }

    const builtInFolders: UnifiedPermissionFolder[] = TELEGRAM_PERMISSION_GROUPS.map(
      (group, idx) => {
        const builtInRows: UnifiedPermissionRowItem[] = group.items.map((item) => ({
          id: item.key,
          key: item.key,
          labelBn: item.labelBn,
          enabled: Boolean(permissions[item.key]),
          isCustom: false,
          busy: busyKey === item.key,
        }));
        const extraRows: UnifiedPermissionRowItem[] = (customByFolder.get(group.id) || []).map(
          (ci) => ({
            id: ci.id,
            key: ci.key,
            labelBn: ci.labelBn,
            enabled: Boolean(extraPerms[ci.key] ?? ci.enabled),
            isCustom: true,
            busy: busyKey === ci.key,
          })
        );
        const orphanRows: UnifiedPermissionRowItem[] =
          idx === 0
            ? orphanedCustomItems.map((ci) => ({
                id: ci.id,
                key: ci.key,
                labelBn: ci.labelBn,
                enabled: Boolean(extraPerms[ci.key] ?? ci.enabled),
                isCustom: true,
                busy: busyKey === ci.key,
              }))
            : [];

        return {
          id: group.id,
          labelBn: group.titleBn,
          isCustom: false,
          items: [...builtInRows, ...extraRows, ...orphanRows],
        };
      }
    );

    const ownerFolders: UnifiedPermissionFolder[] = customFolders.map((cf) => ({
      id: cf.id,
      labelBn: cf.labelBn,
      isCustom: true,
      items: (customByFolder.get(cf.id) || []).map((ci) => ({
        id: ci.id,
        key: ci.key,
        labelBn: ci.labelBn,
        enabled: Boolean(extraPerms[ci.key] ?? ci.enabled),
        isCustom: true,
        busy: busyKey === ci.key,
      })),
    }));

    return [...builtInFolders, ...ownerFolders];
  }, [permissions, customFolders, customItems, extraPerms, busyKey]);

  // Visibility Gate: renders ONLY while Telegram is connected in Integration
  if (!connected) {
    return null;
  }

  const handleToggleItem = async (item: UnifiedPermissionRowItem) => {
    if (busyKey) return;
    const nextVal = !item.enabled;
    setBusyKey(item.key);
    setErrorMsg(null);

    if (item.isCustom) {
      setExtraPerms((prev) => ({ ...prev, [item.key]: nextVal }));
      try {
        const res = await updateIntegrationPermissions('telegram', { [item.key]: nextVal });
        if (res.permissions) setExtraPerms(res.permissions);
        if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
        onRecordAuditLog?.(
          nextVal ? 'Telegram Permission Enabled' : 'Telegram Permission Disabled',
          'Telegram Permissions',
          item.key,
          `"${item.labelBn}" টেলিগ্রাম পারমিশন ${nextVal ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
          { staffEmail: actorLabel }
        );
      } catch (err: any) {
        setExtraPerms((prev) => ({ ...prev, [item.key]: !nextVal }));
        setErrorMsg(err?.message || 'পারমিশন সংরক্ষণ ব্যর্থ হয়েছে।');
      } finally {
        setBusyKey(null);
      }
      return;
    }

    const key = item.key as TelegramPermissionKey;
    const prevState = { ...permissions };
    const nextState: TelegramPermissionsConfig = {
      ...permissions,
      [key]: nextVal,
    };
    setPermissions(nextState);
    try {
      const resp = await fetch('/api/telegram/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ permissions: { [key]: nextVal }, actorName: actorLabel }),
      });
      if (isJsonApiResponse(resp)) {
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success) {
          throw new Error(data?.error || 'পারমিশন সংরক্ষণ করা যায়নি।');
        }
        setPermissions(data.permissions || nextState);
      } else {
        const currentDb = await getTelegramSettingsFromDB();
        await saveTelegramSettingsToDB({
          ...currentDb,
          permissions: nextState,
        } as any);
        setPermissions(nextState);
      }
      onRecordAuditLog?.(
        nextVal ? 'Telegram Permission Enabled' : 'Telegram Permission Disabled',
        'Telegram Permissions',
        key,
        `"${item.labelBn}" টেলিগ্রাম পারমিশন ${nextVal ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
        { staffEmail: actorLabel }
      );
    } catch (err: any) {
      setPermissions(prevState);
      setErrorMsg(err?.message || 'পারমিশন সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreatePermission = async (payload: {
    labelBn: string;
    folderId?: string;
    newFolderNameBn?: string;
    targetIntegrationId: string;
    targetActionKey: string;
  }) => {
    let targetFolderId = payload.folderId;
    if (!targetFolderId && payload.newFolderNameBn) {
      const folderRes = await createCustomPermissionFolder('telegram', {
        labelBn: payload.newFolderNameBn,
      });
      targetFolderId = folderRes.folder.id;
    }
    const res = await createCustomPermissionItem('telegram', {
      labelBn: payload.labelBn,
      folderId: targetFolderId,
      newFolderName: !targetFolderId ? payload.newFolderNameBn : undefined,
      targetIntegrationId: payload.targetIntegrationId,
      targetActionKey: payload.targetActionKey,
      enabled: true,
    });
    if (res.permissions) setExtraPerms(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
    onRecordAuditLog?.(
      'Custom Telegram Permission Added',
      'Telegram Permissions',
      'telegram',
      `Telegram — নতুন পারমিশন "${payload.labelBn}" যুক্ত হয়েছে`,
      { staffEmail: actorLabel }
    );
  };

  const handleCreateFolder = async (labelBn: string) => {
    const res = await createCustomPermissionFolder('telegram', { labelBn });
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  const handleDeleteCustomItem = async (item: UnifiedPermissionRowItem) => {
    const res = await deleteCustomPermissionItem('telegram', item.id);
    if (res.permissions) setExtraPerms(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  const handleDeleteCustomFolder = async (folder: UnifiedPermissionFolder) => {
    const res = await deleteCustomPermissionFolder('telegram', folder.id);
    if (res.permissions) setExtraPerms(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  return (
    <>
      <FolderPermissionSection
        sectionId="telegram"
        title="Telegram"
        iconKey="telegram"
        statusLabel={statusLabel}
        statusTone={statusTone}
        isFocused={isFocused}
        loading={loading}
        searchQuery={searchQuery}
        folders={unifiedFolders}
        errorMsg={errorMsg}
        onToggleItem={handleToggleItem}
        onAddPermissionClick={(defaultFolderId) => setShowNewPermModal({ defaultFolderId })}
        onAddFolderClick={() => setShowNewFolderModal(true)}
        onDeleteCustomItem={handleDeleteCustomItem}
        onDeleteCustomFolder={handleDeleteCustomFolder}
      />

      {showNewPermModal && (
        <NewPermissionModal
          sectionTitle="Telegram"
          iconKey="telegram"
          folders={unifiedFolders}
          defaultFolderId={showNewPermModal.defaultFolderId}
          defaultIntegrationId="telegram"
          onClose={() => setShowNewPermModal(null)}
          onSave={handleCreatePermission}
        />
      )}

      {showNewFolderModal && (
        <NewFolderModal
          sectionTitle="Telegram"
          iconKey="telegram"
          onClose={() => setShowNewFolderModal(false)}
          onSave={handleCreateFolder}
        />
      )}
    </>
  );
};
