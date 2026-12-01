import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, PackagePlus, ListPlus, ListOrdered, Boxes, Swords, ClipboardList, Database, Users, ScrollText, UserCircle, Store, Tags } from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Splash from './components/Splash.jsx';
import Login from './pages/Login.jsx';
import Storefront from './pages/Storefront.jsx';
import SupplierDashboard from './pages/supplier/Dashboard.jsx';
import AddStock from './pages/supplier/AddStock.jsx';
import Enqueue from './pages/supplier/Enqueue.jsx';
import MyStock from './pages/supplier/MyStock.jsx';
import Overview from './pages/admin/Overview.jsx';
import Fulfillment from './pages/admin/Fulfillment.jsx';
import Orders from './pages/admin/Orders.jsx';
import MasterItems from './pages/admin/MasterItems.jsx';
import StorefrontAdmin from './pages/admin/StorefrontAdmin.jsx';
import UsersAdmin from './pages/admin/UsersAdmin.jsx';
import Logs from './pages/admin/Logs.jsx';
import Account from './pages/Account.jsx';
import PriceBoard from './pages/PriceBoard.jsx';
import PricePublic from './pages/PricePublic.jsx';

// Supplier flow:  1 ลงสต็อก (เข้าคลัง)  →  2 ลงคิวขาย (เลือกจากคลัง)  →  3 คิวของฉัน (ติดตาม)
const SUPPLIER_TABS = [
  { key: 'dash', label: 'ภาพรวม', icon: LayoutDashboard, view: SupplierDashboard },
  { key: 'add', label: 'ลงสต็อก', icon: PackagePlus, view: AddStock, step: 1 },
  { key: 'enqueue', label: 'ลงคิวขาย', icon: ListPlus, view: Enqueue, step: 2 },
  { key: 'mine', label: 'คิวของฉัน', icon: ListOrdered, view: MyStock, step: 3 },
  { key: 'price', label: 'ราคาตลาด', icon: Tags, view: PriceBoard },
  { key: 'me', label: 'บัญชี', icon: UserCircle, view: Account }
];
const ADMIN_TABS = [
  { key: 'overview', label: 'สต็อกร้าน', icon: Boxes, view: Overview },
  { key: 'fifo', label: 'คิวขาย', icon: Swords, view: Fulfillment },
  { key: 'orders', label: 'ออเดอร์', icon: ClipboardList, view: Orders },
  { key: 'items', label: 'ไอเทม', icon: Database, view: MasterItems },
  { key: 'storefront', label: 'เครดิต/หน้าร้าน', icon: Store, view: StorefrontAdmin },
  { key: 'users', label: 'ผู้ใช้', icon: Users, view: UsersAdmin },
  { key: 'logs', label: 'Log', icon: ScrollText, view: Logs },
  { key: 'price', label: 'ราคาตลาด', icon: Tags, view: PriceBoard },
  { key: 'me', label: 'บัญชี', icon: UserCircle, view: Account }
];

function isLoginRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  const q = new URLSearchParams(window.location.search);
  return hash === 'login' || hash === 'admin' || q.has('login') || q.has('admin');
}

// Public price list: #/price/<32-hex share code> (no login needed)
function getPriceCode() {
  const m = window.location.hash.match(/^#\/?price\/([a-f0-9]{32})\/?$/i);
  return m ? m[1].toLowerCase() : '';
}

function clearLoginRoute() {
  if (!isLoginRoute()) return;
  const url = new URL(window.location.href);
  url.hash = '';
  url.searchParams.delete('login');
  url.searchParams.delete('admin');
  window.history.replaceState(null, '', url.pathname + url.search);
}

export default function App() {
  const { user, booting } = useAuth();
  const [tab, setTab] = useState(null);
  const [params, setParams] = useState(null); // e.g. { focus: 'I-4|ex 2 +12' } when jumping to a page with something pre-selected
  const [showLogin, setShowLogin] = useState(isLoginRoute);
  const [previewStore, setPreviewStore] = useState(false);
  const [priceCode, setPriceCode] = useState(getPriceCode);

  useEffect(() => {
    const syncRoute = () => { setShowLogin(isLoginRoute()); setPriceCode(getPriceCode()); };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  useEffect(() => {
    if (user) {
      clearLoginRoute();
      setShowLogin(false);
    } else {
      setPreviewStore(false);
    }
  }, [user]);

  const closeLogin = useCallback(() => {
    clearLoginRoute();
    setShowLogin(false);
  }, []);

  const goTo = useCallback((key, p = null) => { setTab(key); setParams(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }, []);

  if (priceCode) {
    const leave = () => { window.history.replaceState(null, '', window.location.pathname + window.location.search); setPriceCode(''); };
    return <PricePublic code={priceCode} onBack={user ? leave : null} />;
  }
  if (booting) return <Splash />;
  if (!user) {
    return showLogin
      ? <Login onBack={closeLogin} />
      : <Storefront />;
  }
  if (previewStore) {
    return <Storefront isLoggedIn onBackToPortal={() => setPreviewStore(false)} />;
  }

  const isAdmin = String(user.role || '').trim().toLowerCase() === 'admin';
  const tabs = isAdmin ? ADMIN_TABS : SUPPLIER_TABS;
  const current = tabs.find((t) => t.key === tab) || tabs[0];
  const View = current.view;
  // key={user_id} drops page state when another user logs in
  return (
    <Layout key={user.user_id} tabs={tabs} active={current.key} onChange={(k) => goTo(k)} onOpenStorefront={() => setPreviewStore(true)}>
      <View goTo={goTo} params={params} onPreviewStorefront={() => setPreviewStore(true)} />
    </Layout>
  );
}
