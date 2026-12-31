// Windows ignores the owner bits passed to mkdir and open. Use the system's
// Windows PowerShell (.NET Framework) and pass the path as data, never code.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ownerOnly = `
$ErrorActionPreference = 'Stop'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$root = [IO.DirectoryInfo]::new($env:SOSIA_PRIVATE_DIR)
function Check-Item($item) {
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
  $acl = $item.GetAccessControl()
  if ($acl.GetOwner($sid.GetType()) -ne $sid) { throw 'foreign owner' }
  if ($item -eq $root) {
    # Never replace the permissions of an unrelated tree passed as --home.
    if ($root.GetFileSystemInfos().Length -eq 0) {
      $acl.SetSecurityDescriptorSddlForm("D:P(A;OICI;FA;;;$($sid.Value))",
        [Security.AccessControl.AccessControlSections]::Access)
      $root.SetAccessControl($acl)
      $acl = $root.GetAccessControl()
    }
    if (!$acl.AreAccessRulesProtected) { throw 'inherited permissions' }
  }
  $rules = $acl.GetAccessRules($true,$true,$sid.GetType())
  if ($rules.Count -ne 1 -or $rules[0].IdentityReference -ne $sid -or
      $rules[0].AccessControlType -ne 'Allow' -or $rules[0].FileSystemRights -ne 'FullControl' -or
      $rules[0].PropagationFlags -ne 'None') { throw 'unsafe access' }
  if ($item -is [IO.DirectoryInfo]) {
    if ([int]$rules[0].InheritanceFlags -ne 3) { throw 'missing inheritance' }
    foreach ($child in $item.GetFileSystemInfos()) { Check-Item $child }
  }
}
Check-Item $root
'private'
`;

// Check the tree once per process, and again if the directory was replaced.
const checked = new Map<string, string>();

export function privateFolder(dir: string, exclusive = false): void {
  fs.mkdirSync(dir, { recursive: !exclusive, mode: 0o700 });
  if (process.platform !== "win32") return;
  const folder = path.resolve(dir);
  const stat = fs.lstatSync(folder, { bigint: true });
  const id = `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
  if (!exclusive && checked.get(folder) === id) return;
  const shell = path.join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const result = execFileSync(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", ownerOnly], {
    env: { ...process.env, SOSIA_PRIVATE_DIR: folder }, windowsHide: true, encoding: "utf8",
    timeout: 30000, stdio: ["ignore", "pipe", "ignore"],
  });
  if (result.trim() !== "private") throw new Error("Sosia needs an owner-only folder.");
  if (!exclusive) checked.set(folder, id);
}

/** A scanner or a finishing reader can still have the old file open.
 * Keep the caller's folder lock throughout. Never unlink before replacing. */
export function renameLocked(from: string, to: string, platform = process.platform): void {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (platform !== "win32" || attempt >= 5 || !["EBUSY", "EPERM", "EACCES"].includes(code ?? "")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * 2 ** attempt);
    }
  }
}
