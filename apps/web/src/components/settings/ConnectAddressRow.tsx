import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ConnectAddress, EnvironmentId } from "@t3tools/contracts";
import {
  customAddressProblem,
  customAddressRefusalMessage,
  normalizeCustomAddress,
} from "@t3tools/shared/customAddress";
import { useState } from "react";

import { ensureLocalApi } from "~/localApi";
import { connectAddressEnvironment, useConnectAddress } from "~/state/connectAddress";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";

const NOUN = searchableSetting("connect-address").title;

function ReadyConnectAddressRow(props: {
  readonly environmentId: EnvironmentId;
  readonly address: Extract<ConnectAddress, { status: "ready" }>;
}) {
  const { environmentId } = props;
  const { domain, label, previousLabels } = props.address;
  const canChange = useAtomValue(connectAddressEnvironment.set.permissionAtom(environmentId));
  const setAddress = useAtomCommand(connectAddressEnvironment.set, { reportFailure: false });
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const name = normalizeCustomAddress(draft ?? label ?? "");
  const changed = name !== (label ?? "") && name !== "";
  const problem = changed ? customAddressProblem(name) : null;

  const save = async (next: string | null) => {
    setSaving(true);
    setFailure(null);
    const result = await setAddress({ environmentId, input: { label: next } });
    setSaving(false);
    if (result._tag === "Success") return setDraft(null);
    if (isAtomCommandInterrupted(result)) return;
    const cause = squashAtomCommandFailure(result);
    setFailure(cause instanceof Error ? cause.message : "Could not save the address.");
  };
  // Three names stay open: the one in use and two earlier ones.
  const closing =
    changed && problem === null && previousLabels.length === 2 && !previousLabels.includes(name)
      ? previousLabels[1]
      : undefined;
  const giveUp = async () => {
    const names = [label, ...previousLabels].map((held) => `${held}.${domain}`).join(" and ");
    const confirmed = await ensureLocalApi().dialogs.confirm(
      `Go back to the generated address?\nLinks that start with ${names} stop working, and other people can take ${previousLabels.length > 0 ? "those names" : "that name"}.`,
    );
    if (confirmed) await save(null);
  };

  return (
    <SettingsRow
      title={NOUN}
      description="Links you share start with this name. The generated address keeps working too."
      status={
        failure !== null ? (
          <span className="text-destructive">{failure}</span>
        ) : problem !== null ? (
          customAddressRefusalMessage(problem)
        ) : closing !== undefined ? (
          `Saving closes ${closing}.${domain}. Links that start with it stop working.`
        ) : previousLabels.length > 0 ? (
          `Also opens at ${previousLabels.map((previous) => `${previous}.${domain}`).join(" and ")}.`
        ) : null
      }
      resetAction={
        label === null || !canChange ? null : (
          <SettingResetButton
            label={NOUN}
            tooltip="Use the generated address"
            disabled={saving}
            onClick={() => void giveUp()}
          />
        )
      }
      control={
        <form
          className="flex w-full items-center gap-2 @min-[32rem]/settings-row:w-80"
          onSubmit={(event) => {
            event.preventDefault();
            if (changed && problem === null && !saving) void save(name);
          }}
        >
          <InputGroup>
            <InputGroupInput
              size="sm"
              aria-label={NOUN}
              aria-invalid={failure !== null || undefined}
              placeholder="your-name"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              disabled={!canChange || saving}
              value={draft ?? label ?? ""}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                setFailure(null);
              }}
            />
            <InputGroupAddon align="inline-end">.{domain}</InputGroupAddon>
          </InputGroup>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!changed || problem !== null || saving}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </form>
      }
    />
  );
}

/** The name in front of the machine's Boops Connect domain. Hidden where the relay has no names. */
export function ConnectAddressRow(props: { readonly environmentId: EnvironmentId }) {
  const address = useConnectAddress(props.environmentId);
  if (address === null || address.status === "off") return null;
  if (address.status === "unreachable") {
    return (
      <SettingsRow
        title={NOUN}
        description="Could not reach Boops Connect to read this machine’s address. Trying again."
      />
    );
  }
  return <ReadyConnectAddressRow environmentId={props.environmentId} address={address} />;
}
