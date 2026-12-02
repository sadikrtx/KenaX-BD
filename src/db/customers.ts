import fs from 'fs';
import path from 'path';
import type { CustomerRecord } from '../types/index.ts';
import {
  isPseudoStaffCustomerId,
  isRegisteredCustomerAccount,
  mergeAliasList,
  mergeDeliveryAddresses,
  normalizePhoneKey,
} from '../utils/customerPhoneIdentity.ts';

const DATA_DIR = path.join(process.cwd(), 'data');
const PROD_CUSTOMERS_FILE = path.join(DATA_DIR, 'server_customers.json');
const PREVIEW_CUSTOMERS_FILE = path.join(DATA_DIR, 'preview_customers.json');

function getCustomersFile(isEnvPreview?: boolean): string {
  return isEnvPreview ? PREVIEW_CUSTOMERS_FILE : PROD_CUSTOMERS_FILE;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getAllCustomersFromStore(isEnvPreview?: boolean): CustomerRecord[] {
  ensureDataDir();
  const file = getCustomersFile(isEnvPreview);
  try {
    if (!fs.existsSync(file)) return [];
    const raw = fs.readFileSync(file, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((c) => c && c.id && !isPseudoStaffCustomerId(c.id));
    }
    return [];
  } catch (err) {
    console.warn(`[Customers Store] Read error (${isEnvPreview ? 'preview' : 'prod'}):`, err);
    return [];
  }
}

export function replaceAllCustomersInStore(customers: CustomerRecord[], isEnvPreview?: boolean): CustomerRecord[] {
  ensureDataDir();
  const file = getCustomersFile(isEnvPreview);
  const cleaned = (customers || []).filter((c) => c && c.id && !isPseudoStaffCustomerId(c.id));
  try {
    fs.writeFileSync(file, JSON.stringify(cleaned, null, 2), 'utf-8');
  } catch (err) {
    console.error(`[Customers Store] Replace write error:`, err);
  }
  return cleaned;
}

/**
 * Saves or upserts a customer record enforcing ONE record per normalized phone number.
 * Never creates duplicate phone records in server storage.
 */
export function saveCustomerToStore(customer: CustomerRecord, isEnvPreview?: boolean): CustomerRecord {
  if (!customer || !customer.id || isPseudoStaffCustomerId(customer.id)) {
    return customer;
  }
  ensureDataDir();
  const file = getCustomersFile(isEnvPreview);
  const current = getAllCustomersFromStore(isEnvPreview);
  const incomingPhone = normalizePhoneKey(customer.mobile || customer.phone || customer.normalizedPhone);
  const incomingRegistered = isRegisteredCustomerAccount(customer);

  // Find ALL matching existing records (same ID or same normalized phone)
  const matchingIndices: number[] = [];
  current.forEach((c, idx) => {
    const idHit = c.id === customer.id;
    const phoneHit =
      Boolean(incomingPhone) &&
      normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone) === incomingPhone;
    if (idHit || phoneHit) {
      matchingIndices.push(idx);
    }
  });

  if (matchingIndices.length > 0) {
    const matchedRecords = matchingIndices.map((idx) => current[idx]);
    const primaryExisting =
      matchedRecords.find((c) => c.id === customer.id) ||
      matchedRecords.find(isRegisteredCustomerAccount) ||
      matchedRecords[0];

    const isRegistered = incomingRegistered || matchedRecords.some(isRegisteredCustomerAccount);
    const mergedName = customer.name || primaryExisting.name;
    const mergedAliases = mergeAliasList(
      mergedName,
      customer.aliases,
      customer.previousNames,
      matchedRecords.map((c) => c.name),
      matchedRecords.flatMap((c) => (Array.isArray(c.aliases) ? c.aliases : [])),
      matchedRecords.flatMap((c) => (Array.isArray(c.previousNames) ? c.previousNames : []))
    );
    const mergedOrderIds = Array.from(
      new Set([
        ...(Array.isArray(customer.orderIds) ? customer.orderIds : []),
        ...matchedRecords.flatMap((c) => (Array.isArray(c.orderIds) ? c.orderIds : [])),
      ])
    );
    const mergedAddresses = mergeDeliveryAddresses(
      customer.addresses,
      customer.savedAddresses,
      ...matchedRecords.map((c) => c.addresses),
      ...matchedRecords.map((c) => c.savedAddresses)
    );

    const registeredSource = incomingRegistered
      ? customer
      : matchedRecords.find(isRegisteredCustomerAccount) || primaryExisting;

    const merged: CustomerRecord = {
      ...primaryExisting,
      ...customer,
      id: customer.id || primaryExisting.id,
      name: mergedName,
      mobile: incomingPhone || customer.mobile || primaryExisting.mobile,
      phone: incomingPhone || customer.phone || primaryExisting.phone,
      normalizedPhone: incomingPhone || primaryExisting.normalizedPhone,
      customerType: isRegistered ? 'registered' : 'guest',
      isGuest: !isRegistered,
      isGuestAccount: !isRegistered,
      aliases: mergedAliases,
      previousNames: mergedAliases,
      orderIds: mergedOrderIds,
      addresses: mergedAddresses,
      savedAddresses: mergedAddresses,
      ...(registeredSource.passwordHash ? { passwordHash: registeredSource.passwordHash } : {}),
      ...(registeredSource.uid ? { uid: registeredSource.uid } : {}),
      isV2Account: true,
    };

    const matchSet = new Set(matchingIndices);
    const nextList = current.filter((_, idx) => !matchSet.has(idx));
    nextList.unshift(merged);

    try {
      fs.writeFileSync(file, JSON.stringify(nextList, null, 2), 'utf-8');
    } catch (err) {
      console.error(`[Customers Store] Write error:`, err);
    }
    return merged;
  }

  const normalizedNew: CustomerRecord = {
    ...customer,
    mobile: incomingPhone || customer.mobile,
    phone: incomingPhone || customer.phone || customer.mobile,
    normalizedPhone: incomingPhone || customer.normalizedPhone,
    customerType: incomingRegistered ? 'registered' : 'guest',
    isGuest: !incomingRegistered,
    isGuestAccount: !incomingRegistered,
    aliases: mergeAliasList(customer.name, customer.aliases, customer.previousNames),
    previousNames: mergeAliasList(customer.name, customer.aliases, customer.previousNames),
    isV2Account: true,
  };

  current.unshift(normalizedNew);

  try {
    fs.writeFileSync(file, JSON.stringify(current, null, 2), 'utf-8');
  } catch (err) {
    console.error(`[Customers Store] Write error:`, err);
  }
  return normalizedNew;
}

