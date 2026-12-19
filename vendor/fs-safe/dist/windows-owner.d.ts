import { type PermissionFailureFields } from "./permission-exec.js";
export type WindowsOwnerExec = (command: string, args: string[]) => Promise<{
    stdout: string;
    stderr: string;
}>;
export type WindowsOwnerSummary = Omit<PermissionFailureFields & {
    sid?: string;
    currentUserSid?: string;
    currentAppContainerSid?: string;
    daclPresent?: boolean;
    aces?: WindowsOwnerAce[];
    aclError?: string;
    trusted?: boolean;
}, never>;
export type WindowsOwnerAce = {
    sid: string;
    mask: number;
    deny: boolean;
    inheritOnly: boolean;
};
export declare const TRUSTED_INSTALLER_SID = "s-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464";
export declare function inspectWindowsOwner(params: {
    targetPath: string;
    env?: NodeJS.ProcessEnv;
    exec: WindowsOwnerExec;
}): Promise<WindowsOwnerSummary>;
