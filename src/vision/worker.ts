/// <reference lib="webworker" />
// The vision, off the main thread, as Auslender's pose thread: RTMPose-t
// follows the player on every frame in the box of their last pose; RTMO finds
// the player at the start and whenever they were lost. Each pose goes to the
// move classifier, whose moves go back to the game.
//
// The main thread sends a frame only when the worker asks for one, so that no
// frames (and no latency) queue up.

import * as ort from "onnxruntime-web/wasm";
import { MoveClassifier, type MoveDescription } from "./moveClassifier";
import { pickPlayer, poseNumbers, type Frame, type Pose } from "./pose";
import { RTMO_INPUT_SIZE, rtmoDecode, rtmoPreprocess } from "./rtmo";
import { RTMPOSE_HEIGHT, RTMPOSE_WIDTH, RtmPoseTracker } from "./rtmpose";
import type { FromWorker, ToWorker } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

let rtmo: ort.InferenceSession | null = null;
let tracker: RtmPoseTracker | null = null;
let classifier: MoveClassifier | null = null;
let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
const rtmoInput = new Float32Array(3 * RTMO_INPUT_SIZE * RTMO_INPUT_SIZE);
const numbers = new Float32Array(51);

function post(message: FromWorker): void {
  self.postMessage(message);
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url}: ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function init(base: string): Promise<void> {
  // NOTE: From this site, not from a CDN, so that the game works offline (see scripts/copy-ort.mjs).
  ort.env.wasm.wasmPaths = new URL("ort/", base).href;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  ort.env.logLevel = "error";
  const options: ort.InferenceSession.SessionOptions = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
  const model = (name: string) => new URL(`models/${name}`, base).href;

  post({ type: "status", text: "Loading the move classifier…" });
  const description = (await (await fetch(model("moves/moves.json"))).json()) as MoveDescription;
  const trees = await (await fetch(model(`moves/${description.model}`))).text();
  classifier = MoveClassifier.fromDescription(description, trees);

  post({ type: "status", text: "Loading the pose tracker…" });
  const rtmpose = await ort.InferenceSession.create(await fetchBytes(model("rtmpose/rtmpose_t_body7_256x192.onnx")), options);
  tracker = new RtmPoseTracker(async (input) => {
    const out = await rtmpose.run({
      [rtmpose.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, RTMPOSE_HEIGHT, RTMPOSE_WIDTH]),
    });
    return { simccX: out.simcc_x.data as Float32Array, simccY: out.simcc_y.data as Float32Array };
  });

  post({ type: "status", text: "Loading the person finder…" });
  rtmo = await ort.InferenceSession.create(await fetchBytes(model("rtmo/rtmo_t_body7_416x416.onnx")), options);
  post({ type: "ready", threads: ort.env.wasm.numThreads ?? 1 });
}

async function findPlayer(frame: Frame): Promise<Pose | null> {
  const box = rtmoPreprocess(frame, RTMO_INPUT_SIZE, rtmoInput);
  const out = await rtmo!.run({
    [rtmo!.inputNames[0]]: new ort.Tensor("float32", rtmoInput, [1, 3, RTMO_INPUT_SIZE, RTMO_INPUT_SIZE]),
  });
  return pickPlayer(rtmoDecode(out.dets.data as Float32Array, out.keypoints.data as Float32Array, box), 0.5, frame.width);
}

async function processFrame(bitmap: ImageBitmap, timestamp: number): Promise<void> {
  const started = performance.now();
  if (canvas === null || canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    context = canvas.getContext("2d", { willReadFrequently: true });
  }
  context!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = context!.getImageData(0, 0, canvas.width, canvas.height);
  const frame: Frame = { rgba: image.data, width: image.width, height: image.height, timestamp };

  let pose: Pose | null = null;
  let found = false;
  if (tracker!.tracking) {
    pose = await tracker!.track(frame);
    found = pose !== null;
  } else {
    pose = await findPlayer(frame);
    found = true;
    if (pose !== null) {
      tracker!.seed(pose);
    }
  }

  let moves: { time: number; name: string; probability: number }[] = [];
  if (found) {
    if (pose === null) {
      classifier!.reset();
    } else {
      moves = classifier!.observe(timestamp, poseNumbers(pose, numbers));
    }
  }

  post({
    type: "pose",
    timestamp,
    width: frame.width,
    height: frame.height,
    keypoints: pose === null ? null : pose.keypoints.flatMap((k) => [k.x, k.y, k.score]),
    moves,
    milliseconds: performance.now() - started,
    tracking: tracker!.tracking,
  });
}

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  try {
    if (message.type === "init") {
      await init(message.base);
      post({ type: "want" });
    } else if (message.type === "frame") {
      await processFrame(message.bitmap, message.timestamp);
      post({ type: "want" });
    } else if (message.type === "reset") {
      classifier?.reset();
    }
  } catch (error) {
    post({ type: "error", text: error instanceof Error ? error.message : String(error) });
  }
};
