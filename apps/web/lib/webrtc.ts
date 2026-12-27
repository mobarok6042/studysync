/**
 * Peer-to-peer audio for a study room: a full mesh of RTCPeerConnections, one
 * per teammate in the call.
 *
 * Signalling (SDP + ICE) is relayed as Hocuspocus *stateless* messages over the
 * WebSocket the room already uses, so there is no second service to deploy. The
 * audio itself goes browser to browser and never reaches the server.
 *
 * Who offers is decided by comparing awareness client ids: the higher id always
 * makes the offer. That removes offer glare without the full perfect-negotiation
 * dance, because both sides agree on the roles before either one speaks.
 *
 * This class is deliberately framework-free; `lib/call.tsx` wraps it for React.
 */

export type CallSignal =
  | { ch: "call"; t: "offer" | "answer"; from: number; to: number; sdp: string }
  | { ch: "call"; t: "ice"; from: number; to: number; candidate: RTCIceCandidateInit };

/** Is the signal one of ours, and addressed to us? */
export function parseSignal(payload: string, me: number): CallSignal | null {
  let msg: unknown;
  try {
    msg = JSON.parse(payload);
  } catch {
    return null;
  }
  const s = msg as Partial<CallSignal>;
  if (!s || s.ch !== "call" || s.to !== me || typeof s.from !== "number") return null;
  if (s.t === "offer" || s.t === "answer") return typeof s.sdp === "string" ? (s as CallSignal) : null;
  if (s.t === "ice") return s.candidate ? (s as CallSignal) : null;
  return null;
}

export type CallPhase = "idle" | "joining" | "live";
/** How this leg of the mesh is doing, for the "connecting…" hint in the UI. */
export type PeerPhase = "connecting" | "live" | "failed";

export type RemotePeer = { clientId: number; stream: MediaStream; phase: PeerPhase };

export type CallSnapshot = {
  phase: CallPhase;
  muted: boolean;
  /** Set when the mic can't be used; shown to the user, then cleared on retry. */
  error: string | null;
  remotes: RemotePeer[];
  /** Client ids (ours included) whose mic is picking up speech right now. */
  speaking: ReadonlySet<number>;
};

/** How loud (RMS, 0–1) counts as speech, and how long the indicator lingers. */
const SPEAKING_RMS = 0.025;
const SPEAKING_HOLD_MS = 400;
/**
 * Grace period before tearing a peer connection down after its owner vanishes
 * from awareness. A WebSocket hiccup shouldn't drop audio that is still flowing.
 */
const PEER_GRACE_MS = 5000;

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: ["stun:stun.l.google.com:19302", "stun:global.stun.twilio.com:3478"] },
  ];
  // A TURN relay is only needed for networks that block peer-to-peer traffic
  // (strict corporate NATs, some mobile carriers). Optional, hence the env vars.
  const turn = process.env.NEXT_PUBLIC_TURN_URL;
  if (turn) {
    servers.push({
      urls: turn.split(",").map((u) => u.trim()).filter(Boolean),
      username: process.env.NEXT_PUBLIC_TURN_USERNAME,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    });
  }
  return servers;
}

type Leg = {
  pc: RTCPeerConnection;
  /** True when we are the side that makes offers (our client id is higher). */
  offerer: boolean;
  stream: MediaStream;
  phase: PeerPhase;
  makingOffer: boolean;
  /** ICE candidates that arrived before the remote description was set. */
  pending: RTCIceCandidateInit[];
  removeAt: ReturnType<typeof setTimeout> | null;
  meter: Meter | null;
};

type Meter = {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  buffer: Uint8Array<ArrayBuffer>;
  loudAt: number;
};

export class CallSession {
  private readonly me: number;
  private readonly send: (payload: string) => void;
  private readonly emit: () => void;

  private legs = new Map<number, Leg>();
  private local: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private localMeter: Meter | null = null;
  private frame = 0;
  private speaking = new Set<number>();

  private phase: CallPhase = "idle";
  private muted = false;
  private error: string | null = null;

  private snapshot: CallSnapshot = { phase: "idle", muted: false, error: null, remotes: [], speaking: new Set() };
  private dirty = true;
  private destroyed = false;

  constructor(opts: { clientId: number; send: (payload: string) => void; onChange: () => void }) {
    this.me = opts.clientId;
    this.send = opts.send;
    this.emit = opts.onChange;
  }

