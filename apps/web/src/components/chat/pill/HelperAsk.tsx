import {
  buildPendingUserInputAnswers,
  type PendingUserInputDraftAnswer,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type ChildThreadApproval,
  type ChildThreadQuestion,
  seedUserInputDraftAnswers,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import { childAskerName } from "@t3tools/client-runtime/state/pill";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { type ReactNode, useState } from "react";

import {
  usePendingUserInputAnswers,
  usePendingUserInputQuestionIndex,
} from "../../../questionAttachments";
import { useEnvironmentScope } from "../../../state/session";
import { threadEnvironment } from "../../../state/threads";
import { useAtomCommand } from "../../../state/use-atom-command";
import { InlineButton } from "../../ui/button";
import type { BotAccent } from "../BotAnsweredQuestionCard";
import { ApprovalCard } from "./ApprovalCard";
import { QuestionCard } from "./QuestionCard";

const NO_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};

/** Sends an answer to a child's own thread, once at a time, and keeps what went wrong. */
function useChildAnswer(failureMessage: string) {
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async <A, E>(send: () => Promise<AtomCommandResult<A, E>>) => {
    if (responding) return;
    setResponding(true);
    setError(null);
    const result = await send();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : failureMessage);
    }
    setResponding(false);
    return result;
  };
  return { responding, error, answer };
}

/** Whose request it is and the way into its conversation, above the request itself. */
function FromChild(props: {
  readonly title: string;
  readonly error: string | null;
  readonly onOpen: () => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      <div className="flex min-w-0 items-center gap-2 px-2.5 pt-1.5 text-muted-foreground text-xs">
        <span className="min-w-0 flex-1 truncate">{props.title}</span>
        <InlineButton tone="muted" onClick={props.onOpen}>
          Open conversation
        </InlineButton>
      </div>
      {props.children}
      {props.error === null ? null : (
        <p role="alert" className="px-2.5 pt-1 text-destructive text-xs">
          {props.error}
        </p>
      )}
    </>
  );
}

export function HelperApproval(props: {
  readonly entry: ChildThreadApproval;
  readonly onOpen: () => void;
}) {
  const { approval, thread, title } = props.entry;
  const canRespond = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const { answer, error, responding } = useChildAnswer("Failed to submit approval decision.");
  return (
    <FromChild title={title} error={error} onOpen={props.onOpen}>
      <ApprovalCard
        approval={approval}
        name={childAskerName(props.entry)}
        goneHint="Open its conversation to go on."
        cwd={undefined}
        threadRef={thread}
        disabled={!canRespond}
        isResponding={responding}
        onRespond={(requestId, decision) =>
          answer(() =>
            respond({
              environmentId: thread.environmentId,
              input: { threadId: thread.threadId, requestId, decision },
            }),
          )
        }
      />
    </FromChild>
  );
}

export function HelperQuestion(props: {
  readonly entry: ChildThreadQuestion;
  readonly accent: BotAccent | null;
  readonly onOpen: () => void;
}) {
  const { question: request, thread, title } = props.entry;
  const { environmentId, threadId } = thread;
  const { requestId, questions } = request;
  const canRespond = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToUserInput, { reportFailure: false });
  const dismiss = useAtomCommand(threadEnvironment.dismissUserInput, { reportFailure: false });
  const { answer, error, responding } = useChildAnswer("Failed to send your answer.");
  // The same drafts the child's own conversation shows, should the user go there halfway.
  const draftKey = userInputDraftKey(environmentId, threadId, requestId);
  const stored = usePendingUserInputAnswers((state) => state[draftKey]) ?? NO_DRAFTS;
  const drafts = seedUserInputDraftAnswers(questions, stored);
  const questionIndex = usePendingUserInputQuestionIndex((state) => state[draftKey] ?? 0);
  const change = (
    questionId: string,
    next: (
      question: (typeof questions)[number],
      draft: PendingUserInputDraftAnswer | undefined,
    ) => PendingUserInputDraftAnswer,
  ) => {
    const question = questions.find((entry) => entry.id === questionId);
    if (question === undefined) return;
    usePendingUserInputAnswers.setState((state) => ({
      ...state,
      [draftKey]: { ...state[draftKey], [questionId]: next(question, drafts[questionId]) },
    }));
  };
  const showQuestion = (index: number) =>
    usePendingUserInputQuestionIndex.setState((state) => ({ ...state, [draftKey]: index }));
  const advance = () => {
    if (questionIndex < questions.length - 1) {
      showQuestion(questionIndex + 1);
      return;
    }
    const answers = buildPendingUserInputAnswers(questions, drafts);
    if (answers === null) return;
    void answer(() => respond({ environmentId, input: { threadId, requestId, answers } }));
  };
  return (
    <FromChild title={title} error={error} onOpen={props.onOpen}>
      <QuestionCard
        prompt={request}
        threadRef={thread}
        disabled={!canRespond}
        isResponding={responding}
        answers={drafts}
        questionIndex={questionIndex}
        onToggleOption={(questionId, value) =>
          change(questionId, (question, draft) =>
            togglePendingUserInputOptionSelection(question, draft, value),
          )
        }
        onChangeCustomAnswer={(questionId, value) =>
          change(questionId, (question, draft) =>
            setPendingUserInputCustomAnswer(question, draft, value),
          )
        }
        onAdvance={advance}
        onBack={() => showQuestion(Math.max(questionIndex - 1, 0))}
        onDismiss={() =>
          void answer(() => dismiss({ environmentId, input: { threadId, requestId } }))
        }
        accent={props.accent}
      />
    </FromChild>
  );
}
