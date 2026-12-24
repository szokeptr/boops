import type { FurLook } from "@t3tools/contracts";
import { FUR_CLIP_TIMING, FUR_FPS, furSpec } from "@t3tools/shared/furAvatar";
import furStageScript from "@t3tools/mobile-fur-stage";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";

import { useReduceMotionEnabled } from "../../../lib/appState";
import { type FurStill, furStageDocument, furStageMessage } from "./furStageDocument";

const milliseconds = (clip: "idle" | "hello" | "hop") =>
  (FUR_CLIP_TIMING[clip].frames / FUR_FPS) * 1000;
const DURATIONS = {
  idle: milliseconds("idle"),
  hello: milliseconds("hello"),
  hop: milliseconds("hop"),
};
const TRANSPARENT = { backgroundColor: "transparent" } as const;

interface FurStageProps {
  readonly look: FurLook;
  /** Bumped by the picks the bot should hop for. */
  readonly hops: number;
  /** Stills to have drawn beside the bot, most wanted first; each new key is drawn once. */
  readonly stills: ReadonlyArray<FurStill>;
  readonly height: number;
  readonly onStill: (key: string, uri: string) => void;
  readonly onPoke: () => void;
  /** Stands in until the stage has drawn, and where it cannot. */
  readonly fallback: ReactNode;
}

/** The bot in 3D, drawn on the phone: drag to turn it, tap to make it hop. */
export function FurStage(props: FurStageProps) {
  // iOS can reclaim the page's process while the app is away; a new stage picks up the look.
  const [generation, setGeneration] = useState(0);
  return (
    <LiveFurStage
      key={generation}
      {...props}
      onLost={() => setGeneration((current) => current + 1)}
    />
  );
}

function LiveFurStage(props: FurStageProps & { readonly onLost: () => void }) {
  const { look, hops, stills, height } = props;
  const reduceMotion = useReduceMotionEnabled();
  const webView = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  // The page keeps the look it opened with; later ones are sent to it.
  const [html] = useState(() =>
    furStageDocument(
      { spec: furSpec(look), durations: DURATIONS, still: reduceMotion },
      furStageScript,
    ),
  );
  const source = useMemo(() => ({ html }), [html]);
  const spec = JSON.stringify(furSpec(look));
  const wanted = JSON.stringify(stills);
  const shownHops = useRef(hops);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sends the look to the WebView's stage
  useEffect(() => {
    if (!ready) return;
    const hop = hops !== shownHops.current;
    shownHops.current = hops;
    webView.current?.injectJavaScript(`T3FurStage.show(${spec},${String(hop)});true;`);
  }, [ready, spec, hops]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the WebView's stage which stills to draw
  useEffect(() => {
    if (!ready) return;
    webView.current?.injectJavaScript(`T3FurStage.draw(${wanted});true;`);
  }, [ready, wanted]);

  return (
    <View style={{ height, width: "100%" }}>
      {ready ? null : (
        <View className="absolute inset-0 items-center" pointerEvents="none">
          {props.fallback}
        </View>
      )}
      <WebView<object>
        ref={webView}
        source={source}
        originWhitelist={["*"]}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        contentInsetAdjustmentBehavior="never"
        setSupportMultipleWindows={false}
        accessible
        accessibilityRole="image"
        accessibilityLabel="Your bot in 3D"
        accessibilityHint="Drag to turn it, tap to make it hop"
        style={[{ flex: 1, opacity: ready ? 1 : 0 }, TRANSPARENT]}
        onContentProcessDidTerminate={props.onLost}
        onRenderProcessGone={props.onLost}
        onMessage={(event) => {
          const message = furStageMessage(event.nativeEvent.data);
          if (message?.type === "ready") setReady(true);
          else if (message?.type === "failed") setReady(false);
          else if (message?.type === "poked") props.onPoke();
          else if (message?.type === "still") props.onStill(message.key, message.uri);
        }}
      />
    </View>
  );
}
