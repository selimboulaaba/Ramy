import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { TIPS } from '../lib/i18n';
import { CardBack } from './Card';

/** Shown while the free server wakes up: a dealing animation and rotating rule tips. */
export function WakingTips() {
  const { prefs } = useSession();
  const tips = TIPS[prefs.lang] ?? TIPS.en;
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((x) => (x + 1) % tips.length), 4200);
    return () => clearInterval(id);
  }, [tips.length]);
  return (
    <div className="waking">
      <div className="deal" aria-hidden>
        {[0, 1, 2, 3].map((k) => (
          <CardBack key={k} deck={(k % 2) as 0 | 1} prefs={prefs} className={`deal-card d${k}`} />
        ))}
      </div>
      <p className="tip" key={i}>
        {tips[i]}
      </p>
    </div>
  );
}
