export const aurotroneIdProfileProvider = "aurotrone.id";

export type AurotroneIdProfileRoleAssignment = {
  accountId: string;
  profileId: string;
  role: string;
  onlyIfUnassigned: boolean;
};

export const aurotroneIdInvitePlaceholderProvider = "aurotrone.id.invite";

export type AurotroneIdUserProfileInput = {
  accountId: string;
  name?: string | null;
  email?: string | null;
};

export type AurotroneIdUserProfiles = Record<
  string,
  { id: string; displayName: string | null; email: string | null }
>;

export type AurotroneIdProfileDisplayMetadata = {
  kind: "aurotrone-id-display";
  email: string | null;
};
