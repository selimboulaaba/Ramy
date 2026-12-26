import type { Socket } from 'socket.io-client';
import { api } from './api';
import { createAudioContext } from './compat';

/**
 * Real-time voice chat: a WebRTC mesh between the players in the room (max 4, so every phone talks to every other).
 * The game server only relays the signalling messages; audio goes directly between phones, or through a TURN relay
 * (GET /api/voice/ice) when the networks can't reach each other directly (CGNAT / symmetric NAT on 4G).
 *
 * Reliability:
 * - per-peer signalling is serialized, remote ICE candidates are buffered until the remote description is set;
 * - "perfect negotiation": the peer with the smaller user id is impolite and opens the connection, the other one is
 *   polite (rolls back on glare), so every pair connects exactly once and renegotiation / ICE restarts are safe;
 * - every join gets a session id (`sid`) and every RTCPeerConnection a connection id (`cid`), so messages for a stale
 *   session or connection are ignored and a rejoining phone gets a fresh connection;
 * - recovery: ICE restart on `disconnected` (after a grace period) / `failed`, full re-creation when that doesn't work,
 *   a periodic sweep that re-dials missing peers, automatic voice re-join after a socket reconnect or server restart.
 */
const STUN: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
/** Opus target: plenty for speech, survives weak 4G */
const MAX_BITRATE = 32_000;
/** TURN credentials are short-lived (the server hands out ones valid for at least another hour) */
const ICE_CACHE_MS = 30 * 60_000;
/** a peer missing from the server's list is dropped only after this (a server restart briefly empties the list) */
const DROP_GRACE_MS = 4000;
const SWEEP_MS = 5000;
const TICK_MS = 100;

export type PeerState = 'connecting' | 'connected' | 'reconnecting' | 'failed';
/** my link to the voice channel: `reconnecting` while the game socket is down */
export type VoiceStatus = 'idle' | 'joining' | 'connected' | 'reconnecting';

type Listener = (s: VoiceSnapshot) => void;
export interface VoiceSnapshot {
  joined: boolean;
  muted: boolean;
  /** user ids currently speaking (including me) */
  speaking: string[];
  /** user ids in the voice channel */
  peers: string[];
  /** all incoming audio muted (my mic is muted too while deafened, like Discord) */
  deafened: boolean;
  status: VoiceStatus;
  /** WebRTC link state to each other person in voice */
  peerStates: Record<string, PeerState>;
  /** local playback volume per person, 0..1 (missing = 1) */
  volumes: Record<string, number>;
  /** people I muted for myself only */
  mutedPeers: string[];
  /** false on iPhone, where media element volume is read-only: only per-person mute is offered */
  volumeSupported: boolean;
}

export const initialVoiceSnapshot: VoiceSnapshot = {
  joined: false,
  muted: false,
  speaking: [],
  peers: [],
  deafened: false,
  status: 'idle',
  peerStates: {},
  volumes: {},
  mutedPeers: [],
  volumeSupported: true,
};

interface Signal {
  /** sender session */
  sid: string;
  /** recipient session this message is meant for (absent on a first contact) */
  to?: string;
  /** connection id (one per RTCPeerConnection, chosen by the impolite side) */
  cid?: string | null;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
  /** "here is the connection I have with you" — lets both sides detect and repair a stale connection */
  hello?: boolean;
  reply?: boolean;
}

interface Peer {
  id: string;
  cid: string;
  pc: RTCPeerConnection;
  polite: boolean;
  remoteSid: string | null;
  tracksAdded: boolean;
  pending: RTCIceCandidateInit[];
  chain: Promise<void>;
  state: PeerState;
  everConnected: boolean;
  attempts: number;
  timer?: ReturnType<typeof setTimeout>;
  badSince: number;
  createdAt: number;
  closed: boolean;
}

interface Meter {
  an: AnalyserNode;
  src: MediaStreamAudioSourceNode;
  level: number;
  lastLoud: number;
}

