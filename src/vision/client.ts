// The camera and the vision worker, seen from the game: it starts the webcam,
// feeds the worker a frame whenever it asks for one, and hands the moves and
// the poses to the game. Everything stays on this computer: the frames go
// only to the worker, in memory.

import type { FromWorker, PoseMessage, ToWorker } from "./protocol";

export type VisionState = "off" | "starting" | "running" | "failed";

export interface Move {
  /** The time the classifier saw it, on the clock of `now()` (seconds). */
  time: number;
  name: string;
  probability: number;
}

/** The clock of the vision and the game, in seconds. */
export const now = (): number => performance.now() / 1000;

export class VisionClient {
  state: VisionState = "off";
  status = "";
  latest: PoseMessage | null = null;
  /** The frames per second the vision manages, smoothed. */
  rate = 0;
  readonly video: HTMLVideoElement;
  onMove: (move: Move) => void = () => {};
  onStatus: (state: VisionState, text: string) => void = () => {};

  private worker: Worker | null = null;
  private stream: MediaStream | null = null;
  private wanted = false;
  private lastPoseAt = 0;
  private pump = 0;

  constructor() {
    this.video = document.createElement("video");
    this.video.muted = true;
    this.video.playsInline = true;
  }

  async start(): Promise<void> {
    if (this.state === "starting" || this.state === "running") {
      return;
    }
    this.setState("starting", "Asking for the camera…");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user", frameRate: { ideal: 30 } },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data);
      this.worker.onerror = (event) => this.setState("failed", `The vision failed: ${event.message}`);
      this.send({ type: "init", base: new URL(".", document.baseURI).href });
      this.loop();
    } catch (error) {
      this.stop();
      this.setState("failed", error instanceof Error ? `No camera: ${error.message}` : "No camera.");
    }
  }

  stop(): void {
    cancelAnimationFrame(this.pump);
    this.worker?.terminate();
    this.worker = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.latest = null;
    if (this.state !== "failed") {
      this.setState("off", "");
    }
  }

  /** Forget the movement so far, e.g., when a new question shows. */
  reset(): void {
    this.send({ type: "reset" });
  }

  /** Whether the camera saw the player within the last second. */
  get seesPlayer(): boolean {
    return this.latest?.keypoints != null && now() - this.latest.timestamp < 1;
  }

  private setState(state: VisionState, text: string): void {
    this.state = state;
    this.status = text;
    this.onStatus(state, text);
  }

  private send(message: ToWorker, transfer: Transferable[] = []): void {
    this.worker?.postMessage(message, transfer);
  }

  private receive(message: FromWorker): void {
    switch (message.type) {
      case "status":
        this.setState("starting", message.text);
        break;
      case "ready":
        this.setState("running", `Vision running (${message.threads} thread${message.threads > 1 ? "s" : ""})`);
        break;
      case "want":
        this.wanted = true;
        break;
      case "pose": {
        const t = now();
        if (this.lastPoseAt > 0) {
          const fps = 1 / Math.max(1e-3, t - this.lastPoseAt);
          this.rate = this.rate === 0 ? fps : this.rate * 0.9 + fps * 0.1;
        }
        this.lastPoseAt = t;
        this.latest = message;
        for (const move of message.moves) {
          this.onMove(move);
        }
        break;
      }
      case "error":
        this.setState("failed", message.text);
        break;
    }
  }

  private loop = (): void => {
    this.pump = requestAnimationFrame(this.loop);
    if (!this.wanted || this.worker === null || this.video.readyState < 2 || this.video.videoWidth === 0) {
      return;
    }
    this.wanted = false;
    const timestamp = now();
    createImageBitmap(this.video)
      .then((bitmap) => this.send({ type: "frame", bitmap, timestamp }, [bitmap]))
      .catch(() => {
        this.wanted = true;
      });
  };
}
