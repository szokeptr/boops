import { useAtomValue } from "@effect/atom-react";
import {
  VOICE_RECORDING_LIMIT_SECONDS,
  type VoiceDraftSnapshot,
  VoiceInputController,
  type VoiceInputState,
} from "@t3tools/client-runtime/voice-input";
import type { EnvironmentId } from "@t3tools/contracts";
import { MicIcon } from "lucide-react";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";

import { transcribeDictation, transcribeThroughEnvironment } from "../../state/dictation";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  browserDictationMedia,
  createBrowserDictation,
  createDictationSendGate,
  type DictationMedia,
  type DictationSendGate,
} from "./composerDictation";
import { publishDictation } from "./pill/dictationStore";

const BROWSER_MEDIA = browserDictationMedia();
const ERROR_VISIBLE_MS = 6_000;
const IDLE_STATE: VoiceInputState = { phase: "idle", error: null, errorAction: null };

interface ComposerDictationButtonProps {
  readonly environmentId: EnvironmentId;
  /** The draft the transcript belongs to; switching drafts discards a recording. */
  readonly ownerKey: string;
  readonly readDraft: () => Omit<VoiceDraftSnapshot, "ownerKey"> | null;
  readonly commitDraft: (text: string, selection: { start: number; end: number }) => void;
  /** Lets the composer hold a send until the transcript is in the draft. */
  readonly sendGateRef?: Ref<DictationSendGate | null>;
}

/** Records a message and types its transcript at the caret. Absent where the browser cannot record. */
export function ComposerDictationButton(props: ComposerDictationButtonProps) {
  const canTranscribe = useAtomValue(transcribeDictation.permissionAtom(props.environmentId));
  if (!BROWSER_MEDIA || !canTranscribe) return null;
  return (
    <DictationButton
      key={`${props.environmentId}:${props.ownerKey}`}
      media={BROWSER_MEDIA}
      {...props}
    />
  );
}

function DictationButton({
  media,
  environmentId,
  ownerKey,
  readDraft,
  commitDraft,
  sendGateRef,
}: ComposerDictationButtonProps & { readonly media: DictationMedia }) {
  const [state, setState] = useState(IDLE_STATE);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [{ controller, sendGate }] = useState(() => {
    const dictation = createBrowserDictation({
      media,
      transcribe: (clip) => transcribeThroughEnvironment(environmentId, clip),
    });
    const send = createDictationSendGate(() => controller);
    const controller = new VoiceInputController({
      ...dictation,
      readDraft: () => {
        const draft = readDraft();
        return draft && { ownerKey, ...draft };
      },
      commitDraft: (text, selection) => {
        commitDraft(text, selection);
        send.committed();
      },
      onStateChange: (next) => {
        setState(next);
        send.stateChanged(next);
        publishDictation(
          ownerKey,
          next.phase === "idle"
            ? null
            : {
                ...next,
                startedAt: next.phase === "recording" ? new Date().toISOString() : null,
                stream: next.phase === "recording" ? dictation.microphone() : null,
                start: () => void controller.start(),
                cancel: () => controller.cancel(),
              },
        );
        if (next.phase === "idle" || next.phase === "error") dictation.releaseMicrophone();
      },
    });
    return { controller, sendGate: send.gate };
  });
  useImperativeHandle(sendGateRef, () => sendGate, [sendGate]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the microphone and drops a pending transcript when the composer goes away
  useEffect(
    () => () => {
      controller.dispose();
      publishDictation(ownerKey, null);
    },
    [controller, ownerKey],
  );

  const recording = state.phase === "recording";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stops at the recording limit and listens for Esc in the composer while the microphone is open
  useEffect(() => {
    if (!recording) return;
    const composer = buttonRef.current?.closest("form");
    const limit = window.setTimeout(
      () => void controller.stop(),
      VOICE_RECORDING_LIMIT_SECONDS * 1000,
    );
    // Bubbling on the form: the editor's own Esc (closing a menu) wins, and portaled dialogs and
    // popovers never reach it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      void controller.stop();
    };
    composer?.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(limit);
      composer?.removeEventListener("keydown", onKeyDown);
    };
  }, [recording, controller]);

  const failed = state.phase === "error" && state.errorAction !== "settings";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the pill drop a failure that needs nothing from the user
  useEffect(() => {
    if (!failed) return;
    const timer = window.setTimeout(() => controller.cancel(), ERROR_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [controller, failed]);

  const busy = state.phase === "preparing" || state.phase === "transcribing";
  const label = recording
    ? "Stop dictation"
    : state.phase === "preparing"
      ? "Cancel dictation"
      : state.phase === "transcribing"
        ? "Transcribing, click to cancel"
        : "Dictate";
  const tooltip = recording ? "Stop and transcribe (Esc)" : busy ? label : "Dictate a message";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            ref={buttonRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-pressed={recording || busy}
            data-chat-composer-dictation={state.phase}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              if (recording) void controller.stop();
              else if (busy) controller.cancel();
              else void controller.start();
            }}
          />
        }
      >
        {recording ? (
          <span aria-hidden="true" className="size-2.5 rounded-xs bg-destructive" />
        ) : busy ? (
          <Spinner />
        ) : (
          <MicIcon />
        )}
      </TooltipTrigger>
      <TooltipPopup>{tooltip}</TooltipPopup>
    </Tooltip>
  );
}
