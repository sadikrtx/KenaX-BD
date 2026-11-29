import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { SMSPermissionKey, SMSPermissionsConfig } from '../../types/index.ts';
import type {
  CustomPermissionFolderDef,
  CustomPermissionItemDef,
} from '../../lib/integrationCatalogue.ts';
import {
  DEFAULT_SMS_PERMISSIONS,
  SMS_PERMISSION_GROUPS,
} from '../../lib/smsAutomationHelpers.ts';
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
import { getSMSSettingsFromDB } from '../../lib/firebase.ts';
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

interface SmsPermissionsSectionProps {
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

export const SmsPermissionsSection: React.FC<SmsPermissionsSectionProps> = ({
  actorLabel,
  searchQuery = '',
  isFocused = false,
  onRecordAuditLog,
}) => {
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [providerNameBn, setProviderNameBn] = useState('SMS Gateway');
  const [permissions, setPermissions] = useState<SMSPermissionsConfig>(DEFAULT_SMS_PERMISSIONS);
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
      const resp = await fetch('/api/sms/permissions', { credentials: 'include' });
      const data = isJsonApiResponse(resp) ? await resp.json().catch(() => ({})) : null;
      if (resp.ok && data?.success) {
        const isConn = Boolean(data.connected);
        setConnected(isConn);
        setStatusLabel(isConn ? 'সংযুক্ত' : 'সংযুক্ত নয়');
        setStatusTone(isConn ? 'connected' : 'disconnected');
        if (data.providerNameBn) setProviderNameBn(String(data.providerNameBn));
        if (data.permissions) {
          setPermissions({ ...DEFAULT_SMS_PERMISSIONS, ...data.permissions });
        }
        if (isConn) {
          const extraRes = await fetchIntegrationPermissions('sms_gateway').catch(() => null);
          if (extraRes) {
            setExtraPerms(extraRes.permissions || {});
            setCustomFolders(Array.isArray(extraRes.customFolders) ? extraRes.customFolders : []);
            setCustomItems(Array.isArray(extraRes.customItems) ? extraRes.customItems : []);
          }
        }
        setErrorMsg(null);
      } else {
        const [channelsRes, smsDb] = await Promise.all([
          resolveCanonicalAlertChannels().catch(() => null),
          getSMSSettingsFromDB().catch(() => null),
        ]);
        const smsCh = channelsRes?.channels?.find((c) => c.channel === 'SMS');
        const isVis = Boolean(smsCh && (smsCh.connected || smsCh.status === 'partial' || smsCh.status === 'unverified'));
        setConnected(isVis);
        if (smsCh) {
          setStatusLabel(getChannelStatusLabelBn(smsCh.status));
          setStatusTone(getChannelStatusTone(smsCh.status));
          if (smsCh.providerLabelBn) setProviderNameBn(smsCh.providerLabelBn);
        }
        if (smsDb?.permissions) {
          setPermissions({ ...DEFAULT_SMS_PERMISSIONS, ...smsDb.permissions });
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
      ...SMS_PERMISSION_GROUPS.map((g) => g.id),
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

    const builtInFolders: UnifiedPermissionFolder[] = SMS_PERMISSION_GROUPS.map((group, idx) => {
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
    });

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

  // Visibility Gate: renders ONLY while an SMS gateway is connected in Integration
  if (!connected) {
    return null;
  }

  const sectionTitle =
    providerNameBn && providerNameBn !== 'SMS গেটওয়ে'
      ? `SMS Gateway (${providerNameBn})`
      : 'SMS Gateway';

  const handleToggleItem = async (item: UnifiedPermissionRowItem) => {
    if (busyKey) return;
    const nextVal = !item.enabled;
    setBusyKey(item.key);
    setErrorMsg(null);

    if (item.isCustom) {
      setExtraPerms((prev) => ({ ...prev, [item.key]: nextVal }));
      try {
        const res = await updateIntegrationPermissions('sms_gateway', { [item.key]: nextVal });
        if (res.permissions) setExtraPerms(res.permissions);
        if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
        onRecordAuditLog?.(
          nextVal ? 'SMS Permission Enabled' : 'SMS Permission Disabled',
          'SMS Permissions',
          item.key,
          `"${item.labelBn}" SMS পারমিশন ${nextVal ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
          { staffEmail: actorLabel }
        );
      } catch (err: any) {
        setExtraPerms((prev) => ({ ...prev, [item.key]: !nextVal }));
        setErrorMsg(err?.message || 'SMS পারমিশন সংরক্ষণ ব্যর্থ হয়েছে।');
      } finally {
        setBusyKey(null);
      }
      return;
    }

    const key = item.key as SMSPermissionKey;
    const prevState = { ...permissions };
    const nextState: SMSPermissionsConfig = {
      ...permissions,
      [key]: nextVal,
    };
    setPermissions(nextState);
    try {
      const resp = await fetch('/api/sms/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ permissions: { [key]: nextVal }, actorName: actorLabel }),
      });
      if (!isJsonApiResponse(resp)) {
        throw new Error('SMS পারমিশন পরিবর্তনের জন্য Express সার্ভার সংযোগ প্রয়োজন।');
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'SMS পারমিশন সংরক্ষণ করা যায়নি।');
      }
      setPermissions(data.permissions || nextState);
      onRecordAuditLog?.(
        nextVal ? 'SMS Permission Enabled' : 'SMS Permission Disabled',
        'SMS Permissions',
        key,
        `"${item.labelBn}" SMS পারমিশন ${nextVal ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
        { staffEmail: actorLabel }
      );
    } catch (err: any) {
      setPermissions(prevState);
      setErrorMsg(err?.message || 'SMS পারমিশন সংরক্ষণ ব্যর্থ হয়েছে।');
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
      const folderRes = await createCustomPermissionFolder('sms_gateway', {
        labelBn: payload.newFolderNameBn,
      });
      targetFolderId = folderRes.folder.id;
    }
    const res = await createCustomPermissionItem('sms_gateway', {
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
      'Custom SMS Permission Added',
      'SMS Permissions',
      'sms_gateway',
      `SMS Gateway — নতুন পারমিশন "${payload.labelBn}" যুক্ত হয়েছে`,
      { staffEmail: actorLabel }
    );
  };

  const handleCreateFolder = async (labelBn: string) => {
    const res = await createCustomPermissionFolder('sms_gateway', { labelBn });
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  const handleDeleteCustomItem = async (item: UnifiedPermissionRowItem) => {
    const res = await deleteCustomPermissionItem('sms_gateway', item.id);
    if (res.permissions) setExtraPerms(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  const handleDeleteCustomFolder = async (folder: UnifiedPermissionFolder) => {
    const res = await deleteCustomPermissionFolder('sms_gateway', folder.id);
    if (res.permissions) setExtraPerms(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  return (
    <>
      <FolderPermissionSection
        sectionId="sms_gateway"
        title={sectionTitle}
        iconKey="sms_gateway"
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
          sectionTitle={sectionTitle}
          iconKey="sms_gateway"
          folders={unifiedFolders}
          defaultFolderId={showNewPermModal.defaultFolderId}
          defaultIntegrationId="sms_gateway"
          onClose={() => setShowNewPermModal(null)}
          onSave={handleCreatePermission}
        />
      )}

      {showNewFolderModal && (
        <NewFolderModal
          sectionTitle={sectionTitle}
          iconKey="sms_gateway"
          onClose={() => setShowNewFolderModal(false)}
          onSave={handleCreateFolder}
        />
      )}
    </>
  );
};
