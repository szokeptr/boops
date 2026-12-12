import type { StaticScreenProps } from "@react-navigation/native";

import { NewTaskDraftScreen } from "./NewTaskDraftScreen";

import type { NewTaskDraftRouteParams } from "./thread-route-state";
export type { NewTaskDraftRouteParams } from "./thread-route-state";

export function NewTaskDraftRouteScreen({ route }: StaticScreenProps<NewTaskDraftRouteParams>) {
  const params = route.params ?? {};
  const draftId = Array.isArray(params.draftId) ? params.draftId[0] : params.draftId;
  const environmentId = Array.isArray(params.environmentId)
    ? params.environmentId[0]
    : params.environmentId;
  const projectId = Array.isArray(params.projectId) ? params.projectId[0] : params.projectId;
  // NewTaskDraftScreen re-applies the route project whenever this object's identity changes;
  // the compiler memoizes it on the two ids.
  const initialProjectRef = { environmentId, projectId };

  return (
    <NewTaskDraftScreen
      initialProjectRef={initialProjectRef}
      incomingShareId={
        Array.isArray(params.incomingShareId) ? params.incomingShareId[0] : params.incomingShareId
      }
      draftId={draftId}
    />
  );
}
