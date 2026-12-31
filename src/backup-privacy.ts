// Filesystems without access controls are allowed only with an explicit owner warning.
import fs from "node:fs";
import path from "node:path";
import childProcess from "node:child_process";
import { privateFolder } from "./private-folder.ts";

export const BACKUP_PRIVACY_WARNING = "This disk cannot keep backup files private from other users.";
const shell = () => path.join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
function powershell(script: string, folder: string): string {
  return childProcess.execFileSync(shell(), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, SOSIA_BACKUP_PATH: folder }, windowsHide: true, encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}
/** Unknown/probe failures are strict; a chmod failure alone never establishes FAT. */
export function backupDiskHasNoPermissions(folder: string, platform = process.platform): boolean {
  try {
    if (platform === "linux") return [0x4d44, 0x2011bab0].includes(Number(fs.statfsSync(folder).type));
    if (platform === "darwin") {
      const df = childProcess.execFileSync("/bin/df", ["-P", folder], { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] });
      const device = df.trim().split("\n").at(-1)?.trim().split(/\s+/)[0];
      if (!device?.startsWith("/dev/")) return false;
      const info = childProcess.execFileSync("/usr/sbin/diskutil", ["info", "-plist", device], { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] });
      return /<key>FilesystemType<\/key>\s*<string>(msdos|exfat)<\/string>/i.test(info);
    }
    if (platform === "win32") return /^(FAT|FAT32|exFAT)$/i.test(powershell("$ErrorActionPreference='Stop'; (Get-Volume -FilePath $env:SOSIA_BACKUP_PATH).FileSystemType", folder));
  } catch { /* Unknown disks must pass the ordinary privacy checks. */ }
  return false;
}
export function checkBackupParent(folder: string, noPermissions: boolean, platform = process.platform): void {
  if (noPermissions) return;
  if (platform === "win32") {
    const result = powershell(`
$ErrorActionPreference='Stop'
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$acl=Get-Acl -LiteralPath $env:SOSIA_BACKUP_PATH
$rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | ForEach-Object { @{sid=$_.IdentityReference.Value;allow=($_.AccessControlType -eq 'Allow');rights=[int]$_.FileSystemRights} })
@{user=$me;rules=$rules} | ConvertTo-Json -Compress -Depth 4
`, folder);
    const acl = JSON.parse(result) as { user: string; rules: Array<{ sid: string; allow: boolean; rights: number }> };
    // Atomic mutation bits only: Modify also includes ReadAndExecute and would reject normal folders.
    const write = 2 | 4 | 16 | 256 | 64 | 65536 | 262144 | 524288 | 0x40000000 | 0x10000000;
    if (typeof acl.user !== "string" || !Array.isArray(acl.rules) || acl.rules.some(rule => typeof rule.rights !== "number" || typeof rule.sid !== "string" || typeof rule.allow !== "boolean" || (rule.allow && ![acl.user, "S-1-5-18", "S-1-5-32-544"].includes(rule.sid) && (rule.rights & write) !== 0))) throw new Error("Choose a folder that other users cannot change.");
  } else {
    const stat = fs.lstatSync(folder);
    if ((stat.mode & 0o022) !== 0 && (stat.mode & 0o1000) === 0) throw new Error("Choose a folder that other users cannot change.");
  }
}
/** Only call for Sosia's own child, never the folder the owner selected. */
export function privateBackupFolder(folder: string, noPermissions: boolean): void {
  if (fs.existsSync(folder)) {
    const stat = fs.lstatSync(folder);
    if (!stat.isDirectory() || (process.platform !== "win32" && !noPermissions && stat.uid !== process.getuid!())) throw new Error("Sosia needs its own backup folder.");
  }
  if (noPermissions) { fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); return; }
  privateFolder(folder);
  if (process.platform !== "win32") {
    fs.chmodSync(folder, 0o700);
    if ((fs.lstatSync(folder).mode & 0o777) !== 0o700) throw new Error("The backup folder could not be made private.");
  }
}
export function privateBackupFile(file: string, noPermissions: boolean): void {
  if (noPermissions) return;
  fs.chmodSync(file, 0o600);
  if (process.platform !== "win32" && (fs.lstatSync(file).mode & 0o777) !== 0o600) throw new Error("The backup file could not be made private.");
}
