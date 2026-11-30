export const GEMINI_LIVE_INPUT_SAMPLE_RATE = 16_000;
export const GEMINI_LIVE_OUTPUT_SAMPLE_RATE = 24_000;
export const GEMINI_LIVE_CONNECT_TIMEOUT_MS = 12_000;
export const GEMINI_LIVE_MAX_SESSION_SECONDS = 120;

export type GeminiLiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'stopping';

export interface ParsedLiveServerEvent {
  setupComplete: boolean;
  inputTranscriptDelta: string;
  outputTranscriptDelta: string;
  audioChunksBase64: string[];
  interrupted: boolean;
  turnComplete: boolean;
}

export function buildGeminiLiveConstrainedWsUrl(baseWsUrl: string, token: string): string {
  const cleanBase = baseWsUrl.trim();
  const cleanToken = token.trim();
  if (!cleanBase || !cleanToken) {
    throw new Error('Live session URL or ephemeral token is missing.');
  }
  const separator = cleanBase.includes('?') ? '&' : '?';
  return `${cleanBase}${separator}access_token=${encodeURIComponent(cleanToken)}`;
}

export function resampleFloat32ToPcm16(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = GEMINI_LIVE_INPUT_SAMPLE_RATE
): Int16Array {
  if (samples.length === 0) return new Int16Array(0);
  if (sourceSampleRate <= 0 || sourceSampleRate === targetSampleRate) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
      out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
    return out;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(idx0 + 1, samples.length - 1);
    const frac = srcPos - idx0;
    const s0 = samples[idx0] ?? 0;
    const s1 = samples[idx1] ?? s0;
    const val = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = val < 0 ? Math.round(val * 32768) : Math.round(val * 32767);
  }
  return out;
}

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToInt16(base64: string): Int16Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    const aligned = buf.byteLength - (buf.byteLength % 2);
    const out = new Int16Array(aligned / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = buf.readInt16LE(i * 2);
    }
    return out;
  }
  const binary = atob(base64);
  const sampleCount = Math.floor(binary.length / 2);
  const out = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const lo = binary.charCodeAt(i * 2) & 0xff;
    const hi = binary.charCodeAt(i * 2 + 1) & 0xff;
    const raw = lo | (hi << 8);
    out[i] = raw >= 0x8000 ? raw - 0x10000 : raw;
  }
  return out;
}

export function parseGeminiLiveServerMessage(rawJson: string): ParsedLiveServerEvent {
  const result: ParsedLiveServerEvent = {
    setupComplete: false,
    inputTranscriptDelta: '',
    outputTranscriptDelta: '',
    audioChunksBase64: [],
    interrupted: false,
    turnComplete: false,
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return result;
  }
  if (!parsed || typeof parsed !== 'object') return result;

  const msg = parsed as Record<string, unknown>;
  if (msg['setupComplete'] !== undefined) {
    result.setupComplete = true;
  }

  const sc = msg['serverContent'];
  if (!sc || typeof sc !== 'object') {
    return result;
  }
  const content = sc as Record<string, unknown>;

  const inTr = content['inputTranscription'] as { text?: unknown } | undefined;
  if (inTr && typeof inTr.text === 'string') {
    result.inputTranscriptDelta = inTr.text;
  }
  const outTr = content['outputTranscription'] as { text?: unknown } | undefined;
  if (outTr && typeof outTr.text === 'string') {
    result.outputTranscriptDelta = outTr.text;
  }

  if (content['interrupted'] === true) {
    result.interrupted = true;
  }
  if (content['turnComplete'] === true) {
    result.turnComplete = true;
  }

  const modelTurn = content['modelTurn'] as { parts?: unknown } | undefined;
  if (modelTurn && Array.isArray(modelTurn.parts)) {
    for (const part of modelTurn.parts) {
      if (!part || typeof part !== 'object') continue;
      const inlineData = (part as { inlineData?: { data?: unknown } }).inlineData;
      if (inlineData && typeof inlineData.data === 'string' && inlineData.data.length > 0) {
        result.audioChunksBase64.push(inlineData.data);
      }
    }
  }

  return result;
}

