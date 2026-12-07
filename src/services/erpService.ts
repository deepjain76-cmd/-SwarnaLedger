import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Company, Item, MetalRate, Party, Voucher, VoucherLine } from '../types/erp';
import { round2, round3, todayIso } from '../utils/calculations';

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function sanitizeStr(val: string | undefined | null, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

/**
 * Ensures the signed-in owner has a Company configuration document and default starter Masters
 * (standard jewellery loose item templates & today's editable Metal Bhav) on first sign-in.
 */
export async function ensureOwnerBootstrap(ownerId: string, displayName?: string | null): Promise<void> {
  const companyRef = doc(db, 'companies', ownerId);
  let snap;
  try {
    snap = await getDoc(companyRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `companies/${ownerId}`);
  }

  if (snap.exists()) return;

  const batch = writeBatch(db);
  const now = serverTimestamp();
  const today = todayIso();

  const defaultCompany = {
    ownerId,
    companyName: sanitizeStr(displayName ? `${displayName} Jewellers` : 'SWARNA LEDGER JEWELLERS', 120),
    address: 'Sarafa Bazar, Main Jewellery Market',
    phone: '',
    gstin: '',
    stateCode: '09',
    activeYear: '2026-2027',
    irPrefix: 'IR/',
    irNextNo: 1001,
    retailPrefix: 'INV/',
    retailNextNo: 101,
    purPrefix: 'PUR/',
    purNextNo: 101,
    defaultGstPct: 3,
    terms: '1. Goods once sold will be exchanged as per prevailing tunch & bhav.\n2. Subject to local jurisdiction.',
    stamps: ['999', '916', '22K', '84', '750', '18K', '925', '70'],
    areas: ['Local', 'Sarafa', 'City Center', 'Outstation'],
    createdAt: now,
    updatedAt: now,
  };
  batch.set(companyRef, defaultCompany);

  // Starter daily Metal Bhav (editable anytime via Ctrl+F6)
  const rateRef = doc(db, 'metalRates', makeDocId('rate'));
  batch.set(rateRef, {
    ownerId,
    date: today,
    gold24kPer10g: 88500,
    gold22kPer10g: 81125,
    gold18kPer10g: 66375,
    silver999PerKg: 98500,
    diamondPerCt: 45000,
    remarks: 'Opening Standard Bhav — Edit via Daily Metal Bhav (Ctrl+F6)',
    createdAt: now,
    updatedAt: now,
  });

  // Standard Loose Bulk Weight Categories (0 opening weight — ready for owner's actual opening stock)
  const starterItems = [
    {
      name: 'GOLD JEWELLERY 84',
      metal: 'Gold',
      category: 'Wholesale Ornaments',
      defaultStamp: '84',
      defaultTunch: 83.5,
      defaultWastage: 4.0,
      defaultLabourType: 'Net Wt',
      defaultLabourRate: 0,
      hsnCode: '7113',
    },
    {
      name: 'GOLD 22K HALLMARK (916)',
      metal: 'Gold',
      category: 'Retail Ornaments',
      defaultStamp: '916',
      defaultTunch: 91.6,
      defaultWastage: 4.5,
      defaultLabourType: 'Net Wt',
      defaultLabourRate: 0,
      hsnCode: '7113',
    },
    {
      name: 'GOLD 18K DIAMOND MOUNT (750)',
      metal: 'Gold',
      category: 'Diamond Jewellery',
      defaultStamp: '750',
      defaultTunch: 75.0,
      defaultWastage: 5.0,
      defaultLabourType: 'Net Wt',
      defaultLabourRate: 0,
      hsnCode: '7113',
    },
    {
      name: 'FINE GOLD BULLION 999',
      metal: 'Gold',
      category: 'Bullion',
      defaultStamp: '999',
      defaultTunch: 99.5,
      defaultWastage: 0,
      defaultLabourType: 'Fix',
      defaultLabourRate: 0,
      hsnCode: '7108',
    },
    {
      name: 'SILVER ORNAMENTS 925',
      metal: 'Silver',
      category: 'Silverware',
      defaultStamp: '925',
      defaultTunch: 92.5,
      defaultWastage: 3.0,
      defaultLabourType: 'Net Wt',
      defaultLabourRate: 0,
      hsnCode: '7113',
    },
    {
      name: 'LOOSE DIAMONDS (VVS/EF)',
      metal: 'Diamond',
      category: 'Loose Diamond',
      defaultStamp: 'VVS',
      defaultTunch: 0,
      defaultWastage: 0,
      defaultLabourType: 'Fix',
      defaultLabourRate: 0,
      hsnCode: '7102',
    },
  ];

  for (const item of starterItems) {
    const itemRef = doc(db, 'items', makeDocId('itm'));
    batch.set(itemRef, {
      ownerId,
      ...item,
      openingGrossWt: 0,
      openingNetWt: 0,
      openingFineWt: 0,
      openingDiaCt: 0,
      openingPcs: 0,
      currentGrossWt: 0,
      currentNetWt: 0,
      currentFineWt: 0,
      currentDiaCt: 0,
      currentPcs: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  // Default Walk-In Cash Sale account so cash customers can be billed immediately with mandatory Name & Mobile
  const cashPartyRef = doc(db, 'parties', makeDocId('pty'));
  batch.set(cashPartyRef, {
    ownerId,
    name: 'CASH SALE (WALK-IN)',
    group: 'Cash/Bank',
    area: 'Counter',
    phone: '',
    gstin: '',
    address: '',
    openingCash: 0,
    openingFineGold: 0,
    openingFineSilver: 0,
    currentCash: 0,
    currentFineGold: 0,
    currentFineSilver: 0,
    lastTransactionDate: today,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bootstrap');
  }
}

// --- Real-time Subscriptions ---

export function subscribeCompany(ownerId: string, cb: (company: Company | null) => void): Unsubscribe {
  const ref = doc(db, 'companies', ownerId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        cb(null);
      } else {
        cb({ id: snap.id, ...(snap.data() as Omit<Company, 'id'>) });
      }
    },
    (err) => handleFirestoreError(err, OperationType.GET, `companies/${ownerId}`)
  );
}

export function subscribeParties(ownerId: string, cb: (parties: Party[]) => void): Unsubscribe {
  const q = query(collection(db, 'parties'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Party, 'id'>) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      cb(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'parties')
  );
}

export function subscribeItems(ownerId: string, cb: (items: Item[]) => void): Unsubscribe {
  const q = query(collection(db, 'items'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Item, 'id'>) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      cb(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'items')
  );
}

export function subscribeMetalRates(ownerId: string, cb: (rates: MetalRate[]) => void): Unsubscribe {
  const q = query(collection(db, 'metalRates'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MetalRate, 'id'>) }))
        .sort((a, b) => {
          if (b.date !== a.date) return b.date.localeCompare(a.date);
          const tb = b.createdAt?.toMillis?.() ?? 0;
          const ta = a.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
      cb(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'metalRates')
  );
}

export function subscribeVouchers(ownerId: string, cb: (vouchers: Voucher[]) => void): Unsubscribe {
  const q = query(collection(db, 'vouchers'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Voucher, 'id'>) }))
        .sort((a, b) => {
          if (a.date !== b.date) return a.date.localeCompare(b.date);
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return ta - tb;
        });
      cb(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'vouchers')
  );
}