  /** Stable snapshot for `useSyncExternalStore`: a new object only after a change. */
  getSnapshot(): CallSnapshot {
    if (this.dirty) {
      this.snapshot = {
        phase: this.phase,
        muted: this.muted,
        error: this.error,
        remotes: [...this.legs.entries()]
          .map(([clientId, leg]) => ({ clientId, stream: leg.stream, phase: leg.phase }))
          .sort((a, b) => a.clientId - b.clientId),
        speaking: new Set(this.speaking),
      };
      this.dirty = false;
    }
    return this.snapshot;
  }

  private changed() {
    this.dirty = true;
    if (!this.destroyed) this.emit();
  }

  // ---------------------------------------------------------------- joining

  async join(): Promise<void> {
    if (this.phase !== "idle") return;
    this.phase = "joining";
    this.error = null;
    this.changed();
    try {
      this.local = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (err) {
      this.phase = "idle";
      this.error = micError(err);
      this.changed();
      return;
    }
    if (this.phase !== "joining") {
      // `leave()` was clicked while the permission prompt was open.
      this.stopLocal();
      return;
    }
    this.setMuted(this.muted, { quiet: true });
    this.phase = "live";
    this.startMetering();
    this.changed();
  }

  leave() {
    if (this.phase === "idle") return;
    this.phase = "idle";
    for (const clientId of [...this.legs.keys()]) this.closeLeg(clientId);
    this.stopMetering();
    this.stopLocal();
    this.changed();
  }

  setMuted(muted: boolean, opts?: { quiet?: boolean }) {
    this.muted = muted;
    // Keep the track in place and just stop sending samples: renegotiating on
    // every mute would be far slower, and the peer's audio element keeps playing.
    for (const track of this.local?.getAudioTracks() ?? []) track.enabled = !muted;
    if (muted && this.speaking.delete(this.me)) this.dirty = true;
    if (!opts?.quiet) this.changed();
  }

  dismissError() {
    if (this.error === null) return;
    this.error = null;
    this.changed();
  }

  /** A destroyed session is never reused; `lib/call.tsx` builds a fresh one. */
  get isDestroyed() {
    return this.destroyed;
  }

  destroy() {
    this.leave();
    this.destroyed = true;
    void this.audio?.close();
    this.audio = null;
  }

  private stopLocal() {
    for (const track of this.local?.getTracks() ?? []) track.stop();
    this.local = null;
  }

  // ------------------------------------------------------------------- mesh

  /**
   * Reconcile the mesh with the teammates awareness says are in the call.
   * Called whenever that list changes.
   */
  syncPeers(ids: number[]) {
    if (this.phase !== "live") return;
    const wanted = new Set(ids.filter((id) => id !== this.me));
    for (const id of wanted) {
      const leg = this.legs.get(id);
      if (!leg) this.openLeg(id);
      else if (leg.removeAt) {
        // They came back inside the grace period: keep the connection.
        clearTimeout(leg.removeAt);
        leg.removeAt = null;
      }
    }
    for (const [id, leg] of this.legs) {
      if (wanted.has(id) || leg.removeAt) continue;
      leg.removeAt = setTimeout(() => this.closeLeg(id), PEER_GRACE_MS);
    }
  }

  private openLeg(clientId: number): Leg {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const leg: Leg = {
      pc,
      offerer: this.me > clientId,
      stream: new MediaStream(),
      phase: "connecting",
      makingOffer: false,
      pending: [],
      removeAt: null,
      meter: null,
    };
    this.legs.set(clientId, leg);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) this.signal({ ch: "call", t: "ice", from: this.me, to: clientId, candidate: candidate.toJSON() });
    };

    pc.ontrack = ({ track }) => {
      leg.stream.addTrack(track);
      this.attachMeter(leg);
      this.changed();
    };

    pc.onconnectionstatechange = () => {
      const phase: PeerPhase =
        pc.connectionState === "connected" ? "live"
        : pc.connectionState === "failed" ? "failed"
        : "connecting";
      if (phase !== leg.phase) {
        leg.phase = phase;
        this.changed();
      }
      // One side restarts ICE so the two don't fight over it.
      if (pc.connectionState === "failed" && leg.offerer) pc.restartIce();
    };

    if (leg.offerer) {
      // Adding tracks fires `negotiationneeded`, which makes the offer. Doing it
      // through the event also covers a later renegotiation (e.g. a mic change).
      pc.onnegotiationneeded = () => void this.makeOffer(clientId, leg);
    }
    for (const track of this.local?.getTracks() ?? []) pc.addTrack(track, this.local!);

