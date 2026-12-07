import React, { useMemo, useState } from 'react';
import { Plus, Save, Search, Trash2, X } from 'lucide-react';
import type { Company, Item, LabourType, MetalRate, MetalType, Party, PartyGroup } from '../types/erp';
import {
  createItem,
  createParty,
  deleteItem,
  deleteMetalRate,
  deleteParty,
  saveMetalRate,
  updateCompanySettings,
  updateItem,
  updateParty,
} from '../services/erpService';
import { fmtCash, fmtCt, fmtDateDDMMYYYY, fmtWt, round2, todayIso } from '../utils/calculations';

/* ============================================================================
 * 1. ACCOUNT LEDGER (PARTIES MASTER) — Ctrl+F1
 * ============================================================================ */
export const PartiesMasterModal: React.FC<{
  ownerId: string;
  company: Company;
  parties: Party[];
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}> = ({ ownerId, company, parties, onClose, onNotify }) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('All');
  const [editing, setEditing] = useState<Party | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [group, setGroup] = useState<PartyGroup>('Customer');
  const [area, setArea] = useState(company.areas[0] || 'Local');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [openingCash, setOpeningCash] = useState('0');
  const [openingFineGold, setOpeningFineGold] = useState('0');
  const [openingFineSilver, setOpeningFineSilver] = useState('0');

  const resetForm = () => {
    setEditing(null);
    setName('');
    setGroup('Customer');
    setArea(company.areas[0] || 'Local');
    setPhone('');
    setGstin('');
    setAddress('');
    setOpeningCash('0');
    setOpeningFineGold('0');
    setOpeningFineSilver('0');
  };

  const selectForEdit = (p: Party) => {
    setEditing(p);
    setName(p.name);
    setGroup(p.group);
    setArea(p.area);
    setPhone(p.phone);
    setGstin(p.gstin);
    setAddress(p.address);
    setOpeningCash(String(p.openingCash));
    setOpeningFineGold(String(p.openingFineGold));
    setOpeningFineSilver(String(p.openingFineSilver));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter((p) => {
      if (groupFilter !== 'All' && p.group !== groupFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.phone.includes(q)
      );
    });
  }, [parties, search, groupFilter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        group,
        area: area.trim(),
        phone: phone.trim(),
        gstin: gstin.trim(),
        address: address.trim(),
        openingCash: Number(openingCash) || 0,
        openingFineGold: Number(openingFineGold) || 0,
        openingFineSilver: Number(openingFineSilver) || 0,
      };
      if (editing) {
        await updateParty(editing, payload);
        onNotify(`Updated party "${payload.name.toUpperCase()}"`);
      } else {
        await createParty(ownerId, payload);
        onNotify(`Created party "${payload.name.toUpperCase()}"`);
      }
      resetForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save party', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (p: Party) => {
    setBusy(true);
    try {
      await deleteParty(p.id);
      if (editing?.id === p.id) resetForm();
      onNotify(`Deleted party "${p.name}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete party', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame title="Account Ledger Master (Ctrl+F1)" onClose={onClose} wide>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 h-[72vh]">
        {/* Form Side */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-4 bg-[#edf5fc] border border-[#9cb9d9] p-3 space-y-2.5 text-xs overflow-auto"
        >
          <div className="flex items-center justify-between border-b border-[#b8cce4] pb-1.5">
            <span className="font-bold text-[#1f4478]">
              {editing ? `Edit: ${editing.name}` : 'New Account Ledger'}
            </span>
            {editing && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] text-[#25508c] underline cursor-pointer"
              >
                + New
              </button>
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Account / Party Name *</label>
            <input
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. SONU BHAI HATHRAS"
              className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5 uppercase font-semibold"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Account Group</label>
              <select
                value={group}
                onChange={(e) => setGroup(e.target.value as PartyGroup)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5"
              >
                <option value="Customer">Customer</option>
                <option value="Wholesaler">Wholesaler</option>
                <option value="Karigar">Karigar</option>
                <option value="Bullion">Bullion</option>
                <option value="Cash/Bank">Cash/Bank</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Area</label>
              <input
                type="text"
                list="areas-list"
                maxLength={80}
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5"
              />
              <datalist id="areas-list">
                {company.areas.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Mobile / Phone</label>
              <input
                type="text"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5 font-num"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">GSTIN</label>
              <input
                type="text"
                maxLength={20}
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5 font-num uppercase"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Address</label>
            <textarea
              rows={2}
              maxLength={250}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full border border-[#8fb2d8] bg-white px-2 py-1"
            />
          </div>

          <div className="border-t border-[#b8cce4] pt-2">
            <div className="text-[11px] font-bold text-[#1f4478] mb-1.5">
              Opening Udhar Balance (+ Receivable Dr / - Advance Cr)
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Cash (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#713f12] mb-0.5">Fine Gold (g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={openingFineGold}
                  onChange={(e) => setOpeningFineGold(e.target.value)}
                  className="w-full border border-[#ca8a04]/60 bg-[#fefce8] px-1.5 py-1 font-num text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#4c1d95] mb-0.5">Fine Silver (g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={openingFineSilver}
                  onChange={(e) => setOpeningFineSilver(e.target.value)}
                  className="w-full border border-[#a855f7]/60 bg-[#faf5ff] px-1.5 py-1 font-num text-right"
                />
              </div>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-1.5 bg-[#25508c] hover:bg-[#1d4072] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{editing ? 'Update Party' : 'Save Party'}</span>
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Clear
            </button>
          </div>
        </form>

        {/* List Side */}
        <div className="lg:col-span-8 flex flex-col border border-[#9cb9d9] bg-white overflow-hidden">
          <div className="p-2 bg-[#e6eef8] border-b border-[#b8cce4] flex flex-wrap items-center gap-2 text-xs">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party name, area, phone..."
                className="w-full pl-7 pr-2 py-1 bg-white border border-[#8fb2d8]"
              />
            </div>
            <div className="flex items-center gap-1">
              {['All', 'Customer', 'Wholesaler', 'Karigar', 'Bullion'].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupFilter(g)}
                  className={`px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                    groupFilter === g
                      ? 'bg-[#25508c] text-white'
                      : 'bg-white text-slate-700 border border-[#9cb9d9] hover:bg-[#dceaf7]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead className="sticky top-0 bg-[#f1f6fc] border-b border-[#b8cce4]">
                <tr>
                  <th className="text-left px-2 py-1.5 border-r border-[#d4e1f0]">Account Name</th>
                  <th className="text-left px-2 py-1.5 border-r border-[#d4e1f0]">Group · Area</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">Cash Bal (₹)</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0] bg-[#fef08a] text-[#713f12]">
                    Fine Gold (g)
                  </th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0] bg-[#f3e8ff] text-[#4c1d95]">
                    Fine Silver (g)
                  </th>
                  <th className="w-10 px-1 py-1.5 text-center">Del</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      No accounts found. Add your first Customer, Wholesaler, or Karigar on the left.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => selectForEdit(p)}
                      className={`border-b border-slate-100 hover:bg-[#edf5fc] cursor-pointer ${
                        editing?.id === p.id ? 'bg-[#dceaf7]' : ''
                      }`}
                    >
                      <td className="px-2 py-1.5 border-r border-slate-100 font-bold text-slate-900">
                        {p.name}
                        {p.phone && <div className="text-[10px] font-normal text-slate-500 font-num">{p.phone}</div>}
                      </td>
                      <td className="px-2 py-1.5 border-r border-slate-100 text-slate-600">
                        {p.group} {p.area ? `· ${p.area}` : ''}
                      </td>
                      <td className={`px-2 py-1.5 border-r border-slate-100 text-right font-num font-semibold ${
                        p.currentCash > 0 ? 'text-red-700' : p.currentCash < 0 ? 'text-emerald-700' : 'text-slate-600'
                      }`}>
                        {fmtCash(p.currentCash)} {p.currentCash > 0 ? 'Dr' : p.currentCash < 0 ? 'Cr' : ''}
                      </td>
                      <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#fefce8] text-[#713f12]">
                        {fmtWt(p.currentFineGold)}
                      </td>
                      <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#faf5ff] text-[#4c1d95]">
                        {fmtWt(p.currentFineSilver)}
                      </td>
                      <td className="px-1 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                          title="Delete Party"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
};

