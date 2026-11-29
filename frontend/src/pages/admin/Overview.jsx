import { useEffect, useMemo, useState } from 'react';
import { Boxes, Lock, BadgeCheck, RefreshCw, PackagePlus, SlidersHorizontal, ListPlus, Undo2, Trash2, Tag } from 'lucide-react';
import { api } from '../../services/api.js';
import { Badge, Button, Card, Confirm, Empty, ErrorBox, Field, QtyInput, Spinner, Stat, useAsync, useToast } from '../../components/ui.jsx';
import { fmtGame, fmtNum, fmtPrice, fmtUnit } from '../../utils/format.js';
import { EX_OPTIONS, PLUS_OPTIONS, SLOT_OPTIONS, buildVariant } from '../../utils/variant.js';

const chip = (on) => `rounded-lg border px-2.5 py-1 text-xs transition active:scale-95 ${on
  ? 'border-arcane-400/70 bg-arcane-600/25 text-arcane-400 font-semibold'
  : 'border-ink-600 bg-ink-800 text-slate-300 hover:border-slate-500 hover:text-slate-100'}`;

export default function Overview() {
  const [tab, setTab] = useState('overview'); // 'overview' | 'manage'
  const overview = useAsync(() => api.adminOverview(), []);

  if (overview.loading && !overview.data) return <Spinner variant="overview" />;
  if (overview.error) return <ErrorBox error={overview.error} onRetry={overview.reload} />;

  const data = overview.data;
  const byServer = {};
  data.rows.forEach((r) => {
    const srv = fmtGame(r.server);
    (byServer[srv] ||= []).push(r);
  });
  const availByServer = {};
  Object.entries(data.available_by_server || {}).forEach(([k, v]) => {
    const srv = fmtGame(k);
    availByServer[srv] = (availByServer[srv] || 0) + v;
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-xl border border-ink-600 bg-ink-900/60 p-1">
          <button type="button" onClick={() => setTab('overview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${tab === 'overview' ? 'bg-arcane-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}>
            <Boxes size={14} />ภาพรวมสต็อก
          </button>
          <button type="button" onClick={() => setTab('manage')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${tab === 'manage' ? 'bg-gold-500 text-ink-950 shadow' : 'text-slate-400 hover:text-slate-200'}`}>
            <SlidersHorizontal size={14} />เพิ่ม / ปรับคลังให้ผู้ใช้
          </button>
        </div>

        <Button variant="ghost" onClick={overview.reload} loading={overview.loading}><RefreshCw size={14} />รีเฟรช</Button>
      </div>

      {tab === 'overview' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Stat label="รอขายในคิว" value={data.totals.AVAILABLE} delay={0} icon={Boxes} tone="text-emerald-300" />
            <Stat label="ติดจอง" value={data.totals.RESERVED} delay={1} icon={Lock} tone="text-amber-300" />
            <Stat label="ขายแล้ว" value={data.totals.SOLD} delay={2} icon={BadgeCheck} tone="text-arcane-400" />
          </div>
          {Object.entries(byServer).map(([server, rows], i) => (
            <Card key={server} delay={3 + i} title={`${server} · พร้อมขาย ${fmtNum(availByServer[server])} รายการ`}
              action={<Button variant="gold" className="!px-3 !py-1 text-xs" onClick={() => setTab('manage')}><PackagePlus size={14} />เพิ่ม/ปรับให้ผู้ใช้</Button>}>
              <div className="overflow-x-auto -mx-4">
                <table className="w-full min-w-[540px]">
                  <thead><tr><th className="th">ไอเทม</th><th className="th text-right">ในคลัง</th><th className="th text-right">รอขายในคิว</th><th className="th text-right">ติดจอง</th><th className="th text-right">ขายแล้ว</th><th className="th">ผู้ฝากขาย (รอขาย)</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.item_id} className={`tr-hover ${r.is_active ? '' : 'opacity-50'}`}>
                        <td className="td">{r.item_name}{r.has_custom_option && <span className="ml-2 text-[10px] text-gold-400 border border-gold-500/30 rounded px-1">OPTION</span>}</td>
                        <td className="td text-right text-sky-300">{fmtNum(r.STOCKED)} <span className="text-[11px] text-slate-500">{fmtUnit(r.unit)}</span></td>
                        <td className="td text-right font-bold text-emerald-300">{fmtNum(r.AVAILABLE)} <span className="text-[11px] font-normal text-slate-500">{fmtUnit(r.unit)}</span></td>
                        <td className="td text-right text-amber-300">{fmtNum(r.RESERVED)}</td>
                        <td className="td text-right text-arcane-400">{fmtNum(r.SOLD)}</td>
                        <td className="td text-xs text-slate-400">{Object.entries(r.suppliers).map(([n, c]) => `${n} (${c})`).join(', ') || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </>
      ) : (
        <ManageUserStock onChanged={overview.reload} />
      )}
    </>
  );
}

const ADJUST_META = {
  set_qty: { title: 'ปรับจำนวน / ราคาสต็อก', label: 'บันทึกการเปลี่ยนแปลง', danger: false },
  set_price: { title: 'ตั้งราคาขายของรายการนี้', label: 'บันทึกราคาใหม่', danger: false },
  enqueue: { title: 'นำของเข้าคิวขาย', label: 'เข้าคิวขาย', danger: false },
  unqueue: { title: 'นำออกจากคิวคืนคลัง', label: 'คืนเข้าคลัง', danger: false },
  withdraw: { title: 'ถอนสต็อกออก', label: 'ถอนออก', danger: true }
};

function ManageUserStock({ onChanged }) {
  const toast = useToast();
  const stockReq = useAsync(() => api.adminSupplierStock(), []);
  const itemsReq = useAsync(() => api.masterItems(true), []);

  const [supplierId, setSupplierId] = useState('');
  const [itemId, setItemId] = useState('');
  const [ex, setEx] = useState('');
  const [plus, setPlus] = useState('');
  const [slot, setSlot] = useState('');
  const [priceCost, setPriceCost] = useState('');
  const [qty, setQty] = useState(1);
  const [enqueue, setEnqueue] = useState(false);
  const [busyAdd, setBusyAdd] = useState(false);

  const [filterUser, setFilterUser] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [dlg, setDlg] = useState(null); // { group, action }
  const [dlgQty, setDlgQty] = useState(1);
  const [dlgPrice, setDlgPrice] = useState('');
  const [busyDlg, setBusyDlg] = useState(false);

  const users = stockReq.data?.users || [];
  const activeItems = useMemo(() => (itemsReq.data || []).filter((i) => i.is_active), [itemsReq.data]);

  useEffect(() => {
    if (!supplierId && users.length) {
      const firstSup = users.find((u) => u.role === 'supplier') || users[0];
      setSupplierId(firstSup.user_id);
    }
  }, [users, supplierId]);

  useEffect(() => {
    if (!itemId && activeItems.length) {
      const first = activeItems[0];
      setItemId(first.item_id);
      setPriceCost(first.base_price > 0 ? String(first.base_price) : '');
    }
  }, [activeItems, itemId]);

  const groups = useMemo(() => {
    return (stockReq.data?.groups || []).filter((g) => {
      if (filterUser !== 'ALL' && g.supplier_id !== filterUser) return false;
      if (filterStatus !== 'ALL' && g.status !== filterStatus) return false;
      return true;
    });
  }, [stockReq.data, filterUser, filterStatus]);

  if ((stockReq.loading && !stockReq.data) || (itemsReq.loading && !itemsReq.data)) return <Spinner variant="split-cards" />;
  if (stockReq.error) return <ErrorBox error={stockReq.error} onRetry={stockReq.reload} />;

  const selItem = activeItems.find((i) => i.item_id === itemId);
  const unit = fmtUnit(selItem?.unit);
  const note = selItem?.has_custom_option ? buildVariant(ex, plus, slot) : '';

  const onSelectItem = (nextId) => {
    setItemId(nextId);
    setEx('');
    setPlus('');
    setSlot('');
    const nextItem = activeItems.find((i) => i.item_id === nextId);
    setPriceCost(nextItem?.base_price > 0 ? String(nextItem.base_price) : '');
  };

  const addForUser = async (e) => {
    e.preventDefault();
    if (!supplierId || !itemId) return;
    setBusyAdd(true);
    try {
      await api.adminAddStock({
        supplier_id: supplierId,
        item_id: itemId,
        custom_note: note,
        price_cost: Number(priceCost) > 0 ? Number(priceCost) : 0,
        qty: Math.max(1, Math.floor(Number(qty)) || 1),
        enqueue
      });
      toast(`เพิ่ม ${selItem.item_name} ให้ผู้ใช้แล้ว`);
      setQty(1);
      setEx('');
      setPlus('');
      setSlot('');
      stockReq.reload();
      onChanged?.();
    } catch (x) {
      toast(x.message, 'err');
    } finally {
      setBusyAdd(false);
    }
  };

  const openAdjust = (group, action) => {
    setDlg({ group, action });
    setDlgQty(group.count);
    setDlgPrice(group.price_cost > 0 ? String(group.price_cost) : '');
  };

  const runAdjust = async () => {
    if (!dlg) return;
    setBusyDlg(true);
    try {
      const initialPriceStr = dlg.group.price_cost > 0 ? String(dlg.group.price_cost) : '';
      const nextPriceNum = Number(dlgPrice) > 0 ? Number(dlgPrice) : 0;
      const payload = {
        supplier_id: dlg.group.supplier_id,
        item_id: dlg.group.item_id,
        custom_note: dlg.group.custom_note,
        old_price_cost: dlg.group.price_cost,
        status: dlg.group.status,
        action: dlg.action,
        qty: Math.max(0, Math.floor(Number(dlgQty)) || 0)
      };
      if (dlg.action === 'set_price' || (dlg.action === 'set_qty' && dlgPrice !== initialPriceStr)) {
        payload.price_cost = nextPriceNum;
      }
      await api.adminAdjustStock(payload);
      toast(dlg.action === 'set_price' ? 'อัปเดตราคาเรียบร้อยแล้ว' : 'ปรับสต็อกเรียบร้อยแล้ว');
      setDlg(null);
      stockReq.reload();
      onChanged?.();
    } catch (x) {
      toast(x.message, 'err');
    } finally {
      setBusyDlg(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-[360px_1fr] gap-4 items-start">
      {/* Add stock for a user */}
      <Card title="เพิ่มของเข้าคลัง / เข้าคิวให้ผู้ใช้" delay={0}>
        <form onSubmit={addForUser} className="space-y-3.5">
          <Field label="เลือกผู้ใช้ / ร้านฝากขาย">
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
              {users.map((u) => (
                <option key={u.user_id} value={u.user_id}>{u.shop_name} ({u.username})</option>
              ))}
            </select>
          </Field>

          <Field label="เลือกไอเทม">
            <select value={itemId} onChange={(e) => onSelectItem(e.target.value)} required>
              {activeItems.map((i) => (
                <option key={i.item_id} value={i.item_id}>{i.item_name} ({fmtUnit(i.unit)})</option>
              ))}
            </select>
          </Field>

          {selItem?.has_custom_option && (
            <div className="space-y-2.5 rounded-xl border border-ink-600 bg-ink-900/40 p-3">
              <div>
                <div className="text-xs text-slate-400 mb-1">EX (ถ้ามี)</div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => setEx('')} className={chip(ex === '')}>ไม่มี</button>
                  {EX_OPTIONS.map((n) => (
                    <button key={n} type="button" onClick={() => setEx(String(n))} className={chip(ex === String(n))}>EX {n}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400 mb-1">ค่าบวก (ถ้ามี)</div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => setPlus('')} className={chip(plus === '')}>ไม่มี</button>
                  {PLUS_OPTIONS.map((n) => (
                    <button key={n} type="button" onClick={() => setPlus(String(n))} className={chip(plus === String(n))}>+{n}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400 mb-1">จำนวนรู (ถ้ามี)</div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => setSlot('')} className={chip(slot === '')}>ไม่มี</button>
                  {SLOT_OPTIONS.map((n) => (
                    <button key={n} type="button" onClick={() => setSlot(String(n))} className={chip(slot === String(n))}>{n} รู</button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <Field
            label={`ราคาต่อ ${unit} ของพ่อค้านี้ (บาท)`}
            hint={note ? `ตั้งราคาเฉพาะ "${note}" · 0 = ใช้ราคากลาง/สอบถาม` : 'ตั้งราคาเฉพาะพ่อค้านี้ · 0 = ใช้ราคากลาง/สอบถาม'}
          >
            <input
              type="number"
              min="0"
              step="any"
              placeholder={selItem?.base_price > 0 ? String(selItem.base_price) : '0'}
              value={priceCost}
              onChange={(e) => setPriceCost(e.target.value)}
            />
          </Field>

          <Field label={`จำนวน (${unit})`} hint="เพิ่มได้ครั้งละ 1 - 200 หน่วย">
            <QtyInput value={qty} onChange={setQty} max={200} showMax={false} />
          </Field>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-ink-600 bg-ink-900/50 p-1">
            <button type="button" onClick={() => setEnqueue(false)}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${!enqueue ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              เก็บเข้าคลัง
            </button>
            <button type="button" onClick={() => setEnqueue(true)}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${enqueue ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              เข้าคิวขายเลย
            </button>
          </div>

          <Button type="submit" variant="gold" loading={busyAdd} className="w-full" disabled={!supplierId || !itemId}>
            <PackagePlus size={16} />{enqueue ? `เพิ่มและเข้าคิว ${qty} ${unit}` : `เพิ่มเข้าคลัง ${qty} ${unit}`}
          </Button>
        </form>
      </Card>

      {/* Existing user stock groups */}
      <Card
        title={`สต็อกของผู้ใช้ทั้งหมด (${groups.length} รายการ)`}
        delay={1}
        action={<Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={stockReq.reload} loading={stockReq.loading}><RefreshCw size={13} />รีเฟรช</Button>}
      >
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <select value={filterUser} onChange={(e) => setFilterUser(e.target.value)} className="!w-auto text-xs !py-1.5">
            <option value="ALL">ผู้ใช้ทั้งหมด</option>
            {users.map((u) => <option key={u.user_id} value={u.user_id}>{u.shop_name}</option>)}
          </select>
          <div className="flex gap-1">
            {[['ALL', 'ทั้งหมด'], ['STOCKED', 'ในคลัง'], ['AVAILABLE', 'รอขายในคิว']].map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => setFilterStatus(k)}
                className={`px-2.5 py-1 rounded-full text-xs border transition ${filterStatus === k ? 'bg-arcane-600/25 border-arcane-400/50 text-arcane-400 font-semibold' : 'border-ink-600 text-slate-400 hover:text-slate-200'}`}>
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {!groups.length ? (
          <Empty>ไม่มีรายการในคลังหรือคิวตามตัวกรอง</Empty>
        ) : (
          <div className="space-y-2">
            {groups.map((g) => (
              <div key={g.key} className="rounded-xl border border-ink-600 bg-ink-900/45 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-100">{g.shop_name}</span>
                    <Badge status={g.status} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-slate-200 font-medium">{g.item_name}</span>
                    {g.custom_note && <span className="text-xs font-semibold text-gold-400">{g.custom_note}</span>}
                    <span className="rounded-md bg-ink-700 border border-ink-600 px-2 py-0.5 text-sm font-bold text-emerald-300 tabular-nums">
                      {fmtNum(g.count)} {fmtUnit(g.unit)}
                    </span>
                    {g.price_cost > 0 ? (
                      <span className="rounded-md bg-gold-500/15 border border-gold-500/35 px-2 py-0.5 text-xs font-bold text-gold-300 tabular-nums">
                        ฿{fmtPrice(g.price_cost)} / {fmtUnit(g.unit)}
                      </span>
                    ) : g.base_price > 0 ? (
                      <span className="rounded-md bg-ink-800 border border-ink-600 px-2 py-0.5 text-[11px] text-slate-400 tabular-nums">
                        ราคากลาง ฿{fmtPrice(g.base_price)}
                      </span>
                    ) : (
                      <span className="rounded-md bg-ink-800 border border-ink-600 px-2 py-0.5 text-[11px] text-slate-500">
                        ยังไม่ตั้งราคา
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => openAdjust(g, 'set_qty')}>
                    <SlidersHorizontal size={13} />ปรับจำนวน
                  </Button>
                  <Button variant="ghost" className="!px-2.5 !py-1 text-xs !text-gold-300 hover:!border-gold-500/50" onClick={() => openAdjust(g, 'set_price')}>
                    <Tag size={13} />ตั้งราคา
                  </Button>
                  {g.status === 'STOCKED' ? (
                    <Button variant="gold" className="!px-2.5 !py-1 text-xs" onClick={() => openAdjust(g, 'enqueue')}>
                      <ListPlus size={13} />เข้าคิว
                    </Button>
                  ) : (
                    <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => openAdjust(g, 'unqueue')}>
                      <Undo2 size={13} />คืนคลัง
                    </Button>
                  )}
                  <Button variant="danger" className="!px-2.5 !py-1 text-xs" onClick={() => openAdjust(g, 'withdraw')}>
                    <Trash2 size={13} />ถอน
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Confirm
        open={!!dlg}
        danger={dlg ? ADJUST_META[dlg.action].danger : false}
        loading={busyDlg}
        title={dlg ? ADJUST_META[dlg.action].title : ''}
        confirmLabel={dlg ? ADJUST_META[dlg.action].label : 'ยืนยัน'}
        onCancel={() => setDlg(null)}
        onConfirm={runAdjust}
        body={dlg && (
          <div className="space-y-3">
            <div>
              <div className="font-semibold text-slate-200">{dlg.group.shop_name}</div>
              <div className="text-xs text-slate-400">
                {dlg.group.item_name}{dlg.group.custom_note ? ` ${dlg.group.custom_note}` : ''} · ปัจจุบัน {dlg.group.count} {fmtUnit(dlg.group.unit)}
                {dlg.group.price_cost > 0 ? ` · ฿${fmtPrice(dlg.group.price_cost)}/${fmtUnit(dlg.group.unit)}` : ''}
              </div>
            </div>
            {dlg.action !== 'set_price' && (
              <div>
                <label>{dlg.action === 'set_qty' ? `จำนวนใหม่ที่ต้องการ (${fmtUnit(dlg.group.unit)})` : `จำนวน (${fmtUnit(dlg.group.unit)})`}</label>
                <QtyInput
                  value={dlgQty}
                  onChange={setDlgQty}
                  min={dlg.action === 'set_qty' ? 0 : 1}
                  max={dlg.action === 'set_qty' ? dlg.group.count + 200 : dlg.group.count}
                  showMax={dlg.action !== 'set_qty'}
                />
              </div>
            )}
            {(dlg.action === 'set_qty' || dlg.action === 'set_price') && (
              <div>
                <label>ราคาต่อ {fmtUnit(dlg.group.unit)} ของพ่อค้านี้ (บาท)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  autoFocus={dlg.action === 'set_price'}
                  placeholder={dlg.group.base_price > 0 ? `เว้นว่างหรือ 0 = ใช้ราคากลาง ฿${fmtPrice(dlg.group.base_price)}` : '0 = ยังไม่ตั้งราคา'}
                  value={dlgPrice}
                  onChange={(e) => setDlgPrice(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-slate-500">ใช้กับรายการนี้เท่านั้น (แยกตามร้าน รุ่น EX/+ และจำนวนรู)</p>
              </div>
            )}
          </div>
        )}
      />
    </div>
  );
}