// --- Company Settings CRUD ---

export async function updateCompanySettings(
  company: Company,
  updates: Partial<Omit<Company, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const ref = doc(db, 'companies', company.id);
  const payload = {
    companyName: sanitizeStr(updates.companyName ?? company.companyName, 120) || 'SWARNA LEDGER',
    address: sanitizeStr(updates.address ?? company.address, 300),
    phone: sanitizeStr(updates.phone ?? company.phone, 30),
    gstin: sanitizeStr(updates.gstin ?? company.gstin, 20).toUpperCase(),
    stateCode: sanitizeStr(updates.stateCode ?? company.stateCode, 10),
    activeYear: sanitizeStr(updates.activeYear ?? company.activeYear, 16) || '2026-2027',
    irPrefix: sanitizeStr(updates.irPrefix ?? company.irPrefix, 12) || 'IR/',
    irNextNo: Math.max(1, Math.floor(Number(updates.irNextNo ?? company.irNextNo) || 1)),
    retailPrefix: sanitizeStr(updates.retailPrefix ?? company.retailPrefix, 12) || 'INV/',
    retailNextNo: Math.max(1, Math.floor(Number(updates.retailNextNo ?? company.retailNextNo) || 1)),
    purPrefix: sanitizeStr(updates.purPrefix ?? company.purPrefix, 12) || 'PUR/',
    purNextNo: Math.max(1, Math.floor(Number(updates.purNextNo ?? company.purNextNo) || 1)),
    defaultGstPct: Math.min(28, Math.max(0, round2(Number(updates.defaultGstPct ?? company.defaultGstPct) || 0))),
    terms: sanitizeStr(updates.terms ?? company.terms, 500),
    stamps: (updates.stamps ?? company.stamps).slice(0, 30).map((s) => sanitizeStr(s, 30)).filter(Boolean),
    areas: (updates.areas ?? company.areas).slice(0, 50).map((a) => sanitizeStr(a, 50)).filter(Boolean),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `companies/${company.id}`);
  }
}

