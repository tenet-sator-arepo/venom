import { execFile } from "node:child_process";

const script = [
  "function Online { $client = New-Object Net.Sockets.TcpClient; try { return $client.ConnectAsync('openrouter.ai', 443).Wait(3000) } catch { return $false } finally { $client.Dispose() } }",
  "if (Online) { exit 0 }",
  "$names = @(netsh wlan show profiles | Select-String ':\\s*(\\S.*)$' | ForEach-Object { $_.Matches[0].Groups[1].Value.Trim() } | Select-Object -First 6)",
  "foreach ($name in $names) { netsh wlan connect name=\"$name\" | Out-Null; Start-Sleep -Seconds 5; if (Online) { exit 0 } }",
  "exit 1",
].join("\n");

export function rejoinWifi(): Promise<boolean> {
  if (process.platform !== "win32") {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], { timeout: 60_000, windowsHide: true }, (error) => resolve(error === null));
  });
}
