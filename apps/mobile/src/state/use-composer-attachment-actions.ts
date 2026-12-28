import * as Dialog from "../components/ui/Dialog";
import { useRef } from "react";
import {
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  type ServerConfig,
} from "@t3tools/contracts";
import { clampFileAttachmentUploadBytes } from "@t3tools/client-runtime/state/attachments";
import { nextPastedTextFileName, pastedTextDisposition } from "@t3tools/client-runtime/text-paste";
import type { ComposerTextPaste } from "../components/ComposerEditor";
import {
  attachComposerDrop,
  type ComposerDrop,
  convertPastedImagesToAttachments,
  createPastedTextComposerAttachment,
  pickComposerFiles,
  pickComposerMedia,
  type ComposerMediaSource,
  removePersistedComposerAttachmentFile,
  type DraftComposerAttachment,
} from "../lib/composerImages";
import {
  appendComposerDraftAttachments,
  captureComposerDraftInsertion,
  countComposerDraftAttachmentsAfterSelection,
  getComposerDraftSnapshot,
  insertComposerDraftText,
  type ComposerDraftInsertion,
} from "./use-composer-drafts";
import { startComposerDraftOperation } from "./composerDraftOperations";
import { appAtomRegistry } from "./atom-registry";
import { Atom } from "effect/reactivity";

/** Drops still being attached, by draft key. It outlives the chat screen, as the work does. */
export const attachingDropsAtom = Atom.make<Readonly<Record<string, number>>>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:composer:attaching-drops"),
);

function changeAttachingDrops(draftKey: string, change: 1 | -1) {
  const { [draftKey]: count = 0, ...others } = appAtomRegistry.get(attachingDropsAtom);
  const next = count + change;
  appAtomRegistry.set(attachingDropsAtom, next > 0 ? { ...others, [draftKey]: next } : others);
}

/** Keeps dropped text apart from the words around the caret. */
function spacedInsertion(
  draft: string,
  range: { readonly start: number; readonly end: number },
  text: string,
): string {
  const before = /\S$/.test(draft.slice(0, range.start)) ? " " : "";
  const after = /^\S/.test(draft.slice(range.end)) ? " " : "";
  return `${before}${text}${after}`;
}