// --- Party CRUD ---

export async function createParty(
  ownerId: string,
  data: Omit<Party, 'id' | 'ownerId' | 'currentCash' | 'currentFineGold' | 'currentFineSilver' | 'lastTransactionDate' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('pty');
  const now = serverTimestamp();
  const openingCash = round2(Number(data.openingCash) || 0);
  const openingFineGold = round3(Number(data.openingFineGold) || 0);
  const openingFineSilver = round3(Number(data.openingFineSilver) || 0);

  const payload = {
    ownerId,
    name: sanitizeStr(data.name, 120).toUpperCase(),
    group: data.group,
    area: sanitizeStr(data.area, 80),
    phone: sanitizeStr(data.phone, 30),
    gstin: sanitizeStr(data.gstin, 20).toUpperCase(),
    address: sanitizeStr(data.address, 250),
    openingCash,
    openingFineGold,
    openingFineSilver,
    currentCash: openingCash,
    currentFineGold: openingFineGold,
    currentFineSilver: openingFineSilver,
    lastTransactionDate: todayIso(),
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'parties', id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `parties/${id}`);
  }
}

export async function updateParty(
  existing: Party,
  updates: Partial<Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const newOpenCash = round2(Number(updates.openingCash ?? existing.openingCash) || 0);
  const newOpenGold = round3(Number(updates.openingFineGold ?? existing.openingFineGold) || 0);
  const newOpenSilver = round3(Number(updates.openingFineSilver ?? existing.openingFineSilver) || 0);

  // Adjust running balance by delta in opening balance
  const cashDelta = round2(newOpenCash - existing.openingCash);
  const goldDelta = round3(newOpenGold - existing.openingFineGold);
  const silverDelta = round3(newOpenSilver - existing.openingFineSilver);

  const payload = {
    name: sanitizeStr(updates.name ?? existing.name, 120).toUpperCase(),
    group: updates.group ?? existing.group,
    area: sanitizeStr(updates.area ?? existing.area, 80),
    phone: sanitizeStr(updates.phone ?? existing.phone, 30),
    gstin: sanitizeStr(updates.gstin ?? existing.gstin, 20).toUpperCase(),
    address: sanitizeStr(updates.address ?? existing.address, 250),
    openingCash: newOpenCash,
    openingFineGold: newOpenGold,
    openingFineSilver: newOpenSilver,
    currentCash: round2(existing.currentCash + cashDelta),
    currentFineGold: round3(existing.currentFineGold + goldDelta),
    currentFineSilver: round3(existing.currentFineSilver + silverDelta),
    lastTransactionDate: existing.lastTransactionDate || todayIso(),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'parties', existing.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `parties/${existing.id}`);
  }
}

export async function deleteParty(partyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'parties', partyId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `parties/${partyId}`);
  }
}

// --- Loose Bulk Stock Item CRUD ---

