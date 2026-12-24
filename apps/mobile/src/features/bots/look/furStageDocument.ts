import type { FurSpec } from "@t3tools/shared/furRenderer";

/** A still the stage draws beside the live bot. */
export interface FurStill {
  readonly key: string;
  readonly spec: FurSpec;
  /** Pixels square. */
  readonly size: number;
  /** Fills the still with the face instead of the whole bot. */
  readonly closeUp?: boolean;
}

export interface FurStageConfiguration {
  readonly spec: FurSpec;
  /** Milliseconds each motion plays for. */
  readonly durations: Readonly<Record<"idle" | "hello" | "hop", number>>;
  readonly still: boolean;
}

export type FurStageMessage =
  | { readonly type: "ready" }
  | { readonly type: "failed" }
  | { readonly type: "poked" }
  | { readonly type: "still"; readonly key: string; readonly uri: string };

export function furStageDocument(configuration: FurStageConfiguration, script: string): string {
  const safeScript = script.replace(/<\/script/gi, "<\\/script");
  const failure = `window.ReactNativeWebView.postMessage('{"type":"failed"}');`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  html, body { height: 100%; margin: 0; overflow: hidden; background: transparent; }
  body { display: flex; justify-content: center; touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
  canvas { height: 100%; aspect-ratio: 1; }
</style></head><body><canvas id="fur"></canvas><script>${safeScript}
try{T3FurStage.start(${JSON.stringify(configuration)});}catch{${failure}}</script></body></html>`;
}

export function furStageMessage(data: string): FurStageMessage | null {
  try {
    return JSON.parse(data) as FurStageMessage;
  } catch {
    return null;
  }
}
