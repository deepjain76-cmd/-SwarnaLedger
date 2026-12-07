import React, { useMemo, useState } from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FilePlus2,
  Phone,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Company,
  GstType,
  Item,
  LabourType,
  LineTranType,
  MetalRate,
  Party,
  PartyGroup,
  SettlementType,
  Voucher,
  VoucherLine,
  VoucherMode,
  VoucherSettlement,
} from '../types/erp';
import {
  computeVoucherTotals,
  createEmptyLine,
  fmtCash,
  fmtCashPlain,
  fmtCt,
  fmtDateDDMMYYYY,
  fmtWt,
  fmtWtBlankZero,
  getRetailBhavRate,
  recalculateLine,
  round3,
  roundOff,
} from '../utils/calculations';
import { createParty } from '../services/erpService';
import { SettlementModal } from './SettlementModal';

export interface VoucherDraftState {
  id: string | null;
  voucherNo: string;
  voucherMode: VoucherMode;
  financialYear: string;
  date: string;
  partyId: string;
  billingName: string;
  billingPhone: string;
  billingAddress: string;
  billingGstin: string;
  gstType: GstType;
  gstRate: number;
  adjustments: number;
  adjustmentSign: 'Less' | 'Add';
  adjustmentLabel: string;
  lines: VoucherLine[];
  settlements: VoucherSettlement[];
  itemDelivered: boolean;
  narration: string;
}

interface IssueReceiptVoucherProps {
  ownerId: string;
  company: Company;
  parties: Party[];
  items: Item[];
  latestRate: MetalRate | null;
  vouchers: Voucher[];
  draft: VoucherDraftState;
  isReadOnly: boolean;
  isSaving: boolean;
  viewingVoucher: Voucher | null;
  onChangeDraft: React.Dispatch<React.SetStateAction<VoucherDraftState>>;
  onSave: () => Promise<void>;
  onNew: (mode?: VoucherMode) => void;
  onOpenFind: () => void;
  onEnableModify: () => void;
  onDelete: () => Promise<void>;
  onPrint: () => void;
  onNavigate: (dir: 'top' | 'prev' | 'next' | 'end') => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export const IssueReceiptVoucher: React.FC<IssueReceiptVoucherProps> = ({
  ownerId,
  company,
  parties,
  items,
  latestRate,
  vouchers,
  draft,
  isReadOnly,
  isSaving,
  viewingVoucher,
  onChangeDraft,
  onSave,
  onNew,
  onOpenFind,
  onEnableModify,
  onDelete,
  onPrint,
  onNavigate,
  onNotify,
}) => {
  const [activeSettlementModal, setActiveSettlementModal] = useState<SettlementType | null>(null);
  const [showBillingAddr, setShowBillingAddr] = useState(false);
  const [showQuickParty, setShowQuickParty] = useState(false);
  const [quickPartyName, setQuickPartyName] = useState('');
  const [quickPartyGroup, setQuickPartyGroup] = useState<PartyGroup>('Customer');
  const [quickPartyArea, setQuickPartyArea] = useState(company.areas[0] || 'Local');
  const [quickPartyPhone, setQuickPartyPhone] = useState('');
  const [quickPartyOpenCash, setQuickPartyOpenCash] = useState('0');
  const [quickPartyOpenGold, setQuickPartyOpenGold] = useState('0');
  const [quickPartyOpenSilver, setQuickPartyOpenSilver] = useState('0');
  const [creatingParty, setCreatingParty] = useState(false);
  const [partySearch, setPartySearch] = useState('');
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);

  // Metal preference when no item is selected yet (auto-switches the instant a Gold or Silver item is picked!)
  const [emptyMetalPref, setEmptyMetalPref] = useState<'Gold' | 'Silver'>('Gold');

  // Determine whether this voucher is Gold-only, Silver-only, or Mixed based on selected items!
  const metalVisibility = useMemo(() => {
    const selectedLines = draft.lines.filter(
      (l) => l.itemId !== '' || l.itemName.trim() !== '' || l.grossWt > 0
    );
    let hasGold = false;
    let hasSilver = false;

    for (const l of selectedLines) {
      if (l.metal === 'Gold') hasGold = true;
      else if (l.metal === 'Silver') hasSilver = true;
    }

    if (hasGold && hasSilver) {
      return { showGold: true, showSilver: true, primary: 'Gold' as const, label: 'GOLD + SILVER' };
    }
    if (hasSilver) {
      return { showGold: false, showSilver: true, primary: 'Silver' as const, label: 'SILVER VOUCHER' };
    }
    if (hasGold) {
      return { showGold: true, showSilver: false, primary: 'Gold' as const, label: 'GOLD VOUCHER' };
    }
    // No items chosen yet -> follow user's selected Gold/Silver tab (defaults to Gold, never both!)
    return emptyMetalPref === 'Silver'
      ? { showGold: false, showSilver: true, primary: 'Silver' as const, label: 'SILVER VOUCHER' }
      : { showGold: true, showSilver: false, primary: 'Gold' as const, label: 'GOLD VOUCHER' };
  }, [draft.lines, emptyMetalPref]);