export async function createItem(
  ownerId: string,
  data: Omit<Item, 'id' | 'ownerId' | 'currentGrossWt' | 'currentNetWt' | 'currentFineWt' | 'currentDiaCt' | 'currentPcs' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeDocId('itm');
  const now = serverTimestamp();
  const openingGrossWt = round3(Number(data.openingGrossWt) || 0);
  const openingNetWt = round3(Number(data.openingNetWt) || 0);
  const openingFineWt = round3(Number(data.openingFineWt) || 0);
  const openingDiaCt = round2(Number(data.openingDiaCt) || 0);
  const openingPcs = Math.floor(Number(data.openingPcs) || 0);

  const payload = {
    ownerId,
    name: sanitizeStr(data.name, 120).toUpperCase(),
    metal: data.metal,
    category: sanitizeStr(data.category, 60),
    defaultStamp: sanitizeStr(data.defaultStamp, 30),
    defaultTunch: Math.min(100, Math.max(0, round2(Number(data.defaultTunch) || 0))),
    defaultWastage: Math.min(100, Math.max(0, round2(Number(data.defaultWastage) || 0))),
    defaultLabourType: data.defaultLabourType,
    defaultLabourRate: Math.max(0, round2(Number(data.defaultLabourRate) || 0)),
    hsnCode: sanitizeStr(data.hsnCode, 16) || '7113',
    openingGrossWt,
    openingNetWt,
    openingFineWt,
    openingDiaCt,
    openingPcs,
    currentGrossWt: openingGrossWt,
    currentNetWt: openingNetWt,
    currentFineWt: openingFineWt,
    currentDiaCt: openingDiaCt,
    currentPcs: openingPcs,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'items', id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `items/${id}`);
  }
}

export async function updateItem(
  existing: Item,
  updates: Partial<Omit<Item, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const newOpenG = round3(Number(updates.openingGrossWt ?? existing.openingGrossWt) || 0);
  const newOpenN = round3(Number(updates.openingNetWt ?? existing.openingNetWt) || 0);
  const newOpenF = round3(Number(updates.openingFineWt ?? existing.openingFineWt) || 0);
  const newOpenD = round2(Number(updates.openingDiaCt ?? existing.openingDiaCt) || 0);
  const newOpenP = Math.floor(Number(updates.openingPcs ?? existing.openingPcs) || 0);

  const payload = {
    name: sanitizeStr(updates.name ?? existing.name, 120).toUpperCase(),
    metal: updates.metal ?? existing.metal,
    category: sanitizeStr(updates.category ?? existing.category, 60),
    defaultStamp: sanitizeStr(updates.defaultStamp ?? existing.defaultStamp, 30),
    defaultTunch: Math.min(100, Math.max(0, round2(Number(updates.defaultTunch ?? existing.defaultTunch) || 0))),
    defaultWastage: Math.min(100, Math.max(0, round2(Number(updates.defaultWastage ?? existing.defaultWastage) || 0))),
    defaultLabourType: updates.defaultLabourType ?? existing.defaultLabourType,
    defaultLabourRate: Math.max(0, round2(Number(updates.defaultLabourRate ?? existing.defaultLabourRate) || 0)),
    hsnCode: sanitizeStr(updates.hsnCode ?? existing.hsnCode, 16) || '7113',
    openingGrossWt: newOpenG,
    openingNetWt: newOpenN,
    openingFineWt: newOpenF,
    openingDiaCt: newOpenD,
    openingPcs: newOpenP,
    currentGrossWt: round3(existing.currentGrossWt + (newOpenG - existing.openingGrossWt)),
    currentNetWt: round3(existing.currentNetWt + (newOpenN - existing.openingNetWt)),
    currentFineWt: round3(existing.currentFineWt + (newOpenF - existing.openingFineWt)),
    currentDiaCt: round2(existing.currentDiaCt + (newOpenD - existing.openingDiaCt)),
    currentPcs: existing.currentPcs + (newOpenP - existing.openingPcs),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'items', existing.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `items/${existing.id}`);
  }
}

export async function deleteItem(itemId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'items', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `items/${itemId}`);
  }
}

// --- Daily Metal Bhav CRUD ---