export interface GeminiLiveSessionHandlers {
  wsUrl: string;
  token: string;
  model: string;
  stream: MediaStream;
  onReady: () => void;
  onUserTranscriptUpdate: (fullTurnText: string) => void;
  onModelTranscriptUpdate: (fullTurnText: string) => void;
  onTurnComplete: (payload: { userTranscript: string; modelTranscript: string }) => void;
  onPlaybackChange: (isSpeaking: boolean) => void;
  onError: (message: string) => void;
  onClosed: (reason?: string) => void;
}

export class GeminiLiveBrowserSession {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private activePlaybackNodes = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionMaxTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private setupComplete = false;
  private userTurnBuffer = '';
  private modelTurnBuffer = '';
  private readonly handlers: GeminiLiveSessionHandlers;

  constructor(handlers: GeminiLiveSessionHandlers) {
    this.handlers = handlers;
  }

  start(): void {
    if (this.stopped) return;
    const url = buildGeminiLiveConstrainedWsUrl(this.handlers.wsUrl, this.handlers.token);
    const modelResource = this.handlers.model.startsWith('models/')
      ? this.handlers.model
      : `models/${this.handlers.model}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.cleanup();
      this.handlers.onError('Browser could not open a Live WebSocket connection.');
      return;
    }
    this.ws = ws;

    this.handshakeTimer = setTimeout(() => {
      if (!this.setupComplete && !this.stopped) {
        this.stop('Live voice connection timed out. Try again or use clip recording.');
      }
    }, GEMINI_LIVE_CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      if (this.stopped) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify({ setup: { model: modelResource } }));
    };

    ws.onmessage = async (event: MessageEvent) => {
      if (this.stopped) return;
      let rawText = '';
      if (typeof event.data === 'string') {
        rawText = event.data;
      } else if (event.data instanceof Blob) {
        rawText = await event.data.text();
      } else if (event.data instanceof ArrayBuffer) {
        rawText = new TextDecoder().decode(event.data);
      }
      if (!rawText) return;

      const parsed = parseGeminiLiveServerMessage(rawText);

      if (parsed.setupComplete && !this.setupComplete) {
        this.setupComplete = true;
        if (this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        this.beginAudioCapture();
        this.sessionMaxTimer = setTimeout(() => {
          if (!this.stopped) {
            this.stop('Reached the 2-minute live conversation limit.');
          }
        }, GEMINI_LIVE_MAX_SESSION_SECONDS * 1000);
        this.handlers.onReady();
      }

      if (parsed.interrupted) {
        this.interruptPlayback();
      }

      if (parsed.inputTranscriptDelta) {
        this.userTurnBuffer += parsed.inputTranscriptDelta;
        this.handlers.onUserTranscriptUpdate(this.userTurnBuffer.trim());
      }

      if (parsed.outputTranscriptDelta) {
        this.modelTurnBuffer += parsed.outputTranscriptDelta;
        this.handlers.onModelTranscriptUpdate(this.modelTurnBuffer.trim());
      }

      for (const b64 of parsed.audioChunksBase64) {
        this.enqueuePlaybackChunk(b64);
      }

      if (parsed.turnComplete) {
        const userTranscript = this.userTurnBuffer.trim();
        const modelTranscript = this.modelTurnBuffer.trim();
        this.userTurnBuffer = '';
        this.modelTurnBuffer = '';
        if (userTranscript || modelTranscript) {
          this.handlers.onTurnComplete({ userTranscript, modelTranscript });
        }
      }
    };

    ws.onerror = () => {
      if (this.stopped) return;
      this.cleanup();
      this.handlers.onError('Live voice connection dropped. Your captured turns stay safe — continue with clip recording or Type.');
    };

    ws.onclose = (ev: CloseEvent) => {
      if (this.stopped) return;
      const pendingUser = this.userTurnBuffer.trim();
      const pendingModel = this.modelTurnBuffer.trim();
      this.userTurnBuffer = '';
      this.modelTurnBuffer = '';
      if (pendingUser || pendingModel) {
        this.handlers.onTurnComplete({ userTranscript: pendingUser, modelTranscript: pendingModel });
      }
      const abnormal = ev.code !== 1000 && ev.code !== 1001;
      const reason = ev.reason ? ev.reason.slice(0, 140) : undefined;
      this.cleanup();
      if (abnormal) {
        this.handlers.onError(
          reason || 'Live voice session closed unexpectedly. Use clip recording or Type instead.'
        );
      } else {
        this.handlers.onClosed(reason);
      }
    };
  }

  private beginAudioCapture(): void {
    if (this.stopped) return;
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      this.stop('Web Audio API is unavailable in this browser.');
      return;
    }

    try {
      const inputCtx = new AudioCtxCtor({ sampleRate: GEMINI_LIVE_INPUT_SAMPLE_RATE });
      this.inputCtx = inputCtx;
      if (inputCtx.state === 'suspended') {
        void inputCtx.resume();
      }
      const source = inputCtx.createMediaStreamSource(this.handlers.stream);
      const processor = inputCtx.createScriptProcessor(2048, 1, 1);
      this.sourceNode = source;
      this.processorNode = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (this.stopped || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const channel = event.inputBuffer.getChannelData(0);
        const pcm = resampleFloat32ToPcm16(channel, inputCtx.sampleRate, GEMINI_LIVE_INPUT_SAMPLE_RATE);
        if (pcm.length === 0) return;
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                data: int16ToBase64(pcm),
                mimeType: `audio/pcm;rate=${GEMINI_LIVE_INPUT_SAMPLE_RATE}`,
              },
            },
          })
        );
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
    } catch {
      this.stop('Could not initialize live microphone audio streaming.');
    }
  }

  private ensureOutputContext(): AudioContext | null {
    if (this.outputCtx) return this.outputCtx;
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return null;
    const ctx = new AudioCtxCtor({ sampleRate: GEMINI_LIVE_OUTPUT_SAMPLE_RATE });
    this.outputCtx = ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    return ctx;
  }

  private enqueuePlaybackChunk(base64Pcm: string): void {
    if (this.stopped) return;
    const ctx = this.ensureOutputContext();
    if (!ctx) return;

    const pcm = base64ToInt16(base64Pcm);
    if (pcm.length === 0) return;

    const float32 = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      float32[i] = (pcm[i] ?? 0) / 32768;
    }

    const buffer = ctx.createBuffer(1, float32.length, GEMINI_LIVE_OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(float32, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime + 0.02, this.nextPlaybackTime);
    this.nextPlaybackTime = startTime + buffer.duration;
    this.activePlaybackNodes.add(src);
    this.handlers.onPlaybackChange(true);

    src.onended = () => {
      this.activePlaybackNodes.delete(src);
      if (this.activePlaybackNodes.size === 0 && !this.stopped) {
        this.handlers.onPlaybackChange(false);
      }
    };

    src.start(startTime);
  }

  interruptPlayback(): void {
    for (const node of this.activePlaybackNodes) {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // ignore playback stop error
      }
    }
    this.activePlaybackNodes.clear();
    this.nextPlaybackTime = 0;
    this.handlers.onPlaybackChange(false);
  }

  flushAndResetTurnBuffer(): string {
    const text = this.userTurnBuffer.trim();
    this.userTurnBuffer = '';
    return text;
  }

  stop(noticeReason?: string): void {
    if (this.stopped) return;
    this.stopped = true;

    const pendingUser = this.userTurnBuffer.trim();
    const pendingModel = this.modelTurnBuffer.trim();
    this.userTurnBuffer = '';
    this.modelTurnBuffer = '';
    if (pendingUser || pendingModel) {
      this.handlers.onTurnComplete({ userTranscript: pendingUser, modelTranscript: pendingModel });
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      } catch {
        // ignore send errors during teardown
      }
    }

    this.cleanup();
    this.handlers.onClosed(noticeReason);
  }

  private cleanup(): void {
    this.stopped = true;
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    if (this.sessionMaxTimer) {
      clearTimeout(this.sessionMaxTimer);
      this.sessionMaxTimer = null;
    }

    this.interruptPlayback();

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.inputCtx) {
      try {
        void this.inputCtx.close();
      } catch {
        // ignore
      }
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      try {
        void this.outputCtx.close();
      } catch {
        // ignore
      }
      this.outputCtx = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close(1000, 'Session ended');
        }
      } catch {
        // ignore
      }
      this.ws = null;
    }
    for (const track of this.handlers.stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
  }
}
