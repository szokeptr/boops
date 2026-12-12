import { type NavigationTab } from "./navigation-tab-order";
import { NativeStackScreenOptions } from "../../native/StackHeader";
import { ArtifactsTabScreen } from "../artifacts/ArtifactsTabScreen";
import { UsageRouteScreen } from "../usage/UsageRouteScreen";

export function WorkspaceExtraTab(props: { tab: Exclude<NavigationTab, "threads"> }) {
  return (
    <>
      <NativeStackScreenOptions options={{ headerSearchBarOptions: undefined }} />
      {props.tab === "artifacts" ? <ArtifactsTabScreen /> : <UsageRouteScreen workspace />}
    </>
  );
}
