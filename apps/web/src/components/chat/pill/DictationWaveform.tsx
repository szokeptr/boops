import { useEffect, useRef } from "react";

const BARS = 34;
const BAR_WIDTH = 2;
const BAR_GAP = 2.5;
const HEIGHT = 18;
const SAMPLE_MS = 50;
const WIDTH = BARS * (BAR_WIDTH + BAR_GAP) - BAR_GAP;

/** Loudness of a time-domain frame, lifted so ordinary speech fills most of the row. */
function speechLevel(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.min(1, (Math.sqrt(sum / Math.max(1, samples.length)) * 7) ** 0.7);
}

/** The microphone's level as bars that travel from the right, drawn outside React. */
export function DictationWaveform({ stream }: { readonly stream: MediaStream }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to the microphone and draws its level on the canvas while it is open
  useEffect(() => {
    const canvas = canvasRef.current;
    const paint = canvas?.getContext("2d");
    if (!canvas || !paint) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(HEIGHT * scale);
    paint.scale(scale, scale);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const levels = Array<number>(BARS + 1).fill(0);
    let frame = 0;
    let sampledAt = performance.now();
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - sampledAt >= SAMPLE_MS) {
        sampledAt = now;
        analyser.getFloatTimeDomainData(samples);
        levels.shift();
        levels.push(speechLevel(samples));
      } else if (still) return;
      const travel = still ? 0 : (now - sampledAt) / SAMPLE_MS;
      paint.clearRect(0, 0, WIDTH, HEIGHT);
      paint.fillStyle = getComputedStyle(canvas).color;
      for (let bar = 0; bar < BARS; bar += 1) {
        // Held still, the bars keep their place and only the newest level shows, in their strength.
        const level = still
          ? levels[BARS]!
          : levels[bar]! + (levels[bar + 1]! - levels[bar]!) * travel;
        const place = bar / (BARS - 1);
        const edge = Math.min(1, place / 0.25, (1 - place) / 0.12);
        const height = still ? 8 : BAR_WIDTH + (HEIGHT - BAR_WIDTH) * level;
        paint.globalAlpha = (0.3 + 0.7 * level) * edge;
        paint.beginPath();
        paint.roundRect(bar * (BAR_WIDTH + BAR_GAP), (HEIGHT - height) / 2, BAR_WIDTH, height, 1);
        paint.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      source.disconnect();
      void context.close();
    };
  }, [stream]);
  return <canvas ref={canvasRef} aria-hidden style={{ width: WIDTH, height: HEIGHT }} />;
}
