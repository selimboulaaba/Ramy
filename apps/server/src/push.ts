import webpush from 'web-push';
import type { Db } from './db.js';

/**
 * Web Push ("your turn" notifications). VAPID keys come from env if set; otherwise they are generated once
 * and stored in the database so they survive restarts without any configuration.
 */
export class Push {
  publicKey = '';
  private ready = false;

  constructor(private db: Db) {}

  async init() {
    let pub = process.env.VAPID_PUBLIC_KEY;
    let priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) {
      const [row] = await this.db.query<{ value: { pub: string; priv: string } }>(`select value from ramy.kv where key = 'vapid'`);
      if (row) ({ pub, priv } = row.value);
      else {
        const keys = webpush.generateVAPIDKeys();
        pub = keys.publicKey;
        priv = keys.privateKey;
        await this.db.query(`insert into ramy.kv (key, value) values ('vapid', $1) on conflict do nothing`, [JSON.stringify({ pub, priv })]);
      }
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:ramy@example.com', pub!, priv!);
    this.publicKey = pub!;
    this.ready = true;
  }

  async subscribe(userId: string, sub: { endpoint?: string; keys?: Record<string, string> }) {
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('bad subscription');
    await this.db.query(
      `insert into ramy.push_subs (endpoint, user_id, data) values ($1, $2, $3)
       on conflict (endpoint) do update set user_id = excluded.user_id, data = excluded.data`,
      [sub.endpoint, userId, JSON.stringify(sub)],
    );
  }

  async unsubscribe(endpoint: string) {
    await this.db.query('delete from ramy.push_subs where endpoint = $1', [endpoint]);
  }

  async send(userId: string, payload: { title: string; body: string; url?: string; tag?: string }) {
    if (!this.ready) return;
    const subs = await this.db.query<{ endpoint: string; data: webpush.PushSubscription }>('select endpoint, data from ramy.push_subs where user_id = $1', [userId]);
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(s.data, JSON.stringify(payload), { TTL: 120, urgency: 'high', topic: payload.tag?.slice(0, 32) });
        } catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) await this.unsubscribe(s.endpoint);
          else console.error('[push] failed', e?.statusCode ?? e);
        }
      }),
    );
  }
}
