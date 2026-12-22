import { useAuth } from "@clerk/react";
import { LogInIcon } from "lucide-react";

import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { MenuItem } from "../ui/menu";
import { useT3ConnectAuthPrompt } from "./useT3ConnectAuthPrompt";

/** Offers to sign in from a menu, while signed out. */
export function T3ConnectSignInMenuItem() {
  // Clerk is only mounted when this build has T3 Connect.
  return hasCloudPublicConfig() ? <SignInMenuItem /> : null;
}

function SignInMenuItem() {
  const { isLoaded, isSignedIn } = useAuth();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  if (!isLoaded || isSignedIn) return null;
  return (
    <MenuItem onClick={openAuthPrompt}>
      <LogInIcon />
      Sign in to Boops Connect
    </MenuItem>
  );
}