const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** iOS Safari ignores HTMLMediaElement.volume (read-only, always 1). */
function canSetVolume() {
  try {
    const a = document.createElement('audio');
    a.volume = 0.5;
    return a.volume === 0.5;
  } catch {
    return false;
  }
}

/**
 * Opus tuning on a REMOTE description: the fmtp parameters there tell my encoder what the other side wants
 * (in-band FEC against packet loss, DTX to save data in silences, mono, bitrate cap).
 */
function tuneOpus(sdp: string): string {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
  if (!m) return sdp;
  const pt = m[1];
  const want: Record<string, string> = { useinbandfec: '1', usedtx: '1', stereo: '0', maxaveragebitrate: String(MAX_BITRATE) };
  const fmtp = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  const merge = (params: string) => {
    const map = new Map<string, string>();
    for (const kv of params.split(';')) {
      const [k, v] = kv.trim().split('=');
      if (k) map.set(k, v ?? '');
    }
    for (const [k, v] of Object.entries(want)) map.set(k, v);
    return [...map].map(([k, v]) => `${k}=${v}`).join(';');
  };
  if (fmtp.test(sdp)) return sdp.replace(fmtp, (_, params: string) => `a=fmtp:${pt} ${merge(params)}`);
  return sdp.replace(new RegExp(`(a=rtpmap:${pt} [^\\r\\n]*\\r?\\n)`), `$1a=fmtp:${pt} ${merge('')}\r\n`);
}

export class VoiceChat {
  private peers = new Map<string, Peer>();
  private audios = new Map<string, HTMLAudioElement>();
  private meters = new Map<string, Meter>();
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private sink: GainNode | null = null;
  private box: HTMLDivElement | null = null;
  private tick: ReturnType<typeof setInterval> | undefined;
  private sweep: ReturnType<typeof setInterval> | undefined;
  private listeners = new Set<Listener>();
  private snap: VoiceSnapshot = { ...initialVoiceSnapshot, volumeSupported: canSetVolume() };
  private sid = '';
  private ice: { servers: RTCIceServer[]; at: number } | null = null;
  private lastRejoin = 0;
  private rejoinTimer: ReturnType<typeof setTimeout> | undefined;
  private gestureArmed = false;
  private joinSeq = 0;
  private destroyed = false;