    this.changed();
    return leg;
  }

  private closeLeg(clientId: number) {
    const leg = this.legs.get(clientId);
    if (!leg) return;
    if (leg.removeAt) clearTimeout(leg.removeAt);
    leg.pc.onicecandidate = null;
    leg.pc.ontrack = null;
    leg.pc.onnegotiationneeded = null;
    leg.pc.onconnectionstatechange = null;
    leg.pc.close();
    leg.meter?.source.disconnect();
    this.legs.delete(clientId);
    this.speaking.delete(clientId);
    this.changed();
  }

  private signal(msg: CallSignal) {
    this.send(JSON.stringify(msg));
  }

  private async makeOffer(clientId: number, leg: Leg) {
    if (leg.makingOffer) return;
    leg.makingOffer = true;
    try {
      await leg.pc.setLocalDescription();
      const sdp = leg.pc.localDescription?.sdp;
      if (sdp) this.signal({ ch: "call", t: "offer", from: this.me, to: clientId, sdp });
    } catch {
      // A failed offer leaves the connection in "connecting"; ICE restart or the
      // peer leaving and rejoining recovers it. Nothing useful to show the user.
    } finally {
      leg.makingOffer = false;
    }
  }

  /** Handle one relayed signal addressed to us. */
  async receive(signal: CallSignal) {
    if (this.phase !== "live") return;
    const from = signal.from;
    // An offer can arrive before awareness tells us they joined, so the leg may
    // not exist yet. Never open one for a peer we are the offerer for: that side
    // starts with `negotiationneeded` instead.
    let leg = this.legs.get(from);
    if (!leg) {
      if (signal.t !== "offer" || this.me > from) return;
      leg = this.openLeg(from);
    }

    try {
      if (signal.t === "ice") {
        if (leg.pc.remoteDescription) await leg.pc.addIceCandidate(signal.candidate);
        else leg.pending.push(signal.candidate);
        return;
      }

      await leg.pc.setRemoteDescription({ type: signal.t, sdp: signal.sdp });
      for (const candidate of leg.pending.splice(0)) {
        await leg.pc.addIceCandidate(candidate).catch(() => {});
      }
      if (signal.t === "offer") {
        await leg.pc.setLocalDescription();
        const sdp = leg.pc.localDescription?.sdp;
        if (sdp) this.signal({ ch: "call", t: "answer", from: this.me, to: from, sdp });
      }
    } catch {
      // Ignore signals that no longer apply (peer left, or state moved on).
    }
  }

  // --------------------------------------------------------- who's speaking

  /**
   * Who is talking is measured locally from the audio we already have — ours
   * from the mic, everyone else's from their incoming track — so it costs no
   * extra network traffic.
   */
  private startMetering() {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor || !this.local) return;
    // Created on the click that joined the call, so it starts unsuspended.
    this.audio ??= new Ctor();
    void this.audio.resume();
    this.localMeter = meterFor(this.audio, this.local);
    for (const leg of this.legs.values()) this.attachMeter(leg);

    const tick = () => {
      this.frame = requestAnimationFrame(tick);
      const now = performance.now();
      let changed = false;
      const apply = (id: number, meter: Meter | null) => {
        if (!meter) return;
        if (rms(meter) > SPEAKING_RMS) meter.loudAt = now;
        const loud = now - meter.loudAt < SPEAKING_HOLD_MS;
        if (loud === this.speaking.has(id)) return;
        if (loud) this.speaking.add(id);
        else this.speaking.delete(id);
        changed = true;
      };
      apply(this.me, this.muted ? null : this.localMeter);
      for (const [clientId, leg] of this.legs) apply(clientId, leg.meter);
      if (changed) this.changed();
    };
    this.frame = requestAnimationFrame(tick);
  }

  private stopMetering() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.localMeter?.source.disconnect();
    this.localMeter = null;
    if (this.speaking.size) {
      this.speaking.clear();
      this.dirty = true;
    }
  }

  private attachMeter(leg: Leg) {
    if (leg.meter || !this.audio || !leg.stream.getAudioTracks().length) return;
    leg.meter = meterFor(this.audio, leg.stream);
  }
}

function meterFor(ctx: AudioContext, stream: MediaStream): Meter {
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  // Read-only: not connected to the destination, so this adds no playback.
  source.connect(analyser);
  return { source, analyser, buffer: new Uint8Array(new ArrayBuffer(analyser.fftSize)), loudAt: 0 };
}

function rms({ analyser, buffer }: Meter): number {
  analyser.getByteTimeDomainData(buffer);
  let sum = 0;
  for (const sample of buffer) {
    const v = (sample - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / buffer.length);
}

function micError(err: unknown): string {
  const name = (err as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone blocked. Allow mic access for this site, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found.";
  if (name === "NotReadableError") return "Your microphone is in use by another app.";
  return "Couldn't start the microphone.";
}