export function useComposerAttachmentActions(props: {
  readonly draftKey: string | null;
  readonly serverConfig: ServerConfig | null | undefined;
  readonly locked?: boolean;
}) {
  const reservedNames = useRef(new Map<string, Set<string>>());
  const capabilities = props.serverConfig?.environment.capabilities;
  const append = async (
    key: string,
    signal: AbortSignal,
    attachments: ReadonlyArray<DraftComposerAttachment>,
    insertion: ComposerDraftInsertion,
  ) => {
    if (signal.aborted) {
      await Promise.all(
        attachments.flatMap((item) =>
          item.fileUri ? [removePersistedComposerAttachmentFile(item.fileUri)] : [],
        ),
      );
      return 0;
    }
    return appendComposerDraftAttachments(key, attachments, { appendReference: true, insertion });
  };
  // A picker may finish after its draft was discarded or the composer moved off it.
  const withDraftOperation = async (key: string, work: (signal: AbortSignal) => Promise<void>) => {
    const operation = startComposerDraftOperation(key);
    await work(operation.signal).finally(operation.finish);
  };
  const report = (title: string, error: string | null | undefined, rejected: number) => {
    const problems = [
      ...(error ? [error] : []),
      ...(rejected
        ? [`You can attach up to ${PROVIDER_SEND_TURN_MAX_ATTACHMENTS} attachments per message.`]
        : []),
    ];
    if (problems.length) Dialog.alert(title, problems.join("\n\n"));
  };
  const onPickDraftMedia = async (source: ComposerMediaSource = "library") => {
    const key = props.draftKey;
    if (!key || props.locked) return;
    const insertion = captureComposerDraftInsertion(key);
    await withDraftOperation(key, async (signal) => {
      const result = await pickComposerMedia({
        existingCount: countComposerDraftAttachmentsAfterSelection(key, insertion),
        maxVideoBytes: capabilities?.fileAttachments?.maxUploadBytes,
        source,
      });
      report(
        "Could not attach photo or video",
        result.error,
        await append(key, signal, result.attachments, insertion),
      );
    });
  };
  const onPickDraftFiles = async () => {
    const key = props.draftKey;
    if (!key || props.locked) return;
    const maxBytes = capabilities?.fileAttachments?.maxUploadBytes;
    if (maxBytes === undefined) {
      Dialog.alert("Could not attach file", "This server does not support file attachments.");
      return;
    }
    const insertion = captureComposerDraftInsertion(key);
    await withDraftOperation(key, async (signal) => {
      const result = await pickComposerFiles({
        existingCount: countComposerDraftAttachmentsAfterSelection(key, insertion),
        maxBytes,
      });
      report(
        "Could not attach file",
        result.error,
        await append(key, signal, result.files, insertion),
      );
    });
  };
  const onNativePasteImages = async (uris: ReadonlyArray<string>) => {
    const key = props.draftKey;
    if (!key || props.locked || !uris.length) return;
    const insertion = captureComposerDraftInsertion(key);
    await withDraftOperation(key, async (signal) => {
      try {
        const result = await convertPastedImagesToAttachments({ uris });
        report(
          "Could not paste images",
          result.error,
          await append(key, signal, result.attachments, insertion),
        );
      } catch (error) {
        Dialog.alert(
          "Could not paste images",
          error instanceof Error ? error.message : "Try again.",
        );
      }
    });
  };
  const onNativePasteText = async (paste: ComposerTextPaste) => {
    const key = props.draftKey;
    if (!key || props.locked) return;
    const maxBytes = capabilities?.fileAttachments?.maxUploadBytes;
    if (maxBytes === undefined) return;
    const names = reservedNames.current.get(key) ?? new Set<string>();
    reservedNames.current.set(key, names);
    for (const attachment of getComposerDraftSnapshot(key).attachments) names.add(attachment.name);
    const name = nextPastedTextFileName([...names]);
    names.add(name);
    await withDraftOperation(key, async (signal) => {
      try {
        const attachment = await createPastedTextComposerAttachment({
          text: paste.text,
          name,
          maxBytes: clampFileAttachmentUploadBytes(maxBytes),
        });
        const rejected = await append(key, signal, [attachment], {
          text: paste.value,
          ...paste.selection,
        });
        if (rejected) await removePersistedComposerAttachmentFile(attachment.fileUri);
        report("Could not attach pasted text", null, rejected);
      } catch (error) {
        Dialog.alert(
          "Could not attach pasted text",
          error instanceof Error ? error.message : "Try again.",
        );
      }
    });
  };
  const dropText = async (key: string, dropped: string) => {
    const insertion = captureComposerDraftInsertion(key);
    const { text: draft, start, end } = insertion;
    const text = spacedInsertion(draft, { start, end }, dropped);
    const wouldExceedInputLimit =
      draft.length - (end - start) + text.length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS;
    const canAttach = capabilities?.fileAttachments !== undefined;
    if (pastedTextDisposition({ text, wouldExceedInputLimit, canAttach }) === "attachment") {
      await onNativePasteText({
        value: draft,
        selection: { start, end },
        text: dropped,
        eventCount: 0,
      });
    } else if (wouldExceedInputLimit) {
      Dialog.alert("Could not add the text", "It is too long for this message.");
    } else {
      insertComposerDraftText(key, text, insertion);
    }
  };
  const onDropContent = async (drop: ComposerDrop) => {
    const key = props.draftKey;
    if (!key || props.locked) return;
    changeAttachingDrops(key, 1);
    await attachDrop(key, drop).finally(() => changeAttachingDrops(key, -1));
  };
  const attachDrop = async (key: string, drop: ComposerDrop) => {
    if (drop.text.length > 0) await dropText(key, drop.text);
    if (drop.files.length + drop.folders + drop.unreadable === 0) return;
    const insertion = captureComposerDraftInsertion(key);
    await withDraftOperation(key, async (signal) => {
      const { attachments, errors } = await attachComposerDrop({
        drop,
        existingCount: countComposerDraftAttachmentsAfterSelection(key, insertion),
        maxFileBytes: capabilities?.fileAttachments?.maxUploadBytes ?? null,
      });
      report(
        attachments.length > 0 || drop.text.length > 0
          ? "Some items were left out"
          : "Nothing was attached",
        errors.length > 0 ? errors.join("\n\n") : null,
        await append(key, signal, attachments, insertion),
      );
    });
  };
  return {
    onPickDraftMedia,
    onPickDraftFiles,
    onNativePasteImages,
    onNativePasteText,
    onDropContent,
  };
}
