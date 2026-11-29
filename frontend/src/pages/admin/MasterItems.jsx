import { useState } from 'react';
import { Plus, Power, Pencil, Save, X, Trash2, Copy } from 'lucide-react';
import { api } from '../../services/api.js';
import { Button, Card, Confirm, ErrorBox, Field, Spinner, useAsync, useToast } from '../../components/ui.jsx';
import ImagePicker from '../../components/ImagePicker.jsx';
import ItemVisual from '../../components/ItemVisual.jsx';
import { CATEGORY_PRESETS, RANK_OPTIONS, RANK_STYLE, fmtPrice, fmtUnit } from '../../utils/format.js';

const blank = { item_id: '', item_name: '', category: '', unit: '', base_price: '', has_custom_option: false, image_url: '', description: '' };

export default function MasterItems() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => api.masterItems(true), []);
  const [form, setForm] = useState(blank);
  const [copiedFrom, setCopiedFrom] = useState(null);
  const [busy, setBusy] = useState(false);
  const [delTarget, setDelTarget] = useState(null);
  const [busyDel, setBusyDel] = useState(false);

  if (loading && !data) return <Spinner variant="split-table" />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const isEdit = !!form.item_id;
  const reset = () => {
    setForm(blank);
    setCopiedFrom(null);
  };

  const startEdit = (i) => {
    setCopiedFrom(null);
    setForm({
      item_id: i.item_id,
      item_name: i.item_name || '',
      category: i.category || '',
      unit: i.unit || '',
      base_price: i.base_price > 0 ? String(i.base_price) : '',
      has_custom_option: !!i.has_custom_option,
      image_url: i.image_url || '',
      description: i.description || ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const copyItem = (i) => {
    setCopiedFrom(i.item_name);
    setForm({
      item_id: '',
      item_name: `${i.item_name} (สำเนา)`,
      category: i.category || '',
      unit: i.unit || '',
      base_price: i.base_price > 0 ? String(i.base_price) : '',
      has_custom_option: !!i.has_custom_option,
      image_url: i.image_url || '',
      description: i.description || ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast(`คัดลอกข้อมูล "${i.item_name}" แล้ว สามารถแก้ไขชื่อและรายละเอียด แล้วกดเพิ่มไอเทมได้เลย`);
  };

  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      await api.itemUpsert({
        ...form,
        base_price: Number(form.base_price) > 0 ? Number(form.base_price) : 0,
        item_id: form.item_id || undefined
      });
      toast(isEdit ? 'อัปเดตไอเทมแล้ว' : copiedFrom ? 'เพิ่มไอเทมจากการคัดลอกเรียบร้อยแล้ว' : 'เพิ่มไอเทมแล้ว');
      reset();
      reload();
    } catch (x) { toast(x.message, 'err'); } finally { setBusy(false); }
  };

  const toggleVariants = async (i) => {
    try {
      await api.itemUpsert({ item_id: i.item_id, item_name: i.item_name, category: i.category, unit: i.unit, base_price: i.base_price, has_custom_option: !i.has_custom_option });
      toast(i.has_custom_option ? 'ปิดการแยกรุ่นแล้ว' : 'เปิดการแยกรุ่นแล้ว'); reload();
    } catch (x) { toast(x.message, 'err'); }
  };

  const toggle = async (it) => {
    try { await api.itemToggle(it.item_id, !it.is_active); reload(); } catch (x) { toast(x.message, 'err'); }
  };

  const confirmDelete = async () => {
    if (!delTarget) return;
    setBusyDel(true);
    try {
      await api.itemDelete(delTarget.item_id);
      toast(`ลบไอเทม "${delTarget.item_name}" แล้ว`);
      if (form.item_id === delTarget.item_id) reset();
      setDelTarget(null);
      reload();
    } catch (x) { toast(x.message, 'err'); } finally { setBusyDel(false); }
  };

  return (
    <div className="grid lg:grid-cols-[360px_1fr] gap-4 items-start">
      <Card
        title={copiedFrom ? `คัดลอกจาก: ${copiedFrom}` : isEdit ? 'แก้ไขไอเทม & รูปสินค้า' : 'เพิ่มไอเทมใหม่'}
        action={(isEdit || copiedFrom) && <button type="button" onClick={reset} className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"><X size={13} />ยกเลิก</button>}
      >
        <form onSubmit={save} className="space-y-3">
          <Field label="ชื่อไอเทม"><input value={form.item_name} onChange={(e) => setForm({ ...form, item_name: e.target.value })} required maxLength={100} /></Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="หมวดหมู่ / Rank">
              <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} maxLength={50} placeholder="Medium / High / Highest" />
            </Field>
            <Field label="หน่วยเรียก" hint="เช่น M, ใบ, คัน, ชิ้น"><input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} maxLength={30} placeholder="ชิ้น" /></Field>
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-slate-400">เลือก Rank / หมวดหมู่ด่วน</div>
            <div className="flex flex-wrap gap-1.5">
              {RANK_OPTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setForm({ ...form, category: r })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition active:scale-95 ${
                    form.category === r
                      ? `${RANK_STYLE[r]} ring-1 ring-current`
                      : 'border-ink-600 bg-ink-900/60 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {r}
                </button>
              ))}
              {CATEGORY_PRESETS.filter((c) => !RANK_OPTIONS.includes(c)).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm({ ...form, category: c })}
                  className={`rounded-lg border px-2.5 py-1 text-xs transition active:scale-95 ${
                    form.category === c
                      ? 'border-arcane-400/60 bg-arcane-600/20 text-arcane-400 font-semibold'
                      : 'border-ink-600 bg-ink-900/40 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <Field label="ราคาเบื้องต้น (บาท / หน่วย)" hint="เว้นว่างหรือใส่ 0 = แสดงเป็น ทักสอบถามราคา">
            <input type="number" min="0" step="0.01" inputMode="decimal" value={form.base_price} onChange={(e) => setForm({ ...form, base_price: e.target.value })} placeholder="เช่น 15 หรือ 3500" />
          </Field>
          <Field label="คำอธิบายสั้น (แสดงหน้าลูกค้า)">
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={300} placeholder="รายละเอียดจุดเด่นสินค้า (ไม่บังคับ)" />
          </Field>
          <ImagePicker
            label="รูปภาพสินค้า (แสดงหน้าลูกค้า)"
            value={form.image_url}
            onChange={(image_url) => setForm({ ...form, image_url })}
            maxDim={640}
          />
          <label className="flex items-center gap-2 !mb-0 cursor-pointer text-sm text-slate-300">
            <input type="checkbox" className="!w-4" checked={form.has_custom_option} onChange={(e) => setForm({ ...form, has_custom_option: e.target.checked })} />
            มีรุ่น/ออปชั่นเสริม (เช่น EX, +12, 1-3 รู) · ถ้าไม่มีไม่ต้องติ๊ก
          </label>
          <div className="flex gap-2">
            {(isEdit || copiedFrom) && <Button type="button" variant="ghost" onClick={reset} className="flex-1">ยกเลิก</Button>}
            <Button type="submit" variant={isEdit ? 'gold' : 'primary'} loading={busy} className="flex-1">
              {isEdit ? <><Save size={16} />บันทึกการแก้ไข</> : copiedFrom ? <><Plus size={16} />เพิ่มไอเทม (จากสำเนา)</> : <><Plus size={16} />เพิ่มไอเทม</>}
            </Button>
          </div>
        </form>
      </Card>

      <Card title={`ไอเทมทั้งหมด (${data.length})`}>
        <div className="overflow-x-auto -mx-4">
          <table className="w-full min-w-[760px]">
            <thead><tr><th className="th">ไอเทม</th><th className="th">หมวด</th><th className="th">หน่วย</th><th className="th text-right">ราคาเบื้องต้น</th><th className="th">ประเภท</th><th className="th" /></tr></thead>
            <tbody>
              {data.map((i) => (
                <tr key={i.item_id} className={`tr-hover ${i.is_active ? '' : 'opacity-50'} ${form.item_id === i.item_id ? 'bg-arcane-600/10' : ''}`}>
                  <td className="td">
                    <div className="flex items-center gap-3">
                      <ItemVisual src={i.image_url} name={i.item_name} category={i.category} size="sm" className="h-10 w-10 rounded-lg border border-ink-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-100 truncate">{i.item_name}</div>
                        {i.description && <div className="text-[11px] text-slate-500 truncate max-w-[220px]">{i.description}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="td">
                    {i.category ? (
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${RANK_STYLE[i.category] || 'border-ink-600 text-slate-400'}`}>
                        {i.category}
                      </span>
                    ) : <span className="text-slate-600">-</span>}
                  </td>
                  <td className="td text-xs text-slate-300 font-medium">{fmtUnit(i.unit)}</td>
                  <td className="td text-right text-xs font-semibold tabular-nums">
                    {Number(i.base_price) > 0 ? <span className="text-gold-400">฿{fmtPrice(i.base_price)}</span> : <span className="text-slate-500">สอบถาม</span>}
                  </td>
                  <td className="td text-xs whitespace-nowrap">
                    <button onClick={() => toggleVariants(i)} title="คลิกเพื่อสลับ" className={`rounded-full border px-2.5 py-0.5 whitespace-nowrap transition active:scale-95 ${i.has_custom_option ? 'border-gold-500/40 text-gold-400 bg-gold-500/10' : 'border-ink-600 text-slate-400 hover:text-slate-200'}`}>
                      {i.has_custom_option ? 'แยกรุ่น' : 'ทั่วไป'}
                    </button>
                  </td>
                  <td className="td text-right whitespace-nowrap space-x-1.5">
                    <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => copyItem(i)} title="คัดลอกข้อมูลไอเทมนี้"><Copy size={13} />คัดลอก</Button>
                    <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => startEdit(i)}><Pencil size={13} />แก้ไข / รูป</Button>
                    <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => toggle(i)}><Power size={13} />{i.is_active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}</Button>
                    <Button variant="danger" className="!px-2.5 !py-1 text-xs" onClick={() => setDelTarget(i)} title="ลบไอเทม"><Trash2 size={13} />ลบ</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Confirm
        open={!!delTarget}
        danger
        loading={busyDel}
        title="ลบไอเทม"
        confirmLabel="ยืนยันลบ"
        onCancel={() => setDelTarget(null)}
        onConfirm={confirmDelete}
        body={delTarget && <>ต้องการลบไอเทม <b className="text-slate-200">{delTarget.item_name}</b> ออกจากรายการใช่ไหม? *(จะลบไม่ได้หากยังมีสต็อกค้างอยู่ในคลัง/รอขาย/ติดจอง)*</>}
      />
    </div>
  );
}
