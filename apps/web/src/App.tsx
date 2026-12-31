import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useSession } from './lib/session';
import { Button, ConfirmHost, Spinner, Toaster, toast } from './components/ui';
import { Login } from './pages/Login';
import { Home } from './pages/Home';
import { RoomPage } from './pages/Room';
import { AchievementToaster } from './components/Achievements';
import { WakingTips } from './components/WakingTips';
import { InviteBanner } from './components/Invites';
import { Solo } from './pages/Solo';
import { hardReload } from './lib/appUpdate';

// secondary pages load on demand so cheap phones get to the home screen faster (the PWA still precaches them)
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })));
const Leaderboard = lazy(() => import('./pages/Leaderboard').then((m) => ({ default: m.Leaderboard })));
const Friends = lazy(() => import('./pages/Friends').then((m) => ({ default: m.Friends })));
const AddFriendLink = lazy(() => import('./pages/Friends').then((m) => ({ default: m.AddFriendLink })));
const Tables = lazy(() => import('./pages/Tables').then((m) => ({ default: m.Tables })));
const Daily = lazy(() => import('./pages/Daily').then((m) => ({ default: m.Daily })));

function Splash({ text, onSolo }: { text?: string; onSolo?: () => void }) {
  const { t, unreachable } = useSession();
  if (unreachable) text = t('unreachable');
  return (
    <div className="splash">
      <img src="/pwa-192x192.png" alt="" className="splash-logo" />
      <h1 className="brand">Ramy Tounsi</h1>
      {text && <p className="splash-text">{text}</p>}
      {text && <WakingTips />}
      <Spinner />
      {/* the free server can take a minute to wake up (or there's no network): play on the phone meanwhile */}
      {unreachable && <Button variant="gold" icon="refresh" className="splash-solo" onClick={() => void hardReload()}>{t('retry')}</Button>}
      {text && onSolo && <Button variant="secondary" icon="robot" className="splash-solo" onClick={onSolo}>{t('playSoloWait')}</Button>}
    </div>
  );
}

/** Rating changes after a game against other people. */
function RatingToaster() {
  const { socket, t } = useSession();
  useEffect(() => {
    if (!socket) return;
    const onRating = ({ rating, delta }: { rating: number; delta: number }) =>
      toast(t('ratingChange', { n: rating, d: delta >= 0 ? `+${delta}` : delta }), 'ok');
    socket.on('rating', onRating);
    return () => {
      socket.off('rating', onRating);
    };
  }, [socket, t]);
  return null;
}

function JoinRedirect() {
  const { code } = useParams();
  return <Navigate to={`/room/${(code ?? '').toUpperCase()}`} replace />;
}

export function App() {
  const { user, loading, waking, online, t } = useSession();
  const location = useLocation();
  // solo game started before signing in / while the server sleeps: stays up until the player leaves it
  const [offlineSolo, setOfflineSolo] = useState(false);

  if (offlineSolo) return <><Solo onExit={() => setOfflineSolo(false)} /><Toaster /><ConfirmHost /></>;
  if (loading) return <Splash text={waking ? t('waking') : undefined} onSolo={() => setOfflineSolo(true)} />;
  if (!user) {
    // remember where the invite link pointed so we go there after login
    if (location.pathname !== '/') sessionStorage.setItem('ramy.after', location.pathname);
    return (
      <>
        <Login onSolo={() => setOfflineSolo(true)} />
        <Toaster />
        <ConfirmHost />
      </>
    );
  }

  return (
    <>
      {!online && <div className="offline-bar">{t('offline')}</div>}
      <Suspense fallback={<div className="splash"><Spinner /></div>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/friends" element={<Friends />} />
        <Route path="/friend/:code" element={<AddFriendLink />} />
        <Route path="/room/:code" element={<RoomPage />} />
        <Route path="/tables" element={<Tables />} />
        <Route path="/daily" element={<Daily />} />
        <Route path="/solo" element={<Solo />} />
        <Route path="/join/:code" element={<JoinRedirect />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      <InviteBanner />
      <AchievementToaster />
      <RatingToaster />
      <Toaster />
      <ConfirmHost />
    </>
  );
}
