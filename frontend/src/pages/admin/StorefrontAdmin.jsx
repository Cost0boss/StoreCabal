import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Pencil, Trash2, Eye, EyeOff, Save, Store, X, ExternalLink, ShieldCheck, Upload, Loader2 } from 'lucide-react';
import { api } from '../../services/api.js';
import { Button, Card, Confirm, Empty, ErrorBox, Field, Spinner, useAsync, useToast } from '../../components/ui.jsx';
import ImagePicker from '../../components/ImagePicker.jsx';
import { compressImage } from '../../utils/image.js';

const BLANK_MEDIA = { media_id: '', title: '', caption: '', tag: 'Credit', image_url: '', sort_order: 1, is_active: true };

export default function StorefrontAdmin({ onPreviewStorefront }) {
  const toast = useToast();
  const multiRef = useRef(null);
  const mediaReq = useAsync(() => api.mediaList(), []);
  const catalogReq = useAsync(() => api.publicCatalog(), []);

  const [form, setForm] = useState(BLANK_MEDIA);
  const [busyMedia, setBusyMedia] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const [dragMulti, setDragMulti] = useState(false);
  const [delTarget, setDelTarget] = useState(null);

  const [cfg, setCfg] = useState({
    shop_title: '', shop_subtitle: '', notice_text: '',
    contact_facebook: '', contact_line: '', contact_discord: ''
  });
  const [busyCfg, setBusyCfg] = useState(false);

  useEffect(() => {
    if (catalogReq.data?.settings) setCfg(catalogReq.data.settings);
  }, [catalogReq.data]);

  if (mediaReq.loading && !mediaReq.data) return <Spinner variant="split-cards" />;
  if (mediaReq.error) return <ErrorBox error={mediaReq.error} onRetry={mediaReq.reload} />;

  const mediaList = mediaReq.data || [];
  const isEdit = !!form.media_id;

  const resetForm = () => setForm({ ...BLANK_MEDIA, sort_order: mediaList.length + 1 });
  const editMedia = (m) => {
    setForm({
      media_id: m.media_id,
      title: m.title || '',
      caption: m.caption || '',
      tag: m.tag || 'Credit',
      image_url: m.image_url || '',
      sort_order: m.sort_order ?? 0,
      is_active: !!m.is_active
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleMultiFiles = async (fileList) => {
    const files = [...(fileList || [])].filter((f) => f.type?.startsWith('image/'));
    if (!files.length) { toast('กรุณาเลือกไฟล์รูปภาพ', 'err'); return; }
    setBusyMedia(true);
    let ok = 0;
    const baseOrder = mediaList.length;
    try {
      for (let i = 0; i < files.length; i++) {
        setBatchProgress(`กำลังอัปโหลดรูปเครดิต ${i + 1} / ${files.length}...`);
        const f = files[i];
        const compressed = await compressImage(f, { maxDim: 960, quality: 0.78 });
        const cleanTitle = f.name.replace(/\.[^.]+$/, '').slice(0, 80) || `เครดิตร้าน #${baseOrder + i + 1}`;
        await api.mediaUpsert({
          title: cleanTitle,
          caption: '',
          tag: 'Credit',
          image_url: compressed.dataUrl,
          sort_order: baseOrder + i + 1,
          is_active: true
        });
        ok++;
      }
      toast(`เพิ่มรูปเครดิต ${ok} รูปเรียบร้อยแล้ว`);
      mediaReq.reload();
    } catch (x) {
      toast(ok > 0 ? `เพิ่มแล้ว ${ok} รูป แต่หยุดที่รูปถัดไป: ${x.message}` : x.message, 'err');
      if (ok > 0) mediaReq.reload();
    } finally {
      setBusyMedia(false);
      setBatchProgress('');
      if (multiRef.current) multiRef.current.value = '';
    }
  };

  const saveMedia = async (e) => {
    e.preventDefault();
    if (!form.image_url) { toast('กรุณาอัปโหลดรูปหรือใส่ลิงก์รูปก่อน', 'err'); return; }
    setBusyMedia(true);
    try {
      await api.mediaUpsert({ ...form, media_id: form.media_id || undefined });
      toast(isEdit ? 'อัปเดตรูปเครดิตแล้ว' : 'เพิ่มรูปเครดิตแล้ว');
      setForm(BLANK_MEDIA);
      mediaReq.reload();
    } catch (x) { toast(x.message, 'err'); } finally { setBusyMedia(false); }
  };

  const toggleActive = async (m) => {
    try {
      await api.mediaUpsert({ ...m, is_active: !m.is_active });
      toast(m.is_active ? 'ซ่อนรูปจากหน้าร้านแล้ว' : 'แสดงรูปบนหน้าร้านแล้ว');
      mediaReq.reload();
    } catch (x) { toast(x.message, 'err'); }
  };

  const confirmDelete = async () => {
    if (!delTarget) return;
    setBusyMedia(true);
    try {
      await api.mediaDelete(delTarget.media_id);
      toast('ลบรูปเครดิตแล้ว');
      if (form.media_id === delTarget.media_id) setForm(BLANK_MEDIA);
      setDelTarget(null);
      mediaReq.reload();
    } catch (x) { toast(x.message, 'err'); } finally { setBusyMedia(false); }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    setBusyCfg(true);
    try {
      const updated = await api.storefrontSettingsSave(cfg);
      setCfg(updated);
      toast('บันทึกข้อมูลหน้าร้านแล้ว');
    } catch (x) { toast(x.message, 'err'); } finally { setBusyCfg(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100 flex items-center gap-2">
            <ShieldCheck size={20} className="text-emerald-300" />จัดการรูปเครดิตร้าน & ช่องทางติดต่อ
          </h1>
          <p className="text-xs text-slate-500">อัปโหลดสลิป รีวิวส่งของ หรือภาพเครดิตการซื้อขายให้ลูกค้าขาจรดูความน่าเชื่อถือบนหน้าร้าน</p>
        </div>
        {onPreviewStorefront && (
          <Button variant="gold" onClick={onPreviewStorefront} className="shrink-0">
            <ExternalLink size={15} />เปิดดูหน้าร้านลูกค้า
          </Button>
        )}
      </div>

      <div className="grid lg:grid-cols-[370px_1fr] gap-4 items-start">
        <div className="space-y-4">
          {/* Quick multi-upload Credit card */}
          <Card title="อัปโหลดรูปเครดิตด่วน (หลายรูปพร้อมกัน)">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragMulti(true); }}
              onDragLeave={() => setDragMulti(false)}
              onDrop={(e) => { e.preventDefault(); setDragMulti(false); handleMultiFiles(e.dataTransfer?.files); }}
              onClick={() => !busyMedia && multiRef.current?.click()}
              className={`cursor-pointer rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
                dragMulti
                  ? 'border-emerald-400 bg-emerald-500/15'
                  : 'border-ink-600 bg-ink-900/40 hover:border-gold-400/50 hover:bg-ink-800/70'
              }`}
            >
              <input
                ref={multiRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleMultiFiles(e.target.files)}
              />
              {batchProgress ? (
                <div className="flex items-center justify-center gap-2 text-xs text-gold-400">
                  <Loader2 size={16} className="animate-spin" />{batchProgress}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Upload size={22} className="mx-auto text-gold-400" />
                  <div className="text-xs font-semibold text-slate-200">คลิกเลือกรูป หรือลากรูปเครดิตมาวาง</div>
                  <div className="text-[11px] text-slate-500">เลือกได้หลายรูปพร้อมกัน ระบบย่อและบันทึกลงหน้าร้านทันที</div>
                </div>
              )}
            </div>
          </Card>

          {/* Upload / Edit Single Credit Form */}
          <Card
            title={isEdit ? 'แก้ไขรูปเครดิต' : 'เพิ่มรูปเครดิต (กำหนดหัวข้อเอง)'}
            action={isEdit && <button type="button" onClick={resetForm} className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"><X size={13} />ยกเลิก</button>}
          >
            <form onSubmit={saveMedia} className="space-y-3">
              <ImagePicker
                label="รูปเครดิต / รีวิว / สลิปส่งของ"
                value={form.image_url}
                onChange={(image_url) => setForm({ ...form, image_url })}
                maxDim={960}
                aspectClass="aspect-[4/3]"
                hint="รองรับทั้งรูปแนวตั้ง (แชท/สลิป) และแนวนอน (ส่งของในเกม)"
              />
              <Field label="หัวข้อเครดิต">
                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={120} placeholder="เช่น เครดิตส่งรถ RW3 +12" />
              </Field>
              <Field label="รายละเอียดเพิ่มเติม (ไม่บังคับ)">
                <textarea rows={2} value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} maxLength={240} placeholder="เช่น ปิดงานไวภายใน 5 นาที ขอบคุณลูกค้าครับ" />
              </Field>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="ป้ายกำกับ (Tag)">
                  <input value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} maxLength={40} placeholder="Credit" />
                </Field>
                <Field label="ลำดับการแสดง">
                  <input type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} />
                </Field>
              </div>
              <label className="flex items-center gap-2 !mb-0 cursor-pointer text-sm text-slate-300">
                <input type="checkbox" className="!w-4" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                แสดงบนหน้าร้านทันที
              </label>
              <div className="flex gap-2">
                {isEdit && <Button type="button" variant="ghost" onClick={resetForm} className="flex-1">ยกเลิก</Button>}
                <Button type="submit" variant={isEdit ? 'gold' : 'primary'} loading={busyMedia && !batchProgress} className="flex-1">
                  {isEdit ? <><Save size={16} />บันทึกการแก้ไข</> : <><ImagePlus size={16} />เพิ่มรูปเครดิต</>}
                </Button>
              </div>
            </form>
          </Card>
        </div>

        {/* Credit Gallery List */}
        <div className="space-y-4">
          <Card title={`รูปเครดิตร้านทั้งหมด (${mediaList.length})`} delay={1}>
            {!mediaList.length ? (
              <Empty>ยังไม่มีรูปเครดิต อัปโหลดทางซ้ายเพื่อแสดงบนหน้าร้านให้ลูกค้าเห็น</Empty>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {mediaList.map((m) => (
                  <div key={m.media_id} className={`rounded-xl border border-ink-600 bg-ink-900/50 overflow-hidden flex flex-col ${m.is_active ? '' : 'opacity-55'}`}>
                    <div className="relative aspect-[4/3] bg-ink-950 flex items-center justify-center">
                      <img src={m.image_url} alt={m.title} className="max-h-full max-w-full object-contain p-1" />
                      {m.tag && (
                        <span className="absolute top-2 left-2 rounded-full bg-ink-950/85 border border-emerald-500/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          {m.tag}
                        </span>
                      )}
                      <span className="absolute top-2 right-2 rounded-full bg-ink-950/85 border border-ink-600 px-2 py-0.5 text-[10px] text-slate-300 tabular-nums">
                        #{m.sort_order}
                      </span>
                    </div>
                    <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-slate-100 truncate">{m.title}</div>
                        {m.caption && <div className="text-xs text-slate-400 line-clamp-2 mt-0.5">{m.caption}</div>}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-ink-700/80">
                        <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => toggleActive(m)}>
                          {m.is_active ? <><Eye size={13} />แสดงอยู่</> : <><EyeOff size={13} />ซ่อนอยู่</>}
                        </Button>
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" className="!px-2.5 !py-1 text-xs" onClick={() => editMedia(m)}><Pencil size={13} />แก้ไข</Button>
                          <Button variant="danger" className="!px-2.5 !py-1 text-xs" onClick={() => setDelTarget(m)}><Trash2 size={13} /></Button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Storefront Contact Settings */}
          <Card title={<span className="flex items-center gap-2"><Store size={15} className="text-gold-400" />ชื่อร้าน & ช่องทางติดต่อหน้าร้าน</span>} delay={2}>
            <form onSubmit={saveSettings} className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="ชื่อร้าน (แสดงบนหน้าร้าน)">
                  <input value={cfg.shop_title} onChange={(e) => setCfg({ ...cfg, shop_title: e.target.value })} maxLength={120} />
                </Field>
                <Field label="คำโปรยใต้ชื่อร้าน">
                  <input value={cfg.shop_subtitle} onChange={(e) => setCfg({ ...cfg, shop_subtitle: e.target.value })} maxLength={200} />
                </Field>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="Facebook (ลิงก์หรือชื่อเพจ)">
                  <input value={cfg.contact_facebook} onChange={(e) => setCfg({ ...cfg, contact_facebook: e.target.value })} placeholder="https://fb.me/..." />
                </Field>
                <Field label="Line (ลิงก์หรือ Line ID)">
                  <input value={cfg.contact_line} onChange={(e) => setCfg({ ...cfg, contact_line: e.target.value })} placeholder="@cabalshop" />
                </Field>
                <Field label="Discord (ลิงก์หรือ Tag)">
                  <input value={cfg.contact_discord} onChange={(e) => setCfg({ ...cfg, contact_discord: e.target.value })} placeholder="https://discord.gg/..." />
                </Field>
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="gold" loading={busyCfg}><Save size={15} />บันทึกข้อมูลหน้าร้าน</Button>
              </div>
            </form>
          </Card>
        </div>
      </div>

      <Confirm
        open={!!delTarget}
        danger
        loading={busyMedia}
        title="ลบรูปเครดิต"
        confirmLabel="ลบรูป"
        onCancel={() => setDelTarget(null)}
        onConfirm={confirmDelete}
        body={delTarget && <>ต้องการลบรูป <b className="text-slate-200">{delTarget.title}</b> ออกจากหน้าร้านใช่ไหม?</>}
      />
    </div>
  );
}
