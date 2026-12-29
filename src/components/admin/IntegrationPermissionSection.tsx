import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CustomPermissionFolderDef,
  CustomPermissionItemDef,
  CustomPermissionSectionDef,
  IntegrationPermissionFolderDef,
  IntegrationPublicState,
} from '../../lib/integrationCatalogue.ts';
import {
  createCustomPermissionFolder,
  createCustomPermissionItem,
  deleteCustomPermissionFolder,
  deleteCustomPermissionItem,
  deleteCustomPermissionSection,
  fetchIntegrationPermissions,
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

interface IntegrationPermissionSectionProps {
  integration?: IntegrationPublicState;
  customSection?: CustomPermissionSectionDef;
  isCustomSection?: boolean;
  isFocused?: boolean;
  searchQuery?: string;
  onSectionDeleted?: () => void;
  onNavigateToIntegration?: () => void;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: Record<string, any>
  ) => void;
}

export const IntegrationPermissionSection: React.FC<IntegrationPermissionSectionProps> = ({
  integration,
  customSection,
  isCustomSection = false,
  isFocused = false,
  searchQuery = '',
  onSectionDeleted,
  onRecordAuditLog,
}) => {
  const targetId = isCustomSection ? customSection?.id || '' : integration?.id || '';
  const title = isCustomSection
    ? customSection?.nameBn || 'নিজস্ব সেকশন'
    : integration?.name || targetId;
  const iconKey = isCustomSection ? customSection?.iconKey || 'plug' : integration?.id || 'plug';
  const defaultIntegrationId = isCustomSection
    ? customSection?.linkedIntegrationId || undefined
    : integration?.id || undefined;

  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [derivedFolders, setDerivedFolders] = useState<IntegrationPermissionFolderDef[]>([]);
  const [customFolders, setCustomFolders] = useState<CustomPermissionFolderDef[]>([]);
  const [customItems, setCustomItems] = useState<CustomPermissionItemDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showNewPermModal, setShowNewPermModal] = useState<{ defaultFolderId?: string } | null>(
    null
  );
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);

  const loadPermissions = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    try {
      const res = await fetchIntegrationPermissions(targetId);
      setPermissions(res.permissions || {});
      setDerivedFolders(Array.isArray(res.derivedFolders) ? res.derivedFolders : []);
      setCustomFolders(Array.isArray(res.customFolders) ? res.customFolders : []);
      setCustomItems(Array.isArray(res.customItems) ? res.customItems : []);
      setErrorMsg(null);
    } catch (err: any) {
      const msg = String(err?.message || '');
      // Worker has no per-integration permissions route yet: that is not an
      // integration failure, so do not brand the section "সমস্যা আছে".
      if (msg.includes('api_route_not_found')) {
        setErrorMsg(null);
      } else {
        setErrorMsg(msg || 'পারমিশন লোড করা যায়নি।');
      }
    } finally {
      setLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    loadPermissions();
    const onSync = () => loadPermissions();
    window.addEventListener(PERMISSIONS_UPDATED_EVENT, onSync);
    return () => window.removeEventListener(PERMISSIONS_UPDATED_EVENT, onSync);
  }, [loadPermissions]);

  const unifiedFolders: UnifiedPermissionFolder[] = useMemo(() => {
    const customItemsByFolder = new Map<string, CustomPermissionItemDef[]>();
    const knownFolderIds = new Set<string>([
      ...derivedFolders.map((f) => f.id),
      ...customFolders.map((f) => f.id),
    ]);
    const orphanedCustomItems: CustomPermissionItemDef[] = [];

    for (const item of customItems) {
      if (knownFolderIds.has(item.folderId)) {
        const list = customItemsByFolder.get(item.folderId) || [];
        list.push(item);
        customItemsByFolder.set(item.folderId, list);
      } else {
        orphanedCustomItems.push(item);
      }
    }

    const builtInFolders: UnifiedPermissionFolder[] = derivedFolders.map((df) => {
      const baseItems: UnifiedPermissionRowItem[] = df.items.map((it) => ({
        id: it.key,
        key: it.key,
        labelBn: it.labelBn,
        enabled: Boolean(permissions[it.key]),
        isCustom: false,
        busy: busyKey === it.key,
      }));
      const extraCustom = (customItemsByFolder.get(df.id) || []).map<UnifiedPermissionRowItem>(
        (ci) => ({
          id: ci.id,
          key: ci.key,
          labelBn: ci.labelBn,
          enabled: Boolean(permissions[ci.key] ?? ci.enabled),
          isCustom: true,
          busy: busyKey === ci.key,
        })
      );
      return {
        id: df.id,
        labelBn: df.labelBn,
        isCustom: false,
        items: [...baseItems, ...extraCustom],
      };
    });

    const ownerFolders: UnifiedPermissionFolder[] = customFolders.map((cf) => ({
      id: cf.id,
      labelBn: cf.labelBn,
      isCustom: true,
      items: (customItemsByFolder.get(cf.id) || []).map<UnifiedPermissionRowItem>((ci) => ({
        id: ci.id,
        key: ci.key,
        labelBn: ci.labelBn,
        enabled: Boolean(permissions[ci.key] ?? ci.enabled),
        isCustom: true,
        busy: busyKey === ci.key,
      })),
    }));

    const combined = [...builtInFolders, ...ownerFolders];
    if (orphanedCustomItems.length > 0) {
      const mappedOrphans: UnifiedPermissionRowItem[] = orphanedCustomItems.map((ci) => ({
        id: ci.id,
        key: ci.key,
        labelBn: ci.labelBn,
        enabled: Boolean(permissions[ci.key] ?? ci.enabled),
        isCustom: true,
        busy: busyKey === ci.key,
      }));
      if (combined.length > 0) {
        combined[0] = {
          ...combined[0],
          items: [...combined[0].items, ...mappedOrphans],
        };
      } else {
        combined.push({
          id: 'custom_default',
          labelBn: 'সাধারণ',
          isCustom: false,
          items: mappedOrphans,
        });
      }
    }

    return combined;
  }, [derivedFolders, customFolders, customItems, permissions, busyKey]);

  if (!targetId) return null;

  const handleToggleItem = async (item: UnifiedPermissionRowItem) => {
    if (busyKey) return;
    const prevVal = Boolean(item.enabled);
    const nextVal = !prevVal;
    setPermissions((cur) => ({ ...cur, [item.key]: nextVal }));
    setBusyKey(item.key);
    setErrorMsg(null);
    try {
      const res = await updateIntegrationPermissions(targetId, { [item.key]: nextVal });
      if (res.permissions) setPermissions(res.permissions);
      if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
      onRecordAuditLog?.(
        'Integration Permission Toggled',
        'Permissions',
        targetId,
        `${title} — ${item.labelBn}: ${nextVal ? 'চালু' : 'বন্ধ'}`
      );
    } catch (err: any) {
      setPermissions((cur) => ({ ...cur, [item.key]: prevVal }));
      setErrorMsg(err?.message || 'পারমিশন সংরক্ষণ করা যায়নি।');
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
      const folderRes = await createCustomPermissionFolder(targetId, {
        labelBn: payload.newFolderNameBn,
      });
      targetFolderId = folderRes.folder.id;
    }
    const res = await createCustomPermissionItem(targetId, {
      labelBn: payload.labelBn,
      folderId: targetFolderId,
      newFolderName: !targetFolderId ? payload.newFolderNameBn : undefined,
      targetIntegrationId: payload.targetIntegrationId,
      targetActionKey: payload.targetActionKey,
      enabled: true,
    });
    if (res.permissions) setPermissions(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
    onRecordAuditLog?.(
      'Custom Permission Created',
      'Permissions',
      targetId,
      `${title} — নতুন পারমিশন "${payload.labelBn}" (${payload.targetIntegrationId} → ${payload.targetActionKey}) যুক্ত হয়েছে`
    );
  };

  const handleCreateFolder = async (labelBn: string) => {
    const res = await createCustomPermissionFolder(targetId, { labelBn });
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
    onRecordAuditLog?.(
      'Custom Permission Folder Created',
      'Permissions',
      targetId,
      `${title} — নতুন ফোল্ডার "${labelBn}" তৈরি হয়েছে`
    );
  };

  const handleDeleteCustomItem = async (item: UnifiedPermissionRowItem) => {
    const res = await deleteCustomPermissionItem(targetId, item.id);
    if (res.permissions) setPermissions(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
    onRecordAuditLog?.(
      'Custom Permission Deleted',
      'Permissions',
      targetId,
      `${title} — "${item.labelBn}" মুছে ফেলা হয়েছে`
    );
  };

  const handleDeleteCustomFolder = async (folder: UnifiedPermissionFolder) => {
    const res = await deleteCustomPermissionFolder(targetId, folder.id);
    if (res.permissions) setPermissions(res.permissions);
    if (Array.isArray(res.customFolders)) setCustomFolders(res.customFolders);
    if (Array.isArray(res.customItems)) setCustomItems(res.customItems);
    onRecordAuditLog?.(
      'Custom Permission Folder Deleted',
      'Permissions',
      targetId,
      `${title} — "${folder.labelBn}" ফোল্ডার মুছে ফেলা হয়েছে`
    );
  };

  const handleDeleteCustomSection = async () => {
    await deleteCustomPermissionSection(targetId);
    onRecordAuditLog?.(
      'Custom Permission Section Deleted',
      'Permissions',
      targetId,
      `"${title}" সেকশন মুছে ফেলা হয়েছে`
    );
    onSectionDeleted?.();
  };

  const statusLabel = isCustomSection
    ? 'নিজস্ব সেকশন'
    : integration?.disconnected
      ? 'সংযোগ বিচ্ছিন্ন'
      : errorMsg || integration?.status === 'error'
        ? 'সমস্যা আছে'
        : integration?.status === 'partial'
          ? 'আংশিক সেটআপ'
          : 'সংযুক্ত';

  const statusTone = isCustomSection
    ? 'custom'
    : integration?.disconnected
      ? 'disconnected'
      : errorMsg || integration?.status === 'error'
        ? 'error'
        : integration?.status === 'partial'
          ? 'warning'
          : 'connected';

  return (
    <>
      <FolderPermissionSection
        sectionId={targetId}
        title={title}
        iconKey={iconKey}
        statusLabel={statusLabel}
        statusTone={statusTone}
        isCustomSection={isCustomSection}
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
        onDeleteCustomSection={isCustomSection ? handleDeleteCustomSection : undefined}
      />

      {showNewPermModal && (
        <NewPermissionModal
          sectionTitle={title}
          iconKey={iconKey}
          folders={unifiedFolders}
          defaultFolderId={showNewPermModal.defaultFolderId}
          defaultIntegrationId={defaultIntegrationId}
          onClose={() => setShowNewPermModal(null)}
          onSave={handleCreatePermission}
        />
      )}

      {showNewFolderModal && (
        <NewFolderModal
          sectionTitle={title}
          iconKey={iconKey}
          onClose={() => setShowNewFolderModal(false)}
          onSave={handleCreateFolder}
        />
      )}
    </>
  );
};