  constructor(private socket: Socket, private me: string) {
    socket.on('voice:peers', this.onPeers);
    socket.on('voice:signal', this.onSignal);
    socket.on('connect', this.onConnect);
    socket.on('disconnect', this.onDisconnect);
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.snap);
    return () => this.listeners.delete(fn);
  }

  private emit(patch: Partial<VoiceSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((l) => l(this.snap));
  }

  // ------------------------------------------------------------------ public API

  async join() {
    if (this.snap.joined || this.snap.status === 'joining') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') throw new Error('unsupported');
    const seq = ++this.joinSeq;
    // inside the tap: create + resume the AudioContext now (iOS only allows it during a user gesture)
    this.ctx ??= createAudioContext();
    this.resumeAudio();
    this.emit({ status: 'joining' });
    let stream: MediaStream;
    try {
      [stream] = await Promise.all([this.getMic(), this.loadIce()]);
    } catch (e) {
      if (seq === this.joinSeq) this.emit({ status: 'idle' });
      if (!this.snap.joined) this.closeAudio();
      throw e;
    }
    if (seq !== this.joinSeq || this.destroyed) {
      // left (or the room closed) while the permission prompt was open
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    this.sid = rid();
    this.watchMicTrack();
    if (this.ctx) {
      this.sink = this.ctx.createGain();
      this.sink.gain.value = 0;
      this.sink.connect(this.ctx.destination);
      this.ctx.onstatechange = () => this.ctx?.state !== 'running' && this.resumeAudio();
    }
    this.meter(this.me, stream);
    this.emit({ joined: true, muted: false, deafened: false, status: this.socket.connected ? 'connected' : 'reconnecting', peerStates: {} });
    this.applyMic();
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onOnline);
    this.tick = setInterval(this.measure, TICK_MS);
    this.sweep = setInterval(this.onSweep, SWEEP_MS);
    this.sendJoin();
  }

  leave() {
    this.joinSeq++;
    const wasIn = this.snap.joined || this.snap.status === 'joining';
    if (wasIn && this.socket.connected) this.socket.emit('voice:leave');
    for (const id of [...this.peers.keys()]) this.drop(id);
    for (const t of this.dropTimers.values()) clearTimeout(t);
    this.dropTimers.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    clearInterval(this.tick);
    clearInterval(this.sweep);
    clearTimeout(this.rejoinTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onOnline);
    this.disarmGesture();
    for (const m of this.meters.values()) m.src.disconnect();
    this.meters.clear();
    this.closeAudio();
    this.box?.remove();
    this.box = null;
    this.emit({ joined: false, status: 'idle', speaking: [], peerStates: {}, deafened: false });
  }

  setMuted(muted: boolean) {
    this.emit({ muted });
    // unmuting while deafened undeafens too (Discord)
    if (!muted && this.snap.deafened) this.setDeafened(false);
    else this.applyMic();
  }

  setDeafened(deafened: boolean) {
    this.emit({ deafened });
    this.applyMic();
    this.applyPlayback();
  }

  setPeerVolume(id: string, v: number) {
    this.emit({ volumes: { ...this.snap.volumes, [id]: Math.min(1, Math.max(0, v)) } });
    this.applyPlayback();
  }

  setPeerMuted(id: string, muted: boolean) {
    const rest = this.snap.mutedPeers.filter((p) => p !== id);
    this.emit({ mutedPeers: muted ? [...rest, id] : rest });
    this.applyPlayback();
  }

  destroy() {
    this.destroyed = true;
    if (this.snap.joined || this.snap.status === 'joining') this.leave();
    this.socket.off('voice:peers', this.onPeers);
    this.socket.off('voice:signal', this.onSignal);
    this.socket.off('connect', this.onConnect);
    this.socket.off('disconnect', this.onDisconnect);
    this.listeners.clear();
  }

  // ------------------------------------------------------------------ media setup

  private async getMic() {
    const audio: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: { ideal: 1 },
      sampleRate: { ideal: 48000 },
    };
    try {
      return await navigator.mediaDevices.getUserMedia({ audio });
    } catch (e) {
      if ((e as Error).name === 'OverconstrainedError' || (e as Error).name === 'TypeError') {
        return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      }
      throw e;
    }
  }

  private async loadIce(): Promise<RTCIceServer[]> {
    if (this.ice && Date.now() - this.ice.at < ICE_CACHE_MS) return this.ice.servers;
    try {
      const r = await api<{ iceServers?: RTCIceServer[] }>('/api/voice/ice');
      if (Array.isArray(r.iceServers) && r.iceServers.length) {
        this.ice = { servers: r.iceServers, at: Date.now() };
        return r.iceServers;
      }
    } catch {
      /* offline / old server: STUN only */
    }
    return this.ice?.servers ?? STUN;
  }

  /** If the mic track dies (phone call, another app took the mic), grab a new one and swap it in everywhere. */
  private watchMicTrack() {
    const track = this.stream?.getAudioTracks()[0];
    if (track) track.onended = () => void this.reacquireMic();
  }

  private async reacquireMic() {
    if (!this.snap.joined) return;
    const seq = this.joinSeq;
    try {
      const stream = await this.getMic();
      if (seq !== this.joinSeq || !this.snap.joined) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = stream;
      this.watchMicTrack();
      const track = stream.getAudioTracks()[0];
      for (const p of this.peers.values()) {
        for (const s of p.pc.getSenders()) if (!s.track || s.track.kind === 'audio') await s.replaceTrack(track).catch(() => {});
      }
      this.meters.get(this.me)?.src.disconnect();
      this.meter(this.me, stream);
      this.applyMic();
    } catch {
      /* retried on the next visibility change */
    }
  }

  private applyMic() {
    const on = !this.snap.muted && !this.snap.deafened;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
  }

  private applyPlayback() {
    for (const [id, a] of this.audios) {
      a.muted = this.snap.deafened || this.snap.mutedPeers.includes(id);
      if (this.snap.volumeSupported) a.volume = this.snap.volumes[id] ?? 1;
    }
  }

  private resumeAudio() {
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') {
      ctx.resume().catch(() => {});
      // iOS: resume() only works during a user gesture; try again on the next tap
      setTimeout(() => this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed' && this.armGesture(), 300);
    }
  }

  private closeAudio() {
    for (const a of this.audios.values()) this.disposeAudio(a);
    this.audios.clear();
    if (this.ctx) this.ctx.onstatechange = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.sink = null;
  }

  private disposeAudio(a: HTMLAudioElement) {
    a.pause();
    a.srcObject = null;
    a.remove();
  }

  private play(a: HTMLAudioElement) {
    const p = a.play();
    // blocked by the autoplay policy: silently retry on the next tap
    p?.catch(() => this.armGesture());
  }

  private armGesture() {
    if (this.gestureArmed) return;
    this.gestureArmed = true;
    document.addEventListener('pointerdown', this.onGesture, true);
    document.addEventListener('keydown', this.onGesture, true);
  }

  private disarmGesture() {
    this.gestureArmed = false;
    document.removeEventListener('pointerdown', this.onGesture, true);
    document.removeEventListener('keydown', this.onGesture, true);
  }

  private onGesture = () => {
    this.disarmGesture();
    this.ctx?.resume().catch(() => {});
    for (const a of this.audios.values()) if (a.paused && a.srcObject) this.play(a);
  };

  /** Remote audio plays through a real <audio> element (needed for Chrome's echo cancellation and for WebAudio on remote streams). */
  private audioFor(id: string) {
    let a = this.audios.get(id);
    if (!a) {
      if (!this.box) {
        this.box = document.createElement('div');
        this.box.setAttribute('aria-hidden', 'true');
        this.box.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none';
        document.body.appendChild(this.box);
      }
      a = document.createElement('audio');
      a.autoplay = true;
      // iPhone: play inline, never fullscreen
      a.setAttribute('playsinline', '');
      (a as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      this.box.appendChild(a); // in the DOM: not garbage-collected mid-call
      this.audios.set(id, a);
    }
    return a;
  }

  // ------------------------------------------------------------------ speaking detection

  private meter(id: string, stream: MediaStream) {
    if (!this.ctx || !this.sink) return;
    try {
      const src = this.ctx.createMediaStreamSource(stream);
      const an = this.ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0;
      src.connect(an);
      an.connect(this.sink); // silent sink: keeps the graph pulled on every browser
      this.meters.get(id)?.src.disconnect();
      this.meters.set(id, { an, src, level: 0, lastLoud: 0 });
    } catch {
      /* no speaking indicator for this stream */
    }
  }

  private buf = new Float32Array(512);
  private bytes = new Uint8Array(512);

  /** Time-domain RMS, smoothed, with hysteresis and a hold time so the indicator doesn't flicker. */
  private measure = () => {
    const now = Date.now();
    const speaking: string[] = [];
    for (const [id, m] of this.meters) {
      let rms = 0;
      if (id === this.me ? !this.snap.muted && !this.snap.deafened : !this.snap.mutedPeers.includes(id)) {
        const n = m.an.fftSize;
        let sum = 0;
        if (typeof m.an.getFloatTimeDomainData === 'function') {
          m.an.getFloatTimeDomainData(this.buf);
          for (let i = 0; i < n; i++) sum += this.buf[i] * this.buf[i];
        } else {
          m.an.getByteTimeDomainData(this.bytes);
          for (let i = 0; i < n; i++) {
            const v = (this.bytes[i] - 128) / 128;
            sum += v * v;
          }
        }
        rms = Math.sqrt(sum / n);
      }
      m.level = rms > m.level ? m.level * 0.4 + rms * 0.6 : m.level * 0.75 + rms * 0.25;
      const was = this.snap.speaking.includes(id);
      if (m.level > (was ? 0.012 : 0.022)) m.lastLoud = now;
      if (now - m.lastLoud < 450) speaking.push(id);
    }
    if (speaking.join() !== this.snap.speaking.join()) this.emit({ speaking });
  };

  // ------------------------------------------------------------------ channel membership

  private sendJoin() {
    if (!this.snap.joined || !this.socket.connected) return;
    this.lastRejoin = Date.now();
    clearTimeout(this.rejoinTimer);
    const seq = this.joinSeq;
    this.socket.emit('voice:join', (r?: { error?: string; peers?: string[] }) => {
      if (seq !== this.joinSeq || !this.snap.joined) return;
      // NO_ROOM: room:join is not done yet after a reconnect; try again shortly
      if (r?.error) this.rejoinTimer = setTimeout(() => this.sendJoin(), 800);
      else this.sayHello();
    });
  }

  private onConnect = () => {
    if (!this.snap.joined) return;
    this.emit({ status: 'connected' });
    // let room:join (registered by the page on the same event) go first
    setTimeout(() => this.sendJoin(), 0);
  };

  private onDisconnect = () => {
    // audio keeps flowing peer to peer while the game socket reconnects
    if (this.snap.joined) this.emit({ status: 'reconnecting' });
  };

  private onPeers = (peers: string[]) => {
    if (!Array.isArray(peers)) return;
    this.emit({ peers });
    if (!this.snap.joined) return;
    // the server forgot me (socket dropped, server restarted…): join again by myself
    if (!peers.includes(this.me)) {
      if (Date.now() - this.lastRejoin > 1500) this.sendJoin();
      return;
    }
    for (const id of new Set([...this.peers.keys(), ...Object.keys(this.snap.peerStates)])) {
      if (!peers.includes(id) && !this.dropTimers.has(id)) {
        this.dropTimers.set(
          id,
          setTimeout(() => {
            this.dropTimers.delete(id);
            if (!this.snap.peers.includes(id)) this.drop(id);
          }, DROP_GRACE_MS),
        );
      }
    }
    for (const id of peers) {
      clearTimeout(this.dropTimers.get(id));
      this.dropTimers.delete(id);
      if (id !== this.me && !this.peers.has(id) && this.me < id) this.create(id, rid(), true);
    }
  };

  private dropTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Tell everyone in voice which connection I have with them (after joining or reconnecting). */
  private sayHello() {
    for (const id of this.snap.peers) if (id !== this.me) this.hello(id);
  }

  private hello(id: string, reply = false) {
    const p = this.peers.get(id);
    this.send(id, { hello: true, reply, cid: p?.cid ?? null }, p);
  }

  private onSweep = () => {
    if (!this.snap.joined || !this.socket.connected) return;
    if (this.ice && Date.now() - this.ice.at > ICE_CACHE_MS) void this.loadIce();
    if (!this.snap.peers.includes(this.me)) {
      this.sendJoin();
      return;
    }
    const now = Date.now();
    for (const id of this.snap.peers) {
      if (id === this.me) continue;
      const p = this.peers.get(id);
      if (this.me < id) {
        if (!p) this.create(id, rid(), true);
      } else if (!p || (p.state !== 'connected' && now - Math.max(p.createdAt, p.badSince) > 9000)) {
        // polite side: nudge the other phone to (re)dial me
        this.hello(id);
      }
    }
    if (this.stream?.getAudioTracks()[0]?.readyState === 'ended') void this.reacquireMic();
  };

  private onVisible = () => {
    if (document.visibilityState !== 'visible' || !this.snap.joined) return;
    this.resumeAudio();
    for (const a of this.audios.values()) if (a.paused && a.srcObject) this.play(a);
    if (this.stream?.getAudioTracks()[0]?.readyState === 'ended') void this.reacquireMic();
    this.onOnline();
  };

  /** network came back / app woke up: repair anything that isn't connected right away */
  private onOnline = () => {
    for (const p of this.peers.values()) if (p.state !== 'connected') this.schedule(p, 300, () => this.recover(p));
    if (this.socket.connected) this.onSweep();
  };

  // ------------------------------------------------------------------ peer connections

  private send(to: string, data: Omit<Signal, 'sid'>, p?: Peer) {
    if (!this.socket.connected) return;
    this.socket.emit('voice:signal', { to, data: { ...data, sid: this.sid, to: p?.remoteSid ?? undefined } satisfies Signal });
  }

  private create(id: string, cid: string, initiator: boolean): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.ice?.servers ?? STUN, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    const p: Peer = {
      id,
      cid,
      pc,
      polite: this.me > id,
      remoteSid: null,
      tracksAdded: false,
      pending: [],
      chain: Promise.resolve(),
      state: 'connecting',
      everConnected: false,
      attempts: 0,
      badSince: 0,
      createdAt: Date.now(),
      closed: false,
    };
    this.peers.set(id, p);
    // a replacement connection for someone we were already talking to shows as "reconnecting"
    const prev = this.snap.peerStates[id];
    p.everConnected = !!prev && prev !== 'connecting';
    this.setState(p, p.everConnected ? 'reconnecting' : 'connecting');
    pc.onicecandidate = (e) => this.send(id, { cid: p.cid, candidate: e.candidate ? e.candidate.toJSON() : null }, p);
    pc.onnegotiationneeded = () => this.enqueue(p, () => this.offer(p));
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      const a = this.audioFor(id);
      if (a.srcObject !== stream) a.srcObject = stream;
      this.applyPlayback();
      this.play(a);
      this.meter(id, stream);
    };
    pc.oniceconnectionstatechange = () => this.onLinkState(p);
    pc.onconnectionstatechange = () => this.onLinkState(p);
    // the impolite side opens the call; the polite side adds its mic after reading the offer (reuses that transceiver)
    if (initiator) this.addTracks(p);
    // never connected after a while: try to repair
    this.schedule(p, 15_000, () => this.recover(p));
    return p;
  }

  private addTracks(p: Peer) {
    if (p.tracksAdded || !this.stream) return;
    p.tracksAdded = true;
    for (const t of this.stream.getAudioTracks()) p.pc.addTrack(t, this.stream);
    this.preferOpus(p.pc);
  }

  private preferOpus(pc: RTCPeerConnection) {
    try {
      const caps = typeof RTCRtpReceiver !== 'undefined' && RTCRtpReceiver.getCapabilities?.('audio');
      if (!caps) return;
      const opus = caps.codecs.filter((c) => /opus/i.test(c.mimeType));
      if (!opus.length) return;
      const codecs = [...opus, ...caps.codecs.filter((c) => !/opus/i.test(c.mimeType))];
      for (const tr of pc.getTransceivers()) if (typeof tr.setCodecPreferences === 'function') tr.setCodecPreferences(codecs);
    } catch {
      /* keep browser defaults */
    }
  }

  private async tuneSender(p: Peer) {
    for (const s of p.pc.getSenders()) {
      if (s.track?.kind !== 'audio' || typeof s.getParameters !== 'function') continue;
      try {
        const params = s.getParameters();
        if (!params.encodings?.length) continue; // Safari before negotiation
        const enc = params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string };
        if (enc.maxBitrate === MAX_BITRATE) continue;
        enc.maxBitrate = MAX_BITRATE;
        enc.priority = 'high';
        enc.networkPriority = 'high';
        await s.setParameters(params);
      } catch {
        /* not supported: the SDP bitrate cap still applies */
      }
    }
  }

  /** Every signalling step for one peer runs in order (no interleaved setRemoteDescription / addIceCandidate). */
  private enqueue(p: Peer, step: () => Promise<void>) {
    p.chain = p.chain.then(() => (p.closed ? undefined : step())).catch((e) => console.warn('[voice]', p.id, e));
  }

  private async offer(p: Peer, iceRestart = false) {
    const pc = p.pc;
    if (pc.signalingState !== 'stable') return;
    const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    if (pc.signalingState !== 'stable' || p.closed) return;
    await pc.setLocalDescription(offer);
    this.send(p.id, { cid: p.cid, description: pc.localDescription!.toJSON() }, p);
  }

  private async onDescription(p: Peer, desc: RTCSessionDescriptionInit) {
    const pc = p.pc;
    const collision = desc.type === 'offer' && pc.signalingState !== 'stable';
    if (collision && !p.polite) return; // impolite: ignore their offer, they will answer mine
    if (desc.type === 'answer' && pc.signalingState !== 'have-local-offer') return; // stale answer
    if (collision) await pc.setLocalDescription({ type: 'rollback' });
    await pc.setRemoteDescription({ type: desc.type, sdp: tuneOpus(desc.sdp ?? '') });
    await this.flushCandidates(p);
    if (desc.type === 'offer') {
      this.addTracks(p);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.send(p.id, { cid: p.cid, description: pc.localDescription!.toJSON() }, p);
    }
    void this.tuneSender(p);
  }

  private async flushCandidates(p: Peer) {
    const list = p.pending.splice(0);
    for (const c of list) await p.pc.addIceCandidate(c).catch(() => {});
  }

  private onSignal = ({ from, data }: { from: string; data: Signal }) => {
    if (!this.snap.joined || !data || typeof from !== 'string' || from === this.me) return;
    if (data.to && data.to !== this.sid) return; // meant for my previous session
    let p = this.peers.get(from);
    // they re-joined (new session): their old connection is gone, start over
    if (p && p.remoteSid && data.sid !== p.remoteSid) {
      this.drop(from, true);
      p = undefined;
    }
    const impolite = this.me < from;

    if (data.hello) {
      if (p) p.remoteSid ??= data.sid;
      if (impolite) {
        if (!p) {
          p = this.create(from, rid(), true);
          p.remoteSid = data.sid;
        } else if (data.cid !== p.cid && p.pc.signalingState !== 'have-local-offer' && (p.pc.remoteDescription || Date.now() - p.createdAt > 10_000)) {
          // they don't have my connection (and no offer of mine is on its way): dial again
          this.drop(from, true);
          p = this.create(from, rid(), true);
          p.remoteSid = data.sid;
        }
      } else if (!p || data.cid !== p.cid) {
        if (p) this.drop(from, true);
        if (!data.reply) this.send(from, { hello: true, reply: true, cid: null }, { remoteSid: data.sid } as Peer);
      }
      return;
    }

    if (data.description?.type === 'offer' && (!p || p.cid !== data.cid)) {
      if (p) this.drop(from, true);
      p = this.create(from, String(data.cid ?? rid()), impolite);
    }
    if (!p || p.cid !== data.cid) return; // for a connection that no longer exists
    p.remoteSid ??= data.sid;
    const peer = p;
    if (data.description) {
      const desc = data.description;
      this.enqueue(peer, () => this.onDescription(peer, desc));
    } else if (data.candidate !== undefined) {
      const c = data.candidate;
      this.enqueue(peer, async () => {
        if (!c) return; // end of candidates
        if (!peer.pc.remoteDescription) peer.pending.push(c);
        else await peer.pc.addIceCandidate(c).catch(() => {});
      });
    }
  };

  private setState(p: Peer, state: PeerState) {
    p.state = state;
    if (this.snap.peerStates[p.id] !== state) this.emit({ peerStates: { ...this.snap.peerStates, [p.id]: state } });
  }

  private schedule(p: Peer, ms: number, fn: () => void) {
    clearTimeout(p.timer);
    p.timer = setTimeout(() => !p.closed && fn(), ms);
  }

  private onLinkState(p: Peer) {
    if (p.closed) return;
    const ice = p.pc.iceConnectionState;
    const conn = p.pc.connectionState as RTCPeerConnectionState | undefined;
    if (conn === 'failed' || ice === 'failed') {
      if (!p.badSince) p.badSince = Date.now();
      this.setState(p, p.attempts >= 4 ? 'failed' : 'reconnecting');
      this.schedule(p, p.polite ? 1500 : 200, () => this.recover(p));
    } else if (ice === 'connected' || ice === 'completed') {
      if (conn && conn !== 'connected' && conn !== 'new') return; // DTLS still in progress
      clearTimeout(p.timer);
      p.everConnected = true;
      p.attempts = 0;
      p.badSince = 0;
      this.setState(p, 'connected');
      void this.tuneSender(p);
    } else if (ice === 'disconnected') {
      if (!p.badSince) p.badSince = Date.now();
      this.setState(p, 'reconnecting');
      // often recovers by itself in a second or two (switching antennas); otherwise restart ICE
      this.schedule(p, p.polite ? 4000 : 2500, () => this.recover(p));
    } else if (ice === 'checking' || ice === 'new') {
      if (p.everConnected) this.setState(p, 'reconnecting');
    }
  }

  /** ICE restart first; if that doesn't bring the link back, a brand new connection. Keeps trying, with backoff. */
  private recover(p: Peer) {
    if (p.closed || !this.snap.joined || p.state === 'connected') return;
    if (!this.socket.connected) {
      this.schedule(p, 2000, () => this.recover(p));
      return;
    }
    p.attempts++;
    if (p.attempts >= 4) this.setState(p, 'failed');
    void this.loadIce(); // refresh TURN credentials in the background if they are getting old
    if (p.attempts <= 2 && p.pc.remoteDescription) {
      try {
        if (this.ice) p.pc.setConfiguration({ ...p.pc.getConfiguration(), iceServers: this.ice.servers });
      } catch {
        /* keep the current servers */
      }
      if (typeof p.pc.restartIce === 'function') p.pc.restartIce();
      else this.enqueue(p, () => this.offer(p, true));
      this.schedule(p, 9000, () => this.recover(p));
      return;
    }
    const backoff = Math.min(30_000, 4000 * 2 ** Math.max(0, p.attempts - 3));
    if (!p.polite) {
      const attempts = p.attempts;
      const remoteSid = p.remoteSid;
      this.drop(p.id, true);
      const fresh = this.create(p.id, rid(), true);
      fresh.attempts = attempts;
      fresh.remoteSid = remoteSid;
      fresh.badSince = Date.now();
      fresh.everConnected = true;
      this.setState(fresh, attempts >= 4 ? 'failed' : 'reconnecting');
      this.schedule(fresh, backoff, () => this.recover(fresh));
    } else {
      // ask the impolite side for a fresh connection
      this.send(p.id, { hello: true, reply: true, cid: null }, p);
      this.schedule(p, backoff, () => this.recover(p));
    }
  }

  private drop(id: string, keepState = false) {
    const p = this.peers.get(id);
    if (p) {
      p.closed = true;
      clearTimeout(p.timer);
      p.pc.onicecandidate = p.pc.ontrack = p.pc.onnegotiationneeded = null;
      p.pc.oniceconnectionstatechange = p.pc.onconnectionstatechange = null;
      p.pc.close();
      this.peers.delete(id);
    }
    if (keepState) return; // a replacement connection follows right away; keep its <audio> element
    const a = this.audios.get(id);
    if (a) this.disposeAudio(a);
    this.audios.delete(id);
    this.meters.get(id)?.src.disconnect();
    this.meters.delete(id);
    if (id in this.snap.peerStates) {
      const states = { ...this.snap.peerStates };
      delete states[id];
      this.emit({ peerStates: states });
    }
  }
}
