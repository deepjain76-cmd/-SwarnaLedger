import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Calculator,
  ChevronDown,
  Gem,
  LogOut,
  Package,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { ActiveModalView, Company, MetalRate, VoucherMode } from '../types/erp';
import { fmtCash } from '../utils/calculations';

interface TopMenuBarProps {
  company: Company | null;
  latestRate: MetalRate | null;
  userEmail: string;
  activeVoucherMode: VoucherMode;
  driveBackupActive?: boolean;
  onOpenModal: (view: ActiveModalView) => void;
  onNewVoucherMode: (mode: VoucherMode) => void;
  onChangeYear: (year: string) => void;
  onSignOut: () => void;
}

type OpenMenu = null | 'masters' | 'vouchers' | 'reports' | 'utilities' | 'year';

const FINANCIAL_YEARS = ['2024-2025', '2025-2026', '2026-2027', '2027-2028'];

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  company,
  latestRate,
  userEmail,
  activeVoucherMode,
  driveBackupActive,
  onOpenModal,
  onNewVoucherMode,
  onChangeYear,
  onSignOut,
}) => {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const pick = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const modeTitle =
    activeVoucherMode === 'RetailGST'
      ? 'Retail 3% GST Invoice'
      : activeVoucherMode === 'Purchase'
        ? 'Purchase / URD Voucher'
        : activeVoucherMode === 'Approval'
          ? 'Approval / Memo'
          : activeVoucherMode === 'Karigar'
            ? 'Karigar Issue & Receipt'
            : activeVoucherMode === 'Accounting'
              ? 'Accounting / Bhav Cut'
              : 'Issue & Receipt';

  return (
    <div ref={menuRef} className="no-print select-none shrink-0 shadow-sm relative z-40">
      {/* Executive Royal-Sapphire & Gold Brand Strip */}
      <div className="bg-gradient-to-r from-[#0c2146] via-[#15356b] to-[#102956] text-white px-3.5 py-2 flex items-center justify-between gap-4 border-b border-[#0a1a38]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md bg-gradient-to-br from-[#fde047] to-[#ca8a04] flex items-center justify-center shadow-sm shrink-0">
            <Gem className="w-4 h-4 text-[#1e1b0a]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-tight whitespace-nowrap text-white">
                SwarnaLedger
              </span>
              <span className="text-blue-300/60 text-xs">·</span>
              <span className="text-xs font-semibold text-[#fde68a] truncate">
                {company?.companyName || 'LOADING...'}
              </span>
            </div>
            <div className="text-[10px] text-blue-200/80 flex items-center gap-1.5 truncate">
              <span>FY {company?.activeYear || '2026-2027'}</span>
              <span>·</span>
              <span>{modeTitle}</span>
            </div>
          </div>
        </div>

        {/* Live Daily Metal Bhav Ticker Strip + User */}
        <div className="flex items-center gap-2.5 shrink-0">
          {latestRate && (
            <button
              type="button"
              onClick={() => onOpenModal('metalRates')}
              title="Click to update Daily Metal Bhav (Ctrl+F6)"
              className="hidden lg:flex items-center gap-3 px-3 py-1 rounded-md bg-white/10 hover:bg-white/15 border border-[#fde047]/30 text-[11px] cursor-pointer transition-colors"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#fde047]" />
              <span className="text-[#fef08a] font-num font-semibold">
                24K ₹{fmtCash(latestRate.gold24kPer10g)}
              </span>
              <span className="text-blue-300/40">|</span>
              <span className="text-[#fde68a] font-num">
                22K ₹{fmtCash(latestRate.gold22kPer10g)}
              </span>
              <span className="text-blue-300/40">|</span>
              <span className="text-[#e9d5ff] font-num">
                Silver ₹{fmtCash(latestRate.silver999PerKg)}
              </span>
            </button>
          )}
          <span className="text-[11px] text-blue-200/90 hidden xl:inline truncate max-w-[160px]">
            {userEmail}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors"
          >
            <LogOut className="w-3 h-3" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Classic ERP Menu Bar with Modern Quick Action Strip */}
      <div className="bg-white border-b border-[#b9cde6] px-2.5 py-1 flex flex-wrap items-center gap-1 text-[12px] font-semibold text-slate-800">
        {/* MASTERS */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'masters' ? null : 'masters')}
            className={`px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              openMenu === 'masters' ? 'bg-[#15356b] text-white' : 'hover:bg-[#e8f0fa] text-slate-800'
            }`}
          >
            <span>Masters</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>
          {openMenu === 'masters' && (
            <div className="absolute left-0 top-full mt-1 w-68 bg-white rounded-md border border-[#9cb9d9] shadow-xl py-1.5 z-50 text-slate-800">
              <MenuRow label="Account Ledger (Party / Udhar)" shortcut="Ctrl+F1" onClick={() => pick(() => onOpenModal('parties'))} />
              <MenuRow label="Stamp & Area Master" shortcut="Ctrl+F2" onClick={() => pick(() => onOpenModal('stampsAreas'))} />
              <MenuRow label="Daily Metal Bhav" shortcut="Ctrl+F6" onClick={() => pick(() => onOpenModal('metalRates'))} />
              <div className="my-1 border-t border-slate-200" />
              <MenuRow label="Item Master (Loose Bulk)" shortcut="Ctrl+F5" onClick={() => pick(() => onOpenModal('items'))} />
              <MenuRow label="Opening Stock Loose & Diamond" onClick={() => pick(() => onOpenModal('openingStock'))} />
            </div>
          )}
        </div>

        {/* VOUCHERS */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'vouchers' ? null : 'vouchers')}
            className={`px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              openMenu === 'vouchers' ? 'bg-[#15356b] text-white' : 'hover:bg-[#e8f0fa] text-slate-800'
            }`}
          >
            <span>Vouchers</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>
          {openMenu === 'vouchers' && (
            <div className="absolute left-0 top-full mt-1 w-64 bg-white rounded-md border border-[#9cb9d9] shadow-xl py-1.5 z-50 text-slate-800">
              <MenuRow label="Issue & Receipt (Wholesale)" shortcut="F7" onClick={() => pick(() => onNewVoucherMode('Sale'))} />
              <MenuRow label="Retail 3% GST Tax Invoice" shortcut="F8" onClick={() => pick(() => onNewVoucherMode('RetailGST'))} />
              <MenuRow label="Metal Bhav Cutting (Deposit → Gold)" shortcut="F9" onClick={() => pick(() => onOpenModal('metalBhavCut'))} />
              <div className="my-1 border-t border-slate-200" />
              <MenuRow label="Purchase / URD Voucher" onClick={() => pick(() => onNewVoucherMode('Purchase'))} />
              <MenuRow label="Approval / Memo Voucher" onClick={() => pick(() => onNewVoucherMode('Approval'))} />
              <MenuRow label="Karigar Issue & Receipt" onClick={() => pick(() => onNewVoucherMode('Karigar'))} />
              <MenuRow label="Accounting (Cash/Metal Rcp)" shortcut="F1" onClick={() => pick(() => onNewVoucherMode('Accounting'))} />
            </div>
          )}
        </div>

        {/* REPORTS */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'reports' ? null : 'reports')}
            className={`px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              openMenu === 'reports' ? 'bg-[#15356b] text-white' : 'hover:bg-[#e8f0fa] text-slate-800'
            }`}
          >
            <span>Reports</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>
          {openMenu === 'reports' && (
            <div className="absolute left-0 top-full mt-1 w-68 bg-white rounded-md border border-[#9cb9d9] shadow-xl py-1.5 z-50 text-slate-800">
              <MenuRow label="Party Ledger (Credit / Debit Khata)" onClick={() => pick(() => onOpenModal('partyReport'))} />
              <MenuRow label="Loose Stock Reports (Purity-Wise)" onClick={() => pick(() => onOpenModal('stockReport'))} />
              <MenuRow label="Daily Book (Day Book)" onClick={() => pick(() => onOpenModal('dailyBook'))} />
              <div className="my-1 border-t border-slate-200" />
              <MenuRow label="Sale, GST & Purchase Reports" onClick={() => pick(() => onOpenModal('salePurchaseReport'))} />
              <MenuRow label="Karigar & Approval Reports" onClick={() => pick(() => onOpenModal('karigarApprovalReport'))} />
            </div>
          )}
        </div>

        {/* UTILITIES */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'utilities' ? null : 'utilities')}
            className={`px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              openMenu === 'utilities' ? 'bg-[#15356b] text-white' : 'hover:bg-[#e8f0fa] text-slate-800'
            }`}
          >
            <span>Utilities</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>
          {openMenu === 'utilities' && (
            <div className="absolute left-0 top-full mt-1 w-76 bg-white rounded-md border border-[#9cb9d9] shadow-xl py-1.5 z-50 text-slate-800">
              <MenuRow label="Google Drive Encrypted Backup & Vault" onClick={() => pick(() => onOpenModal('driveBackup'))} />
              <div className="my-1 border-t border-slate-200" />
              <MenuRow label="New / Edit Item Name (Gold / Silver)" shortcut="Ctrl+F5" onClick={() => pick(() => onOpenModal('items'))} />
              <MenuRow label="Opening Stock Loose & Diamond" onClick={() => pick(() => onOpenModal('openingStock'))} />
              <div className="my-1 border-t border-slate-200" />
              <MenuRow label="Company Edit & GST/No-GST Prefix" onClick={() => pick(() => onOpenModal('companySettings'))} />
              <MenuRow label="Find / Search Vouchers" shortcut="Ctrl+F" onClick={() => pick(() => onOpenModal('findVoucher'))} />
              <MenuRow label="Daily Metal Bhav Setup" shortcut="Ctrl+F6" onClick={() => pick(() => onOpenModal('metalRates'))} />
            </div>
          )}
        </div>

        {/* CHANGE YEAR */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'year' ? null : 'year')}
            className={`px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
              openMenu === 'year' ? 'bg-[#15356b] text-white' : 'hover:bg-[#e8f0fa] text-slate-800'
            }`}
          >
            <span>Year</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>
          {openMenu === 'year' && (
            <div className="absolute left-0 top-full mt-1 w-44 bg-white rounded-md border border-[#9cb9d9] shadow-xl py-1 z-50 text-slate-800">
              {FINANCIAL_YEARS.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => pick(() => onChangeYear(yr))}
                  className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-[#e8f0fa] cursor-pointer ${
                    company?.activeYear === yr ? 'font-bold text-[#15356b] bg-[#f0f6fd]' : ''
                  }`}
                >
                  <span>FY {yr}</span>
                  {company?.activeYear === yr && <span className="text-[10px] text-[#25508c]">Active</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* CALCULATOR */}
        <button
          type="button"
          onClick={() => onOpenModal('calculator')}
          className="px-2.5 py-1 rounded flex items-center gap-1 hover:bg-[#e8f0fa] cursor-pointer whitespace-nowrap transition-colors"
        >
          <Calculator className="w-3.5 h-3.5 text-[#15356b]" />
          <span>Calculator</span>
        </button>

        {/* Quick-Access Action Buttons */}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenModal('driveBackup')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold border cursor-pointer whitespace-nowrap transition-colors ${
              driveBackupActive
                ? 'bg-emerald-50 text-emerald-900 border-emerald-400 hover:bg-emerald-100'
                : 'bg-[#f5f3ff] text-[#4c1d95] border-[#c4b5fd] hover:bg-[#ede9fe]'
            }`}
            title="Password-Protected Google Drive Real-Time Auto-Backup & Reports Vault"
          >
            <ShieldCheck className="w-3 h-3" />
            <span>{driveBackupActive ? 'Drive Backup ON' : 'Drive Backup'}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('metalBhavCut')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold bg-[#dcfce7] text-[#064e3b] border border-[#34d399] hover:bg-[#bbf7d0] cursor-pointer whitespace-nowrap transition-colors"
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>Metal Bhav Cut</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('metalRates')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold bg-[#fef08a] text-[#713f12] border border-[#eab308] hover:bg-[#fde047] cursor-pointer whitespace-nowrap transition-colors"
          >
            <TrendingUp className="w-3 h-3" />
            <span>Daily Bhav</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('partyReport')}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold bg-[#edf4fc] text-[#15356b] border border-[#9cb9d9] hover:bg-[#dceaf7] cursor-pointer whitespace-nowrap transition-colors"
          >
            <BookOpen className="w-3 h-3" />
            <span>Party Ledger</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('stockReport')}
            className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold bg-[#edf4fc] text-[#15356b] border border-[#9cb9d9] hover:bg-[#dceaf7] cursor-pointer whitespace-nowrap transition-colors"
          >
            <Package className="w-3 h-3" />
            <span>Loose Stock</span>
          </button>
        </div>
      </div>
    </div>
  );
};

function MenuRow({
  label,
  shortcut,
  onClick,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-[#e8f0fa] hover:text-[#15356b] flex items-center justify-between gap-4 cursor-pointer"
    >
      <span className="truncate">{label}</span>
      {shortcut && <span className="text-[10px] font-num text-slate-400 shrink-0">{shortcut}</span>}
    </button>
  );
}