  const settlementButtons: { num: string; label: string; type: SettlementType }[] = useMemo(() => {
    const m = metalVisibility.primary;
    return [
      { num: '1', label: 'Cash Receipt', type: 'Receipt' },
      { num: '2', label: 'Bhav Cutting', type: 'MetalBhav' },
      { num: '3', label: `${m} × Tunch%`, type: 'MetalReceipt' },
      { num: '4', label: `Old ${m}×Tunch`, type: 'OldPurchase' },
      { num: '5', label: 'Item Return', type: 'ItemReturn' },
      { num: '6', label: 'Cash Payment', type: 'Payment' },
      { num: '7', label: 'Metal Paid', type: 'MetalPaid' },
      { num: '8', label: 'Rate Booking', type: 'RateBooking' },
    ];
  }, [metalVisibility.primary]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === draft.partyId) || null,
    [parties, draft.partyId]
  );

  // Detect if current party is a Cash / Walk-in customer (requiring mandatory customer name + mobile no)
  const isCashCustomer =
    selectedParty?.group === 'Cash/Bank' ||
    selectedParty?.name.toUpperCase().includes('CASH');

  const previousBalance = useMemo(() => {
    if (!selectedParty) {
      return { cash: 0, gold: 0, silver: 0, date: draft.date };
    }
    if (viewingVoucher && viewingVoucher.partyId === selectedParty.id) {
      if (isReadOnly) {
        return {
          cash: viewingVoucher.prevCash,
          gold: viewingVoucher.prevFineGold,
          silver: viewingVoucher.prevFineSilver,
          date: viewingVoucher.date,
        };
      }
      return {
        cash: roundOff(selectedParty.currentCash - viewingVoucher.billBalCash),
        gold: round3(selectedParty.currentFineGold - viewingVoucher.billBalFineGold),
        silver: round3(selectedParty.currentFineSilver - viewingVoucher.billBalFineSilver),
        date: selectedParty.lastTransactionDate || draft.date,
      };
    }
    return {
      cash: selectedParty.currentCash,
      gold: selectedParty.currentFineGold,
      silver: selectedParty.currentFineSilver,
      date: selectedParty.lastTransactionDate || draft.date,
    };
  }, [selectedParty, viewingVoucher, isReadOnly, draft.date]);

  const effectiveAdjustment =
    draft.adjustmentSign === 'Less'
      ? -Math.abs(roundOff(Number(draft.adjustments) || 0))
      : Math.abs(roundOff(Number(draft.adjustments) || 0));

  const totals = useMemo(
    () =>
      computeVoucherTotals(
        draft.lines,
        draft.settlements,
        draft.gstType,
        draft.gstRate,
        effectiveAdjustment,
        previousBalance.cash,
        previousBalance.gold,
        previousBalance.silver
      ),
    [draft.lines, draft.settlements, draft.gstType, draft.gstRate, effectiveAdjustment, previousBalance]
  );

  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (!q) return parties;
    return parties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.phone.includes(q)
    );
  }, [parties, partySearch]);

  const computeNextVoucherNo = (gstType: GstType, mode: VoucherMode): string => {
    if (gstType !== 'None') {
      return `${company.retailPrefix}${String(company.retailNextNo).padStart(4, '0')}`;
    }
    if (mode === 'Purchase') {
      return `${company.purPrefix}${String(company.purNextNo).padStart(4, '0')}`;
    }
    return `${company.irPrefix}${String(company.irNextNo).padStart(5, '0')}`;
  };

  const updateLine = (idx: number, patch: Partial<VoucherLine>) => {
    if (isReadOnly) return;
    onChangeDraft((prev) => {
      const nextLines = [...prev.lines];
      const merged = recalculateLine({ ...nextLines[idx], ...patch }, prev.voucherMode);
      nextLines[idx] = merged;
      return { ...prev, lines: nextLines };
    });
  };

  const appendNextRowAndFocus = (currentIdx: number) => {
    if (isReadOnly) return;
    const line = draft.lines[currentIdx];
    if (!line) return;
    const isRowCompleted = Boolean(
      line.itemName.trim() || line.grossWt > 0 || line.diaCt > 0 || line.stoneWt > 0
    );
    if (!isRowCompleted || draft.lines.length >= 50) return;

    const defaultTran: LineTranType = draft.voucherMode === 'Purchase' ? 'R' : 'S';
    const nextMetal = line.metal === 'Silver' ? 'Silver' : 'Gold';
    onChangeDraft((prev) => ({
      ...prev,
      lines: [...prev.lines, createEmptyLine(defaultTran, nextMetal)],
    }));

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const nextItemEl = document.querySelector<HTMLElement>(
          `[data-row-item="${currentIdx + 1}"]`
        );
        nextItemEl?.focus();
      });
    });
  };

  const handleSelectItem = (idx: number, itemId: string) => {
    if (isReadOnly) return;
    const item = items.find((i) => i.id === itemId);
    if (!item) {
      updateLine(idx, { itemId: '', itemName: '' });
      return;
    }
    if (item.metal === 'Gold' || item.metal === 'Silver') {
      setEmptyMetalPref(item.metal);
    }
    const retailRate =
      draft.voucherMode === 'RetailGST' ? getRetailBhavRate(item, latestRate) : 0;
    const diaRate =
      item.metal === 'Diamond' || draft.voucherMode === 'RetailGST'
        ? latestRate?.diamondPerCt || 0
        : 0;

    updateLine(idx, {
      itemId: item.id,
      itemName: item.name,
      metal: item.metal,
      stamp: item.defaultStamp,
      tunch: item.defaultTunch,
      wastage: item.defaultWastage,
      rate: retailRate,
      diaRate: item.metal === 'Diamond' ? diaRate : draft.lines[idx].diaRate,
      labourType: item.defaultLabourType === 'Per Pc' ? 'Net Wt' : item.defaultLabourType,
      labourRate: 0,
    });
  };

  const removeLine = (idx: number) => {
    if (isReadOnly) return;
    onChangeDraft((prev) => {
      const filtered = prev.lines.filter((_, i) => i !== idx);
      if (filtered.length === 0) {
        filtered.push(createEmptyLine(prev.voucherMode === 'Purchase' ? 'R' : 'S', emptyMetalPref));
      }
      return { ...prev, lines: filtered };
    });
  };

  const handleModeChange = (mode: VoucherMode) => {
    if (isReadOnly) return;
    onChangeDraft((prev) => {
      const nextGstType: GstType = mode === 'RetailGST' ? 'CGST_SGST' : 'None';
      const nextGstRate = mode === 'RetailGST' ? company.defaultGstPct || 3 : 0;
      const nextVoucherNo = prev.id ? prev.voucherNo : computeNextVoucherNo(nextGstType, mode);

      const updatedLines = prev.lines.map((l) => {
        const item = items.find((i) => i.id === l.itemId);
        let rate = l.rate;
        if (item && mode === 'RetailGST' && rate === 0) {
          rate = getRetailBhavRate(item, latestRate);
        } else if (item && mode !== 'RetailGST') {
          rate = 0;
        }
        return recalculateLine(
          {
            ...l,
            tran: mode === 'Purchase' && !l.itemName ? 'R' : l.tran,
            rate,
          },
          mode
        );
      });

      return {
        ...prev,
        voucherMode: mode,
        voucherNo: nextVoucherNo,
        gstType: nextGstType,
        gstRate: nextGstRate,
        lines: updatedLines,
      };
    });
  };

  const handleGstTypeChange = (nextGstType: GstType) => {
    if (isReadOnly) return;
    onChangeDraft((prev) => ({
      ...prev,
      gstType: nextGstType,
      gstRate: nextGstType === 'None' ? 0 : prev.gstRate || company.defaultGstPct || 3,
      voucherNo: prev.id ? prev.voucherNo : computeNextVoucherNo(nextGstType, prev.voucherMode),
    }));
  };

  const handleSelectCashCustomerQuick = () => {
    if (isReadOnly) return;
    const cashParty =
      parties.find((p) => p.group === 'Cash/Bank') ||
      parties.find((p) => p.name.toUpperCase().includes('CASH'));
    if (cashParty) {
      onChangeDraft((prev) => ({
        ...prev,
        partyId: cashParty.id,
        billingName: '',
        billingPhone: '',
        billingAddress: '',
        billingGstin: '',
      }));
    } else {
      setShowQuickParty(true);
      setQuickPartyName('CASH SALE (WALK-IN)');
      setQuickPartyGroup('Cash/Bank');
    }
  };

  const handleQuickCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPartyName.trim()) return;
    setCreatingParty(true);
    try {
      const newId = await createParty(ownerId, {
        name: quickPartyName.trim(),
        group: quickPartyGroup,
        area: quickPartyArea,
        phone: quickPartyPhone,
        gstin: '',
        address: '',
        openingCash: roundOff(Number(quickPartyOpenCash) || 0),
        openingFineGold: Number(quickPartyOpenGold) || 0,
        openingFineSilver: Number(quickPartyOpenSilver) || 0,
      });
      onChangeDraft((prev) => ({
        ...prev,
        partyId: newId,
        billingName: quickPartyGroup === 'Cash/Bank' ? '' : quickPartyName.trim().toUpperCase(),
        billingPhone: quickPartyPhone.trim(),
      }));
      setShowQuickParty(false);
      setQuickPartyName('');
      setQuickPartyPhone('');
      setQuickPartyOpenCash('0');
      setQuickPartyOpenGold('0');
      setQuickPartyOpenSilver('0');
      onNotify(`Party "${quickPartyName.trim().toUpperCase()}" created & selected.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create party', 'err');
    } finally {
      setCreatingParty(false);
    }
  };

  const handleAddSettlement = (stl: VoucherSettlement) => {
    onChangeDraft((prev) => ({
      ...prev,
      settlements: [...prev.settlements, stl],
    }));
    setActiveSettlementModal(null);
  };

  const removeSettlement = (id: string) => {
    if (isReadOnly) return;
    onChangeDraft((prev) => ({
      ...prev,
      settlements: prev.settlements.filter((s) => s.id !== id),
    }));
  };

  const activeIndex = viewingVoucher ? vouchers.findIndex((v) => v.id === viewingVoucher.id) : -1;

  return (
    <div
      data-voucher-scope="true"
      className="flex-1 flex flex-col bg-[#e4eef9] min-h-0 overflow-hidden p-2 gap-2"
    >
      {/* === 1. ELEVATED VOUCHER HEADER CARD === */}
      <div className="bg-white rounded-lg border border-[#b9cde6] shadow-xs px-3 py-2 shrink-0 space-y-2">
        {/* Row 1: Mode, Metal Indicator, GST Series, Voucher No, Date, Quick Cash */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            disabled={isReadOnly}
            value={draft.voucherMode}
            onChange={(e) => handleModeChange(e.target.value as VoucherMode)}
            className="h-8 px-2.5 rounded-md bg-[#edf4fc] border border-[#8fb2d8] font-bold text-[#15356b] text-xs min-w-[148px] focus:outline-none focus:ring-2 focus:ring-[#25508c]/30 disabled:bg-slate-100"
          >
            <option value="Sale">Sale (Wholesale)</option>
            <option value="RetailGST">Retail 3% GST</option>
            <option value="Purchase">Purchase / URD</option>
            <option value="Approval">Approval / Memo</option>
            <option value="Karigar">Karigar Issue/Rcp</option>
            <option value="Accounting">Accounting Entry</option>
          </select>

          {/* Active Voucher Metal Indicator (Auto-detects from selected Item Name; click to switch when empty) */}
          <div
            className="flex items-center rounded-md overflow-hidden border border-[#8fb2d8] bg-[#f8fbff]"
            title="Auto-switches to Gold or Silver based on selected Item Name"
          >
            <button
              type="button"
              tabIndex={-1}
              disabled={isReadOnly}
              onClick={() => {
                setEmptyMetalPref('Gold');
                onChangeDraft((p) => ({
                  ...p,
                  lines: p.lines.map((l) => (!l.itemId ? { ...l, metal: 'Gold' } : l)),
                }));
              }}
              className={`h-8 px-2.5 text-[11px] font-extrabold cursor-pointer transition-colors ${
                metalVisibility.showGold && !metalVisibility.showSilver
                  ? 'bg-[#fef08a] text-[#713f12]'
                  : 'text-slate-500 hover:bg-[#fefce8]'
              }`}
            >
              Gold
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={isReadOnly}
              onClick={() => {
                setEmptyMetalPref('Silver');
                onChangeDraft((p) => ({
                  ...p,
                  lines: p.lines.map((l) => (!l.itemId ? { ...l, metal: 'Silver' } : l)),
                }));
              }}
              className={`h-8 px-2.5 text-[11px] font-extrabold border-l border-[#c8d8eb] cursor-pointer transition-colors ${
                metalVisibility.showSilver && !metalVisibility.showGold
                  ? 'bg-[#f3e8ff] text-[#4c1d95]'
                  : 'text-slate-500 hover:bg-[#faf5ff]'
              }`}
            >
              Silver
            </button>
          </div>

          {/* GST vs No-GST Series Selector */}
          <div className="flex items-center rounded-md overflow-hidden border border-[#8fb2d8]">
            <span className="h-8 px-2 bg-[#f0f6fd] border-r border-[#c8d8eb] flex items-center font-bold text-slate-700 text-[11px]">
              Tax
            </span>
            <select
              disabled={isReadOnly}
              value={draft.gstType}
              onChange={(e) => handleGstTypeChange(e.target.value as GstType)}
              className={`h-8 px-2 text-xs font-bold focus:outline-none disabled:bg-slate-100 ${
                draft.gstType !== 'None' ? 'bg-amber-50 text-amber-900' : 'bg-white text-slate-800'
              }`}
            >
              <option value="None">No GST ({company.irPrefix})</option>
              <option value="CGST_SGST">CGST+SGST 3% ({company.retailPrefix})</option>
              <option value="IGST">IGST 3% ({company.retailPrefix})</option>
            </select>
          </div>

          <div className="flex items-center rounded-md overflow-hidden border border-[#8fb2d8]">
            <span className="h-8 px-2 bg-[#f0f6fd] border-r border-[#c8d8eb] flex items-center font-semibold text-slate-700 whitespace-nowrap">
              V.No
            </span>
            <input
              type="text"
              disabled={isReadOnly}
              value={draft.voucherNo}
              onChange={(e) => onChangeDraft((p) => ({ ...p, voucherNo: e.target.value }))}
              className="h-8 w-26 px-2 bg-white font-num font-bold text-[#15356b] focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="flex items-center rounded-md overflow-hidden border border-[#8fb2d8]">
            <span className="h-8 px-2 bg-[#f0f6fd] border-r border-[#c8d8eb] flex items-center font-semibold text-slate-700">
              Date
            </span>
            <input
              type="date"
              disabled={isReadOnly}
              value={draft.date}
              onChange={(e) => onChangeDraft((p) => ({ ...p, date: e.target.value }))}
              className="h-8 px-2 bg-white font-num text-slate-900 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleSelectCashCustomerQuick}
                className={`h-8 px-2.5 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                  isCashCustomer
                    ? 'bg-[#15356b] text-white border-[#15356b]'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                }`}
              >
                Cash Customer
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowBillingAddr(true)}
              className="h-8 px-2.5 rounded-md bg-[#f0f6fd] hover:bg-[#dceaf7] border border-[#9cb9d9] text-[11px] font-semibold text-[#15356b] cursor-pointer whitespace-nowrap transition-colors"
            >
              Address &amp; GSTIN
            </button>
          </div>
        </div>

        {/* Row 2: Account Name Search + Mandatory Customer Name/Mobile for Cash OR Auto-Loaded Mobile */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center flex-1 min-w-[260px] max-w-md relative">
            <span className="h-8 px-2.5 rounded-l-md bg-[#f0f6fd] border border-r-0 border-[#8fb2d8] flex items-center font-bold text-[#15356b] whitespace-nowrap">
              Party
            </span>
            <button
              type="button"
              tabIndex={-1}
              disabled={isReadOnly}
              onClick={() => setShowQuickParty(true)}
              title="Quick Add New Party Ledger"
              className="h-8 w-8 bg-[#e4eef9] hover:bg-[#cfe1f6] border border-r-0 border-[#8fb2d8] flex items-center justify-center text-[#15356b] font-bold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <div className="relative flex-1">
              <input
                type="text"
                disabled={isReadOnly}
                value={partyDropdownOpen ? partySearch : selectedParty?.name || ''}
                onFocus={() => {
                  if (!isReadOnly) {
                    setPartySearch('');
                    setPartyDropdownOpen(true);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && partyDropdownOpen && partySearch.trim() && filteredParties.length > 0) {
                    const top = filteredParties[0];
                    const cashWalkin =
                      top.group === 'Cash/Bank' || top.name.toUpperCase().includes('CASH');
                    onChangeDraft((prev) => ({
                      ...prev,
                      partyId: top.id,
                      billingName: cashWalkin ? '' : top.name,
                      billingPhone: cashWalkin ? '' : top.phone || '',
                      billingAddress: top.address || '',
                      billingGstin: top.gstin || '',
                    }));
                    setPartyDropdownOpen(false);
                  }
                }}
                onChange={(e) => {
                  setPartySearch(e.target.value);
                  setPartyDropdownOpen(true);
                }}
                onBlur={() => setTimeout(() => setPartyDropdownOpen(false), 180)}
                placeholder="Select Customer / Wholesaler / Cash Sale..."
                className="h-8 w-full px-2.5 rounded-r-md bg-white border border-[#8fb2d8] font-bold text-slate-900 uppercase placeholder:normal-case placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-[#25508c]/30 disabled:bg-slate-100"
              />
              {partyDropdownOpen && !isReadOnly && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-md border border-[#15356b] shadow-2xl max-h-64 overflow-auto z-50">
                  {filteredParties.length === 0 ? (
                    <div className="p-3 text-center text-slate-500">
                      No party found.{' '}
                      <button
                        type="button"
                        onMouseDown={() => setShowQuickParty(true)}
                        className="text-[#15356b] font-bold underline cursor-pointer"
                      >
                        + Create Party
                      </button>
                    </div>
                  ) : (
                    filteredParties.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={() => {
                          const cashWalkin =
                            p.group === 'Cash/Bank' || p.name.toUpperCase().includes('CASH');
                          onChangeDraft((prev) => ({
                            ...prev,
                            partyId: p.id,
                            billingName: cashWalkin ? '' : p.name,
                            billingPhone: cashWalkin ? '' : p.phone || '',
                            billingAddress: p.address || '',
                            billingGstin: p.gstin || '',
                          }));
                          setPartyDropdownOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-[#edf4fc] border-b border-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{p.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {p.group} {p.area ? `· ${p.area}` : ''} {p.phone ? `· ${p.phone}` : ''}
                          </div>
                        </div>
                        <div className="text-right font-num text-[11px]">
                          <div className={p.currentCash < 0 ? 'text-emerald-700 font-semibold' : 'text-slate-700'}>
                            ₹{fmtCash(p.currentCash)}
                          </div>
                          <div className="text-[#854d0e] font-bold">
                            Au: {fmtWt(p.currentFineGold)}g
                            {p.currentFineSilver !== 0 ? ` · Ag: ${fmtWt(p.currentFineSilver)}g` : ''}
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {isCashCustomer ? (
            <>
              <div className="flex items-center rounded-md overflow-hidden border-2 border-amber-400 bg-amber-50/40">
                <span className="h-8 px-2 bg-amber-100 border-r border-amber-300 flex items-center font-bold text-amber-900 whitespace-nowrap text-[11px]">
                  Customer Name *
                </span>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={draft.billingName}
                  onChange={(e) => onChangeDraft((p) => ({ ...p, billingName: e.target.value }))}
                  placeholder="Enter customer full name"
                  className="h-8 w-44 px-2 bg-white font-semibold text-slate-900 focus:outline-none disabled:bg-slate-100"
                />
              </div>
              <div className="flex items-center rounded-md overflow-hidden border-2 border-amber-400 bg-amber-50/40">
                <span className="h-8 px-2 bg-amber-100 border-r border-amber-300 flex items-center gap-1 font-bold text-amber-900 whitespace-nowrap text-[11px]">
                  <Phone className="w-3 h-3" />
                  Mobile *
                </span>
                <input
                  type="tel"
                  disabled={isReadOnly}
                  maxLength={15}
                  value={draft.billingPhone}
                  onChange={(e) =>
                    onChangeDraft((p) => ({
                      ...p,
                      billingPhone: e.target.value.replace(/[^0-9+]/g, ''),
                    }))
                  }
                  placeholder="10-digit WhatsApp No."
                  className="h-8 w-36 px-2 bg-white font-num font-bold text-slate-900 focus:outline-none disabled:bg-slate-100"
                />
              </div>
            </>
          ) : (
            <div
              className={`flex items-center rounded-md overflow-hidden ${
                (draft.billingPhone || selectedParty?.phone || '').replace(/\D/g, '').length < 10
                  ? 'border-2 border-amber-400 bg-amber-50/40'
                  : 'border border-[#8fb2d8]'
              }`}
            >
              <span
                className={`h-8 px-2 border-r flex items-center gap-1 font-bold whitespace-nowrap text-[11px] ${
                  (draft.billingPhone || selectedParty?.phone || '').replace(/\D/g, '').length < 10
                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                    : 'bg-[#f0f6fd] border-[#c8d8eb] text-slate-700'
                }`}
              >
                <Phone className="w-3 h-3 text-emerald-700" />
                Mobile *
              </span>
              <input
                type="tel"
                disabled={isReadOnly}
                maxLength={15}
                value={draft.billingPhone}
                onChange={(e) =>
                  onChangeDraft((p) => ({
                    ...p,
                    billingPhone: e.target.value.replace(/[^0-9+]/g, ''),
                  }))
                }
                placeholder="10-digit Mobile *"
                className="h-8 w-36 px-2 bg-white font-num font-bold text-slate-900 focus:outline-none disabled:bg-slate-100"
              />
            </div>
          )}

          {!isReadOnly && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() =>
                onChangeDraft((p) => ({
                  ...p,
                  lines:
                    p.lines.length < 50
                      ? [
                          ...p.lines,
                          createEmptyLine(
                            p.voucherMode === 'Purchase' ? 'R' : 'S',
                            metalVisibility.primary
                          ),
                        ]
                      : p.lines,
                }))
              }
              className="h-8 px-2.5 rounded-md bg-[#edf4fc] hover:bg-[#dceaf7] border border-[#8fb2d8] text-[#15356b] font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Row</span>
            </button>
          )}

          {selectedParty && !isCashCustomer && (
            <div className="ml-auto hidden xl:flex items-center gap-2 text-[11px] bg-[#f8fbff] border border-[#c8d8eb] rounded-md px-2.5 py-1">
              <span className="text-slate-500 font-medium">
                {selectedParty.currentCash < 0 ? 'Deposit:' : 'Pending:'}
              </span>
              <span
                className={`font-num font-bold ${
                  selectedParty.currentCash < 0
                    ? 'text-emerald-700'
                    : selectedParty.currentCash > 0
                      ? 'text-red-700'
                      : 'text-slate-800'
                }`}
              >
                ₹{fmtCash(Math.abs(selectedParty.currentCash))}
              </span>
              {metalVisibility.showGold && (
                <>
                  <span className="text-slate-300">|</span>
                  <span className="font-num font-bold text-[#713f12] bg-[#fef08a] rounded px-1.5 py-0.5">
                    Au {fmtWt(selectedParty.currentFineGold)}g
                  </span>
                </>
              )}
              {metalVisibility.showSilver && (
                <>
                  <span className="text-slate-300">|</span>
                  <span className="font-num font-bold text-[#4c1d95] bg-[#f3e8ff] rounded px-1.5 py-0.5">
                    Ag {fmtWt(selectedParty.currentFineSilver)}g
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* === 2. COMPACT VOUCHER GRID (NO STAMP / PCS / FIXAMT; FINE GOLD OR FINE SILVER PINNED INSIDE WINDOW) === */}
      <div className="flex-1 bg-white rounded-lg border border-[#b9cde6] shadow-xs overflow-auto min-h-[175px]">
        <table className="w-full border-collapse text-[11px] min-w-[1020px]">
          <thead className="sticky top-0 z-20 bg-gradient-to-b from-[#edf4fc] to-[#ddeaf8] text-[#15356b] border-b border-[#9cb9d9]">
            <tr>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-6 text-center font-bold">#</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-10 text-center font-bold">Tr</th>
              <th className="border-r border-[#c8d8eb] px-2 py-2 min-w-[155px] text-left font-bold">Item Name</th>
              <th className="border-r border-[#c8d8eb] px-1.5 py-2 w-22 text-left font-bold">Remarks</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-18 text-right font-bold">Gross Wt</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-15 text-right font-bold">Less Wt</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-18 text-right font-bold">Net Wt</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-13 text-right font-bold">Tunch</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-12 text-right font-bold">Wast%</th>
              <th
                className="border-r border-[#c8d8eb] px-1 py-2 w-18 text-right font-bold bg-amber-50/70"
                title={
                  metalVisibility.primary === 'Silver'
                    ? 'Silver Rate per Kg (Fine Silver / 1000 × Rate)'
                    : 'Gold Rate per 10g (Fine Gold × Rate / 10)'
                }
              >
                {metalVisibility.primary === 'Silver' && !metalVisibility.showGold
                  ? 'Rate (/kg)'
                  : 'Rate (/10g)'}
              </th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-12 text-right font-bold">Dia Ct</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-14 text-right font-bold">Dia Rate</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-12 text-right font-bold">Stn Ct</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-14 text-right font-bold">Stn Rate</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-13 text-right font-bold" title="Hallmarking Charges">
                HM (₹)
              </th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-16 text-center font-bold">Lab Type</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-14 text-right font-bold">Lab Rate</th>
              <th className="border-r border-[#c8d8eb] px-1 py-2 w-14 text-right font-bold">Lab (₹)</th>

              {/* PINNED RIGHT OUTPUT COLUMNS: Always visible inside window without overlapping X */}
              <th
                className={`border-r border-[#c8d8eb] px-1.5 py-2 w-24 min-w-[96px] text-right font-bold bg-[#eaf2fc] sticky z-30 shadow-[-2px_0_4px_rgba(15,23,42,0.06)] ${
                  metalVisibility.showGold && metalVisibility.showSilver
                    ? isReadOnly
                      ? 'right-[192px]'
                      : 'right-[220px]'
                    : isReadOnly
                      ? 'right-[96px]'
                      : 'right-[124px]'
                }`}
              >
                Sale Value (₹)
              </th>
              {metalVisibility.showGold && (
                <th
                  className={`border-r border-[#c8d8eb] px-1.5 py-2 w-24 min-w-[96px] text-right font-bold bg-[#fef08a] text-[#713f12] sticky z-30 ${
                    metalVisibility.showSilver
                      ? isReadOnly
                        ? 'right-[96px]'
                        : 'right-[124px]'
                      : isReadOnly
                        ? 'right-0'
                        : 'right-[28px]'
                  }`}
                >
                  Fine Gold (g)
                </th>
              )}
              {metalVisibility.showSilver && (
                <th
                  className={`border-r border-[#c8d8eb] px-1.5 py-2 w-24 min-w-[96px] text-right font-bold bg-[#f3e8ff] text-[#4c1d95] sticky z-30 ${
                    isReadOnly ? 'right-0' : 'right-[28px]'
                  }`}
                >
                  Fine Silver (g)
                </th>
              )}
              {!isReadOnly && (
                <th className="px-1 py-2 w-7 min-w-[28px] text-center bg-[#ddeaf8] sticky right-0 z-30"></th>
              )}
            </tr>
          </thead>
          <tbody>
            {draft.lines.map((line, idx) => (
              <tr
                key={line.id}
                className={`border-b border-[#e2ebf5] hover:bg-[#f5f9ff] transition-colors ${
                  line.tran === 'R' ? 'bg-emerald-50/35' : ''
                }`}
              >
                <td className="border-r border-[#e2ebf5] px-1 py-0.5 text-center font-num text-slate-400">
                  {idx + 1}
                </td>

                {/* Tran */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <select
                    disabled={isReadOnly}
                    value={line.tran}
                    onChange={(e) => updateLine(idx, { tran: e.target.value as LineTranType })}
                    className={`w-full h-7 px-0.5 text-center font-bold focus:outline-none focus:bg-[#15356b] focus:text-white ${
                      line.tran === 'S' ? 'text-[#15356b] bg-[#f0f6fd]' : 'text-emerald-800 bg-emerald-50'
                    }`}
                  >
                    <option value="S">S</option>
                    <option value="R">R</option>
                  </select>
                </td>

                {/* Item Name (Selecting Gold or Silver item auto-switches voucher to Fine Gold / Fine Silver!) */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <select
                    data-row-item={idx}
                    disabled={isReadOnly}
                    value={line.itemId}
                    onChange={(e) => handleSelectItem(idx, e.target.value)}
                    className="w-full h-7 px-1.5 bg-transparent font-semibold text-slate-900 focus:outline-none focus:bg-[#e8f1fb]"
                  >
                    <option value="">-- Select Item --</option>
                    {items.map((itm) => (
                      <option key={itm.id} value={itm.id}>
                        {itm.name} ({itm.metal})
                      </option>
                    ))}
                  </select>
                </td>

                {/* Remarks (blank by default) */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={line.remarks}
                    onChange={(e) => updateLine(idx, { remarks: e.target.value.slice(0, 60) })}
                    className="w-full h-7 px-1.5 bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Gross Wt */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.001"
                    disabled={isReadOnly}
                    value={line.grossWt || ''}
                    onChange={(e) => updateLine(idx, { grossWt: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num font-semibold bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                    placeholder="0.000"
                  />
                </td>

                {/* Less Wt */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.001"
                    disabled={isReadOnly}
                    value={line.lessWt || ''}
                    onChange={(e) => updateLine(idx, { lessWt: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Net Wt */}
                <td className="border-r border-[#e2ebf5] px-1 py-1 text-right font-num font-bold text-slate-900 bg-slate-50/70">
                  {fmtWtBlankZero(line.netWt)}
                </td>

                {/* Tunch */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.01"
                    disabled={isReadOnly}
                    value={line.tunch || ''}
                    onChange={(e) => updateLine(idx, { tunch: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Wastage */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.01"
                    disabled={isReadOnly}
                    value={line.wastage || ''}
                    onChange={(e) => updateLine(idx, { wastage: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Gold Rate (/10g) or Silver Rate (/kg) */}
                <td className="border-r border-[#e2ebf5] p-0 bg-amber-50/35">
                  <input
                    type="number"
                    step="1"
                    disabled={isReadOnly}
                    value={line.rate || ''}
                    onChange={(e) => updateLine(idx, { rate: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num font-semibold text-[#713f12] bg-transparent focus:outline-none focus:bg-[#fef08a]"
                    title={
                      line.metal === 'Silver'
                        ? 'Silver Rate per Kg (Fine Silver / 1000 × Rate)'
                        : 'Gold Rate per 10g (Fine Gold × Rate / 10)'
                    }
                  />
                </td>

                {/* Dia Ct */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.01"
                    disabled={isReadOnly}
                    value={line.diaCt || ''}
                    onChange={(e) => updateLine(idx, { diaCt: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Dia Rate */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="1"
                    disabled={isReadOnly}
                    value={line.diaRate || ''}
                    onChange={(e) => updateLine(idx, { diaRate: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Stone Ct/Wt */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.01"
                    disabled={isReadOnly}
                    value={line.stoneWt || ''}
                    onChange={(e) => updateLine(idx, { stoneWt: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Stone Rate */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="1"
                    disabled={isReadOnly}
                    value={line.stoneRate || ''}
                    onChange={(e) => updateLine(idx, { stoneRate: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Hallmarking Charges (Rs.) */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="1"
                    disabled={isReadOnly}
                    value={line.hallmarkAmt || ''}
                    onChange={(e) => updateLine(idx, { hallmarkAmt: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Labour Type */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <select
                    disabled={isReadOnly}
                    value={line.labourType}
                    onChange={(e) => updateLine(idx, { labourType: e.target.value as LabourType })}
                    className="w-full h-7 px-0.5 bg-transparent text-[10px] focus:outline-none focus:bg-[#e8f1fb]"
                  >
                    <option value="Net Wt">Net Wt</option>
                    <option value="Gross Wt">Gross Wt</option>
                    <option value="Percent">Percent</option>
                    <option value="Fix">Fix</option>
                  </select>
                </td>

                {/* Labour Rate (Last editable box of row — pressing Enter opens Row 2 when Row 1 is complete!) */}
                <td className="border-r border-[#e2ebf5] p-0">
                  <input
                    type="number"
                    step="0.01"
                    disabled={isReadOnly}
                    value={line.labourRate || ''}
                    onChange={(e) => updateLine(idx, { labourRate: Number(e.target.value) || 0 })}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !e.shiftKey &&
                        !e.ctrlKey &&
                        !e.metaKey &&
                        !e.altKey &&
                        idx === draft.lines.length - 1
                      ) {
                        const rowHasData = Boolean(
                          line.itemName.trim() ||
                            line.grossWt > 0 ||
                            line.diaCt > 0 ||
                            line.stoneWt > 0
                        );
                        if (rowHasData) {
                          e.preventDefault();
                          e.stopPropagation();
                          appendNextRowAndFocus(idx);
                        }
                      }
                    }}
                    title="Press Enter here after completing row to open next row, or Ctrl+S anytime to save"
                    className="w-full h-7 px-1 text-right font-num bg-transparent focus:outline-none focus:bg-[#e8f1fb]"
                  />
                </td>

                {/* Labour Amt (Rounded Off) */}
                <td className="border-r border-[#e2ebf5] px-1 py-1 text-right font-num text-slate-700 bg-slate-50/70">
                  {fmtCashPlain(line.labourAmt)}
                </td>

                {/* PINNED Sale Value (Cash ₹ Rounded Off) */}
                <td
                  className={`border-r border-[#e2ebf5] px-1.5 py-1 w-24 min-w-[96px] text-right font-num font-bold text-slate-900 bg-[#f4f9ff] sticky z-10 shadow-[-2px_0_4px_rgba(15,23,42,0.05)] ${
                    metalVisibility.showGold && metalVisibility.showSilver
                      ? isReadOnly
                        ? 'right-[192px]'
                        : 'right-[220px]'
                      : isReadOnly
                        ? 'right-[96px]'
                        : 'right-[124px]'
                  }`}
                >
                  {fmtCashPlain(line.itemSaleValue)}
                </td>

                {/* PINNED Fine Gold Wt (ALWAYS SHOWN even when Rate > 0!) */}
                {metalVisibility.showGold && (
                  <td
                    className={`border-r border-[#e2ebf5] px-1.5 py-1 w-24 min-w-[96px] text-right font-num font-bold bg-[#fef9c3] text-[#713f12] sticky z-10 ${
                      metalVisibility.showSilver
                        ? isReadOnly
                          ? 'right-[96px]'
                          : 'right-[124px]'
                        : isReadOnly
                          ? 'right-0'
                          : 'right-[28px]'
                    }`}
                    title={
                      line.rate > 0
                        ? 'Fine Gold shown for reference; billed in Cash at entered Gold Rate'
                        : 'Fine Gold posted to Party Fine Gold Udhar'
                    }
                  >
                    {line.fineGoldWt > 0 ? (
                      <span className="inline-flex items-center justify-end gap-1">
                        {line.rate > 0 && (
                          <span className="text-[9px] font-sans font-bold px-1 rounded bg-emerald-100 text-emerald-800">
                            ₹
                          </span>
                        )}
                        <span>{fmtWt(line.fineGoldWt)}</span>
                      </span>
                    ) : (
                      ''
                    )}
                  </td>
                )}

                {/* PINNED Fine Silver Wt (ALWAYS SHOWN even when Rate > 0!) */}
                {metalVisibility.showSilver && (
                  <td
                    className={`border-r border-[#e2ebf5] px-1.5 py-1 w-24 min-w-[96px] text-right font-num font-bold bg-[#faf5ff] text-[#4c1d95] sticky z-10 ${
                      isReadOnly ? 'right-0' : 'right-[28px]'
                    }`}
                    title={
                      line.rate > 0
                        ? 'Fine Silver shown for reference; billed in Cash at entered Silver Rate'
                        : 'Fine Silver posted to Party Fine Silver Udhar'
                    }
                  >
                    {line.fineSilverWt > 0 ? (
                      <span className="inline-flex items-center justify-end gap-1">
                        {line.rate > 0 && (
                          <span className="text-[9px] font-sans font-bold px-1 rounded bg-emerald-100 text-emerald-800">
                            ₹
                          </span>
                        )}
                        <span>{fmtWt(line.fineSilverWt)}</span>
                      </span>
                    ) : (
                      ''
                    )}
                  </td>
                )}

                {!isReadOnly && (
                  <td className="px-1 w-7 min-w-[28px] text-center bg-white sticky right-0 z-10">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => removeLine(idx)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      title="Remove Row"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* === 2.5 COMPLETE ORNAMENT CALCULATION DETAIL BAR === */}
      <div className="bg-white rounded-lg border border-[#9cb9d9] px-3 py-1.5 shrink-0 shadow-xs flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
        <span className="font-extrabold text-[#15356b] uppercase tracking-wide text-[10px] bg-[#edf4fc] border border-[#b9cde6] rounded px-2 py-0.5 whitespace-nowrap">
          {metalVisibility.showGold && metalVisibility.showSilver
            ? 'Gold & Silver Ornament Detail'
            : metalVisibility.showSilver
              ? 'Silver Ornament Calculation'
              : 'Gold Ornament Calculation'}
        </span>

        {metalVisibility.showGold && (
          <div className="flex items-center gap-1.5 bg-[#fefce8] border border-[#fde047] rounded px-2 py-0.5">
            <span className="text-[#854d0e] font-semibold">Gold Sale Value:</span>
            <span className="font-num font-extrabold text-slate-900">
              {totals.ornamentGoldValue !== 0 ? `₹${fmtCash(totals.ornamentGoldValue)}` : '₹0'}
            </span>
            <span className="text-[#a16207] font-num font-bold border-l border-[#fde047] pl-1.5">
              Fine Gold: {fmtWt(totals.ornamentGoldFine)}g
            </span>
          </div>
        )}

        {metalVisibility.showSilver && (
          <div className="flex items-center gap-1.5 bg-[#faf5ff] border border-[#d8b4fe] rounded px-2 py-0.5">
            <span className="text-[#581c87] font-semibold">Silver Sale Value:</span>
            <span className="font-num font-extrabold text-slate-900">
              {totals.ornamentSilverValue !== 0 ? `₹${fmtCash(totals.ornamentSilverValue)}` : '₹0'}
            </span>
            <span className="text-[#6b21a8] font-num font-bold border-l border-[#d8b4fe] pl-1.5">
              Fine Silver: {fmtWt(totals.ornamentSilverFine)}g
            </span>
          </div>
        )}

        <span className="font-bold text-slate-400">+</span>
        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
          <span className="text-slate-600 font-semibold">Diamond:</span>
          <span className="font-num text-slate-700">{fmtCt(totals.ornamentDiaCt)} ct</span>
          <span className="text-slate-300">|</span>
          <span className="font-num font-bold text-slate-900">₹{fmtCash(totals.ornamentDiaValue)}</span>
        </div>

        <span className="font-bold text-slate-400">+</span>
        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
          <span className="text-slate-600 font-semibold">Stone:</span>
          <span className="font-num text-slate-700">{fmtCt(totals.ornamentStnCt)} ct</span>
          <span className="text-slate-300">|</span>
          <span className="font-num font-bold text-slate-900">₹{fmtCash(totals.ornamentStnValue)}</span>
        </div>

        {totals.ornamentHallmarkValue !== 0 && (
          <>
            <span className="font-bold text-slate-400">+</span>
            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
              <span className="text-slate-600 font-semibold">HM:</span>
              <span className="font-num font-bold text-slate-900">
                ₹{fmtCash(totals.ornamentHallmarkValue)}
              </span>
            </div>
          </>
        )}

        <span className="font-bold text-slate-400">+</span>
        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
          <span className="text-slate-600 font-semibold">Labour:</span>
          <span className="font-num font-bold text-slate-900">
            ₹{fmtCash(totals.ornamentLabourValue)}
          </span>
        </div>

        {totals.gstAmount !== 0 && (
          <>
            <span className="font-bold text-slate-400">+</span>
            <div className="flex items-center gap-1 bg-amber-50 border border-amber-300 rounded px-2 py-0.5">
              <span className="text-amber-900 font-semibold">GST ({draft.gstRate}%):</span>
              <span className="font-num font-bold text-amber-950">₹{fmtCash(totals.gstAmount)}</span>
            </div>
          </>
        )}

        {effectiveAdjustment !== 0 && (
          <>
            <span className="font-bold text-slate-400">{effectiveAdjustment > 0 ? '+' : '−'}</span>
            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
              <span className="text-slate-600 font-semibold">
                {draft.adjustmentLabel || draft.adjustmentSign}:
              </span>
              <span className="font-num font-bold text-slate-900">
                ₹{fmtCash(Math.abs(effectiveAdjustment))}
              </span>
            </div>
          </>
        )}

        <div className="ml-auto flex items-center gap-1.5 bg-[#15356b] text-white rounded px-2.5 py-0.5 shadow-2xs">
          <span className="font-bold text-[10px] text-blue-100 uppercase">= Total:</span>
          <span className="font-num font-extrabold text-xs text-[#fde047]">
            ₹{fmtCash(totals.billCash)}
          </span>
          {metalVisibility.showGold && totals.billFineGold !== 0 && (
            <span className="font-num font-bold text-[10px] bg-[#fef08a] text-[#422006] rounded px-1.5 py-0.2">
              + {fmtWt(totals.billFineGold)}g Fine Au
            </span>
          )}
          {metalVisibility.showSilver && totals.billFineSilver !== 0 && (
            <span className="font-num font-bold text-[10px] bg-[#f3e8ff] text-[#4c1d95] rounded px-1.5 py-0.2">
              + {fmtWt(totals.billFineSilver)}g Fine Ag
            </span>
          )}
        </div>
      </div>

      {/* === 3. ELEVATED 4-COLUMN BOTTOM DASHBOARD (DYNAMIC GOLD / SILVER DISPLAY) === */}
      <div className="bg-gradient-to-b from-[#d8e7f8] to-[#c7ddf5] rounded-lg border border-[#9cb9d9] p-2.5 shrink-0 shadow-xs">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5">
          {/* COL 1 (4 cols): A/B/C Totals, GST, Less/Add, Delivery, Narration */}
          <div className="xl:col-span-4 bg-white/85 rounded-md border border-[#b9cde6] p-2 space-y-1 text-xs">
            <div className="grid grid-cols-12 gap-1 text-[10px] font-bold text-[#15356b] px-0.5">
              <div className="col-span-4">Voucher Summary</div>
              <div className={metalVisibility.showGold && metalVisibility.showSilver ? 'col-span-3 text-right' : 'col-span-4 text-right'}>
                Cash (₹ Rd)
              </div>
              {metalVisibility.showGold && (
                <div className={metalVisibility.showSilver ? 'col-span-3 text-right' : 'col-span-4 text-right'}>
                  Fine Gold (g)
                </div>
              )}
              {metalVisibility.showSilver && (
                <div className={metalVisibility.showGold ? 'col-span-2 text-right' : 'col-span-4 text-right'}>
                  Fine Silver (g)
                </div>
              )}
            </div>

            <MetalTotalRow
              label="A. Issue Total"
              cash={totals.issueCash}
              gold={totals.issueFineGold}
              silver={totals.issueFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
            />
            <MetalTotalRow
              label="B. Receipt Total"
              cash={totals.receiptCash}
              gold={totals.receiptFineGold}
              silver={totals.receiptFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
            />
            <MetalTotalRow
              label="C. Net Total (A-B)"
              cash={totals.netCashBeforeTax}
              gold={totals.netFineGold}
              silver={totals.netFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
              bold
            />

            {draft.gstType !== 'None' && (
              <div className="grid grid-cols-12 gap-1 items-center">
                <div className="col-span-4 h-6 px-1.5 rounded-xs bg-amber-50 border border-amber-300 flex items-center justify-between font-bold text-amber-900 text-[11px]">
                  <span>{draft.gstType === 'IGST' ? 'IGST' : 'CGST+SGST'}</span>
                  <span className="font-num text-[10px]">{draft.gstRate}%</span>
                </div>
                <div
                  className={`${
                    metalVisibility.showGold && metalVisibility.showSilver ? 'col-span-3' : 'col-span-4'
                  } h-6 px-1.5 rounded-xs bg-white border border-[#9cb9d9] font-num text-right flex items-center justify-end font-bold text-slate-900`}
                >
                  {fmtCashPlain(totals.gstAmount)}
                </div>
                {metalVisibility.showGold && (
                  <div
                    className={`${
                      metalVisibility.showSilver ? 'col-span-3' : 'col-span-4'
                    } h-6 rounded-xs bg-[#fef08a]/40 border border-[#eab308]/30`}
                  />
                )}
                {metalVisibility.showSilver && (
                  <div
                    className={`${
                      metalVisibility.showGold ? 'col-span-2' : 'col-span-4'
                    } h-6 rounded-xs bg-[#f3e8ff]/40 border border-[#c084fc]/30`}
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-12 gap-1 items-center">
              <div className="col-span-4 flex gap-0.5">
                <select
                  disabled={isReadOnly}
                  value={draft.adjustmentSign}
                  onChange={(e) =>
                    onChangeDraft((p) => ({
                      ...p,
                      adjustmentSign: e.target.value as 'Less' | 'Add',
                    }))
                  }
                  className="h-6 w-14 px-1 rounded-xs bg-white border border-[#9cb9d9] text-[11px] font-bold text-red-700 disabled:bg-slate-100"
                >
                  <option value="Less">Less</option>
                  <option value="Add">Add</option>
                </select>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={draft.adjustmentLabel}
                  onChange={(e) =>
                    onChangeDraft((p) => ({ ...p, adjustmentLabel: e.target.value.slice(0, 30) }))
                  }
                  placeholder="Disc / Rd"
                  className="h-6 flex-1 min-w-0 px-1 rounded-xs bg-white border border-[#9cb9d9] text-[11px] disabled:bg-slate-100"
                />
              </div>
              <div className={metalVisibility.showGold && metalVisibility.showSilver ? 'col-span-3' : 'col-span-4'}>
                <input
                  type="number"
                  step="1"
                  disabled={isReadOnly}
                  value={draft.adjustments || ''}
                  onChange={(e) =>
                    onChangeDraft((p) => ({
                      ...p,
                      adjustments: Math.abs(roundOff(Number(e.target.value) || 0)),
                    }))
                  }
                  placeholder="0"
                  className="h-6 w-full px-1.5 rounded-xs bg-white border border-[#9cb9d9] font-num text-right disabled:bg-slate-100"
                />
              </div>
              {metalVisibility.showGold && (
                <div
                  className={`${
                    metalVisibility.showSilver ? 'col-span-3' : 'col-span-4'
                  } h-6 px-1.5 rounded-xs bg-[#fef08a]/50 border border-[#eab308]/30 flex items-center justify-end font-num text-[10px] text-[#854d0e]`}
                  title="Total Fine Gold across all items on bill (including rate-fixed)"
                >
                  {totals.displayIssueFineGold > 0 && totals.displayIssueFineGold !== totals.billFineGold
                    ? `Tot: ${fmtWt(totals.displayIssueFineGold)}g`
                    : ''}
                </div>
              )}
              {metalVisibility.showSilver && (
                <div
                  className={`${
                    metalVisibility.showGold ? 'col-span-2' : 'col-span-4'
                  } h-6 px-1.5 rounded-xs bg-[#f3e8ff]/50 border border-[#c084fc]/30 flex items-center justify-end font-num text-[10px] text-[#6b21a8]`}
                  title="Total Fine Silver across all items on bill (including rate-fixed)"
                >
                  {totals.displayIssueFineSilver > 0 && totals.displayIssueFineSilver !== totals.billFineSilver
                    ? `Tot: ${fmtWt(totals.displayIssueFineSilver)}g`
                    : ''}
                </div>
              )}
            </div>

            <MetalTotalRow
              label="Bill Total Value"
              cash={totals.billCash}
              gold={totals.billFineGold}
              silver={totals.billFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
              bold
              highlight
            />

            <div className="pt-1 flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 font-bold text-[#15356b] cursor-pointer select-none whitespace-nowrap">
                <span>Delivered?</span>
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={draft.itemDelivered}
                  onChange={(e) =>
                    onChangeDraft((p) => ({ ...p, itemDelivered: e.target.checked }))
                  }
                  className="w-3.5 h-3.5 accent-[#15356b]"
                />
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                maxLength={250}
                value={draft.narration}
                onChange={(e) => onChangeDraft((p) => ({ ...p, narration: e.target.value }))}
                placeholder="Bill narration..."
                className="h-6 flex-1 px-2 rounded-xs bg-white border border-[#9cb9d9] text-xs disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* COL 2 (2 cols): Multi-Way Customer Payment & Settlement Buttons */}
          <div className="xl:col-span-2 bg-white/85 rounded-md border border-[#b9cde6] p-1.5 flex flex-col justify-between">
            <div className="grid grid-cols-2 xl:grid-cols-1 gap-1">
              {settlementButtons.map((btn) => (
                <button
                  key={btn.type}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => setActiveSettlementModal(btn.type)}
                  className="h-[23px] px-2 rounded-xs bg-gradient-to-b from-[#e8fdf0] to-[#d1fae5] hover:from-[#bbf7d0] hover:to-[#a7f3d0] border border-[#34d399] text-[#064e3b] font-bold text-[11px] text-center shadow-2xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap transition-all"
                >
                  <span className="underline">{btn.num}.</span> {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* COL 3 (4 cols): Running Party Ledger Box */}
          <div className="xl:col-span-4 bg-white/85 rounded-md border border-[#b9cde6] p-2 flex flex-col gap-1 text-xs">
            <MetalTotalRow
              label="Bill Total Value"
              cash={totals.billCash}
              gold={totals.billFineGold}
              silver={totals.billFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
              bold
            />

            <div className="grid grid-cols-12 gap-1 items-center">
              <div className="col-span-4 h-6 px-1.5 rounded-xs bg-[#edf4fc] border border-[#9cb9d9] flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#15356b]">Prev Bal</span>
                <span className="font-num text-[9px] text-slate-500">
                  {fmtDateDDMMYYYY(previousBalance.date)}
                </span>
              </div>
              <div
                className={`${
                  metalVisibility.showGold && metalVisibility.showSilver ? 'col-span-3' : 'col-span-4'
                } h-6 px-1.5 rounded-xs bg-white border border-[#9cb9d9] font-num text-right flex items-center justify-end font-semibold ${
                  previousBalance.cash < 0 ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {fmtCashPlain(previousBalance.cash)}
              </div>
              {metalVisibility.showGold && (
                <div
                  className={`${
                    metalVisibility.showSilver ? 'col-span-3' : 'col-span-4'
                  } h-6 px-1.5 rounded-xs bg-[#fef08a] border border-[#eab308]/60 font-num text-right flex items-center justify-end font-bold text-[#713f12]`}
                >
                  {fmtWtBlankZero(previousBalance.gold)}
                </div>
              )}
              {metalVisibility.showSilver && (
                <div
                  className={`${
                    metalVisibility.showGold ? 'col-span-2' : 'col-span-4'
                  } h-6 px-1.5 rounded-xs bg-[#f3e8ff] border border-[#c084fc]/60 font-num text-right flex items-center justify-end font-bold text-[#4c1d95]`}
                >
                  {fmtWtBlankZero(previousBalance.silver)}
                </div>
              )}
            </div>

            {/* Settlements List Box */}
            <div className="flex-1 min-h-[72px] max-h-[92px] overflow-auto bg-white rounded-xs border border-[#9cb9d9] p-1 space-y-0.5">
              {draft.settlements.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[11px] text-slate-400 text-center px-2">
                  Multiple Payments: Cash Receipt · Bhav Cut · {metalVisibility.primary}×Tunch · Old {metalVisibility.primary} · Item Return
                </div>
              ) : (
                draft.settlements.map((s) => (
                  <div
                    key={s.id}
                    className="grid grid-cols-12 gap-1 items-center text-[10px] border-b border-slate-100 pb-0.5"
                  >
                    <div
                      className="col-span-6 truncate font-semibold text-slate-800"
                      title={`${s.label} ${s.narration}`}
                    >
                      {s.label}
                    </div>
                    <div className="col-span-3 font-num text-right text-slate-900">
                      {s.cashDelta !== 0 ? `${s.cashDelta > 0 ? '+' : ''}₹${fmtCash(s.cashDelta)}` : ''}
                    </div>
                    <div className="col-span-2 font-num text-right font-bold">
                      {s.fineGoldDelta !== 0 && (
                        <span className="text-[#854d0e]">
                          {s.fineGoldDelta > 0 ? '+' : ''}
                          {fmtWt(s.fineGoldDelta)}g
                        </span>
                      )}
                      {s.fineSilverDelta !== 0 && (
                        <span className="text-[#4c1d95] ml-0.5">
                          {s.fineSilverDelta > 0 ? '+' : ''}
                          {fmtWt(s.fineSilverDelta)}g
                        </span>
                      )}
                    </div>
                    <div className="col-span-1 text-right">
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => removeSettlement(s.id)}
                          className="text-red-500 hover:text-red-700 cursor-pointer"
                          title="Remove payment"
                        >
                          <X className="w-3 h-3 inline" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <MetalTotalRow
              label="Bill Balance"
              cash={totals.billBalCash}
              gold={totals.billBalFineGold}
              silver={totals.billBalFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
              bold
            />
            <MetalTotalRow
              label="Net Balance"
              cash={totals.netBalCash}
              gold={totals.netBalFineGold}
              silver={totals.netBalFineSilver}
              showGold={metalVisibility.showGold}
              showSilver={metalVisibility.showSilver}
              bold
              highlight
              showDrCr
            />
            {/* Explicit Pending Amt (Dia/Stone/Lab/HM) vs Deposit for Bhav Cutting Status Strip */}
            <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-xs bg-[#f8fbff] border border-[#c8d8eb] text-[10px]">
              {totals.netBalCash < 0 ? (
                <>
                  <span className="font-bold text-emerald-800 font-num">
                    Deposit (For Bhav Cut): ₹{fmtCash(Math.abs(totals.netBalCash))} Cr
                  </span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => setActiveSettlementModal('MetalBhav')}
                      className="px-2 py-0.5 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-bold cursor-pointer"
                    >
                      Cut Bhav →
                    </button>
                  )}
                </>
              ) : totals.netBalCash > 0 ? (
                <span className="font-bold text-red-700 font-num">
                  Pending Amt (Dia/Stn/Lab/HM): ₹{fmtCash(totals.netBalCash)} Dr
                </span>
              ) : (
                <span className="font-semibold text-slate-500">Pending Amt: ₹0 · Deposit: ₹0</span>
              )}
              <span className="font-num font-bold text-[#713f12]">
                {metalVisibility.showSilver && !metalVisibility.showGold
                  ? `Rem Ag: ${fmtWt(totals.netBalFineSilver)}g`
                  : `Rem Au: ${fmtWt(totals.netBalFineGold)}g`}
              </span>
            </div>
          </div>

          {/* COL 4 (2 cols): Right-hand Weight Summary (Dynamic Gold / Silver) */}
          <div className="xl:col-span-2 grid grid-cols-2 xl:grid-cols-1 gap-1.5 text-[11px]">
            <div className="bg-white/85 rounded-md border border-[#b9cde6] p-1.5 space-y-0.5">
              <div className="font-bold text-[#15356b] text-[10px] border-b border-[#d4e1f0] pb-0.5">
                A. Issue Weight ({metalVisibility.primary})
              </div>
              {metalVisibility.showGold && (
                <>
                  <WtRow label="GWt-G" val={fmtWtBlankZero(totals.issueGwtG)} bg="bg-[#fef08a] text-[#713f12]" />
                  <WtRow label="NWt-G" val={fmtWtBlankZero(totals.issueNwtG)} bg="bg-[#fef08a] text-[#713f12]" />
                  <WtRow label="Fine-G" val={fmtWtBlankZero(totals.displayIssueFineGold)} bg="bg-[#fde047] text-[#422006]" />
                </>
              )}
              {metalVisibility.showSilver && (
                <>
                  <WtRow label="GWt-S" val={fmtWtBlankZero(totals.issueGwtS)} bg="bg-[#f3e8ff] text-[#4c1d95]" />
                  <WtRow label="NWt-S" val={fmtWtBlankZero(totals.issueNwtS)} bg="bg-[#f3e8ff] text-[#4c1d95]" />
                  <WtRow label="Fine-S" val={fmtWtBlankZero(totals.displayIssueFineSilver)} bg="bg-[#e9d5ff] text-[#3b0764]" />
                </>
              )}
              <WtRow label="Dia-Ct" val={totals.issueDiaWt ? fmtCt(totals.issueDiaWt) : ''} bg="bg-slate-50 text-slate-900" />
              <WtRow label="Stn-Ct" val={fmtWtBlankZero(totals.issueStnWt)} bg="bg-slate-50 text-slate-900" />
            </div>

            <div className="bg-white/85 rounded-md border border-[#b9cde6] p-1.5 space-y-0.5">
              <div className="font-bold text-[#15356b] text-[10px] border-b border-[#d4e1f0] pb-0.5">
                B. Return / Receipt Wt
              </div>
              {metalVisibility.showGold && (
                <>
                  <WtRow label="NWt-G" val={fmtWtBlankZero(totals.receiptNwtG)} bg="bg-[#fef08a] text-[#713f12]" />
                  <WtRow label="GWt-G" val={fmtWtBlankZero(totals.receiptGwtG)} bg="bg-[#fef08a] text-[#713f12]" />
                </>
              )}
              {metalVisibility.showSilver && (
                <>
                  <WtRow label="NWt-S" val={fmtWtBlankZero(totals.receiptNwtS)} bg="bg-[#f3e8ff] text-[#4c1d95]" />
                  <WtRow label="GWt-S" val={fmtWtBlankZero(totals.receiptGwtS)} bg="bg-[#f3e8ff] text-[#4c1d95]" />
                </>
              )}
              <WtRow label="Dia-Ct" val={totals.receiptDiaWt ? fmtCt(totals.receiptDiaWt) : ''} bg="bg-slate-50 text-slate-900" />
            </div>
          </div>
        </div>
      </div>

      {/* === 4. POLISHED BOTTOM ACTION TOOLBAR === */}
      <div className="bg-white rounded-lg border border-[#b9cde6] shadow-xs px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <ToolbarBtn
            icon={<Save className="w-4 h-4" />}
            label={isSaving ? 'Saving...' : 'Save & Preview'}
            onClick={onSave}
            disabled={isReadOnly || isSaving}
            primary={!isReadOnly}
          />
          <ToolbarBtn
            icon={<FilePlus2 className="w-4 h-4 text-emerald-700" />}
            label="Add"
            onClick={() => onNew()}
          />
          <ToolbarBtn
            icon={<Search className="w-4 h-4 text-slate-700" />}
            label="Find"
            onClick={onOpenFind}
          />
          <ToolbarBtn
            icon={<Edit3 className="w-4 h-4 text-amber-700" />}
            label="Modify"
            onClick={onEnableModify}
            disabled={!viewingVoucher || !isReadOnly}
          />
          <ToolbarBtn
            icon={<Trash2 className="w-4 h-4 text-red-600" />}
            label="Delete"
            onClick={onDelete}
            disabled={!viewingVoucher || isSaving}
          />
          <ToolbarBtn
            icon={<Printer className="w-4 h-4 text-[#15356b]" />}
            label="Print / WA"
            onClick={onPrint}
            disabled={!draft.partyId}
          />

          <div className="w-px h-7 bg-[#cbd8e8] mx-1" />

          <ToolbarBtn
            icon={<ChevronFirst className="w-4 h-4 text-[#15356b]" />}
            label="Top"
            onClick={() => onNavigate('top')}
            disabled={vouchers.length === 0}
          />
          <ToolbarBtn
            icon={<ChevronLeft className="w-4 h-4 text-[#15356b]" />}
            label="Prev"
            onClick={() => onNavigate('prev')}
            disabled={vouchers.length === 0}
          />
          <ToolbarBtn
            icon={<ChevronRight className="w-4 h-4 text-[#15356b]" />}
            label="Next"
            onClick={() => onNavigate('next')}
            disabled={vouchers.length === 0}
          />
          <ToolbarBtn
            icon={<ChevronLast className="w-4 h-4 text-[#15356b]" />}
            label="End"
            onClick={() => onNavigate('end')}
            disabled={vouchers.length === 0}
          />
        </div>

        <div className="text-[11px] font-semibold text-[#15356b] flex items-center gap-3">
          <span>
            {viewingVoucher
              ? isReadOnly
                ? `Saved Voucher ${activeIndex + 1} of ${vouchers.length}`
                : `Editing ${viewingVoucher.voucherNo}`
              : `New Entry (${vouchers.length} saved)`}
          </span>
          <span className="text-slate-400 font-num hidden sm:inline">Ctrl+S Save · F7/F8 Sale · F9 Bhav Cut</span>
        </div>
      </div>

      {/* === MULTI-WAY PAYMENT & SETTLEMENT MODAL === */}
      {activeSettlementModal && (
        <SettlementModal
          type={activeSettlementModal}
          defaultMetal={metalVisibility.primary}
          latestRate={latestRate}
          currentBillBalCash={totals.billBalCash}
          currentBillBalGold={totals.billBalFineGold}
          currentBillBalSilver={totals.billBalFineSilver}
          partyNetCash={totals.netBalCash}
          partyNetGold={totals.netBalFineGold}
          partyNetSilver={totals.netBalFineSilver}
          onClose={() => setActiveSettlementModal(null)}
          onConfirm={handleAddSettlement}
        />
      )}

      {/* === BILLING NAME & ADDRESS POPUP === */}
      {showBillingAddr && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border-2 border-[#15356b] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-gradient-to-r from-[#0e254c] to-[#1d478a] text-white px-4 py-2.5 flex items-center justify-between text-xs font-bold">
              <span>Billing Name, Mobile, Address &amp; GSTIN</span>
              <button type="button" onClick={() => setShowBillingAddr(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Billing / Customer Name</label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={draft.billingName}
                  onChange={(e) => onChangeDraft((p) => ({ ...p, billingName: e.target.value }))}
                  className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mobile / WhatsApp No.</label>
                  <input
                    type="tel"
                    disabled={isReadOnly}
                    value={draft.billingPhone}
                    onChange={(e) =>
                      onChangeDraft((p) => ({
                        ...p,
                        billingPhone: e.target.value.replace(/[^0-9+]/g, ''),
                      }))
                    }
                    className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Billing GSTIN</label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={draft.billingGstin}
                    onChange={(e) =>
                      onChangeDraft((p) => ({ ...p, billingGstin: e.target.value.toUpperCase() }))
                    }
                    className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5 font-num uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Billing Address</label>
                <textarea
                  rows={3}
                  disabled={isReadOnly}
                  value={draft.billingAddress}
                  onChange={(e) => onChangeDraft((p) => ({ ...p, billingAddress: e.target.value }))}
                  className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowBillingAddr(false)}
                  className="px-4 py-1.5 rounded bg-[#15356b] text-white font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === QUICK ADD PARTY INLINE MODAL === */}
      {showQuickParty && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border-2 border-[#15356b] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-gradient-to-r from-[#0e254c] to-[#1d478a] text-white px-4 py-2.5 flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-1.5">
                <UserPlus className="w-4 h-4" />
                Quick Create Account Ledger
              </span>
              <button type="button" onClick={() => setShowQuickParty(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleQuickCreateParty} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Account / Party Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={quickPartyName}
                  onChange={(e) => setQuickPartyName(e.target.value)}
                  placeholder="e.g. SONU BHAI HATHRAS"
                  className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5 uppercase font-semibold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Group</label>
                  <select
                    value={quickPartyGroup}
                    onChange={(e) => setQuickPartyGroup(e.target.value as PartyGroup)}
                    className="w-full rounded border border-[#9cb9d9] px-2 py-1.5 bg-white"
                  >
                    <option value="Customer">Customer</option>
                    <option value="Wholesaler">Wholesaler</option>
                    <option value="Karigar">Karigar</option>
                    <option value="Bullion">Bullion</option>
                    <option value="Cash/Bank">Cash/Bank</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Area</label>
                  <input
                    type="text"
                    value={quickPartyArea}
                    onChange={(e) => setQuickPartyArea(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-2 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Mobile / WhatsApp No. * (10 Digits)
                </label>
                <input
                  type="tel"
                  required
                  value={quickPartyPhone}
                  onChange={(e) =>
                    setQuickPartyPhone(e.target.value.replace(/[^0-9+]/g, ''))
                  }
                  placeholder="10-digit mobile for WhatsApp PDF bills"
                  className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5 font-num"
                />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-200">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Open Cash ₹</label>
                  <input
                    type="number"
                    step="1"
                    value={quickPartyOpenCash}
                    onChange={(e) => setQuickPartyOpenCash(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-1.5 py-1 font-num text-right"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#713f12] mb-1">Open Gold g</label>
                  <input
                    type="number"
                    step="0.001"
                    value={quickPartyOpenGold}
                    onChange={(e) => setQuickPartyOpenGold(e.target.value)}
                    className="w-full rounded border border-[#eab308] bg-[#fefce8] px-1.5 py-1 font-num text-right"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4c1d95] mb-1">Open Silver g</label>
                  <input
                    type="number"
                    step="0.001"
                    value={quickPartyOpenSilver}
                    onChange={(e) => setQuickPartyOpenSilver(e.target.value)}
                    className="w-full rounded border border-[#c084fc] bg-[#faf5ff] px-1.5 py-1 font-num text-right"
                  />
                </div>
              </div>
              <div className="text-[10px] text-slate-500">
                Positive (+) = Receivable (Dr/Naam), Negative (-) = Deposit / Advance (Cr/Jamā).
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickParty(false)}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-slate-100 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingParty}
                  className="px-4 py-1.5 rounded bg-[#15356b] text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {creatingParty ? 'Saving...' : 'Save & Select'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

function MetalTotalRow({
  label,
  cash,
  gold,
  silver,
  showGold,
  showSilver,
  bold = false,
  highlight = false,
  showDrCr = false,
}: {
  label: string;
  cash: number;
  gold: number;
  silver: number;
  showGold: boolean;
  showSilver: boolean;
  bold?: boolean;
  highlight?: boolean;
  showDrCr?: boolean;
}) {
  const both = showGold && showSilver;
  return (
    <div className="grid grid-cols-12 gap-1 items-center">
      <div
        className={`col-span-4 h-6 px-1.5 rounded-xs border flex items-center text-[11px] truncate ${
          highlight
            ? 'bg-[#15356b] border-[#15356b] font-bold text-white'
            : 'bg-[#edf4fc] border-[#b9cde6] font-semibold text-slate-800'
        }`}
      >
        {label}
      </div>
      <div
        className={`${both ? 'col-span-3' : 'col-span-4'} h-6 px-1.5 rounded-xs bg-white border border-[#9cb9d9] font-num text-right flex items-center justify-end ${
          bold ? 'font-bold' : ''
        } ${showDrCr && cash < 0 ? 'text-emerald-700' : 'text-slate-900'}`}
      >
        {fmtCashPlain(cash)}
      </div>
      {showGold && (
        <div
          className={`${both ? 'col-span-3' : 'col-span-4'} h-6 px-1.5 rounded-xs bg-[#fef08a] border border-[#eab308]/60 font-num text-right flex items-center justify-end text-[#713f12] ${
            bold ? 'font-bold' : 'font-semibold'
          }`}
        >
          {fmtWtBlankZero(gold)}
        </div>
      )}
      {showSilver && (
        <div
          className={`${both ? 'col-span-2' : 'col-span-4'} h-6 px-1.5 rounded-xs bg-[#f3e8ff] border border-[#c084fc]/60 font-num text-right flex items-center justify-end text-[#4c1d95] ${
            bold ? 'font-bold' : 'font-semibold'
          }`}
        >
          {fmtWtBlankZero(silver)}
        </div>
      )}
    </div>
  );
}

function WtRow({ label, val, bg }: { label: string; val: string; bg: string }) {
  return (
    <div className="grid grid-cols-12 gap-1 items-center">
      <div className="col-span-5 text-[10px] font-semibold text-slate-600">{label}</div>
      <div
        className={`col-span-7 h-5 px-1 rounded-xs border border-[#c8d8eb] font-num text-[10px] font-bold text-right flex items-center justify-end ${bg}`}
      >
        {val}
      </div>
    </div>
  );
}

function ToolbarBtn({
  icon,
  label,
  onClick,
  disabled,
  primary,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`px-3 py-1.5 rounded-md border flex items-center gap-1.5 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
        primary
          ? 'bg-gradient-to-b from-[#1d478a] to-[#15356b] border-[#102956] text-white hover:from-[#2354a3] hover:to-[#1a4182] shadow-sm'
          : 'bg-[#f4f8fd] border-[#b9cde6] text-slate-800 hover:bg-[#e4eef9]'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
