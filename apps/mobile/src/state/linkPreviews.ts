import { createLinkPreviewEnvironmentAtoms } from "@t3tools/client-runtime/state/linkPreviews";

import { connectionAtomRuntime } from "../connection/runtime";

export const linkPreviewEnvironment = createLinkPreviewEnvironmentAtoms(connectionAtomRuntime);