export async function saveMetalRate(
  ownerId: string,
  data: Omit<MetalRate, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeDocId('rate');
  const now = serverTimestamp();

  const base = {
    date: sanitizeStr(data.date, 20) || todayIso(),
    gold24kPer10g: Math.max(1, round2(Number(data.gold24kPer10g) || 0)),
    gold22kPer10g: Math.max(0, round2(Number(data.gold22kPer10g) || 0)),
    gold18kPer10g: Math.max(0, round2(Number(data.gold18kPer10g) || 0)),
    silver999PerKg: Math.max(0, round2(Number(data.silver999PerKg) || 0)),
    diamondPerCt: Math.max(0, round2(Number(data.diamondPerCt) || 0)),
    remarks: sanitizeStr(data.remarks, 200),
    updatedAt: now,
  };

  try {
    if (existingId) {
      await updateDoc(doc(db, 'metalRates', existingId), base);
    } else {
      await setDoc(doc(db, 'metalRates', id), {
        ownerId,
        ...base,
        createdAt: now,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(
      err,
      existingId ? OperationType.UPDATE : OperationType.CREATE,
      `metalRates/${id}`
    );
  }
}

export async function deleteMetalRate(rateId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'metalRates', rateId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `metalRates/${rateId}`);
  }
}

// --- Atomic Stock Delta Calculator ---

interface StockDelta {
  grossWt: number;
  netWt: number;
  fineWt: number;
  diaCt: number;
  pcs: number;
}

function accumulateLineStockDeltas(lines: VoucherLine[], multiplier: 1 | -1): Map<string, StockDelta> {
  const map = new Map<string, StockDelta>();
  for (const line of lines) {
    if (!line.itemId) continue;
    // Tran 'S' (Sale/Issue out of shop) REDUCES shop loose stock (-1).
    // Tran 'R' (Receipt/Purchase into shop) INCREASES shop loose stock (+1).
    const dir = (line.tran === 'S' ? -1 : 1) * multiplier;
    const fineWt =
      line.metal === 'Gold'
        ? line.fineGoldWt > 0
          ? line.fineGoldWt
          : round3((line.netWt * line.tunch) / 100)
        : line.metal === 'Silver'
          ? line.fineSilverWt > 0
            ? line.fineSilverWt
            : round3((line.netWt * line.tunch) / 100)
          : 0;

    const prev = map.get(line.itemId) ?? { grossWt: 0, netWt: 0, fineWt: 0, diaCt: 0, pcs: 0 };
    prev.grossWt = round3(prev.grossWt + dir * line.grossWt);
    prev.netWt = round3(prev.netWt + dir * line.netWt);
    prev.fineWt = round3(prev.fineWt + dir * fineWt);
    prev.diaCt = round2(prev.diaCt + dir * line.diaCt);
    prev.pcs = prev.pcs + dir * line.pcs;
    map.set(line.itemId, prev);
  }
  return map;
}

function mergeStockMaps(a: Map<string, StockDelta>, b: Map<string, StockDelta>): Map<string, StockDelta> {
  const merged = new Map<string, StockDelta>();
  for (const [k, v] of a.entries()) {
    merged.set(k, { ...v });
  }
  for (const [k, v] of b.entries()) {
    const prev = merged.get(k) ?? { grossWt: 0, netWt: 0, fineWt: 0, diaCt: 0, pcs: 0 };
    prev.grossWt = round3(prev.grossWt + v.grossWt);
    prev.netWt = round3(prev.netWt + v.netWt);
    prev.fineWt = round3(prev.fineWt + v.fineWt);
    prev.diaCt = round2(prev.diaCt + v.diaCt);
    prev.pcs = prev.pcs + v.pcs;
    merged.set(k, prev);
  }
  return merged;
}

/**
 * Atomically saves (creates or updates) a Voucher AND adjusts:
 * 1) Party running triple balance (Cash, Fine Gold, Fine Silver)
 * 2) Affected loose bulk stock items (Gross Wt, Net Wt, Fine Wt, Dia Ct, Pcs)
 * 3) Company next voucher number sequence (on create)
 */
export async function saveVoucherAtomic(params: {
  ownerId: string;
  company: Company;
  voucherPayload: Omit<Voucher, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;
  existingVoucher: Voucher | null;
  parties: Party[];
  items: Item[];
}): Promise<string> {
  const { ownerId, company, voucherPayload, existingVoucher, parties, items } = params;
  const batch = writeBatch(db);
  const now = serverTimestamp();

  const voucherId = existingVoucher ? existingVoucher.id : makeDocId('vch');
  const voucherRef = doc(db, 'vouchers', voucherId);

  const sanitizedLines = voucherPayload.lines
    .filter((l) => l.itemName.trim() !== '' || l.grossWt > 0 || l.itemSaleValue > 0 || l.diaCt > 0)
    .slice(0, 50);

  const sanitizedSettlements = voucherPayload.settlements.slice(0, 30);

  const voucherFields = {
    voucherNo: sanitizeStr(voucherPayload.voucherNo, 40),
    voucherMode: voucherPayload.voucherMode,
    financialYear: sanitizeStr(voucherPayload.financialYear, 16) || company.activeYear,
    date: sanitizeStr(voucherPayload.date, 20) || todayIso(),
    partyId: voucherPayload.partyId,
    partyName: sanitizeStr(voucherPayload.partyName, 120),
    partyGroup: sanitizeStr(voucherPayload.partyGroup, 40) || 'Customer',
    billingName: sanitizeStr(voucherPayload.billingName, 120),
    billingPhone: sanitizeStr(voucherPayload.billingPhone, 30),
    billingAddress: sanitizeStr(voucherPayload.billingAddress, 250),
    billingGstin: sanitizeStr(voucherPayload.billingGstin, 20).toUpperCase(),
    gstType: voucherPayload.gstType,
    gstRate: Math.min(28, Math.max(0, round2(voucherPayload.gstRate))),
    gstAmount: round2(voucherPayload.gstAmount),
    adjustments: round2(voucherPayload.adjustments),
    adjustmentLabel: sanitizeStr(voucherPayload.adjustmentLabel, 40),
    lines: sanitizedLines,
    settlements: sanitizedSettlements,
    issueCash: round2(voucherPayload.issueCash),
    issueFineGold: round3(voucherPayload.issueFineGold),
    issueFineSilver: round3(voucherPayload.issueFineSilver),
    receiptCash: round2(voucherPayload.receiptCash),
    receiptFineGold: round3(voucherPayload.receiptFineGold),
    receiptFineSilver: round3(voucherPayload.receiptFineSilver),
    billCash: round2(voucherPayload.billCash),
    billFineGold: round3(voucherPayload.billFineGold),
    billFineSilver: round3(voucherPayload.billFineSilver),
    prevCash: round2(voucherPayload.prevCash),
    prevFineGold: round3(voucherPayload.prevFineGold),
    prevFineSilver: round3(voucherPayload.prevFineSilver),
    billBalCash: round2(voucherPayload.billBalCash),
    billBalFineGold: round3(voucherPayload.billBalFineGold),
    billBalFineSilver: round3(voucherPayload.billBalFineSilver),
    netBalCash: round2(voucherPayload.netBalCash),
    netBalFineGold: round3(voucherPayload.netBalFineGold),
    netBalFineSilver: round3(voucherPayload.netBalFineSilver),
    issueNwtG: round3(voucherPayload.issueNwtG),
    issueNwtS: round3(voucherPayload.issueNwtS),
    issueDiaWt: round2(voucherPayload.issueDiaWt),
    issueStnWt: round3(voucherPayload.issueStnWt),
    issueGwtG: round3(voucherPayload.issueGwtG),
    receiptNwtG: round3(voucherPayload.receiptNwtG),
    receiptNwtS: round3(voucherPayload.receiptNwtS),
    receiptDiaWt: round2(voucherPayload.receiptDiaWt),
    receiptStnWt: round3(voucherPayload.receiptStnWt),
    receiptGwtG: round3(voucherPayload.receiptGwtG),
    itemDelivered: Boolean(voucherPayload.itemDelivered),
    narration: sanitizeStr(voucherPayload.narration, 300),
    updatedAt: now,
  };

  if (existingVoucher) {
    batch.update(voucherRef, voucherFields);
  } else {
    batch.set(voucherRef, {
      ownerId,
      ...voucherFields,
      createdAt: now,
    });
  }

  // 1) Update Party Running Balances atomically
  // Compute net delta per party (handles both editing same party AND switching party on modify)
  const partyDeltas = new Map<string, { cash: number; gold: number; silver: number }>();
  if (existingVoucher) {
    partyDeltas.set(existingVoucher.partyId, {
      cash: -existingVoucher.billBalCash,
      gold: -existingVoucher.billBalFineGold,
      silver: -existingVoucher.billBalFineSilver,
    });
  }
  const curDelta = partyDeltas.get(voucherPayload.partyId) ?? { cash: 0, gold: 0, silver: 0 };
  curDelta.cash = round2(curDelta.cash + voucherFields.billBalCash);
  curDelta.gold = round3(curDelta.gold + voucherFields.billBalFineGold);
  curDelta.silver = round3(curDelta.silver + voucherFields.billBalFineSilver);
  partyDeltas.set(voucherPayload.partyId, curDelta);

  for (const [pId, delta] of partyDeltas.entries()) {
    const partyObj = parties.find((p) => p.id === pId);
    if (!partyObj) continue;
    batch.update(doc(db, 'parties', pId), {
      currentCash: round2(partyObj.currentCash + delta.cash),
      currentFineGold: round3(partyObj.currentFineGold + delta.gold),
      currentFineSilver: round3(partyObj.currentFineSilver + delta.silver),
      lastTransactionDate: voucherFields.date,
      updatedAt: now,
    });
  }

  // 2) Update Loose Bulk Stock Inventory atomically (skip if Approval mode? Actually Approval still moves stock out until returned)
  const reverseOldStock = existingVoucher
    ? accumulateLineStockDeltas(existingVoucher.lines, -1)
    : new Map<string, StockDelta>();
  const applyNewStock = accumulateLineStockDeltas(sanitizedLines, 1);
  const netStockDeltas = mergeStockMaps(reverseOldStock, applyNewStock);

  for (const [itemId, delta] of netStockDeltas.entries()) {
    const itemObj = items.find((i) => i.id === itemId);
    if (!itemObj) continue;
    if (
      delta.grossWt === 0 &&
      delta.netWt === 0 &&
      delta.fineWt === 0 &&
      delta.diaCt === 0 &&
      delta.pcs === 0
    ) {
      continue;
    }
    batch.update(doc(db, 'items', itemId), {
      currentGrossWt: round3(itemObj.currentGrossWt + delta.grossWt),
      currentNetWt: round3(itemObj.currentNetWt + delta.netWt),
      currentFineWt: round3(itemObj.currentFineWt + delta.fineWt),
      currentDiaCt: round2(itemObj.currentDiaCt + delta.diaCt),
      currentPcs: itemObj.currentPcs + delta.pcs,
      updatedAt: now,
    });
  }

  // 3) Increment separate voucher sequence for GST vs No-GST on Company doc
  if (!existingVoucher) {
    const isGstVoucher = voucherPayload.gstType !== 'None';
    const seqField = isGstVoucher
      ? { retailNextNo: company.retailNextNo + 1 }
      : voucherPayload.voucherMode === 'Purchase'
        ? { purNextNo: company.purNextNo + 1 }
        : { irNextNo: company.irNextNo + 1 };
    batch.update(doc(db, 'companies', company.id), {
      ...seqField,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    return voucherId;
  } catch (err) {
    handleFirestoreError(
      err,
      existingVoucher ? OperationType.UPDATE : OperationType.CREATE,
      `vouchers/${voucherId}`
    );
  }
}

/**
 * Atomically deletes a Voucher and reverses its Party Udhar & Loose Stock effects.
 */
export async function deleteVoucherAtomic(params: {
  voucher: Voucher;
  parties: Party[];
  items: Item[];
}): Promise<void> {
  const { voucher, parties, items } = params;
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.delete(doc(db, 'vouchers', voucher.id));

  const partyObj = parties.find((p) => p.id === voucher.partyId);
  if (partyObj) {
    batch.update(doc(db, 'parties', partyObj.id), {
      currentCash: round2(partyObj.currentCash - voucher.billBalCash),
      currentFineGold: round3(partyObj.currentFineGold - voucher.billBalFineGold),
      currentFineSilver: round3(partyObj.currentFineSilver - voucher.billBalFineSilver),
      lastTransactionDate: todayIso(),
      updatedAt: now,
    });
  }

  const reverseStock = accumulateLineStockDeltas(voucher.lines, -1);
  for (const [itemId, delta] of reverseStock.entries()) {
    const itemObj = items.find((i) => i.id === itemId);
    if (!itemObj) continue;
    batch.update(doc(db, 'items', itemId), {
      currentGrossWt: round3(itemObj.currentGrossWt + delta.grossWt),
      currentNetWt: round3(itemObj.currentNetWt + delta.netWt),
      currentFineWt: round3(itemObj.currentFineWt + delta.fineWt),
      currentDiaCt: round2(itemObj.currentDiaCt + delta.diaCt),
      currentPcs: itemObj.currentPcs + delta.pcs,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `vouchers/${voucher.id}`);
  }
}
