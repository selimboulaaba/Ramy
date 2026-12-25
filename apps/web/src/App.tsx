import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useSession } from './lib/session';
import { Toaster } from './components/ui';
import { Login } from './pages/Login';
import { Home } from './pages/Home';
import { Profile } from './pages/Profile';
import { Leaderboard } from './pages/Leaderboard';
import { RoomPage } from './pages/Room';
import { AchievementToaster } from './components/Achievements';
import { WakingTips } from './components/WakingTips';

function Splash({ text }: { text?: string }) {
  return (
    <div className="splash">
      <img src="/pwa-192x192.png" alt="" className="splash-logo" />
      <h1 className="brand">Ramy Tounsi</h1>
      {text && <p className="splash-text">{text}</p>}
      {text && <WakingTips />}
      <div className="dots">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function JoinRedirect() {
  const { code } = useParams();
  return <Navigate to={`/room/${(code ?? '').toUpperCase()}`} replace />;
}

export function App() {
  const { user, loading, waking, online, t } = useSession();
  const location = useLocation();

  if (loading) return <Splash text={waking ? t('waking') : undefined} />;
  if (!user) {
    // remember where the invite link pointed so we go there after login
    if (location.pathname !== '/') sessionStorage.setItem('ramy.after', location.pathname);
    return (
      <>
        <Login />
        <Toaster />
      </>
    );
  }

  return (
    <>
      {!online && <div className="offline-bar">{t('offline')}</div>}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/room/:code" element={<RoomPage />} />
        <Route path="/join/:code" element={<JoinRedirect />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AchievementToaster />
      <Toaster />
    </>
  );
}
