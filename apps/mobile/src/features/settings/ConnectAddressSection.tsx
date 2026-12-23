import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import {
  customAddressProblem,
  customAddressRefusalMessage,
  normalizeCustomAddress,
} from "@t3tools/shared/customAddress";
import { useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { connectAddressEnvironment, useConnectAddress } from "../../state/connectAddress";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "./components/SettingsSection";

const TITLE = "Boops Connect address";

/** The name in front of the machine's Boops Connect domain. Hidden where the relay has no names. */
export function ConnectAddressSection(props: { readonly environmentId: EnvironmentId }) {
  const { environmentId } = props;
  const address = useConnectAddress(environmentId);
  const canChange = useAtomValue(connectAddressEnvironment.set.permissionAtom(environmentId));
  const setAddress = useAtomCommand(connectAddressEnvironment.set, { reportFailure: false });
  const [saving, setSaving] = useState(false);
  if (address === null || address.status === "off") return null;
  if (address.status === "unreachable") {
    return (
      <SettingsSection
        title={TITLE}
        footer="Could not reach Boops Connect to read this machine’s address. Trying again."
      >
        <ListActionRow icon="link" label="Choose a name" disabled onPress={() => undefined} />
      </SettingsSection>
    );
  }
  const { domain, label, previousLabels } = address;
  const hostnames = (labels: ReadonlyArray<string>) =>
    labels.map((held) => `${held}.${domain}`).join(" and ");

  const change = async (next: string | null, onFailure: (message: string) => void) => {
    setSaving(true);
    const result = await setAddress({ environmentId, input: { label: next } });
    setSaving(false);
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
    const cause = squashAtomCommandFailure(result);
    onFailure(cause instanceof Error ? cause.message : "Could not save the address.");
  };
  // Reopens with what was typed, so a taken name is one edit away from a free one.
  const refuse = (typed: string, message: string) =>
    Dialog.alert("Couldn’t use that name", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Try another", onPress: () => choose(typed) },
    ]);
  const choose = (initialValue: string) =>
    Dialog.prompt({
      title: "Choose a name",
      message:
        previousLabels.length === 2
          ? `It goes in front of .${domain}. A new name closes ${hostnames(previousLabels.slice(1))}, and links that start with it stop working.`
          : `It goes in front of .${domain}. The generated address keeps working too.`,
      placeholder: "your-name",
      initialValue,
      confirmText: "Save",
      onConfirm: (value) => {
        const name = normalizeCustomAddress(value);
        if (name === "" || name === label) return;
        const problem = customAddressProblem(name);
        if (problem !== null) refuse(name, customAddressRefusalMessage(problem));
        else void change(name, (message) => refuse(name, message));
      },
    });

  return (
    <SettingsSection
      title={TITLE}
      footer={
        previousLabels.length > 0
          ? `Also opens at ${hostnames(previousLabels)}.`
          : "Links you share start with this name."
      }
    >
      <ListActionRow
        icon="link"
        label={label === null ? "Choose a name" : `${label}.${domain}`}
        disabled={!canChange}
        loading={saving}
        onPress={() => choose(label ?? "")}
      />
      {label === null || !canChange ? null : (
        <ListActionRow
          icon="arrow.uturn.backward"
          label="Use the generated address"
          disabled={saving}
          onPress={() =>
            Dialog.confirm({
              title: "Go back to the generated address?",
              message: `Links that start with ${hostnames([label, ...previousLabels])} stop working, and other people can take ${previousLabels.length > 0 ? "those names" : "that name"}.`,
              confirmText: "Go back",
              destructive: true,
              onConfirm: () =>
                void change(null, (message) =>
                  Dialog.alert("Couldn’t change the address", message),
                ),
            })
          }
        />
      )}
    </SettingsSection>
  );
}
