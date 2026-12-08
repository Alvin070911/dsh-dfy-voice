param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference='Stop'
if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "file not found: $Path" }
if (-not ('DshReveal.Native' -as [type])) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
namespace DshReveal {
  public static class Native {
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    static extern int SHParseDisplayName(string pszName, IntPtr pbc, out IntPtr ppidl, uint sfgaoIn, out uint psfgaoOut);
    [DllImport("shell32.dll")]
    static extern IntPtr ILFindLastID(IntPtr pidl);
    [DllImport("shell32.dll")]
    static extern int SHOpenFolderAndSelectItems(IntPtr pidlFolder, uint cidl, IntPtr[] apidl, uint dwFlags);
    [DllImport("ole32.dll")]
    static extern void CoTaskMemFree(IntPtr pv);
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")]
    static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")]
    static extern void SwitchToThisWindow(IntPtr hWnd, bool altTab);
    public static void Focus(IntPtr hWnd) {
      if (hWnd == IntPtr.Zero) return;
      uint processId;
      uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), out processId);
      uint targetThread = GetWindowThreadProcessId(hWnd, out processId);
      AttachThreadInput(foregroundThread, targetThread, true);
      ShowWindow(hWnd, 9);
      BringWindowToTop(hWnd);
      SetForegroundWindow(hWnd);
      AttachThreadInput(foregroundThread, targetThread, false);
      SwitchToThisWindow(hWnd, true);
    }
    public static void Select(string path) {
      string folder = System.IO.Path.GetDirectoryName(path);
      IntPtr folderPidl; uint attrs;
      int hr = SHParseDisplayName(folder, IntPtr.Zero, out folderPidl, 0, out attrs);
      if (hr != 0) Marshal.ThrowExceptionForHR(hr);
      IntPtr fullPidl;
      hr = SHParseDisplayName(path, IntPtr.Zero, out fullPidl, 0, out attrs);
      if (hr != 0) { CoTaskMemFree(folderPidl); Marshal.ThrowExceptionForHR(hr); }
      IntPtr child = ILFindLastID(fullPidl);
      try {
        hr = SHOpenFolderAndSelectItems(folderPidl, 1, new IntPtr[] { child }, 0);
        if (hr != 0) Marshal.ThrowExceptionForHR(hr);
      } finally {
        CoTaskMemFree(fullPidl);
        CoTaskMemFree(folderPidl);
      }
    }
  }
}
"@
}
[DshReveal.Native]::Select($Path)
Start-Sleep -Milliseconds 450
$target = (New-Object -ComObject Shell.Application).Windows() | Where-Object { $_.LocationURL -eq ([Uri]([System.IO.Path]::GetDirectoryName($Path))).AbsoluteUri } | Select-Object -Last 1
if ($target) { [DshReveal.Native]::Focus([IntPtr]$target.HWND) }
