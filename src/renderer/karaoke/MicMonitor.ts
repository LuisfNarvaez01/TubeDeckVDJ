import { micFailureState, type MicState } from './scoring';
import { yinPitch, pitchClass } from './yin';

type Devices = Pick<MediaDevices, 'enumerateDevices' | 'getUserMedia'>;

/** Does this PC have an input device at all? (Labels stay empty until permission, counting is enough.) */
export async function probeMic(md: Devices | undefined = navigator.mediaDevices): Promise<MicState> {
  if (!md?.enumerateDevices) return 'none';
  try {
    const list = await md.enumerateDevices();
    return list.some((d) => d.kind === 'audioinput') ? 'unknown' : 'none';
  } catch {
    return 'error';
  }
}

export interface MicFrame {
  rms: number;
  voicePitchClass: number | null;
}

/** getUserMedia only while karaoke scoring is active; everything stays in this window. */
export class MicMonitor {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(2048);

  async start(deviceId: string, md: Devices | undefined = navigator.mediaDevices): Promise<MicState> {
    if (this.analyser) return 'ok';
    const present = await probeMic(md);
    if (present === 'none' || !md?.getUserMedia) return 'none';
    try {
      this.stream = await md.getUserMedia({
        audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false
      });
    } catch (err) {
      return micFailureState(err);
    }
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    src.connect(this.analyser);
    return 'ok';
  }

  /** Current level and pitch class of the voice. */
  read(): MicFrame | null {
    if (!this.analyser || !this.ctx) return null;
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i += 1) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    let voicePitchClass: number | null = null;
    if (rms > 0.02) {
      const p = yinPitch(this.buf, this.ctx.sampleRate);
      if (p && p.clarity > 0.7) voicePitchClass = pitchClass(p.hz);
    }
    return { rms, voicePitchClass };
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => undefined);
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
  }
}
