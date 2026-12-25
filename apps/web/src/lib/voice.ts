import type { Socket } from 'socket.io-client';
import { createAudioContext } from './compat';

/**
 * Real-time voice chat: a WebRTC mesh between the players in the room (max 4, so every phone talks to every other).
 * The game server only relays the signalling messages; audio goes directly between phones.
 * Free public STUN servers handle most networks; some strict mobile networks would need a TURN relay.
 */
const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

type Listener = (s: VoiceSnapshot) => void;
export interface VoiceSnapshot {
  joined: boolean;
  muted: boolean;
  /** user ids currently speaking (including me) */
  speaking: string[];
  /** user ids in the voice channel */
  peers: string[];
}

export class VoiceChat {
  private pcs = new Map<string, RTCPeerConnection>();
  private audios = new Map<string, HTMLAudioElement>();
  private analysers = new Map<string, AnalyserNode>();
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private raf = 0;
  private listeners = new Set<Listener>();
  private snap: VoiceSnapshot = { joined: false, muted: false, speaking: [], peers: [] };

  constructor(private socket: Socket, private me: string) {
    socket.on('voice:peers', this.onPeers);
    socket.on('voice:signal', this.onSignal);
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

  async join() {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') throw new Error('unsupported');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.ctx = createAudioContext();
    this.watch(this.me, this.stream);
    this.emit({ joined: true, muted: false });
    this.socket.emit('voice:join');
    this.loop();
  }

  leave() {
    this.socket.emit('voice:leave');
    for (const id of [...this.pcs.keys()]) this.drop(id);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    cancelAnimationFrame(this.raf);
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.analysers.clear();
    this.emit({ joined: false, speaking: [] });
  }

  setMuted(muted: boolean) {
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.emit({ muted });
  }

  destroy() {
    if (this.snap.joined) this.leave();
    this.socket.off('voice:peers', this.onPeers);
    this.socket.off('voice:signal', this.onSignal);
    this.listeners.clear();
  }

  private onPeers = (peers: string[]) => {
    this.emit({ peers });
    if (!this.snap.joined) return;
    for (const id of [...this.pcs.keys()]) if (!peers.includes(id)) this.drop(id);
    // the peer with the smaller id makes the offer, so two phones never call each other at once
    for (const id of peers) if (id !== this.me && !this.pcs.has(id) && this.me < id) void this.call(id);
  };

  private onSignal = async ({ from, data }: { from: string; data: any }) => {
    if (!this.snap.joined) return;
    let pc = this.pcs.get(from);
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        pc ??= this.connect(from);
        await pc.setRemoteDescription(data.sdp);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.socket.emit('voice:signal', { to: from, data: { sdp: pc.localDescription } });
      } else if (pc) {
        await pc.setRemoteDescription(data.sdp);
      }
    } else if (data.ice && pc) {
      await pc.addIceCandidate(data.ice).catch(() => {});
    }
  };

  private connect(id: string) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pcs.set(id, pc);
    this.stream?.getTracks().forEach((t) => pc.addTrack(t, this.stream!));
    pc.onicecandidate = (e) => e.candidate && this.socket.emit('voice:signal', { to: id, data: { ice: e.candidate } });
    pc.ontrack = (e) => {
      const audio = this.audios.get(id) ?? new Audio();
      audio.autoplay = true;
      // iPhone: play inline, never fullscreen
      audio.setAttribute('playsinline', '');
      audio.srcObject = e.streams[0];
      audio.play().catch(() => {});
      this.audios.set(id, audio);
      this.watch(id, e.streams[0]);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.drop(id);
    };
    return pc;
  }

  private async call(id: string) {
    const pc = this.connect(id);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.socket.emit('voice:signal', { to: id, data: { sdp: pc.localDescription } });
  }

  private drop(id: string) {
    this.pcs.get(id)?.close();
    this.pcs.delete(id);
    const a = this.audios.get(id);
    if (a) a.srcObject = null;
    this.audios.delete(id);
    this.analysers.delete(id);
  }

  /** Speaking detection with an analyser per stream. */
  private watch(id: string, stream: MediaStream) {
    if (!this.ctx) return;
    const src = this.ctx.createMediaStreamSource(stream);
    const an = this.ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    this.analysers.set(id, an);
  }

  private loop = () => {
    const buf = new Uint8Array(256);
    const speaking: string[] = [];
    for (const [id, an] of this.analysers) {
      if (id === this.me && this.snap.muted) continue;
      an.getByteFrequencyData(buf);
      const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
      if (avg > 18) speaking.push(id);
    }
    if (speaking.join() !== this.snap.speaking.join()) this.emit({ speaking });
    this.raf = requestAnimationFrame(this.loop);
  };
}