/* ============================================================================
 * 2. ITEM MASTER & OPENING STOCK LOOSE — Ctrl+F5
 * ============================================================================ */
export const ItemsMasterModal: React.FC<{
  ownerId: string;
  company: Company;
  items: Item[];
  openingStockFocus?: boolean;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}> = ({ ownerId, company, items, openingStockFocus = false, onClose, onNotify }) => {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [metal, setMetal] = useState<MetalType>('Gold');
  const [category, setCategory] = useState('Ornaments');
  const [defaultStamp, setDefaultStamp] = useState('84');
  const [defaultTunch, setDefaultTunch] = useState('83.50');
  const [defaultWastage, setDefaultWastage] = useState('4.00');
  const [defaultLabourType, setDefaultLabourType] = useState<LabourType>('Net Wt');
  const [defaultLabourRate, setDefaultLabourRate] = useState('0');
  const [hsnCode, setHsnCode] = useState('7113');
  const [openingGrossWt, setOpeningGrossWt] = useState('0');
  const [openingNetWt, setOpeningNetWt] = useState('0');
  const [openingFineWt, setOpeningFineWt] = useState('0');
  const [openingDiaCt, setOpeningDiaCt] = useState('0');
  const [openingPcs, setOpeningPcs] = useState('0');

  const resetForm = () => {
    setEditing(null);
    setName('');
    setMetal('Gold');
    setCategory('Ornaments');
    setDefaultStamp('84');
    setDefaultTunch('83.50');
    setDefaultWastage('4.00');
    setDefaultLabourType('Net Wt');
    setDefaultLabourRate('0');
    setHsnCode('7113');
    setOpeningGrossWt('0');
    setOpeningNetWt('0');
    setOpeningFineWt('0');
    setOpeningDiaCt('0');
    setOpeningPcs('0');
  };

  const selectForEdit = (i: Item) => {
    setEditing(i);
    setName(i.name);
    setMetal(i.metal);
    setCategory(i.category);
    setDefaultStamp(i.defaultStamp);
    setDefaultTunch(String(i.defaultTunch));
    setDefaultWastage(String(i.defaultWastage));
    setDefaultLabourType(i.defaultLabourType);
    setDefaultLabourRate(String(i.defaultLabourRate));
    setHsnCode(i.hsnCode);
    setOpeningGrossWt(String(i.openingGrossWt));
    setOpeningNetWt(String(i.openingNetWt));
    setOpeningFineWt(String(i.openingFineWt));
    setOpeningDiaCt(String(i.openingDiaCt));
    setOpeningPcs(String(i.openingPcs));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.metal.toLowerCase().includes(q) ||
        i.defaultStamp.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
    );
  }, [items, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        metal,
        category: category.trim(),
        defaultStamp: defaultStamp.trim(),
        defaultTunch: Number(defaultTunch) || 0,
        defaultWastage: Number(defaultWastage) || 0,
        defaultLabourType,
        defaultLabourRate: Number(defaultLabourRate) || 0,
        hsnCode: hsnCode.trim() || '7113',
        openingGrossWt: Number(openingGrossWt) || 0,
        openingNetWt: Number(openingNetWt) || 0,
        openingFineWt: Number(openingFineWt) || 0,
        openingDiaCt: Number(openingDiaCt) || 0,
        openingPcs: Number(openingPcs) || 0,
      };
      if (editing) {
        await updateItem(editing, payload);
        onNotify(`Updated loose stock item "${payload.name.toUpperCase()}"`);
      } else {
        await createItem(ownerId, payload);
        onNotify(`Added loose stock item "${payload.name.toUpperCase()}"`);
      }
      resetForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save item', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (i: Item) => {
    setBusy(true);
    try {
      await deleteItem(i.id);
      if (editing?.id === i.id) resetForm();
      onNotify(`Deleted item "${i.name}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete item', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      title={
        openingStockFocus
          ? 'Opening Stock Loose & Diamond / Stone Master'
          : 'Item Master — Loose Bulk Weight by Purity (Ctrl+F5)'
      }
      onClose={onClose}
      wide
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 h-[72vh]">
        <form
          onSubmit={handleSave}
          className="lg:col-span-4 bg-[#edf5fc] border border-[#9cb9d9] p-3 space-y-2 text-xs overflow-auto"
        >
          <div className="flex items-center justify-between border-b border-[#b8cce4] pb-1.5">
            <span className="font-bold text-[#1f4478]">
              {editing ? `Edit: ${editing.name}` : 'New Loose Stock Item'}
            </span>
            {editing && (
              <button type="button" onClick={resetForm} className="text-[11px] text-[#25508c] underline cursor-pointer">
                + New
              </button>
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Item Name *</label>
            <input
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. GOLD JEWELLERY 84"
              className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5 uppercase font-semibold"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Metal</label>
              <select
                value={metal}
                onChange={(e) => setMetal(e.target.value as MetalType)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5"
              >
                <option value="Gold">Gold</option>
                <option value="Silver">Silver</option>
                <option value="Diamond">Diamond</option>
                <option value="Stone">Stone</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-0.5">Category</label>
              <input
                type="text"
                maxLength={60}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <div>
              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Stamp</label>
              <input
                type="text"
                list="item-stamps"
                value={defaultStamp}
                onChange={(e) => setDefaultStamp(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num"
              />
              <datalist id="item-stamps">
                {company.stamps.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Tunch %</label>
              <input
                type="number"
                step="0.01"
                value={defaultTunch}
                onChange={(e) => setDefaultTunch(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Wast %</label>
              <input
                type="number"
                step="0.01"
                value={defaultWastage}
                onChange={(e) => setDefaultWastage(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">HSN</label>
              <input
                type="text"
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Default Labour Type</label>
              <select
                value={defaultLabourType}
                onChange={(e) => setDefaultLabourType(e.target.value as LabourType)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1"
              >
                <option value="Net Wt">Net Wt</option>
                <option value="Gross Wt">Gross Wt</option>
                <option value="Per Pc">Per Pc</option>
                <option value="Percent">Percent</option>
                <option value="Fix">Fix</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Default Labour Rate</label>
              <input
                type="number"
                step="0.01"
                value={defaultLabourRate}
                onChange={(e) => setDefaultLabourRate(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1 font-num text-right"
              />
            </div>
          </div>

          <div className="border-t border-[#b8cce4] pt-2">
            <div className="text-[11px] font-bold text-[#1f4478] mb-1">
              Opening Loose Stock (Bulk Weight &amp; Diamond Ct)
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Gross Wt (g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={openingGrossWt}
                  onChange={(e) => {
                    const v = e.target.value;
                    setOpeningGrossWt(v);
                    const n = Number(v) || 0;
                    setOpeningNetWt(v);
                    const t = Number(defaultTunch) || 0;
                    if (metal === 'Gold' || metal === 'Silver') {
                      setOpeningFineWt(((n * t) / 100).toFixed(3));
                    }
                  }}
                  className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Net Wt (g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={openingNetWt}
                  onChange={(e) => setOpeningNetWt(e.target.value)}
                  className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#713f12] mb-0.5">Fine Wt (g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={openingFineWt}
                  onChange={(e) => setOpeningFineWt(e.target.value)}
                  className="w-full border border-[#ca8a04]/60 bg-[#fefce8] px-1.5 py-1 font-num text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Diamond (Ct)</label>
                <input
                  type="number"
                  step="0.01"
                  value={openingDiaCt}
                  onChange={(e) => setOpeningDiaCt(e.target.value)}
                  className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">Opening Pcs</label>
                <input
                  type="number"
                  value={openingPcs}
                  onChange={(e) => setOpeningPcs(e.target.value)}
                  className="w-full border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-1.5 bg-[#25508c] hover:bg-[#1d4072] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{editing ? 'Update Item' : 'Save Item'}</span>
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Clear
            </button>
          </div>
        </form>

        <div className="lg:col-span-8 flex flex-col border border-[#9cb9d9] bg-white overflow-hidden">
          <div className="p-2 bg-[#e6eef8] border-b border-[#b8cce4] flex items-center gap-2 text-xs">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item name, purity stamp, metal..."
                className="w-full pl-7 pr-2 py-1 bg-white border border-[#8fb2d8]"
              />
            </div>
            <span className="text-[11px] font-semibold text-slate-600">{filtered.length} items</span>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead className="sticky top-0 bg-[#f1f6fc] border-b border-[#b8cce4]">
                <tr>
                  <th className="text-left px-2 py-1.5 border-r border-[#d4e1f0]">Item Name</th>
                  <th className="text-center px-2 py-1.5 border-r border-[#d4e1f0]">Metal · Stamp</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">Tunch+Wast</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">Net Stock (g)</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0] bg-[#fef08a] text-[#713f12]">
                    Fine Stock (g)
                  </th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">Dia (Ct)</th>
                  <th className="w-10 px-1 py-1.5 text-center">Del</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => selectForEdit(item)}
                    className={`border-b border-slate-100 hover:bg-[#edf5fc] cursor-pointer ${
                      editing?.id === item.id ? 'bg-[#dceaf7]' : ''
                    }`}
                  >
                    <td className="px-2 py-1.5 border-r border-slate-100 font-bold text-slate-900">
                      {item.name}
                      <div className="text-[10px] font-normal text-slate-500">
                        {item.category} · HSN {item.hsnCode}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-center font-medium">
                      {item.metal} · {item.defaultStamp || '—'}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                      {item.defaultTunch.toFixed(2)} + {item.defaultWastage.toFixed(2)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-semibold">
                      {fmtWt(item.currentNetWt)}
                    </td>
                    <td
                      className={`px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold ${
                        item.metal === 'Silver'
                          ? 'bg-[#faf5ff] text-[#4c1d95]'
                          : 'bg-[#fefce8] text-[#713f12]'
                      }`}
                    >
                      {fmtWt(item.currentFineWt)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                      {fmtCt(item.currentDiaCt)}
                    </td>
                    <td className="px-1 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
};

/* ============================================================================
 * 3. DAILY METAL BHAV (GOLD 24K/22K/18K, SILVER 999, DIAMOND) — Ctrl+F6
 * ============================================================================ */
export const MetalRatesModal: React.FC<{
  ownerId: string;
  rates: MetalRate[];
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}> = ({ ownerId, rates, onClose, onNotify }) => {
  const latest = rates[0] || null;
  const [date, setDate] = useState(todayIso());
  const [gold24k, setGold24k] = useState(String(latest?.gold24kPer10g || 88500));
  const [gold22k, setGold22k] = useState(String(latest?.gold22kPer10g || 81125));
  const [gold18k, setGold18k] = useState(String(latest?.gold18kPer10g || 66375));
  const [silver999, setSilver999] = useState(String(latest?.silver999PerKg || 98500));
  const [diamondCt, setDiamondCt] = useState(String(latest?.diamondPerCt || 45000));
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);

  const autoCalcPurities = (val24: string) => {
    setGold24k(val24);
    const n = Number(val24) || 0;
    if (n > 0) {
      setGold22k(String(round2(n * 0.9167)));
      setGold18k(String(round2(n * 0.75)));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveMetalRate(ownerId, {
        date,
        gold24kPer10g: Number(gold24k) || 1,
        gold22kPer10g: Number(gold22k) || 0,
        gold18kPer10g: Number(gold18k) || 0,
        silver999PerKg: Number(silver999) || 0,
        diamondPerCt: Number(diamondCt) || 0,
        remarks,
      });
      onNotify(`Daily Metal Bhav saved for ${fmtDateDDMMYYYY(date)}.`);
      setRemarks('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save metal rate', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame title="Daily Metal Bhav Updates (Ctrl+F6)" onClose={onClose} wide>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 h-[68vh]">
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-[#edf5fc] border border-[#9cb9d9] p-3.5 space-y-3 text-xs"
        >
          <div className="font-bold text-[#1f4478] border-b border-[#b8cce4] pb-1.5">
            Post New Daily Metal Bhav
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Effective Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5 font-num"
            />
          </div>

          <div className="bg-[#fef9c3] border border-[#ca8a04]/50 p-2.5 space-y-2">
            <div>
              <label className="block font-bold text-[#713f12] mb-0.5">
                Gold 24K (999 Fine) — ₹ per 10 Gram *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={gold24k}
                onChange={(e) => autoCalcPurities(e.target.value)}
                className="w-full border border-[#ca8a04] bg-white px-2 py-1.5 font-num text-right text-sm font-bold text-[#713f12]"
              />
              <div className="text-[10px] text-[#854d0e] font-num text-right mt-0.5">
                Per Gram: ₹{fmtCash((Number(gold24k) || 0) / 10)} / g
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-[#713f12] mb-0.5">Gold 22K (916) / 10g</label>
                <input
                  type="number"
                  step="0.01"
                  value={gold22k}
                  onChange={(e) => setGold22k(e.target.value)}
                  className="w-full border border-[#ca8a04]/60 bg-white px-2 py-1 font-num text-right font-semibold"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#713f12] mb-0.5">Gold 18K (750) / 10g</label>
                <input
                  type="number"
                  step="0.01"
                  value={gold18k}
                  onChange={(e) => setGold18k(e.target.value)}
                  className="w-full border border-[#ca8a04]/60 bg-white px-2 py-1 font-num text-right font-semibold"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="bg-[#faf5ff] border border-[#a855f7]/50 p-2">
              <label className="block font-bold text-[#4c1d95] mb-0.5">Silver 999 — ₹ / Kg</label>
              <input
                type="number"
                step="0.01"
                value={silver999}
                onChange={(e) => setSilver999(e.target.value)}
                className="w-full border border-[#a855f7]/60 bg-white px-2 py-1 font-num text-right font-bold text-[#4c1d95]"
              />
              <div className="text-[10px] text-[#6b21a8] font-num text-right mt-0.5">
                ₹{fmtCash((Number(silver999) || 0) / 1000)} / g
              </div>
            </div>

            <div className="bg-white border border-[#9cb9d9] p-2">
              <label className="block font-bold text-slate-800 mb-0.5">Default Diamond ₹ / Ct</label>
              <input
                type="number"
                step="1"
                value={diamondCt}
                onChange={(e) => setDiamondCt(e.target.value)}
                className="w-full border border-[#8fb2d8] bg-white px-2 py-1 font-num text-right font-bold"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Market Note / Remarks</label>
            <input
              type="text"
              maxLength={200}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Morning MCX / Sarafa Opening"
              className="w-full border border-[#8fb2d8] bg-white px-2 py-1.5"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 bg-[#25508c] hover:bg-[#1d4072] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{busy ? 'Updating Bhav...' : 'Save Today’s Metal Bhav'}</span>
          </button>
        </form>

        <div className="lg:col-span-7 border border-[#9cb9d9] bg-white flex flex-col overflow-hidden">
          <div className="px-3 py-2 bg-[#e6eef8] border-b border-[#b8cce4] font-bold text-xs text-[#1f4478]">
            Historical Bhav Register ({rates.length} updates)
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead className="sticky top-0 bg-[#f1f6fc] border-b border-[#b8cce4]">
                <tr>
                  <th className="text-left px-2 py-1.5 border-r border-[#d4e1f0]">Date</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0] bg-[#fef08a] text-[#713f12]">
                    24K / 10g
                  </th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">22K / 10g</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">18K / 10g</th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0] bg-[#f3e8ff] text-[#4c1d95]">
                    Silver / Kg
                  </th>
                  <th className="text-right px-2 py-1.5 border-r border-[#d4e1f0]">Dia / Ct</th>
                  <th className="w-8 text-center">Del</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((r, i) => (
                  <tr
                    key={r.id}
                    className={`border-b border-slate-100 ${i === 0 ? 'bg-[#edf5fc] font-semibold' : ''}`}
                  >
                    <td className="px-2 py-1.5 border-r border-slate-100 font-num">
                      {fmtDateDDMMYYYY(r.date)}
                      {i === 0 && <span className="ml-1.5 text-[9px] text-[#1d4ed8] font-sans font-bold">ACTIVE</span>}
                      {r.remarks && <div className="text-[10px] text-slate-500 font-sans truncate max-w-[140px]">{r.remarks}</div>}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#fefce8] text-[#713f12]">
                      ₹{fmtCash(r.gold24kPer10g)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                      ₹{fmtCash(r.gold22kPer10g)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                      ₹{fmtCash(r.gold18kPer10g)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#faf5ff] text-[#4c1d95]">
                      ₹{fmtCash(r.silver999PerKg)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                      ₹{fmtCash(r.diamondPerCt)}
                    </td>
                    <td className="text-center">
                      {rates.length > 1 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteMetalRate(r.id);
                            onNotify('Deleted rate entry.');
                          }}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
};

/* ============================================================================
 * 4. STAMP & AREA MASTER — Ctrl+F2
 * ============================================================================ */
export const StampsAreasModal: React.FC<{
  company: Company;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}> = ({ company, onClose, onNotify }) => {
  const [stamps, setStamps] = useState<string[]>(company.stamps);
  const [areas, setAreas] = useState<string[]>(company.areas);
  const [newStamp, setNewStamp] = useState('');
  const [newArea, setNewArea] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    setBusy(true);
    try {
      await updateCompanySettings(company, { stamps, areas });
      onNotify('Stamps and Areas updated.');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update settings', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame title="Stamp & Area Master (Ctrl+F2)" onClose={onClose}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="border border-[#9cb9d9] bg-[#edf5fc] p-3 space-y-2">
          <div className="font-bold text-[#1f4478]">Purity Stamps ({stamps.length}/30)</div>
          <div className="flex gap-1">
            <input
              type="text"
              value={newStamp}
              onChange={(e) => setNewStamp(e.target.value)}
              placeholder="e.g. 916, 84, 750"
              className="flex-1 border border-[#8fb2d8] bg-white px-2 py-1"
            />
            <button
              type="button"
              onClick={() => {
                const v = newStamp.trim();
                if (v && !stamps.includes(v) && stamps.length < 30) {
                  setStamps([...stamps, v]);
                  setNewStamp('');
                }
              }}
              className="px-2.5 bg-[#25508c] text-white font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="bg-white border border-[#b8cce4] max-h-56 overflow-auto divide-y divide-slate-100">
            {stamps.map((s) => (
              <div key={s} className="px-2.5 py-1.5 flex items-center justify-between font-num font-semibold">
                <span>{s}</span>
                <button
                  type="button"
                  onClick={() => setStamps(stamps.filter((x) => x !== s))}
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="border border-[#9cb9d9] bg-[#edf5fc] p-3 space-y-2">
          <div className="font-bold text-[#1f4478]">Market Areas ({areas.length}/50)</div>
          <div className="flex gap-1">
            <input
              type="text"
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              placeholder="e.g. Hathras, Agra, Delhi"
              className="flex-1 border border-[#8fb2d8] bg-white px-2 py-1"
            />
            <button
              type="button"
              onClick={() => {
                const v = newArea.trim();
                if (v && !areas.includes(v) && areas.length < 50) {
                  setAreas([...areas, v]);
                  setNewArea('');
                }
              }}
              className="px-2.5 bg-[#25508c] text-white font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="bg-white border border-[#b8cce4] max-h-56 overflow-auto divide-y divide-slate-100">
            {areas.map((a) => (
              <div key={a} className="px-2.5 py-1.5 flex items-center justify-between font-medium">
                <span>{a}</span>
                <button
                  type="button"
                  onClick={() => setAreas(areas.filter((x) => x !== a))}
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2 mt-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 border border-slate-300 bg-slate-100 text-xs font-semibold cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={handleSave}
          className="px-5 py-1.5 bg-[#25508c] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
        >
          {busy ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </ModalFrame>
  );
};

/* ============================================================================
 * 5. COMPANY PROFILE & VOUCHER PREFIX SETUP
 * ============================================================================ */
export const CompanySettingsModal: React.FC<{
  company: Company;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}> = ({ company, onClose, onNotify }) => {
  const [companyName, setCompanyName] = useState(company.companyName);
  const [address, setAddress] = useState(company.address);
  const [phone, setPhone] = useState(company.phone);
  const [gstin, setGstin] = useState(company.gstin);
  const [stateCode, setStateCode] = useState(company.stateCode);
  const [irPrefix, setIrPrefix] = useState(company.irPrefix);
  const [irNextNo, setIrNextNo] = useState(String(company.irNextNo));
  const [retailPrefix, setRetailPrefix] = useState(company.retailPrefix);
  const [retailNextNo, setRetailNextNo] = useState(String(company.retailNextNo));
  const [purPrefix, setPurPrefix] = useState(company.purPrefix);
  const [purNextNo, setPurNextNo] = useState(String(company.purNextNo));
  const [defaultGstPct, setDefaultGstPct] = useState(String(company.defaultGstPct));
  const [terms, setTerms] = useState(company.terms);
  const [busy, setBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateCompanySettings(company, {
        companyName,
        address,
        phone,
        gstin,
        stateCode,
        irPrefix,
        irNextNo: Number(irNextNo) || 1,
        retailPrefix,
        retailNextNo: Number(retailNextNo) || 1,
        purPrefix,
        purNextNo: Number(purNextNo) || 1,
        defaultGstPct: Number(defaultGstPct) || 3,
        terms,
      });
      onNotify('Company settings & voucher series saved.');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save company settings', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame title="Company Edit & Document Prefix / V.No Series Setup" onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Company / Firm Name *</label>
            <input
              type="text"
              required
              maxLength={120}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full border border-[#8fb2d8] px-2 py-1.5 font-bold"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Phone / Mobile</label>
            <input
              type="text"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full border border-[#8fb2d8] px-2 py-1.5 font-num"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Firm GSTIN</label>
            <input
              type="text"
              maxLength={20}
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              className="w-full border border-[#8fb2d8] px-2 py-1.5 font-num uppercase"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">State Code</label>
            <input
              type="text"
              maxLength={10}
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              className="w-full border border-[#8fb2d8] px-2 py-1.5 font-num"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-0.5">Default Retail GST %</label>
            <input
              type="number"
              step="0.5"
              value={defaultGstPct}
              onChange={(e) => setDefaultGstPct(e.target.value)}
              className="w-full border border-[#8fb2d8] px-2 py-1.5 font-num text-right"
            />
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-0.5">Shop Address</label>
          <input
            type="text"
            maxLength={300}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full border border-[#8fb2d8] px-2 py-1.5"
          />
        </div>

        <div className="border-t border-[#b8cce4] pt-2">
          <div className="font-bold text-[#1f4478] mb-2">Voucher Numbering Series</div>
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-[#edf5fc] p-2 border border-[#b8cce4]">
              <div className="font-semibold text-slate-700 mb-1">Issue &amp; Receipt</div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={irPrefix}
                  onChange={(e) => setIrPrefix(e.target.value)}
                  className="w-16 border border-[#8fb2d8] bg-white px-1.5 py-1 font-num"
                />
                <input
                  type="number"
                  value={irNextNo}
                  onChange={(e) => setIrNextNo(e.target.value)}
                  className="flex-1 min-w-0 border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
            </div>
            <div className="bg-[#edf5fc] p-2 border border-[#b8cce4]">
              <div className="font-semibold text-slate-700 mb-1">Retail GST Inv</div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={retailPrefix}
                  onChange={(e) => setRetailPrefix(e.target.value)}
                  className="w-16 border border-[#8fb2d8] bg-white px-1.5 py-1 font-num"
                />
                <input
                  type="number"
                  value={retailNextNo}
                  onChange={(e) => setRetailNextNo(e.target.value)}
                  className="flex-1 min-w-0 border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
            </div>
            <div className="bg-[#edf5fc] p-2 border border-[#b8cce4]">
              <div className="font-semibold text-slate-700 mb-1">Purchase / URD</div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={purPrefix}
                  onChange={(e) => setPurPrefix(e.target.value)}
                  className="w-16 border border-[#8fb2d8] bg-white px-1.5 py-1 font-num"
                />
                <input
                  type="number"
                  value={purNextNo}
                  onChange={(e) => setPurNextNo(e.target.value)}
                  className="flex-1 min-w-0 border border-[#8fb2d8] bg-white px-1.5 py-1 font-num text-right"
                />
              </div>
            </div>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-0.5">Invoice Terms &amp; Conditions</label>
          <textarea
            rows={2}
            maxLength={500}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            className="w-full border border-[#8fb2d8] px-2 py-1"
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 border border-slate-300 bg-slate-100 font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-1.5 bg-[#25508c] text-white font-bold cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Saving...' : 'Save Company Setup'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
};

/* Shared Modal Window Frame */
export const ModalFrame: React.FC<{
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}> = ({ title, onClose, wide = false, children }) => (
  <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px] z-50 flex items-center justify-center p-3 no-print">
    <div
      className={`bg-white border-2 border-[#15356b] rounded-xl shadow-2xl w-full flex flex-col max-h-[92vh] overflow-hidden ${
        wide ? 'max-w-6xl' : 'max-w-2xl'
      }`}
    >
      <div className="bg-gradient-to-r from-[#0e254c] via-[#173a75] to-[#1e4b94] text-white px-4 py-2.5 flex items-center justify-between shrink-0">
        <h2 className="text-xs sm:text-sm font-bold tracking-tight">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-blue-200 hover:text-white cursor-pointer p-0.5 rounded hover:bg-white/10"
          aria-label="Close modal"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-4 overflow-auto flex-1 bg-[#f8fbff]">{children}</div>
    </div>
  </div>
);
