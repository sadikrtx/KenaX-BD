import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  EmailTemplate,
  GmailAlertSettings,
  GmailPermissionItem,
  GmailPermissionsConfig,
} from '../../types/index.ts';
import type {
  CustomPermissionFolderDef,
  CustomPermissionItemDef,
} from '../../lib/integrationCatalogue.ts';
import {
  deriveGmailConnectionState,
  getActiveEmailTemplates,
  getActiveGmailSettings,
  GMAIL_CONNECTION_UPDATED_EVENT,
  invalidateEmailCache,
} from '../../lib/emailService.ts';
import { getEmailLogsFromDB, saveGmailAlertSettingsToDB } from '../../lib/firebase.ts';
import {
  getChannelStatusTone,
  resolveCanonicalIntegrationsHub,
} from '../../lib/notificationChannelsResolver.ts';
import {
  getActiveGmailPermissions,
  GMAIL_PERMISSIONS_UPDATED_EVENT,
  GMAIL_TRIGGER_DEFINITIONS,
  saveGmailPermissionsConfig,
} from '../../lib/gmailPermissions.ts';
import {
  createCustomPermissionFolder,
  createCustomPermissionItem,
  deleteCustomPermissionFolder,
  deleteCustomPermissionItem,
  fetchIntegrationPermissions,
  INTEGRATIONS_UPDATED_EVENT,
  PERMISSIONS_UPDATED_EVENT,
  updateIntegrationPermissions,
} from '../../lib/integrationsApiClient.ts';
import {
  FolderPermissionSection,
  type UnifiedPermissionFolder,
  type UnifiedPermissionRowItem,
} from './permissions/FolderPermissionSection.tsx';
import {
  NewFolderModal,
  NewPermissionModal,
} from './permissions/PermissionCreationModals.tsx';

