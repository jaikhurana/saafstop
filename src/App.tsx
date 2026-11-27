import { useEffect, useState } from 'react';
import AdminPage from './admin/AdminPage';
import DemoShell from './demo/DemoShell';

export default function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  if (location.pathname.startsWith('/admin') || hash === '#admin') return <AdminPage />;
  return <DemoShell />;
}
