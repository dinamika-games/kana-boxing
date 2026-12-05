// The messages between the game and the vision worker.

export type ToWorker =
  | { type: "init"; base: string }
  | { type: "frame"; bitmap: ImageBitmap; timestamp: number }
  | { type: "reset" };

export interface PoseMessage {
  type: "pose";
  timestamp: number;
  width: number;
  height: number;
  /** 17 key points as x, y, score in pixels of the frame (not mirrored), or null if nobody is seen. */
  keypoints: number[] | null;
  moves: { time: number; name: string; probability: number }[];
  milliseconds: number;
  tracking: boolean;
}

export type FromWorker =
  | { type: "status"; text: string }
  | { type: "ready"; threads: number }
  | { type: "want" }
  | PoseMessage
  | { type: "error"; text: string };