interface GmailPermissionsSectionProps {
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

const GMAIL_FOLDER_DEFS: Array<{ id: string; labelBn: string; keys: string[] }> = [
  {
    id: 'customer_emails',
    labelBn: 'কাস্টমার ইমেইল',
    keys: ['notifyOnUserRegister', 'notifyOnNewOrder', 'notifyOnAddToCart', 'notifyOnWishlist'],
  },
  {
    id: 'staff_admin_emails',
    labelBn: 'অ্যাডমিন ও স্টাফ অ্যালার্ট',
    keys: ['notifyOnStaffAudit', 'superAdminAuditMirror'],
  },
  {
    id: 'tools_templates',
    labelBn: 'টেস্ট ও টেমপ্লেট',
    keys: ['sendTestEmail', 'editTemplates'],
  },
];

export const GmailPermissionsSection: React.FC<GmailPermissionsSectionProps> = ({
  actorLabel,
  searchQuery = '',
  isFocused = false,
  onRecordAuditLog,
}) => {
  const [visible, setVisible] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [gmailSettings, setGmailSettings] = useState<GmailAlertSettings | null>(null);
  const [config, setConfig] = useState<GmailPermissionsConfig>({ items: [] });
  const [_templates, setTemplates] = useState<Record<string, EmailTemplate>>({});

  // Server-stored custom folders & custom permissions for 'gmail'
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

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      invalidateEmailCache();
      const [settingsData, templatesData, logsData, hubRes] = await Promise.all([
        getActiveGmailSettings(),
        getActiveEmailTemplates(),
        getEmailLogsFromDB(60).catch(() => []),
        resolveCanonicalIntegrationsHub().catch(() => null),
      ]);
      const gmailHubRec = hubRes?.integrations?.find((x) => x.id === 'gmail');
      const derived = deriveGmailConnectionState(settingsData, logsData);
      const isDisconnectedInHub = Boolean(gmailHubRec?.disconnected);
      const isAdded = !isDisconnectedInHub && (derived.isAdded || (gmailHubRec?.status === 'connected' || gmailHubRec?.status === 'partial'));

      const effectiveStatus = isDisconnectedInHub
        ? 'disconnected'
        : derived.status !== 'not_connected'
        ? derived.status
        : gmailHubRec?.status || 'not_connected';

      const nextLabel = isDisconnectedInHub
        ? 'সংযোগ বিচ্ছিন্ন'
        : derived.status !== 'not_connected'
        ? derived.labelBn
        : effectiveStatus === 'connected'
        ? 'সংযুক্ত'
        : effectiveStatus === 'partial'
        ? 'আংশিক সেটআপ'
        : 'সংযুক্ত নয়';

      setStatusLabel(nextLabel);
      setStatusTone(getChannelStatusTone(effectiveStatus, isDisconnectedInHub));
      setGmailSettings(settingsData);
      setVisible(isAdded);
      setTemplates(templatesData);

      if (isAdded) {
        const [permCfg, extraRes] = await Promise.all([
          getActiveGmailPermissions(settingsData),
          fetchIntegrationPermissions('gmail').catch(() => null),
        ]);
        setConfig(permCfg);
        if (extraRes) {
          setExtraPerms(extraRes.permissions || {});
          setCustomFolders(Array.isArray(extraRes.customFolders) ? extraRes.customFolders : []);
          setCustomItems(Array.isArray(extraRes.customItems) ? extraRes.customItems : []);
        }
      }
      setErrorMsg(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gmail পারমিশন লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const handleSync = () => loadAll();
    window.addEventListener(GMAIL_CONNECTION_UPDATED_EVENT, handleSync);
    window.addEventListener(GMAIL_PERMISSIONS_UPDATED_EVENT, handleSync);
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, handleSync);
    return () => {
      window.removeEventListener(GMAIL_CONNECTION_UPDATED_EVENT, handleSync);
      window.removeEventListener(GMAIL_PERMISSIONS_UPDATED_EVENT, handleSync);
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
      window.removeEventListener(PERMISSIONS_UPDATED_EVENT, handleSync);
    };
  }, [loadAll]);

  const builtInKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const f of GMAIL_FOLDER_DEFS) {
      for (const k of f.keys) s.add(k);
    }
    return s;
  }, []);

  const unifiedFolders: UnifiedPermissionFolder[] = useMemo(() => {
    const itemByKey = new Map<string, GmailPermissionItem>();
    const legacyCustomItems: GmailPermissionItem[] = [];
    for (const it of config.items) {
      if (builtInKeySet.has(it.key)) {
        itemByKey.set(it.key, it);
      } else {
        legacyCustomItems.push(it);
      }
    }

    const customByFolder = new Map<string, CustomPermissionItemDef[]>();
    const knownFolderIds = new Set<string>([
      ...GMAIL_FOLDER_DEFS.map((f) => f.id),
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

    const folders: UnifiedPermissionFolder[] = GMAIL_FOLDER_DEFS.map((def, idx) => {
      const builtInRows: UnifiedPermissionRowItem[] = def.keys
        .map((key) => itemByKey.get(key))
        .filter((it): it is GmailPermissionItem => Boolean(it))
        .map((it) => ({
          id: it.id,
          key: it.key,
          labelBn: it.labelBn,
          enabled: Boolean(it.enabled),
          isCustom: false,
          busy: busyKey === it.key,
        }));

      const legacyRows: UnifiedPermissionRowItem[] =
        idx === 0
          ? legacyCustomItems.map((it) => ({
              id: it.id,
              key: it.key,
              labelBn: it.labelBn,
              enabled: Boolean(it.enabled),
              isCustom: true,
              busy: busyKey === it.key,
            }))
          : [];

      const extraRows: UnifiedPermissionRowItem[] = (customByFolder.get(def.id) || []).map(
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
        id: def.id,
        labelBn: def.labelBn,
        isCustom: false,
        items: [...builtInRows, ...legacyRows, ...extraRows, ...orphanRows],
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

    return [...folders, ...ownerFolders];
  }, [config.items, builtInKeySet, customFolders, customItems, extraPerms, busyKey]);

  // Visibility Gate: exists ONLY while Gmail integration is connected
  if (!loading && !visible) {
    return null;
  }
  if (loading && !visible) {
    return null;
  }

  const handleToggleItem = async (item: UnifiedPermissionRowItem) => {
    if (busyKey) return;
    const isExtraCustom = customItems.some((ci) => ci.id === item.id || ci.key === item.key);
    const nextEnabled = !item.enabled;
    setBusyKey(item.key);
    setErrorMsg(null);

    if (isExtraCustom) {
      setExtraPerms((prev) => ({ ...prev, [item.key]: nextEnabled }));
      try {
        const res = await updateIntegrationPermissions('gmail', { [item.key]: nextEnabled });
        if (res.permissions) setExtraPerms(res.permissions);
        if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
        onRecordAuditLog?.(
          nextEnabled ? 'Gmail Permission Enabled' : 'Gmail Permission Disabled',
          'Gmail Permissions',
          item.key,
          `Gmail — "${item.labelBn}" ${nextEnabled ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
          { staffEmail: actorLabel }
        );
      } catch (err: any) {
        setExtraPerms((prev) => ({ ...prev, [item.key]: !nextEnabled }));
        setErrorMsg(err?.message || 'পারমিশন সংরক্ষণ ব্যর্থ হয়েছে।');
      } finally {
        setBusyKey(null);
      }
      return;
    }

    // Legacy / Built-in Gmail Firestore permission item
    const prevItems = config.items;
    const nextItems = config.items.map((it) =>
      it.id === item.id || it.key === item.key ? { ...it, enabled: nextEnabled } : it
    );
    setConfig((prev) => ({ ...prev, items: nextItems }));
    try {
      if (gmailSettings) {
        const triggerDef = GMAIL_TRIGGER_DEFINITIONS.find(
          (t) => t.builtInPermissionKey === item.key && t.settingField
        );
        if (triggerDef?.settingField) {
          const updatedSettings: GmailAlertSettings = {
            ...gmailSettings,
            [triggerDef.settingField]: nextEnabled,
          };
          await saveGmailAlertSettingsToDB(updatedSettings);
          invalidateEmailCache();
          setGmailSettings(updatedSettings);
        }
      }
      const ordered = nextItems.map((it, idx) => ({
        ...it,
        order: idx,
        updatedAt: new Date().toISOString(),
      }));
      const saved = await saveGmailPermissionsConfig({ items: ordered }, actorLabel);
      setConfig(saved);
      onRecordAuditLog?.(
        nextEnabled ? 'Gmail Permission Enabled' : 'Gmail Permission Disabled',
        'Gmail Permissions',
        item.key,
        `"${item.labelBn}" পারমিশন ${nextEnabled ? 'চালু' : 'বন্ধ'} করা হয়েছে`,
        { staffEmail: actorLabel }
      );
    } catch (err: any) {
      setConfig((prev) => ({ ...prev, items: prevItems }));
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
      const folderRes = await createCustomPermissionFolder('gmail', {
        labelBn: payload.newFolderNameBn,
      });
      targetFolderId = folderRes.folder.id;
    }
    const res = await createCustomPermissionItem('gmail', {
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
      'Custom Gmail Permission Added',
      'Gmail Permissions',
      'gmail',
      `Gmail — নতুন পারমিশন "${payload.labelBn}" যুক্ত হয়েছে`,
      { staffEmail: actorLabel }
    );
  };

  const handleCreateFolder = async (labelBn: string) => {
    const res = await createCustomPermissionFolder('gmail', { labelBn });
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
    onRecordAuditLog?.(
      'Custom Gmail Folder Created',
      'Gmail Permissions',
      'gmail',
      `Gmail — নতুন ফোল্ডার "${labelBn}" তৈরি হয়েছে`,
      { staffEmail: actorLabel }
    );
  };

  const handleDeleteCustomItem = async (item: UnifiedPermissionRowItem) => {
    const isExtraCustom = customItems.some((ci) => ci.id === item.id || ci.key === item.key);
    if (isExtraCustom) {
      const res = await deleteCustomPermissionItem('gmail', item.id);
      if (res.permissions) setExtraPerms(res.permissions);
      if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
      if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
      return;
    }
    const legacyTarget = config.items.find((it) => !it.isBuiltIn && it.id === item.id);
    if (!legacyTarget) return;
    const nextItems = config.items.filter((i) => i.id !== item.id);
    const ordered = nextItems.map((it, idx) => ({
      ...it,
      order: idx,
      updatedAt: new Date().toISOString(),
    }));
    const saved = await saveGmailPermissionsConfig({ items: ordered }, actorLabel);
    setConfig(saved);
    onRecordAuditLog?.(
      'Custom Gmail Permission Deleted',
      'Gmail Permissions',
      item.key,
      `"${item.labelBn}" কাস্টম পারমিশন মুছে ফেলা হয়েছে`,
      { staffEmail: actorLabel }
    );
  };

  const handleDeleteCustomFolder = async (folder: UnifiedPermissionFolder) => {
    const res = await deleteCustomPermissionFolder('gmail', folder.id);
    if (res.permissions) setExtraPerms(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
  };

  return (
    <>
      <FolderPermissionSection
        sectionId="gmail"
        title="Gmail"
        iconKey="gmail"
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
          sectionTitle="Gmail"
          iconKey="gmail"
          folders={unifiedFolders}
          defaultFolderId={showNewPermModal.defaultFolderId}
          defaultIntegrationId="gmail"
          onClose={() => setShowNewPermModal(null)}
          onSave={handleCreatePermission}
        />
      )}

      {showNewFolderModal && (
        <NewFolderModal
          sectionTitle="Gmail"
          iconKey="gmail"
          onClose={() => setShowNewFolderModal(false)}
          onSave={handleCreateFolder}
        />
      )}
    </>
  );
};