export function updateCustomerInStore(
  id: string,
  updates: Partial<CustomerRecord>,
  isEnvPreview?: boolean
): CustomerRecord | null {
  ensureDataDir();
  const file = getCustomersFile(isEnvPreview);
  const current = getAllCustomersFromStore(isEnvPreview);
  const idx = current.findIndex((c) => c.id === id);
  if (idx === -1) return null;

  const updated: CustomerRecord = { ...current[idx], ...updates, id };
  if (updates.mobile || updates.phone) {
    const norm = normalizePhoneKey(updates.mobile || updates.phone);
    if (norm) {
      updated.mobile = norm;
      updated.phone = norm;
      updated.normalizedPhone = norm;
    }
  }
  if (updates.name && updates.name.trim() && updates.name.trim().toLowerCase() !== current[idx].name?.trim().toLowerCase()) {
    const nextAliases = mergeAliasList(updates.name, current[idx].name, current[idx].aliases, current[idx].previousNames);
    updated.aliases = nextAliases;
    updated.previousNames = nextAliases;
  }

  current[idx] = updated;
  try {
    fs.writeFileSync(file, JSON.stringify(current, null, 2), 'utf-8');
  } catch (err) {
    console.error(`[Customers Store] Update error:`, err);
  }
  return current[idx];
}

export function findCustomerInStore(identifier: string, isEnvPreview?: boolean): CustomerRecord | null {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const normPhone = normalizePhoneKey(raw);
  const all = getAllCustomersFromStore(isEnvPreview);
  return (
    all.find((c) => {
      if (c.id === raw) return true;
      if (normPhone && normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone) === normPhone) {
        return true;
      }
      if (c.email && c.email.trim().toLowerCase() === lower) return true;
      return false;
    }) || null
  );
}

export function deleteCustomerFromStore(id: string, isEnvPreview?: boolean): boolean {
  ensureDataDir();
  const file = getCustomersFile(isEnvPreview);
  const current = getAllCustomersFromStore(isEnvPreview);
  const filtered = current.filter((c) => c.id !== id);
  if (filtered.length === current.length) return false;
  try {
    fs.writeFileSync(file, JSON.stringify(filtered, null, 2), 'utf-8');
  } catch (err) {
    console.error(`[Customers Store] Delete error:`, err);
  }
  return true;
}
